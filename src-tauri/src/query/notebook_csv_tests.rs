use super::*;
use crate::data::{
    notebook_snapshot::{self, SnapshotColumn},
    DataSource,
};
use crate::domain::{CsvProfileMode, HeaderMode, QueryPlan};

fn input(directory: &std::path::Path) -> Arc<DataSource> {
    let path = directory.join("owned-source.csv");
    std::fs::write(&path, "id,amount\n001,1.20\n002,\n003,rare\n").unwrap();
    let mut source = DataSource::open(&path).unwrap();
    source.configure_csv(HeaderMode::Present).unwrap();
    let mut profile = source.active_csv_profile().unwrap();
    profile.mode = CsvProfileMode::AllText;
    Arc::new(source.prepare_csv_profile(&profile).unwrap())
}
fn columns() -> Vec<SnapshotColumn> {
    vec![SnapshotColumn {
        id: "c0".into(),
        name: "amount".into(),
        logical_type: "String".into(),
        nullable: true,
    }]
}
fn ready(service: &Arc<QueryService>, document: &str, session: &str) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    loop {
        let status = service
            .csv_preparation_status(document, session)
            .unwrap()
            .unwrap();
        if status.state == CsvPreparationState::Ready {
            return;
        }
        assert!(
            !matches!(
                status.state,
                CsvPreparationState::Failed | CsvPreparationState::Cancelled
            ),
            "{:?}",
            status.error
        );
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
}

#[test]
fn notebook_file_plan_lease_preserves_sorted_rows_after_live_view_release() {
    let directory = tempfile::tempdir().unwrap();
    let service = Arc::new(QueryService::open(directory.path(), 256 * 1024 * 1024).unwrap());
    let source = input(directory.path());
    let spec = source.query_source_spec().unwrap();
    service
        .prepare_csv_session("plan-doc", "plan-session", spec.clone())
        .unwrap();
    ready(&service, "plan-doc", "plan-session");
    let prepared = service
        .source_with_ready_csv_artifact("plan-doc", "plan-session", spec)
        .unwrap();
    let request = ExecuteQueryRequest {
        document_id: "plan-doc".into(),
        session_id: "plan-session".into(),
        query_id: "sorted-plan".into(),
        task_id: "plan-task".into(),
        plan: QueryPlan {
            filters: vec![],
            search: None,
            sort: vec![crate::domain::QuerySort {
                column_id: "amount".into(),
                direction: crate::domain::QuerySortDirection::Descending,
                nulls_last: true,
            }],
            projection: vec![],
        },
    };
    service.execute(request.clone(), prepared).unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    loop {
        let status = service
            .status(
                &request.document_id,
                &request.session_id,
                &request.query_id,
                &request.task_id,
            )
            .unwrap();
        if status.state == QueryTaskState::Complete {
            break;
        }
        assert!(
            !matches!(
                status.state,
                QueryTaskState::Failed | QueryTaskState::Cancelled
            ),
            "{:?}",
            status.error
        );
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let plan = service
        .capture_notebook_file_plan("plan-doc", "plan-session", "sorted-plan")
        .unwrap();
    let before = plan
        .result
        .read_copy_projected(0, 3, &["amount".into()])
        .unwrap();
    service.drop_session("plan-doc", "plan-session").unwrap();
    assert!(service
        .result("plan-doc", "plan-session", "sorted-plan")
        .is_err());
    let captured = service
        .capture_notebook_file_with_plan(
            "plan-doc",
            "plan-session",
            source,
            Some(&plan),
            &["amount".into()],
            &columns(),
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
    drop(plan);
    let reader = notebook_snapshot::chart_reader(captured, &["amount".into()]).unwrap();
    assert_eq!(
        reader.read_rows(0, 3, &["amount".into()]).unwrap().rows,
        before.rows
    );
    drop(reader);
    assert_eq!(service.usage().unwrap().active_queries, 0);
}
#[test]
fn notebook_csv_private_prepare_owns_closed_generation_and_releases_last_lease() {
    let directory = tempfile::tempdir().unwrap();
    let service = Arc::new(QueryService::open(directory.path(), 256 * 1024 * 1024).unwrap());
    let source = input(directory.path());
    // No live document/preparation registry entry exists: only the captured Arc
    // and its original generation/configuration remain.
    let mut states = Vec::new();
    let captured = service
        .capture_notebook_file(
            "closed-document",
            "closed-session",
            Arc::clone(&source),
            None,
            &["amount".into()],
            &columns(),
            &AtomicBool::new(false),
            &mut |status| {
                states.push(status.state);
                Ok(())
            },
        )
        .unwrap();
    assert_eq!(captured.row_count(), 3);
    assert!(states.contains(&CsvPreparationState::Ready));
    assert!(service.csv_preparations.lock().unwrap().is_empty());
    let reader =
        notebook_snapshot::chart_reader(Arc::clone(&captured), &["amount".into()]).unwrap();
    drop(captured);
    drop(source);
    let page = reader.read_rows(0, 3, &["amount".into()]).unwrap();
    assert_eq!(page.rows[0][0].display.as_deref(), Some("1.20"));
    assert_eq!(page.rows[1][0].display.as_deref(), Some(""));
    assert_eq!(page.rows[2][0].display.as_deref(), Some("rare"));
    assert!(service.usage().unwrap().active_queries > 0);
    drop(reader);
    assert_eq!(service.usage().unwrap().active_queries, 0);
    assert_eq!(service.usage().unwrap().csv_cache_active_entries, 0);
}

#[test]
fn notebook_csv_reuses_ready_artifact_and_cancel_never_cancels_its_live_owner() {
    let directory = tempfile::tempdir().unwrap();
    let service = Arc::new(QueryService::open(directory.path(), 256 * 1024 * 1024).unwrap());
    let source = input(directory.path());
    service
        .prepare_csv_session("live", "generation", source.query_source_spec().unwrap())
        .unwrap();
    ready(&service, "live", "generation");
    let shared = service
        .csv_preparations
        .lock()
        .unwrap()
        .get(&("live".into(), "generation".into()))
        .cloned()
        .unwrap();
    let before = preparation_status(&shared).unwrap().source_read_bytes;
    let captured = service
        .capture_notebook_file(
            "live",
            "generation",
            Arc::clone(&source),
            None,
            &["amount".into()],
            &columns(),
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
    assert_eq!(captured.row_count(), 3);
    assert_eq!(service.csv_preparations.lock().unwrap().len(), 1);
    assert_eq!(
        preparation_status(&shared).unwrap().source_read_bytes,
        before
    );
    drop(captured);
    let cancel = AtomicBool::new(false);
    let outcome = service.capture_notebook_file(
        "live",
        "generation",
        Arc::clone(&source),
        None,
        &["amount".into()],
        &columns(),
        &cancel,
        &mut |_| {
            cancel.store(true, Ordering::Release);
            Ok(())
        },
    );
    assert!(outcome.is_err());
    assert_eq!(outcome.err().unwrap().code, DataErrorCode::TaskCancelled);
    assert!(!shared.cancel.load(Ordering::Acquire));
    assert_eq!(
        preparation_status(&shared).unwrap().state,
        CsvPreparationState::Ready
    );
    service.drop_session("live", "generation").unwrap();
    drop(shared);
    // The live UI owner has gone. The private owner restores the same persistent
    // cache without another source scan, then releases its registry task.
    let mut scanned = 0;
    let captured = service
        .capture_notebook_file(
            "live",
            "generation",
            source,
            None,
            &["amount".into()],
            &columns(),
            &AtomicBool::new(false),
            &mut |s| {
                scanned = s.source_read_bytes;
                Ok(())
            },
        )
        .unwrap();
    assert_eq!(scanned, 0);
    assert!(service.csv_preparations.lock().unwrap().is_empty());
    drop(captured);
    assert_eq!(service.usage().unwrap().active_queries, 0);
}

#[test]
fn notebook_csv_private_cancel_removes_task_and_active_storage() {
    let directory = tempfile::tempdir().unwrap();
    let service = Arc::new(QueryService::open(directory.path(), 256 * 1024 * 1024).unwrap());
    let source = input(directory.path());
    let cancel = AtomicBool::new(false);
    let outcome = service.capture_notebook_file(
        "closed",
        "closed",
        source,
        None,
        &["amount".into()],
        &columns(),
        &cancel,
        &mut |_| {
            cancel.store(true, Ordering::Release);
            Ok(())
        },
    );
    assert!(outcome.is_err());
    assert_eq!(outcome.err().unwrap().code, DataErrorCode::TaskCancelled);
    assert!(service.csv_preparations.lock().unwrap().is_empty());
    assert_eq!(service.usage().unwrap().active_queries, 0);
    assert_eq!(service.usage().unwrap().csv_cache_active_entries, 0);
}
