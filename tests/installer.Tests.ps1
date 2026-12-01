#requires -Version 5.1
<#
Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tests\installer.Tests.ps1
Self-contained assertions; Pester, Node, Python, and npm are not required.
All mutations are under a fresh %TEMP% directory. CIM, process stop/start, and
registry enumeration are mocked. No real Douyin process can be stopped.
#>
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
$project = Split-Path -Parent $PSScriptRoot
. (Join-Path $project 'install.ps1')
$script:TestRoot = Join-Path ([IO.Path]::GetTempPath()) ('douyin-sidebar-installer-tests_' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($script:TestRoot)
$script:Utf8 = New-Object System.Text.UTF8Encoding($false, $true)
$script:Passed = 0
$script:Failed = New-Object System.Collections.ArrayList
$script:CaseNumber = 0
$script:BaseConfirm = ${function:Confirm-DouyinFileHash}
$script:InstallerPath = Join-Path $project 'install.ps1'

function Assert-True {
    param([bool]$Condition, [string]$Message = 'Assertion failed')
    if (-not $Condition) { throw $Message }
}
function Assert-Equal {
    param($Actual, $Expected, [string]$Message = 'Values differ')
    if ($Actual -cne $Expected) { throw "$Message. Expected=[$Expected], Actual=[$Actual]" }
}
function Assert-Bytes {
    param([byte[]]$Actual, [byte[]]$Expected, [string]$Message = 'Bytes differ')
    Assert-Equal $Actual.Length $Expected.Length ($Message + ' (length)')
    Assert-Equal (Get-DouyinSha256 $Actual) (Get-DouyinSha256 $Expected) $Message
}
function Assert-Throws {
    param([scriptblock]$Body, [string]$Pattern = '*')
    $caught = $false
    try { & $Body | Out-Null }
    catch { $caught = $true; if ($_.Exception.Message -notlike $Pattern) { throw "Wrong error: $($_.Exception.Message); expected $Pattern" } }
    if (-not $caught) { throw "Expected an error matching $Pattern" }
}
function Reset-TestMocks {
    $script:FakeCim = @()
    $script:StopCalls = @()
    $script:StartCalls = @()
    $script:RegistryEntries = @()
    $script:RegistryKeys = @()
}
function Get-CimInstance {
    [CmdletBinding()]
    param([string]$ClassName, [string]$Filter)
    Assert-Equal $ClassName 'Win32_Process' 'CIM class must be bounded'
    Assert-Equal $Filter "Name='douyin.exe' OR Name='douyin_tray.exe' OR Name='douyin_guard.exe' OR Name='douyin_launcher.exe'" 'CIM query must use the allowlist'
    return $script:FakeCim
}
function Get-ItemProperty {
    [CmdletBinding()]
    param([string]$Path)
    $script:RegistryKeys += $Path
    return $script:RegistryEntries
}
function Stop-Process {
    [CmdletBinding()]
    param([int]$Id, [switch]$Force)
    $match = @($script:FakeCim | Where-Object { $_.ProcessId -eq $Id })
    Assert-Equal $match.Count 1 'Mock stop must identify exactly one fake process'
    Assert-True ($match[0].ExecutablePath.StartsWith($script:TestRoot + '\', [StringComparison]::OrdinalIgnoreCase)) 'TEST SAFETY: attempted stop outside the temporary fake installation'
    $script:StopCalls += $Id
    $script:FakeCim = @($script:FakeCim | Where-Object { $_.ProcessId -ne $Id })
}
function Wait-Process {
    [CmdletBinding()]
    param([int]$Id, [int]$Timeout)
}
function Start-DouyinNativeProcess {
    param([Diagnostics.ProcessStartInfo]$StartInfo)
    Assert-True ($StartInfo.FileName.StartsWith($script:TestRoot + '\', [StringComparison]::OrdinalIgnoreCase)) 'TEST SAFETY: attempted start outside the temporary fake installation'
    Assert-True (Test-DouyinSamePath ([IO.Path]::GetDirectoryName($StartInfo.FileName)) $StartInfo.WorkingDirectory) 'Working directory must match the selected executable'
    Assert-True (-not $StartInfo.UseShellExecute) 'Child environment requires UseShellExecute=false'
    Assert-True (-not $StartInfo.EnvironmentVariables.ContainsKey('ELECTRON_RUN_AS_NODE')) 'Electron Node mode must not leak into the launched child'
    Assert-True (-not $StartInfo.EnvironmentVariables.ContainsKey('NODE_OPTIONS')) 'Node options must not leak into the launched child'
    $script:StartCalls += $StartInfo.FileName
}
function New-TestProcess {
    param([int]$Id, [string]$Path, [string]$CommandLine = '')
    $name = 'douyin.exe'
    if ($Path) { $name = [IO.Path]::GetFileName($Path) }
    return [pscustomobject]@{ ProcessId = $Id; Name = $name; ExecutablePath = $Path; CommandLine = $CommandLine }
}
function New-TestFixture {
    param([byte[]]$Original, [switch]$Flat)
    $script:CaseNumber++
    $unicode = ([string][char]0x6d4b) + ([string][char]0x8bd5)
    $root = Join-Path $script:TestRoot ('case ' + $script:CaseNumber + ' ' + $unicode)
    $app = Join-Path $root 'Fake Douyin'
    $version = Join-Path $app '8.8.0'
    if ($Flat) { $version = $app }
    $preload = Join-Path $version 'resources\app.asar.unpacked\preload.js'
    $source = Join-Path $root 'src\sidebar.js'
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($preload))
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($source))
    [void][IO.Directory]::CreateDirectory((Join-Path $version 'tray'))
    [IO.File]::WriteAllBytes((Join-Path $app 'douyin.exe'), [byte[]]@(0x4d, 0x5a))
    [IO.File]::WriteAllBytes((Join-Path $app 'douyin_guard.exe'), [byte[]]@(0x4d, 0x5a))
    [IO.File]::WriteAllBytes((Join-Path $app 'douyin_launcher.exe'), [byte[]]@(0x4d, 0x5a))
    [IO.File]::WriteAllBytes((Join-Path $version 'tray\douyin_tray.exe'), [byte[]]@(0x4d, 0x5a))
    if ($null -eq $Original) { $Original = Join-DouyinBytes -Parts @([byte[]]@(239, 187, 191), $script:Utf8.GetBytes("// dypc4k existing patch`r`nwindow.oldPatch = 4; // no final newline")) }
    [IO.File]::WriteAllBytes($preload, $Original)
    [IO.File]::WriteAllBytes($source, $script:Utf8.GetBytes('(() => { window.sidebarFixture = 1; })();'))
    $account = Join-Path $root 'account-sentinel.bin'
    [IO.File]::WriteAllBytes($account, [byte[]]@(0, 255, 128, 4, 1))
    return [pscustomobject]@{ Root = $root; App = $app; Version = $version; Exe = (Join-Path $app 'douyin.exe'); Guard = (Join-Path $app 'douyin_guard.exe'); Launcher = (Join-Path $app 'douyin_launcher.exe'); Tray = (Join-Path $version 'tray\douyin_tray.exe'); Preload = $preload; Source = $source; Original = $Original; Account = $account }
}
function Invoke-TestFixture {
    param($Fixture, [string]$Action = 'Install', [switch]$Restart)
    return Invoke-DouyinSidebarInstaller -Action $Action -InstallPath $Fixture.Version -SourcePath $Fixture.Source -NoRestart:(-not $Restart)
}
function Read-TestBytes { param([string]$Path) return ,([IO.File]::ReadAllBytes($Path)) }
function Get-TestBackupCount {
    param($Fixture)
    $dir = Join-Path ([IO.Path]::GetDirectoryName($Fixture.Preload)) '.douyin-sidebar-layout-backups'
    if (-not [IO.Directory]::Exists($dir)) { return 0 }
    return @(Get-ChildItem -LiteralPath $dir -Filter '*.json' -File).Count
}
function Test-Case {
    param([string]$Name, [scriptblock]$Body)
    Reset-TestMocks
    try { & $Body; $script:Passed++; Write-Host ('PASS ' + $Name) }
    catch {
        [void]$script:Failed.Add([pscustomobject]@{ Name = $Name; Error = $_.Exception.Message; Position = $_.ScriptStackTrace })
        Write-Host ('FAIL ' + $Name + ': ' + $_.Exception.Message) -ForegroundColor Red
    }
}

try {
    Test-Case 'Install appends full payload and preserves original BOM/CRLF bytes' {
        $f = New-TestFixture
        $r = Invoke-TestFixture $f
        Assert-True $r.Changed
        Assert-Equal $r.State 'Installed'
        $bytes = Read-TestBytes $f.Preload
        Assert-Bytes (Copy-DouyinBytes $bytes 0 $f.Original.Length) $f.Original
        $block = New-DouyinPatchBlock $f.Source
        Assert-Bytes $bytes (Join-DouyinBytes -Parts @($f.Original, $block.Bytes))
        Assert-Equal $script:StartCalls.Count 0
        Assert-Bytes (Read-TestBytes $f.Account) ([byte[]]@(0, 255, 128, 4, 1)) 'Account sentinel changed'
    }
    Test-Case 'Repeated install is byte/mtime/backup idempotent' {
        $f = New-TestFixture
        $first = Invoke-TestFixture $f
        $bytes = Read-TestBytes $f.Preload
        $stamp = [IO.File]::GetLastWriteTimeUtc($f.Preload)
        $r = Invoke-TestFixture $f
        Assert-True (-not $r.Changed)
        Assert-Bytes (Read-TestBytes $f.Preload) $bytes
        Assert-Equal ([IO.File]::GetLastWriteTimeUtc($f.Preload)) $stamp
        Assert-Equal (Get-TestBackupCount $f) 1
    }
    Test-Case 'Uninstall restores exact original bytes without consulting earlier backups' {
        $f = New-TestFixture
        $r = Invoke-TestFixture $f
        $m = Get-Content -LiteralPath $r.BackupManifest -Raw | ConvertFrom-Json
        [IO.File]::WriteAllBytes((Join-Path $r.BackupDirectory $m.BackupFile), [byte[]]@(42))
        [IO.File]::WriteAllText($r.BackupManifest, 'deliberately broken audit metadata')
        $r = Invoke-TestFixture $f 'Uninstall'
        Assert-True $r.Changed
        Assert-Equal $r.State 'NotInstalled'
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        $r = Invoke-TestFixture $f 'Uninstall'
        Assert-True (-not $r.Changed)
        Assert-Equal (Get-TestBackupCount $f) 2
    }
    Test-Case 'Upgrade replaces own block while preserving later unknown prefix/suffix changes' {
        $f = New-TestFixture
        $null = Invoke-TestFixture $f
        $unknownHead = $script:Utf8.GetBytes("// unknown UTF8 " + [char]0x4e2d + "`r`n")
        $unknownTail = $script:Utf8.GetBytes("`r`n// unrelated new patch`r`nwindow.laterPatch = 99;`r`n")
        [IO.File]::WriteAllBytes($f.Preload, (Join-DouyinBytes -Parts @($unknownHead, (Read-TestBytes $f.Preload), $unknownTail)))
        [IO.File]::WriteAllText($f.Source, '(() => { window.sidebarFixture = 2; })();', $script:Utf8)
        $status = Invoke-TestFixture $f 'Status'
        Assert-Equal $status.State 'UpgradeAvailable'
        $r = Invoke-TestFixture $f
        Assert-True $r.Changed
        $newBlock = New-DouyinPatchBlock $f.Source
        Assert-Bytes (Read-TestBytes $f.Preload) (Join-DouyinBytes -Parts @($unknownHead, $f.Original, $newBlock.Bytes, $unknownTail))
        $null = Invoke-TestFixture $f 'Uninstall'
        Assert-Bytes (Read-TestBytes $f.Preload) (Join-DouyinBytes -Parts @($unknownHead, $f.Original, $unknownTail))
    }
    Test-Case 'Original newline variants and Unicode payload BOM round-trip byte-for-byte' {
        $variants = @(
            $script:Utf8.GetBytes('global.a=1;'),
            $script:Utf8.GetBytes("// original`n"),
            $script:Utf8.GetBytes("// original`r`n"),
            (Join-DouyinBytes -Parts @([byte[]]@(239, 187, 191), $script:Utf8.GetBytes("// " + [char]0x97f3)))
        )
        foreach ($original in $variants) {
            $f = New-TestFixture -Original $original
            $payload = Join-DouyinBytes -Parts @([byte[]]@(239, 187, 191), $script:Utf8.GetBytes(";(() => { window.label='" + [char]0x4e2d + "'; })();`r`n"))
            [IO.File]::WriteAllBytes($f.Source, $payload)
            $null = Invoke-TestFixture $f
            $null = Invoke-TestFixture $f 'Uninstall'
            Assert-Bytes (Read-TestBytes $f.Preload) $original
        }
    }
    Test-Case 'Backup contains original bytes and matching before/after/source hashes' {
        $f = New-TestFixture
        $r = Invoke-TestFixture $f
        $m = $script:Utf8.GetString((Read-TestBytes $r.BackupManifest)) | ConvertFrom-Json
        Assert-Bytes (Read-TestBytes (Join-Path $r.BackupDirectory $m.BackupFile)) $f.Original
        Assert-Equal $m.BeforeSha256 (Get-DouyinSha256 $f.Original)
        Assert-Equal $m.AfterSha256 (Get-DouyinSha256 (Read-TestBytes $f.Preload))
        Assert-Equal $m.SourceSha256 (Get-DouyinSha256 (Read-TestBytes $f.Source))
        Assert-True (Test-DouyinSamePath $m.PreloadPath $f.Preload)
        Assert-Equal @(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($f.Preload)) -Filter '*.tmp').Count 0
        Assert-Equal @(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($f.Preload)) -Filter '*.rollback').Count 0
    }
    Test-Case 'Status is read-only and missing source is allowed for status/uninstall' {
        $f = New-TestFixture
        $r = Invoke-TestFixture $f 'Status'
        Assert-Equal $r.State 'NotInstalled'
        Assert-Equal (Get-TestBackupCount $f) 0
        $null = Invoke-TestFixture $f
        [IO.File]::Delete($f.Source)
        Assert-Equal (Invoke-TestFixture $f 'Status').State 'Installed'
        $null = Invoke-TestFixture $f 'Uninstall'
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
    }
    Test-Case 'Incomplete/reversed/duplicate markers fail closed without backups or stops' {
        $variants = @(
            ('x;' + $script:DouyinSidebarBegin),
            ('x;' + $script:DouyinSidebarEnd),
            ($script:DouyinSidebarEnd + $script:DouyinSidebarBegin),
            ($script:DouyinSidebarBegin + $script:DouyinSidebarBegin + $script:DouyinSidebarEnd),
            ($script:DouyinSidebarBegin + $script:DouyinSidebarEnd + $script:DouyinSidebarEnd)
        )
        foreach ($variant in $variants) {
            $f = New-TestFixture -Original $script:Utf8.GetBytes($variant)
            Assert-Throws { Invoke-TestFixture $f } '*markers*'
            Assert-Throws { Invoke-TestFixture $f 'Uninstall' } '*markers*'
            Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
            Assert-Equal (Get-TestBackupCount $f) 0
        }
        Assert-Equal $script:StopCalls.Count 0
    }
    Test-Case 'UTF16/NUL/invalid UTF8/empty preload files are incompatible and unchanged' {
        $variants = @([byte[]]@(255, 254, 120, 0), [byte[]]@(120, 0, 121), [byte[]]@(0xc3, 0x28), (New-Object byte[] 0))
        foreach ($variant in $variants) {
            $f = New-TestFixture -Original $variant
            Assert-Throws { Invoke-TestFixture $f }
            Assert-Bytes (Read-TestBytes $f.Preload) $variant
            Assert-Equal (Get-TestBackupCount $f) 0
        }
    }
    Test-Case 'Missing/invalid/marker-bearing renderer source fails without modifying target' {
        foreach ($mode in @('missing', 'invalid', 'marker')) {
            $f = New-TestFixture
            if ($mode -eq 'missing') { [IO.File]::Delete($f.Source) }
            elseif ($mode -eq 'invalid') { [IO.File]::WriteAllBytes($f.Source, [byte[]]@(0xff)) }
            else { [IO.File]::WriteAllText($f.Source, $script:DouyinSidebarBegin, $script:Utf8) }
            Assert-Throws { Invoke-TestFixture $f }
            Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
            Assert-Equal (Get-TestBackupCount $f) 0
        }
    }
    Test-Case 'Atomic replacement failure leaves original in place and preserves backup' {
        $f = New-TestFixture
        $handle = New-Object System.IO.FileStream($f.Preload, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try { Assert-Throws { Invoke-TestFixture $f } '*Atomic update failed before replacement*' }
        finally { $handle.Dispose() }
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal (Get-TestBackupCount $f) 1
    }
    Test-Case 'Post-write verification failure atomically rolls back exact original bytes' {
        $f = New-TestFixture
        $script:InjectedPath = $f.Preload
        function Confirm-DouyinFileHash {
            param([string]$Path, [string]$ExpectedHash)
            if (Test-DouyinSamePath $Path $script:InjectedPath) { throw 'injected post-write verification failure' }
            & $script:BaseConfirm $Path $ExpectedHash
        }
        Assert-Throws { Invoke-TestFixture $f } '*original bytes were restored*'
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal (Get-TestBackupCount $f) 1
    }
    Test-Case 'Concurrent modification before replacement is preserved and rejected' {
        $f = New-TestFixture
        $script:InjectedPath = $f.Preload
        $script:ConcurrentBytes = $script:Utf8.GetBytes('// concurrent patch before commit')
        function Confirm-DouyinFileHash {
            param([string]$Path, [string]$ExpectedHash)
            & $script:BaseConfirm $Path $ExpectedHash
            if ($Path.EndsWith('.tmp')) { [IO.File]::WriteAllBytes($script:InjectedPath, $script:ConcurrentBytes) }
        }
        Assert-Throws { Invoke-TestFixture $f } '*concurrent/unknown changes*'
        Assert-Bytes (Read-TestBytes $f.Preload) $script:ConcurrentBytes
    }
    Test-Case 'Concurrent modification after replacement is never overwritten by rollback' {
        $f = New-TestFixture
        $script:InjectedPath = $f.Preload
        $script:ConcurrentBytes = $script:Utf8.GetBytes('// concurrent patch after commit')
        function Confirm-DouyinFileHash {
            param([string]$Path, [string]$ExpectedHash)
            if (Test-DouyinSamePath $Path $script:InjectedPath) {
                [IO.File]::WriteAllBytes($Path, $script:ConcurrentBytes)
                throw 'injected concurrent write'
            }
            & $script:BaseConfirm $Path $ExpectedHash
        }
        Assert-Throws { Invoke-TestFixture $f } '*rollback did not overwrite it*'
        Assert-Bytes (Read-TestBytes $f.Preload) $script:ConcurrentBytes
        Assert-Equal @(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($f.Preload)) -Filter '*.rollback').Count 1
    }
    Test-Case 'NoRestart refuses running target before backups/locks and never stops/starts' {
        $f = New-TestFixture
        $script:FakeCim = @(New-TestProcess 41001 $f.Exe)
        Assert-Throws { Invoke-TestFixture $f } '*NoRestart*'
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal $script:StopCalls.Count 0
        Assert-Equal $script:StartCalls.Count 0
        Assert-Equal (Get-TestBackupCount $f) 0
        Assert-True (-not [IO.File]::Exists((Join-Path ([IO.Path]::GetDirectoryName($f.Preload)) '.douyin-sidebar-layout.lock')))
    }
    Test-Case 'NoRestart refuses a running target launcher before backups or writes' {
        $f = New-TestFixture
        $before = Read-TestBytes $f.Preload
        $script:FakeCim = @(New-TestProcess 41500 $f.Launcher)
        Assert-Throws { Invoke-TestFixture $f } '*NoRestart*'
        Assert-Bytes (Read-TestBytes $f.Preload) $before
        Assert-Equal $script:StopCalls.Count 0
        Assert-Equal $script:StartCalls.Count 0
        Assert-Equal (Get-TestBackupCount $f) 0
        Assert-True (-not [IO.File]::Exists((Join-Path ([IO.Path]::GetDirectoryName($f.Preload)) '.douyin-sidebar-layout.lock')))
    }
    Test-Case 'Default install stops launcher and starts the selected main executable' {
        $f = New-TestFixture
        $script:FakeCim = @(New-TestProcess 41501 $f.Launcher)
        $r = Invoke-TestFixture $f -Restart
        Assert-Equal ($script:StopCalls -join ',') '41501' 'Target launcher must stop before replacement'
        Assert-Equal $script:FakeCim.Count 0
        Assert-Equal $script:StartCalls.Count 1
        Assert-True (Test-DouyinSamePath $script:StartCalls[0] $f.Exe)
        Assert-True $r.Restarted
        Assert-True $r.Changed
        Assert-Equal $r.State 'Installed'
    }
    Test-Case 'Only exact selected launcher/guard/tray/main paths are stopped and main restarts' {
        $f = New-TestFixture
        $other = New-TestFixture
        $otherVersionTray = Join-Path $f.App '9.0.0\tray\douyin_tray.exe'
        $script:FakeCim = @(
            (New-TestProcess 42000 $f.Launcher),
            (New-TestProcess 42001 $f.Exe),
            (New-TestProcess 42002 $f.Guard),
            (New-TestProcess 42003 $f.Tray),
            (New-TestProcess 42004 $other.Exe),
            (New-TestProcess 42005 $otherVersionTray)
        )
        $r = Invoke-TestFixture $f -Restart
        Assert-Equal ($script:StopCalls -join ',') '42000,42002,42003,42001' 'Launcher, guard, and tray must stop before main'
        Assert-Equal (($script:FakeCim | ForEach-Object { $_.ProcessId }) -join ',') '42004,42005'
        Assert-Equal $script:StartCalls.Count 1
        Assert-True (Test-DouyinSamePath $script:StartCalls[0] $f.Exe)
        Assert-True $r.Restarted
        Assert-Bytes (Read-TestBytes $other.Preload) $other.Original
    }
    Test-Case 'Default install starts closed target while NoRestart does not' {
        $f = New-TestFixture
        $r = Invoke-TestFixture $f -Restart
        Assert-True $r.Restarted
        Assert-Equal $script:StartCalls.Count 1
        $other = New-TestFixture
        $r = Invoke-TestFixture $other
        Assert-True (-not $r.Restarted)
        Assert-Equal $script:StartCalls.Count 1
    }
    Test-Case 'Uninstall restarts only when selected target had been running' {
        $f = New-TestFixture
        $null = Invoke-TestFixture $f
        $script:FakeCim = @(New-TestProcess 43001 $f.Exe)
        $r = Invoke-TestFixture $f 'Uninstall' -Restart
        Assert-True $r.Restarted
        Assert-Equal $script:StartCalls.Count 1
        $null = Invoke-TestFixture $f
        $r = Invoke-TestFixture $f 'Uninstall' -Restart
        Assert-True (-not $r.Restarted)
        Assert-Equal $script:StartCalls.Count 1
    }
    Test-Case 'Unreadable process path fails closed without stopping any process' {
        $f = New-TestFixture
        # Even a plausible command line is not proof of the executable path.
        $script:FakeCim = @((New-TestProcess 44001 $f.Exe), (New-TestProcess 44002 '' ('"' + $f.Exe + '" --fake-command-line')))
        Assert-Throws { Invoke-TestFixture $f -Restart } '*no readable executable path*'
        Assert-Equal $script:StopCalls.Count 0
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
    }
    Test-Case 'Stale PID now belonging to another executable is never stopped' {
        $f = New-TestFixture
        $other = New-TestFixture
        $target = @(Get-DouyinCandidatesFromPath $f.Version)[0]
        $old = [pscustomobject]@{ Id = 45001; ExecutablePath = $f.Exe }
        $script:FakeCim = @(New-TestProcess 45001 $other.Exe)
        Stop-DouyinTargetProcesses $target @($old)
        Assert-Equal $script:StopCalls.Count 0
    }
    Test-Case 'Respawned target blocks write and failed operation attempts original restart' {
        $f = New-TestFixture
        $script:FakeCim = @(New-TestProcess 46001 $f.Exe)
        function Stop-Process {
            [CmdletBinding()]param([int]$Id, [switch]$Force)
            $script:FakeCim = @(New-TestProcess 46002 $f.Exe)
        }
        Assert-Throws { Invoke-TestFixture $f -Restart } '*still running or respawned*'
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal $script:StartCalls.Count 1
    }
    Test-Case 'Explicit version/exe/preload and flat layouts resolve correctly with Unicode/spaces' {
        $f = New-TestFixture
        foreach ($path in @($f.Version, $f.Exe, $f.Preload, $f.App, $f.Launcher)) {
            $items = @(Get-DouyinCandidatesFromPath $path)
            Assert-Equal $items.Count 1
            Assert-True (Test-DouyinSamePath $items[0].PreloadPath $f.Preload)
            Assert-True (Test-DouyinSamePath $items[0].ExePath $f.Exe)
        }
        $flat = New-TestFixture -Flat
        Assert-Equal @(Get-DouyinCandidatesFromPath $flat.App).Count 1
        $null = Invoke-TestFixture $flat
        $null = Invoke-TestFixture $flat 'Uninstall'
        Assert-Bytes (Read-TestBytes $flat.Preload) $flat.Original
    }
    Test-Case 'Version discovery is bounded to immediate version-like directories' {
        $f = New-TestFixture
        $deep = Join-Path $f.App 'misc\9.9.9\resources\app.asar.unpacked'
        [void][IO.Directory]::CreateDirectory($deep)
        [IO.File]::WriteAllText((Join-Path $deep 'preload.js'), 'x;', $script:Utf8)
        $other = Join-Path $f.App '8.9.0\resources\app.asar.unpacked'
        [void][IO.Directory]::CreateDirectory($other)
        [IO.File]::WriteAllText((Join-Path $other 'preload.js'), 'x;', $script:Utf8)
        Assert-Equal @(Get-DouyinCandidatesFromPath $f.App).Count 2
        Assert-Equal @(Get-DouyinCandidatesFromPath $f.Version).Count 1
    }
    Test-Case 'Launcher config selects validated current version and rejects traversal' {
        $f = New-TestFixture
        $other = Join-Path $f.App '8.9.0\resources\app.asar.unpacked'
        [void][IO.Directory]::CreateDirectory($other)
        [IO.File]::WriteAllText((Join-Path $other 'preload.js'), 'x;', $script:Utf8)
        $config = Join-Path $f.App 'launcher_config.json'
        [IO.File]::WriteAllText($config, '{"app_name":"douyin","cur_path":"8.8.0"}', $script:Utf8)
        $selected = Select-DouyinInstallation @(Get-DouyinInstallations $f.App)
        Assert-True (Test-DouyinSamePath $selected.VersionRoot $f.Version)
        [IO.File]::WriteAllBytes($config, (Join-DouyinBytes -Parts @([byte[]]@(239, 187, 191), $script:Utf8.GetBytes("{`r`n" + '"app_name":"douyin","cur_path":"8.8.0"' + "`r`n}"))))
        Assert-True (Test-DouyinSamePath (Get-DouyinConfiguredVersion $f.App) $f.Version) 'Launcher UTF8 BOM/CRLF must be supported'
        foreach ($value in @('..\\8.8.0', '..', 'C:\\other', '8.8.0\\..\\8.9.0')) {
            [IO.File]::WriteAllText($config, ('{"app_name":"douyin","cur_path":"' + $value + '"}'), $script:Utf8)
            Assert-True ([string]::IsNullOrEmpty((Get-DouyinConfiguredVersion $f.App)))
        }
    }
    Test-Case 'CIM renderer module directory takes priority over launcher config' {
        $f = New-TestFixture
        $otherVersion = Join-Path $f.App '8.9.0'
        [void][IO.Directory]::CreateDirectory((Join-Path $otherVersion 'resources\app.asar.unpacked'))
        [IO.File]::WriteAllText((Join-Path $otherVersion 'resources\app.asar.unpacked\preload.js'), 'x;', $script:Utf8)
        [IO.File]::WriteAllText((Join-Path $f.App 'launcher_config.json'), '{"app_name":"douyin","cur_path":"8.8.0"}', $script:Utf8)
        $script:FakeCim = @(New-TestProcess 47001 $f.Exe ('"' + $f.Exe + '" --type=renderer --main-module-dir="' + $otherVersion + '"'))
        $selected = Select-DouyinInstallation @(Get-DouyinInstallations $f.App)
        Assert-True (Test-DouyinSamePath $selected.VersionRoot $otherVersion)
    }
    Test-Case 'Registry probes only HKCU/HKLM uninstall keys and handles absent values' {
        $f = New-TestFixture
        $script:RegistryEntries = @(
            [pscustomobject]@{ Nothing = 'ignored' },
            [pscustomobject]@{ DisplayName = 'Other App'; InstallLocation = 'C:\DoNotUse' },
            [pscustomobject]@{ DisplayName = 'Douyin'; DisplayIcon = ('"' + $f.Exe + '",0') },
            [pscustomobject]@{ DisplayName = (([string][char]0x6296) + [char]0x97f3); InstallLocation = $f.App }
        )
        $paths = @(Get-DouyinRegistryPaths)
        Assert-Equal $script:RegistryKeys.Count 4
        Assert-Equal @($script:RegistryKeys | Where-Object { $_ -notmatch '^HK(?:CU|LM):\\Software\\(?:WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\Uninstall\\\*$' }).Count 0
        Assert-True ($paths -contains $f.Exe)
        Assert-True ($paths -contains $f.App)
    }
    Test-Case 'Explicit invalid InstallPath never falls back to real discovery' {
        $f = New-TestFixture
        $script:FakeCim = @(New-TestProcess 48001 $f.Exe)
        Assert-Throws { Invoke-DouyinSidebarInstaller -InstallPath (Join-Path $f.Root 'does-not-exist') -SourcePath $f.Source -NoRestart } '*No compatible installation*'
        Assert-Equal $script:StopCalls.Count 0
    }
    Test-Case 'Exclusive installer lock prevents concurrent replacement' {
        $f = New-TestFixture
        $lockPath = Join-Path ([IO.Path]::GetDirectoryName($f.Preload)) '.douyin-sidebar-layout.lock'
        $handle = New-Object System.IO.FileStream($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        try { Assert-Throws { Invoke-TestFixture $f } '*Another installer*' }
        finally { $handle.Dispose() }
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal (Get-TestBackupCount $f) 0
    }
    Test-Case 'Child restart strips Electron Node mode without changing parent environment' {
        $f = New-TestFixture
        $oldElectron = [Environment]::GetEnvironmentVariable('ELECTRON_RUN_AS_NODE', 'Process')
        $oldNodeOptions = [Environment]::GetEnvironmentVariable('NODE_OPTIONS', 'Process')
        try {
            [Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE', '1', 'Process')
            [Environment]::SetEnvironmentVariable('NODE_OPTIONS', '--require=not-a-real-module', 'Process')
            $null = Invoke-TestFixture $f -Restart
            Assert-Equal ([Environment]::GetEnvironmentVariable('ELECTRON_RUN_AS_NODE', 'Process')) '1'
            Assert-Equal ([Environment]::GetEnvironmentVariable('NODE_OPTIONS', 'Process')) '--require=not-a-real-module'
            Assert-Equal $script:StartCalls.Count 1
        }
        finally {
            [Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE', $oldElectron, 'Process')
            [Environment]::SetEnvironmentVariable('NODE_OPTIONS', $oldNodeOptions, 'Process')
        }
    }
    Test-Case 'CMD subprocesses pass only fixed actions and preserve exit codes in Unicode/space paths' {
        $f = New-TestFixture
        # A passive argument-recording shim isolates this entrypoint test from
        # all installer discovery/process operations. Never execute an attack
        # probe: benign extra arguments plus static assertions test the policy.
        $shim = @'
param([string]$Action)
$record = [ordered]@{ Action = $Action; RemainingArguments = @($args).Count }
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'cmd-call.json'), ($record | ConvertTo-Json))
if ([IO.File]::Exists((Join-Path $PSScriptRoot 'force-failure.flag'))) { exit 7 }
exit 0
'@
        [IO.File]::WriteAllText((Join-Path $f.Root 'install.ps1'), $shim, $script:Utf8)
        foreach ($name in @('Install', 'Uninstall', 'Status')) {
            [IO.File]::Copy((Join-Path $project ($name + '.cmd')), (Join-Path $f.Root ($name + '.cmd')))
        }
        $oldPause = $env:DOUYIN_SIDEBAR_NO_PAUSE
        $env:DOUYIN_SIDEBAR_NO_PAUSE = '1'
        try {
            foreach ($name in @('Install', 'Status', 'Uninstall')) {
                & (Join-Path $f.Root ($name + '.cmd')) -InstallPath 'ignored benign argument' -NoRestart | Out-Null
                Assert-Equal $LASTEXITCODE 0 ($name + ' CMD exit code')
                $record = [IO.File]::ReadAllText((Join-Path $f.Root 'cmd-call.json')) | ConvertFrom-Json
                Assert-Equal $record.Action $name 'CMD must pass its fixed action'
                Assert-Equal $record.RemainingArguments 0 'CMD must ignore all caller arguments'
            }
            [IO.File]::WriteAllText((Join-Path $f.Root 'force-failure.flag'), 'test-only')
            & (Join-Path $f.Root 'Install.cmd') | Out-Null
            Assert-Equal $LASTEXITCODE 7 'CMD must propagate installer failure'
        }
        finally { $env:DOUYIN_SIDEBAR_NO_PAUSE = $oldPause }
        Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
        Assert-Equal $script:StopCalls.Count 0
        Assert-Equal $script:StartCalls.Count 0
    }
    Test-Case 'Relative InstallPath uses PowerShell current directory and preserves drive roots' {
        $f = New-TestFixture
        Push-Location -LiteralPath $f.Root
        try {
            $r = Invoke-DouyinSidebarInstaller -InstallPath 'Fake Douyin\8.8.0' -SourcePath $f.Source -NoRestart
            Assert-True $r.Changed
            Assert-True (Test-DouyinSamePath $r.PreloadPath $f.Preload)
            Assert-Equal (Get-DouyinFullPath 'C:\') 'C:\'
            Assert-Throws { Get-DouyinFullPath 'C:ambiguous' } '*ambiguous*'
        }
        finally { Pop-Location }
    }
    Test-Case 'Multiple active installations require explicit version selection despite exe-version hint' {
        $f = New-TestFixture
        $other = New-TestFixture
        $a = @(Get-DouyinCandidatesFromPath $f.Version)[0]
        $b = @(Get-DouyinCandidatesFromPath $other.Version)[0]
        $a.IsActive = $true; $b.IsActive = $true; $a.MatchesExeVersion = $true
        function Read-Host { param([string]$Prompt) return '2' }
        $selected = Select-DouyinInstallation @($a, $b)
        Assert-True (Test-DouyinSamePath $selected.PreloadPath $b.PreloadPath)
    }
    Test-Case 'Backup junction is rejected without writing through to another directory' {
        $f = New-TestFixture
        $safeTarget = Join-Path $f.Root 'junction-target'
        [void][IO.Directory]::CreateDirectory($safeTarget)
        $sentinel = Join-Path $safeTarget 'sentinel.txt'
        [IO.File]::WriteAllText($sentinel, 'untouched', $script:Utf8)
        $junction = Join-Path ([IO.Path]::GetDirectoryName($f.Preload)) '.douyin-sidebar-layout-backups'
        New-Item -ItemType Junction -Path $junction -Target $safeTarget -ErrorAction Stop | Out-Null
        try {
            Assert-Throws { Invoke-TestFixture $f } '*reparse point*'
            Assert-Bytes (Read-TestBytes $f.Preload) $f.Original
            Assert-Equal @(Get-ChildItem -LiteralPath $safeTarget -File).Count 1
            Assert-Equal ([IO.File]::ReadAllText($sentinel)) 'untouched'
        }
        finally { [IO.Directory]::Delete($junction) }
    }
    Test-Case 'CMD entrypoints never expand caller arguments or append commands' {
        foreach ($name in @('Install', 'Uninstall', 'Status')) {
            $text = [IO.File]::ReadAllText((Join-Path $project ($name + '.cmd')))
            Assert-True (-not $text.Contains('%*')) 'CMD must not expand the caller argument string'
            Assert-True ($text -notmatch '%(?:[1-9]|~[A-Za-z]*[1-9])') 'CMD must not expand numbered caller arguments'
            $invocations = @($text -split '\r?\n' | Where-Object { $_ -match 'powershell\.exe' })
            Assert-Equal $invocations.Count 1 'CMD must have one fixed PowerShell invocation'
            Assert-True ($invocations[0].EndsWith('-Action ' + $name)) 'Only the fixed action may follow the script path'
            Assert-True ($invocations[0] -notmatch '[&|<>]') 'CMD invocation must not contain command chaining or redirection'
            Assert-True ($text.Contains('System32\WindowsPowerShell\v1.0\powershell.exe'))
            Assert-True ($text.Contains('exit /b %installerExit%'))
            Assert-True ($text.Contains('DOUYIN_SIDEBAR_NO_PAUSE'))
        }
    }
}
finally {
    # This exact GUID path was created by this run. No computed external path is removed.
    $resolved = [IO.Path]::GetFullPath($script:TestRoot)
    $expectedParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
    if ([string]::Equals([IO.Path]::GetDirectoryName($resolved), $expectedParent, [StringComparison]::OrdinalIgnoreCase) -and
        [IO.Path]::GetFileName($resolved) -match '^douyin-sidebar-installer-tests_[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop
    }
    else { throw 'TEST SAFETY: refusing cleanup of an unexpected directory.' }
}
Write-Host ('RESULT: {0} passed, {1} failed; PowerShell {2}' -f $script:Passed, $script:Failed.Count, $PSVersionTable.PSVersion)
if ($script:Failed.Count -gt 0) {
    $script:Failed | Format-List
    exit 1
}
exit 0
