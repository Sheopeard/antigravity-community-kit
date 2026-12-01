#!/usr/bin/env python3
"""Precisely patch Antigravity's app.asar without touching unrelated bytes.

Combined patch profile (Community Kit v2.1.0 + In-App Proxy v1):
  * Theme / localization / telemetry hook in dist/utils.js + dist/custom-theme-main.js
  * Default session proxy hook in dist/main.js (before window creation, preserving
    official independent <webview> BeyondCorp PAC configuration)
  * Native Windows language server proxy env hook in dist/languageServer.js
    (after loginShellEnv merge, right before spawn)
  * Zero-dependency proxy helper module dist/custom-proxy-main.js reading an
    external editable config at ~/.gemini/antigravity/proxy-config.json

Safety features:
  * Auto-detects Windows Antigravity install directory (or accepts --install-dir / ANTIGRAVITY_INSTALL_DIR).
  * Auto-detects official upgrades, checks full anchor compatibility before modifying
    anything, and archives each version's pristine baseline under baselines/.
  * Strict SHA-256 and V8 Pickle verification before atomic same-volume replacement,
    preserving all unpacked entries in app.asar.unpacked.
  * Refuses to overwrite when Antigravity.exe in the target install dir is running,
    when anchors are incompatible, or when an already-patched app.asar lacks a
    verified same-version pristine official baseline.
  * Safe same-version --restore with pre- and post-restore SHA-256 verification.

Usage:
  python patch_asar_stable.py --check
  python patch_asar_stable.py --ensure
  python patch_asar_stable.py --apply
  python patch_asar_stable.py --restore
"""

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import time

BUNDLE = os.path.dirname(os.path.abspath(__file__))
MAIN_JS_SRC = os.path.join(BUNDLE, "custom-theme-main.js")
PROXY_JS_SRC = os.path.join(BUNDLE, "custom-proxy-main.js")

CUSTOM_HOME = os.path.join(os.path.expanduser("~"), ".gemini", "antigravity", "custom_theme")
BASELINES_DIR = os.path.join(CUSTOM_HOME, "baselines")
STATE_FILE = os.path.join(BASELINES_DIR, "state.json")
LOCK_FILE = os.path.join(BASELINES_DIR, "patch.lock")

THEME_FILE = "dist/custom-theme-main.js"
PROXY_FILE = "dist/custom-proxy-main.js"
UTILS_FILE = "dist/utils.js"
MAIN_FILE = "dist/main.js"
LS_FILE = "dist/languageServer.js"
PRELOAD_FILE = "dist/preload.js"

MARK_ATTACH = "agy-theme-attach-v2"
MARK_PROXY_SESSION = "agy-proxy-session-v1"
MARK_PROXY_LS = "agy-proxy-ls-env-v1"
PATCHER_VERSION = 4
PATCH_PROFILE = "community-kit-v2.1.0+in-app-proxy-v1"

EXPECTED_PACKAGE_MAIN = "dist/main.js"

UTILS_ANCHOR = "    registerWindowWebContents(win, hubContents);\n"
UTILS_SNIPPET = f"""    // [{MARK_ATTACH}] mount theme+localization; must run before loadURL()
    try {{
        require('./custom-theme-main').attach(hubContents);
    }} catch (error) {{
        console.error('[agy-theme] attach error:', error && error.message);
    }}
"""

MAIN_PROXY_ANCHOR = "    Object.assign(console, main_1.default.functions);\n"
MAIN_PAC_GUARD = "preconfigureWebviewPartitionProxies"
MAIN_PROXY_SNIPPET = f"""    // [{MARK_PROXY_SESSION}] configure defaultSession proxy before creating windows (preserves webview PAC)
    try {{
        await require('./custom-proxy-main').configureDefaultSessionProxy(electron_1.session.defaultSession);
    }} catch (error) {{
        console.error('[agy-proxy] defaultSession error:', error && error.message);
    }}
"""

LS_ENV_MERGE_ANCHOR = "        const env = { ...process.env, ...loginShellEnv };\n"
LS_SPAWN_ANCHOR = "        _lsProcess = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {\n"
LS_PROXY_SNIPPET = f"""        // [{MARK_PROXY_LS}] set proxy env for native Windows language server after shell env merge
        try {{
            if (!wsl && process.platform === 'win32') {{
                require('./custom-proxy-main').applyLanguageServerProxyEnv(env);
            }}
        }} catch (error) {{
            console.error('[agy-proxy] languageServer env error:', error && error.message);
        }}
"""

STALE_ATTACH = (
    "    try { require('./custom-theme-main').attach(hubContents); } "
    "catch (e) { console.error('[custom-theme] attach error:', e); }\n"
)
RETIRED_PRELOAD_MARK = "contextBridge.exposeInMainWorld('customTheme'"


def detect_install_dir(explicit=None):
    if explicit:
        return os.path.abspath(explicit)
    env_dir = os.environ.get("ANTIGRAVITY_INSTALL_DIR", "").strip()
    if env_dir and os.path.isdir(env_dir):
        return os.path.abspath(env_dir)
    candidates = []
    local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    candidates.append(os.path.join(local_app, "Programs", "antigravity"))
    candidates.append(os.path.join(local_app, "Programs", "Antigravity"))
    prog_files = os.environ.get("ProgramFiles")
    if prog_files:
        candidates.append(os.path.join(prog_files, "Antigravity"))
    for c in candidates:
        if os.path.exists(os.path.join(c, "resources", "app.asar")):
            return c
    return candidates[0]


INSTALL_DIR = detect_install_dir()
RES = os.path.join(INSTALL_DIR, "resources")
ASAR = os.path.join(RES, "app.asar")
VERSION_FILE = os.path.join(INSTALL_DIR, "version")


def configure_paths(explicit_install=None, explicit_state_dir=None):
    global INSTALL_DIR, RES, ASAR, VERSION_FILE, BASELINES_DIR, STATE_FILE, LOCK_FILE
    INSTALL_DIR = detect_install_dir(explicit_install)
    RES = os.path.join(INSTALL_DIR, "resources")
    ASAR = os.path.join(RES, "app.asar")
    VERSION_FILE = os.path.join(INSTALL_DIR, "version")

    state_root = explicit_state_dir or os.environ.get("ANTIGRAVITY_PATCH_STATE_DIR", "").strip()
    if state_root:
        BASELINES_DIR = os.path.abspath(state_root)
    else:
        BASELINES_DIR = os.path.join(CUSTOM_HOME, "baselines")
    STATE_FILE = os.path.join(BASELINES_DIR, "state.json")
    LOCK_FILE = os.path.join(BASELINES_DIR, "patch.lock")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(1048576)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def read_asar_package_meta(path):
    try:
        raw, header, base = read_asar(path)
        files = dict(iter_entries(header))
        entry = files.get("package.json")
        if not entry or entry.get("unpacked"):
            return {}
        off = int(entry["offset"])
        pkg = json.loads(raw[base + off : base + off + entry["size"]].decode("utf-8", "replace"))
        return pkg if isinstance(pkg, dict) else {}
    except Exception:
        return {}


def read_asar_app_version(path):
    pkg = read_asar_package_meta(path)
    v = str(pkg.get("version") or "").strip()
    return v or None


def read_version(asar_path=None):
    shell_ver = "unknown"
    if os.path.exists(VERSION_FILE):
        with open(VERSION_FILE, "r", encoding="utf-8", errors="replace") as fh:
            v = fh.read().strip()
            if v:
                shell_ver = v
    app_ver = read_asar_app_version(asar_path or ASAR)
    return f"{app_ver}+{shell_ver}" if app_ver else shell_ver


def load_state():
    if not os.path.exists(STATE_FILE):
        return {}
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {}


def save_state(state):
    os.makedirs(BASELINES_DIR, exist_ok=True)
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2, ensure_ascii=False)
    os.replace(tmp, STATE_FILE)


def find_running_antigravity_pids(target_install_dir=None):
    """Return PIDs of running Antigravity.exe UI/main/renderer processes belonging
    to target_install_dir (ignoring standalone sidecar workers launched via --import=).
    If executable path cannot be inspected for a process, treat it conservatively as matching."""
    if sys.platform != "win32":
        return []
    target_exe = os.path.normcase(os.path.abspath(os.path.join(target_install_dir or INSTALL_DIR, "Antigravity.exe")))
    try:
        ps_cmd = (
            "Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | "
            "Where-Object { $_.CommandLine -notlike '*--import=*' } | "
            "Select-Object ProcessId, ExecutablePath | ConvertTo-Json -Compress"
        )
        out = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).decode("utf-8", "replace").strip()
        if not out:
            return []
        data = json.loads(out)
        rows = data if isinstance(data, list) else [data]
        matched = []
        for row in rows:
            pid = row.get("ProcessId")
            exe = row.get("ExecutablePath")
            if not exe:
                if pid is not None:
                    matched.append(int(pid))
                continue
            if os.path.normcase(os.path.abspath(str(exe))) == target_exe:
                matched.append(int(pid))
        return matched
    except Exception:
        try:
            out = subprocess.check_output(
                ["tasklist", "/FI", "IMAGENAME eq Antigravity.exe", "/NH"],
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            ).decode("mbcs", "replace")
            if "Antigravity.exe" in out:
                return [-1]
            return []
        except Exception:
            return []


def antigravity_running(target_install_dir=None):
    return bool(find_running_antigravity_pids(target_install_dir))


def acquire_lock(timeout_s=5.0):
    os.makedirs(BASELINES_DIR, exist_ok=True)
    deadline = time.time() + timeout_s
    while True:
        try:
            fd = os.open(LOCK_FILE, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode("ascii"))
            os.close(fd)
            return
        except FileExistsError:
            try:
                age = time.time() - os.path.getmtime(LOCK_FILE)
                if age > 30:
                    os.remove(LOCK_FILE)
                    continue
            except OSError:
                pass
            if time.time() >= deadline:
                raise SystemExit("another patch_asar_stable process holds the lock")
            time.sleep(0.1)


def release_lock():
    try:
        os.remove(LOCK_FILE)
    except OSError:
        pass


# ---------------------------------------------------------------- asar format


def read_asar(path):
    with open(path, "rb") as fh:
        raw = fh.read()
    if len(raw) < 16:
        raise ValueError("asar file too small (<16 bytes)")
    header_size = struct.unpack("<I", raw[4:8])[0]
    json_size = struct.unpack("<I", raw[12:16])[0]
    if 16 + json_size > len(raw) or 8 + header_size > len(raw):
        raise ValueError("asar header sizes exceed file length")
    header = json.loads(raw[16 : 16 + json_size].decode("utf-8"))
    base = 8 + header_size
    return raw, header, base


def iter_entries(header):
    out = []

    def walk(node, prefix):
        for name, value in node.get("files", {}).items():
            full = f"{prefix}/{name}" if prefix else name
            if "files" in value:
                walk(value, full)
            else:
                out.append((full, value))

    walk(header, "")
    return out


def integrity_of(blob):
    digest = hashlib.sha256(blob).hexdigest()
    return {
        "algorithm": "SHA256",
        "hash": digest,
        "blockSize": 4194304,
        "blocks": [digest],
    }


def serialize_pickle_header(json_bytes):
    json_len = len(json_bytes)
    inner = ((4 + json_len) + 3) & ~3
    outer = ((4 + inner) + 3) & ~3
    buf = bytearray()
    buf += struct.pack("<I", 4)
    buf += struct.pack("<I", outer)
    buf += struct.pack("<I", inner)
    buf += struct.pack("<I", json_len)
    buf += json_bytes
    buf += b"\x00" * (8 + outer - len(buf))
    return bytes(buf)


def verify(path, check_unpacked=True):
    try:
        raw, header, base = read_asar(path)
    except Exception as exc:
        return [f"failed to parse asar header: {exc}"]
    entries = iter_entries(header)
    problems = []

    h0 = struct.unpack("<I", raw[0:4])[0]
    h1 = struct.unpack("<I", raw[4:8])[0]
    h2 = struct.unpack("<I", raw[8:12])[0]
    h3 = struct.unpack("<I", raw[12:16])[0]
    exp_inner = ((4 + h3) + 3) & ~3
    exp_outer = ((4 + exp_inner) + 3) & ~3
    if h0 != 4:
        problems.append(f"header[0] should be 4, got {h0}")
    if h2 != exp_inner:
        problems.append(f"header[2] {h2} != expected inner {exp_inner}")
    if h1 != exp_outer:
        problems.append(f"header[1] {h1} != expected outer {exp_outer}")
    if base != 8 + h1:
        problems.append(f"base {base} != 8 + header size {8 + h1}")
    if base % 4 != 0:
        problems.append(f"base {base} is not 4-byte aligned")
    if raw[16 + h3 : base].strip(b"\x00"):
        problems.append("non-zero padding after JSON header")

    cursor = 0
    for rel, entry in entries:
        if entry.get("unpacked"):
            continue
        off = int(entry["offset"])
        size = int(entry["size"])
        blob = raw[base + off : base + off + size]
        if len(blob) != size:
            problems.append(f"{rel}: short read")
            continue
        declared = (entry.get("integrity") or {}).get("hash")
        if declared and hashlib.sha256(blob).hexdigest() != declared:
            problems.append(f"{rel}: integrity mismatch")
        cursor = max(cursor, off + size)
    if base + cursor != len(raw):
        problems.append(f"trailing mismatch: {base + cursor} vs {len(raw)}")

    if check_unpacked:
        for rel, entry in entries:
            if entry.get("unpacked"):
                disk = os.path.join(RES, "app.asar.unpacked", rel.replace("/", os.sep))
                if not os.path.exists(disk):
                    problems.append(f"{rel}: unpacked file missing on disk")
    return problems


def inspect_asar(path):
    raw, header, base = read_asar(path)
    files = dict(iter_entries(header))

    def text_of(rel):
        entry = files.get(rel)
        if not entry or entry.get("unpacked"):
            return ""
        off = int(entry["offset"])
        return raw[base + off : base + off + entry["size"]].decode("utf-8", "replace")

    pkg_text = text_of("package.json")
    try:
        pkg = json.loads(pkg_text) if pkg_text else {}
    except Exception:
        pkg = {}

    utils = text_of(UTILS_FILE)
    main_js = text_of(MAIN_FILE)
    ls_js = text_of(LS_FILE)
    preload = text_of(PRELOAD_FILE)

    ls_merge_idx = ls_js.find(LS_ENV_MERGE_ANCHOR)
    ls_spawn_idx = ls_js.find(LS_SPAWN_ANCHOR)

    has_v2 = MARK_ATTACH in utils
    has_stale_v1 = ".attach(hubContents); } catch (e) { console.error('[custom-theme]" in utils
    has_theme_main = THEME_FILE in files
    has_proxy_session = MARK_PROXY_SESSION in main_js
    has_proxy_ls = MARK_PROXY_LS in ls_js
    has_proxy_main = PROXY_FILE in files

    has_any_patch = any(
        (has_v2, has_stale_v1, has_theme_main, has_proxy_session, has_proxy_ls, has_proxy_main)
    )
    is_fully_patched = all(
        (has_v2, has_theme_main, has_proxy_session, has_proxy_ls, has_proxy_main)
    ) and not has_stale_v1

    return {
        "size": len(raw),
        "entries": len(files),
        "unpacked": sum(1 for _, e in files.items() if e.get("unpacked")),
        "package_version": str(pkg.get("version") or ""),
        "package_main": str(pkg.get("main") or ""),
        "has_v2": has_v2,
        "has_stale_v1": has_stale_v1,
        "has_legacy_bridge": RETIRED_PRELOAD_MARK in preload,
        "has_theme_main": has_theme_main,
        "has_proxy_session": has_proxy_session,
        "has_proxy_ls": has_proxy_ls,
        "has_proxy_main": has_proxy_main,
        "has_any_patch": has_any_patch,
        "is_pristine": not has_any_patch,
        "is_fully_patched": is_fully_patched,
        "anchor_count": utils.count(UTILS_ANCHOR),
        "main_proxy_anchor_count": main_js.count(MAIN_PROXY_ANCHOR),
        "main_has_pac_guard": MAIN_PAC_GUARD in main_js,
        "ls_env_merge_anchor_count": ls_js.count(LS_ENV_MERGE_ANCHOR),
        "ls_spawn_anchor_count": ls_js.count(LS_SPAWN_ANCHOR),
        "ls_merge_before_spawn": (ls_merge_idx >= 0 and ls_spawn_idx > ls_merge_idx),
    }


def check_baseline_compatibility(info, version):
    reasons = []
    if info["package_main"] != EXPECTED_PACKAGE_MAIN:
        reasons.append(
            f"package.json main={info['package_main']!r} (expected {EXPECTED_PACKAGE_MAIN!r}) in version {version}"
        )
    if info["anchor_count"] != 1:
        reasons.append(
            f"{UTILS_FILE} anchor count={info['anchor_count']} (expected 1) in version {version}"
        )
    if info["main_proxy_anchor_count"] != 1:
        reasons.append(
            f"{MAIN_FILE} proxy anchor count={info['main_proxy_anchor_count']} (expected 1) in version {version}"
        )
    if not info["main_has_pac_guard"]:
        reasons.append(
            f"{MAIN_FILE} missing expected WebView PAC initializer ({MAIN_PAC_GUARD}) in version {version}"
        )
    if info["ls_env_merge_anchor_count"] != 1:
        reasons.append(
            f"{LS_FILE} shell-env merge anchor count={info['ls_env_merge_anchor_count']} (expected 1) in version {version}"
        )
    if info["ls_spawn_anchor_count"] != 1:
        reasons.append(
            f"{LS_FILE} spawn anchor count={info['ls_spawn_anchor_count']} (expected 1) in version {version}"
        )
    elif info["ls_env_merge_anchor_count"] == 1 and not info["ls_merge_before_spawn"]:
        reasons.append(
            f"{LS_FILE} shell-env merge anchor does not appear before spawn anchor in version {version}"
        )
    return reasons


def build_patches(baseline_path, version):
    with open(MAIN_JS_SRC, "r", encoding="utf-8") as fh:
        theme_main = fh.read()
    with open(PROXY_JS_SRC, "r", encoding="utf-8") as fh:
        proxy_main = fh.read()

    raw, header, base = read_asar(baseline_path)
    files = dict(iter_entries(header))

    def read_required(rel):
        entry = files.get(rel)
        if not entry or entry.get("unpacked"):
            raise SystemExit(f"incompatible baseline: missing or unpacked {rel}")
        off = int(entry["offset"])
        return raw[base + off : base + off + entry["size"]].decode("utf-8")

    # 1. dist/utils.js (community theme + localization hook)
    utils = read_required(UTILS_FILE)
    utils = utils.replace(STALE_ATTACH, "")
    utils = utils.replace(
        "    try { require('./custom-theme-main').attach(hubContents); }"
        " catch (e) { console.error('[custom-theme] attach error:', e); }",
        "",
    )
    if MARK_ATTACH not in utils:
        cnt = utils.count(UTILS_ANCHOR)
        if cnt != 1:
            raise SystemExit(f"{UTILS_FILE} anchor count={cnt} (expected 1) in {version}; refusing to patch")
        utils = utils.replace(UTILS_ANCHOR, UTILS_ANCHOR + UTILS_SNIPPET, 1)

    # 2. dist/main.js (defaultSession proxy before window creation; preserves WebView PAC)
    main_js = read_required(MAIN_FILE)
    if MAIN_PAC_GUARD not in main_js:
        raise SystemExit(f"{MAIN_FILE} missing {MAIN_PAC_GUARD} in {version}; refusing to patch")
    if MARK_PROXY_SESSION not in main_js:
        cnt = main_js.count(MAIN_PROXY_ANCHOR)
        if cnt != 1:
            raise SystemExit(f"{MAIN_FILE} proxy anchor count={cnt} (expected 1) in {version}; refusing to patch")
        main_js = main_js.replace(MAIN_PROXY_ANCHOR, MAIN_PROXY_ANCHOR + MAIN_PROXY_SNIPPET, 1)

    # 3. dist/languageServer.js (Windows native language server proxy env after shell env merge)
    ls_js = read_required(LS_FILE)
    if MARK_PROXY_LS not in ls_js:
        merge_cnt = ls_js.count(LS_ENV_MERGE_ANCHOR)
        spawn_cnt = ls_js.count(LS_SPAWN_ANCHOR)
        if merge_cnt != 1 or spawn_cnt != 1:
            raise SystemExit(
                f"{LS_FILE} anchors incompatible (env_merge={merge_cnt}, spawn={spawn_cnt}) in {version}; refusing to patch"
            )
        if ls_js.find(LS_ENV_MERGE_ANCHOR) >= ls_js.find(LS_SPAWN_ANCHOR):
            raise SystemExit(f"{LS_FILE} env_merge does not precede spawn in {version}; refusing to patch")
        ls_js = ls_js.replace(LS_SPAWN_ANCHOR, LS_PROXY_SNIPPET + LS_SPAWN_ANCHOR, 1)

    return {
        THEME_FILE: theme_main,
        PROXY_FILE: proxy_main,
        UTILS_FILE: utils,
        MAIN_FILE: main_js,
        LS_FILE: ls_js,
    }


def apply_patches(baseline_path, patches, out_path):
    raw, header, base = read_asar(baseline_path)
    entries = iter_entries(header)
    blobs = {}
    for rel, entry in entries:
        if entry.get("unpacked"):
            continue
        off = int(entry["offset"])
        blobs[rel] = raw[base + off : base + off + entry["size"]]

    order = [rel for rel, entry in entries if not entry.get("unpacked")]

    for rel, text in patches.items():
        blob = text.encode("utf-8")
        if rel in blobs:
            blobs[rel] = blob
            continue
        order.append(rel)
        blobs[rel] = blob
        parts = rel.split("/")
        node = header
        for part in parts[:-1]:
            node = node["files"].setdefault(part, {"files": {}})
        node["files"][parts[-1]] = {"size": len(blob)}

    cursor = 0
    by_rel = dict(entries)
    for rel in order:
        blob = blobs[rel]
        entry = by_rel.get(rel)
        if entry is None:
            parts = rel.split("/")
            node = header
            for part in parts[:-1]:
                node = node["files"][part]
            entry = node["files"][parts[-1]]
        entry["size"] = len(blob)
        entry["offset"] = str(cursor)
        entry["integrity"] = integrity_of(blob)
        entry.pop("unpacked", None)
        cursor += len(blob)

    json_bytes = json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    pickle_header = serialize_pickle_header(json_bytes)

    with open(out_path, "wb") as fh:
        fh.write(pickle_header)
        for rel in order:
            fh.write(blobs[rel])


def fast_is_current(state, version):
    if not state or state.get("patcher_version") != PATCHER_VERSION:
        return False
    if state.get("patch_profile") != PATCH_PROFILE:
        return False
    if state.get("version") != version:
        return False
    if not os.path.exists(ASAR) or not os.path.exists(MAIN_JS_SRC) or not os.path.exists(PROXY_JS_SRC):
        return False
    st = os.stat(ASAR)
    mst = os.stat(MAIN_JS_SRC)
    pst = os.stat(PROXY_JS_SRC)
    return (
        st.st_size == state.get("patched_size")
        and st.st_mtime_ns == state.get("patched_mtime_ns")
        and mst.st_mtime_ns == state.get("main_js_mtime_ns")
        and pst.st_mtime_ns == state.get("proxy_js_mtime_ns")
    )


def baseline_path_for(version, official_sha):
    safe_ver = "".join(c if c.isalnum() or c in ".-_" else "_" for c in version)
    return os.path.join(BASELINES_DIR, f"app_{safe_ver}_{official_sha[:12]}.asar.orig")


def prune_old_baselines(keep_path):
    if not os.path.exists(BASELINES_DIR):
        return
    files = []
    for name in os.listdir(BASELINES_DIR):
        if name.endswith(".asar.orig"):
            full = os.path.join(BASELINES_DIR, name)
            if os.path.abspath(full) != os.path.abspath(keep_path):
                files.append((os.path.getmtime(full), full))
    files.sort(reverse=True)
    for _, old in files[2:]:
        try:
            os.remove(old)
        except OSError:
            pass


def report_state():
    if not os.path.exists(ASAR):
        raise SystemExit(f"app.asar not found: {ASAR} (pass --install-dir <path>)")
    version = read_version()
    info = inspect_asar(ASAR)
    state = load_state()
    baseline_path = state.get("baseline_path")
    baseline_sha = state.get("official_sha256")
    baseline_ok = bool(
        state.get("version") == version
        and baseline_path
        and baseline_sha
        and os.path.exists(baseline_path)
        and sha256_file(baseline_path) == baseline_sha
    )
    compat_issues = check_baseline_compatibility(info, version)
    running_pids = find_running_antigravity_pids()
    print(f"profile          : {PATCH_PROFILE} (patcher_version={PATCHER_VERSION})")
    print(f"version          : {version}")
    print(f"package main     : {info['package_main']}")
    print(f"app.asar         : {ASAR}")
    print(f"size             : {info['size']}")
    print(f"entries          : {info['entries']}  (unpacked flags: {info['unpacked']})")
    print(f"pristine         : {info['is_pristine']}")
    print(f"fully patched    : {info['is_fully_patched']}")
    print(f"attach hook v2   : {info['has_v2']}  (utils anchor={info['anchor_count']})")
    print(f"theme main blob  : {info['has_theme_main']}")
    print(f"proxy session v1 : {info['has_proxy_session']}  (main anchor={info['main_proxy_anchor_count']}, pac_guard={info['main_has_pac_guard']})")
    print(f"proxy ls env v1  : {info['has_proxy_ls']}  (merge={info['ls_env_merge_anchor_count']}, spawn={info['ls_spawn_anchor_count']}, ordered={info['ls_merge_before_spawn']})")
    print(f"proxy main blob  : {info['has_proxy_main']}")
    print(f"compat issues    : {len(compat_issues)}")
    for issue in compat_issues:
        print(f"  - {issue}")
    print(f"same-ver baseline: {baseline_ok} ({baseline_path or 'none'})")
    print(f"running pids     : {running_pids or 'none'}")
    print(f"state dir        : {BASELINES_DIR}")
    print(f"assets           : {os.path.join(CUSTOM_HOME, 'app')}")


def ensure_or_apply(force_apply=False):
    if not os.path.exists(ASAR):
        raise SystemExit(f"app.asar missing: {ASAR} (pass --install-dir <path>)")
    if not os.path.exists(MAIN_JS_SRC):
        raise SystemExit(f"custom-theme-main.js missing: {MAIN_JS_SRC}")
    if not os.path.exists(PROXY_JS_SRC):
        raise SystemExit(f"custom-proxy-main.js missing: {PROXY_JS_SRC}")

    version = read_version()
    state = load_state()

    if not force_apply and fast_is_current(state, version):
        print(f"[ensure] already patched and current (version={version}, profile={PATCH_PROFILE})")
        return 0

    acquire_lock()
    try:
        state = load_state()
        cur_sha = sha256_file(ASAR)
        main_sha = sha256_file(MAIN_JS_SRC)
        proxy_sha = sha256_file(PROXY_JS_SRC)
        info = inspect_asar(ASAR)

        baseline_path = None
        official_sha = None

        if info["is_pristine"]:
            probs = verify(ASAR)
            if probs:
                raise SystemExit(
                    f"current unpatched app.asar failed integrity check (refusing to patch): {probs[0]}"
                )
            compat_issues = check_baseline_compatibility(info, version)
            if compat_issues:
                raise SystemExit(
                    "incompatible Antigravity app.asar detected (refusing to patch):\n  - "
                    + "\n  - ".join(compat_issues)
                )
            official_sha = cur_sha
            baseline_path = baseline_path_for(version, official_sha)
            os.makedirs(BASELINES_DIR, exist_ok=True)
            if not os.path.exists(baseline_path) or sha256_file(baseline_path) != official_sha:
                tmp_base = baseline_path + ".tmp"
                shutil.copyfile(ASAR, tmp_base)
                os.replace(tmp_base, baseline_path)
            prune_old_baselines(baseline_path)
        else:
            if (
                not force_apply
                and info["is_fully_patched"]
                and state.get("version") == version
                and state.get("patched_sha256") == cur_sha
                and state.get("main_js_sha256") == main_sha
                and state.get("proxy_js_sha256") == proxy_sha
                and state.get("patcher_version") == PATCHER_VERSION
                and state.get("patch_profile") == PATCH_PROFILE
            ):
                st = os.stat(ASAR)
                mst = os.stat(MAIN_JS_SRC)
                pst = os.stat(PROXY_JS_SRC)
                state["patched_size"] = st.st_size
                state["patched_mtime_ns"] = st.st_mtime_ns
                state["main_js_mtime_ns"] = mst.st_mtime_ns
                state["proxy_js_mtime_ns"] = pst.st_mtime_ns
                save_state(state)
                print(f"[ensure] already patched (hash verified, version={version}, profile={PATCH_PROFILE})")
                return 0

            cand_base = state.get("baseline_path")
            cand_sha = state.get("official_sha256")
            if state.get("version") != version:
                raise SystemExit(
                    f"app.asar already contains patch markers, but stored baseline version "
                    f"({state.get('version')!r}) does not match current version ({version!r}); refusing to overwrite"
                )
            if not cand_base or not cand_sha or not os.path.exists(cand_base):
                raise SystemExit(
                    f"app.asar already contains patch markers, but same-version official baseline is missing "
                    f"for {version}; refusing to overwrite"
                )
            actual_base_sha = sha256_file(cand_base)
            if actual_base_sha != cand_sha:
                raise SystemExit(
                    f"stored same-version official baseline SHA-256 mismatch for {version} "
                    f"(expected {cand_sha[:12]}, got {actual_base_sha[:12]}); refusing to overwrite"
                )
            base_probs = verify(cand_base)
            if base_probs:
                raise SystemExit(
                    f"stored official baseline failed integrity verification: {base_probs[0]}; refusing to overwrite"
                )
            base_info = inspect_asar(cand_base)
            if not base_info["is_pristine"]:
                raise SystemExit(
                    "stored official baseline is not pristine (contains patch markers); refusing to overwrite"
                )
            compat_issues = check_baseline_compatibility(base_info, version)
            if compat_issues:
                raise SystemExit(
                    "stored official baseline failed compatibility check (refusing to patch):\n  - "
                    + "\n  - ".join(compat_issues)
                )
            baseline_path = cand_base
            official_sha = cand_sha

        tmp_out = os.path.join(RES, f".app.asar.theme-tmp.{os.getpid()}")
        try:
            patches = build_patches(baseline_path, version)
            apply_patches(baseline_path, patches, tmp_out)
            probs = verify(tmp_out)
            if probs:
                raise SystemExit(f"candidate verification failed: {probs[0]}")
            cand_info = inspect_asar(tmp_out)
            if not cand_info["is_fully_patched"]:
                raise SystemExit("candidate post-patch inspection failed: not all theme+proxy markers are present")

            running_pids = find_running_antigravity_pids()
            if running_pids:
                pid_str = ", ".join(str(p) for p in running_pids if p > 0) or "unknown"
                raise SystemExit(
                    f"Antigravity.exe is running in {INSTALL_DIR} (PID: {pid_str}); "
                    "please exit Antigravity normally before replacing app.asar"
                )

            if read_version() != version or sha256_file(ASAR) != cur_sha:
                raise SystemExit("app.asar changed concurrently during patching; aborting safely")

            last_err = None
            for _ in range(15):
                try:
                    os.replace(tmp_out, ASAR)
                    last_err = None
                    break
                except PermissionError as exc:
                    last_err = exc
                    time.sleep(0.2)
            if last_err is not None:
                raise last_err
        finally:
            if os.path.exists(tmp_out):
                try:
                    os.remove(tmp_out)
                except OSError:
                    pass

        patched_sha = sha256_file(ASAR)
        st = os.stat(ASAR)
        mst = os.stat(MAIN_JS_SRC)
        pst = os.stat(PROXY_JS_SRC)
        save_state(
            {
                "patcher_version": PATCHER_VERSION,
                "patch_profile": PATCH_PROFILE,
                "version": version,
                "official_sha256": official_sha,
                "patched_sha256": patched_sha,
                "main_js_sha256": main_sha,
                "proxy_js_sha256": proxy_sha,
                "baseline_path": baseline_path,
                "patched_size": st.st_size,
                "patched_mtime_ns": st.st_mtime_ns,
                "main_js_mtime_ns": mst.st_mtime_ns,
                "proxy_js_mtime_ns": pst.st_mtime_ns,
                "updated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            }
        )
        print(f"patched and deployed app.asar (version={version}, profile={PATCH_PROFILE})")
        report_state()
        return 0
    finally:
        release_lock()


def restore_official():
    if not os.path.exists(ASAR):
        raise SystemExit(f"app.asar missing: {ASAR} (pass --install-dir <path>)")
    version = read_version()
    state = load_state()
    base = state.get("baseline_path")
    base_sha = state.get("official_sha256")
    if state.get("version") != version:
        raise SystemExit(
            f"no same-version official baseline found for {version} "
            f"(stored baseline version is {state.get('version')!r}); refusing to restore"
        )
    if not base or not os.path.exists(base):
        raise SystemExit(f"official baseline file missing for {version}: {base!r}; refusing to restore")
    if not base_sha:
        raise SystemExit(f"stored baseline metadata missing official_sha256 for {version}; refusing to restore")
    actual_sha = sha256_file(base)
    if actual_sha != base_sha:
        raise SystemExit(
            f"stored baseline hash mismatch (expected {base_sha[:12]}, got {actual_sha[:12]}); refusing to restore"
        )
    probs = verify(base)
    if probs:
        raise SystemExit(f"stored baseline failed integrity verification: {probs[0]}; refusing to restore")
    base_info = inspect_asar(base)
    if not base_info["is_pristine"]:
        raise SystemExit("stored baseline is not pristine (contains patch markers); refusing to restore")

    running_pids = find_running_antigravity_pids()
    if running_pids:
        pid_str = ", ".join(str(p) for p in running_pids if p > 0) or "unknown"
        raise SystemExit(
            f"Antigravity.exe is running in {INSTALL_DIR} (PID: {pid_str}); "
            "please exit Antigravity normally before restoring app.asar"
        )

    acquire_lock()
    try:
        tmp_out = os.path.join(RES, f".app.asar.restore-tmp.{os.getpid()}")
        try:
            shutil.copyfile(base, tmp_out)
            os.replace(tmp_out, ASAR)
        finally:
            if os.path.exists(tmp_out):
                try:
                    os.remove(tmp_out)
                except OSError:
                    pass
        restored_sha = sha256_file(ASAR)
        if restored_sha != base_sha:
            raise SystemExit(f"post-restore SHA-256 mismatch (expected {base_sha[:12]}, got {restored_sha[:12]})")
    finally:
        release_lock()
    print(f"restored official app.asar for version {version} from {base} (sha256={base_sha[:12]})")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Lossless Antigravity app.asar theme/i18n + in-app proxy injector")
    ap.add_argument("--install-dir", help="Antigravity install directory (default: auto-detect)")
    ap.add_argument("--state-dir", help="Baselines/state directory override (for backup-copy testing)")
    ap.add_argument("--apply", action="store_true", help="Force re-patch same version from official baseline")
    ap.add_argument("--ensure", action="store_true", help="Patch only if missing or updated")
    ap.add_argument("--restore", action="store_true", help="Restore official app.asar baseline")
    ap.add_argument("--check", action="store_true", help="Inspect current patch state")
    args = ap.parse_args()

    configure_paths(args.install_dir, args.state_dir)

    if args.check or not (args.apply or args.ensure or args.restore):
        report_state()
        return 0
    if args.restore:
        return restore_official()
    return ensure_or_apply(force_apply=args.apply)


if __name__ == "__main__":
    sys.exit(main())
