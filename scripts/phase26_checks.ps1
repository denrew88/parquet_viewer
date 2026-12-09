param([ValidateSet('format','check','unit','test','association-test','transaction-test','export-test','wire-test','lifecycle-test','boundary-test','clippy','build','production-build','sumfix-build','readable-build','human-build','multi-build','tabs-build','ui-build','sidebar-build','sidebar-final-build','actions-build','actions-fixed-build','friendly-build','friendly-final-build','lock')][string]$Stage='check')
$ErrorActionPreference='Stop'
$phaseRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $phaseRoot
$env:RUSTUP_TOOLCHAIN='stable'
$env:CARGO_HOME=Join-Path $phaseRoot '.tmp/duckdb-size-tools/cargo-home'
$env:CARGO_TARGET_DIR=Join-Path $phaseRoot '.tmp/duckdb-size-target'
$env:CARGO_NET_OFFLINE='true'
$env:DATA_VIEWER_P26_ROOT=$phaseRoot
$env:PATH=(Join-Path $phaseRoot '.tmp/duckdb-size-tools/cmake-3.31.6-windows-x86_64/bin')+';'+$env:PATH
$phaseTemp=Join-Path $phaseRoot '.tmp/phase-26/tests'
New-Item -ItemType Directory -Force -Path $phaseTemp | Out-Null
$env:TEMP=$phaseTemp
$env:TMP=$phaseTemp
$env:TAURI_CONFIG='{"identifier":"com.denrew88.data-viewer-phase26-acceptance","version":"0.26.0"}'
if($Stage -in @('production-build','sumfix-build','readable-build','human-build','multi-build','tabs-build','ui-build','sidebar-build','sidebar-final-build','actions-build','actions-fixed-build','friendly-build','friendly-final-build')){$env:TAURI_CONFIG='{"identifier":"com.denrew88.data-viewer","version":"0.26.0"}'}
& node scripts/sync_native_runtime.cjs
if($LASTEXITCODE -ne 0){throw 'Native sync failed'}
$manifest='artifacts/experiments/csv-native-parquet/size-variant/Cargo.toml'
if($Stage -eq 'format'){
    & cargo fmt --manifest-path src-tauri/Cargo.toml
    if($LASTEXITCODE -ne 0){throw 'Rust format failed'}
    & node scripts/sync_native_runtime.cjs
    exit $LASTEXITCODE
}
if($Stage -eq 'lock'){
    & cargo update --workspace --manifest-path $manifest --offline
    if($LASTEXITCODE -ne 0){throw 'Native lockfile update failed'}
    & cargo update --workspace --manifest-path src-tauri/Cargo.toml --offline
    exit $LASTEXITCODE
}
$cargoArgs=switch($Stage){
    'check' {@('check','--release','--all-targets')}
    'unit' {@('test','--release','--lib','notebook')}
    'test' {@('test','--release','--lib')}
    'association-test' {@('test','--release','--lib','installer_associations_are_registered_formats')}
    'transaction-test' {@('test','--release','--lib','notebook::transaction::tests')}
    'export-test' {@('test','--release','--lib','notebook_jupyter_zip')}
    'wire-test' {@('test','--release','--lib','notebook_export_request_id')}
    'lifecycle-test' {@('test','--release','--lib','notebook_lifecycle')}
    'boundary-test' {@('test','--release','--lib','notebook_quality_')}
    'clippy' {@('clippy','--release','--all-targets')}
    'build' {@('build','--release','--bin','data-viewer')}
    'production-build' {@('build','--release','--bin','data-viewer')}
    'sumfix-build' {@('build','--release','--bin','data-viewer')}
    'readable-build' {@('build','--release','--bin','data-viewer')}
    'human-build' {@('build','--release','--bin','data-viewer')}
    'multi-build' {@('build','--release','--bin','data-viewer')}
    'tabs-build' {@('build','--release','--bin','data-viewer')}
    'ui-build' {@('build','--release','--bin','data-viewer')}
    'sidebar-build' {@('build','--release','--bin','data-viewer')}
    'sidebar-final-build' {@('build','--release','--bin','data-viewer')}
    'actions-build' {@('build','--release','--bin','data-viewer')}
    'actions-fixed-build' {@('build','--release','--bin','data-viewer')}
    'friendly-build' {@('build','--release','--bin','data-viewer')}
    'friendly-final-build' {@('build','--release','--bin','data-viewer')}
}
$cargoArgs+=@('--manifest-path',$manifest,'--features','custom-protocol','--locked','--offline')
if($Stage -eq 'clippy'){$cargoArgs+=@('--','-D','warnings')}
if($Stage -in @('unit','test','association-test','transaction-test','export-test','wire-test','lifecycle-test','boundary-test')){$cargoArgs+=@('--','--test-threads=1')}
if($Stage -in @('build','production-build','sumfix-build','readable-build','human-build','multi-build','tabs-build','ui-build','sidebar-build','sidebar-final-build','actions-build','actions-fixed-build','friendly-build','friendly-final-build')){
    $entry=Join-Path (Split-Path -Parent $manifest) 'src/main.rs'
    (Get-Item -LiteralPath $entry).LastWriteTime=Get-Date
}
& node scripts/hdf5_release_build.mjs cargo @cargoArgs
if($LASTEXITCODE -ne 0){throw "Phase 26 $Stage failed"}
if($Stage -in @('build','production-build','sumfix-build','readable-build','human-build','multi-build','tabs-build','ui-build','sidebar-build','sidebar-final-build','actions-build','actions-fixed-build','friendly-build','friendly-final-build')){
    $candidateName=if($Stage -eq 'friendly-final-build'){'phase-26-notebook-friendly-final'}elseif($Stage -eq 'friendly-build'){'phase-26-notebook-friendly'}elseif($Stage -eq 'actions-fixed-build'){'phase-26-workspace-actions-fixed'}elseif($Stage -eq 'actions-build'){'phase-26-workspace-actions'}elseif($Stage -eq 'sidebar-final-build'){'phase-26-notebook-sidebar-final'}elseif($Stage -eq 'sidebar-build'){'phase-26-notebook-sidebar'}elseif($Stage -eq 'ui-build'){'phase-26-notebook-ui'}elseif($Stage -eq 'tabs-build'){'phase-26-notebook-tabs'}elseif($Stage -eq 'multi-build'){'phase-26-notebook-multi'}elseif($Stage -eq 'human-build'){'phase-26-notebook-human'}elseif($Stage -eq 'readable-build'){'phase-26-notebook-readable'}elseif($Stage -eq 'sumfix-build'){'phase-26-notebook-production-sumfix'}elseif($Stage -eq 'production-build'){'phase-26-notebook-production'}else{'phase-26-notebook'}
    $candidate=Join-Path $phaseRoot ('src-tauri/target/release/candidates/'+$candidateName)
    New-Item -ItemType Directory -Force -Path $candidate | Out-Null
    Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release/data-viewer.exe') -Destination (Join-Path $candidate 'data-viewer.exe')
    Write-Output "Draft EXE: $candidate/data-viewer.exe"
}
