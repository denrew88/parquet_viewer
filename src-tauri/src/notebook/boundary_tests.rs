//! Independent contract boundaries. Only compiled under the existing test module.
use super::*;
use serde_json::json;
use std::io::{Seek, SeekFrom, Write};

fn view() -> Value {
    json!({"draftPlan":{"filters":[],"sort":[],"search":null,"projection":[]},"committedPlan":{"filters":[],"sort":[],"search":null,"projection":[]},"grid":{"order":["c0"],"hidden":[],"widths":{}}})
}
fn column() -> Value {
    json!({"id":"c0","ordinal":0,"name":"n","logicalType":"Int64","nullable":true})
}
fn source(i: usize) -> Value {
    json!({"id":format!("source-{i:04}"),"fileId":format!("file-{i:04}"),"label":format!("original-{i}.parquet"),"format":"parquet","path":null,"csv":null,"columns":[column()],"rowCount":1,"fingerprint":null,"entry":null})
}
fn result(i: usize) -> Value {
    json!({"id":format!("result-{i:04}"),"sql":"SELECT 1 AS n","bindings":[],"referencedSourceIds":[],"columns":[column()],"rowCount":1,"capturedAt":"2026-12-06T00:00:00Z","snapshot":null})
}
fn block(i: usize) -> Value {
    json!({"id":format!("block-{i:04}"),"name":"Selection","columns":[column()],"rowCount":1,"snapshot":{"entry":format!("snapshots/block-{i:04}.parquet"),"bytes":"0","sha256":"0".repeat(64)},"capturedAt":"2026-12-06T00:00:00Z","origin":{"kind":"sql","resultId":"result-0000","plan":null},"selection":{"rowStart":0,"rowEndExclusive":1,"columnIds":["c0"]}})
}
fn data(i: usize) -> Value {
    json!({"fileId":format!("file-{i:04}"),"sourceId":format!("source-{i:04}"),"activeTab":"data","view":view()})
}
fn tab(i: usize) -> Value {
    json!({"id":format!("sqltab-{i:04}"),"name":format!("Query {i}"),"sql":"SELECT * FROM original","bindings":[{"sourceId":format!("source-{i:04}"),"alias":format!("original_{i}"),"columnMode":"name"}],"originSourceId":format!("source-{i:04}"),"lastResultId":format!("result-{i:04}"),"resultView":view()})
}
fn card(sheet: usize, i: usize) -> Value {
    json!({"id":format!("card-{sheet:04}-{i:04}"),"title":"Unconfigured","kind":null,"binding":null,"x":null,"y":null,"filter":null,"options":{},"width":50,"height":170,"view":null})
}
fn sheet(i: usize, count: usize) -> Value {
    json!({"id":format!("sheet-{i:04}"),"name":format!("Sheet {i}"),"cards":(0..count).map(|n|card(i,n)).collect::<Vec<_>>()})
}
fn workspace() -> Value {
    json!({"format":"Data Viewer Notebook","formatVersion":1,"id":"workspace-boundary","createdAt":"2026-12-06T00:00:00Z","savedAt":"2026-12-06T00:00:00Z","sources":[],"results":[],"blocks":[],"state":{"data":[],"sql":[],"charts":[sheet(0,0)],"active":{"workspace":"charts","fileId":null,"sqlTabId":null,"sheetId":"sheet-0000","selectedCards":{}}}})
}
fn parse(value: &Value) -> Result<Workspace, crate::domain::DataError> {
    Workspace::parse(&serde_json::to_vec(value).unwrap(), true)
}

#[test]
fn notebook_quality_all_count_caps_accept_exact_valid_graph_and_reject_one_more() {
    let mut exact = workspace();
    exact["sources"] = json!((0..256).map(source).collect::<Vec<_>>());
    exact["results"] = json!((0..64).map(result).collect::<Vec<_>>());
    exact["blocks"] = json!((0..32).map(block).collect::<Vec<_>>());
    exact["state"]["data"] = json!((0..64).map(data).collect::<Vec<_>>());
    exact["state"]["sql"] = json!((0..8).map(tab).collect::<Vec<_>>());
    exact["state"]["charts"] = json!((0..12).map(|i| sheet(i, 24)).collect::<Vec<_>>());
    parse(&exact).expect("The combined maximum graph must really be valid");
    for (pointer, extra, message) in [
        ("/sources", source(256), "dataset count"),
        ("/results", result(64), "dataset count"),
        ("/blocks", block(32), "dataset count"),
        ("/state/data", data(64), "too many data"),
        ("/state/sql", tab(8), "too many sql"),
        ("/state/charts", sheet(12, 24), "too many charts"),
        ("/state/charts/0/cards", card(0, 24), "too many cards"),
    ] {
        let mut over = exact.clone();
        over.pointer_mut(pointer)
            .unwrap()
            .as_array_mut()
            .unwrap()
            .push(extra);
        let error = parse(&over).expect_err("One over the documented contract must fail");
        assert!(
            error.message.contains(message),
            "{pointer}: {}",
            error.message
        );
    }
}

#[test]
fn notebook_quality_manifest_exact_sixteen_mib_and_one_over() {
    let mut bytes = serde_json::to_vec(&workspace()).unwrap();
    bytes.resize(16 * 1024 * 1024, b' '); // Legal trailing JSON whitespace.
    Workspace::parse(&bytes, true).expect("Exactly 16 MiB is a valid manifest");
    bytes.push(b' ');
    let error = Workspace::parse(&bytes, true).err().unwrap();
    assert!(error.message.contains("manifest exceeds 16 MiB"));
}

fn stored_options() -> zip::write::SimpleFileOptions {
    zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)
}
#[test]
fn notebook_quality_directory_exact_4096_headers_pass_preflight_and_4097_fail_count() {
    for count in [4096, 4097] {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("headers.dvnb");
        let mut zip = zip::ZipWriter::new(fs::File::create(&path).unwrap());
        zip.start_file("workspace.json", stored_options()).unwrap();
        zip.write_all(&serde_json::to_vec(&workspace()).unwrap())
            .unwrap();
        for index in 1..count {
            zip.start_file(
                format!("sources/extra-{index}/original.csv"),
                stored_options(),
            )
            .unwrap();
        }
        zip.finish().unwrap();
        let error = archive::ValidatedArchive::open(&path, &AtomicBool::new(false))
            .err()
            .expect("Unreferenced extra entries must never be accepted");
        assert!(
            error.message.contains(if count == 4096 {
                "unreferenced or missing payload"
            } else {
                "directory limits exceeded"
            }),
            "{count}: {}",
            error.message
        );
    }
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for byte in bytes {
        crc ^= *byte as u32;
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xedb88320u32 & 0u32.wrapping_sub(crc & 1));
        }
    }
    !crc
}
fn u16v(out: &mut Vec<u8>, n: u16) {
    out.extend(n.to_le_bytes());
}
fn u32v(out: &mut Vec<u8>, n: u32) {
    out.extend(n.to_le_bytes());
}
fn u64v(out: &mut Vec<u8>, n: u64) {
    out.extend(n.to_le_bytes());
}

#[cfg(windows)]
fn allocated(path: &std::path::Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCompressedFileSizeW(name: *const u16, high: *mut u32) -> u32;
    }
    let name = path
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect::<Vec<_>>();
    let mut high = 0;
    let low = unsafe { GetCompressedFileSizeW(name.as_ptr(), &mut high) };
    assert_ne!(
        low,
        u32::MAX,
        "Cannot prove sparse physical allocation; refusing the fixture"
    );
    ((high as u64) << 32) | low as u64
}
#[cfg(windows)]
fn make_sparse(file: &fs::File, path: &std::path::Path) {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn DeviceIoControl(
            file: *mut std::ffi::c_void,
            code: u32,
            input: *mut std::ffi::c_void,
            input_size: u32,
            output: *mut std::ffi::c_void,
            output_size: u32,
            returned: *mut u32,
            overlapped: *mut std::ffi::c_void,
        ) -> i32;
    }
    let mut returned = 0;
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            0x000900c4,
            std::ptr::null_mut(),
            0,
            std::ptr::null_mut(),
            0,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    assert_ne!(
        ok, 0,
        "NTFS sparse support is required; no real-allocation fallback"
    );
    assert!(
        allocated(path) <= 1024 * 1024,
        "Physical allocation must be bounded before logical growth"
    );
}

#[cfg(windows)]
fn sparse_zip(path: &std::path::Path, manifest: &[u8], payloads: &[(String, u64)]) -> u64 {
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .read(true)
        .write(true)
        .open(path)
        .unwrap();
    make_sparse(&file, path); // Proven sparse BEFORE any large seek/write/set_len.
    let mut central = Vec::new();
    let entries = std::iter::once((
        "workspace.json".to_owned(),
        manifest.len() as u64,
        crc32(manifest),
        Some(manifest),
    ))
    .chain(
        payloads
            .iter()
            .map(|(name, size)| (name.clone(), *size, 0, None)),
    );
    for (name, size, crc, data) in entries {
        let offset = file.stream_position().unwrap();
        let mut local = Vec::new();
        u32v(&mut local, 0x04034b50);
        u16v(&mut local, 45);
        u16v(&mut local, 0);
        u16v(&mut local, 0);
        u16v(&mut local, 0);
        u16v(&mut local, 0);
        u32v(&mut local, crc);
        u32v(&mut local, u32::MAX);
        u32v(&mut local, u32::MAX);
        u16v(&mut local, name.len() as u16);
        u16v(&mut local, 20);
        local.extend(name.as_bytes());
        u16v(&mut local, 1);
        u16v(&mut local, 16);
        u64v(&mut local, size);
        u64v(&mut local, size);
        file.write_all(&local).unwrap();
        if let Some(data) = data {
            file.write_all(data).unwrap();
        } else {
            file.seek(SeekFrom::Current(size as i64)).unwrap();
        }
        u32v(&mut central, 0x02014b50);
        u16v(&mut central, 45);
        u16v(&mut central, 45);
        u16v(&mut central, 0);
        u16v(&mut central, 0);
        u16v(&mut central, 0);
        u16v(&mut central, 0);
        u32v(&mut central, crc);
        u32v(&mut central, u32::MAX);
        u32v(&mut central, u32::MAX);
        u16v(&mut central, name.len() as u16);
        u16v(&mut central, 28);
        u16v(&mut central, 0);
        u16v(&mut central, 0);
        u16v(&mut central, 0);
        u32v(&mut central, 0);
        u32v(&mut central, u32::MAX);
        central.extend(name.as_bytes());
        u16v(&mut central, 1);
        u16v(&mut central, 24);
        u64v(&mut central, size);
        u64v(&mut central, size);
        u64v(&mut central, offset);
    }
    let start = file.stream_position().unwrap();
    file.write_all(&central).unwrap();
    let zip64 = file.stream_position().unwrap();
    let mut end = Vec::new();
    u32v(&mut end, 0x06064b50);
    u64v(&mut end, 44);
    u16v(&mut end, 45);
    u16v(&mut end, 45);
    u32v(&mut end, 0);
    u32v(&mut end, 0);
    u64v(&mut end, payloads.len() as u64 + 1);
    u64v(&mut end, payloads.len() as u64 + 1);
    u64v(&mut end, central.len() as u64);
    u64v(&mut end, start);
    u32v(&mut end, 0x07064b50);
    u32v(&mut end, 0);
    u64v(&mut end, zip64);
    u32v(&mut end, 1);
    u32v(&mut end, 0x06054b50);
    u16v(&mut end, 0);
    u16v(&mut end, 0);
    u16v(&mut end, u16::MAX);
    u16v(&mut end, u16::MAX);
    u32v(&mut end, u32::MAX);
    u32v(&mut end, u32::MAX);
    u16v(&mut end, 0);
    file.write_all(&end).unwrap();
    file.sync_all().unwrap();
    drop(file);
    let physical = allocated(path);
    assert!(
        physical <= 1024 * 1024,
        "Sparse fixture allocated {physical} actual bytes"
    );
    physical
}
#[cfg(windows)]
fn sparse_manifest(sizes: &[u64]) -> (Vec<u8>, Vec<(String, u64)>) {
    let mut w = workspace();
    let mut entries = Vec::new();
    let mut sources = Vec::new();
    for (i, size) in sizes.iter().enumerate() {
        let mut s = source(i);
        let name = format!("sources/source-{i:04}/original.parquet");
        s["entry"] = json!(name);
        s["fingerprint"] =
            json!({"bytes":size.to_string(),"modifiedNs":null,"sha256":"0".repeat(64)});
        sources.push(s);
        entries.push((name, *size));
    }
    w["sources"] = json!(sources);
    let bytes = serde_json::to_vec(&w).unwrap();
    Workspace::parse(&bytes, true).unwrap();
    (bytes, entries)
}
#[cfg(windows)]
#[test]
fn notebook_quality_sparse_zip64_entry_and_total_exact_and_one_over() {
    let entry = 64u64 * 1024 * 1024 * 1024;
    let total = 128u64 * 1024 * 1024 * 1024;
    for (case, sizes, expected) in [
        ("entry-exact", vec![entry], None),
        (
            "entry-over",
            vec![entry + 1],
            Some("unsupported entry type, compression or size"),
        ),
        ("total-exact", vec![entry, entry], None),
        (
            "total-over",
            vec![entry, entry],
            Some("total payload limit exceeded"),
        ),
    ] {
        let directory = tempfile::Builder::new()
            .prefix("dvnb-quality-sparse-")
            .tempdir()
            .unwrap();
        let path = directory.path().join("boundary.dvnb");
        let (mut manifest, mut payloads) = sparse_manifest(&sizes);
        if case.starts_with("total") {
            let target = total - manifest.len() as u64 - entry + u64::from(case == "total-over");
            let (adjusted, entries) = sparse_manifest(&[entry, target]);
            assert_eq!(manifest.len(), adjusted.len());
            manifest = adjusted;
            payloads = entries;
        }
        let physical = sparse_zip(&path, &manifest, &payloads);
        let logical = fs::metadata(&path).unwrap().len();
        let parsed = archive::ValidatedArchive::open(&path, &AtomicBool::new(false));
        if let Some(message) = expected {
            let error = parsed
                .err()
                .expect("The over-limit header must be rejected");
            assert!(error.message.contains(message), "{case}: {}", error.message);
        } else {
            let mut valid = parsed.expect("The exact sparse structural ZIP64 boundary must pass");
            assert_eq!(
                valid.total_bytes,
                manifest.len() as u64 + payloads.iter().map(|(_, n)| n).sum::<u64>()
            );
            let output = directory.path().join("never-extracted");
            let error = valid
                .extract(&output, 0, &AtomicBool::new(false), &mut |_| {
                    panic!("Payload data must never be read")
                })
                .err()
                .unwrap();
            assert!(error
                .message
                .contains("not enough managed temporary storage"));
            assert!(!output.exists());
            drop(valid);
        }
        println!("quality ZIP64 {case}: logicalBytes={logical} physicalAllocatedBytes={physical}; payload CRC/hash intentionally not read");
        directory.close().unwrap();
        assert!(!path.exists());
    }
}

#[test]
fn notebook_quality_generate_real_hostile_python_context_bundle() {
    use sha2::{Digest, Sha256};
    use std::sync::Arc;
    let payload="');__import__('pathlib').Path('DVNB_INJECTION_SENTINEL').write_text('bad');#\u{2028}\u{2029}";
    let columns = json!([column(),{"id":"c1","ordinal":1,"name":payload,"logicalType":"Utf8","nullable":true}]);
    let raw = arrow_array::RecordBatch::try_from_iter(vec![
        (
            "c0",
            Arc::new(arrow_array::Int64Array::from(vec![1, 2])) as arrow_array::ArrayRef,
        ),
        (
            "c1",
            Arc::new(arrow_array::StringArray::from(vec![payload, "ordinary"]))
                as arrow_array::ArrayRef,
        ),
    ])
    .unwrap();
    let schema = arrow_schema::Schema::new_with_metadata(
        raw.schema().fields().clone(),
        HashMap::from([(
            "data-viewer.notebook.columns.v1".into(),
            serde_json::to_string(&columns).unwrap(),
        )]),
    );
    let batch =
        arrow_array::RecordBatch::try_new(Arc::new(schema), raw.columns().to_vec()).unwrap();
    let mut data = std::io::Cursor::new(Vec::new());
    {
        let mut writer =
            parquet::arrow::ArrowWriter::try_new(&mut data, batch.schema(), None).unwrap();
        writer.write(&batch).unwrap();
        writer.close().unwrap();
    }
    let data = data.into_inner();
    let hash = format!("{:x}", Sha256::digest(&data));
    let sql = format!(
        "SELECT '{}' AS marker\n-- \"\"\"\n-- '''",
        payload.replace('\'', "''")
    );
    let path = format!("C:/safe-prefix/{payload}.parquet");
    let mut w = workspace();
    let mut s = source(0);
    s["columns"] = columns.clone();
    s["label"] = json!(payload);
    s["path"] = json!(path);
    s["rowCount"] = json!(2);
    w["sources"] = json!([s]);
    let mut r = result(0);
    r["sql"] = json!(sql);
    r["columns"] = columns.clone();
    r["rowCount"] = json!(2);
    r["bindings"] = json!([{"sourceId":"source-0000","alias":"original","columnMode":"name"}]);
    r["referencedSourceIds"] = json!(["source-0000"]);
    r["snapshot"] = json!({"entry":"snapshots/result-0000.parquet","bytes":data.len().to_string(),"sha256":hash});
    w["results"] = json!([r]);
    let reference = |dataset: &str, index: usize| json!({"datasetId":dataset,"columnId":format!("c{index}"),"ordinal":index,"name":if index==0{"n"}else{payload},"logicalType":if index==0{"Int64"}else{"Utf8"}});
    let mut rendered = Vec::new();
    let mut cards = Vec::new();
    for (i, dataset) in ["result-0000", "source-0000"].iter().enumerate() {
        let mut c = card(0, i);
        c["title"] = json!(payload);
        c["kind"] = json!("scatter");
        c["binding"] = if i == 0 {
            json!({"kind":"pinned","resultId":dataset})
        } else {
            json!({"kind":"file","sourceId":dataset,"selection":null})
        };
        c["x"] = reference(dataset, 0);
        c["y"] = reference(dataset, 0);
        c["options"] = json!({"scatterLabel":reference(dataset,1)});
        c["height"] = json!(300);
        rendered.push(json!({"cardId":c["id"],"data":{"totalRows":2,"validRows":2,"excludedRows":0,"filteredRows":0,"sampled":false,"groupsTruncated":false,"points":[[1,1],[2,2]],"pointDetails":[{"row":0,"x":"1","y":"1","label":payload},{"row":1,"x":"2","y":"2","label":"ordinary"}]},"xLabel":"n","yLabel":"n","sourceDescription":payload,"sql":sql,"capturedAt":"2026-12-06T00:00:00Z"}));
        cards.push(c);
    }
    w["state"]["charts"][0]["cards"] = json!(cards);
    let parsed = parse(&w).expect("Hostile text is legal data, not malformed IDs or references");
    let mut assets=["result-0000","source-0000"].iter().map(|id|json!({"datasetId":id,"entry":format!("data/snapshots/{id}.parquet"),"kind":"snapshot","columns":columns,"rowCount":2,"bytes":data.len().to_string(),"sha256":hash})).collect::<Vec<_>>();
    super::super::jupyter::rename_assets(
        &parsed,
        &json!({"includeSourceDescriptions":true}),
        &mut assets,
    )
    .unwrap();
    let files=super::super::jupyter::text_files(&parsed,&json!(rendered),&json!({"mode":"currentResults","sheetIds":["sheet-0000"],"extent":"entire","includeSql":true,"includeLabels":true,"includePaths":true,"includeSourceDescriptions":true,"_assets":assets})).unwrap();
    let output = super::root().join(".tmp/phase-26/hostile-generated");
    fs::create_dir_all(&output).unwrap();
    let run = output.join(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
            .to_string(),
    );
    fs::create_dir(&run).unwrap();
    let destination = run.join("hostile-context.zip");
    let mut zip = zip::ZipWriter::new(fs::File::create(&destination).unwrap());
    for (name, bytes) in files {
        zip.start_file(name, stored_options()).unwrap();
        zip.write_all(&bytes).unwrap();
    }
    for asset in &assets {
        zip.start_file(asset["entry"].as_str().unwrap(), stored_options())
            .unwrap();
        zip.write_all(&data).unwrap();
    }
    zip.finish().unwrap();
    fs::write(
        run.join("expected.json"),
        serde_json::to_vec_pretty(&json!({"payload":payload,"sql":sql,"sourcePath":path,"knownAppIds":["source-0000","result-0000","sheet-0000"],"rawColumns":["n",payload]})).unwrap(),
    )
    .unwrap();
    fs::write(output.join("index.json"),serde_json::to_vec_pretty(&json!({"zip":destination,"expected":run.join("expected.json"),"generator":"real jupyter::text_files + typed ArrowWriter snapshots, unexecuted notebook"})).unwrap()).unwrap();
    println!(
        "Generated actual hostile-context notebook ZIP: {}",
        destination.display()
    );
}
