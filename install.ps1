#requires -Version 5.1
<#
Windows PowerShell 5.1, no external runtime required.
Examples:
  .\install.ps1 -Action Install -InstallPath 'D:\Apps\Douyin\8.8.0'
  .\install.ps1 -Action Uninstall -InstallPath 'D:\Apps\Douyin\douyin.exe'
  .\install.ps1 -Action Status
-NoRestart refuses writes if any process belonging to the selected installation
is running. Otherwise it writes without starting the application.
Dot-source this file to use the functions without executing the CLI.
#>
[CmdletBinding()]
param(
    [ValidateSet('Install', 'Uninstall', 'Status')]
    [string]$Action = 'Install',
    [string]$InstallPath,
    [switch]$NoRestart
)

Set-StrictMode -Version 2.0
$script:DouyinSidebarProjectRoot = $PSScriptRoot
$script:DouyinSidebarBegin = '/* ==== douyin-sidebar-layout begin ==== */'
$script:DouyinSidebarEnd = '/* ==== douyin-sidebar-layout end ==== */'
$script:DouyinSidebarUtf8 = New-Object System.Text.UTF8Encoding($false, $true)

function Get-DouyinFullPath {
    param([Parameter(Mandatory = $true)][string]$Path)
    $expanded = [Environment]::ExpandEnvironmentVariables($Path.Trim('"'))
    if ($expanded -match '^[A-Za-z]:[^\\/]') { throw 'Drive-relative paths such as C:folder are ambiguous. Use C:\folder or an ordinary relative path.' }
    if (-not [IO.Path]::IsPathRooted($expanded)) { $expanded = Join-Path (Get-Location).ProviderPath $expanded }
    $full = [IO.Path]::GetFullPath($expanded)
    if ([string]::Equals($full, [IO.Path]::GetPathRoot($full), [StringComparison]::OrdinalIgnoreCase)) { return $full }
    return $full.TrimEnd('\', '/')
}

function Test-DouyinSamePath {
    param([string]$Left, [string]$Right)
    if ([string]::IsNullOrWhiteSpace($Left) -or [string]::IsNullOrWhiteSpace($Right)) { return $false }
    return [string]::Equals((Get-DouyinFullPath $Left), (Get-DouyinFullPath $Right), [StringComparison]::OrdinalIgnoreCase)
}

function Get-DouyinSha256 {
    param([Parameter(Mandatory = $true)][AllowEmptyCollection()][byte[]]$Bytes)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Join-DouyinBytes {
    param([byte[][]]$Parts)
    $stream = New-Object System.IO.MemoryStream
    try {
        foreach ($part in $Parts) {
            if ($null -ne $part -and $part.Length -gt 0) { $stream.Write($part, 0, $part.Length) }
        }
        return ,$stream.ToArray()
    }
    finally { $stream.Dispose() }
}

function Copy-DouyinBytes {
    param([byte[]]$Bytes, [int]$Offset, [int]$Count)
    $result = New-Object byte[] $Count
    if ($Count -gt 0) { [Buffer]::BlockCopy($Bytes, $Offset, $result, 0, $Count) }
    return ,$result
}

function ConvertFrom-DouyinUtf8 {
    param([byte[]]$Bytes, [string]$Label)
    if ($Bytes.Length -gt 33554432) { throw "$Label exceeds the 32 MiB safety limit." }
    if ($Bytes.Length -eq 0) { throw "$Label is empty; refusing an incompatible file." }
    try { $text = $script:DouyinSidebarUtf8.GetString($Bytes) }
    catch { throw "$Label is not valid UTF-8. UTF-16 and legacy code pages are not supported; no file was changed." }
    if ($text.IndexOf([char]0) -ge 0) { throw "$Label contains NUL bytes; refusing an incompatible file." }
    return $text
}

function Get-DouyinPatchLayout {
    param([byte[]]$Bytes)
    $text = ConvertFrom-DouyinUtf8 -Bytes $Bytes -Label 'preload.js'
    $begin = $text.IndexOf($script:DouyinSidebarBegin, [StringComparison]::Ordinal)
    $end = $text.IndexOf($script:DouyinSidebarEnd, [StringComparison]::Ordinal)
    if ($begin -lt 0 -and $end -lt 0) {
        return [pscustomobject]@{ Installed = $false; Offset = $Bytes.Length; Count = 0 }
    }
    if ($begin -lt 0 -or $end -lt $begin -or
        $text.IndexOf($script:DouyinSidebarBegin, $begin + 1, [StringComparison]::Ordinal) -ge 0 -or
        $text.IndexOf($script:DouyinSidebarEnd, $end + 1, [StringComparison]::Ordinal) -ge 0) {
        throw 'The sidebar markers are incomplete, reversed, or duplicated. Refusing to guess or remove unknown content.'
    }
    $offset = $script:DouyinSidebarUtf8.GetByteCount($text.Substring(0, $begin))
    $count = $script:DouyinSidebarUtf8.GetByteCount($text.Substring($begin, $end + $script:DouyinSidebarEnd.Length - $begin))
    return [pscustomobject]@{ Installed = $true; Offset = $offset; Count = $count }
}

function New-DouyinPatchBlock {
    param([Parameter(Mandatory = $true)][string]$SourcePath)
    if (-not [IO.File]::Exists($SourcePath)) { throw "Renderer source is missing: $SourcePath" }
    $source = [IO.File]::ReadAllBytes($SourcePath)
    $text = ConvertFrom-DouyinUtf8 -Bytes $source -Label 'src/sidebar.js'
    if ($text.Contains($script:DouyinSidebarBegin) -or $text.Contains($script:DouyinSidebarEnd)) {
        throw 'src/sidebar.js contains a reserved installer marker.'
    }
    # No separator is added BEFORE the marker: deleting our exact marker span
    # restores every original byte, even a BOM, CRLF, or missing final newline.
    # A preceding // comment can swallow the begin marker, but ends at this CRLF.
    # The semicolon protects an original expression without a trailing semicolon.
    $head = $script:DouyinSidebarUtf8.GetBytes($script:DouyinSidebarBegin + "`r`n;`r`n")
    $tail = $script:DouyinSidebarUtf8.GetBytes("`r`n" + $script:DouyinSidebarEnd)
    return [pscustomobject]@{
        Bytes = (Join-DouyinBytes -Parts @($head, $source, $tail))
        SourceSha256 = (Get-DouyinSha256 $source)
    }
}

function Get-DouyinProcessSnapshot {
    # Query ONLY these executable names. A path is mandatory before any stop.
    $filter = "Name='douyin.exe' OR Name='douyin_tray.exe' OR Name='douyin_guard.exe' OR Name='douyin_launcher.exe'"
    $processes = @(Get-CimInstance -ClassName Win32_Process -Filter $filter -ErrorAction Stop)
    foreach ($process in $processes) {
        $exe = [string]$process.ExecutablePath
        [pscustomobject]@{
            Id = [int]$process.ProcessId
            Name = [string]$process.Name
            ExecutablePath = $exe
            CommandLine = [string]$process.CommandLine
        }
    }
}

function Get-DouyinModuleDirectory {
    param([string]$CommandLine)
    if ($CommandLine -match '(?:^|\s)--main-module-dir(?:=|\s+)(?:"([^"\r\n]+)"|([^\s"\r\n]+))') {
        if ($Matches[1]) { return $Matches[1] }
        return $Matches[2]
    }
}

function ConvertFrom-DouyinExeReference {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) { return }
    $value = [Environment]::ExpandEnvironmentVariables($Value.Trim())
    if ($value -match '^"([^"\r\n]+\.exe)"') { return $Matches[1] }
    if ($value -match '^(.+?\.exe)(?:\s*,\s*-?\d+)?(?:\s+.*)?$') { return $Matches[1] }
    return $value.Trim('"')
}

function Get-DouyinRegistryPaths {
    $keys = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    $chineseName = ([string][char]0x6296) + ([string][char]0x97f3)
    foreach ($key in $keys) {
        foreach ($entry in @(Get-ItemProperty -Path $key -ErrorAction SilentlyContinue)) {
            $displayField = $entry.PSObject.Properties['DisplayName']
            if ($null -eq $displayField) { continue }
            $displayName = [string]$displayField.Value
            if ($displayName -notmatch ('(?i)douyin|' + $chineseName)) { continue }
            foreach ($property in @('InstallLocation', 'DisplayIcon', 'UninstallString')) {
                $field = $entry.PSObject.Properties[$property]
                if ($null -ne $field -and -not [string]::IsNullOrWhiteSpace([string]$field.Value)) {
                    ConvertFrom-DouyinExeReference ([string]$field.Value)
                }
            }
        }
    }
}

function Get-DouyinConfiguredVersion {
    param([string]$ExeRoot)
    $config = Join-Path $ExeRoot 'launcher_config.json'
    if (-not [IO.File]::Exists($config) -or (Get-Item -LiteralPath $config).Length -gt 65536) { return }
    try {
        $json = $script:DouyinSidebarUtf8.GetString([IO.File]::ReadAllBytes($config)).TrimStart([char]0xfeff)
        $settings = $json | ConvertFrom-Json -ErrorAction Stop
        $app = $settings.PSObject.Properties['app_name']
        $current = $settings.PSObject.Properties['cur_path']
        if ($null -eq $app -or $null -eq $current -or [string]$app.Value -ine 'douyin') { return }
        $name = [string]$current.Value
        # Exactly one version-directory name; absolute paths and traversal fail.
        if ($name -notmatch '^(?:app-)?\d+\.\d+(?:\.\d+){0,2}(?:[-_][A-Za-z0-9.-]+)?$') { return }
        $versionRoot = Get-DouyinFullPath (Join-Path $ExeRoot $name)
        if (Test-DouyinSamePath ([IO.Path]::GetDirectoryName($versionRoot)) $ExeRoot) { return $versionRoot }
    }
    catch { Write-Verbose ('Ignoring invalid launcher_config.json: ' + $_.Exception.Message) }
}

function New-DouyinCandidate {
    param([string]$VersionRoot, [string]$ExeRoot, [string]$Origin)
    $preload = Join-Path $VersionRoot 'resources\app.asar.unpacked\preload.js'
    $exe = Join-Path $ExeRoot 'douyin.exe'
    if (-not [IO.File]::Exists($preload) -or -not [IO.File]::Exists($exe)) { return }
    $versionRoot = Get-DouyinFullPath $VersionRoot
    $exeRoot = Get-DouyinFullPath $ExeRoot
    $version = [IO.Path]::GetFileName($versionRoot)
    $fileVersion = [string]([Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion)
    $allowed = @(
        (Join-Path $exeRoot 'douyin.exe'),
        (Join-Path $exeRoot 'douyin_guard.exe'),
        (Join-Path $exeRoot 'douyin_launcher.exe'),
        (Join-Path $exeRoot 'douyin_tray.exe'),
        (Join-Path $versionRoot 'tray\douyin_tray.exe')
    ) | Select-Object -Unique
    [pscustomobject]@{
        VersionRoot = $versionRoot
        ExePath = (Get-DouyinFullPath $exe)
        PreloadPath = (Get-DouyinFullPath $preload)
        Version = $version
        ExeVersion = $fileVersion
        Origin = $Origin
        AllowedProcessPaths = @($allowed)
        IsActive = $false
        IsConfiguredCurrent = (Test-DouyinSamePath $versionRoot (Get-DouyinConfiguredVersion $exeRoot))
        MatchesExeVersion = (-not [string]::IsNullOrWhiteSpace($fileVersion) -and $fileVersion -match ('^' + [regex]::Escape($version) + '(?:\D|$)'))
    }
}

function Get-DouyinCandidatesFromPath {
    param([string]$Path, [string]$Origin = 'Explicit')
    if ([string]::IsNullOrWhiteSpace($Path)) { return }
    try { $path = Get-DouyinFullPath $Path } catch { return }
    if ([IO.File]::Exists($path)) {
        $name = [IO.Path]::GetFileName($path)
        if ($name -ieq 'preload.js') {
            $root = [IO.Directory]::GetParent([IO.Directory]::GetParent([IO.Path]::GetDirectoryName($path)).FullName).FullName
            if (-not (Test-DouyinSamePath $path (Join-Path $root 'resources\app.asar.unpacked\preload.js'))) { return }
            $parent = [IO.Path]::GetDirectoryName($root)
            if ([IO.File]::Exists((Join-Path $root 'douyin.exe'))) { New-DouyinCandidate $root $root $Origin }
            elseif ([IO.File]::Exists((Join-Path $parent 'douyin.exe'))) { New-DouyinCandidate $root $parent $Origin }
            return
        }
        if ($name -notin @('douyin.exe', 'douyin_guard.exe', 'douyin_launcher.exe', 'douyin_tray.exe')) { return }
        $path = [IO.Path]::GetDirectoryName($path)
        if ([IO.Path]::GetFileName($path) -ieq 'tray') { $path = [IO.Path]::GetDirectoryName($path) }
    }
    if (-not [IO.Directory]::Exists($path)) { return }
    $parent = [IO.Path]::GetDirectoryName($path)
    if ([IO.File]::Exists((Join-Path $path 'douyin.exe'))) { New-DouyinCandidate $path $path $Origin }
    elseif ($parent -and [IO.File]::Exists((Join-Path $parent 'douyin.exe'))) { New-DouyinCandidate $path $parent $Origin }
    # Bounded discovery: only immediate version-like children, never recurse.
    foreach ($child in @(Get-ChildItem -LiteralPath $path -Directory -ErrorAction SilentlyContinue)) {
        if ($child.Name -notmatch '^(?:app-)?\d+\.\d+(?:\.\d+){0,2}(?:[-_].*)?$') { continue }
        if ([IO.File]::Exists((Join-Path $child.FullName 'douyin.exe'))) { New-DouyinCandidate $child.FullName $child.FullName $Origin }
        elseif ([IO.File]::Exists((Join-Path $path 'douyin.exe'))) { New-DouyinCandidate $child.FullName $path $Origin }
    }
}

function Get-DouyinInstallations {
    param([string]$InstallPath)
    $found = New-Object System.Collections.ArrayList
    if (-not [string]::IsNullOrWhiteSpace($InstallPath)) {
        foreach ($candidate in @(Get-DouyinCandidatesFromPath $InstallPath 'Explicit')) { [void]$found.Add($candidate) }
    }
    else {
        try {
            foreach ($process in @(Get-DouyinProcessSnapshot)) {
                foreach ($candidate in @(Get-DouyinCandidatesFromPath $process.ExecutablePath 'Running process')) { [void]$found.Add($candidate) }
                $module = Get-DouyinModuleDirectory $process.CommandLine
                if ($module) { foreach ($candidate in @(Get-DouyinCandidatesFromPath $module 'Running module')) { [void]$found.Add($candidate) } }
            }
        }
        catch { Write-Verbose ('CIM discovery failed: ' + $_.Exception.Message) }
        foreach ($path in @(Get-DouyinRegistryPaths)) {
            foreach ($candidate in @(Get-DouyinCandidatesFromPath $path 'Registry')) { [void]$found.Add($candidate) }
        }
        $common = @($script:DouyinSidebarProjectRoot, (Get-Location).Path)
        foreach ($base in @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
            if (-not [string]::IsNullOrWhiteSpace($base)) {
                $common += @(Join-Path $base 'Douyin'; Join-Path $base 'Programs\Douyin'; Join-Path $base 'ByteDance\Douyin')
            }
        }
        foreach ($path in $common) {
            foreach ($candidate in @(Get-DouyinCandidatesFromPath $path 'Common/current directory')) { [void]$found.Add($candidate) }
        }
    }
    $unique = @($found | Group-Object PreloadPath | ForEach-Object { $_.Group[0] })
    try {
        $snapshot = @(Get-DouyinProcessSnapshot)
        foreach ($candidate in $unique) {
            foreach ($process in $snapshot) {
                if (Test-DouyinSamePath $process.ExecutablePath $candidate.ExePath) {
                    $module = Get-DouyinModuleDirectory $process.CommandLine
                    if ($module -and (Test-DouyinSamePath $module $candidate.VersionRoot)) { $candidate.IsActive = $true }
                }
            }
        }
    }
    catch { Write-Verbose ('Active version could not be determined: ' + $_.Exception.Message) }
    return $unique
}

function Select-DouyinInstallation {
    param([object[]]$Candidates)
    if ($Candidates.Count -eq 0) { throw 'No compatible installation found. Pass -InstallPath with the exact version directory, douyin.exe, or preload.js.' }
    if ($Candidates.Count -eq 1) { return $Candidates[0] }
    $active = @($Candidates | Where-Object { $_.IsActive })
    if ($active.Count -eq 1) { return $active[0] }
    $configured = @($Candidates | Where-Object { $_.IsConfiguredCurrent })
    if ($active.Count -eq 0 -and $configured.Count -eq 1) { return $configured[0] }
    $matching = @($Candidates | Where-Object { $_.MatchesExeVersion })
    if ($active.Count -eq 0 -and $configured.Count -eq 0 -and $matching.Count -eq 1) { return $matching[0] }
    Write-Host 'Multiple versions found. Select the ONE version to modify:'
    for ($i = 0; $i -lt $Candidates.Count; $i++) { Write-Host ('[{0}] {1}  (exe: {2})' -f ($i + 1), $Candidates[$i].VersionRoot, $Candidates[$i].ExePath) }
    $choice = Read-Host 'Version number (blank cancels)'
    $number = 0
    if (-not [int]::TryParse($choice, [ref]$number) -or $number -lt 1 -or $number -gt $Candidates.Count) { throw 'No version selected. No file was changed.' }
    return $Candidates[$number - 1]
}

function Assert-DouyinOrdinaryPath {
    param([string]$Path)
    $current = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    while ($null -ne $current) {
        if (($current.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "Refusing a reparse point in the target path: $($current.FullName)" }
        if ($current -is [IO.FileInfo]) { $current = $current.Directory } else { $current = $current.Parent }
    }
}

function Get-DouyinTargetProcesses {
    param($Target)
    $result = @()
    foreach ($process in @(Get-DouyinProcessSnapshot)) {
        if ([string]::IsNullOrWhiteSpace($process.ExecutablePath)) {
            throw 'A Douyin process has no readable executable path. Close Douyin manually before retrying; no process will be stopped by name.'
        }
        foreach ($allowed in $Target.AllowedProcessPaths) {
            if (Test-DouyinSamePath $process.ExecutablePath $allowed) { $result += $process; break }
        }
    }
    return $result
}

function Stop-DouyinTargetProcesses {
    param($Target, [object[]]$Processes)
    # Stop launch/watchdog helpers first so they cannot relaunch the main process mid-update.
    $ordered = @($Processes | Sort-Object @{ Expression = {
        switch ([IO.Path]::GetFileName($_.ExecutablePath).ToLowerInvariant()) {
            'douyin_launcher.exe' { 0 }
            'douyin_guard.exe' { 1 }
            'douyin_tray.exe' { 2 }
            default { 3 }
        }
    } })
    foreach ($process in $ordered) {
        # Requery immediately before Stop-Process to avoid stale PID/path pairs.
        $fresh = @(Get-DouyinTargetProcesses $Target | Where-Object { $_.Id -eq $process.Id -and (Test-DouyinSamePath $_.ExecutablePath $process.ExecutablePath) })
        if ($fresh.Count -ne 1) { continue }
        Stop-Process -Id $fresh[0].Id -Force -ErrorAction Stop
        Wait-Process -Id $fresh[0].Id -Timeout 10 -ErrorAction SilentlyContinue
    }
    if (@(Get-DouyinTargetProcesses $Target).Count -gt 0) { throw 'Selected Douyin processes are still running or respawned. Close them manually and retry.' }
}

function Start-DouyinNativeProcess {
    param([Diagnostics.ProcessStartInfo]$StartInfo)
    $process = [Diagnostics.Process]::Start($StartInfo)
    if ($null -eq $process) { throw 'Windows did not return a process after launch.' }
    $process.Dispose()
}

function Start-DouyinTarget {
    param($Target)
    $startInfo = New-Object Diagnostics.ProcessStartInfo
    $startInfo.FileName = $Target.ExePath
    $startInfo.WorkingDirectory = [IO.Path]::GetDirectoryName($Target.ExePath)
    $startInfo.UseShellExecute = $false
    # Some Electron-based terminals set this for their own children. Remove it
    # ONLY from Douyin's child environment; never change user/machine settings.
    try { $childEnvironment = $startInfo.get_EnvironmentVariables() }
    catch [ArgumentException] {
        # .NET Framework can fail on inherited variables differing only in case
        # (for example HTTP_PROXY/http_proxy). Its getter has already allocated
        # a dictionary; rebuild that child-only copy with case-insensitive keys.
        $childEnvironment = $startInfo.get_EnvironmentVariables()
        $childEnvironment.Clear()
        foreach ($entry in [Environment]::GetEnvironmentVariables().GetEnumerator()) {
            $childEnvironment[[string]$entry.Key] = [string]$entry.Value
        }
    }
    $childEnvironment.Remove('ELECTRON_RUN_AS_NODE')
    $childEnvironment.Remove('NODE_OPTIONS')
    Start-DouyinNativeProcess -StartInfo $startInfo
}

function Write-DouyinDurableBytes {
    param([string]$Path, [byte[]]$Bytes)
    $stream = New-Object System.IO.FileStream($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None, 4096, [IO.FileOptions]::WriteThrough)
    try { $stream.Write($Bytes, 0, $Bytes.Length); $stream.Flush($true) }
    finally { $stream.Dispose() }
}

function Confirm-DouyinFileHash {
    param([string]$Path, [string]$ExpectedHash)
    if ((Get-DouyinSha256 ([IO.File]::ReadAllBytes($Path))) -ne $ExpectedHash) { throw "Post-write hash verification failed: $Path" }
}

function Write-DouyinAtomicPatch {
    param($Target, [byte[]]$Before, [byte[]]$After, [string]$Action, [string]$SourceSha256)
    $path = $Target.PreloadPath
    $directory = [IO.Path]::GetDirectoryName($path)
    $backupDirectory = Join-Path $directory '.douyin-sidebar-layout-backups'
    if ([IO.Directory]::Exists($backupDirectory)) { Assert-DouyinOrdinaryPath $backupDirectory }
    else { [void][IO.Directory]::CreateDirectory($backupDirectory) }
    $id = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ') + '_' + [Guid]::NewGuid().ToString('N')
    $backup = Join-Path $backupDirectory ($id + '.before.bin')
    $manifest = Join-Path $backupDirectory ($id + '.json')
    $temp = Join-Path $directory ('.douyin-sidebar-layout.' + $id + '.tmp')
    $rollback = Join-Path $directory ('.douyin-sidebar-layout.' + $id + '.rollback')
    $beforeHash = Get-DouyinSha256 $Before
    $afterHash = Get-DouyinSha256 $After
    Write-DouyinDurableBytes $backup $Before
    Confirm-DouyinFileHash $backup $beforeHash
    $metadata = [ordered]@{
        SchemaVersion = 1; TimestampUtc = [DateTime]::UtcNow.ToString('o'); Action = $Action
        PreloadPath = $path; ExePath = $Target.ExePath; VersionRoot = $Target.VersionRoot
        BeforeSha256 = $beforeHash; AfterSha256 = $afterHash; SourceSha256 = $SourceSha256
        BeforeLength = $Before.Length; AfterLength = $After.Length; BackupFile = [IO.Path]::GetFileName($backup)
        Note = 'Local audit backup. Uninstall removes only its own marker span; it never restores this full file.'
    }
    Write-DouyinDurableBytes $manifest ($script:DouyinSidebarUtf8.GetBytes(($metadata | ConvertTo-Json -Depth 4)))
    $replaced = $false
    $verified = $false
    try {
        Write-DouyinDurableBytes $temp $After
        Confirm-DouyinFileHash $temp $afterHash
        if ((Get-DouyinSha256 ([IO.File]::ReadAllBytes($path))) -ne $beforeHash) {
            throw 'preload.js changed after it was read. Refusing to overwrite concurrent/unknown changes.'
        }
        # File.Replace is atomic on the same volume and also preserves the target ACL.
        # No delete+move fallback: unsupported filesystems fail safely.
        [IO.File]::Replace($temp, $path, $rollback, $false)
        $replaced = $true
        Confirm-DouyinFileHash $path $afterHash
        $verified = $true
    }
    catch {
        $failure = $_.Exception.Message
        if ($replaced) {
            if ([IO.File]::Exists($path) -and (Get-DouyinSha256 ([IO.File]::ReadAllBytes($path))) -eq $afterHash -and [IO.File]::Exists($rollback)) {
                try {
                    # Reuse the now-vacant staging path for the failed new file.
                    # Passing $null to a .NET string overload becomes an empty
                    # path in Windows PowerShell 5.1, so do not pass a null here.
                    [IO.File]::Replace($rollback, $path, $temp, $false)
                    if ((Get-DouyinSha256 ([IO.File]::ReadAllBytes($path))) -ne $beforeHash) { throw 'Rollback hash mismatch.' }
                    throw "Atomic update failed and original bytes were restored. $failure"
                }
                catch {
                    if ($_.Exception.Message -like 'Atomic update failed and original bytes were restored.*') { throw }
                    throw "Update failed; rollback also failed. Audit backup: $backup. $failure $($_.Exception.Message)"
                }
            }
            throw "Update failed; target contains concurrent changes, so rollback did not overwrite it. Audit backup: $backup. $failure"
        }
        throw "Atomic update failed before replacement; original target was left in place. $failure"
    }
    finally {
        if ([IO.File]::Exists($temp)) {
            try { [IO.File]::Delete($temp) } catch { Write-Warning ('Could not remove installer staging file: ' + $temp) }
        }
        # Keep a rollback file if recovery was not confirmed, for manual inspection.
        if ($verified -and [IO.File]::Exists($rollback)) {
            try { [IO.File]::Delete($rollback) } catch { Write-Warning ('Verified update succeeded; old rollback file remains: ' + $rollback) }
        }
    }
    return $manifest
}

function Invoke-DouyinSidebarInstaller {
    [CmdletBinding()]
    param(
        [ValidateSet('Install', 'Uninstall', 'Status')][string]$Action = 'Install',
        [string]$InstallPath,
        [switch]$NoRestart,
        [string]$SourcePath = (Join-Path $script:DouyinSidebarProjectRoot 'src\sidebar.js')
    )
    $target = Select-DouyinInstallation -Candidates @(Get-DouyinInstallations -InstallPath $InstallPath)
    Assert-DouyinOrdinaryPath $target.PreloadPath
    Assert-DouyinOrdinaryPath $target.ExePath
    $before = [IO.File]::ReadAllBytes($target.PreloadPath)
    $layout = Get-DouyinPatchLayout $before
    $source = $null
    if ($Action -eq 'Install' -or ($Action -eq 'Status' -and [IO.File]::Exists($SourcePath))) { $source = New-DouyinPatchBlock $SourcePath }
    $state = 'NotInstalled'
    if ($layout.Installed) {
        $state = 'Installed'
        if ($null -ne $source) {
            $actual = Copy-DouyinBytes $before $layout.Offset $layout.Count
            if ((Get-DouyinSha256 $actual) -ne (Get-DouyinSha256 $source.Bytes)) { $state = 'UpgradeAvailable' }
        }
    }
    $sourceHash = $null
    if ($null -ne $source) { $sourceHash = $source.SourceSha256 }
    $result = [ordered]@{
        Action = $Action; State = $state; Changed = $false; Restarted = $false
        VersionRoot = $target.VersionRoot; ExePath = $target.ExePath; PreloadPath = $target.PreloadPath
        Sha256 = (Get-DouyinSha256 $before); SourceSha256 = $sourceHash
        BackupDirectory = (Join-Path ([IO.Path]::GetDirectoryName($target.PreloadPath)) '.douyin-sidebar-layout-backups')
        BackupManifest = $null
    }
    if ($Action -eq 'Status') { return [pscustomobject]$result }
    if (($Action -eq 'Install' -and $state -eq 'Installed') -or ($Action -eq 'Uninstall' -and -not $layout.Installed)) { return [pscustomobject]$result }
    $prefix = Copy-DouyinBytes $before 0 $layout.Offset
    $suffixOffset = $layout.Offset + $layout.Count
    $suffix = Copy-DouyinBytes $before $suffixOffset ($before.Length - $suffixOffset)
    if ($Action -eq 'Install') { $after = Join-DouyinBytes -Parts @($prefix, $source.Bytes, $suffix) }
    else { $after = Join-DouyinBytes -Parts @($prefix, $suffix) }

    $processes = @(Get-DouyinTargetProcesses $target)
    if ($NoRestart -and $processes.Count -gt 0) { throw '-NoRestart refuses to modify a running installation. Close its Douyin, tray, and guard processes first.' }
    $lockPath = Join-Path ([IO.Path]::GetDirectoryName($target.PreloadPath)) '.douyin-sidebar-layout.lock'
    if ([IO.File]::Exists($lockPath)) { Assert-DouyinOrdinaryPath $lockPath }
    $lock = $null
    $stopped = $false
    $committed = $false
    try {
        try { $lock = New-Object System.IO.FileStream($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
        catch { throw 'Another installer may be working on this version, or the directory is not writable. No replacement was attempted.' }
        if ((Get-DouyinSha256 ([IO.File]::ReadAllBytes($target.PreloadPath))) -ne $result.Sha256) { throw 'preload.js changed before the installation lock was acquired. Retry after reviewing the new file.' }
        $processes = @(Get-DouyinTargetProcesses $target)
        if ($NoRestart -and $processes.Count -gt 0) { throw '-NoRestart refuses to modify a running installation.' }
        if (-not $NoRestart -and $processes.Count -gt 0) {
            $stopped = $true
            Stop-DouyinTargetProcesses $target $processes
        }
        if (@(Get-DouyinTargetProcesses $target).Count -gt 0) { throw 'A target process is running; no unsafe write was attempted.' }
        $result.BackupManifest = Write-DouyinAtomicPatch -Target $target -Before $before -After $after -Action $Action -SourceSha256 $sourceHash
        $committed = $true
        $result.Changed = $true
        $result.Sha256 = Get-DouyinSha256 ([IO.File]::ReadAllBytes($target.PreloadPath))
        if ($Action -eq 'Install') { $result.State = 'Installed' } else { $result.State = 'NotInstalled' }
    }
    finally {
        # The empty lock file remains: deleting after releasing it creates a race
        # with a second installer opening the same path.
        if ($null -ne $lock) { $lock.Dispose() }
        if (-not $NoRestart -and ($stopped -or ($committed -and $Action -eq 'Install'))) {
            try { Start-DouyinTarget $target; $result.Restarted = $true }
            catch {
                if ($committed) { throw "The $Action file change was verified, but restarting Douyin failed: $($_.Exception.Message)" }
                Write-Warning ('Could not restart Douyin after the failed operation: ' + $_.Exception.Message)
            }
        }
    }
    return [pscustomobject]$result
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        $result = Invoke-DouyinSidebarInstaller -Action $Action -InstallPath $InstallPath -NoRestart:$NoRestart
        $result | Format-List
        exit 0
    }
    catch {
        [Console]::Error.WriteLine('ERROR: ' + $_.Exception.Message)
        exit 1
    }
}
