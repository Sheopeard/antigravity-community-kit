#!/usr/bin/env python3
"""One-click installer for Antigravity Community UI, Plugin & In-App Proxy Kit (Windows).

What it does:
  1. Deploys prebuilt theme assets (theme.css, renderer.js, localization_dict.json, outfits/)
     to ~/.gemini/antigravity/custom_theme/app/
  2. Deploys the lossless injector scripts (including custom-proxy-main.js)
     to ~/.gemini/antigravity/custom_theme/injector/
  3. Initializes editable external proxy config at ~/.gemini/antigravity/proxy-config.json
     (outside custom_theme/ so future community updates never overwrite it; existing config
     is preserved unless --proxy-url is explicitly passed).
  4. Installs gemini-pulse and theme-canvas plugins into ~/.gemini/config/plugins/
     and enables them in ~/.gemini/config/config.json (with automatic backup).
  5. Runs patch_asar_stable.py (--ensure or --apply) to patch dist/utils.js, dist/main.js,
     and dist/languageServer.js in ONE lossless app.asar installation while preserving
     official baselines and all unpacked entries.
"""

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
from urllib.parse import urlparse

KIT_ROOT = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path.home()
ANTIGRAVITY_USER_DIR = HOME / ".gemini" / "antigravity"
CUSTOM_THEME_DIR = ANTIGRAVITY_USER_DIR / "custom_theme"
APP_DIR = CUSTOM_THEME_DIR / "app"
INJECTOR_DIR = CUSTOM_THEME_DIR / "injector"
DEFAULT_PROXY_CONFIG = ANTIGRAVITY_USER_DIR / "proxy-config.json"
DEFAULT_PROXY_URL = "http://127.0.0.1:17890"
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"


def copy_tree_clean(src: pathlib.Path, dst: pathlib.Path, dry_run: bool, preserve_rel_files=()):
    if dry_run:
        print(f"[dry-run] copy dir  {src} -> {dst}")
        return
    preserved = {}
    for rel in preserve_rel_files:
        fp = dst / rel
        if fp.exists():
            try:
                preserved[rel] = fp.read_bytes()
            except Exception:
                pass
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)
    for rel, data in preserved.items():
        fp = dst / rel
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_bytes(data)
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


def resolve_pulse_node_command() -> str:
    """Return 'node' if system Node >= 22.5 (supports node:sqlite); otherwise fall back to Antigravity's bundled agy-node.cmd."""
    try:
        r = subprocess.run(
            ["node", "-e", "import('node:sqlite').then(()=>process.exit(0)).catch(()=>process.exit(1))"],
            capture_output=True,
            timeout=5,
        )
        if r.returncode == 0:
            return "node"
    except Exception:
        pass
    candidates = [
        pathlib.Path(os.environ.get("APPDATA", "")) / "Antigravity" / "bin" / "agy-node.cmd",
        HOME / "AppData" / "Roaming" / "Antigravity" / "bin" / "agy-node.cmd",
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    return "node"


def patch_pulse_sidecar_command(plugin_dir: pathlib.Path, dry_run: bool):
    sidecar_json = plugin_dir / "sidecars" / "pulse" / "sidecar.json"
    if not sidecar_json.exists():
        return
    cmd = resolve_pulse_node_command()
    if cmd == "node":
        return
    if dry_run:
        print(f"[dry-run] set gemini-pulse sidecar command -> {cmd}")
        return
    try:
        data = json.loads(sidecar_json.read_text(encoding="utf-8"))
        data["command"] = cmd
        sidecar_json.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] system Node lacks node:sqlite; auto-configured gemini-pulse -> {cmd}")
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


def main():
    ap = argparse.ArgumentParser(description="Install Antigravity Community UI, Plugin & In-App Proxy Kit")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--state-dir", help="Baselines/state directory override")
    ap.add_argument("--proxy-url", help="Explicit proxy URL to write into external proxy-config.json (existing file preserved when omitted)")
    ap.add_argument("--proxy-config", help=f"External proxy config path (default: {DEFAULT_PROXY_CONFIG})")
    ap.add_argument("--force", action="store_true", help="Force re-patch app.asar from verified same-version official baseline")
    ap.add_argument("--skip-asar", action="store_true", help="Deploy assets, plugins & proxy config only; skip patching app.asar")
    ap.add_argument("--dry-run", action="store_true", help="Print planned actions without modifying any files")
    args = ap.parse_args()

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

    # 2. Deploy injector scripts (including custom-proxy-main.js)
    copy_tree_clean(KIT_ROOT / "injector", INJECTOR_DIR, args.dry_run)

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
