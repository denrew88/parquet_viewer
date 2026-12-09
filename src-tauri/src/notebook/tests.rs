//! Runs independently authored fixtures through the real validators.
use super::{archive, model::Workspace, transaction::Transaction};
use serde_json::Value;
use std::{collections::HashMap, fs, path::PathBuf, sync::atomic::AtomicBool};

#[path = "boundary_tests.rs"]
mod boundary_tests;

pub(super) fn root() -> PathBuf {
    std::env::var_os("DATA_VIEWER_P26_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::current_dir()
                .unwrap()
                .ancestors()
                .find(|p| p.join("AGENTS.md").is_file())
                .expect("Notebook tests require the project root")
                .to_path_buf()
        })
}
fn cases(name: &str) -> Vec<Value> {
    let path = root().join("fixtures/phase-26/security-v1.json");
    let fixture: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    let key = match name {
        "model-cases.json" => "modelCases",
        "archive-cases.json" => "archiveCases",
        _ => "pathCases",
    };
    fixture[key].as_array().unwrap().clone()
}

#[test]
fn notebook_independent_model_archive_and_pure_path_cases() {
    for case in cases("model-cases.json") {
        let actual = Workspace::parse(&serde_json::to_vec(&case["workspace"]).unwrap(), true);
        assert_eq!(
            actual.is_ok(),
            case["accepted"].as_bool().unwrap(),
            "{}: {:?}",
            case["name"],
            actual.err()
        );
    }
    for case in cases("archive-cases.json") {
        use base64::Engine;
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("case.dvnb");
        fs::write(
            &path,
            base64::engine::general_purpose::STANDARD
                .decode(case["bytesBase64"].as_str().unwrap())
                .unwrap(),
        )
        .unwrap();
        let actual = archive::ValidatedArchive::open(&path, &AtomicBool::new(false));
        assert_eq!(
            actual.is_ok(),
            case["accepted"].as_bool().unwrap(),
            "{}",
            case["name"]
        );
    }
    for case in cases("path-cases.json") {
        // Pure spelling checks only: hostile remote strings never reach IO.
        let actual =
            crate::platform::notebook_paths::windows_local_spelling(case["path"].as_str().unwrap());
        assert_eq!(
            actual,
            case["accepted"].as_bool().unwrap(),
            "{}",
            case["path"]
        );
    }
}

#[test]
fn notebook_resized_card_roundtrip_and_duplicate_json_rejection() {
    let case = cases("model-cases.json")
        .into_iter()
        .find(|c| c["name"] == "valid-resized-percent-min-height")
        .unwrap();
    let bytes = serde_json::to_vec(&case["workspace"]).unwrap();
    let workspace = Workspace::parse(&bytes, true).unwrap();
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("매출분석.dvnb");
    let cancel = AtomicBool::new(false);
    let mut transaction = Transaction::begin(&path, None, &cancel).unwrap();
    archive::write(
        transaction.file(),
        &workspace,
        &HashMap::new(),
        16 * 1024 * 1024,
        &cancel,
        &mut |_| Ok(()),
    )
    .unwrap();
    transaction.commit(&cancel).unwrap();
    let restored = archive::ValidatedArchive::open(&path, &cancel).unwrap();
    assert_eq!(
        restored.workspace.state["charts"][0]["cards"][0]["width"],
        50
    );
    assert_eq!(
        restored.workspace.state["charts"][0]["cards"][0]["height"],
        170
    );
    let duplicate = String::from_utf8(bytes)
        .unwrap()
        .replace("\"kind\":null", "\"kind\":123,\"kind\":null");
    assert!(Workspace::parse(duplicate.as_bytes(), true).is_err());
}
