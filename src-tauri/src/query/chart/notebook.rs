//! Notebook ownership is separate from card ownership. A capture pins its Block.
use super::*;
use crate::data::notebook_snapshot::{
    self, NotebookBatchSource, SnapshotColumn, SnapshotFile, SnapshotInfo, SnapshotProgress,
};
use crate::storage::QueryTempLease;
use std::path::Path;

pub(crate) struct BlockNotebookLease {
    // Keep selection reference leases alive even when its last card is deleted.
    _block: Arc<Block>,
    source: Arc<dyn NotebookBatchSource>,
    projection: Vec<usize>,
    columns: Vec<SnapshotColumn>,
    range: (u64, u64),
}
pub(crate) struct StagedNotebookBlock {
    id: String,
    block: Arc<Block>,
}
impl StagedNotebookBlock {
    pub(crate) fn set_origin_row_start(&mut self, start: u64) -> Result<(), DataError> {
        if start > 9_007_199_254_740_991
            || start.saturating_add(self.block.row_count) > 9_007_199_254_740_991
        {
            return Err(invalid(
                "Notebook selection origin exceeds exact row coordinates.",
            ));
        }
        Arc::get_mut(&mut self.block)
            .ok_or_else(|| invalid("Notebook selected block already has shared ownership."))?
            .origin_row_start = start;
        Ok(())
    }
}
impl BlockNotebookLease {
    pub(crate) fn from_file_source(
        source: Arc<dyn NotebookBatchSource>,
        columns: &[SnapshotColumn],
        range: (u64, u64),
        execution_sources: Vec<crate::query::NotebookExecutionSource>,
    ) -> Result<Self, DataError> {
        notebook_snapshot::validate_columns(columns)?;
        if columns.len() > 64
            || range.0 >= range.1
            || range.1 > source.row_count()
            || range.1 > 9_007_199_254_740_991
        {
            return Err(invalid(
                "Notebook file selection is outside its frozen source.",
            ));
        }
        let keys = columns.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
        let reader = notebook_snapshot::chart_reader(Arc::clone(&source), &keys)?;
        let bytes = std::mem::size_of::<Block>()
            + keys.iter().map(String::len).sum::<usize>()
            + serde_json::to_vec(&execution_sources)
                .map_err(|e| DataError::invalid_request(e.to_string()))?
                .len();
        if bytes > MAX_BLOCK_BYTES {
            return Err(invalid(
                "Notebook file-selection metadata exceeds its bound.",
            ));
        }
        let block = Arc::new(Block {
            columns: keys,
            rows: Vec::new(),
            reference: Some(reader),
            row_count: range.1 - range.0,
            bytes,
            row_start: range.0,
            origin_row_start: range.0,
            execution_sources,
        });
        Ok(Self {
            _block: block,
            source,
            projection: (0..columns.len()).collect(),
            columns: columns.to_vec(),
            range,
        })
    }
    pub(crate) fn execution_sources(&self) -> &[crate::query::NotebookExecutionSource] {
        &self._block.execution_sources
    }
    pub(crate) fn origin_row_start(&self) -> u64 {
        self._block.origin_row_start
    }
    pub(crate) fn rows(&self) -> u64 {
        self.range.1 - self.range.0
    }
    pub(crate) fn write_parquet(
        &self,
        path: &Path,
        cancel: &AtomicBool,
        progress: &mut SnapshotProgress<'_>,
    ) -> Result<SnapshotInfo, DataError> {
        notebook_snapshot::write_parquet(
            self.source.as_ref(),
            path,
            &self.projection,
            &self.columns,
            Some(self.range),
            cancel,
            progress,
        )
    }
}
impl ChartStore {
    pub(crate) fn compute_notebook_reader(
        &self,
        request: &ChartRequest,
        reader: Arc<dyn CopyRowReader>,
    ) -> Result<ChartData, DataError> {
        let projection = request.projection()?;
        let job = self.begin(&request.request_id, false)?;
        let input = Input::Live {
            reader,
            projected: None,
        };
        let output = self.detail.overview(request, &projection, &input, &job)?;
        job.check()?;
        Ok(output)
    }
    pub(crate) fn compute_notebook_block(
        &self,
        request: &ChartRequest,
        lease: &BlockNotebookLease,
    ) -> Result<ChartData, DataError> {
        let projection = request.projection()?;
        let job = self.begin(&request.request_id, false)?;
        let indices = projection
            .columns
            .iter()
            .map(|id| {
                lease
                    ._block
                    .columns
                    .iter()
                    .position(|c| c == id)
                    .ok_or_else(|| invalid("Notebook chart column is outside its frozen block."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let input = Input::Block {
            block: Arc::clone(&lease._block),
            indices,
        };
        let output = self.detail.overview(request, &projection, &input, &job)?;
        job.check()?;
        Ok(output)
    }
    pub(crate) fn compute_notebook_reader_detail(
        &self,
        request: &ChartRequest,
        reader: Arc<dyn CopyRowReader>,
        detail: &ChartDetail,
        temp: Option<&crate::storage::QueryTempManager>,
    ) -> Result<ChartData, DataError> {
        let projection = request.projection()?;
        let job = self.begin(&request.request_id, false)?;
        let input = Input::Live {
            reader,
            projected: None,
        };
        let output = self
            .detail
            .compute(request, &projection, &input, &job, detail, temp)?;
        job.check()?;
        Ok(output)
    }
    pub(crate) fn compute_notebook_block_detail(
        &self,
        request: &ChartRequest,
        lease: &BlockNotebookLease,
        detail: &ChartDetail,
        temp: Option<&crate::storage::QueryTempManager>,
    ) -> Result<ChartData, DataError> {
        let projection = request.projection()?;
        let job = self.begin(&request.request_id, false)?;
        let indices = projection
            .columns
            .iter()
            .map(|id| {
                lease
                    ._block
                    .columns
                    .iter()
                    .position(|c| c == id)
                    .ok_or_else(|| invalid("Notebook chart column is outside its frozen block."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let input = Input::Block {
            block: Arc::clone(&lease._block),
            indices,
        };
        let output = self
            .detail
            .compute(request, &projection, &input, &job, detail, temp)?;
        job.check()?;
        Ok(output)
    }
    pub(crate) fn capture_notebook_block(
        &self,
        id: &str,
        columns: &[SnapshotColumn],
    ) -> Result<BlockNotebookLease, DataError> {
        validate_id(id)?;
        notebook_snapshot::validate_columns(columns)?;
        let block = self
            .lock()?
            .blocks
            .get(id)
            .cloned()
            .ok_or_else(|| invalid("Notebook selected block is no longer available."))?;
        if columns.len() != block.columns.len() {
            return Err(invalid(
                "Notebook selection schema does not match its captured columns.",
            ));
        }
        let (source, projection, range): (Arc<dyn NotebookBatchSource>, Vec<usize>, (u64, u64)) =
            match &block.reference {
                Some(reader) => {
                    let source = reader.notebook_source().ok_or_else(|| {
                        invalid("Notebook selection has no native typed snapshot source.")
                    })?;
                    let schema = source.schema();
                    let projection = block
                        .columns
                        .iter()
                        .map(|id| {
                            schema.index_of(id).map_err(|_| {
                                invalid(
                                    "Notebook selection column is missing from its native schema.",
                                )
                            })
                        })
                        .collect::<Result<Vec<_>, _>>()?;
                    (
                        source,
                        projection,
                        (block.row_start, block.row_start + block.row_count),
                    )
                }
                None => {
                    let source =
                        Arc::new(notebook_snapshot::memory_snapshot(columns, &block.rows)?);
                    (source, (0..columns.len()).collect(), (0, block.row_count))
                }
            };
        if range.1 > source.row_count() {
            return Err(invalid(
                "Notebook selected block is outside its native snapshot.",
            ));
        }
        Ok(BlockNotebookLease {
            _block: block,
            source,
            projection,
            columns: columns.to_vec(),
            range,
        })
    }

    /// Import owns the extracted managed lease through its disk-backed reader.
    /// The caller controls the fresh runtime ID; saved persistent IDs stay in its map.
    pub(crate) fn stage_notebook_block(
        &self,
        id: &str,
        path: &Path,
        columns: &[SnapshotColumn],
        rows: u64,
        owner: Arc<QueryTempLease>,
        cancel: &AtomicBool,
    ) -> Result<StagedNotebookBlock, DataError> {
        validate_id(id)?;
        if rows == 0 || columns.is_empty() || columns.len() > 64 {
            return Err(invalid(
                "Notebook selection must have rows and 1..64 columns.",
            ));
        }
        notebook_snapshot::check(cancel)?;
        let source = SnapshotFile::open_checked(path, columns, rows, Some(owner), cancel)?;
        // Validate every compressed batch before publishing. This also detects
        // corrupt data pages rather than accepting a valid-looking footer only.
        source.visit(cancel, &mut |_| Ok(()))?;
        let bytes =
            std::mem::size_of::<Block>() + columns.iter().map(|c| c.id.len()).sum::<usize>();
        let block = Arc::new(Block {
            columns: columns.iter().map(|c| c.id.clone()).collect(),
            rows: Vec::new(),
            reference: Some(Arc::new(source)),
            row_count: rows,
            bytes,
            row_start: 0,
            origin_row_start: 0,
            execution_sources: Vec::new(),
        });
        notebook_snapshot::check(cancel)?;
        Ok(StagedNotebookBlock {
            id: id.to_owned(),
            block,
        })
    }
    pub(crate) fn publish_notebook_blocks(
        &self,
        staged: Vec<StagedNotebookBlock>,
    ) -> Result<(), DataError> {
        self.publish_notebook_blocks_scoped(staged, true)
    }
    pub(crate) fn publish_notebook_blocks_scoped(
        &self,
        staged: Vec<StagedNotebookBlock>,
        allow_replace_overlap: bool,
    ) -> Result<(), DataError> {
        let mut state = self.lock()?;
        let bytes = staged.iter().map(|s| s.block.bytes).sum::<usize>();
        let multiplier = if allow_replace_overlap { 2 } else { 1 };
        if state.closed
            || staged.len() > MAX_BLOCKS
            || state.blocks.len().saturating_add(staged.len()) > MAX_BLOCKS * multiplier
            || state.block_bytes.saturating_add(bytes) > MAX_STORED_BLOCK_BYTES * multiplier
        {
            return Err(invalid(
                "Opening this notebook exceeds shared selected-block storage limits; close unused selections or another notebook first.",
            ));
        }
        let mut ids = std::collections::HashSet::new();
        if staged
            .iter()
            .any(|s| state.blocks.contains_key(&s.id) || !ids.insert(s.id.clone()))
        {
            return Err(invalid(
                "Notebook staged selected-block identities conflict.",
            ));
        }
        state.block_bytes += bytes;
        for item in staged {
            state.blocks.insert(item.id, item.block);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ValueKind;
    include!("notebook_oracle_cases.rs");
    struct Rows {
        columns: Vec<String>,
        rows: Vec<Vec<DataValue>>,
    }
    impl CopyRowReader for Rows {
        fn read_rows(
            &self,
            offset: u64,
            limit: usize,
            columns: &[String],
        ) -> Result<DataPage, DataError> {
            let indices = columns
                .iter()
                .map(|id| {
                    self.columns
                        .iter()
                        .position(|c| c == id)
                        .ok_or_else(|| invalid("Oracle column missing"))
                })
                .collect::<Result<Vec<_>, _>>()?;
            let end = (offset as usize + limit).min(self.rows.len());
            Ok(DataPage {
                offset,
                limit,
                total_rows: Some(self.rows.len() as u64),
                has_more: end < self.rows.len(),
                columns: columns.to_vec(),
                rows: self.rows[offset as usize..end]
                    .iter()
                    .map(|r| indices.iter().map(|i| r[*i].clone()).collect())
                    .collect(),
            })
        }
    }
    #[test]
    fn notebook_additive_blocks_keep_normal_global_cap_and_existing_data_on_failure() {
        let directory = tempfile::tempdir().unwrap();
        let manager =
            crate::storage::QueryTempManager::open(directory.path(), 256 * 1024 * 1024).unwrap();
        let owner = Arc::new(manager.allocate("notebook", "owner-cap").unwrap());
        let path = owner.path().join("block.parquet");
        let columns = vec![SnapshotColumn {
            id: "c0".into(),
            name: "value".into(),
            logical_type: "Int64".into(),
            nullable: true,
        }];
        let rows = vec![vec![DataValue::displayed(ValueKind::Int, "9")]];
        let source = notebook_snapshot::memory_snapshot(&columns, &rows).unwrap();
        notebook_snapshot::write_parquet(
            &source,
            &path,
            &[0],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let store = ChartStore::default();
        let stages = (0..MAX_BLOCKS)
            .map(|index| {
                store
                    .stage_notebook_block(
                        &format!("owner-block-{index}"),
                        &path,
                        &columns,
                        1,
                        Arc::clone(&owner),
                        &AtomicBool::new(false),
                    )
                    .unwrap()
            })
            .collect();
        store.publish_notebook_blocks_scoped(stages, false).unwrap();
        let extra = store
            .stage_notebook_block(
                "overflow-block",
                &path,
                &columns,
                1,
                Arc::clone(&owner),
                &AtomicBool::new(false),
            )
            .unwrap();
        assert!(store
            .publish_notebook_blocks_scoped(vec![extra], false)
            .is_err());
        assert!(store
            .preview_block("overflow-block", 1, &["c0".into()])
            .is_err());
        assert_eq!(
            store
                .preview_block("owner-block-0", 1, &["c0".into()])
                .unwrap()
                .rows[0][0]
                .display
                .as_deref(),
            Some("9")
        );
        store.release("owner-block-0").unwrap();
        let replacement = store
            .stage_notebook_block(
                "after-close",
                &path,
                &columns,
                1,
                owner,
                &AtomicBool::new(false),
            )
            .unwrap();
        store
            .publish_notebook_blocks_scoped(vec![replacement], false)
            .unwrap();
        assert_eq!(
            store
                .preview_block("after-close", 1, &["c0".into()])
                .unwrap()
                .rows
                .len(),
            1
        );
    }
    #[test]
    fn notebook_restored_block_keeps_logical_origin_and_physical_snapshot_offset_independent() {
        let directory = tempfile::tempdir().unwrap();
        let manager =
            crate::storage::QueryTempManager::open(directory.path(), 256 * 1024 * 1024).unwrap();
        let owner = Arc::new(manager.allocate("notebook", "origin").unwrap());
        let path = owner.path().join("block.parquet");
        let columns = vec![
            SnapshotColumn {
                id: "c0".into(),
                name: "x".into(),
                logical_type: "Int64".into(),
                nullable: true,
            },
            SnapshotColumn {
                id: "c1".into(),
                name: "y".into(),
                logical_type: "Int64".into(),
                nullable: true,
            },
        ];
        let rows = vec![vec![
            DataValue::displayed(ValueKind::Int, "1"),
            DataValue::displayed(ValueKind::Int, "2"),
        ]];
        let source = notebook_snapshot::memory_snapshot(&columns, &rows).unwrap();
        notebook_snapshot::write_parquet(
            &source,
            &path,
            &[0, 1],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let store = ChartStore::default();
        let mut stage = store
            .stage_notebook_block(
                "restored-origin",
                &path,
                &columns,
                1,
                owner,
                &AtomicBool::new(false),
            )
            .unwrap();
        stage.set_origin_row_start(100).unwrap();
        store.publish_notebook_blocks(vec![stage]).unwrap();
        let request:ChartRequest=serde_json::from_value(serde_json::json!({"requestId":"origin-chart","source":{"kind":"block","blockId":"restored-origin"},"kind":"scatter","x":"c0","y":"c1"})).unwrap();
        let data = store.compute(&request, None).unwrap();
        assert_eq!(data.point_details.unwrap()[0].row, 101);
        assert_eq!(
            store
                .preview_block("restored-origin", 1, &["c0".into()])
                .unwrap()
                .rows[0][0]
                .display
                .as_deref(),
            Some("1")
        );
        let capture = store
            .capture_notebook_block("restored-origin", &columns)
            .unwrap();
        let saved = directory.path().join("saved-again.parquet");
        assert_eq!(
            capture
                .write_parquet(&saved, &AtomicBool::new(false), &mut |_| Ok(()))
                .unwrap()
                .rows,
            1
        );
    }
    #[test]
    fn notebook_frozen_detail_keeps_rare_point_and_origin_after_last_block_release() {
        let directory = tempfile::tempdir().unwrap();
        let manager =
            crate::storage::QueryTempManager::open(directory.path(), 512 * 1024 * 1024).unwrap();
        let owner = Arc::new(manager.allocate("notebook", "rare-detail").unwrap());
        let path = owner.path().join("rare.parquet");
        let columns = vec![
            SnapshotColumn {
                id: "c0".into(),
                name: "x".into(),
                logical_type: "Int64".into(),
                nullable: true,
            },
            SnapshotColumn {
                id: "c1".into(),
                name: "y".into(),
                logical_type: "Int64".into(),
                nullable: true,
            },
        ];
        let rows = (0..25003)
            .map(|i| {
                vec![
                    DataValue::displayed(
                        ValueKind::Int,
                        if i == 25002 {
                            "9999".into()
                        } else {
                            (i % 100).to_string()
                        },
                    ),
                    DataValue::displayed(
                        ValueKind::Int,
                        if i == 25002 {
                            "9999".into()
                        } else {
                            (i % 79).to_string()
                        },
                    ),
                ]
            })
            .collect::<Vec<_>>();
        let source = notebook_snapshot::memory_snapshot(&columns, &rows).unwrap();
        notebook_snapshot::write_parquet(
            &source,
            &path,
            &[0, 1],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let store = ChartStore::default();
        let mut staged = store
            .stage_notebook_block(
                "rare-block",
                &path,
                &columns,
                25003,
                owner,
                &AtomicBool::new(false),
            )
            .unwrap();
        staged.set_origin_row_start(100).unwrap();
        store.publish_notebook_blocks(vec![staged]).unwrap();
        let capture = store
            .capture_notebook_block("rare-block", &columns)
            .unwrap();
        let request:ChartRequest=serde_json::from_value(serde_json::json!({"requestId":"rare-detail","source":{"kind":"block","blockId":"rare-block"},"kind":"scatter","x":"c0","y":"c1"})).unwrap();
        let overview = store.compute(&request, None).unwrap();
        assert!(overview.sampled);
        store.release("rare-block").unwrap();
        assert!(store.compute(&request, None).is_err());
        let detail = ChartDetail::Range {
            x: [9998.0, 10000.0],
            y: Some([9998.0, 10000.0]),
        };
        let result = store
            .compute_notebook_block_detail(&request, &capture, &detail, Some(&manager))
            .unwrap();
        assert_eq!(result.valid_rows, 1);
        assert_eq!(result.points.as_ref().unwrap(), &vec![[9999.0, 9999.0]]);
        assert_eq!(result.point_details.as_ref().unwrap()[0].row, 25103);
        store.cancel(&request.request_id).unwrap();
        assert_eq!(
            store
                .compute_notebook_block_detail(&request, &capture, &detail, Some(&manager))
                .unwrap_err()
                .code,
            crate::domain::DataErrorCode::TaskCancelled
        );
    }
    #[test]
    fn notebook_python_chart_oracle() {
        let workspace = std::env::var_os("DATA_VIEWER_P26_ROOT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| {
                std::env::current_dir()
                    .unwrap()
                    .ancestors()
                    .find(|p| p.join("AGENTS.md").is_file())
                    .expect("Phase 26 oracle requires a project root containing AGENTS.md")
                    .to_path_buf()
            });
        let base = workspace.join(".tmp/phase-26");
        std::fs::create_dir_all(&base).unwrap();
        let output = base.join(format!(
            "python-oracle-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&output).unwrap();
        let manager =
            crate::storage::QueryTempManager::open(output.join("detail-cache"), 512 * 1024 * 1024)
                .unwrap();
        let mut cases = Vec::new();
        for large in [false, true] {
            let count = if large { 25003 } else { 19 };
            let columns = vec![
                SnapshotColumn {
                    id: "c0".into(),
                    name: "x".into(),
                    logical_type: "Float64".into(),
                    nullable: true,
                },
                SnapshotColumn {
                    id: "c1".into(),
                    name: "y".into(),
                    logical_type: "Float64".into(),
                    nullable: true,
                },
                SnapshotColumn {
                    id: "c2".into(),
                    name: "category".into(),
                    logical_type: "Utf8".into(),
                    nullable: true,
                },
            ];
            let rows = (0..count)
                .map(|i| {
                    vec![
                        DataValue::displayed(
                            ValueKind::Float,
                            if large && i == count - 1 {
                                "2000".into()
                            } else {
                                (i as f64 / 10.0 - 0.5).to_string()
                            },
                        ),
                        DataValue::displayed(
                            ValueKind::Float,
                            if i == count - 1 {
                                "1000".into()
                            } else {
                                ((i * 17 % 101) as f64 / 10.0 - 1.0).to_string()
                            },
                        ),
                        DataValue::displayed(
                            ValueKind::String,
                            if i == count - 1 {
                                "Rare".into()
                            } else {
                                format!("Group{}", i % 3)
                            },
                        ),
                    ]
                })
                .collect::<Vec<_>>();
            let reader = Arc::new(Rows {
                columns: vec!["x".into(), "y".into(), "category".into()],
                rows,
            });
            let snapshot = notebook_snapshot::memory_snapshot(&columns, &reader.rows).unwrap();
            let path = output.join(if large {
                "large.parquet"
            } else {
                "small.parquet"
            });
            notebook_snapshot::write_parquet(
                &snapshot,
                &path,
                &[0, 1, 2],
                &columns,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
            for kind in ["scatter", "line", "histogram", "box", "violin", "bar"] {
                let grouped = matches!(kind, "box" | "violin" | "bar");
                let x = if grouped { "category" } else { "x" };
                let options = match kind {
                    "histogram" => serde_json::json!({"histogram":{"mode":"count","count":7}}),
                    "violin" => serde_json::json!({"violinBandwidth":2.0}),
                    "bar" => serde_json::json!({"bar":{"aggregate":"sum","sort":"desc","limit":3}}),
                    "scatter" if !large => serde_json::json!({"xScale":"log1p","yScale":"log10"}),
                    "line" if !large => serde_json::json!({"line":{"aggregate":"mean"}}),
                    _ => serde_json::json!({}),
                };
                let mut request = serde_json::json!({"requestId":format!("oracle-{kind}-{large}"),"source":{"kind":"file","documentId":"oracle","sessionId":"oracle"},"kind":kind,"x":x});
                if kind != "histogram" {
                    request["y"] = serde_json::json!("y");
                }
                for (key, value) in options.as_object().unwrap() {
                    request[key] = value.clone();
                }
                let request: ChartRequest = serde_json::from_value(request).unwrap();
                let store = ChartStore::default();
                let data = store.compute(&request, Some(reader.clone())).unwrap();
                let reference = |index: usize| serde_json::json!({"datasetId":"fixture","columnId":columns[index].id,"ordinal":index,"name":columns[index].name,"logicalType":columns[index].logical_type});
                let card = serde_json::json!({"id":"oracle","title":format!("{kind}-{large}"),"kind":kind,"x":reference(if grouped{2}else{0}),"y":if kind=="histogram"{serde_json::Value::Null}else{reference(1)},"filter":null,"options":options,"height":380,"view":null});
                cases.push(serde_json::json!({"name":format!("{kind}-{large}"),"path":path.to_string_lossy(),"card":card,"data":data}));
                if matches!(kind, "scatter" | "line" | "histogram") {
                    let detail = ChartDetail::Range {
                        x: if large { [100.0, 2200.0] } else { [0.0, 0.7] },
                        y: (kind == "scatter").then_some(if large {
                            [-1.0, 8.0]
                        } else {
                            [-0.5, 1.0]
                        }),
                    };
                    let result = store
                        .compute_notebook_reader_detail(
                            &request,
                            reader.clone(),
                            &detail,
                            Some(&manager),
                        )
                        .unwrap();
                    let mut scoped = card.clone();
                    if let ChartDetail::Range { x, y } = &detail {
                        scoped["semanticDetail"] = serde_json::json!({"kind":"range","x":x,"y":y});
                    }
                    cases.push(serde_json::json!({"name":format!("{kind}-detail-{large}"),"path":path.to_string_lossy(),"card":scoped,"extent":"current","data":result}));
                }
            }
        }
        append_parameter_oracles(&output, &mut cases);
        std::fs::write(
            base.join("python-oracle.json"),
            serde_json::to_vec(&cases).unwrap(),
        )
        .unwrap();
    }
}
