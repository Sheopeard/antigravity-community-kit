#!/usr/bin/env python3
"""Manage the optional Hakimi Four-State 3D Desktop Pet plugin (v3.3.1)."""

import argparse
import json
import pathlib
import shutil
import subprocess
import sys
import urllib.request

KIT_ROOT = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path.home()
CONFIG_JSON = HOME / '.gemini' / 'config' / 'config.json'
PLUGINS_DIR = HOME / '.gemini' / 'config' / 'plugins'
PET_DST = PLUGINS_DIR / 'hakimi-pet'
PET_SRC = KIT_ROOT / 'plugins' / 'hakimi-pet'
BRIDGE_FILE = HOME / '.gemini' / 'antigravity' / 'custom_theme' / 'pet_bridge.json'


def load_config() -> dict:
    if not CONFIG_JSON.exists():
        return {}
    try:
        data = json.loads(CONFIG_JSON.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_config(cfg: dict) -> None:
    CONFIG_JSON.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_JSON.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def check_bridge_alive() -> dict | None:
    if not BRIDGE_FILE.is_file():
        return None
    try:
        info = json.loads(BRIDGE_FILE.read_text(encoding='utf-8'))
        port = int(info.get('port', 0))
        if port < 1 or port > 65535:
            return None
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/healthz', timeout=1.0) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode('utf-8', 'replace'))
    except Exception:
        return None
    return None


def get_status() -> dict:
    cfg = load_config()
    plugins = cfg.get('plugins') if isinstance(cfg.get('plugins'), dict) else {}
    pet_cfg = plugins.get('hakimi-pet')
    if isinstance(pet_cfg, dict):
        enabled = bool(pet_cfg.get('enabled', False))
    else:
        enabled = bool(pet_cfg)
    installed = (PET_DST / 'plugin.json').is_file() and (PET_DST / 'assets' / 'model' / 'Hakimi.glb').is_file()
    bridge = check_bridge_alive()
    return {
        'installed': installed,
        'enabled_in_config': enabled,
        'plugin_dir': str(PET_DST),
        'bridge_live': bridge is not None,
        'bridge': bridge,
    }


def cmd_status() -> int:
    st = get_status()
    print('=== Hakimi 3D Desktop Pet Status ===')
    print(f"  Installed : {st['installed']} ({st['plugin_dir']})")
    print(f"  Enabled   : {st['enabled_in_config']} ({CONFIG_JSON})")
    if st['bridge_live'] and st['bridge']:
        b = st['bridge']
        print(f"  Bridge    : RUNNING (pid={b.get('pid')}, phase={b.get('phase')}, state={b.get('state')}, mode={b.get('renderMode')})")
    else:
        print('  Bridge    : not running (starts automatically when Antigravity runs with pet enabled)')
    return 0


def cmd_enable() -> int:
    if not (PET_DST / 'assets' / 'model' / 'Hakimi.glb').is_file():
        if not PET_SRC.is_dir():
            print(f'[error] Missing source plugin folder: {PET_SRC}', file=sys.stderr)
            return 1
        PLUGINS_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copytree(PET_SRC, PET_DST, dirs_exist_ok=True)
        print(f'[ok] Copied hakimi-pet plugin to {PET_DST}')
    cfg = load_config()
    plugins = cfg.setdefault('plugins', {})
    if not isinstance(plugins, dict):
        plugins = {}
        cfg['plugins'] = plugins
    plugins['hakimi-pet'] = {'enabled': True}
    save_config(cfg)
    print(f'[ok] Enabled hakimi-pet in {CONFIG_JSON}')
    print('[note] Fully close and reopen Antigravity for the desktop pet to load.')
    return 0


def cmd_disable() -> int:
    cfg = load_config()
    plugins = cfg.get('plugins')
    if isinstance(plugins, dict) and 'hakimi-pet' in plugins:
        plugins['hakimi-pet'] = {'enabled': False}
        save_config(cfg)
        print(f'[ok] Disabled hakimi-pet in {CONFIG_JSON} (themes remain active)')
    else:
        print('[ok] hakimi-pet is already disabled or not configured.')
    print('[note] Fully close and reopen Antigravity to unload the pet bridge.')
    return 0


def cmd_demo() -> int:
    launcher = PET_DST / 'start-hakimi-pet.py'
    if not launcher.is_file():
        launcher = PET_SRC / 'start-hakimi-pet.py'
    if not launcher.is_file():
        print('[error] start-hakimi-pet.py not found.', file=sys.stderr)
        return 1
    print(f'[run] Launching standalone 3D pet demo: {launcher} --demo')
    return subprocess.call([sys.executable, str(launcher), '--demo'], cwd=str(launcher.parent))


def interactive_menu() -> int:
    while True:
        print()
        cmd_status()
        print()
        print('Choose an action:')
        print('  [1] Enable Hakimi 3D Desktop Pet')
        print('  [2] Disable Hakimi 3D Desktop Pet (keep themes)')
        print('  [3] Launch Standalone Pet Demo (--demo)')
        print('  [4] Refresh Status')
        print('  [0] Exit')
        choice = input('Enter choice [0-4]: ').strip()
        if choice == '1':
            cmd_enable()
        elif choice == '2':
            cmd_disable()
        elif choice == '3':
            cmd_demo()
        elif choice == '4':
            continue
        elif choice == '0':
            return 0
        else:
            print('[warn] Invalid choice, please enter 0-4.')


def main() -> int:
    ap = argparse.ArgumentParser(description='Manage Hakimi Four-State 3D Desktop Pet plugin')
    group = ap.add_mutually_exclusive_group()
    group.add_argument('--status', action='store_true', help='Show current installation and bridge status')
    group.add_argument('--enable', action='store_true', help='Install/enable hakimi-pet in config.json')
    group.add_argument('--disable', action='store_true', help='Disable hakimi-pet in config.json (keeps themes)')
    group.add_argument('--demo', action='store_true', help='Launch standalone 3D pet demo window')
    args = ap.parse_args()

    if args.status:
        return cmd_status()
    if args.enable:
        return cmd_enable()
    if args.disable:
        return cmd_disable()
    if args.demo:
        return cmd_demo()
    return interactive_menu()


if __name__ == '__main__':
    raise SystemExit(main())
