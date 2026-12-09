//! Notebook profile restore must not reuse the interactive full-validation path.
use super::*;
use crate::domain::{CsvConversionFailurePolicy, DataErrorCode};

fn custom_integer(source: &CsvSource, policy: CsvConversionFailurePolicy) -> CsvParsingProfile {
    let mut profile = source.active_profile();
    profile.generation += 1;
    profile.mode = CsvProfileMode::Custom;
    profile.columns[0].target_type = CsvTargetType::Int64;
    profile.columns[0].failure_policy = policy;
    profile
}

#[test]
fn notebook_csv_restore_default_is_bounded_and_never_scans_large_tail() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("large-tail.csv");
    let mut file = File::create(&path).unwrap();
    writeln!(file, "n").unwrap();
    for index in 0..10_001 {
        writeln!(file, "{index}").unwrap();
    }
    // Beyond the bounded bootstrap, this tail is an oversized logical record.
    // A mistaken full profile scan would fail, not merely run a little slower.
    file.set_len(PREPARATION_COORDINATOR_FILE_THRESHOLD + 1)
        .unwrap();
    drop(file);
    let source = CsvSource::open(&path, HeaderMode::Present).unwrap();
    assert!(source.worker.is_none());
    let profile = source.active_profile();
    let before = source.read_page_projected(0, 2, None).unwrap();
    let mut updates = Vec::new();
    let restored = source
        .prepare_notebook_profile(&profile, &AtomicBool::new(false), &mut |rows, bytes| {
            updates.push((rows, bytes));
            Ok(())
        })
        .unwrap();
    assert_eq!(updates, [(0, 0)]);
    assert!(restored.worker.is_none());
    assert_eq!(restored.active_profile(), profile);
    assert_eq!(
        restored.read_page_projected(0, 2, None).unwrap().rows,
        before.rows
    );
    let mut called = false;
    assert_eq!(
        source
            .prepare_notebook_profile(&profile, &AtomicBool::new(true), &mut |_, _| {
                called = true;
                Ok(())
            })
            .unwrap_err()
            .code,
        DataErrorCode::TaskCancelled
    );
    assert!(!called);
}

#[test]
fn notebook_csv_restore_deferred_invalid_and_null_match_normal_apply_on_read() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("deferred.csv");
    let mut file = std::io::BufWriter::new(File::create(&path).unwrap());
    writeln!(file, "n,label").unwrap();
    for row in 0..12_000 {
        writeln!(
            file,
            "{},row-{row}",
            if row == 11_001 {
                "bad".into()
            } else {
                row.to_string()
            }
        )
        .unwrap();
    }
    file.flush().unwrap();
    drop(file);
    let source = CsvSource::open(&path, HeaderMode::Present).unwrap();
    let original = source.active_profile();
    for (policy, state) in [
        (
            CsvConversionFailurePolicy::PreserveInvalid,
            DataValueState::Invalid,
        ),
        (CsvConversionFailurePolicy::AsNull, DataValueState::Null),
    ] {
        let profile = custom_integer(&source, policy);
        let mut scanned = 0;
        let restored = source
            .prepare_notebook_profile(&profile, &AtomicBool::new(false), &mut |rows, _| {
                scanned += rows;
                Ok(())
            })
            .unwrap();
        assert_eq!(scanned, 0);
        let normal = source.prepare_profile(&profile).unwrap();
        let restored_page = restored
            .read_page_projected(11_000, 3, Some(&["n".into()]))
            .unwrap();
        let normal_page = normal
            .read_page_projected(11_000, 3, Some(&["n".into()]))
            .unwrap();
        assert_eq!(restored_page.rows, normal_page.rows);
        assert_eq!(restored_page.rows[1][0].state, state);
        assert_eq!(source.active_profile(), original);
    }
}

#[test]
fn notebook_csv_restore_fail_validates_entire_input_and_preserves_original_on_failure() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("fail.csv");
    fs::write(&path, "n\n1\n2\nbad\n3\n").unwrap();
    let source = CsvSource::open(&path, HeaderMode::Present).unwrap();
    let original = source.active_profile();
    let profile = custom_integer(&source, CsvConversionFailurePolicy::Fail);
    let mut rows = 0;
    let error = source
        .prepare_notebook_profile(&profile, &AtomicBool::new(false), &mut |count, _| {
            rows = count;
            Ok(())
        })
        .unwrap_err();
    let normal = source.prepare_profile(&profile).unwrap_err();
    assert_eq!(rows, 4);
    assert_eq!(error.code, DataErrorCode::InvalidRequest);
    assert_eq!(error.message, normal.message);
    assert_eq!(source.active_profile(), original);
    assert_eq!(fs::read_to_string(&path).unwrap(), "n\n1\n2\nbad\n3\n");
}

#[test]
fn notebook_csv_restore_fail_streams_once_and_cancels_after_bounded_progress() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("cancel-fail.csv");
    let mut file = std::io::BufWriter::new(File::create(&path).unwrap());
    writeln!(file, "n,padding").unwrap();
    let padding = "x".repeat(1024);
    for row in 0..4_000 {
        writeln!(file, "{row},{padding}").unwrap();
    }
    file.flush().unwrap();
    drop(file);
    let size = fs::metadata(&path).unwrap().len();
    let source = CsvSource::open(&path, HeaderMode::Present).unwrap();
    let original = source.active_profile();
    let profile = custom_integer(&source, CsvConversionFailurePolicy::Fail);
    let mut complete = Vec::new();
    let restored = source
        .prepare_notebook_profile(&profile, &AtomicBool::new(false), &mut |rows, bytes| {
            complete.push((rows, bytes));
            Ok(())
        })
        .unwrap();
    assert_eq!(complete.last(), Some(&(4_000, size)));
    assert!(complete
        .windows(2)
        .all(|pair| pair[0].0 <= pair[1].0 && pair[0].1 <= pair[1].1));
    assert_eq!(
        restored
            .read_page_projected(0, 2, Some(&["n".into()]))
            .unwrap()
            .rows[1][0]
            .display
            .as_deref(),
        Some("1")
    );
    drop(restored);
    let cancel = AtomicBool::new(false);
    let mut active = None;
    let error = source
        .prepare_notebook_profile(&profile, &cancel, &mut |rows, bytes| {
            if rows > 0 {
                active = Some((rows, bytes));
                cancel.store(true, Ordering::Release);
            }
            Ok(())
        })
        .unwrap_err();
    assert_eq!(error.code, DataErrorCode::TaskCancelled);
    let (rows, bytes) = active.unwrap();
    assert!(rows > 0 && rows < 4_000);
    assert!((1024 * 1024..1024 * 1024 + MAX_RECORD_BYTES).contains(&bytes));
    assert!(bytes < size);
    assert_eq!(source.active_profile(), original);
    assert_eq!(
        source
            .read_page_projected(0, 2, Some(&["n".into()]))
            .unwrap()
            .rows
            .len(),
        2
    );
    assert_eq!(fs::metadata(&path).unwrap().len(), size);
}

#[test]
fn notebook_csv_restore_rejects_invalid_resolved_options_without_publication() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("options.csv");
    fs::write(&path, "amount\n1.5\n2.5\n").unwrap();
    let source = CsvSource::open(&path, HeaderMode::Present).unwrap();
    let original = source.active_profile();
    let mut profile = original.clone();
    profile.columns[0].decimal_separator = ".".into();
    profile.columns[0].thousand_separator = Some(".".into());
    let error = source
        .prepare_notebook_profile(&profile, &AtomicBool::new(false), &mut |_, _| Ok(()))
        .unwrap_err();
    assert!(error
        .message
        .contains("Decimal and thousand separators must differ"));
    assert_eq!(source.active_profile(), original);
}
