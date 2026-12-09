use std::{
    collections::VecDeque,
    ffi::OsString,
    path::{Path, PathBuf},
    sync::Mutex,
};

use crate::commands::{OpenOrigin, OpenPathsRequest};

#[derive(Debug, Default)]
pub struct PendingOpenQueue {
    requests: Mutex<VecDeque<OpenPathsRequest>>,
}

impl PendingOpenQueue {
    pub fn is_empty(&self) -> bool {
        self.requests
            .lock()
            .map(|requests| requests.is_empty())
            .unwrap_or(false)
    }
    pub fn push(&self, request: OpenPathsRequest) {
        if let Ok(mut requests) = self.requests.lock() {
            requests.push_back(request);
        }
    }

    pub fn drain(&self) -> Vec<OpenPathsRequest> {
        self.requests
            .lock()
            .map(|mut requests| requests.drain(..).collect())
            .unwrap_or_default()
    }
}

pub fn normalize_path_operands(
    args: impl IntoIterator<Item = OsString>,
    cwd: &Path,
) -> Vec<PathBuf> {
    args.into_iter()
        .filter(|argument| !argument.to_string_lossy().starts_with('-'))
        .map(PathBuf::from)
        .map(|path| {
            if path.is_absolute() {
                path
            } else {
                cwd.join(path)
            }
        })
        .collect()
}

pub fn startup_request(request_id: String) -> Option<OpenPathsRequest> {
    let cwd = std::env::current_dir().unwrap_or_default();
    let paths = normalize_path_operands(std::env::args_os().skip(1), &cwd);
    (!paths.is_empty()).then_some(OpenPathsRequest {
        request_id,
        origin: OpenOrigin::StartupArg,
        paths,
    })
}

/// Notebook operands are routed to the transactional notebook opener rather
/// than passed to the tabular format registry.
pub(crate) fn take_notebook_paths(
    paths: &mut Vec<PathBuf>,
) -> Result<Vec<PathBuf>, crate::domain::DataError> {
    let count = paths
        .iter()
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("dvnb"))
        })
        .count();
    if count > 1 || (count == 1 && paths.len() != 1) {
        paths.clear();
        return Err(crate::domain::DataError::invalid_request(
            "Open one notebook per window, then add data files with Open file.",
        ));
    }
    let mut notebooks = Vec::new();
    paths.retain(|path| {
        if path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("dvnb"))
        {
            let mut normalized = PathBuf::new();
            for component in path.components() {
                match component {
                    std::path::Component::CurDir => {}
                    std::path::Component::ParentDir => {
                        normalized.pop();
                    }
                    _ => normalized.push(component.as_os_str()),
                }
            }
            notebooks.push(normalized);
            false
        } else {
            true
        }
    });
    Ok(notebooks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notebook_operands_keep_unicode_and_reject_ambiguous_workspace_replacement() {
        let mut paths = vec![PathBuf::from("C:/한글 폴더/매출분석.DVNB")];
        assert_eq!(
            take_notebook_paths(&mut paths).unwrap(),
            vec![PathBuf::from("C:/한글 폴더/매출분석.DVNB")]
        );
        assert!(paths.is_empty());
        for mut paths in [
            vec![PathBuf::from("C:/a.dvnb"), PathBuf::from("C:/a.csv")],
            vec![PathBuf::from("C:/a.dvnb"), PathBuf::from("C:/b.dvnb")],
        ] {
            assert!(take_notebook_paths(&mut paths).is_err());
            assert!(paths.is_empty());
        }
        let mut data = vec![PathBuf::from("C:/a.csv"), PathBuf::from("C:/b.parquet")];
        assert!(take_notebook_paths(&mut data).unwrap().is_empty());
        assert_eq!(data.len(), 2);
    }

    #[test]
    fn argv_paths_preserve_spaces_unicode_and_resolve_relative_to_cwd() {
        let cwd = Path::new("C:/fixture root");
        let paths = normalize_path_operands(
            [
                OsString::from("--ignored"),
                OsString::from("공백 파일.csv"),
                OsString::from("C:/절대 경로/data.parquet"),
            ],
            cwd,
        );

        assert_eq!(paths[0], cwd.join("공백 파일.csv"));
        assert_eq!(paths[1], PathBuf::from("C:/절대 경로/data.parquet"));
    }

    #[test]
    fn no_operands_is_an_empty_request_list() {
        assert!(normalize_path_operands(Vec::<OsString>::new(), Path::new("C:/cwd")).is_empty());
    }
}
