#!/usr/bin/env python3
"""End-to-end verification of combined theme+i18n+proxy patcher on a backup copy of official app.asar."""

import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

KIT_ROOT = pathlib.Path(__file__).resolve().parent.parent
INJECTOR_DIR = KIT_ROOT / "injector"
PATCHER_PY = INJECTOR_DIR / "patch_asar_stable.py"
sys.path.insert(0, str(INJECTOR_DIR))
import patch_asar_stable as pas  # noqa: E402

OFFICIAL_INSTALL = pathlib.Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "antigravity"
OFFICIAL_ASAR = OFFICIAL_INSTALL / "resources" / "app.asar"
OFFICIAL_UNPACKED = OFFICIAL_INSTALL / "resources" / "app.asar.unpacked"
OFFICIAL_VERSION = OFFICIAL_INSTALL / "version"


def run_patcher(*args):
    return subprocess.run(
        [sys.executable, str(PATCHER_PY), *args],
        capture_output=True,
        text=True,
    )


def extract_file(asar_path, rel):
    raw, header, base = pas.read_asar(str(asar_path))
    files = dict(pas.iter_entries(header))
    e = files[rel]
    off = int(e["offset"])
    return raw[base + off : base + off + int(e["size"])].decode("utf-8")


def resolve_pristine_official_asar():
    assert OFFICIAL_ASAR.exists(), f"Missing official app.asar: {OFFICIAL_ASAR}"
    info = pas.inspect_asar(str(OFFICIAL_ASAR))
    if info["is_pristine"]:
        return OFFICIAL_ASAR
    state = pas.load_state()
    base = state.get("baseline_path")
    base_sha = state.get("official_sha256")
    if base and base_sha and pathlib.Path(base).exists() and pas.sha256_file(base) == base_sha:
        base_info = pas.inspect_asar(base)
        if base_info["is_pristine"]:
            return pathlib.Path(base)
    raise AssertionError(
        "Installed app.asar is already patched and no verified pristine baseline was found for testing"
    )


def main():
    source_official_asar = resolve_pristine_official_asar()
    official_sha = pas.sha256_file(str(source_official_asar))
    print(f"[info] official app.asar SHA-256 = {official_sha} (source={source_official_asar})")

    with tempfile.TemporaryDirectory(prefix="agy-asar-test-") as td:
        root = pathlib.Path(td)
        install_copy = root / "install"
        res_copy = install_copy / "resources"
        state_dir = root / "state"
        res_copy.mkdir(parents=True)
        shutil.copy2(OFFICIAL_VERSION, install_copy / "version")
        asar_copy = res_copy / "app.asar"
        shutil.copy2(source_official_asar, asar_copy)

        # Create directory junction to official app.asar.unpacked (read-only verification of all unpacked files)
        unpacked_link = res_copy / "app.asar.unpacked"
        mkj = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(unpacked_link), str(OFFICIAL_UNPACKED)],
            capture_output=True,
            text=True,
        )
        assert mkj.returncode == 0, f"mklink /J failed: {mkj.stderr}"

        try:
            # 1. --check on pristine copy
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--check")
            assert r.returncode == 0, r.stderr + r.stdout
            assert "pristine         : True" in r.stdout
            assert "compat issues    : 0" in r.stdout
            print("[PASS] 1. pristine --check verified")

            # 2. --ensure first combined patch
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--ensure")
            assert r.returncode == 0, r.stderr + r.stdout
            patched_sha = pas.sha256_file(str(asar_copy))
            assert patched_sha != official_sha
            pas.configure_paths(str(install_copy), str(state_dir))
            assert pas.verify(str(asar_copy)) == [], f"verify failed: {pas.verify(str(asar_copy))}"
            info = pas.inspect_asar(str(asar_copy))
            assert info["is_fully_patched"] is True
            assert info["unpacked"] == pas.inspect_asar(str(source_official_asar))["unpacked"] > 0

            # Verify JS syntax of every patched/added JS file with node --check
            js_dir = root / "js_check"
            js_dir.mkdir()
            for rel in (pas.UTILS_FILE, pas.MAIN_FILE, pas.LS_FILE, pas.THEME_FILE, pas.PROXY_FILE):
                code = extract_file(asar_copy, rel)
                f = js_dir / pathlib.Path(rel).name
                f.write_text(code, encoding="utf-8")
                chk = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True)
                assert chk.returncode == 0, f"node --check failed for {rel}: {chk.stderr}"

            # Verify ordering guarantees inside patched main.js & languageServer.js
            main_code = extract_file(asar_copy, pas.MAIN_FILE)
            when_ready_idx = main_code.index(".whenReady()")
            proxy_idx = main_code.index(pas.MARK_PROXY_SESSION)
            wizard_idx = main_code.index("maybeShowIdeInstallWizard")
            pac_idx = main_code.index("preconfigureWebviewPartitionProxies")
            start_ls_idx = main_code.index("startAndMonitorLanguageServer")
            create_win_idx = main_code.index("(0, utils_1.createWindow)(url, storageManager)")
            assert when_ready_idx < proxy_idx < wizard_idx < pac_idx < start_ls_idx < create_win_idx
            ls_code = extract_file(asar_copy, pas.LS_FILE)
            assert ls_code.index(pas.LS_ENV_MERGE_ANCHOR) < ls_code.index(pas.MARK_PROXY_LS) < ls_code.index(pas.LS_SPAWN_ANCHOR)
            print("[PASS] 2. combined patch + V8 Pickle/SHA-256 verify + node --check + hook ordering verified")

            # 3. Repeat --ensure (idempotency)
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--ensure")
            assert r.returncode == 0, r.stderr + r.stdout
            assert "already patched" in r.stdout
            assert pas.sha256_file(str(asar_copy)) == patched_sha
            print("[PASS] 3. repeat --ensure idempotent no-op verified")

            # 4. Force --apply (rebuild cleanly from official baseline without double-patching)
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--apply")
            assert r.returncode == 0, r.stderr + r.stdout
            assert pas.sha256_file(str(asar_copy)) == patched_sha
            assert extract_file(asar_copy, pas.MAIN_FILE).count(pas.MARK_PROXY_SESSION) == 1
            assert extract_file(asar_copy, pas.LS_FILE).count(pas.MARK_PROXY_LS) == 1
            assert extract_file(asar_copy, pas.UTILS_FILE).count(pas.MARK_ATTACH) == 1
            print("[PASS] 4. force --apply clean rebuild from baseline verified")

            # 5. --restore byte-exact official baseline
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--restore")
            assert r.returncode == 0, r.stderr + r.stdout
            assert pas.sha256_file(str(asar_copy)) == official_sha
            assert pas.inspect_asar(str(asar_copy))["is_pristine"] is True
            print("[PASS] 5. --restore exact SHA-256 match with official app.asar verified")

            # 6. Official upgrade simulation (new version 2.37.0)
            pkg = json.loads(extract_file(asar_copy, "package.json"))
            pkg["version"] = "2.37.0"
            upgraded_asar = root / "upgraded-2.37.0.asar"
            pas.apply_patches(str(asar_copy), {"package.json": json.dumps(pkg, indent=2) + "\n"}, str(upgraded_asar))
            shutil.copy2(upgraded_asar, asar_copy)
            upgraded_sha = pas.sha256_file(str(asar_copy))
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--ensure")
            assert r.returncode == 0, r.stderr + r.stdout
            assert f"version=2.37.0+{OFFICIAL_VERSION.read_text().strip()}" in r.stdout
            assert pas.inspect_asar(str(asar_copy))["is_fully_patched"] is True
            # Restore upgraded version returns exact upgraded_sha (never old 2.36.0!)
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--restore")
            assert r.returncode == 0, r.stderr + r.stdout
            assert pas.sha256_file(str(asar_copy)) == upgraded_sha
            print("[PASS] 6. official upgrade detection + re-patch + same-version restore verified")

            # 7. Incompatible version refusal before replacing
            shutil.copy2(source_official_asar, asar_copy)
            broken_main = extract_file(asar_copy, pas.MAIN_FILE).replace(pas.MAIN_PROXY_ANCHOR, "    // anchor removed\n", 1)
            broken_asar = root / "broken.asar"
            pas.apply_patches(str(asar_copy), {pas.MAIN_FILE: broken_main}, str(broken_asar))
            shutil.copy2(broken_asar, asar_copy)
            broken_sha = pas.sha256_file(str(asar_copy))
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir), "--ensure")
            assert r.returncode != 0, "expected refusal on incompatible anchor"
            assert "dist/main.js proxy anchor count=0" in (r.stderr + r.stdout)
            assert pas.sha256_file(str(asar_copy)) == broken_sha
            print("[PASS] 7. incompatible anchor refused before replacement verified")

            # 8. Corrupted baseline refusal on already-patched app.asar
            shutil.copy2(source_official_asar, asar_copy)
            state_dir2 = root / "state2"
            r = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir2), "--ensure")
            assert r.returncode == 0, r.stderr + r.stdout
            patched_sha2 = pas.sha256_file(str(asar_copy))
            st_data = json.loads((state_dir2 / "state.json").read_text(encoding="utf-8"))
            base_file = pathlib.Path(st_data["baseline_path"])
            base_file.write_bytes(base_file.read_bytes()[:-1] + b"\x00")
            r_apply = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir2), "--apply")
            assert r_apply.returncode != 0
            assert "SHA-256 mismatch" in (r_apply.stderr + r_apply.stdout)
            assert pas.sha256_file(str(asar_copy)) == patched_sha2
            r_restore = run_patcher("--install-dir", str(install_copy), "--state-dir", str(state_dir2), "--restore")
            assert r_restore.returncode != 0
            assert "hash mismatch" in (r_restore.stderr + r_restore.stdout)
            assert pas.sha256_file(str(asar_copy)) == patched_sha2
            print("[PASS] 8. corrupted baseline refused for both --apply and --restore verified")

            print("\nALL 8 BACKUP-COPY E2E TESTS PASSED!")
        finally:
            if unpacked_link.exists():
                subprocess.run(["cmd", "/c", "rmdir", str(unpacked_link)], capture_output=True)


if __name__ == "__main__":
    main()
