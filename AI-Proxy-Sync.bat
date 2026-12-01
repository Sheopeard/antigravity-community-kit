@echo off
setlocal
chcp 65001 >nul
set "AI_PROXY_BAT_PATH=%~f0"
set "AI_PROXY_BAT_DIR=%~dp0"
set "AI_PROXY_BAT_ARGS=%*"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Console]::InputEncoding=[System.Text.Encoding]::UTF8; $c=[System.IO.File]::ReadAllText($env:AI_PROXY_BAT_PATH,[System.Text.Encoding]::UTF8); $m='#__'+'PS_START__'; $i=$c.IndexOf($m); if($i -lt 0){throw 'Embedded script marker missing'}; $sb=[scriptblock]::Create($c.Substring($i+$m.Length)); & $sb"
exit /b %ERRORLEVEL%

#__PS_START__
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
try {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12
} catch {}

$ScriptDir = if ($env:AI_PROXY_BAT_DIR) { $env:AI_PROXY_BAT_DIR.TrimEnd('\') } else { (Get-Location).Path }
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$AntigravityConfigPath = if ($env:AI_PROXY_AGY_CONFIG) { $env:AI_PROXY_AGY_CONFIG } else { Join-Path $env:USERPROFILE '.gemini\antigravity\proxy-config.json' }
$CodexEnvPath = if ($env:AI_PROXY_CODEX_ENV) { $env:AI_PROXY_CODEX_ENV } else { Join-Path $env:USERPROFILE '.codex\.env' }
$RequiredLocalNoProxy = @('localhost', '127.0.0.1', '::1')
$OAuthTestHosts = @('oauth2.googleapis.com', 'accounts.google.com')

if (-not ('AgySyncPebReader' -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class AgySyncPebReader
{
    private const uint PROCESS_QUERY_INFORMATION = 0x0400;
    private const uint PROCESS_VM_READ = 0x0010;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr h);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int dwSize, out IntPtr lpNumberOfBytesRead);

    [DllImport("ntdll.dll")]
    private static extern int NtQueryInformationProcess(IntPtr processHandle, int infoClass, [Out] byte[] info, int len, out int retLen);

    public static Dictionary<string, string> ReadProxyEnv(int pid)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        IntPtr h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid);
        if (h == IntPtr.Zero) return result;
        try
        {
            byte[] pbi = new byte[48];
            int retLen;
            if (NtQueryInformationProcess(h, 0, pbi, pbi.Length, out retLen) != 0) return result;
            IntPtr peb = new IntPtr(BitConverter.ToInt64(pbi, 8));
            if (peb == IntPtr.Zero) return result;

            byte[] ptrBuf = new byte[8];
            IntPtr read;
            if (!ReadProcessMemory(h, IntPtr.Add(peb, 0x20), ptrBuf, 8, out read)) return result;
            IntPtr procParams = new IntPtr(BitConverter.ToInt64(ptrBuf, 0));
            if (procParams == IntPtr.Zero) return result;

            if (!ReadProcessMemory(h, IntPtr.Add(procParams, 0x80), ptrBuf, 8, out read)) return result;
            IntPtr envPtr = new IntPtr(BitConverter.ToInt64(ptrBuf, 0));
            if (envPtr == IntPtr.Zero) return result;

            int envSize = 131072;
            if (ReadProcessMemory(h, IntPtr.Add(procParams, 0x3F0), ptrBuf, 8, out read))
            {
                long sz = BitConverter.ToInt64(ptrBuf, 0);
                if (sz > 0 && sz <= 524288) envSize = (int)sz;
            }

            byte[] envBuf = new byte[envSize];
            if (!ReadProcessMemory(h, envPtr, envBuf, envBuf.Length, out read) || (int)read <= 0) return result;

            string block = Encoding.Unicode.GetString(envBuf, 0, (int)read);
            foreach (string entry in block.Split('\0'))
            {
                if (entry.Length == 0) break;
                int eq = entry.IndexOf('=');
                if (eq <= 0) continue;
                string k = entry.Substring(0, eq);
                if (k.Equals("HTTP_PROXY", StringComparison.OrdinalIgnoreCase) ||
                    k.Equals("HTTPS_PROXY", StringComparison.OrdinalIgnoreCase) ||
                    k.Equals("NO_PROXY", StringComparison.OrdinalIgnoreCase))
                {
                    result[k] = entry.Substring(eq + 1);
                }
            }
        }
        finally
        {
            CloseHandle(h);
        }
        return result;
    }
}
"@
}

function Mask-SensitiveText([string]$Text) {
    if ([string]::IsNullOrEmpty($Text)) { return '' }
    $r = [regex]::Replace($Text, '([a-z][a-z0-9+.-]*://)([^/\s:@]+)(?::[^/\s@]*)?@', '$1***@', 'IgnoreCase')
    $r = [regex]::Replace($r, '\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+', '$1 ***', 'IgnoreCase')
    $r = [regex]::Replace($r, '([?&](?:access_token|id_token|refresh_token|token|csrf|code|secret|password|key)=)[^&\s]+', '$1***', 'IgnoreCase')
    return $r
}

function Validate-ProxyUrl([string]$RawInput) {
    if ([string]::IsNullOrWhiteSpace($RawInput)) {
        return [pscustomobject]@{ IsValid = $false; Error = '代理地址不能为空，例如 http://127.0.0.1:17890 或 127.0.0.1:7892。' }
    }
    $trimmed = $RawInput.Trim()
    if ($trimmed -match '[\s\r\n\t]') {
        return [pscustomobject]@{ IsValid = $false; Error = '代理地址不能包含空格或换行符。' }
    }
    if ($trimmed -notmatch '://') {
        $trimmed = 'http://' + $trimmed
    }
    $uri = $null
    if (-not [Uri]::TryCreate($trimmed, [UriKind]::Absolute, [ref]$uri)) {
        return [pscustomobject]@{ IsValid = $false; Error = '代理地址格式无效，请使用 http://地址:端口。' }
    }
    $scheme = $uri.Scheme.ToLowerInvariant()
    if ($scheme -notin @('http', 'https')) {
        return [pscustomobject]@{ IsValid = $false; Error = "当前仅支持 http:// 或 https:// 代理（收到 $scheme`://），以确保 Antigravity 与 Codex 行为一致。" }
    }
    if ([string]::IsNullOrWhiteSpace($uri.Host)) {
        return [pscustomobject]@{ IsValid = $false; Error = '代理主机地址不能为空。' }
    }
    $explicitPortMatch = [regex]::Match($trimmed, '^[a-z][a-z0-9+.-]*://(?:[^/@]*@)?(\[[^\]]+\]|[^/:?#]+):(\d+)(?:[/?#]|$)', 'IgnoreCase')
    if (-not $explicitPortMatch.Success) {
        return [pscustomobject]@{ IsValid = $false; Error = '请明确指定 1 到 65535 之间的端口，例如 http://127.0.0.1:17890。' }
    }
    $port = [int]$explicitPortMatch.Groups[2].Value
    if ($port -lt 1 -or $port -gt 65535) {
        return [pscustomobject]@{ IsValid = $false; Error = '端口必须在 1 到 65535 之间。' }
    }
    if (($uri.AbsolutePath -and $uri.AbsolutePath -ne '/') -or $uri.Query -or $uri.Fragment) {
        return [pscustomobject]@{ IsValid = $false; Error = '代理地址不应包含路径、查询参数或片段。' }
    }
    $hostPart = if ($uri.HostNameType -eq [UriHostNameType]::IPv6) { "[$($uri.IdnHost)]" } else { $uri.Host }
    $sanitized = "$scheme`://$hostPart`:$port"
    $hasCreds = -not [string]::IsNullOrEmpty($uri.UserInfo)
    $effective = if ($hasCreds) { "$scheme`://$($uri.UserInfo)@$hostPart`:$port" } else { $sanitized }
    $masked = if ($hasCreds) { "$scheme`://***@$hostPart`:$port" } else { $sanitized }
    return [pscustomobject]@{
        IsValid = $true
        Scheme = $scheme
        Host = $uri.Host
        HostPart = $hostPart
        Port = $port
        SanitizedUrl = $sanitized
        EffectiveUrl = $effective
        MaskedUrl = $masked
        HasCredentials = $hasCreds
    }
}

function Test-TcpPort([string]$TargetHost, [int]$Port, [int]$TimeoutMs = 900) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $ar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $ar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($ar)
        return $client.Connected
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Get-WindowsSystemProxyInfo {
    $regPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    try {
        $props = Get-ItemProperty -Path $regPath -ErrorAction Stop
        $enabled = ($props.ProxyEnable -eq 1) -or ("$($props.ProxyEnable)" -eq '1')
        $raw = if ($props.ProxyServer) { "$($props.ProxyServer)".Trim() } else { '' }
        if (-not $enabled) {
            return [pscustomobject]@{ Enabled = $false; IsValid = $false; Url = ''; MaskedUrl = ''; PortOpen = $false; Summary = '未启用' }
        }
        if ([string]::IsNullOrWhiteSpace($raw)) {
            return [pscustomobject]@{ Enabled = $true; IsValid = $false; Url = ''; MaskedUrl = ''; PortOpen = $false; Summary = '已启用但服务器为空' }
        }
        $candidate = $raw
        if ($raw.Contains('=')) {
            $httpVal = $null; $httpsVal = $null
            foreach ($part in ($raw -split ';')) {
                $p = $part.Trim()
                if (-not $p) { continue }
                $eq = $p.IndexOf('=')
                if ($eq -le 0) { continue }
                $k = $p.Substring(0, $eq).Trim().ToLowerInvariant()
                $v = $p.Substring($eq + 1).Trim()
                if ($k -eq 'https' -and -not $httpsVal) { $httpsVal = $v }
                if ($k -eq 'http' -and -not $httpVal) { $httpVal = $v }
            }
            $candidate = if ($httpsVal) { $httpsVal } else { $httpVal }
        }
        $val = Validate-ProxyUrl $candidate
        if (-not $val.IsValid) {
            return [pscustomobject]@{ Enabled = $true; IsValid = $false; Url = ''; MaskedUrl = ''; PortOpen = $false; Summary = "格式无效 ($(Mask-SensitiveText $raw))" }
        }
        $open = Test-TcpPort $val.Host $val.Port 800
        $stateText = if ($open) { '已启用 / 端口可达' } else { '已启用 / 端口不可达' }
        return [pscustomobject]@{
            Enabled = $true
            IsValid = $true
            Url = $val.SanitizedUrl
            MaskedUrl = $val.MaskedUrl
            Host = $val.Host
            Port = $val.Port
            PortOpen = $open
            Summary = "$($val.MaskedUrl) ($stateText)"
        }
    } catch {
        return [pscustomobject]@{ Enabled = $false; IsValid = $false; Url = ''; MaskedUrl = ''; PortOpen = $false; Summary = '读取失败' }
    }
}

function Merge-NoProxyList([object[]]$Sources) {
    $merged = New-Object System.Collections.Generic.List[string]
    $seen = New-Object System.Collections.Generic.HashSet[string]([StringComparer]::OrdinalIgnoreCase)
    foreach ($req in $RequiredLocalNoProxy) {
        if ($seen.Add($req)) { $merged.Add($req) }
    }
    foreach ($src in $Sources) {
        if ($null -eq $src) { continue }
        $items = if ($src -is [System.Array]) { $src } else { ("$src" -split '[,;\s]+') }
        foreach ($rawItem in $items) {
            $item = "$rawItem".Trim()
            if (-not $item) { continue }
            if ($seen.Add($item)) { $merged.Add($item) }
        }
    }
    $bypass = @()
    foreach ($item in $merged) {
        $n = $item.Trim().ToLowerInvariant().TrimStart('*').TrimStart('.')
        $col = $n.LastIndexOf(':')
        if ($col -gt 0 -and -not $n.StartsWith('[')) { $n = $n.Substring(0, $col) }
        if ($item.Trim() -eq '*' -or ($n -and ($OAuthTestHosts | Where-Object { $_ -eq $n -or $_.EndsWith('.' + $n) }))) {
            $bypass += $item
        }
    }
    return [pscustomobject]@{
        Items = $merged.ToArray()
        Csv = ($merged -join ',')
        BypassingOAuth = $bypass
    }
}

function Read-AntigravityProxyStatus {
    if (-not (Test-Path $AntigravityConfigPath)) {
        return [pscustomobject]@{ Exists = $false; Enabled = $false; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; Summary = '未配置 (文件不存在)' }
    }
    try {
        $raw = [System.IO.File]::ReadAllText($AntigravityConfigPath, [System.Text.Encoding]::UTF8)
        $obj = $raw | ConvertFrom-Json
        $enabled = ($obj.enabled -ne $false)
        $val = Validate-ProxyUrl "$($obj.proxyUrl)"
        if (-not $enabled) {
            return [pscustomobject]@{ Exists = $true; Enabled = $false; IsValid = $val.IsValid; MaskedUrl = $val.MaskedUrl; SanitizedUrl = $val.SanitizedUrl; Summary = "已禁用 ($($val.MaskedUrl))" }
        }
        if (-not $val.IsValid) {
            return [pscustomobject]@{ Exists = $true; Enabled = $true; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; Summary = "配置无效 ($($val.Error))" }
        }
        $open = Test-TcpPort $val.Host $val.Port 800
        $openTxt = if ($open) { '可达' } else { '不可达' }
        return [pscustomobject]@{ Exists = $true; Enabled = $true; IsValid = $true; MaskedUrl = $val.MaskedUrl; SanitizedUrl = $val.SanitizedUrl; Host = $val.Host; Port = $val.Port; PortOpen = $open; Summary = "$($val.MaskedUrl) (已启用 / $openTxt)" }
    } catch {
        return [pscustomobject]@{ Exists = $true; Enabled = $false; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; Summary = 'JSON 解析失败' }
    }
}

function Read-CodexEnvStatus {
    if (-not (Test-Path $CodexEnvPath)) {
        return [pscustomobject]@{ Exists = $false; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; NoProxy = ''; Summary = '未配置 (.codex\.env 不存在)' }
    }
    $httpP = $null; $httpsP = $null; $noP = $null
    foreach ($rawLine in [System.IO.File]::ReadAllLines($CodexEnvPath, [System.Text.Encoding]::UTF8)) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        if ($line.StartsWith('export ')) { $line = $line.Substring(7).TrimStart() }
        $eq = $line.IndexOf('=')
        if ($eq -le 0) { continue }
        $k = $line.Substring(0, $eq).Trim()
        $v = $line.Substring($eq + 1).Trim()
        if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        if ($k -ieq 'HTTP_PROXY') { $httpP = $v }
        elseif ($k -ieq 'HTTPS_PROXY') { $httpsP = $v }
        elseif ($k -ieq 'NO_PROXY') { $noP = $v }
    }
    $primary = if (-not [string]::IsNullOrWhiteSpace($httpsP)) { $httpsP } else { $httpP }
    if ([string]::IsNullOrWhiteSpace($primary)) {
        return [pscustomobject]@{ Exists = $true; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; NoProxy = $noP; Summary = '未设置代理变量' }
    }
    $val = Validate-ProxyUrl $primary
    if (-not $val.IsValid) {
        return [pscustomobject]@{ Exists = $true; IsValid = $false; MaskedUrl = ''; SanitizedUrl = ''; NoProxy = $noP; Summary = "格式无效 ($($val.Error))" }
    }
    $open = Test-TcpPort $val.Host $val.Port 800
    $openTxt = if ($open) { '可达' } else { '不可达' }
    return [pscustomobject]@{ Exists = $true; IsValid = $true; MaskedUrl = $val.MaskedUrl; SanitizedUrl = $val.SanitizedUrl; Host = $val.Host; Port = $val.Port; PortOpen = $open; NoProxy = $noP; Summary = "$($val.MaskedUrl) (已配置 / $openTxt)" }
}

function Write-AntigravityProxyConfig($ValidatedProxy) {
    $dir = Split-Path -Parent $AntigravityConfigPath
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }

    $obj = [ordered]@{
        schemaVersion = 1
        enabled = $true
        proxyUrl = $ValidatedProxy.EffectiveUrl
        noProxy = @('localhost', '127.0.0.1', '::1')
        mergeProcessNoProxy = $true
        applyToDefaultSession = $true
        applyToLanguageServer = $true
    }

    if (Test-Path $AntigravityConfigPath) {
        try {
            $existing = ([System.IO.File]::ReadAllText($AntigravityConfigPath, [System.Text.Encoding]::UTF8)) | ConvertFrom-Json
            if ($existing) {
                $mergedNo = Merge-NoProxyList @($existing.noProxy)
                $obj.schemaVersion = if ($existing.schemaVersion) { $existing.schemaVersion } else { 1 }
                $obj.noProxy = $mergedNo.Items
                $obj.mergeProcessNoProxy = if ($null -ne $existing.mergeProcessNoProxy) { [bool]$existing.mergeProcessNoProxy } else { $true }
                $obj.applyToDefaultSession = if ($null -ne $existing.applyToDefaultSession) { [bool]$existing.applyToDefaultSession } else { $true }
                $obj.applyToLanguageServer = if ($null -ne $existing.applyToLanguageServer) { [bool]$existing.applyToLanguageServer } else { $true }
            }
        } catch {}
        $bak = $AntigravityConfigPath + '.bak'
        Copy-Item -Path $AntigravityConfigPath -Destination $bak -Force
    }

    $json = ($obj | ConvertTo-Json -Depth 5) + "`n"
    $tmp = "$AntigravityConfigPath.tmp-$([Guid]::NewGuid().ToString('N'))"
    try {
        [System.IO.File]::WriteAllText($tmp, $json, $Utf8NoBom)
        Move-Item -LiteralPath $tmp -Destination $AntigravityConfigPath -Force
    } finally {
        if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    }
}

function Write-CodexEnvProxy($ValidatedProxy) {
    if ($ValidatedProxy.HasCredentials) {
        return [pscustomobject]@{ Success = $false; Message = '出于安全考虑，不会将含明文用户名/密码的代理写入 ~/.codex/.env（Antigravity 已更新）。' }
    }
    $dir = Split-Path -Parent $CodexEnvPath
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }

    $lines = New-Object System.Collections.Generic.List[string]
    $existingNoProxy = $null
    if (Test-Path $CodexEnvPath) {
        foreach ($rawLine in [System.IO.File]::ReadAllLines($CodexEnvPath, [System.Text.Encoding]::UTF8)) {
            $lines.Add($rawLine)
            $t = $rawLine.Trim()
            if ($t -match '^(?:export\s+)?NO_PROXY\s*=\s*(.+)$') {
                $existingNoProxy = $Matches[1].Trim().Trim('"').Trim("'")
            }
        }
        Copy-Item -Path $CodexEnvPath -Destination ($CodexEnvPath + '.bak') -Force
    }

    $mergedNo = Merge-NoProxyList @($existingNoProxy)
    $desired = @{
        'HTTP_PROXY' = $ValidatedProxy.SanitizedUrl
        'HTTPS_PROXY' = $ValidatedProxy.SanitizedUrl
        'NO_PROXY' = $mergedNo.Csv
    }
    $seenKeys = New-Object System.Collections.Generic.HashSet[string]([StringComparer]::OrdinalIgnoreCase)

    for ($i = 0; $i -lt $lines.Count; $i++) {
        $t = $lines[$i].Trim()
        if (-not $t -or $t.StartsWith('#')) { continue }
        $hasExport = $t.StartsWith('export ')
        $body = if ($hasExport) { $t.Substring(7).TrimStart() } else { $t }
        $eq = $body.IndexOf('=')
        if ($eq -le 0) { continue }
        $key = $body.Substring(0, $eq).Trim()
        foreach ($dk in $desired.Keys) {
            if ($key -ieq $dk) {
                $prefix = if ($hasExport) { 'export ' } else { '' }
                $lines[$i] = "$prefix$dk=`"$($desired[$dk])`""
                $null = $seenKeys.Add($dk)
                break
            }
        }
    }

    foreach ($dk in @('HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY')) {
        if (-not $seenKeys.Contains($dk)) {
            $lines.Add("$dk=`"$($desired[$dk])`"")
        }
    }

    $tmp = "$CodexEnvPath.tmp-$([Guid]::NewGuid().ToString('N'))"
    try {
        [System.IO.File]::WriteAllLines($tmp, $lines.ToArray(), $Utf8NoBom)
        Move-Item -LiteralPath $tmp -Destination $CodexEnvPath -Force
    } finally {
        if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    }

    $warnMsg = if ($mergedNo.BypassingOAuth.Count -gt 0) {
        "注意：NO_PROXY 包含可能影响外网访问的规则: $($mergedNo.BypassingOAuth -join ', ')"
    } else { '' }
    return [pscustomobject]@{ Success = $true; Message = "已同步至 $CodexEnvPath"; Warning = $warnMsg }
}

function Find-ToolkitPaths {
    $candidates = @(
        $ScriptDir,
        (Join-Path $ScriptDir 'antigravity-community-kit'),
        'C:\ChatGPT\Antigravity',
        'C:\ChatGPT\Antigravity\antigravity-community-kit'
    ) | Select-Object -Unique

    $installPs1 = $null
    $restorePs1 = $null
    $installPy = $null
    $patcherPy = $null
    $proxyMainJs = $null
    foreach ($dir in $candidates) {
        if (-not $installPs1 -and (Test-Path (Join-Path $dir 'Install-AntigravityCommunityProxy.ps1'))) {
            $installPs1 = Join-Path $dir 'Install-AntigravityCommunityProxy.ps1'
        }
        if (-not $restorePs1 -and (Test-Path (Join-Path $dir 'Restore-AntigravityOfficial.ps1'))) {
            $restorePs1 = Join-Path $dir 'Restore-AntigravityOfficial.ps1'
        }
        if (-not $installPy -and (Test-Path (Join-Path $dir 'install.py'))) {
            $installPy = Join-Path $dir 'install.py'
        }
        $p1 = Join-Path $dir 'injector\patch_asar_stable.py'
        if (-not $patcherPy -and (Test-Path $p1)) { $patcherPy = $p1 }
        $p2 = Join-Path $dir 'injector\custom-proxy-main.js'
        if (-not $proxyMainJs -and (Test-Path $p2)) { $proxyMainJs = $p2 }
    }
    $customThemeRoot = Join-Path $env:USERPROFILE '.gemini\antigravity\custom_theme'
    $updaterPy = Join-Path $customThemeRoot 'updater.py'
    if (-not (Test-Path $updaterPy)) { $updaterPy = $null }
    if (-not $patcherPy) {
        $p3 = Join-Path $customThemeRoot 'injector\patch_asar_stable.py'
        if (Test-Path $p3) { $patcherPy = $p3 }
    }
    if (-not $proxyMainJs) {
        $p4 = Join-Path $customThemeRoot 'injector\custom-proxy-main.js'
        if (Test-Path $p4) { $proxyMainJs = $p4 }
    }
    return [pscustomobject]@{
        InstallPs1 = $installPs1
        RestorePs1 = $restorePs1
        InstallPy = $installPy
        UpdaterPy = $updaterPy
        PatcherPy = $patcherPy
        ProxyMainJs = $proxyMainJs
    }
}

function Get-AntigravityPatchSummary {
    $paths = Find-ToolkitPaths
    $py = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
    if (-not $py -or -not $paths.PatcherPy) {
        return [pscustomobject]@{ Available = $false; Summary = '未定位补丁器'; NeedsRepatch = $false }
    }
    try {
        $out = (& $py $paths.PatcherPy --check 2>&1) -join "`n"
        $ver = if ($out -match 'version\s*:\s*([^\r\n]+)') { $Matches[1].Trim() } else { '未知' }
        $patched = $out -match 'fully patched\s*:\s*True'
        $pristine = $out -match 'pristine\s*:\s*True'
        if ($patched) {
            return [pscustomobject]@{ Available = $true; Summary = "已注入 ($ver)"; NeedsRepatch = $false; Raw = $out }
        }
        if ($pristine) {
            return [pscustomobject]@{ Available = $true; Summary = "未注入 / 官方原版 ($ver，需重打补丁)"; NeedsRepatch = $true; Raw = $out }
        }
        return [pscustomobject]@{ Available = $true; Summary = "部分或旧版状态 ($ver)"; NeedsRepatch = $true; Raw = $out }
    } catch {
        return [pscustomobject]@{ Available = $false; Summary = '检测失败'; NeedsRepatch = $false }
    }
}

function Get-RuntimeProcessAudit([string]$AgyExpectedUrl, [string]$CodexExpectedUrl) {
    # Antigravity UI & language_server
    $agyUi = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
    $agyLs = @(Get-Process -Name 'language_server' -ErrorAction SilentlyContinue)
    $agyResult = if ($agyUi.Count -eq 0 -and $agyLs.Count -eq 0) {
        '未运行'
    } elseif ($agyLs.Count -eq 0) {
        "运行中 ($($agyUi.Count) 进程，未检测到 LS)"
    } else {
        $lsMatched = $true; $lsUrls = @()
        foreach ($p in $agyLs) {
            $envMap = [AgySyncPebReader]::ReadProxyEnv($p.Id)
            $pUrl = if ($envMap['HTTPS_PROXY']) { $envMap['HTTPS_PROXY'] } else { $envMap['HTTP_PROXY'] }
            $val = if ($pUrl) { Validate-ProxyUrl $pUrl } else { $null }
            $norm = if ($val -and $val.IsValid) { $val.SanitizedUrl } else { '' }
            $masked = if ($val -and $val.IsValid) { $val.MaskedUrl } else { '(未设置)' }
            $lsUrls += $masked
            if ($AgyExpectedUrl -and ($norm -ne $AgyExpectedUrl)) { $lsMatched = $false }
        }
        $uniq = ($lsUrls | Select-Object -Unique) -join ', '
        if ($lsMatched) { "运行中 LS=$uniq (与配置一致)" } else { "运行中 LS=$uniq (与配置不一致，需重启 Antigravity 生效)" }
    }

    # ChatGPT & codex
    $chatProcs = @(Get-Process -Name 'ChatGPT' -ErrorAction SilentlyContinue)
    $codexProcs = @(Get-Process -Name 'codex' -ErrorAction SilentlyContinue)
    $codexResult = if ($chatProcs.Count -eq 0 -and $codexProcs.Count -eq 0) {
        '未运行'
    } elseif ($codexProcs.Count -eq 0) {
        "ChatGPT 运行中 (codex 子进程=0)"
    } else {
        $cMatched = $true; $cUrls = @()
        foreach ($p in $codexProcs) {
            $envMap = [AgySyncPebReader]::ReadProxyEnv($p.Id)
            $pUrl = if ($envMap['HTTPS_PROXY']) { $envMap['HTTPS_PROXY'] } else { $envMap['HTTP_PROXY'] }
            $val = if ($pUrl) { Validate-ProxyUrl $pUrl } else { $null }
            $norm = if ($val -and $val.IsValid) { $val.SanitizedUrl } else { '' }
            $masked = if ($val -and $val.IsValid) { $val.MaskedUrl } else { '(未设置)' }
            $cUrls += $masked
            if ($CodexExpectedUrl -and ($norm -ne $CodexExpectedUrl)) { $cMatched = $false }
        }
        $uniq = ($cUrls | Select-Object -Unique) -join ', '
        if ($cMatched) { "运行中 codex=$uniq (与配置一致)" } else { "运行中 codex=$uniq (与配置不一致，需重启 ChatGPT 生效)" }
    }

    return [pscustomobject]@{
        AntigravityText = $agyResult
        CodexText = $codexResult
    }
}

function Show-StatusHeader {
    $sys = Get-WindowsSystemProxyInfo
    $agy = Read-AntigravityProxyStatus
    $codex = Read-CodexEnvStatus
    $patch = Get-AntigravityPatchSummary
    $runtime = Get-RuntimeProcessAudit $agy.SanitizedUrl $codex.SanitizedUrl

    Write-Host ''
    Write-Host '================================================================' -ForegroundColor Cyan
    Write-Host '  AI 代理同步工具 (Antigravity + ChatGPT / Codex)' -ForegroundColor Cyan
    Write-Host '================================================================' -ForegroundColor Cyan
    Write-Host ("  Windows 系统代理 : {0}" -f $sys.Summary)
    Write-Host ("  Antigravity 配置 : {0}" -f $agy.Summary)
    Write-Host ("  Antigravity 补丁 : {0}" -f $patch.Summary)
    Write-Host ("  ChatGPT / Codex  : {0}" -f $codex.Summary)
    Write-Host ("  运行进程核对(AGY): {0}" -f $runtime.AntigravityText)
    Write-Host ("  运行进程核对(CDX): {0}" -f $runtime.CodexText)
    Write-Host '----------------------------------------------------------------' -ForegroundColor DarkGray
}

function Invoke-SyncProxy([string]$RawUrl) {
    $val = Validate-ProxyUrl $RawUrl
    if (-not $val.IsValid) {
        Write-Host "[错误] $($val.Error)" -ForegroundColor Red
        return $false
    }
    $portOpen = Test-TcpPort $val.Host $val.Port 1200
    if (-not $portOpen) {
        Write-Host "[提示] 目标代理 $($val.MaskedUrl) 当前 TCP 端口未通，仍写入配置，但需启动代理后才可联网。" -ForegroundColor Yellow
    }

    Write-AntigravityProxyConfig $val
    Write-Host "[成功] Antigravity 已更新 -> $($val.MaskedUrl) ($AntigravityConfigPath)" -ForegroundColor Green

    $codexRes = Write-CodexEnvProxy $val
    if ($codexRes.Success) {
        Write-Host "[成功] ChatGPT / Codex 已更新 -> $($val.MaskedUrl) ($CodexEnvPath)" -ForegroundColor Green
        if ($codexRes.Warning) { Write-Host "[警告] $($codexRes.Warning)" -ForegroundColor Yellow }
    } else {
        Write-Host "[跳过] $($codexRes.Message)" -ForegroundColor Yellow
    }

    $runtime = Get-RuntimeProcessAudit $val.SanitizedUrl $val.SanitizedUrl
    Write-Host ''
    Write-Host "  运行进程检查:" -ForegroundColor Cyan
    Write-Host "    Antigravity : $($runtime.AntigravityText)"
    Write-Host "    ChatGPT/Codex: $($runtime.CodexText)"
    return $true
}

function Invoke-ConnectivityTest {
    $agy = Read-AntigravityProxyStatus
    $codex = Read-CodexEnvStatus
    $sys = Get-WindowsSystemProxyInfo

    $targetUrl = if ($agy.IsValid) { $agy.SanitizedUrl } elseif ($codex.IsValid) { $codex.SanitizedUrl } elseif ($sys.IsValid) { $sys.Url } else { '' }
    if (-not $targetUrl) {
        Write-Host '[错误] 当前未检测到有效代理配置。' -ForegroundColor Red
        return $false
    }
    $val = Validate-ProxyUrl $targetUrl
    Write-Host "`n正在通过 $($val.MaskedUrl) 测试代理与关键端点连通性..." -ForegroundColor Cyan
    $tcpOk = Test-TcpPort $val.Host $val.Port 1800
    Write-Host ("  [TCP 端口] {0}:{1} -> {2}" -f $val.Host, $val.Port, $(if ($tcpOk) { '可达' } else { '不可达' })) -ForegroundColor $(if ($tcpOk) { 'Green' } else { 'Red' })
    if (-not $tcpOk) { return $false }

    $endpoints = @(
        @{ Name = 'Google OAuth2 (端点连通)'; Url = 'https://oauth2.googleapis.com/' },
        @{ Name = 'Google Accounts (端点连通)'; Url = 'https://accounts.google.com/' },
        @{ Name = 'OpenAI API (端点连通)'; Url = 'https://api.openai.com/' },
        @{ Name = 'ChatGPT Web (端点连通)'; Url = 'https://chatgpt.com/' }
    )
    $allOk = $true
    foreach ($ep in $endpoints) {
        try {
            $handler = New-Object System.Net.Http.HttpClientHandler
            $handler.UseProxy = $true
            $handler.Proxy = New-Object System.Net.WebProxy([Uri]$val.SanitizedUrl)
            $client = New-Object System.Net.Http.HttpClient($handler)
            $client.Timeout = [TimeSpan]::FromSeconds(10)
            try {
                $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Head, $ep.Url)
                $resp = $client.SendAsync($req).GetAwaiter().GetResult()
                $code = [int]$resp.StatusCode
                Write-Host ("  [可达 HTTP {0}] {1}" -f $code, $ep.Name) -ForegroundColor Green
            } finally {
                $client.Dispose()
            }
        } catch {
            $allOk = $false
            Write-Host ("  [失败] {0} -> {1}" -f $ep.Name, (Mask-SensitiveText $_.Exception.Message)) -ForegroundColor Red
        }
    }
    Write-Host '  注：以上仅验证端点可达性，不触发交互式登录，保留已有登录状态。' -ForegroundColor DarkGray
    return $allOk
}

function Invoke-AntigravityPatchAction([ValidateSet('install', 'restore')]$Action) {
    $running = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        Write-Host "`n[中止] 检测到 Antigravity.exe 正在运行（共 $($running.Count) 个进程）。" -ForegroundColor Yellow
        Write-Host '       为保护当前会话与数据，请先在客户端内正常退出 Antigravity，然后再执行此操作。' -ForegroundColor Yellow
        return
    }
    $paths = Find-ToolkitPaths
    if ($Action -eq 'install') {
        if ($paths.InstallPs1) {
            Write-Host "`n正在执行补丁安装/重装: $($paths.InstallPs1)" -ForegroundColor Cyan
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $paths.InstallPs1 2>&1 | ForEach-Object { Write-Host $_ }
        } elseif ($paths.PatcherPy) {
            $py = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
            if (-not $py) { Write-Host '[错误] 未找到 python，无法执行补丁脚本。' -ForegroundColor Red; return }
            & $py $paths.PatcherPy --ensure 2>&1 | ForEach-Object { Write-Host $_ }
        } else {
            Write-Host '[错误] 未找到 Install-AntigravityCommunityProxy.ps1 或 patch_asar_stable.py。' -ForegroundColor Red
        }
    } else {
        if ($paths.RestorePs1) {
            Write-Host "`n正在恢复官方原版 app.asar: $($paths.RestorePs1)" -ForegroundColor Cyan
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $paths.RestorePs1 2>&1 | ForEach-Object { Write-Host $_ }
        } elseif ($paths.PatcherPy) {
            $py = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
            if (-not $py) { Write-Host '[错误] 未找到 python，无法执行恢复脚本。' -ForegroundColor Red; return }
            & $py $paths.PatcherPy --restore 2>&1 | ForEach-Object { Write-Host $_ }
        } else {
            Write-Host '[错误] 未找到 Restore-AntigravityOfficial.ps1 或 patch_asar_stable.py。' -ForegroundColor Red
        }
    }
}

function Invoke-CommunityKitUpdate([switch]$DryRun) {
    $py = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
    if (-not $py) {
        Write-Host '[错误] 未找到 python，无法执行一键校验更新。' -ForegroundColor Red
        return $false
    }

    $paths = Find-ToolkitPaths
    $updaterTarget = if ($paths.UpdaterPy) { $paths.UpdaterPy } elseif ($paths.InstallPy) { $paths.InstallPy } else { $null }
    if (-not $updaterTarget) {
        Write-Host '[错误] 未找到 updater.py 或 install.py，请先运行一次安装脚本。' -ForegroundColor Red
        return $false
    }

    $deployedInjector = Join-Path $env:USERPROFILE '.gemini\antigravity\custom_theme\injector'
    $deployedProxyMain = Join-Path $deployedInjector 'custom-proxy-main.js'
    $deployedPatcher = Join-Path $deployedInjector 'patch_asar_stable.py'
    $deployedUpdater = Join-Path $env:USERPROFILE '.gemini\antigravity\custom_theme\updater.py'

    $bakProxyMain = if (Test-Path $deployedProxyMain) { [System.IO.File]::ReadAllBytes($deployedProxyMain) } elseif ($paths.ProxyMainJs) { [System.IO.File]::ReadAllBytes($paths.ProxyMainJs) } else { $null }
    $bakPatcher = if ((Test-Path $deployedPatcher) -and ([System.IO.File]::ReadAllText($deployedPatcher, [System.Text.Encoding]::UTF8) -match 'agy-proxy-session-v1')) {
        [System.IO.File]::ReadAllBytes($deployedPatcher)
    } elseif ($paths.PatcherPy -and ([System.IO.File]::ReadAllText($paths.PatcherPy, [System.Text.Encoding]::UTF8) -match 'agy-proxy-session-v1')) {
        [System.IO.File]::ReadAllBytes($paths.PatcherPy)
    } else { $null }
    $bakUpdater = if ((Test-Path $deployedUpdater) -and ([System.IO.File]::ReadAllText($deployedUpdater, [System.Text.Encoding]::UTF8) -match '_preserve_in_app_proxy_files')) {
        [System.IO.File]::ReadAllBytes($deployedUpdater)
    } elseif ($paths.InstallPy -and ([System.IO.File]::ReadAllText($paths.InstallPy, [System.Text.Encoding]::UTF8) -match '_preserve_in_app_proxy_files')) {
        [System.IO.File]::ReadAllBytes($paths.InstallPy)
    } else { $null }

    $agy = Read-AntigravityProxyStatus
    $prevHttp = $env:HTTP_PROXY
    $prevHttps = $env:HTTPS_PROXY
    $prevNo = $env:NO_PROXY
    $prevPyUtf8 = $env:PYTHONUTF8
    $prevPyIoEnc = $env:PYTHONIOENCODING
    if ($agy.IsValid -and $agy.PortOpen) {
        $env:HTTP_PROXY = $agy.SanitizedUrl
        $env:HTTPS_PROXY = $agy.SanitizedUrl
        $env:NO_PROXY = 'localhost,127.0.0.1,::1'
        Write-Host "`n正在通过 $($agy.MaskedUrl) 运行一键校验更新 ($updaterTarget --update)..." -ForegroundColor Cyan
    } else {
        Write-Host "`n正在运行一键校验更新 ($updaterTarget --update)..." -ForegroundColor Cyan
    }

    $exitCode = 1
    try {
        $env:PYTHONUTF8 = '1'
        $env:PYTHONIOENCODING = 'utf-8'
        $cmdArgs = @($updaterTarget, '--update')
        if ($DryRun) { $cmdArgs += '--dry-run' }
        & $py @cmdArgs 2>&1 | ForEach-Object { Write-Host $_ }
        $exitCode = $LASTEXITCODE
    } finally {
        $env:HTTP_PROXY = $prevHttp
        $env:HTTPS_PROXY = $prevHttps
        $env:NO_PROXY = $prevNo
        $env:PYTHONUTF8 = $prevPyUtf8
        $env:PYTHONIOENCODING = $prevPyIoEnc
    }

    if (-not $DryRun) {
        $restoredAny = $false
        if ($bakProxyMain -and -not (Test-Path $deployedProxyMain)) {
            New-Item -ItemType Directory -Path $deployedInjector -Force | Out-Null
            [System.IO.File]::WriteAllBytes($deployedProxyMain, $bakProxyMain)
            $restoredAny = $true
        }
        if ($bakPatcher -and ((-not (Test-Path $deployedPatcher)) -or ([System.IO.File]::ReadAllText($deployedPatcher, [System.Text.Encoding]::UTF8) -notmatch 'agy-proxy-session-v1'))) {
            New-Item -ItemType Directory -Path $deployedInjector -Force | Out-Null
            [System.IO.File]::WriteAllBytes($deployedPatcher, $bakPatcher)
            $restoredAny = $true
        }
        if ($bakUpdater -and ((-not (Test-Path $deployedUpdater)) -or ([System.IO.File]::ReadAllText($deployedUpdater, [System.Text.Encoding]::UTF8) -notmatch '_preserve_in_app_proxy_files'))) {
            [System.IO.File]::WriteAllBytes($deployedUpdater, $bakUpdater)
            $restoredAny = $true
        }
        if ($restoredAny) {
            Write-Host '[保护] 已自动保留本地应用内代理补丁模块与 updater.py。' -ForegroundColor Green
        }
    }

    if ($exitCode -eq 0) {
        if (-not $DryRun) {
            Write-Host '[完成] 若 Antigravity 正在运行，按 Ctrl + R 即可刷新新版本主题/汉化。' -ForegroundColor Green
            Write-Host '       如后续官方客户端更新覆盖 app.asar，正常退出后选 [5] 重打补丁即可。' -ForegroundColor DarkGray
        }
        return $true
    }
    Write-Host "[失败] 更新命令退出码: $exitCode" -ForegroundColor Red
    return $false
}

$rawArgs = if ($env:AI_PROXY_BAT_ARGS) { $env:AI_PROXY_BAT_ARGS.Trim() } else { '' }
if ($rawArgs -match '^(?:--status|-status)$') {
    Show-StatusHeader
    exit 0
}
if ($rawArgs -match '^(?:--test|-test)$') {
    $ok = Invoke-ConnectivityTest
    if ($ok) { exit 0 } else { exit 1 }
}
if ($rawArgs -match '^(?:--update-kit|-update-kit)(?:\s+(?:--dry-run|-dry-run))?$') {
    $isDry = $rawArgs -match '(?:--dry-run|-dry-run)'
    $ok = Invoke-CommunityKitUpdate -DryRun:$isDry
    if ($ok) { exit 0 } else { exit 1 }
}
if ($rawArgs -match '^(?:--sync-test-only)$') {
    # Internal test hook: requires AI_PROXY_SYNC_TEST_URL and overrides
    $ok = Invoke-SyncProxy $env:AI_PROXY_SYNC_TEST_URL
    if ($ok) { exit 0 } else { exit 1 }
}

try {
while ($true) {
    Show-StatusHeader
    Write-Host '  [1] 刷新状态与进程生效检查'
    Write-Host '  [2] 一键同步「当前 Windows 系统代理」到 Antigravity + ChatGPT'
    Write-Host '  [3] 手动输入代理地址，同步到 Antigravity + ChatGPT'
    Write-Host '  [4] 测试代理连通性 (TCP 端口 + Google OAuth + OpenAI)'
    Write-Host '  [5] 官方更新后，重新安装 / 修复 Antigravity 补丁'
    Write-Host '  [6] 无损恢复 Antigravity 官方原版'
    Write-Host '  [7] 一键校验更新 Community Kit (主题 / 汉化 / 配额看板)'
    Write-Host '  [0] 退出'
    Write-Host '----------------------------------------------------------------' -ForegroundColor DarkGray
    $choice = (Read-Host '请输入选项编号 [0-7]').Trim()
    switch ($choice) {
        '1' { }
        '2' {
            $sys = Get-WindowsSystemProxyInfo
            if (-not $sys.IsValid) {
                Write-Host "[错误] 当前 Windows 系统代理不可用 ($($sys.Summary))，请改用 [3] 手动输入。" -ForegroundColor Red
            } else {
                $null = Invoke-SyncProxy $sys.Url
            }
            $null = Read-Host "`n按回车返回菜单"
        }
        '3' {
            $inputUrl = Read-Host '请输入代理地址 (例如 http://127.0.0.1:7892 或 127.0.0.1:17890，直接回车取消)'
            if (-not [string]::IsNullOrWhiteSpace($inputUrl)) {
                $null = Invoke-SyncProxy $inputUrl
            } else {
                Write-Host '已取消。' -ForegroundColor DarkGray
            }
            $null = Read-Host "`n按回车返回菜单"
        }
        '4' {
            $null = Invoke-ConnectivityTest
            $null = Read-Host "`n按回车返回菜单"
        }
        '5' {
            Invoke-AntigravityPatchAction 'install'
            $null = Read-Host "`n按回车返回菜单"
        }
        '6' {
            $confirm = (Read-Host '确认无损恢复 Antigravity 官方原版并清理社区套件? (输入 Y 确认)').Trim()
            if ($confirm -ieq 'Y') {
                Invoke-AntigravityPatchAction 'restore'
            } else {
                Write-Host '已取消恢复操作。' -ForegroundColor DarkGray
            }
            $null = Read-Host "`n按回车返回菜单"
        }
        '7' {
            $null = Invoke-CommunityKitUpdate
            $null = Read-Host "`n按回车返回菜单"
        }
        '0' { exit 0 }
        default {
            Write-Host '无效选项，请输入 0 到 7 之间的数字。' -ForegroundColor Yellow
        }
    }
}
} catch {
    Write-Host "`n[未预期错误] $(Mask-SensitiveText $_.Exception.Message)" -ForegroundColor Red
    $null = Read-Host '按回车退出'
    exit 1
}
