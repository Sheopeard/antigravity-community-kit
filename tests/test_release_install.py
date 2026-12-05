"""Run the installer, patcher, and restore on a synthetic desktop installation."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def fixture_asar(patcher, path):
    files = {"files": {}}
    payload = bytearray()
    sources = {
        "package.json": '{"main":"dist/main.js","version":"2.38.0"}',
        "dist/utils.js": "function boot() {\n    registerWindowWebContents(win, hubContents);\n}\n",
        "dist/main.js": "async function preconfigureWebviewPartitionProxies() {\n    Object.assign(console, main_1.default.functions);\n}\n",
        "dist/languageServer.js": """function boot() {
        const env = { ...process.env, ...loginShellEnv };
        _lsProcess = (0, child_process_1.spawn)(spawnCmd, spawnArgs, {
            env,
        });
}
""",
    }
    for name, text in sources.items():
        folder, _, filename = name.rpartition("/")
        entries = files["files"]
        if folder:
            entries = entries.setdefault(folder, {"files": {}})["files"]
        data = text.encode()
        entries[filename] = {
            "size": len(data), "offset": str(len(payload)), "integrity": patcher.integrity_of(data),
        }
        payload.extend(data)
    files["files"]["dist"]["files"]["native.bin"] = {"size": 3, "unpacked": True}
    native = path.parent / "app.asar.unpacked/dist/native.bin"
    native.parent.mkdir(parents=True)
    native.write_bytes(b"agy")
    path.write_bytes(patcher.serialize_pickle_header(json.dumps(files).encode()) + payload)
    return native


def run_check(kit):
    spec = importlib.util.spec_from_file_location("release_patcher", kit / "injector/patch_asar_stable.py")
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)

    with tempfile.TemporaryDirectory(prefix="agy-release-fixture-") as temp:
        root = Path(temp)
        home = root / "home"
        proxy = home / ".gemini/antigravity/proxy-config.json"
        proxy.parent.mkdir(parents=True)
        proxy_bytes = b'{"schemaVersion":1,"proxyUrl":"http://127.0.0.1:8765","enabled":true}'
        proxy.write_bytes(proxy_bytes)

        install = root / "antigravity"
        asar = install / "resources/app.asar"
        native = fixture_asar(patcher, asar)
        (install / "version").write_text("44.9.1\n", encoding="utf-8")
        original_asar = asar.read_bytes()
        env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home)}
        base_args = ["--install-dir", str(install), "--state-dir", str(root / "state")]

        def run(file, *args):
            subprocess.run([sys.executable, str(file), *args], cwd=kit, env=env, check=True)

        run(kit / "install.py", "--no-pet", "--skip-shortcuts", *base_args)
        patcher.configure_paths(str(install), str(root / "state"))
        assert patcher.inspect_asar(str(asar))["is_fully_patched"]
        assert patcher.verify(str(asar)) == []
        assert native.read_bytes() == b"agy"
        assert proxy.read_bytes() == proxy_bytes
        theme = home / ".gemini/antigravity/custom_theme"
        assert (theme / "app/renderer.js").read_bytes() == (kit / "theme/dist/renderer.js").read_bytes()
        assert (theme / "updater.py").read_bytes() == (kit / "install.py").read_bytes()
        for file in ("server.mjs", "telemetry.mjs"):
            relative = Path("plugins/gemini-pulse/sidecars/pulse") / file
            assert (home / ".gemini/config" / relative).read_bytes() == (kit / relative).read_bytes()
        run(theme / "injector/patch_asar_stable.py", "--ensure", *base_args)
        run(kit / "uninstall.py", "--keep-assets", *base_args)
        assert asar.read_bytes() == original_asar
        assert proxy.read_bytes() == proxy_bytes


if __name__ == "__main__":
    run_check(Path(sys.argv[1]).resolve())
