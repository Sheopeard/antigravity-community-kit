[CmdletBinding()]
param(
    [string]$InstallDir = "",
    [string]$StateDir = "",
    [switch]$KeepAssets,
    [switch]$RemoveProxyConfig
)

$ErrorActionPreference = "Stop"
$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$KitRoot = if (Test-Path (Join-Path $ScriptRoot "uninstall.py")) {
    $ScriptRoot
} else {
    Join-Path $ScriptRoot "antigravity-community-kit"
}
$UninstallPy = Join-Path $KitRoot "uninstall.py"

if (-not (Test-Path $UninstallPy)) {
    throw "Missing uninstall.py under: $KitRoot"
}

$PythonExe = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $PythonExe) {
    $PythonExe = (Get-Command py -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
}
if (-not $PythonExe) {
    throw "Python 3.9+ is required in PATH to run restore scripts."
}

$argsList = @($UninstallPy)
if ($InstallDir) { $argsList += @("--install-dir", $InstallDir) }
if ($StateDir) { $argsList += @("--state-dir", $StateDir) }
if ($KeepAssets) { $argsList += "--keep-assets" }
if ($RemoveProxyConfig) { $argsList += "--remove-proxy-config" }

& $PythonExe @argsList
exit $LASTEXITCODE
