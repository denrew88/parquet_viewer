//! Bounded, cancellable IO and same-directory transactional publication.
use crate::domain::DataError;
use fs2::FileExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tempfile::NamedTempFile;

pub const IO_BYTES: usize = 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TargetFingerprint {
    pub bytes: String,
    pub modified_ns: Option<String>,
    pub sha256: String,
}

pub fn check(cancel: &AtomicBool) -> Result<(), DataError> {
    if cancel.load(Ordering::Acquire) {
        Err(DataError::task_cancelled())
    } else {
        Ok(())
    }
}
pub fn io(path: &Path, error: impl std::fmt::Display) -> DataError {
    DataError::io(path, error)
}

pub fn digest(path: &Path, cancel: &AtomicBool) -> Result<TargetFingerprint, DataError> {
    let metadata = fs::symlink_metadata(path).map_err(|e| io(path, e))?;
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(DataError::invalid_request(
            "Notebook data must be a regular file, not a link.",
        ));
    }
    let mut file = File::open(path).map_err(|e| io(path, e))?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; IO_BYTES];
    let mut bytes = 0u64;
    loop {
        check(cancel)?;
        let read = file.read(&mut buffer).map_err(|e| io(path, e))?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
        bytes += read as u64;
    }
    let after = file.metadata().map_err(|e| io(path, e))?;
    if bytes != metadata.len()
        || after.len() != metadata.len()
        || after.modified().ok() != metadata.modified().ok()
    {
        return Err(DataError::invalid_request(
            "The file changed while its content was being verified.",
        ));
    }
    Ok(TargetFingerprint {
        bytes: bytes.to_string(),
        modified_ns: metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|t| t.as_nanos().to_string()),
        sha256: format!("{:x}", hash.finalize()),
    })
}

pub fn copy_bounded<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    limit: u64,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64) -> Result<(), DataError>,
) -> Result<(u64, String), DataError> {
    let mut buffer = vec![0; IO_BYTES];
    let mut total = 0u64;
    let mut hash = Sha256::new();
    loop {
        check(cancel)?;
        let n = reader.read(&mut buffer).map_err(|e| {
            DataError::invalid_request(format!("Cannot read notebook payload: {e}"))
        })?;
        if n == 0 {
            break;
        }
        total = total
            .checked_add(n as u64)
            .filter(|v| *v <= limit)
            .ok_or_else(|| {
                DataError::invalid_request(
                    "Notebook payload exceeds its declared or available storage limit.",
                )
            })?;
        writer.write_all(&buffer[..n]).map_err(|e| {
            DataError::invalid_request(format!("Cannot write notebook payload: {e}"))
        })?;
        hash.update(&buffer[..n]);
        progress(total)?;
    }
    Ok((total, format!("{:x}", hash.finalize())))
}

pub struct Transaction {
    target: PathBuf,
    expected: Option<TargetFingerprint>,
    stage: NamedTempFile,
    _lock: LockOwner,
}

struct LockOwner(File);
impl Drop for LockOwner {
    fn drop(&mut self) {
        let _ = self.0.set_len(0);
        let _ = self.0.sync_data();
    }
}

fn recover_stage(lock: &mut File, parent: &Path) -> Result<(), DataError> {
    let size = lock.metadata().map_err(|e| io(parent, e))?.len();
    if size == 0 {
        return Ok(());
    }
    if size > 256 {
        return Err(DataError::invalid_request(
            "The notebook recovery record is invalid.",
        ));
    }
    let mut record = String::new();
    lock.seek(SeekFrom::Start(0)).map_err(|e| io(parent, e))?;
    lock.read_to_string(&mut record)
        .map_err(|e| io(parent, e))?;
    let name = record
        .strip_prefix("Data Viewer Notebook staging v1\n")
        .and_then(|s| s.strip_suffix('\n'))
        .filter(|s| {
            s.starts_with(".dvnb-partial-")
                && s.len() <= 128
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        })
        .ok_or_else(|| {
            DataError::invalid_request(
                "The notebook recovery record is invalid; no files were removed.",
            )
        })?;
    let path = parent.join(name);
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
            fs::remove_file(&path).map_err(|e| io(&path, e))?
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        _ => {
            return Err(DataError::invalid_request(
                "The recorded notebook staging path is unsafe; no files were removed.",
            ))
        }
    }
    lock.set_len(0).map_err(|e| io(parent, e))?;
    Ok(())
}

impl Transaction {
    pub fn begin(
        target: &Path,
        expected: Option<TargetFingerprint>,
        cancel: &AtomicBool,
    ) -> Result<Self, DataError> {
        let parent = target
            .parent()
            .ok_or_else(|| {
                DataError::invalid_request("Notebook destination has no parent directory.")
            })?
            .canonicalize()
            .map_err(|e| io(target, e))?;
        let name = target
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| DataError::invalid_request("Invalid notebook destination."))?;
        let target = parent.join(name);
        // Keep a stable lock inode. Unlinking an unlocked sidecar permits two
        // writers holding different inodes to publish to the same destination.
        let lock_path = parent.join(format!(".{name}.dvnb-lock"));
        if fs::symlink_metadata(&lock_path)
            .is_ok_and(|m| !m.is_file() || m.file_type().is_symlink())
        {
            return Err(DataError::invalid_request(
                "Unsafe notebook destination lock.",
            ));
        }
        let mut lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|e| io(&lock_path, e))?;
        lock.try_lock_exclusive().map_err(|_| {
            DataError::invalid_request(
                "Another operation is saving to this destination. Retry after it finishes.",
            )
        })?;
        recover_stage(&mut lock, &parent)?;
        Self::verify(&target, expected.as_ref(), cancel)?;
        let stage = tempfile::Builder::new()
            .prefix(".dvnb-partial-")
            .tempfile_in(&parent)
            .map_err(|e| io(&parent, e))?;
        let name = stage
            .path()
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or_else(|| DataError::invalid_request("Invalid staging file name."))?;
        lock.seek(SeekFrom::Start(0))
            .map_err(|e| io(&lock_path, e))?;
        lock.write_all(format!("Data Viewer Notebook staging v1\n{name}\n").as_bytes())
            .map_err(|e| io(&lock_path, e))?;
        lock.sync_all().map_err(|e| io(&lock_path, e))?;
        Ok(Self {
            target,
            expected,
            stage,
            _lock: LockOwner(lock),
        })
    }
    fn verify(
        target: &Path,
        expected: Option<&TargetFingerprint>,
        cancel: &AtomicBool,
    ) -> Result<(), DataError> {
        match (fs::symlink_metadata(target), expected) {
            (Err(e),None) if e.kind()==std::io::ErrorKind::NotFound => Ok(()),
            (Ok(_),Some(expected)) if &digest(target,cancel)?==expected => Ok(()),
            _ => Err(DataError::invalid_request("The destination was changed outside Data Viewer. Use Save as or reopen it before overwriting.")),
        }
    }
    pub fn file(&mut self) -> &mut File {
        self.stage.as_file_mut()
    }
    pub fn path(&self) -> &Path {
        self.stage.path()
    }
    pub fn commit(mut self, cancel: &AtomicBool) -> Result<TargetFingerprint, DataError> {
        self.stage
            .as_file_mut()
            .flush()
            .map_err(|e| io(self.stage.path(), e))?;
        self.stage
            .as_file()
            .sync_all()
            .map_err(|e| io(self.stage.path(), e))?;
        check(cancel)?;
        let published = digest(self.stage.path(), cancel)?;
        Self::verify(&self.target, self.expected.as_ref(), cancel)?;
        check(cancel)?;
        self.stage
            .persist(&self.target)
            .map_err(|e| io(&self.target, e.error))?;
        // Commit has linearized. A cancellation arriving now cannot turn a
        // published success into a reported failure.
        Ok(published)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notebook_copy_storage_full_preserves_target_and_bounds_io() {
        struct Reader {
            remaining: usize,
            largest: usize,
        }
        impl Read for Reader {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                self.largest = self.largest.max(buffer.len());
                let count = self.remaining.min(buffer.len());
                buffer[..count].fill(7);
                self.remaining -= count;
                Ok(count)
            }
        }
        struct FullDisk<'a> {
            file: &'a mut File,
            remaining: usize,
        }
        impl Write for FullDisk<'_> {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                if self.remaining == 0 {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::StorageFull,
                        "Disk full (injected)",
                    ));
                }
                let written = self.file.write(&bytes[..self.remaining.min(bytes.len())])?;
                self.remaining -= written;
                Ok(written)
            }
            fn flush(&mut self) -> std::io::Result<()> {
                self.file.flush()
            }
        }
        let directory = tempfile::tempdir().unwrap();
        let target = directory.path().join("analysis.dvnb");
        fs::write(&target, b"previous complete notebook").unwrap();
        let cancel = AtomicBool::new(false);
        let before = digest(&target, &cancel).unwrap();
        let mut transaction = Transaction::begin(&target, Some(before.clone()), &cancel).unwrap();
        let partial = transaction.path().to_path_buf();
        let mut reader = Reader {
            remaining: 4 * IO_BYTES,
            largest: 0,
        };
        let mut full = FullDisk {
            file: transaction.file(),
            remaining: IO_BYTES + 17,
        };
        let error = copy_bounded(
            &mut reader,
            &mut full,
            (4 * IO_BYTES) as u64,
            &cancel,
            &mut |_| Ok(()),
        )
        .unwrap_err();
        assert!(error.message.contains("Disk full"));
        assert_eq!(reader.largest, IO_BYTES);
        drop(transaction);
        assert_eq!(digest(&target, &cancel).unwrap(), before);
        assert!(!partial.exists());
    }

    #[test]
    fn notebook_cross_process_writer_crash_preserves_old_target_and_recovers_partial() {
        const CHILD_ROOT: &str = "DATA_VIEWER_NOTEBOOK_CRASH_TEST_ROOT";
        const CHILD_PHASE: &str = "DATA_VIEWER_NOTEBOOK_CRASH_TEST_PHASE";
        const NEW: &[u8] = b"complete new child notebook";
        const PHASES: [&str; 4] = [
            "write-beforeflush",
            "afterflush-before-sync",
            "synced-precommit",
            "committed-afterreplace",
        ];
        let cancel = AtomicBool::new(false);
        if let Some(root) = std::env::var_os(CHILD_ROOT) {
            let root = PathBuf::from(root);
            assert!(root
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("dvnb-crash-test-"));
            let phase = std::env::var(CHILD_PHASE).unwrap();
            assert!(PHASES.contains(&phase.as_str()));
            let target = root.join("analysis.dvnb");
            let expected = digest(&target, &cancel).unwrap();
            let mut transaction = Transaction::begin(&target, Some(expected), &cancel).unwrap();
            let partial = transaction.path().to_owned();
            let signal_and_park = || -> ! {
                fs::write(
                    root.join("ready.partial"),
                    format!(
                        "{phase}\n{}\n{}\n",
                        std::process::id(),
                        partial.to_string_lossy()
                    ),
                )
                .unwrap();
                fs::rename(root.join("ready.partial"), root.join("ready")).unwrap();
                // The exact child is killed without unwinding. This is not a
                // synthetic orphan or a cooperative transaction cancellation.
                loop {
                    std::thread::park_timeout(std::time::Duration::from_secs(60));
                }
            };
            // File itself is unbuffered. Use a real retained BufWriter to make
            // the first checkpoint specifically precede userspace flushing.
            let mut buffered = std::io::BufWriter::with_capacity(IO_BYTES, transaction.file());
            buffered.write_all(NEW).unwrap();
            assert_eq!(buffered.buffer(), NEW);
            if phase == "write-beforeflush" {
                signal_and_park();
            }
            buffered.flush().unwrap();
            assert!(buffered.buffer().is_empty());
            drop(buffered);
            if phase == "afterflush-before-sync" {
                signal_and_park();
            }
            transaction.file().sync_all().unwrap();
            if phase == "synced-precommit" {
                signal_and_park();
            }
            transaction.commit(&cancel).unwrap();
            assert_eq!(fs::read(&target).unwrap(), NEW);
            assert!(!partial.exists());
            signal_and_park();
        }
        struct OwnedChild(std::process::Child);
        impl Drop for OwnedChild {
            fn drop(&mut self) {
                let _ = self.0.kill();
                let _ = self.0.wait();
            }
        }
        for phase in PHASES {
            let directory = tempfile::Builder::new()
                .prefix("dvnb-crash-test-")
                .tempdir()
                .unwrap();
            let target = directory.path().join("analysis.dvnb");
            fs::write(&target, b"previous complete notebook").unwrap();
            let expected = digest(&target, &cancel).unwrap();
            let mut command = std::process::Command::new(std::env::current_exe().unwrap());
            command.args(["--exact", "notebook::transaction::tests::notebook_cross_process_writer_crash_preserves_old_target_and_recovers_partial", "--test-threads=1"])
            .env(CHILD_ROOT, directory.path())
            .env(CHILD_PHASE, phase)
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            let child = command.spawn().unwrap();
            let mut child = OwnedChild(child);
            let ready = directory.path().join("ready");
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
            while !ready.exists() {
                assert!(
                    child.0.try_wait().unwrap().is_none(),
                    "Child exited before holding the writer lock"
                );
                assert!(
                    std::time::Instant::now() < deadline,
                    "Child did not acquire its writer lock"
                );
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            let handshake = fs::read_to_string(ready).unwrap();
            let mut fields = handshake.lines();
            assert_eq!(fields.next(), Some(phase));
            assert_eq!(fields.next().unwrap().parse::<u32>().unwrap(), child.0.id());
            let partial = PathBuf::from(fields.next().unwrap());
            assert!(fields.next().is_none());
            assert_eq!(
                partial.parent().unwrap().canonicalize().unwrap(),
                directory.path().canonicalize().unwrap()
            );
            let committed = phase == "committed-afterreplace";
            if committed {
                assert_eq!(fs::read(&target).unwrap(), NEW);
                assert!(!partial.exists());
                // Commit returned and released its lock even though the writer
                // process is still alive at the post-replace checkpoint.
                drop(
                    Transaction::begin(&target, Some(digest(&target, &cancel).unwrap()), &cancel)
                        .unwrap(),
                );
            } else {
                assert!(partial.exists());
                assert_eq!(
                    fs::metadata(&partial).unwrap().len(),
                    if phase == "write-beforeflush" {
                        0
                    } else {
                        NEW.len() as u64
                    }
                );
                assert_eq!(digest(&target, &cancel).unwrap(), expected);
                assert!(
                    Transaction::begin(&target, Some(expected.clone()), &cancel).is_err(),
                    "A second process must not write {phase} concurrently"
                );
            }
            child.0.kill().unwrap();
            assert!(!child.0.wait().unwrap().success());
            let after = digest(&target, &cancel).unwrap();
            if committed {
                assert_eq!(fs::read(&target).unwrap(), NEW);
            } else {
                assert_eq!(after, expected);
            }
            let mut recovered = Transaction::begin(&target, Some(after), &cancel).unwrap();
            assert!(!partial.exists());
            recovered
                .file()
                .write_all(b"complete recovered notebook")
                .unwrap();
            recovered.commit(&cancel).unwrap();
            assert_eq!(fs::read(target).unwrap(), b"complete recovered notebook");
            assert!(
                !fs::read_dir(directory.path()).unwrap().any(|entry| entry
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".dvnb-partial-")),
                "{phase} left an abandoned stage"
            );
        }
    }
    #[test]
    fn cancel_and_conflict_leave_old_target_unchanged() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("test.dvnb");
        fs::write(&path, b"old").unwrap();
        let cancel = AtomicBool::new(false);
        let expected = digest(&path, &cancel).unwrap();
        let mut transaction = Transaction::begin(&path, Some(expected.clone()), &cancel).unwrap();
        transaction.file().write_all(b"new").unwrap();
        assert!(Transaction::begin(&path, Some(expected), &cancel).is_err());
        cancel.store(true, Ordering::Release);
        assert!(transaction.commit(&cancel).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"old");
        cancel.store(false, Ordering::Release);
        let expected = digest(&path, &cancel).unwrap();
        let mut transaction = Transaction::begin(&path, Some(expected), &cancel).unwrap();
        transaction.file().write_all(b"new").unwrap();
        fs::write(&path, b"external").unwrap();
        assert!(transaction.commit(&cancel).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external");
    }
    #[test]
    fn successful_replace_is_complete_and_bounded() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("매출분석.dvnb");
        let cancel = AtomicBool::new(false);
        let mut transaction = Transaction::begin(&path, None, &cancel).unwrap();
        transaction.file().write_all(b"one").unwrap();
        let expected = transaction.commit(&cancel).unwrap();
        let mut transaction = Transaction::begin(&path, Some(expected), &cancel).unwrap();
        transaction.file().write_all(b"two").unwrap();
        transaction.commit(&cancel).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"two");
        assert!(
            copy_bounded(&mut &b"1234"[..], &mut Vec::new(), 3, &cancel, &mut |_| Ok(
                ()
            ))
            .is_err()
        );
    }
    #[test]
    fn notebook_recovers_only_a_recorded_abandoned_partial() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("analysis.dvnb");
        let partial = directory.path().join(".dvnb-partial-crash123");
        let unrelated = directory.path().join("keep.txt");
        fs::write(&partial, b"partial").unwrap();
        fs::write(&unrelated, b"keep").unwrap();
        fs::write(
            directory.path().join(".analysis.dvnb.dvnb-lock"),
            b"Data Viewer Notebook staging v1\n.dvnb-partial-crash123\n",
        )
        .unwrap();
        let transaction = Transaction::begin(&path, None, &AtomicBool::new(false)).unwrap();
        assert!(!partial.exists());
        assert!(unrelated.exists());
        drop(transaction);
        fs::write(
            directory.path().join(".analysis.dvnb.dvnb-lock"),
            b"Data Viewer Notebook staging v1\n../keep.txt\n",
        )
        .unwrap();
        assert!(Transaction::begin(&path, None, &AtomicBool::new(false)).is_err());
        assert_eq!(fs::read(unrelated).unwrap(), b"keep");
    }
}
