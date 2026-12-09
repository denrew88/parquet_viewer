//! Untrusted notebook paths are checked before ANY filesystem operation.
use crate::domain::DataError;
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

fn invalid() -> DataError {
    DataError::invalid_request("Notebook sources must use absolute local paths without device namespaces, network locations or reparse points. Use Locate file to choose a local copy.")
}

#[cfg(any(windows, test))]
fn reserved_segment(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end_matches([' ', '.'])
        .to_uppercase()
        .replace('¹', "1")
        .replace('²', "2")
        .replace('³', "3");
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$"
    ) || ((stem.starts_with("COM") || stem.starts_with("LPT"))
        && stem.len() == 4
        && stem.as_bytes()[3].is_ascii_digit())
}

#[cfg(any(windows, test))]
pub(crate) fn windows_local_spelling(path: &str) -> bool {
    let local = path.strip_prefix("\\\\?\\").unwrap_or(path);
    let bytes = local.as_bytes();
    if bytes.len() < 3
        || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':'
        || !matches!(bytes[2], b'\\' | b'/')
        || path.contains('\0')
    {
        return false;
    }
    if path.starts_with("\\\\?\\") && bytes[2] != b'\\' {
        return false;
    }
    local[3..].split(['\\', '/']).all(|segment| {
        !segment.is_empty()
            && segment != "."
            && segment != ".."
            && !segment.ends_with([' ', '.'])
            && !segment.contains(':')
            && !reserved_segment(segment)
    })
}

pub(crate) fn validate_local_spelling(path: &Path) -> Result<(), DataError> {
    let spelling = path.to_str().ok_or_else(invalid)?;
    #[cfg(windows)]
    {
        if !windows_local_spelling(spelling) {
            return Err(invalid());
        }
    }
    #[cfg(not(windows))]
    {
        if !path.is_absolute()
            || spelling.starts_with("//")
            || spelling.contains('\0')
            || path
                .components()
                .any(|part| matches!(part, Component::ParentDir | Component::CurDir))
        {
            return Err(invalid());
        }
    }
    Ok(())
}

pub(crate) fn validate_local_file_path(path: &Path) -> Result<(), DataError> {
    validate_local_spelling(path)?;
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetDriveTypeW(root: *const u16) -> u32;
        }
        let spelling = path.to_str().ok_or_else(invalid)?;
        let local = spelling.strip_prefix("\\\\?\\").unwrap_or(spelling);
        let root = [local.as_bytes()[0] as u16, b':' as u16, b'\\' as u16, 0];
        // SAFETY: root is a four-element, NUL-terminated UTF-16 local drive root.
        if unsafe { GetDriveTypeW(root.as_ptr()) } == 4 {
            return Err(invalid());
        }
    }
    let mut prefix = PathBuf::new();
    for component in path.components() {
        if matches!(component, Component::ParentDir | Component::CurDir) {
            return Err(invalid());
        }
        prefix.push(component.as_os_str());
        if matches!(component, Component::Prefix(_)) {
            continue;
        }
        match fs::symlink_metadata(&prefix) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() {
                    return Err(invalid());
                }
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if metadata.file_attributes() & 0x400 != 0 {
                        return Err(invalid());
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
            Err(error) => return Err(DataError::io(&prefix, error)),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notebook_windows_guard_rejects_remote_and_device_spelling_without_io() {
        for bad in [
            "\\\\server\\share\\file.csv",
            "\\\\?\\UNC\\server\\share\\file.csv",
            "\\\\?\\unc\\server\\share\\file.csv",
            "\\\\.\\pipe\\evil",
            "\\\\?\\GLOBALROOT\\Device\\file.csv",
            "C:relative.csv",
            "\\rooted.csv",
            "file:///C:/file.csv",
            "C:\\a\\..\\b.csv",
            "C:\\a\\NUL.csv",
            "C:\\a\\COM¹.csv",
            "C:\\a\\data.csv:stream",
            "C:\\a.\\file.csv",
        ] {
            assert!(!windows_local_spelling(bad), "{bad}");
        }
        assert!(windows_local_spelling("C:\\한글 폴더\\file.csv"));
        assert!(windows_local_spelling("\\\\?\\C:\\local\\file.parquet"));
    }
    #[cfg(unix)]
    #[test]
    fn notebook_parent_symlink_is_rejected_before_following_it() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("target");
        fs::create_dir(&target).unwrap();
        std::os::unix::fs::symlink(&target, root.path().join("link")).unwrap();
        assert!(validate_local_file_path(&root.path().join("link/file.csv")).is_err());
    }
}
