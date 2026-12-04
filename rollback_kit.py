#!/usr/bin/env python3
"""一键回滚 Antigravity 主题包 (Community Kit) 到官方原始状态。

用法（在任意终端）：
    python rollback_kit.py                 # 预览，不改任何东西
    python rollback_kit.py --yes           # 真正执行

做三件事：
  1. app.asar 还原成同版本官方原文件（优先用 SAFE_COPIES 里的安全副本）
  2. 从 config.json 移除 gemini-pulse / theme-canvas，并删除插件目录
  3. 删除 custom_theme 下的 app 与 injector 注入资产

永远不做：
  - 不删 baselines / SAFE_COPIES（官方 asar 备份，是你最后的保险）
  - 不碰 Antigravity 本体、账号、聊天记录
  - 不在校验失败时强行写入

重装回主题包：到 antigravity-community-kit 目录执行 python install.py
"""

import argparse
import hashlib
import json
import os
import pathlib
import shutil
import sys
import time

HOME = pathlib.Path.home()
KIT_HOME = HOME / ".gemini" / "antigravity" / "custom_theme"
BASELINE_DIR = KIT_HOME / "baselines"
SAFE_DIR = BASELINE_DIR / "SAFE_COPIES"
STATE_FILE = BASELINE_DIR / "state.json"
APP_DIR = KIT_HOME / "app"
INJECTOR_DIR = KIT_HOME / "injector"
CONFIG_JSON = HOME / ".gemini" / "config" / "config.json"
PLUGINS_DIR = HOME / ".gemini" / "config" / "plugins"
PLUGIN_NAMES = ("gemini-pulse", "theme-canvas")

INSTALL_CANDIDATES = [
    pathlib.Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "antigravity",
    pathlib.Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Antigravity",
    pathlib.Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Antigravity",
]


def log(m=""):
    print(m)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1048576), b""):
            h.update(chunk)
    return h.hexdigest()


def find_asar():
    for base in INSTALL_CANDIDATES:
        if not base or not str(base):
            continue
        p = base / "resources" / "app.asar"
        if p.exists():
            return p
    return None


def antigravity_running():
    if sys.platform != "win32":
        return False
    import subprocess
    try:
        out = subprocess.check_output(
            ["tasklist", "/FI", "IMAGENAME eq Antigravity.exe", "/NH"],
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).decode("mbcs", "replace")
        return "Antigravity.exe" in out
    except Exception:
        return False


def load_state():
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def pick_baseline():
    """返回 (路径, 期望 sha) 或 (None, None)。优先 SAFE_COPIES。"""
    state = load_state()
    expect = state.get("official_sha256")

    candidates = []
    if SAFE_DIR.exists():
        candidates += sorted(SAFE_DIR.glob("app.asar.official-*"), key=lambda p: p.stat().st_mtime, reverse=True)
    bp = state.get("baseline_path")
    if bp:
        candidates.append(pathlib.Path(bp))
    if BASELINE_DIR.exists():
        candidates += sorted(BASELINE_DIR.glob("*.asar.orig"), key=lambda p: p.stat().st_mtime, reverse=True)

    for c in candidates:
        try:
            if not c.exists():
                continue
            digest = sha256(c)
            if expect and digest != expect:
                # 与记录的官方哈希不符：只接受以 .orig 命名且长度合理的旧版本备份
                log(f"[asar] 跳过不符哈希的备份 {c.name}（{digest[:12]}）")
                continue
            return c, (expect or digest)
        except Exception:
            continue
    return None, None


def step_asar(dry, override=None):
    asar = find_asar()
    if not asar:
        log("[asar] 找不到 app.asar，跳过该步")
        return True

    if override:
        base = pathlib.Path(override)
        if not base.exists():
            log(f"[asar] 指定的备份不存在：{base}")
            return False
        expect = sha256(base)
    else:
        base, expect = pick_baseline()

    version = load_state().get("version", "?")

    if not base:
        log(f"[asar] 没有可用的官方备份（版本 {version}）。")
        log("       最省事的办法：用 Antigravity 安装器重装同版本，界面自然回到原版。")
        log("       或先用 --asar <备份路径> 手动指定。")
        return False

    if antigravity_running():
        log("[asar] Antigravity 正在运行 —— 请完全退出后重跑")
        return False

    log(f"[asar] 还原 app.asar -> 官方 v{version}")
    log(f"       来源: {base}")
    log(f"       目标: {asar}")
    log(f"       来源 sha256: {expect[:24]}…")
    if dry:
        return True

    # 先把当前（已注入）版本另存，便于事后追查
    backup_cur = BASELINE_DIR / f"app.asar.patched-before-rollback-{time.strftime('%Y%m%d-%H%M%S')}"
    try:
        shutil.copy2(asar, backup_cur)
        log(f"[asar] 当前注入版已另存 {backup_cur.name}")
    except Exception as exc:
        log(f"[asar] 另存当前版本失败（继续）：{exc}")

    tmp = asar.with_name(f".app.asar.rollback-tmp{os.getpid()}")
    try:
        shutil.copyfile(base, tmp)
        os.replace(tmp, asar)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass

    got = sha256(asar)
    if expect and got != expect:
        log(f"[asar] !! 写入后哈希不符（{got[:12]}），请立即重装 Antigravity")
        return False
    log(f"[asar] 完成，当前 sha={got[:16]}")
    return True


def step_plugins(dry):
    if not CONFIG_JSON.exists():
        log("[plugins] 没有 config.json，跳过")
        return True
    try:
        cfg = json.loads(CONFIG_JSON.read_text(encoding="utf-8"))
    except Exception as exc:
        log(f"[plugins] config.json 解析失败（{exc}），为保护配置跳过该步")
        return False

    plugins = cfg.get("plugins", {}) or {}
    hit = [n for n in PLUGIN_NAMES if n in plugins]
    dirs = [PLUGINS_DIR / n for n in PLUGIN_NAMES if (PLUGINS_DIR / n).exists()]

    log(f"[plugins] config.json 移除条目：{', '.join(hit) if hit else '（无）'}")
    for d in dirs:
        log(f"[plugins] 删除目录：{d}")

    if dry:
        return True

    if hit:
        bak = CONFIG_JSON.with_name(f"config.json.before-rollback-{time.strftime('%Y%m%d-%H%M%S')}.bak")
        shutil.copy2(CONFIG_JSON, bak)
        log(f"[plugins] config.json 已备份 -> {bak.name}")
        for n in hit:
            plugins.pop(n, None)
        sidecars = cfg.get("sidecars", {}) or {}
        for key in list(sidecars.keys()):
            if key.split("/")[0] in PLUGIN_NAMES:
                sidecars.pop(key, None)
        CONFIG_JSON.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        log("[plugins] config.json 已更新")

    for d in dirs:
        try:
            shutil.rmtree(d)
            log(f"[plugins] 已删除 {d.name}")
        except Exception as exc:
            log(f"[plugins] 删除失败 {d}：{exc}")
    return True


def step_assets(dry):
    for t in (APP_DIR, INJECTOR_DIR):
        if t.exists():
            log(f"[assets] 删除 {t}")
        else:
            log(f"[assets] 不存在，跳过 {t}")
    log(f"[assets] 保留 {BASELINE_DIR}（官方 asar 备份与安全副本，不会删）")
    if dry:
        return True
    for t in (APP_DIR, INJECTOR_DIR):
        if t.exists():
            try:
                shutil.rmtree(t)
                log(f"[assets] 已删除 {t.name}")
            except Exception as exc:
                log(f"[assets] 删除失败 {t}：{exc}")
    return True


def main():
    ap = argparse.ArgumentParser(description="一键回滚 Antigravity 主题包到官方状态")
    ap.add_argument("--yes", action="store_true", help="真正执行（默认仅预览）")
    ap.add_argument("--asar", help="手动指定官方 app.asar 备份路径")
    ap.add_argument("--only-asar", action="store_true", help="只还原 app.asar，不动插件与资产")
    ap.add_argument("--only-assets", action="store_true", help="只清插件与注入资产，不动 app.asar")
    args = ap.parse_args()
    dry = not args.yes

    log("=" * 60)
    log(" 预览模式 —— 不会改动任何文件" if dry else " 正在回滚，请勿关闭")
    log("=" * 60)

    ok = True
    if not args.only_assets:
        ok = step_asar(dry, args.asar) and ok
    if not args.only_asar:
        ok = step_plugins(dry) and ok
        ok = step_assets(dry) and ok

    log("")
    if not ok:
        log("部分步骤未完成 —— 按上面的提示处理后重跑。")
        return 1
    if dry:
        log("预览结束，未改动任何东西。确认无误后加 --yes 执行。")
    else:
        log("回滚完成。重新启动 Antigravity 即回到官方原版界面。")
        log("想装回来：到 antigravity-community-kit 目录执行 python install.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
