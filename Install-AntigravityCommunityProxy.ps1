[CmdletBinding()]
param(
    [string]$InstallDir = "",
    [string]$StateDir = "",
    [string]$ProxyUrl = "",
    [string]$ProxyConfig = "",
    [switch]$Check,
    [switch]$Force,
    [switch]$DryRun,
    [switch]$SkipAsar
)

$ErrorActionPreference = "Stop"
$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$KitRoot = if (Test-Path (Join-Path $ScriptRoot "install.py")) {
    $ScriptRoot
} else {
    Join-Path $ScriptRoot "antigravity-community-kit"
}
$InstallPy = Join-Path $KitRoot "install.py"
$PatcherPy = Join-Path $KitRoot "injector\patch_asar_stable.py"

if (-not (Test-Path $InstallPy) -or -not (Test-Path $PatcherPy)) {
    throw "Missing antigravity-community-kit scripts under: $KitRoot"
}

$PythonExe = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $PythonExe) {
    $PythonExe = (Get-Command py -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
}
if (-not $PythonExe) {
    throw "Python 3.9+ is required in PATH to run install/patch scripts."
}

if ($Check) {
    $argsList = @($PatcherPy, "--check")
    if ($InstallDir) { $argsList += @("--install-dir", $InstallDir) }
    if ($StateDir) { $argsList += @("--state-dir", $StateDir) }
    & $PythonExe @argsList
    exit $LASTEXITCODE
}

$argsList = @($InstallPy)
if ($InstallDir) { $argsList += @("--install-dir", $InstallDir) }
if ($StateDir) { $argsList += @("--state-dir", $StateDir) }
if ($ProxyUrl) { $argsList += @("--proxy-url", $ProxyUrl) }
if ($ProxyConfig) { $argsList += @("--proxy-config", $ProxyConfig) }
if ($Force) { $argsList += "--force" }
if ($DryRun) { $argsList += "--dry-run" }
if ($SkipAsar) { $argsList += "--skip-asar" }

& $PythonExe @argsList
exit $LASTEXITCODE
