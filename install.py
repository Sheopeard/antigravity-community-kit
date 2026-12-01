#!/usr/bin/env python3
"""One-click installer for Antigravity Community UI & Plugin Kit (Windows).

What it does:
  1. Deploys prebuilt theme assets (theme.css, renderer.js, localization_dict.json)
     to ~/.gemini/antigravity/custom_theme/app/
  2. Deploys the lossless injector scripts to ~/.gemini/antigravity/custom_theme/injector/
  3. Installs gemini-pulse and theme-canvas plugins into ~/.gemini/config/plugins/
     and enables them in ~/.gemini/config/config.json (with automatic backup).
  4. Runs patch_asar_stable.py --ensure (unless --skip-asar is passed) to hook
     dist/utils.js while preserving official baselines and all unpacked entries.
"""

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys

KIT_ROOT = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path.home()
CUSTOM_THEME_DIR = HOME / ".gemini" / "antigravity" / "custom_theme"
APP_DIR = CUSTOM_THEME_DIR / "app"
INJECTOR_DIR = CUSTOM_THEME_DIR / "injector"
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"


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


def main():
    ap = argparse.ArgumentParser(description="Install Antigravity Community UI & Plugin Kit")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--skip-asar", action="store_true", help="Deploy assets & plugins only; skip patching app.asar")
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

    # 2. Deploy injector scripts
    copy_tree_clean(KIT_ROOT / "injector", INJECTOR_DIR, args.dry_run)

    # 3. Deploy plugins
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

    # 4. Patch app.asar
    patcher = INJECTOR_DIR / "patch_asar_stable.py"
    if args.skip_asar:
        print("[skip] app.asar patching skipped (--skip-asar). Run later:")
        print(f'       python "{patcher}" --ensure')
        return 0

    cmd = [sys.executable, str(patcher), "--ensure"]
    if args.install_dir:
        cmd.extend(["--install-dir", args.install_dir])
    if args.dry_run:
        print("[dry-run] run:", " ".join(cmd))
        return 0

    print("[step] patching app.asar (make sure Antigravity is closed first)...")
    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("\n[hint] Close Antigravity completely, then re-run:")
        print(f'       python "{patcher}" --ensure')
        return res.returncode

    print("\nInstallation complete! Launch Antigravity to enjoy the new UI and plugins.")
    print(f'Tip: Point your Windows shortcut to pythonw.exe "{INJECTOR_DIR / "launch_antigravity.pyw"}" to survive official upgrades automatically.')
    return 0


if __name__ == "__main__":
    sys.exit(main())
