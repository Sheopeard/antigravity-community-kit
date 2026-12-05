#!/usr/bin/env python3
"""One-click launcher for Hakimi Desktop Pet (Four-State 3D Skeletal Rig).

Features:
  - Auto-discovers Electron runtime (local node_modules, shared dev runtime, or auto npm install).
  - Auto-discovers Hakimi 3D GLB + audio asset bundle.
  - Auto-detects local Gemini Pulse telemetry port for hover quota cloud bubble.
  - Starts in --host-bridge mode by default so Antigravity theme pack can drag Hakimi out
    directly from the chat composer and trigger dual-duplex voice / new chat.
"""

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
PROTO_DIR = HERE / "prototype"
HOME = pathlib.Path.home()


def find_electron_exe() -> pathlib.Path | None:
    env_exe = os.environ.get("HAKIMI_ELECTRON_EXE", "").strip()
    if env_exe and pathlib.Path(env_exe).is_file():
        return pathlib.Path(env_exe)

    candidates = [
        PROTO_DIR / "node_modules" / "electron" / "dist" / "electron.exe",
        HERE / "electron" / "electron.exe",
        HOME / ".gemini" / "antigravity" / "custom_theme" / "hakimi_pet" / "electron" / "electron.exe",
        HERE.parents[2] / "hakimi-electron" / "node_modules" / "electron" / "dist" / "electron.exe",
        pathlib.Path(r"C:\Users\ASUS\Documents\Codex\2026-12-01\new-chat-2\work\hakimi-electron\node_modules\electron\dist\electron.exe"),
    ]
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def ensure_electron_exe() -> pathlib.Path:
    exe = find_electron_exe()
    if exe:
        return exe

    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise RuntimeError(
            "Electron runtime not found and npm is not in PATH. "
            "Install Node.js 20+ or set HAKIMI_ELECTRON_EXE."
        )
    print("[setup] First-time launch: installing local Electron runtime in prototype/ ...")
    res = subprocess.run(
        [npm, "install", "--no-audit", "--no-fund", "electron"],
        cwd=str(PROTO_DIR),
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(f"npm install electron failed with exit code {res.returncode}")
    exe = find_electron_exe()
    if not exe:
        raise RuntimeError("Electron binary still missing after npm install.")
    return exe


def find_assets_dir(explicit: str | None) -> pathlib.Path | None:
    if explicit:
        p = pathlib.Path(explicit).expanduser().resolve()
        if p.is_dir():
            return p
    env_assets = os.environ.get("HAKIMI_PET_ASSETS", "").strip()
    if env_assets:
        p = pathlib.Path(env_assets).expanduser().resolve()
        if p.is_dir():
            return p

    candidates = [
        HERE / "assets",
        HOME / ".gemini" / "antigravity" / "custom_theme" / "hakimi_pet_assets",
    ]
    for cand in candidates:
        if (cand / "manifest.json").is_file() or (cand / "model" / "Hakimi.glb").is_file():
            return cand
    return None


def detect_pulse_url() -> str | None:
    port_file = HOME / ".gemini" / "config" / "plugins" / "gemini-pulse" / "sidecars" / "pulse" / "port.txt"
    try:
        if not port_file.is_file():
            return None
        raw = port_file.read_text(encoding="utf-8").strip()
        if raw.isdigit() and 1 <= int(raw) <= 65535:
            return f"http://127.0.0.1:{raw}/api/metrics"
    except OSError:
        return None
    return None


def detect_running_bridge() -> dict | None:
    bridge_file = HOME / ".gemini" / "antigravity" / "custom_theme" / "pet_bridge.json"
    if not bridge_file.is_file():
        return None
    try:
        import json
        import urllib.request
        info = json.loads(bridge_file.read_text(encoding="utf-8"))
        port = int(info.get("port", 0))
        if port < 1 or port > 65535:
            return None
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=1.0) as resp:
            if resp.status == 200:
                return {"port": port, "pid": info.get("pid")}
    except Exception:
        return None
    return None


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


def main() -> int:
    parser = argparse.ArgumentParser(description="Launch Hakimi Desktop Pet (Four-State 3D Rig)")
    parser.add_argument("--assets", default=None, help="Path to Hakimi asset bundle directory")
    parser.add_argument("--demo", action="store_true", help="Also open standalone Demo Host Harness window")
    parser.add_argument("--foreground", action="store_true", help="Wait for Electron process in foreground")
    args = parser.parse_args()

    print("[restart] Ensuring any previous Hakimi Desktop Pet process is stopped...")
    stop_running_hakimi_pet()

    electron_exe = ensure_electron_exe()
    assets_dir = find_assets_dir(args.assets)
    pulse_url = detect_pulse_url()

    cmd = [
        str(electron_exe),
        str(PROTO_DIR / "main.js"),
        "--host-bridge",
    ]
    if not args.demo:
        cmd.append("--no-demo-host")
    if assets_dir:
        cmd.extend(["--assets", str(assets_dir)])
    else:
        print("[warn] Asset bundle not found; launching with built-in placeholder rig.")
    if pulse_url:
        cmd.extend(["--pulse-url", pulse_url])

    print(f"[launch] Electron: {electron_exe}")
    print(f"[launch] Assets:   {assets_dir or '(placeholder)'}")
    print(f"[launch] Engine:   four-state-3d | Bridge: ON | DemoHost: {'ON' if args.demo else 'OFF'}")
    if pulse_url:
        print(f"[launch] Pulse:    {pulse_url}")

    if args.foreground:
        return subprocess.call(cmd, cwd=str(PROTO_DIR))

    creationflags = 0
    if sys.platform == "win32":
        creationflags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    subprocess.Popen(
        cmd,
        cwd=str(PROTO_DIR),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=creationflags,
        close_fds=True,
    )
    print("[ok] Hakimi Desktop Pet started in background. Drag Hakimi out from Antigravity chat composer!")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)
