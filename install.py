#!/usr/bin/env python3
"""One-click installer & updater for Antigravity Community UI, Plugin & In-App Proxy Kit (Windows).

What it does:
  1. Deploys prebuilt theme assets (theme.css, renderer.js, localization_dict.json, outfits/)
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
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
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
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"

REPO_SLUG = "yuhaojie217/antigravity-community-kit"
VERSION_META_URLS = (
    f"https://raw.githubusercontent.com/{REPO_SLUG}/main/version.json",
    f"https://cdn.jsdelivr.net/gh/{REPO_SLUG}@main/version.json",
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
    """Fetch latest release metadata using version.json + jsDelivr + GitHub API fallback."""
    headers = {"User-Agent": "antigravity-community-kit-updater", "Accept": "application/json"}
    last_err = None
    for url in VERSION_META_URLS:
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            if "api.github.com" in url:
                tag = str(raw.get("tag_name") or "").strip()
                ver = tag.lstrip("vV")
                assets = raw.get("assets") or []
                zip_url = ""
                for a in assets:
                    if str(a.get("name", "")).endswith(".zip") and a.get("browser_download_url"):
                        zip_url = str(a["browser_download_url"])
                        break
                return {
                    "version": ver,
                    "tag": tag or f"v{ver}",
                    "title": str(raw.get("name") or tag),
                    "url": str(raw.get("html_url") or f"https://github.com/{REPO_SLUG}/releases"),
                    "zip_url": zip_url or f"https://github.com/{REPO_SLUG}/releases/download/{tag}/antigravity-community-kit-{tag}.zip",
                    "sha256": "",
                    "notes": str(raw.get("body") or ""),
                    "source": url,
                }
            ver = str(raw.get("version") or raw.get("tag") or "").lstrip("vV").strip()
            tag = str(raw.get("tag") or (f"v{ver}" if ver else "")).strip()
            zip_url = str(raw.get("zip_url") or "").strip() or (
                f"https://github.com/{REPO_SLUG}/releases/download/{tag}/antigravity-community-kit-{tag}.zip"
            )
            return {
                "version": ver,
                "tag": tag,
                "title": str(raw.get("title") or tag),
                "url": str(raw.get("url") or f"https://github.com/{REPO_SLUG}/releases/tag/{tag}"),
                "zip_url": zip_url,
                "sha256": str(raw.get("sha256") or "").strip().lower(),
                "notes": str(raw.get("notes") or ""),
                "source": url,
            }
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Failed to check latest release metadata: {last_err}")


def _preserve_in_app_proxy_files() -> dict:
    """Capture current in-app proxy injector files so upstream --update cannot prune them."""
    saved = {}
    candidates = [
        ("custom_proxy_main", INJECTOR_DIR / "custom-proxy-main.js"),
        ("patch_asar_stable", INJECTOR_DIR / "patch_asar_stable.py"),
        ("updater_py", UPDATER_PATH),
    ]
    for key, fp in candidates:
        if fp.exists():
            try:
                saved[key] = (fp, fp.read_bytes())
            except OSError:
                pass
    # Fall back to repo copy beside this script if invoked directly from a checkout
    repo_proxy = KIT_ROOT / "injector" / "custom-proxy-main.js"
    if "custom_proxy_main" not in saved and repo_proxy.exists():
        saved["custom_proxy_main"] = (INJECTOR_DIR / "custom-proxy-main.js", repo_proxy.read_bytes())
    repo_patcher = KIT_ROOT / "injector" / "patch_asar_stable.py"
    if "patch_asar_stable" not in saved and repo_patcher.exists():
        saved["patch_asar_stable"] = (INJECTOR_DIR / "patch_asar_stable.py", repo_patcher.read_bytes())
    self_fp = pathlib.Path(__file__).resolve()
    if "updater_py" not in saved and self_fp.exists():
        saved["updater_py"] = (UPDATER_PATH, self_fp.read_bytes())
    return saved


def _restore_in_app_proxy_files(saved: dict):
    for _key, (dst, blob) in saved.items():
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_suffix(dst.suffix + ".proxy-keep")
        tmp.write_bytes(blob)
        os.replace(tmp, dst)
    print("[ok] preserved local in-app proxy injector & updater across upstream update")


def run_self_update(dry_run: bool, with_asar: bool, install_dir: str = None, state_dir: str = None) -> int:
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
        if expected_sha:
            print(f"[dry-run] would verify SHA-256: {expected_sha}")
        print(f"[dry-run] would run extracted install.py {'(with app.asar check)' if with_asar else '--skip-asar'} while preserving local in-app proxy files")
        return 0

    saved_proxy_files = _preserve_in_app_proxy_files()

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

        if expected_sha:
            if actual_sha != expected_sha:
                print("[error] SHA-256 mismatch! Aborting update without modifying local files.")
                print(f"        expected: {expected_sha}")
                print(f"        actual  : {actual_sha}")
                return 1
            print(f"[ok] SHA-256 verified: {actual_sha[:16]}...")
        else:
            print(f"[info] downloaded SHA-256: {actual_sha[:16]}...")

        extract_dir = tmp_dir / "extracted"
        extract_dir.mkdir(parents=True, exist_ok=True)
        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                for member in zf.infolist():
                    dest = (extract_dir / member.filename).resolve()
                    if not str(dest).startswith(str(extract_dir.resolve())):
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
        extracted_kit_root = new_installer.parent
        archive_has_proxy = (extracted_kit_root / "injector" / "custom-proxy-main.js").exists()

        cmd = [sys.executable, str(new_installer)]
        if archive_has_proxy:
            if not with_asar:
                cmd.append("--skip-asar")
            if install_dir:
                cmd.extend(["--install-dir", install_dir])
            if state_dir:
                cmd.extend(["--state-dir", state_dir])
        else:
            # Always run upstream installer with --skip-asar first so upstream
            # patch_asar_stable.py cannot strip our in-app proxy hooks.
            cmd.append("--skip-asar")
            if install_dir:
                cmd.extend(["--install-dir", install_dir])

        print(f"[step] applying {tag} in-place...")
        res = subprocess.run(cmd)
        if res.returncode != 0:
            if not archive_has_proxy and saved_proxy_files:
                _restore_in_app_proxy_files(saved_proxy_files)
            return res.returncode

        if not archive_has_proxy and saved_proxy_files:
            _restore_in_app_proxy_files(saved_proxy_files)
            if with_asar:
                patcher = INJECTOR_DIR / "patch_asar_stable.py"
                patch_cmd = [sys.executable, str(patcher), "--ensure"]
                if install_dir:
                    patch_cmd.extend(["--install-dir", install_dir])
                if state_dir:
                    patch_cmd.extend(["--state-dir", state_dir])
                patch_res = subprocess.run(patch_cmd)
                if patch_res.returncode != 0:
                    return patch_res.returncode

    print(f"\n[done] Updated to {tag}! Press Ctrl+R in Antigravity to reload.")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Install or update Antigravity Community UI, Plugin & In-App Proxy Kit")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--state-dir", help="Baselines/state directory override")
    ap.add_argument("--proxy-url", help="Explicit proxy URL to write into external proxy-config.json (existing file preserved when omitted)")
    ap.add_argument("--proxy-config", help=f"External proxy config path (default: {DEFAULT_PROXY_CONFIG})")
    ap.add_argument("--force", action="store_true", help="Force re-patch app.asar from verified same-version official baseline")
    ap.add_argument("--skip-asar", action="store_true", help="Deploy assets, plugins & proxy config only; skip patching app.asar")
    ap.add_argument("--update", action="store_true", help="Download latest release, verify SHA-256, and update in-place")
    ap.add_argument("--with-asar", action="store_true", help="With --update, also run app.asar --ensure (requires closing Antigravity)")
    ap.add_argument("--dry-run", action="store_true", help="Print planned actions without modifying any files")
    args = ap.parse_args()

    if args.update:
        return run_self_update(
            dry_run=args.dry_run,
            with_asar=args.with_asar,
            install_dir=args.install_dir,
            state_dir=args.state_dir,
        )

    # 1. Deploy theme/dist + localization_dict.json
    dist_dir = KIT_ROOT / "theme" / "dist"
    files_to_app = [
        (dist_dir / "theme.css", APP_DIR / "theme.css"),
        (dist_dir / "renderer.js", APP_DIR / "renderer.js"),
        (KIT_ROOT / "theme" / "localization_dict.json", APP_DIR / "localization_dict.json"),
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
    installed_plugins = []
    for pname in ("gemini-pulse", "theme-canvas"):
        psrc = KIT_ROOT / "plugins" / pname
        if psrc.exists():
            preserve = ("sidecars/pulse/port.txt",) if pname == "gemini-pulse" else ()
            copy_tree_clean(psrc, PLUGINS_DIR / pname, args.dry_run, preserve_rel_files=preserve)
            if pname == "gemini-pulse":
                patch_pulse_sidecar_command(PLUGINS_DIR / pname, args.dry_run)
            installed_plugins.append(pname)
    if installed_plugins:
        enable_plugins_in_config(installed_plugins, args.dry_run)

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
