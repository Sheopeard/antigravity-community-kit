"""Prepare and package an upstream release without publishing anything."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile


RENDERER = "theme/dist/renderer.js"
MANIFEST = Path("fork-version.json")
VERSION_LINE = re.compile(rb"(?m)^const KIT_VERSION = '[0-9]+\.[0-9]+\.[0-9]+(?:-proxy\.[0-9]+)?';")
PLACEHOLDER = b"const KIT_VERSION = '0.0.0';"
UPSTREAM_TAG = r"v[0-9]+\.[0-9]+\.[0-9]+"
REVIEW_PATHS = (
    ".github",
    "scripts",
    "tests/test_release_install.py",
    "tests/test_release_sync.py",
    "tests/test_fork_release.mjs",
    "tests/test_custom_proxy_main.mjs",
)


def git(*args, check=True, env=None):
    return subprocess.run(["git", *args], check=check, stdout=subprocess.PIPE, env=env)


def git_text(*args):
    return git(*args).stdout.decode().strip()


def version_tuple(tag):
    if not re.fullmatch(UPSTREAM_TAG, tag):
        raise ValueError(f"Invalid upstream tag: {tag!r}")
    return tuple(map(int, tag[1:].split(".")))


def replace_version(content, version):
    replaced, count = VERSION_LINE.subn(b"const KIT_VERSION = '" + version + b"';", content)
    if count != 1:
        raise ValueError(f"Expected one KIT_VERSION in {RENDERER}, found {count}")
    return replaced


def resolve_renderer_version():
    """Allow only conflicts Git can resolve after normalizing the version assignment."""
    with tempfile.TemporaryDirectory(prefix="agy-renderer-merge-") as directory:
        paths = []
        for stage in (2, 1, 3):
            path = Path(directory) / f"stage-{stage}.js"
            data = git("show", f":{stage}:{RENDERER}").stdout
            path.write_bytes(replace_version(data, b"0.0.0"))
            paths.append(str(path))
        result = git("merge-file", "-p", *paths, check=False)
        if result.returncode:
            raise ValueError("Renderer has conflicts beyond KIT_VERSION")
        if PLACEHOLDER not in result.stdout:
            raise ValueError("Merged renderer lost KIT_VERSION")
        Path(RENDERER).write_bytes(result.stdout)
    git("add", "--", RENDERER)


def status(upstream_tag, commit):
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    published = manifest["upstream_tag"]
    if version_tuple(upstream_tag) < version_tuple(published):
        raise ValueError(f"Upstream returned older release {upstream_tag} than {published}")
    if upstream_tag != published:
        return "new"
    if commit != manifest["upstream_commit"]:
        raise ValueError(f"Upstream tag {upstream_tag} was moved after publication")
    if git("merge-base", "--is-ancestor", commit, "HEAD", check=False).returncode:
        raise ValueError(f"Published source {commit} is missing from main")
    return "current"


def prepare(upstream_tag, commit, verify_current):
    mode = status(upstream_tag, commit)
    if mode == "current":
        if not verify_current:
            raise ValueError(f"{upstream_tag} is already published")
        return git_text("rev-parse", "HEAD")

    head = git_text("rev-parse", "HEAD")
    merge_base = git_text("merge-base", head, commit)
    protected_changes = git_text("diff", "--name-only", merge_base, commit, "--", *REVIEW_PATHS)
    if protected_changes:
        raise ValueError(f"Review upstream changes to the release workflow or its tests:\n{protected_changes}")

    args = (
        "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "-c", "merge.conflictStyle=merge", "merge", "--no-ff", "--no-commit", commit,
    )
    merge = git(*args, check=False)
    if merge.returncode:
        conflicts = git("diff", "--name-only", "--diff-filter=U").stdout.decode().splitlines()
        if conflicts != [RENDERER]:
            raise ValueError("Merge needs review: " + (", ".join(conflicts) or merge.stdout.decode().strip()))
        resolve_renderer_version()

    path = Path(RENDERER)
    path.write_bytes(replace_version(path.read_bytes(), (upstream_tag[1:] + "-proxy.1").encode()))
    git("add", "--", RENDERER)
    tree = git_text("write-tree")
    if tree == git_text("rev-parse", "HEAD^{tree}") and merge_base == commit:
        return head

    # Validation and publication reconstruct the same commit independently.
    date = max(int(git_text("show", "-s", "--format=%ct", rev)) for rev in (head, commit))
    identity = {
        "GIT_AUTHOR_NAME": "github-actions[bot]",
        "GIT_AUTHOR_EMAIL": "41898282+github-actions[bot]@users.noreply.github.com",
        "GIT_AUTHOR_DATE": f"@{date} +0000",
        "GIT_COMMITTER_NAME": "github-actions[bot]",
        "GIT_COMMITTER_EMAIL": "41898282+github-actions[bot]@users.noreply.github.com",
        "GIT_COMMITTER_DATE": f"@{date} +0000",
    }
    parents = ["-p", head]
    if merge_base != commit:
        parents.extend(["-p", commit])
    return git(
        "commit-tree", tree, *parents, "-m", f"Merge upstream {upstream_tag} for {upstream_tag}-proxy.1",
        env={**os.environ, **identity},
    ).stdout.decode().strip()


def package(treeish, fork_tag, output):
    if not re.fullmatch(UPSTREAM_TAG + r"-proxy\.[0-9]+", fork_tag):
        raise ValueError(f"Invalid fork tag: {fork_tag!r}")
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"antigravity-community-kit-{fork_tag}.zip"
    git("archive", "--format=zip", f"--output={archive}", treeish, "--", ".", ":(exclude)fork-version.json")
    with ZipFile(archive) as contents:
        if contents.testzip() is not None:
            raise ValueError("Release archive failed CRC verification")
        expected_version = b"const KIT_VERSION = '" + fork_tag[1:].encode() + b"';"
        required = {
            RENDERER: (expected_version, b"COMPOSER_QUOTA_ARCS", b"Sheopeard/antigravity-community-kit"),
            "install.py": (b'Sheopeard/antigravity-community-kit', b'"sha256"'),
            "injector/custom-proxy-main.js": (b"configureDefaultSessionProxy", b"applyLanguageServerProxyEnv"),
            "injector/patch_asar_stable.py": (b"agy-theme-attach-v2", b"agy-proxy-ls-env-v1"),
            "plugins/gemini-pulse/sidecars/pulse/server.mjs": (b"buildTelemetrySignature", b"quota.pools"),
            "plugins/gemini-pulse/sidecars/pulse/telemetry.mjs": (b"pools: quota.pools",),
        }
        for name, markers in required.items():
            data = contents.read(name)
            if any(marker not in data for marker in markers):
                raise ValueError(f"Release archive failed content verification for {name}")
        for name in ("theme/dist/theme.css", "injector/custom-theme-main.js"):
            contents.getinfo(name)
        (output / "AI-Proxy-Sync.bat").write_bytes(contents.read("AI-Proxy-Sync.bat"))
    return hashlib.sha256(archive.read_bytes()).hexdigest()


def write_manifest(upstream_tag, commit, fork_tag, digest):
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise ValueError("A verified SHA-256 is required")
    data = {
        "version": fork_tag[1:],
        "tag": fork_tag,
        "title": f"上游 {upstream_tag} · 双窗口额度环与应用内代理",
        "upstream_tag": upstream_tag,
        "upstream_commit": commit,
        "sha256": digest,
        "channel": "stable",
    }
    MANIFEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    for name in ("status", "prepare"):
        command = commands.add_parser(name)
        command.add_argument("upstream_tag")
        command.add_argument("upstream_commit")
        if name == "prepare":
            command.add_argument("--verify-current", action="store_true")
    build = commands.add_parser("package")
    build.add_argument("treeish")
    build.add_argument("fork_tag")
    build.add_argument("output", type=Path)
    manifest = commands.add_parser("manifest")
    manifest.add_argument("upstream_tag")
    manifest.add_argument("upstream_commit")
    manifest.add_argument("fork_tag")
    manifest.add_argument("digest")

    args = parser.parse_args()
    if args.command == "status":
        print(status(args.upstream_tag, args.upstream_commit))
    elif args.command == "prepare":
        print(prepare(args.upstream_tag, args.upstream_commit, args.verify_current))
    elif args.command == "package":
        print(package(args.treeish, args.fork_tag, args.output))
    elif args.command == "manifest":
        write_manifest(args.upstream_tag, args.upstream_commit, args.fork_tag, args.digest)


if __name__ == "__main__":
    main()
