//! Bounded DuckDB query execution and result lifecycle.

pub(crate) mod chart;
mod engine;
#[cfg(test)]
mod phase13_large_tests;
mod sql;

pub use engine::column_values::{
    ColumnValuesCopyRequest, ColumnValuesPageRequest, ColumnValuesPageResponse, ColumnValuesStatus,
    StartColumnValuesRequest,
};
pub use engine::sql_workspace::try_run_sql_worker_from_args;
pub(crate) use engine::sql_workspace::{
    NotebookExecutionSource, SqlNotebookLease, StagedNotebookSql,
};
pub(crate) use engine::NotebookFilePlanLease;
#[allow(unused_imports)]
pub use engine::{CsvPreparationState, CsvPreparationStatus, QueryService};
