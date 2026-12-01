[CmdletBinding()]
param(
    [string]$InstallDir = "",
    [string]$ProxyConfig = "",
    [switch]$Json
)

$ErrorActionPreference = "Stop"
$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$KitRoot = if (Test-Path (Join-Path $ScriptRoot "injector\patch_asar_stable.py")) {
    $ScriptRoot
} else {
    Join-Path $ScriptRoot "antigravity-community-kit"
}
$PatcherPy = Join-Path $KitRoot "injector\patch_asar_stable.py"
$DefaultProxyConfig = Join-Path $env:USERPROFILE ".gemini\antigravity\proxy-config.json"
$ProxyConfigPath = if ($ProxyConfig) { $ProxyConfig } else { $DefaultProxyConfig }

function Mask-SensitiveText([string]$Text) {
    if ([string]::IsNullOrEmpty($Text)) { return "" }
    $r = [regex]::Replace($Text, '([a-z][a-z0-9+.-]*://)([^/\s:@]+)(?::[^/\s@]*)?@', '$1***@', 'IgnoreCase')
    $r = [regex]::Replace($r, '\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+', '$1 ***', 'IgnoreCase')
    $r = [regex]::Replace($r, '([?&](?:access_token|id_token|refresh_token|token|csrf|code|secret|password|key)=)[^&\s]+', '$1***', 'IgnoreCase')
    return $r
}

# Helper to read ONLY proxy env vars (HTTP_PROXY / HTTPS_PROXY / NO_PROXY) from a 64-bit process PEB.
if (-not ("AgyProxyPebReader" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class AgyProxyPebReader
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

$report = [ordered]@{
    timestamp = (Get-Date).ToString("o")
}

# 1. Official Start Menu shortcut check
$officialLnk = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Antigravity.lnk"
if (Test-Path $officialLnk) {
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($officialLnk)
    $report.officialShortcut = [ordered]@{
        path = $officialLnk
        targetPath = $sc.TargetPath
        arguments = $sc.Arguments
        workingDirectory = $sc.WorkingDirectory
        pointsToOfficialExe = ($sc.TargetPath -like "*\Antigravity.exe") -and ([string]::IsNullOrWhiteSpace($sc.Arguments))
    }
} else {
    $report.officialShortcut = [ordered]@{ path = $officialLnk; exists = $false }
}

# 2. Patcher --check
$py = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if ($py -and (Test-Path $PatcherPy)) {
    $checkArgs = @($PatcherPy, "--check")
    if ($InstallDir) { $checkArgs += @("--install-dir", $InstallDir) }
    $checkOut = (& $py @checkArgs 2>&1) -join "`n"
    $report.patchState = $checkOut
}

# 3. External proxy config
$configuredProxyUrl = $null
if (Test-Path $ProxyConfigPath) {
    $rawCfg = Get-Content $ProxyConfigPath -Raw -Encoding UTF8
    $cfgObj = $rawCfg | ConvertFrom-Json
    $configuredProxyUrl = [string]$cfgObj.proxyUrl
    $report.proxyConfig = [ordered]@{
        path = $ProxyConfigPath
        exists = $true
        enabled = [bool]$cfgObj.enabled
        proxyUrlMasked = (Mask-SensitiveText $configuredProxyUrl)
        noProxy = $cfgObj.noProxy
        applyToDefaultSession = $cfgObj.applyToDefaultSession
        applyToLanguageServer = $cfgObj.applyToLanguageServer
    }
} else {
    $report.proxyConfig = [ordered]@{ path = $ProxyConfigPath; exists = $false }
}

# 4. Proxy TCP + Google OAuth endpoint connectivity (separate from interactive OAuth login)
if ($configuredProxyUrl) {
    try {
        $uri = [Uri]$configuredProxyUrl
        $tcpClient = New-Object System.Net.Sockets.TcpClient
        $ar = $tcpClient.BeginConnect($uri.Host, $uri.Port, $null, $null)
        $tcpOk = $ar.AsyncWaitHandle.WaitOne(2000, $false) -and $tcpClient.Connected
        $tcpClient.Close()

        $oauthChecks = @()
        foreach ($endpoint in @("https://oauth2.googleapis.com/", "https://accounts.google.com/")) {
            if (-not $tcpOk) {
                $oauthChecks += [ordered]@{ url = $endpoint; ok = $false; status = 0; note = "proxy TCP unreachable" }
                continue
            }
            try {
                $handler = New-Object System.Net.Http.HttpClientHandler
                $handler.UseProxy = $true
                $handler.Proxy = New-Object System.Net.WebProxy($uri)
                $client = New-Object System.Net.Http.HttpClient($handler)
                $client.Timeout = [TimeSpan]::FromSeconds(12)
                $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Head, $endpoint)
                $resp = $client.SendAsync($req).GetAwaiter().GetResult()
                $code = [int]$resp.StatusCode
                $oauthChecks += [ordered]@{
                    url = $endpoint
                    ok = ($code -ge 200 -and $code -le 599)
                    status = $code
                    note = "HTTP $code via proxy (endpoint connectivity check only, not interactive login)"
                }
                $client.Dispose()
            } catch {
                $oauthChecks += [ordered]@{
                    url = $endpoint
                    ok = $false
                    status = 0
                    note = (Mask-SensitiveText $_.Exception.Message)
                }
            }
        }
        $report.networkChecks = [ordered]@{
            proxyHost = $uri.Host
            proxyPort = $uri.Port
            proxyTcpOpen = $tcpOk
            oauthEndpointConnectivity = $oauthChecks
        }
    } catch {
        $report.networkChecks = [ordered]@{ error = (Mask-SensitiveText $_.Exception.Message) }
    }
}

# 5. Running processes & PEB proxy env audit (sanitized)
$runningProcs = Get-Process -Name "Antigravity","language_server" -ErrorAction SilentlyContinue
$procSummary = @()
foreach ($p in $runningProcs) {
    $envMap = [AgyProxyPebReader]::ReadProxyEnv($p.Id)
    $maskedEnv = [ordered]@{}
    foreach ($kv in $envMap.GetEnumerator()) {
        $maskedEnv[$kv.Key] = (Mask-SensitiveText $kv.Value)
    }
    $procSummary += [ordered]@{
        name = $p.Name
        pid = $p.Id
        path = $p.Path
        startTime = if ($p.StartTime) { $p.StartTime.ToString("o") } else { $null }
        proxyEnv = $maskedEnv
    }
}
$report.runningProcesses = $procSummary

# 6. Gemini Pulse sidecar check
$portFile = Join-Path $env:USERPROFILE ".gemini\config\plugins\gemini-pulse\sidecars\pulse\port.txt"
if (Test-Path $portFile) {
    $pStr = (Get-Content $portFile -Raw).Trim()
    $pulseInfo = [ordered]@{ portFile = $portFile; port = $pStr; healthzOk = $false }
    if ($pStr -match '^\d{1,5}$') {
        try {
            $h = Invoke-WebRequest -Uri "http://127.0.0.1:$pStr/healthz" -TimeoutSec 2 -NoProxy -UseBasicParsing
            $pulseInfo.healthzOk = ($h.StatusCode -eq 200)
            $t = Invoke-RestMethod -Uri "http://127.0.0.1:$pStr/api/metrics?conv=auto" -TimeoutSec 5 -NoProxy
            $pulseInfo.poolCount = if ($t.quota -and $t.quota.pools) { $t.quota.pools.Count } else { 0 }
            $pulseInfo.quotaError = if ($t.quota) { $t.quota.error } else { $null }
            $pulseInfo.modelCapCount = if ($t.quota -and $t.quota.modelCaps) { ($t.quota.modelCaps.PSObject.Properties | Measure-Object).Count } else { 0 }
            $pulseInfo.activeConversation = [bool]$t.activeConversationId
            $pulseInfo.hasQuotaAccount = [bool]($t.quota -and $t.quota.account)
        } catch {
            $pulseInfo.error = (Mask-SensitiveText $_.Exception.Message)
        }
    }
    $report.geminiPulse = $pulseInfo
} else {
    $report.geminiPulse = [ordered]@{ portFile = $portFile; exists = $false }
}

# 7. Electron main.log sanitized [agy-proxy] / [agy-theme] lines
$mainLog = Join-Path $env:APPDATA "Antigravity\logs\main.log"
if (Test-Path $mainLog) {
    $matchedLines = Get-Content $mainLog -Tail 300 | Where-Object { $_ -match '\[agy-proxy\]|\[agy-theme\]|\[BeyondCorpPAC\]' } | ForEach-Object { Mask-SensitiveText $_ }
    $report.recentMainLogLines = @($matchedLines | Select-Object -Last 20)
}

# 8. Clash/mihomo active connections snapshot (reads secret in memory only, never outputs it)
$mihomoProc = Get-CimInstance Win32_Process -Filter "Name='mihomo.exe'" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($mihomoProc -and $mihomoProc.CommandLine -match '"-f"\s+"([^"]+)"') {
    $runtimeCfgPath = $Matches[1]
    if (Test-Path $runtimeCfgPath) {
        try {
            $mCfg = Get-Content $runtimeCfgPath -Raw | ConvertFrom-Json
            $ctrl = $mCfg.'external-controller'
            $sec = $mCfg.secret
            if ($ctrl) {
                $headers = @{}
                if ($sec) { $headers["Authorization"] = "Bearer $sec" }
                $conns = Invoke-RestMethod -Uri "http://$ctrl/connections" -Headers $headers -TimeoutSec 3 -NoProxy
                $relevant = @()
                foreach ($c in ($conns.connections | Where-Object {
                    $h = $_.metadata.host
                    $h -match 'google|googleapis|codeium|antigravity|gstatic|github|jsdelivr'
                })) {
                    $relevant += [ordered]@{
                        host = $c.metadata.host
                        port = $c.metadata.destinationPort
                        network = $c.metadata.network
                        rule = $c.rule
                        chains = $c.chains
                        process = $c.metadata.process
                        start = $c.start
                    }
                }
                $report.clashConnections = [ordered]@{
                    controller = $ctrl
                    mixedPort = $mCfg.'mixed-port'
                    totalConnections = ($conns.connections | Measure-Object).Count
                    relevantConnections = $relevant
                }
            }
        } catch {
            $report.clashConnections = [ordered]@{ error = (Mask-SensitiveText $_.Exception.Message) }
        }
    }
}

if ($Json) {
    $report | ConvertTo-Json -Depth 6
} else {
    $report | ConvertTo-Json -Depth 6
}
