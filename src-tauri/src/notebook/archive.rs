use super::{
    model::{Workspace, MAX_ENTRIES, MAX_ENTRY_BYTES, MAX_MANIFEST_BYTES, MAX_TOTAL_BYTES},
    transaction::{check, copy_bounded, digest, io},
};
use crate::domain::DataError;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

fn invalid(reason: impl std::fmt::Display) -> DataError {
    DataError::invalid_request(format!("Invalid Data Viewer Notebook archive: {reason}"))
}

pub fn safe_entry(name: &str) -> Result<(), DataError> {
    if name.len() > 512 || !name.is_ascii() || name.contains('\\') || name.starts_with('/') {
        return Err(invalid("unsafe entry path"));
    }
    for part in name.split('/') {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with('.')
            || part.len() > 128
            || !part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        {
            return Err(invalid("unsafe entry segment"));
        }
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || ((stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.len() == 4
                && stem.as_bytes()[3].is_ascii_digit())
        {
            return Err(invalid("reserved entry name"));
        }
    }
    Ok(())
}

fn u16le(b: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([b[offset], b[offset + 1]])
}
fn u32le(b: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(b[offset..offset + 4].try_into().expect("fixed header"))
}
fn u64le(b: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(b[offset..offset + 8].try_into().expect("fixed header"))
}

// Bound the central directory BEFORE the ZIP library can allocate metadata.
// Inspect the raw directory so duplicate names cannot disappear in a name map.
fn preflight(file: &mut File, cancel: &AtomicBool) -> Result<(), DataError> {
    let length = file.metadata().map_err(invalid)?.len();
    if length < 22 || length > MAX_TOTAL_BYTES.saturating_add(32 * 1024 * 1024) {
        return Err(invalid("archive size exceeds limits"));
    }
    let tail_len = length.min(65_557) as usize;
    let mut tail = vec![0; tail_len];
    file.seek(SeekFrom::End(-(tail_len as i64)))
        .map_err(invalid)?;
    file.read_exact(&mut tail).map_err(invalid)?;
    let eocd = (0..=tail_len - 22)
        .rev()
        .find(|i| {
            tail[*i..*i + 4] == [0x50, 0x4b, 0x05, 0x06]
                && *i + 22 + u16le(&tail, *i + 20) as usize == tail_len
        })
        .ok_or_else(|| invalid("missing end-of-directory record"))?;
    let end_offset = length - tail_len as u64 + eocd as u64;
    if u16le(&tail, eocd + 4) != 0 || u16le(&tail, eocd + 6) != 0 {
        return Err(invalid("split archives are unsupported"));
    }
    let (count, central_size, central_start) = if u16le(&tail, eocd + 10) == u16::MAX
        || u32le(&tail, eocd + 12) == u32::MAX
        || u32le(&tail, eocd + 16) == u32::MAX
    {
        if end_offset < 20 {
            return Err(invalid("invalid ZIP64 locator"));
        }
        let mut locator = [0; 20];
        file.seek(SeekFrom::Start(end_offset - 20))
            .map_err(invalid)?;
        file.read_exact(&mut locator).map_err(invalid)?;
        if u32le(&locator, 0) != 0x07064b50 || u32le(&locator, 4) != 0 || u32le(&locator, 16) != 1 {
            return Err(invalid("invalid ZIP64 locator"));
        }
        let position = u64le(&locator, 8);
        if position
            .checked_add(56)
            .is_none_or(|end| end > end_offset - 20)
        {
            return Err(invalid("invalid ZIP64 directory"));
        }
        let mut header = [0; 56];
        file.seek(SeekFrom::Start(position)).map_err(invalid)?;
        file.read_exact(&mut header).map_err(invalid)?;
        if u32le(&header, 0) != 0x06064b50
            || u32le(&header, 16) != 0
            || u32le(&header, 20) != 0
            || u64le(&header, 24) != u64le(&header, 32)
        {
            return Err(invalid("invalid ZIP64 directory"));
        }
        (u64le(&header, 32), u64le(&header, 40), u64le(&header, 48))
    } else {
        (
            u16le(&tail, eocd + 10) as u64,
            u32le(&tail, eocd + 12) as u64,
            u32le(&tail, eocd + 16) as u64,
        )
    };
    if count == 0
        || count > MAX_ENTRIES as u64
        || central_size > MAX_MANIFEST_BYTES as u64
        || central_start
            .checked_add(central_size)
            .is_none_or(|end| end > end_offset)
    {
        return Err(invalid("directory limits exceeded"));
    }
    let mut position = central_start;
    let mut names = HashSet::new();
    for _ in 0..count {
        check(cancel)?;
        if position
            .checked_add(46)
            .is_none_or(|end| end > central_start + central_size)
        {
            return Err(invalid("truncated central directory"));
        }
        let mut header = [0; 46];
        file.seek(SeekFrom::Start(position)).map_err(invalid)?;
        file.read_exact(&mut header).map_err(invalid)?;
        if u32le(&header, 0) != 0x02014b50
            || u16le(&header, 34) != 0
            || u32le(&header, 38) & 0x400 != 0
        {
            return Err(invalid("invalid central entry or reparse link"));
        }
        if u16le(&header, 8) & 1 != 0 || u16le(&header, 10) != 0 {
            return Err(invalid("only unencrypted Stored entries are supported"));
        }
        let name_len = u16le(&header, 28) as usize;
        if name_len > 512 {
            return Err(invalid("entry name exceeds limits"));
        }
        let mut bytes = vec![0; name_len];
        file.read_exact(&mut bytes).map_err(invalid)?;
        let name = std::str::from_utf8(&bytes).map_err(invalid)?;
        safe_entry(name)?;
        if !names.insert(name.to_ascii_lowercase()) {
            return Err(invalid("duplicate or case-aliased archive entry"));
        }
        position = position
            .checked_add(
                46 + name_len as u64 + u16le(&header, 30) as u64 + u16le(&header, 32) as u64,
            )
            .ok_or_else(|| invalid("directory overflow"))?;
        if position > central_start + central_size {
            return Err(invalid("truncated central entry"));
        }
    }
    if position != central_start + central_size {
        return Err(invalid("unexpected central directory data"));
    }
    Ok(())
}

pub struct ValidatedArchive {
    pub workspace: Workspace,
    zip: ZipArchive<File>,
    pub total_bytes: u64,
}
impl ValidatedArchive {
    pub fn open(path: &Path, cancel: &AtomicBool) -> Result<Self, DataError> {
        let mut file = File::open(path).map_err(|e| io(path, e))?;
        preflight(&mut file, cancel)?;
        let mut local_headers = file.try_clone().map_err(|e| io(path, e))?;
        let mut zip = ZipArchive::new(file).map_err(invalid)?;
        let mut ranges = Vec::new();
        let mut total = 0u64;
        for i in 0..zip.len() {
            check(cancel)?;
            let central_start = zip.central_directory_start();
            let entry = zip.by_index(i).map_err(invalid)?;
            safe_entry(entry.name())?;
            if entry.is_dir()
                || entry.is_symlink()
                || entry.encrypted()
                || entry.compression() != CompressionMethod::Stored
                || entry.size() != entry.compressed_size()
                || entry.size() > MAX_ENTRY_BYTES
                || entry
                    .unix_mode()
                    .is_some_and(|m| m & 0o170000 != 0 && m & 0o170000 != 0o100000)
            {
                return Err(invalid("unsupported entry type, compression or size"));
            }
            let end = entry
                .data_start()
                .checked_add(entry.compressed_size())
                .ok_or_else(|| invalid("payload range overflow"))?;
            if end > central_start || entry.header_start() >= entry.data_start() {
                return Err(invalid("invalid entry range"));
            }
            let name = entry.name().to_owned();
            let header_start = entry.header_start();
            let data_start = entry.data_start();
            ranges.push((header_start, end));
            total = total
                .checked_add(entry.size())
                .filter(|v| *v <= MAX_TOTAL_BYTES)
                .ok_or_else(|| invalid("total payload limit exceeded"))?;
            drop(entry);
            let mut local = [0; 30];
            local_headers
                .seek(SeekFrom::Start(header_start))
                .map_err(invalid)?;
            local_headers.read_exact(&mut local).map_err(invalid)?;
            if u32le(&local, 0) != 0x04034b50
                || u16le(&local, 6) & 1 != 0
                || u16le(&local, 8) != 0
                || u16le(&local, 26) as usize != name.len()
                || header_start + 30 + u16le(&local, 26) as u64 + u16le(&local, 28) as u64
                    != data_start
            {
                return Err(invalid("local and central entry headers disagree"));
            }
            let mut local_name = vec![0; name.len()];
            local_headers.read_exact(&mut local_name).map_err(invalid)?;
            if local_name != name.as_bytes() {
                return Err(invalid("local and central entry names disagree"));
            }
        }
        ranges.sort_unstable();
        if ranges.windows(2).any(|pair| pair[0].1 > pair[1].0) {
            return Err(invalid("overlapping entry ranges"));
        }
        let mut manifest = zip.by_name("workspace.json").map_err(invalid)?;
        if manifest.size() > MAX_MANIFEST_BYTES as u64 {
            return Err(invalid("manifest exceeds 16 MiB"));
        }
        let mut bytes = Vec::with_capacity(manifest.size() as usize);
        manifest.read_to_end(&mut bytes).map_err(invalid)?;
        drop(manifest);
        let workspace = Workspace::parse(&bytes, true)?;
        let expected = workspace.payload_entries()?;
        if expected.len() + 1 != zip.len()
            || zip
                .file_names()
                .any(|name| name != "workspace.json" && !expected.contains(name))
        {
            return Err(invalid("unreferenced or missing payload"));
        }
        Ok(Self {
            workspace,
            zip,
            total_bytes: total,
        })
    }
    pub fn extract(
        &mut self,
        directory: &Path,
        allowance: u64,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(u64) -> Result<(), DataError>,
    ) -> Result<HashMap<String, PathBuf>, DataError> {
        if self.total_bytes > allowance {
            return Err(invalid(
                "not enough managed temporary storage to open this notebook",
            ));
        }
        let mut paths = HashMap::new();
        let mut completed = 0u64;
        for name in self.workspace.payload_entries()? {
            check(cancel)?;
            let path = directory.join(&name);
            let parent = path
                .parent()
                .ok_or_else(|| invalid("invalid payload path"))?;
            fs::create_dir_all(parent).map_err(|e| io(parent, e))?;
            let mut output = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|e| io(&path, e))?;
            let mut input = self.zip.by_name(&name).map_err(invalid)?;
            let size = input.size();
            let (written, hash) =
                copy_bounded(&mut input, &mut output, size, cancel, &mut |bytes| {
                    progress(completed + bytes)
                })?;
            if written != size {
                return Err(invalid("payload length mismatch"));
            }
            let expected = self
                .workspace
                .results
                .iter()
                .filter_map(|r| r.snapshot.as_ref())
                .chain(self.workspace.blocks.iter().map(|b| &b.snapshot))
                .find(|s| s.entry == name)
                .map(|s| (s.bytes.as_deref(), s.sha256.as_deref()))
                .or_else(|| {
                    self.workspace
                        .sources
                        .iter()
                        .find(|s| s.entry.as_deref() == Some(&name))
                        .and_then(|s| s.fingerprint.as_ref())
                        .map(|f| (Some(f.bytes.as_str()), f.sha256.as_deref()))
                })
                .ok_or_else(|| invalid("missing payload fingerprint"))?;
            if expected.0.and_then(|s| s.parse::<u64>().ok()) != Some(written)
                || expected.1.is_none_or(|h| !h.eq_ignore_ascii_case(&hash))
            {
                return Err(invalid("payload content digest mismatch"));
            }
            output.flush().map_err(|e| io(&path, e))?;
            completed += written;
            paths.insert(name, path);
        }
        Ok(paths)
    }
}

pub fn write(
    file: &mut File,
    workspace: &Workspace,
    payloads: &HashMap<String, PathBuf>,
    allowance: u64,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64) -> Result<(), DataError>,
) -> Result<(), DataError> {
    workspace.validate(true)?;
    let expected = workspace.payload_entries()?;
    if expected.len() != payloads.len() || expected.iter().any(|name| !payloads.contains_key(name))
    {
        return Err(invalid("capture payload graph is incomplete"));
    }
    let bytes = serde_json::to_vec(workspace).map_err(invalid)?;
    if bytes.len() > MAX_MANIFEST_BYTES {
        return Err(invalid("manifest exceeds limits"));
    }
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .large_file(true)
        .unix_permissions(0o600);
    zip.start_file("workspace.json", options).map_err(invalid)?;
    zip.write_all(&bytes).map_err(invalid)?;
    let mut names: Vec<_> = payloads.keys().collect();
    names.sort();
    let mut total = bytes.len() as u64;
    for name in names {
        check(cancel)?;
        let path = &payloads[name];
        let before = digest(path, cancel)?;
        let size = super::model::integer(&before.bytes)?;
        let declared = workspace
            .results
            .iter()
            .filter_map(|r| r.snapshot.as_ref())
            .chain(workspace.blocks.iter().map(|b| &b.snapshot))
            .find(|s| &s.entry == name)
            .map(|s| (s.bytes.as_deref(), s.sha256.as_deref()))
            .or_else(|| {
                workspace
                    .sources
                    .iter()
                    .find(|s| s.entry.as_ref() == Some(name))
                    .and_then(|s| s.fingerprint.as_ref())
                    .map(|f| (Some(f.bytes.as_str()), f.sha256.as_deref()))
            })
            .ok_or_else(|| invalid("missing captured payload digest"))?;
        if declared.0 != Some(before.bytes.as_str())
            || declared
                .1
                .is_none_or(|hash| !hash.eq_ignore_ascii_case(&before.sha256))
        {
            return Err(invalid("payload no longer matches the captured workspace"));
        }
        if size > MAX_ENTRY_BYTES
            || total
                .checked_add(size)
                .is_none_or(|n| n > allowance.min(MAX_TOTAL_BYTES))
        {
            return Err(invalid("notebook exceeds available output storage"));
        }
        zip.start_file(name, options).map_err(invalid)?;
        let mut input = File::open(path).map_err(|e| io(path, e))?;
        let (written, hash) = copy_bounded(&mut input, &mut zip, size, cancel, &mut |n| {
            progress(total + n)
        })?;
        // A second full digest detects same-size/mtime-preserving modifications,
        // including changes to portions already read by the writer.
        let after = digest(path, cancel)?;
        if before != after || hash != before.sha256 || written != size {
            return Err(invalid("source changed while notebook was saved"));
        }
        total += written;
    }
    zip.finish().map_err(invalid)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_hostile_windows_paths() {
        for bad in [
            "../escape",
            "/root",
            "C:/bad",
            "sources\\bad",
            "sources//x",
            "sources/CON.txt",
            "sources/x.",
            "sources/a:stream",
            "sources/../x",
            "sources/é.csv",
        ] {
            assert!(safe_entry(bad).is_err(), "{bad}");
        }
        assert!(safe_entry("sources/abcdef01/original.csv").is_ok());
    }
    #[test]
    fn malformed_directory_never_extracts() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bad.dvnb");
        fs::write(&path, b"not a zip").unwrap();
        assert!(ValidatedArchive::open(&path, &AtomicBool::new(false)).is_err());
    }
    fn raw_fixture(path: &Path) -> Vec<u8> {
        let mut file = File::create(path).unwrap();
        {
            let mut zip = ZipWriter::new(&mut file);
            for name in ["workspace.json", "_orkspace.json"] {
                zip.start_file(
                    name,
                    SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
                )
                .unwrap();
                zip.write_all(b"{}").unwrap();
            }
            zip.finish().unwrap();
        }
        fs::read(path).unwrap()
    }
    #[test]
    fn notebook_rejects_duplicate_central_entries_and_disagreeing_local_headers() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("hostile.dvnb");
        let original = raw_fixture(&path);
        let mut duplicate = original.clone();
        for offset in 0..duplicate.len() - 13 {
            if duplicate[offset..offset + 14] == *b"_orkspace.json" {
                duplicate[offset] = b'w';
            }
        }
        fs::write(&path, duplicate).unwrap();
        assert!(ValidatedArchive::open(&path, &AtomicBool::new(false))
            .err()
            .unwrap()
            .message
            .contains("duplicate"));
        let mut mismatch = original.clone();
        mismatch[30] = b'x';
        fs::write(&path, mismatch).unwrap();
        assert!(ValidatedArchive::open(&path, &AtomicBool::new(false)).is_err());
        let mut huge = original;
        let end = huge.len() - 22;
        huge[end + 10..end + 12].copy_from_slice(&4097u16.to_le_bytes());
        fs::write(&path, huge).unwrap();
        assert!(ValidatedArchive::open(&path, &AtomicBool::new(false)).is_err());
    }
}
