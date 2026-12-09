//! Versioned notebook storage. All archive paths and data stay behind Rust IPC.
pub(crate) mod archive;
pub(crate) mod jupyter;
pub(crate) mod model;
pub(crate) mod parquet_guard;
pub(crate) mod service;
#[cfg(test)]
mod tests;
pub(crate) mod transaction;
pub(crate) mod wire;
