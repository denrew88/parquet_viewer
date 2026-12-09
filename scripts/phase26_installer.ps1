# Draft acceptance only. No arbitrary paths, no elevation, no protected UserChoice writes.
# System-changing stages are deliberately NOT covered by the dev-check whitelist.
param(
    [ValidateSet('Plan','Syntax','Build','Audit','Snapshot','Install','Verify','Uninstall','Restore')]
    [string]$Stage='Plan',
    [switch]$PermitAssociationChanges
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$draftRoot=Join-Path $projectRoot '.tmp/phase-26/installer'
$configPath=Join-Path $projectRoot 'fixtures/phase-26/installer.acceptance.conf.json'
$hookPath=Join-Path $projectRoot 'src-tauri/windows/installer-hooks.nsh'
$targetRoot=Join-Path $draftRoot 'target'
$installRoot=Join-Path $draftRoot 'installed/Data Viewer Phase26 Acceptance'
$candidate=Join-Path $projectRoot 'src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe'
$installedExe=Join-Path $installRoot 'data-viewer-phase26-acceptance.exe'
$snapshotPath=Join-Path $draftRoot 'registry-before.clixml'
$receiptPath=Join-Path $draftRoot 'bundle-receipt.json'
$installReceiptPath=Join-Path $draftRoot 'installed-receipt.clixml'
$productName='Data Viewer Phase26 Acceptance'
$bundleId='com.denrew88.data-viewer-phase26-acceptance'
$uninstallKey='Software\Microsoft\Windows\CurrentVersion\Uninstall\'+$productName
$productKey='Software\denrew88\'+$productName
$runKey='Software\Microsoft\Windows\CurrentVersion\Run'
$associations=@(
    @{Extension='dvnb';ProgId='DataViewer.Phase26.Acceptance.Notebook'},
    @{Extension='csv';ProgId='DataViewer.Phase26.Acceptance.Csv'},
    @{Extension='parquet';ProgId='DataViewer.Phase26.Acceptance.Parquet'}
)
$ownedRegistryKeys=@($associations|ForEach-Object {'Software\Classes\'+$_.ProgId})+@($uninstallKey,$productKey)
function Write-Json($Path,$Value){$Value|ConvertTo-Json -Depth 25|Set-Content -LiteralPath $Path -Encoding utf8}
function Assert-LocalOwnedPath([string]$Path){
    $resolved=[IO.Path]::GetFullPath($Path)
    if(-not $resolved.StartsWith($draftRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Path escapes isolated installer root'}
    $cursor=$resolved
    while($cursor){
        if(Test-Path -LiteralPath $cursor){
            if((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Reparse path refused: $cursor"}
        }
        $parent=[IO.Path]::GetDirectoryName($cursor)
        if($parent -eq $cursor){break};$cursor=$parent
    }
}
function Hash([string]$Path){
    $stream=[IO.File]::OpenRead($Path);$algorithm=[Security.Cryptography.SHA256]::Create()
    try{return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}
    finally{$algorithm.Dispose();$stream.Dispose()}
}
function Assert-PackagedExecutable([string]$Source,[string]$Packaged){
    if(-not ('P26BundleDiff' -as [type])){
        Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
public static class P26BundleDiff {
  public sealed class Proof {
    public long Bytes;
    public int ChangedBytes;
    public long MarkerOffset;
    public long IdentifierOffset;
    public string Patch;
    public int BufferBytes=1048576;
  }
  sealed class Match {
    byte[] token;int[] prefix;int at;
    public int Count;public long Position=-1;
    public Match(string text){token=Encoding.ASCII.GetBytes(text);prefix=new int[token.Length];for(int i=1,j=0;i<token.Length;i++){while(j>0&&token[i]!=token[j])j=prefix[j-1];if(token[i]==token[j])j++;prefix[i]=j;}}
    public void Visit(byte b,long offset){while(at>0&&token[at]!=b)at=prefix[at-1];if(token[at]==b)at++;if(at==token.Length){Count++;Position=offset-token.Length+1;at=prefix[at-1];}}
  }
  static int Fill(Stream s,byte[] b){int n=0,r;while(n<b.Length&&(r=s.Read(b,n,b.Length-n))>0)n+=r;return n;}
  public static Proof Verify(string source,string packaged){
    const string unknown="__TAURI_BUNDLE_TYPE_VAR_UNK",nsis="__TAURI_BUNDLE_TYPE_VAR_NSS",id="com.denrew88.data-viewer-phase26-acceptance";
    Match aMark=new Match(unknown),bUnknown=new Match(unknown),bNsis=new Match(nsis),aId=new Match(id),bId=new Match(id);
    byte[] a=new byte[1048576],b=new byte[1048576];long total=0,first=-1;int differences=0;
    using(FileStream left=File.OpenRead(source))using(FileStream right=File.OpenRead(packaged)){
      if(left.Length!=right.Length)throw new InvalidDataException("Packaged executable size differs");
      for(;;){int n=Fill(left,a),m=Fill(right,b);if(n!=m)throw new InvalidDataException("Packaged executable truncated");if(n==0)break;
        for(int i=0;i<n;i++){long pos=total+i;aMark.Visit(a[i],pos);bUnknown.Visit(b[i],pos);bNsis.Visit(b[i],pos);aId.Visit(a[i],pos);bId.Visit(b[i],pos);
          if(a[i]!=b[i]){if(first<0)first=pos;if(++differences>3||pos!=first+differences-1)throw new InvalidDataException("Mutation outside the exact bundle-type marker");}}
        total+=n;
      }
    }
    if(aMark.Count!=1||aId.Count!=1||bId.Count!=1||aId.Position!=bId.Position)throw new InvalidDataException("Source marker or acceptance identifier changed/ambiguous");
    if(differences==0){if(bUnknown.Count!=1||bNsis.Count!=0)throw new InvalidDataException("Unchanged bundle marker mismatch");}
    else if(differences!=3||first!=aMark.Position+unknown.Length-3||bUnknown.Count!=0||bNsis.Count!=1||bNsis.Position!=aMark.Position)throw new InvalidDataException("Only UNK to NSS is permitted");
    return new Proof{Bytes=total,ChangedBytes=differences,MarkerOffset=aMark.Position,IdentifierOffset=aId.Position,Patch=differences==0?"unchanged":"__TAURI_BUNDLE_TYPE_VAR_UNK -> __TAURI_BUNDLE_TYPE_VAR_NSS"};
  }
}
'@
    }
    [P26BundleDiff]::Verify($Source,$Packaged)
}
function Open-Hive([string]$Name){
    [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]([Enum]::Parse([Microsoft.Win32.RegistryHive],$Name)),[Microsoft.Win32.RegistryView]::Registry64)
}
function Read-Value([string]$Hive,[string]$Path,[string]$Name){
    $base=Open-Hive $Hive
    try{
        $key=$base.OpenSubKey($Path,$false)
        if($null -eq $key){return @{KeyExists=$false;Exists=$false;Kind=$null;Value=$null}}
        try{
            $exists=$key.GetValueNames() -contains $Name
            if(-not $exists){return @{KeyExists=$true;Exists=$false;Kind=$null;Value=$null}}
            return @{KeyExists=$true;Exists=$true;Kind=$key.GetValueKind($Name).ToString();Value=$key.GetValue($Name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)}
        }finally{$key.Dispose()}
    }finally{$base.Dispose()}
}
function Read-Tree([string]$Hive,[string]$Path,[int]$Depth=0){
    if($Depth -gt 8){throw 'Registry snapshot depth exceeded'}
    $base=Open-Hive $Hive
    try{
        $key=$base.OpenSubKey($Path,$false)
        if($null -eq $key){return $null}
        try{
            $names=@($key.GetValueNames()|Sort-Object);$children=@($key.GetSubKeyNames()|Sort-Object)
            if($names.Count -gt 64 -or $children.Count -gt 64){throw 'Registry snapshot bounds exceeded'}
            $values=@($names|ForEach-Object {@{Name=$_;Entry=(Read-Value $Hive $Path $_)}})
        }finally{$key.Dispose()}
        $subkeys=@($children|ForEach-Object {@{Name=$_;Tree=(Read-Tree $Hive ($Path+'\'+$_) ($Depth+1))}})
        return @{Values=$values;Children=$subkeys}
    }finally{$base.Dispose()}
}
function Canonical($Value){ConvertTo-Json -InputObject $Value -Depth 30 -Compress}
function Assert-Same($Before,$After,[string]$Label){
    # Hashtable serialization order is not a stable comparator; XML roundtrip values compare structurally via this normalizer.
    function Ordered($Object){
        if($null -eq $Object){return $null}
        if($Object -is [Collections.IDictionary]){
            $ordered=[ordered]@{};foreach($key in @($Object.Keys|Sort-Object)){$ordered[$key]=Ordered $Object[$key]};return $ordered
        }
        if($Object -is [array]){return ,@($Object|ForEach-Object {Ordered $_})}
        return $Object
    }
    if((Canonical (Ordered $Before)) -cne (Canonical (Ordered $After))){throw "Registry changed outside approved ownership: $Label"}
}
function Assert-NoPriorInstallation{
    Assert-LocalOwnedPath $installRoot
    if(Test-Path -LiteralPath $installRoot){throw 'Isolated install directory already exists; manual ownership review required'}
    foreach($hive in @('CurrentUser','LocalMachine')){
        foreach($key in @($uninstallKey,$productKey)+@($associations|ForEach-Object {'Software\Classes\'+$_.ProgId})){
            if($null -ne (Read-Tree $hive $key)){throw "Prior installation/ProgID exists: $hive\$key"}
        }
    }
    if((Read-Value 'CurrentUser' $runKey $productName).Exists){throw 'Prior acceptance Run value exists'}
    foreach($assoc in $associations){
        if((Read-Value 'CurrentUser' ('Software\Classes\.'+$assoc.Extension) ($assoc.ProgId+'_backup')).Exists){throw 'Prior association backup value exists'}
    }
}
function Assert-NoOwnedRunning{
    # NSIS matches by basename, so ANY collision with this reserved basename blocks.
    # Never terminate any process here, nor query unrelated executable names.
    $running=@(Get-CimInstance Win32_Process -Filter "Name='data-viewer-phase26-acceptance.exe'")
    if($running.Count){throw 'An acceptance executable basename is running; close the owned instance or stop for collision review'}
}
function Read-Snapshot{
    if(-not(Test-Path -LiteralPath $snapshotPath)){throw 'Missing immutable pre-install snapshot'}
    $saved=Import-Clixml -LiteralPath $snapshotPath
    if($saved.InstallRoot -cne $installRoot -or $saved.BundleId -cne $bundleId){throw 'Snapshot identity mismatch'}
    return $saved
}
function Assert-ProtectedUnchanged($Saved){
    foreach($assoc in $associations){
        $ext=$assoc.Extension
        Assert-Same $Saved.UserChoice[$ext] (Read-Tree 'CurrentUser' ('Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.'+$ext+'\UserChoice')) "UserChoice .$ext (never restore this protected key)"
        Assert-Same $Saved.MachineClasses[$ext] (Read-Tree 'LocalMachine' ('Software\Classes\.'+$ext)) "HKLM .$ext"
    }
}
function Read-BundleReceipt{
    $receipt=Get-Content -LiteralPath $receiptPath -Raw|ConvertFrom-Json
    Assert-LocalOwnedPath $receipt.Installer
    if((Hash $receipt.Installer) -cne $receipt.InstallerSha256){throw 'Installer hash changed since audited bundle'}
    if((Hash $candidate) -cne $receipt.CandidateSha256){throw 'Final candidate changed; rebuild/review bundle'}
    if((Hash $configPath) -cne $receipt.ConfigSha256){throw 'Tracked installer config changed; rebuild/review bundle'}
    if((Hash $hookPath) -cne $receipt.HookSha256){throw 'Installer hook changed; rebuild/review bundle'}
    Assert-LocalOwnedPath $receipt.PackagedExecutable
    if((Hash $receipt.PackagedExecutable) -cne $receipt.PackagedExeSha256){throw 'Audited packaged executable changed'}
    Assert-PackagedExecutable $candidate $receipt.PackagedExecutable|Out-Null
    return $receipt
}
function Assert-SystemApproval{
    if(-not $PermitAssociationChanges){throw 'Install/Uninstall/Restore require explicit Root-reviewed system-change approval and -PermitAssociationChanges; absent by default'}
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=New-Object Security.Principal.WindowsPrincipal($identity)
    if($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run per-user acceptance without elevation'}
}
if($Stage -eq 'Syntax'){
    $tokens=$null;$parseErrors=$null
    [Management.Automation.Language.Parser]::ParseFile($PSCommandPath,[ref]$tokens,[ref]$parseErrors)|Out-Null
    if($parseErrors.Count){$parseErrors|ForEach-Object {Write-Error $_};exit 1}
    Get-Content -LiteralPath $configPath -Raw|ConvertFrom-Json|Out-Null
    Write-Output 'Installer script syntax and draft JSON parsed; no build/install/registry writes.';exit 0
}
if($Stage -eq 'Plan'){
    [ordered]@{Status='draft-not-executed';Candidate=$candidate;Config=$configPath;IsolatedTarget=$targetRoot;InstallRoot=$installRoot;Product=$productName;Identifier=$bundleId;UninstallKey=('HKCU\'+$uninstallKey);ProgIds=@($associations.ProgId);AssociationChanges=@('.dvnb','.csv','.parquet');UserChoice='Read-only snapshot; never write';Build='Copy final candidate; bundle may patch only the exact UNK-to-NSS marker; source stays unchanged';Approval='Build requires Root final-candidate signal; install/registry restoration requires explicit separate system approval'}|ConvertTo-Json -Depth 4
    exit 0
}
if($Stage -eq 'Build'){
    # Root runs only after the final candidate is stable; this stage never invokes Cargo build.
    $copiedExe=Join-Path $targetRoot 'release/data-viewer-phase26-acceptance.exe'
    Assert-LocalOwnedPath $copiedExe
    if(Test-Path -LiteralPath $receiptPath){throw 'Bundle receipt already exists; preserve prior evidence and review before rebuilding'}
    $before=Hash $candidate
    $configBefore=Hash $configPath
    $hookBefore=Hash $hookPath
    New-Item -ItemType Directory -Force -Path (Join-Path $targetRoot 'release')|Out-Null
    Copy-Item -LiteralPath $candidate -Destination $copiedExe
    if((Hash $copiedExe) -cne $before){throw 'Copied candidate hash mismatch'}
    $env:CARGO_TARGET_DIR=$targetRoot
    $env:CARGO_HOME=Join-Path $projectRoot '.tmp/duckdb-size-tools/cargo-home'
    $env:CARGO_NET_OFFLINE='true';$env:RUSTUP_TOOLCHAIN='stable'
    Set-Location -LiteralPath $projectRoot
    # Resolve only the checked-in hook path, eliminating merge-file-relative ambiguity.
    $resolvedConfig=Get-Content -LiteralPath $configPath -Raw|ConvertFrom-Json
    if($resolvedConfig.bundle.windows.nsis.installerHooks -cne 'windows/installer-hooks.nsh'){throw 'Unexpected tracked hook path'}
    $resolvedConfig.bundle.windows.nsis.installerHooks=$hookPath
    $resolvedPath=Join-Path $draftRoot 'resolved.acceptance.conf.json'
    Write-Json $resolvedPath $resolvedConfig
    & node node_modules/@tauri-apps/cli/tauri.js bundle --config $resolvedPath --bundles nsis --ci --no-sign
    if($LASTEXITCODE -ne 0){throw 'Draft bundle failed; do not install partial outputs'}
    if((Hash $candidate) -cne $before){throw 'Candidate changed during bundling'}
    if((Hash $configPath) -cne $configBefore -or (Hash $hookPath) -cne $hookBefore){throw 'Installer config/hook changed during bundling; no receipt issued'}
}
if($Stage -in @('Build','Audit')){
    if(Test-Path -LiteralPath $receiptPath){throw 'Bundle receipt already exists; preserve previous audit evidence'}
    if($Stage -eq 'Audit'){
        $before=Hash $candidate;$configBefore=Hash $configPath;$hookBefore=Hash $hookPath
        $resolvedConfig=Get-Content -LiteralPath $configPath -Raw|ConvertFrom-Json
        $resolvedConfig.bundle.windows.nsis.installerHooks=$hookPath
        $actualResolved=Get-Content -LiteralPath (Join-Path $draftRoot 'resolved.acceptance.conf.json') -Raw|ConvertFrom-Json
        if((Canonical $resolvedConfig) -cne (Canonical $actualResolved)){throw 'Tracked config no longer matches the bundled resolved config'}
    }
    $nsi=Join-Path $targetRoot 'release/nsis/x64/installer.nsi'
    $source=Get-Content -LiteralPath $nsi -Raw
    foreach($required in @('!define PRODUCTNAME "Data Viewer Phase26 Acceptance"','!define MANUFACTURER "denrew88"','!define BUNDLEID "com.denrew88.data-viewer-phase26-acceptance"','!define MAINBINARYNAME "data-viewer-phase26-acceptance"','!define INSTALLMODE "currentUser"','RequestExecutionLevel user','!define INSTALLWEBVIEW2MODE ""','!define MINIMUMWEBVIEW2VERSION ""','!define WEBVIEW2BOOTSTRAPPERPATH ""','!define WEBVIEW2INSTALLERPATH ""')){
        if(-not $source.Contains($required)){throw "Generated NSIS scope mismatch: $required"}
    }
    foreach($assoc in $associations){
        if(-not $source.Contains(('!insertmacro APP_ASSOCIATE "'+$assoc.Extension+'" "'+$assoc.ProgId+'"'))){throw 'Generated association identity mismatch'}
    }
    $postInstall=$source.IndexOf('!insertmacro NSIS_HOOK_POSTINSTALL',[StringComparison]::Ordinal)
    if($postInstall -le $source.LastIndexOf('!insertmacro APP_ASSOCIATE ',[StringComparison]::Ordinal)){throw 'Post-install hook does not run after associations'}
    if(-not $source.Contains(('!include "'+$hookPath+'"'))){throw 'Generated installer does not include the audited shared hook'}
    $hookSource=Get-Content -LiteralPath $hookPath -Raw
    $quotedOpenCommand='"$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""'
    $rawAssociationLines=@($source -split "`n"|Where-Object {$_ -match '^\s*!insertmacro APP_ASSOCIATE '})
    $rawTemplateQuoted=@($rawAssociationLines|Where-Object {-not $_.TrimEnd().EndsWith($quotedOpenCommand,[StringComparison]::Ordinal)}).Count -eq 0
    $acceptancePart=($hookSource -split '!else if',2)[0]
    $writes=@($acceptancePart -split "`n"|Where-Object {$_ -match '^\s*WriteRegStr '})
    if($writes.Count -ne 3){throw 'Acceptance hook write count is not exactly three'}
    foreach($assoc in $associations){
        $expected='WriteRegStr SHCTX "Software\Classes\'+$assoc.ProgId+'\shell\open\command" "" '+$quotedOpenCommand
        if(@($writes|Where-Object {$_.Trim() -ceq $expected}).Count -ne 1){throw 'Acceptance hook has an unexpected key, value, context or unquoted executable'}
    }
    if($source.Contains('RequestExecutionLevel admin') -and -not $source.Contains('!if "${INSTALLMODE}" == "perMachine"')){throw 'Unexpected unconditional elevation'}
    $outputs=@(Get-ChildItem -LiteralPath (Join-Path $targetRoot 'release/bundle/nsis') -Filter '*.exe' -File)
    if($outputs.Count -ne 1){throw 'Expected exactly one isolated NSIS installer'}
    if((Get-Item -LiteralPath $hookPath).LastWriteTimeUtc -gt $outputs[0].LastWriteTimeUtc){throw 'Hook changed after installer compilation'}
    if((Get-Item -LiteralPath $configPath).LastWriteTimeUtc -gt $outputs[0].LastWriteTimeUtc){throw 'Tracked config changed after installer compilation'}
    # CLI represents configured skip as an empty define. All three install branches
    # are compile-time false; empty minimum version also disables the update path.
    $cfg=Get-Content -LiteralPath $configPath -Raw|ConvertFrom-Json
    if($cfg.bundle.windows.webviewInstallMode.type -cne 'skip'){throw 'Expected explicit WebView2 skip config'}
    $installerHash=Hash $outputs[0].FullName
    $payloadRoot=Join-Path $draftRoot ('payload-audit/'+$installerHash)
    Assert-LocalOwnedPath $payloadRoot
    New-Item -ItemType Directory -Force -Path $payloadRoot|Out-Null
    $sevenZip='C:/Program Files/7-Zip/7z.exe'
    if(-not(Test-Path -LiteralPath $sevenZip)){throw 'Existing local 7-Zip is required; no dependency installed/downloaded'}
    & $sevenZip e '-y' ('-o'+$payloadRoot) $outputs[0].FullName 'data-viewer-phase26-acceptance.exe'
    if($LASTEXITCODE -ne 0){throw 'Failed to extract the one exact EXE payload for audit; installer never executed'}
    $payload=Join-Path $payloadRoot 'data-viewer-phase26-acceptance.exe'
    $proof=Assert-PackagedExecutable $candidate $payload
    if((Hash $candidate) -cne $before){throw 'Original candidate changed during payload audit'}
    Write-Json $receiptPath @{At=(Get-Date).ToUniversalTime().ToString('o');Candidate=$candidate;CandidateSha256=$before;PackagedExecutable=$payload;PackagedExeSha256=(Hash $payload);BundleTypePatch=$proof;Installer=$outputs[0].FullName;InstallerSha256=$installerHash;GeneratedNsi=$nsi;GeneratedNsiSha256=(Hash $nsi);ConfigSha256=$configBefore;HookSha256=$hookBefore;WebView2Mode='skip represented by empty define; install/update branches compile-time disabled';RawTemplateAssociationExeQuoted=$rawTemplateQuoted;EffectivePostInstallCommandQuoted=$true;Status='built-not-installed'}
    Get-Content -LiteralPath $receiptPath;exit 0
}
if($Stage -eq 'Snapshot'){
    Read-BundleReceipt|Out-Null
    if(Test-Path -LiteralPath $snapshotPath){throw 'Pre-install snapshot already exists; never overwrite recovery evidence'}
    Assert-NoPriorInstallation
    $saved=@{At=(Get-Date).ToUniversalTime().ToString('o');InstallRoot=$installRoot;BundleId=$bundleId;Extensions=@{};UserChoice=@{};MachineClasses=@{}}
    foreach($assoc in $associations){
        $ext=$assoc.Extension;$path='Software\Classes\.'+$ext
        $saved.Extensions[$ext]=@{Default=(Read-Value 'CurrentUser' $path '');Backup=(Read-Value 'CurrentUser' $path ($assoc.ProgId+'_backup'));Whole=(Read-Tree 'CurrentUser' $path)}
        $saved.UserChoice[$ext]=Read-Tree 'CurrentUser' ('Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.'+$ext+'\UserChoice')
        $saved.MachineClasses[$ext]=Read-Tree 'LocalMachine' $path
    }
    $saved|Export-Clixml -LiteralPath $snapshotPath -Depth 30
    Write-Output 'Bounded registry snapshot saved. No registry writes; UserChoice remains read-only.';exit 0
}
if($Stage -eq 'Install'){
    Assert-SystemApproval
    $receipt=Read-BundleReceipt;$saved=Read-Snapshot
    Assert-NoPriorInstallation;Assert-NoOwnedRunning;Assert-ProtectedUnchanged $saved
    foreach($assoc in $associations){Assert-Same $saved.Extensions[$assoc.Extension].Whole (Read-Tree 'CurrentUser' ('Software\Classes\.'+$assoc.Extension)) 'Pre-install extension snapshot'}
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $installRoot)|Out-Null
    # /D must be the LAST, unquoted NSIS argument; path is fixed and controlled here.
    $proc=Start-Process -FilePath $receipt.Installer -ArgumentList ('/S /NS /D='+$installRoot) -PassThru -Wait -WindowStyle Hidden
    if($proc.ExitCode -ne 0){throw "Installer exit $($proc.ExitCode); retain snapshot for reviewed recovery"}
    if((Hash $installedExe) -cne $receipt.PackagedExeSha256){throw 'Installed EXE is not the audited packaged executable'}
    $owned=@{}
    foreach($key in $ownedRegistryKeys){$owned[$key]=Read-Tree 'CurrentUser' $key}
    @{InstallRoot=$installRoot;BundleId=$bundleId;InstalledSha256=(Hash $installedExe);OwnedTrees=$owned}|Export-Clixml -LiteralPath $installReceiptPath -Depth 30
    Assert-ProtectedUnchanged $saved
    Write-Output 'Installed; run Verify then actual OS association launch. Installation alone is not association PASS.';exit 0
}
if($Stage -eq 'Verify'){
    $receipt=Read-BundleReceipt;$saved=Read-Snapshot
    if((Hash $installedExe) -cne $receipt.PackagedExeSha256){throw 'Installed EXE hash mismatch'}
    foreach($assoc in $associations){
        $current=Read-Value 'CurrentUser' ('Software\Classes\.'+$assoc.Extension) ''
        if($current.Value -cne $assoc.ProgId){throw 'Extension does not map to isolated ProgID'}
        $command=Read-Value 'CurrentUser' ('Software\Classes\'+$assoc.ProgId+'\shell\open\command') ''
        if($command.Value -cne ('"'+$installedExe+'" "%1"')){throw "Unexpected or unquoted installed open command: $($command.Value)"}
    }
    Assert-ProtectedUnchanged $saved
    Write-Output 'Registry/hash verified; UserChoice retained. Actual ShellExecute + owned installed PID/UI restore still required.';exit 0
}
if($Stage -eq 'Uninstall'){
    Assert-SystemApproval;$saved=Read-Snapshot;$receipt=Read-BundleReceipt
    Assert-LocalOwnedPath $installedExe;Assert-NoOwnedRunning;Assert-ProtectedUnchanged $saved
    if((Hash $installedExe) -cne $receipt.PackagedExeSha256){throw 'Installed ownership hash mismatch'}
    $uninstaller=Join-Path $installRoot 'uninstall.exe'
    $proc=Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if($proc.ExitCode -ne 0){throw 'Uninstall failed; retain all evidence for bounded recovery'}
    Assert-ProtectedUnchanged $saved
    Write-Output 'Uninstaller completed without delete-app-data. Restore exact extension values with the separate Restore stage.';exit 0
}
if($Stage -eq 'Restore'){
    Assert-SystemApproval;$saved=Read-Snapshot;Assert-NoOwnedRunning;Assert-ProtectedUnchanged $saved
    if(Test-Path -LiteralPath $installedExe){throw 'Uninstall the owned acceptance app first'}
    $owned=Import-Clixml -LiteralPath $installReceiptPath
    if($owned.InstallRoot -cne $installRoot -or $owned.BundleId -cne $bundleId){throw 'Installed receipt identity mismatch'}
    if($owned.OwnedTrees.Count -ne $ownedRegistryKeys.Count){throw 'Owned registry key receipt count mismatch'}
    foreach($key in $owned.OwnedTrees.Keys){if($ownedRegistryKeys -cnotcontains $key){throw 'Owned registry key receipt escapes fixed allowlist'}}
    # Validate EVERY key before changing ANY key. Concurrent/unexpected edits require manual review.
    foreach($key in $owned.OwnedTrees.Keys){
        $current=Read-Tree 'CurrentUser' $key
        if($null -ne $current){Assert-Same $owned.OwnedTrees[$key] $current $key}
    }
    foreach($assoc in $associations){
        $ext=$assoc.Extension;$before=$saved.Extensions[$ext];$path='Software\Classes\.'+$ext
        $current=Read-Value 'CurrentUser' $path ''
        $oldValue=if($before.Default.Exists){[string]$before.Default.Value}else{''}
        if($current.Exists -and $current.Value -cne $assoc.ProgId -and $current.Value -cne $oldValue){throw "Concurrent association default edit: .$ext"}
        $backup=Read-Value 'CurrentUser' $path ($assoc.ProgId+'_backup')
        if($backup.Exists -and $backup.Value -cne $oldValue){throw "Concurrent association backup edit: .$ext"}
        # Check unrelated values/subkeys by masking exactly the two values this NSIS macro touches.
        $tree=Read-Tree 'CurrentUser' $path
        $prior=$before.Whole
        $strip={param($t) if($null -eq $t){return @{Values=@();Children=@()}};@{Values=@($t.Values|Where-Object {$_.Name -cne '' -and $_.Name -cne ($assoc.ProgId+'_backup')});Children=@($t.Children)}}
        Assert-Same (& $strip $prior) (& $strip $tree) "Unrelated .$ext entries"
    }
    $base=Open-Hive 'CurrentUser'
    try{
        foreach($assoc in $associations){
            $ext=$assoc.Extension;$path='Software\Classes\.'+$ext;$before=$saved.Extensions[$ext]
            $key=$base.CreateSubKey($path)
            try{
                foreach($entry in @(@{Name='';Saved=$before.Default},@{Name=($assoc.ProgId+'_backup');Saved=$before.Backup})){
                    if($entry.Saved.Exists){$key.SetValue($entry.Name,$entry.Saved.Value,[Microsoft.Win32.RegistryValueKind]([Enum]::Parse([Microsoft.Win32.RegistryValueKind],$entry.Saved.Kind)))}
                    else{$key.DeleteValue($entry.Name,$false)}
                }
                $empty=$key.ValueCount -eq 0 -and $key.SubKeyCount -eq 0
            }finally{$key.Dispose()}
            if(-not $before.Default.KeyExists -and $empty){$base.DeleteSubKey($path,$false)}
        }
        foreach($key in $owned.OwnedTrees.Keys){if($null -ne (Read-Tree 'CurrentUser' $key)){$base.DeleteSubKeyTree($key,$false)}}
    }finally{$base.Dispose()}
    foreach($assoc in $associations){Assert-Same $saved.Extensions[$assoc.Extension].Whole (Read-Tree 'CurrentUser' ('Software\Classes\.'+$assoc.Extension)) 'Exact restored extension tree'}
    Assert-ProtectedUnchanged $saved
    # Keep installation evidence. Never recursively delete unknown files or app-data directories.
    if(Test-Path -LiteralPath $installRoot){
        Assert-LocalOwnedPath $installRoot
        if(@(Get-ChildItem -LiteralPath $installRoot -Force).Count){throw 'Unknown/residual install files retained for review'}
        Remove-Item -LiteralPath $installRoot
    }
    Write-Output 'Exact pre-install extension state restored, including absent-vs-empty values; owned registry keys removed. No UserChoice/HKLM writes.';exit 0
}
