#!/usr/bin/env python3
"""Clean uninstaller & official app.asar restorer for Antigravity Community Kit + In-App Proxy."""

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys

HOME = pathlib.Path.home()
ANTIGRAVITY_USER_DIR = HOME / ".gemini" / "antigravity"
CUSTOM_THEME_DIR = ANTIGRAVITY_USER_DIR / "custom_theme"
INJECTOR_DIR = CUSTOM_THEME_DIR / "injector"
DEFAULT_PROXY_CONFIG = ANTIGRAVITY_USER_DIR / "proxy-config.json"
SHORTCUTS_BACKUP_JSON = CUSTOM_THEME_DIR / "shortcuts_backup.json"
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"


def restore_windows_shortcuts():
    if sys.platform != "win32" or not SHORTCUTS_BACKUP_JSON.exists():
        return
    try:
        backup = json.loads(SHORTCUTS_BACKUP_JSON.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[warn] could not read {SHORTCUTS_BACKUP_JSON}: {exc}")
        return
    if not isinstance(backup, dict) or not backup:
        return

    ps_script = r"""
$ErrorActionPreference = 'Stop'
$data = $env:AGY_SC_RESTORE | ConvertFrom-Json
$ws = New-Object -ComObject WScript.Shell
$restored = @()
foreach ($prop in $data.PSObject.Properties) {
    $p = $prop.Name
    $info = $prop.Value
    if (-not (Test-Path -LiteralPath $p)) { continue }
    $sc = $ws.CreateShortcut($p)
    if ($info.target) { $sc.TargetPath = [string]$info.target }
    $sc.Arguments = if ($null -ne $info.arguments) { [string]$info.arguments } else { '' }
    if ($info.icon) { $sc.IconLocation = [string]$info.icon }
    if ($info.workdir) { $sc.WorkingDirectory = [string]$info.workdir }
    if ($info.style) { $sc.WindowStyle = [int]$info.style }
    $sc.Save()
    $restored += $p
}
$restored | ConvertTo-Json -Compress
"""
    env = os.environ.copy()
    env["AGY_SC_RESTORE"] = json.dumps(backup, ensure_ascii=False)
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if res.returncode == 0:
            raw_out = (res.stdout or "").strip()
            if raw_out:
                items = json.loads(raw_out)
                if isinstance(items, str):
                    items = [items]
                for p in items:
                    print(f"[ok] restored Windows shortcut: {p}")
            try:
                SHORTCUTS_BACKUP_JSON.unlink()
            except OSError:
                pass
        else:
            print(f"[warn] shortcut restore failed: {(res.stderr or '').strip()[:160]}")
    except Exception as exc:
        print(f"[warn] shortcut restore failed: {exc}")


def main():
    ap = argparse.ArgumentParser(description="Uninstall Antigravity Community Kit and restore official app.asar")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--state-dir", help="Baselines/state directory override")
    ap.add_argument("--keep-assets", action="store_true", help="Only restore app.asar; keep plugins and theme files")
    ap.add_argument("--remove-proxy-config", action="store_true", help="Also delete external proxy-config.json (preserved by default)")
    args = ap.parse_args()

    patcher = INJECTOR_DIR / "patch_asar_stable.py"
    if not patcher.exists():
        patcher = pathlib.Path(__file__).resolve().parent / "injector" / "patch_asar_stable.py"

    cmd = [sys.executable, str(patcher), "--restore"]
    if args.install_dir:
        cmd.extend(["--install-dir", args.install_dir])
    if args.state_dir:
        cmd.extend(["--state-dir", args.state_dir])
    print("[step] restoring official app.asar baseline...")
    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("[abort] Please close Antigravity completely and re-run uninstall.py.")
        return res.returncode

    restore_windows_shortcuts()

    if args.keep_assets:
        print("[ok] official app.asar restored (assets/plugins/proxy-config kept).")
        return 0

    for pname in ("gemini-pulse", "theme-canvas", "hakimi-pet"):
        pdir = PLUGINS_DIR / pname
        if pdir.exists():
            shutil.rmtree(pdir)
            print(f"[ok] removed plugin {pdir}")

    if CONFIG_JSON.exists():
        try:
            cfg = json.loads(CONFIG_JSON.read_text(encoding="utf-8"))
            plugins = cfg.get("plugins") or {}
            for pname in ("gemini-pulse", "theme-canvas", "hakimi-pet"):
                plugins.pop(pname, None)
            sidecars = cfg.get("sidecars") or {}
            sidecars.pop("gemini-pulse/pulse", None)
            CONFIG_JSON.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"[ok] cleaned plugin entries from {CONFIG_JSON}")
        except Exception as exc:
            print(f"[warn] could not update {CONFIG_JSON}: {exc}")

    app_dir = CUSTOM_THEME_DIR / "app"
    if app_dir.exists():
        shutil.rmtree(app_dir)
        print(f"[ok] removed {app_dir}")

    if args.remove_proxy_config and DEFAULT_PROXY_CONFIG.exists():
        DEFAULT_PROXY_CONFIG.unlink()
        print(f"[ok] removed {DEFAULT_PROXY_CONFIG}")
    elif DEFAULT_PROXY_CONFIG.exists():
        print(f"[keep] preserved external proxy config {DEFAULT_PROXY_CONFIG}")

    print("\nUninstall complete. Antigravity is back to pristine official state.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
