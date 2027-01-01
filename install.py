#!/usr/bin/env python3
"""One-click installer & updater for Antigravity Community UI, Plugin & In-App Proxy Kit (Windows).

What it does:
  1. Deploys prebuilt theme assets (theme.css, renderer.js) and cleans legacy localization_dict.json
     to ~/.gemini/antigravity/custom_theme/app/
  2. Deploys the lossless injector scripts (including custom-proxy-main.js)
     to ~/.gemini/antigravity/custom_theme/injector/ and copies itself to
     ~/.gemini/antigravity/custom_theme/updater.py
  3. Initializes editable external proxy config at ~/.gemini/antigravity/proxy-config.json
     (outside custom_theme/ so future community updates never overwrite it; existing config
     is preserved unless --proxy-url is explicitly passed).
  4. Installs gemini-pulse and theme-canvas plugins into ~/.gemini/config/plugins/
     (with lock-safe in-place copy and absolute Node path) and enables them in
     ~/.gemini/config/config.json (with automatic backup).
  5. Runs patch_asar_stable.py (--ensure or --apply) to patch dist/utils.js, dist/main.js,
     and dist/languageServer.js in ONE lossless app.asar installation while preserving
     official baselines and all unpacked entries.
"""

import argparse
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from urllib.parse import urlparse

KIT_ROOT = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path.home()
ANTIGRAVITY_USER_DIR = HOME / ".gemini" / "antigravity"
CUSTOM_THEME_DIR = ANTIGRAVITY_USER_DIR / "custom_theme"
APP_DIR = CUSTOM_THEME_DIR / "app"
INJECTOR_DIR = CUSTOM_THEME_DIR / "injector"
UPDATER_PATH = CUSTOM_THEME_DIR / "updater.py"
DEFAULT_PROXY_CONFIG = ANTIGRAVITY_USER_DIR / "proxy-config.json"
DEFAULT_PROXY_URL = "http://127.0.0.1:17890"
SHORTCUTS_BACKUP_JSON = CUSTOM_THEME_DIR / "shortcuts_backup.json"
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"

REPO_SLUG = "Sheopeard/antigravity-community-kit"
VERSION_META_URLS = (
    f"https://raw.githubusercontent.com/{REPO_SLUG}/main/fork-version.json",
    f"https://cdn.jsdelivr.net/gh/{REPO_SLUG}@main/fork-version.json",
    f"https://api.github.com/repos/{REPO_SLUG}/releases/latest",
)


def copy_tree_clean(src: pathlib.Path, dst: pathlib.Path, dry_run: bool, preserve_rel_files=()):
    """In-place overlay copy with safe orphan pruning (Windows cwd-lock safe)."""
    if dry_run:
        print(f"[dry-run] sync dir  {src} -> {dst}")
        return
    preserve_set = {pathlib.PurePosixPath(p.replace("\\", "/")).as_posix().lower() for p in preserve_rel_files}
    expected_files = set()
    expected_dirs = {"."}
    dst.mkdir(parents=True, exist_ok=True)

    # 1. Copy/overwrite all files from src without wiping dst first
    for root, dirs, files in os.walk(src):
        rel_root = pathlib.Path(root).relative_to(src)
        rel_posix = "." if str(rel_root) == "." else rel_root.as_posix()
        expected_dirs.add(rel_posix.lower())
        target_dir = dst / rel_root
        target_dir.mkdir(parents=True, exist_ok=True)
        for d in dirs:
            d_rel = (rel_root / d).as_posix().lower()
            expected_dirs.add(d_rel)
        for fname in files:
            rel_file = (rel_root / fname).as_posix()
            rel_key = rel_file.lower()
            expected_files.add(rel_key)
            src_fp = pathlib.Path(root) / fname
            dst_fp = target_dir / fname
            if rel_key in preserve_set and dst_fp.exists():
                continue
            try:
                shutil.copy2(src_fp, dst_fp)
            except PermissionError as exc:
                print(f"[warn] locked file skipped (close Antigravity and re-run if needed): {dst_fp} ({exc})")

    # 2. Gently prune orphan files/dirs not in src and not preserved (never fail on locked cwd)
    for root, dirs, files in os.walk(dst, topdown=False):
        rel_root = pathlib.Path(root).relative_to(dst)
        for fname in files:
            rel_key = (rel_root / fname).as_posix().lower()
            if rel_key not in expected_files and rel_key not in preserve_set:
                try:
                    (pathlib.Path(root) / fname).unlink()
                except OSError:
                    pass
        for d in dirs:
            d_path = pathlib.Path(root) / d
            rel_key = (rel_root / d).as_posix().lower()
            if rel_key not in expected_dirs:
                try:
                    d_path.rmdir()
                except OSError:
                    pass

    print(f"[ok] deployed {dst}")


def validate_proxy_url(raw: str) -> str:
    trimmed = (raw or "").strip()
    if not trimmed:
        raise SystemExit("proxy URL cannot be empty")
    if any(ch.isspace() for ch in trimmed):
        raise SystemExit("proxy URL must not contain whitespace")
    if "://" not in trimmed:
        trimmed = "http://" + trimmed
    parsed = urlparse(trimmed)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https", "socks5", "socks5h", "socks4"):
        raise SystemExit(f"unsupported proxy scheme: {scheme!r}")
    if not parsed.hostname:
        raise SystemExit("proxy URL missing hostname")
    try:
        port = parsed.port
    except ValueError:
        raise SystemExit("proxy URL has invalid port")
    if port is None or port < 1 or port > 65535:
        raise SystemExit("proxy URL must specify an explicit port between 1 and 65535")
    if (parsed.path and parsed.path != "/") or parsed.query or parsed.fragment:
        raise SystemExit("proxy URL must not include path, query, or fragment")
    return trimmed


def mask_proxy_url(raw: str) -> str:
    parsed = urlparse(raw)
    host = parsed.hostname or ""
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    if parsed.username or parsed.password:
        return f"{parsed.scheme}://***@{host}:{parsed.port}"
    return f"{parsed.scheme}://{host}:{parsed.port}"


def ensure_proxy_config(config_path: pathlib.Path, explicit_proxy_url: str | None, dry_run: bool):
    if config_path.exists() and not explicit_proxy_url:
        print(f"[keep] preserving existing proxy config: {config_path}")
        return

    proxy_url = validate_proxy_url(explicit_proxy_url or DEFAULT_PROXY_URL)
    masked = mask_proxy_url(proxy_url)

    data = {
        "schemaVersion": 1,
        "enabled": True,
        "proxyUrl": proxy_url,
        "noProxy": ["localhost", "127.0.0.1", "::1"],
        "mergeProcessNoProxy": True,
        "applyToDefaultSession": True,
        "applyToLanguageServer": True,
    }
    if config_path.exists():
        try:
            existing = json.loads(config_path.read_text(encoding="utf-8-sig"))
            if isinstance(existing, dict):
                existing["proxyUrl"] = proxy_url
                existing.setdefault("schemaVersion", 1)
                existing.setdefault("enabled", True)
                existing.setdefault("noProxy", ["localhost", "127.0.0.1", "::1"])
                existing.setdefault("mergeProcessNoProxy", True)
                existing.setdefault("applyToDefaultSession", True)
                existing.setdefault("applyToLanguageServer", True)
                data = existing
        except Exception:
            pass

    if dry_run:
        action = "update" if config_path.exists() else "create"
        print(f"[dry-run] {action} proxy config {config_path} (proxyUrl={masked})")
        return

    config_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = config_path.with_suffix(config_path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, config_path)
    print(f"[ok] wrote proxy config {config_path} (proxyUrl={masked})")


def _node_supports_sqlite(node_exe: str) -> bool:
    try:
        r = subprocess.run(
            [node_exe, "-e", "import('node:sqlite').then(()=>process.exit(0)).catch(()=>process.exit(1))"],
            capture_output=True,
            timeout=5,
        )
        return r.returncode == 0
    except Exception:
        return False


def resolve_pulse_node_command() -> tuple:
    """Resolve an absolute Node command that supports node:sqlite.

    Always returns an absolute path when possible (never bare 'node') to avoid
    Antigravity's Windows sidecar wrapper bug under non-ASCII user directories.
    Returns (command_str, reason_str).
    """
    which_node = shutil.which("node")
    if which_node:
        abs_node = os.path.abspath(which_node)
        if _node_supports_sqlite(abs_node):
            return abs_node, "system Node (absolute path)"
    candidates = [
        pathlib.Path(os.environ.get("APPDATA", "")) / "Antigravity" / "bin" / "agy-node.cmd",
        HOME / "AppData" / "Roaming" / "Antigravity" / "bin" / "agy-node.cmd",
    ]
    for c in candidates:
        if c.exists():
            return str(c.resolve()), "Antigravity bundled agy-node.cmd"
    if which_node:
        return os.path.abspath(which_node), "system Node fallback"
    return "node", "bare node fallback"


def patch_pulse_sidecar_command(plugin_dir: pathlib.Path, dry_run: bool):
    sidecar_json = plugin_dir / "sidecars" / "pulse" / "sidecar.json"
    if not sidecar_json.exists():
        return
    cmd, reason = resolve_pulse_node_command()
    if cmd == "node":
        return
    if dry_run:
        print(f"[dry-run] set gemini-pulse sidecar command -> {cmd} ({reason})")
        return
    try:
        data = json.loads(sidecar_json.read_text(encoding="utf-8"))
        data["command"] = cmd
        sidecar_json.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] configured gemini-pulse sidecar command -> {cmd} ({reason})")
    except Exception as exc:
        print(f"[warn] could not patch sidecar.json command: {exc}")


def enable_plugins_in_config(plugin_names, dry_run: bool):
    if dry_run:
        print(f"[dry-run] enable plugins {plugin_names} in {CONFIG_JSON}")
        return
    CONFIG_JSON.parent.mkdir(parents=True, exist_ok=True)
    cfg = {}
    if CONFIG_JSON.exists():
        bak = CONFIG_JSON.with_name("config.json.before-community-kit.bak")
        if not bak.exists():
            shutil.copy2(CONFIG_JSON, bak)
        try:
            cfg = json.loads(CONFIG_JSON.read_text(encoding="utf-8"))
        except Exception:
            cfg = {}
    plugins = cfg.setdefault("plugins", {})
    for name in plugin_names:
        entry = plugins.get(name)
        if not isinstance(entry, dict):
            plugins[name] = {"enabled": True}
        else:
            entry["enabled"] = True
    CONFIG_JSON.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[ok] enabled {plugin_names} in {CONFIG_JSON}")


def fetch_latest_release_meta() -> dict:
    """Read a fork release with a verifiable digest from our manifest or GitHub."""
    headers = {"User-Agent": "antigravity-community-kit-updater", "Accept": "application/json"}
    last_err = None
    for url in VERSION_META_URLS:
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            is_api = url.startswith("https://api.github.com/")
            tag = str(raw.get("tag_name" if is_api else "tag") or "").strip()
            if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+-proxy\.[0-9]+", tag):
                raise ValueError(f"Invalid fork release tag: {tag!r}")
            filename = f"antigravity-community-kit-{tag}.zip"
            if is_api:
                asset = next((a for a in raw.get("assets", []) if a.get("name") == filename), {})
                digest = str(asset.get("digest") or "").removeprefix("sha256:")
            else:
                digest = str(raw.get("sha256") or "")
            digest = digest.strip().lower()
            if not re.fullmatch(r"[0-9a-f]{64}", digest):
                raise ValueError(f"Missing SHA-256 for {filename}")
            release_url = f"https://github.com/{REPO_SLUG}/releases"
            return {
                "tag": tag,
                "url": f"{release_url}/tag/{tag}",
                "zip_url": f"{release_url}/download/{tag}/{filename}",
                "sha256": digest,
                "notes": str(raw.get("notes") or raw.get("body") or ""),
                "source": url,
            }
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Failed to check fork release metadata: {last_err}")


def _load_patcher_module():
    candidates = [INJECTOR_DIR / "patch_asar_stable.py", KIT_ROOT / "injector" / "patch_asar_stable.py"]
    for fp in candidates:
        if fp.exists():
            spec = importlib.util.spec_from_file_location("agy_patch_asar_stable", str(fp))
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                return mod, fp
    return None, None


def inspect_asar_status(install_dir: str = None, state_dir: str = None) -> dict:
    """Read-only check of app.asar patch status and Antigravity running state."""
    mod, patcher_path = _load_patcher_module()
    if mod is None:
        return {"ok": False, "error": "patch_asar_stable.py not found"}
    try:
        mod.configure_paths(install_dir, state_dir)
        if not os.path.exists(mod.ASAR):
            return {"ok": False, "error": f"app.asar not found: {mod.ASAR}"}
        version = mod.read_version()
        info = mod.inspect_asar(mod.ASAR)
        patched = bool(info["is_fully_patched"])
        state = mod.load_state()
        up_to_date = bool(patched and mod.fast_is_current(state, version))
        running = bool(mod.antigravity_running())
        return {
            "ok": True,
            "patcher_path": str(patcher_path),
            "install_dir": mod.INSTALL_DIR,
            "asar_path": mod.ASAR,
            "version": version,
            "patched": patched,
            "up_to_date": up_to_date,
            "anchor_count": info.get("anchor_count", 0),
            "running": running,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def find_pythonw_exe() -> str:
    py_dir = pathlib.Path(sys.executable).resolve().parent
    cand = py_dir / "pythonw.exe"
    if cand.exists():
        return str(cand)
    found = shutil.which("pythonw")
    if found:
        return os.path.abspath(found)
    return ""


def _candidate_shortcut_paths() -> list:
    paths = []
    seen = set()
    candidates = [
        HOME / "Desktop" / "Antigravity.lnk",
        HOME / "OneDrive" / "Desktop" / "Antigravity.lnk",
        pathlib.Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Antigravity" / "Antigravity.lnk",
        pathlib.Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Antigravity.lnk",
    ]
    for p in candidates:
        try:
            key = str(p).lower()
            if p.exists() and key not in seen:
                seen.add(key)
                paths.append(p)
        except OSError:
            pass
    return paths


def patch_windows_shortcuts(install_dir: str = None, dry_run: bool = False):
    """Redirect Desktop / Start Menu Antigravity.lnk to launch_antigravity.pyw so official upgrades auto-repatch."""
    if sys.platform != "win32":
        return
    launch_pyw = INJECTOR_DIR / "launch_antigravity.pyw"
    if not dry_run and not launch_pyw.exists():
        return
    pythonw = find_pythonw_exe()
    if not pythonw:
        print("[warn] pythonw.exe not found; skipped shortcut auto-protection.")
        return
    lnk_paths = _candidate_shortcut_paths()
    if not lnk_paths:
        return

    mod, _ = _load_patcher_module()
    detected_dir = install_dir
    if not detected_dir and mod is not None:
        detected_dir = mod.detect_install_dir(None)
    antigravity_exe = os.path.join(detected_dir, "Antigravity.exe") if detected_dir else ""

    existing_backup = {}
    if SHORTCUTS_BACKUP_JSON.exists():
        try:
            existing_backup = json.loads(SHORTCUTS_BACKUP_JSON.read_text(encoding="utf-8"))
        except Exception:
            existing_backup = {}

    ps_script = r"""
$ErrorActionPreference = 'Stop'
$cfg = $env:AGY_SC_CFG | ConvertFrom-Json
$ws = New-Object -ComObject WScript.Shell
$results = @()
foreach ($p in $cfg.paths) {
    if (-not (Test-Path -LiteralPath $p)) { continue }
    $sc = $ws.CreateShortcut($p)
    $origTarget = [string]$sc.TargetPath
    $origArgs = [string]$sc.Arguments
    $origIcon = [string]$sc.IconLocation
    $origWork = [string]$sc.WorkingDirectory
    $origStyle = [int]$sc.WindowStyle
    if ($origArgs -like '*launch_antigravity.pyw*') {
        $results += [pscustomobject]@{ path=$p; status='already_protected'; target=$origTarget; arguments=$origArgs }
        continue
    }
    if ($origTarget -notlike '*Antigravity.exe') {
        $results += [pscustomobject]@{ path=$p; status='skipped_other'; target=$origTarget; arguments=$origArgs }
        continue
    }
    if ($cfg.dry_run) {
        $results += [pscustomobject]@{ path=$p; status='would_patch'; target=$origTarget; arguments=$origArgs }
        continue
    }
    $iconExe = if ($origTarget) { $origTarget } else { $cfg.antigravity_exe }
    $workDir = if ($origWork) { $origWork } else { Split-Path -Parent $iconExe }
    $sc.TargetPath = $cfg.pythonw
    $sc.Arguments = '"' + $cfg.launch_pyw + '"'
    if ($iconExe) { $sc.IconLocation = $iconExe + ',0' }
    if ($workDir) { $sc.WorkingDirectory = $workDir }
    $sc.WindowStyle = 7
    $sc.Save()
    $results += [pscustomobject]@{
        path=$p; status='patched';
        orig_target=$origTarget; orig_args=$origArgs; orig_icon=$origIcon; orig_work=$origWork; orig_style=$origStyle
    }
}
$results | ConvertTo-Json -Depth 4 -Compress
"""
    payload = {
        "paths": [str(p) for p in lnk_paths],
        "pythonw": pythonw,
        "launch_pyw": str(launch_pyw),
        "antigravity_exe": antigravity_exe,
        "dry_run": bool(dry_run),
    }
    env = os.environ.copy()
    env["AGY_SC_CFG"] = json.dumps(payload, ensure_ascii=False)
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
        if res.returncode != 0:
            print(f"[warn] shortcut check skipped: {(res.stderr or '').strip()[:160]}")
            return
        raw_out = (res.stdout or "").strip()
        if not raw_out:
            return
        parsed = json.loads(raw_out)
        if isinstance(parsed, dict):
            parsed = [parsed]
        patched_count = 0
        already_count = 0
        backup_changed = False
        for item in parsed:
            st = item.get("status")
            p = item.get("path", "")
            if st == "would_patch":
                print(f"[dry-run] protect shortcut {p} -> launch_antigravity.pyw")
            elif st == "patched":
                patched_count += 1
                print(f"[ok] protected shortcut (auto-repatch on official upgrade): {p}")
                if p not in existing_backup:
                    existing_backup[p] = {
                        "target": item.get("orig_target", ""),
                        "arguments": item.get("orig_args", ""),
                        "icon": item.get("orig_icon", ""),
                        "workdir": item.get("orig_work", ""),
                        "style": item.get("orig_style", 1),
                    }
                    backup_changed = True
            elif st == "already_protected":
                already_count += 1
        if backup_changed and not dry_run:
            SHORTCUTS_BACKUP_JSON.parent.mkdir(parents=True, exist_ok=True)
            SHORTCUTS_BACKUP_JSON.write_text(
                json.dumps(existing_backup, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
        elif already_count > 0 and patched_count == 0 and not dry_run:
            print(f"[ok] {already_count} Windows shortcut(s) already protected against official upgrades.")
    except Exception as exc:
        print(f"[warn] shortcut auto-protection skipped: {exc}")


def run_repatch(install_dir: str = None, state_dir: str = None, no_launch: bool = False, dry_run: bool = False) -> int:
    """Close running Antigravity, run patch_asar_stable.py --ensure, and relaunch."""
    status = inspect_asar_status(install_dir, state_dir)
    if not status.get("ok"):
        print(f"[error] {status.get('error', 'cannot inspect app.asar')}")
        return 1

    patcher_path = status["patcher_path"]
    detected_dir = status["install_dir"]
    version = status["version"]
    running = status["running"]
    print(f"[info] Antigravity {version} ({detected_dir})")

    if dry_run:
        if running:
            print("[dry-run] would close running Antigravity.exe processes")
        print(f'[dry-run] would run: python "{patcher_path}" --ensure')
        if not no_launch:
            print("[dry-run] would relaunch Antigravity")
        return 0

    if running and sys.platform == "win32":
        print("[step] closing running Antigravity to release app.asar lock...")
        subprocess.run(
            ["taskkill", "/IM", "Antigravity.exe"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        mod, _ = _load_patcher_module()
        deadline = time.time() + 8.0
        while time.time() < deadline:
            if mod is not None and not mod.antigravity_running():
                break
            time.sleep(0.4)
        if mod is not None and mod.antigravity_running():
            print("[step] waiting timed out; terminating remaining Antigravity.exe processes...")
            subprocess.run(
                ["taskkill", "/F", "/T", "/IM", "Antigravity.exe"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            deadline = time.time() + 6.0
            while time.time() < deadline:
                if not mod.antigravity_running():
                    break
                time.sleep(0.3)
        time.sleep(0.5)

    cmd = [sys.executable, patcher_path, "--ensure"]
    if install_dir:
        cmd.extend(["--install-dir", install_dir])
    if state_dir:
        cmd.extend(["--state-dir", state_dir])
    print("[step] running patch_asar_stable.py --ensure ...")
    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("[error] app.asar re-patch failed. Make sure Antigravity is fully closed and retry.")
        return res.returncode

    if no_launch:
        print(f"[done] app.asar patched for Antigravity {version} (--no-launch set).")
        return 0

    antigravity_exe = pathlib.Path(detected_dir) / "Antigravity.exe"
    flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    if antigravity_exe.exists():
        subprocess.Popen([str(antigravity_exe)], cwd=str(antigravity_exe.parent), close_fds=True, creationflags=flags)
    print(f"[done] app.asar patched for Antigravity {version} and Antigravity is relaunching.")
    return 0


def run_self_update(
    dry_run: bool, with_asar: bool, install_dir: str = None,
    state_dir: str = None, protect_shortcuts: bool = False, no_pet: bool = False,
) -> int:
    print("[step] checking latest Antigravity Community Kit release...")
    try:
        meta = fetch_latest_release_meta()
    except Exception as exc:
        print(f"[error] {exc}")
        print(f"[hint] Manual download: https://github.com/{REPO_SLUG}/releases")
        return 1

    tag = meta["tag"]
    zip_url = meta["zip_url"]
    expected_sha = meta["sha256"]
    print(f"[info] latest release: {tag} (via {meta['source']})")
    if meta["notes"]:
        print("[info] release notes:")
        for line in meta["notes"].splitlines()[:8]:
            print("       " + line)
    if dry_run:
        print(f"[dry-run] would download: {zip_url}")
        print(f"[dry-run] would verify SHA-256: {expected_sha}")
        print(f"[dry-run] would run fork install.py {'(with app.asar check)' if with_asar else '--skip-asar'}")
        return 0

    with tempfile.TemporaryDirectory(prefix="agy-kit-update-") as tmp:
        tmp_dir = pathlib.Path(tmp)
        zip_path = tmp_dir / f"antigravity-community-kit-{tag}.zip"
        print(f"[step] downloading {zip_url} ...")
        try:
            req = urllib.request.Request(zip_url, headers={"User-Agent": "antigravity-community-kit-updater"})
            hasher = hashlib.sha256()
            total = 0
            with urllib.request.urlopen(req, timeout=60) as resp, open(zip_path, "wb") as out:
                clen = int(resp.headers.get("Content-Length") or 0)
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    out.write(chunk)
                    hasher.update(chunk)
                    total += len(chunk)
                    if clen > 0:
                        pct = min(100, int(total * 100 / clen))
                        print(f"\r       {total/1024/1024:.2f} / {clen/1024/1024:.2f} MB ({pct}%)", end="", flush=True)
                print()
            actual_sha = hasher.hexdigest().lower()
        except Exception as exc:
            print(f"\n[error] download failed (existing installation untouched): {exc}")
            print(f"[hint] Manual download: {meta['url']}")
            return 1

        if actual_sha != expected_sha:
            print("[error] SHA-256 mismatch. Existing installation untouched.")
            print(f"        expected: {expected_sha}")
            print(f"        actual  : {actual_sha}")
            return 1
        print(f"[ok] SHA-256 verified: {actual_sha}")

        extract_dir = tmp_dir / "extracted"
        extract_dir.mkdir(parents=True, exist_ok=True)
        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                for member in zf.infolist():
                    dest = (extract_dir / member.filename).resolve()
                    if not dest.is_relative_to(extract_dir.resolve()):
                        raise RuntimeError(f"Unsafe zip entry: {member.filename}")
                zf.extractall(extract_dir)
        except Exception as exc:
            print(f"[error] failed to extract zip (existing installation untouched): {exc}")
            return 1

        candidates = list(extract_dir.glob("install.py")) + list(extract_dir.glob("*/install.py"))
        if not candidates:
            print("[error] install.py not found in downloaded archive.")
            return 1
        new_installer = candidates[0]
        if not (new_installer.parent / "injector" / "custom-proxy-main.js").is_file():
            print("[error] Downloaded archive is missing the fork's proxy injector.")
            return 1

        cmd = [sys.executable, str(new_installer)]
        if not with_asar:
            cmd.append("--skip-asar")
        if protect_shortcuts:
            cmd.append("--protect-shortcuts")
        if no_pet or not (PLUGINS_DIR / "hakimi-pet" / "plugin.json").exists():
            cmd.append("--no-pet")
        if install_dir:
            cmd.extend(["--install-dir", install_dir])
        if state_dir:
            cmd.extend(["--state-dir", state_dir])
        print(f"[step] applying {tag} in-place...")
        res = subprocess.run(cmd)
        if res.returncode != 0:
            return res.returncode

    # Post-update app.asar health check so users never get stuck after an official Antigravity upgrade
    status = inspect_asar_status(install_dir, state_dir)
    if status.get("ok"):
        ver = status["version"]
        if not status["patched"] or not status["up_to_date"]:
            reason = (
                f"Antigravity ({ver}) upgraded and overwrote app.asar (theme & Pulse hook cleared)."
                if not status["patched"]
                else f"Main-process injector for Antigravity ({ver}) has an update."
            )
            if not status["running"]:
                print(f"[step] {reason} Antigravity is closed, auto-patching app.asar now...")
                p_cmd = [sys.executable, status["patcher_path"], "--ensure"]
                if install_dir:
                    p_cmd.extend(["--install-dir", install_dir])
                if state_dir:
                    p_cmd.extend(["--state-dir", state_dir])
                p_res = subprocess.run(p_cmd)
                if p_res.returncode == 0:
                    print(f"\n[done] Updated to {tag} and re-patched app.asar ({ver})! Launch Antigravity to enjoy.")
                    return 0
            print(f"\n[action required] {reason}")
            print("                  Pressing Ctrl+R alone will NOT restore the theme or Gemini Pulse.")
            print("                  Run this one-liner to close Antigravity, re-patch app.asar, and relaunch:")
            print('                  python "$env:USERPROFILE\\.gemini\\antigravity\\custom_theme\\updater.py" --repatch')
            return 0

    print(f"\n[done] Updated to {tag}! Press Ctrl+R in Antigravity to reload.")
    return 0


def stop_running_hakimi_pet() -> None:
    """Force-stop any running Hakimi Desktop Pet Electron process (PID + command-line fallback)."""
    import time
    bridge_file = pathlib.Path.home() / ".gemini" / "antigravity" / "custom_theme" / "pet_bridge.json"
    killed = False
    if bridge_file.is_file():
        try:
            binfo = json.loads(bridge_file.read_text(encoding="utf-8"))
            bpid = int(binfo.get("pid", 0) or 0)
            if bpid > 0:
                if sys.platform == "win32":
                    subprocess.run(["taskkill", "/F", "/T", "/PID", str(bpid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
                else:
                    os.kill(bpid, 15)
                killed = True
        except Exception:
            pass
    if sys.platform == "win32":
        # Fallback: match any electron.exe whose command line targets hakimi-pet (never touches Antigravity itself)
        ps_cmd = (
            "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" "
            "| Where-Object { $_.CommandLine -like '*hakimi-pet*' -or $_.CommandLine -like '*hakimi_pet*' } "
            "| ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
        )
        try:
            subprocess.run(
                ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_cmd],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=6,
                check=False,
            )
            killed = True
        except Exception:
            pass
    else:
        try:
            subprocess.run(["pkill", "-f", "hakimi-pet/prototype/main.js"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        except Exception:
            pass
    try:
        bridge_file.unlink(missing_ok=True)
    except Exception:
        pass
    if killed:
        time.sleep(0.35)


def main():
    ap = argparse.ArgumentParser(description="Install or update Antigravity Community UI, Plugin & In-App Proxy Kit")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--state-dir", help="Baselines/state directory override")
    ap.add_argument("--proxy-url", help="Explicit proxy URL to write into external proxy-config.json (existing file preserved when omitted)")
    ap.add_argument("--proxy-config", help=f"External proxy config path (default: {DEFAULT_PROXY_CONFIG})")
    ap.add_argument("--force", action="store_true", help="Force re-patch app.asar from verified same-version official baseline")
    ap.add_argument("--skip-asar", action="store_true", help="Deploy assets, plugins & proxy config only; skip patching app.asar")
    shortcuts = ap.add_mutually_exclusive_group()
    shortcuts.add_argument("--protect-shortcuts", action="store_true", help="Use the optional launcher to restore patches after official app updates")
    shortcuts.add_argument("--skip-shortcuts", action="store_false", dest="protect_shortcuts", help="Keep the original Windows shortcuts (default)")
    ap.set_defaults(protect_shortcuts=False)
    ap.add_argument("--update", action="store_true", help="Download latest release, verify SHA-256, and update in-place")
    ap.add_argument("--with-asar", action="store_true", help="With --update, also run app.asar --ensure (requires closing Antigravity)")
    ap.add_argument("--repatch", action="store_true", help="Close Antigravity, re-patch app.asar (--ensure), and relaunch")
    ap.add_argument("--no-launch", action="store_true", help="With --repatch, do not relaunch Antigravity after patching")
    ap.add_argument("--no-pet", action="store_true", help="Skip installing the optional hakimi-pet 3D desktop pet plugin")
    ap.add_argument("--dry-run", action="store_true", help="Print planned actions without modifying any files")
    args = ap.parse_args()

    if args.repatch:
        return run_repatch(install_dir=args.install_dir, state_dir=args.state_dir, no_launch=args.no_launch, dry_run=args.dry_run)

    if args.update:
        return run_self_update(
            dry_run=args.dry_run,
            with_asar=args.with_asar,
            install_dir=args.install_dir,
            state_dir=args.state_dir,
            protect_shortcuts=args.protect_shortcuts,
            no_pet=args.no_pet,
        )

    # 1. Deploy theme/dist (built-in localization removed in favor of official localization)
    dist_dir = KIT_ROOT / "theme" / "dist"
    files_to_app = [
        (dist_dir / "theme.css", APP_DIR / "theme.css"),
        (dist_dir / "renderer.js", APP_DIR / "renderer.js"),
    ]
    for src, dst in files_to_app:
        if not src.exists():
            raise SystemExit(f"Missing kit asset: {src}")
        if args.dry_run:
            print(f"[dry-run] copy file {src} -> {dst}")
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            print(f"[ok] deployed {dst}")

    legacy_dict = APP_DIR / "localization_dict.json"
    if legacy_dict.exists():
        if args.dry_run:
            print(f"[dry-run] remove legacy {legacy_dict}")
        else:
            legacy_dict.unlink()
            print(f"[ok] removed legacy {legacy_dict}")

    # 1b. Deploy external lazy-loaded character outfits (WebP)
    outfits_src = KIT_ROOT / "theme" / "outfits"
    if outfits_src.exists():
        copy_tree_clean(outfits_src, APP_DIR / "outfits", args.dry_run)

    # 2. Deploy injector scripts (including custom-proxy-main.js) + standalone updater copy
    copy_tree_clean(KIT_ROOT / "injector", INJECTOR_DIR, args.dry_run)
    self_path = pathlib.Path(__file__).resolve()
    if self_path != UPDATER_PATH.resolve():
        if args.dry_run:
            print(f"[dry-run] copy file {self_path} -> {UPDATER_PATH}")
        else:
            UPDATER_PATH.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(self_path, UPDATER_PATH)
            print(f"[ok] deployed {UPDATER_PATH}")

    # 3. Initialize or preserve external proxy config (outside custom_theme/)
    proxy_cfg_path = pathlib.Path(args.proxy_config).expanduser() if args.proxy_config else DEFAULT_PROXY_CONFIG
    ensure_proxy_config(proxy_cfg_path, args.proxy_url, args.dry_run)

    # 4. Deploy plugins
    if not args.no_pet and not args.dry_run:
        stop_running_hakimi_pet()
        print("[ok] stopped any previous hakimi-pet process")
    installed_plugins = []
    plugin_list = ["gemini-pulse", "theme-canvas"]
    if not args.no_pet:
        plugin_list.append("hakimi-pet")
    for pname in plugin_list:
        psrc = KIT_ROOT / "plugins" / pname
        if psrc.exists():
            preserve = ("sidecars/pulse/port.txt",) if pname == "gemini-pulse" else ()
            copy_tree_clean(psrc, PLUGINS_DIR / pname, args.dry_run, preserve_rel_files=preserve)
            if pname == "gemini-pulse":
                patch_pulse_sidecar_command(PLUGINS_DIR / pname, args.dry_run)
            installed_plugins.append(pname)
    if installed_plugins:
        enable_plugins_in_config(installed_plugins, args.dry_run)

    # 3b. Protect Desktop / Start Menu shortcuts so official upgrades auto-repatch before launch
    if args.protect_shortcuts:
        patch_windows_shortcuts(install_dir=args.install_dir, dry_run=args.dry_run)

    # 5. Patch app.asar in one combined lossless pass
    patcher = INJECTOR_DIR / "patch_asar_stable.py"
    if args.skip_asar:
        print("[skip] app.asar patching skipped (--skip-asar). Run later:")
        print(f'       python "{patcher}" --ensure')
        return 0

    mode_flag = "--apply" if args.force else "--ensure"
    cmd = [sys.executable, str(patcher), mode_flag]
    if args.install_dir:
        cmd.extend(["--install-dir", args.install_dir])
    if args.state_dir:
        cmd.extend(["--state-dir", args.state_dir])
    if args.dry_run:
        print("[dry-run] run:", " ".join(cmd))
        return 0

    print("[step] patching app.asar (make sure Antigravity is closed first)...")
    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("\n[hint] Close Antigravity normally, then re-run:")
        print(f'       python "{patcher}" {mode_flag}')
        return res.returncode

    print("\nInstallation complete! Launch Antigravity directly from its official shortcut.")
    print(f"Editable proxy config (preserved across updates): {proxy_cfg_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
