"""Check upstream merge decisions without touching the live repository or release."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SYNC = Path(__file__).resolve().parents[1] / "scripts/release_sync.py"
RENDERER = Path("theme/dist/renderer.js")
UPSTREAM_JS = """const KIT_VERSION = '3.0.0';
const KIT_REPO = 'yuhaojie217/antigravity-community-kit';
const upstreamFeature = 'original';
"""


class ReleaseSyncTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="agy-merge-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git("init", "-qb", "fork")
        self.git("config", "user.name", "Fixture")
        self.git("config", "user.email", "fixture@example.com")
        self.git("config", "core.autocrlf", "false")
        self.renderer = self.root / RENDERER
        self.renderer.parent.mkdir(parents=True)
        self.renderer.write_text(UPSTREAM_JS, encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-qm", "Upstream baseline")
        self.old_upstream = self.git("rev-parse", "HEAD")
        self.git("branch", "upstream")

        self.fork_js = UPSTREAM_JS.replace("'3.0.0'", "'3.0.0-proxy.1'").replace("yuhaojie217/", "Sheopeard/")
        self.renderer.write_text(self.fork_js, encoding="utf-8")
        (self.root / "fork-version.json").write_text(
            json.dumps({"upstream_tag": "v3.0.0", "upstream_commit": self.old_upstream}), encoding="utf-8"
        )
        self.git("add", ".")
        self.git("commit", "-qm", "Fork changes")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True, encoding="utf-8").strip()

    def sync(self, *args):
        return subprocess.run(
            [sys.executable, str(SYNC), *args], cwd=self.root, capture_output=True, text=True, encoding="utf-8",
        )

    def upstream(self, content, path=None):
        self.git("checkout", "-q", "upstream")
        self.renderer.write_text(content, encoding="utf-8")
        if path:
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("upstream changed release code", encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-qm", "New upstream release")
        commit = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "fork")
        return commit

    def test_current_is_skipped_and_moved_tag_is_rejected(self):
        result = self.sync("status", "v3.0.0", self.old_upstream)
        self.assertEqual(result.stdout.strip(), "current")
        result = self.sync("status", "v3.0.0", self.git("rev-parse", "HEAD"))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("was moved", result.stderr)

    def test_normalizes_a_version_conflict_and_prepares_a_repeatable_commit(self):
        updated = UPSTREAM_JS.replace("3.0.0", "3.1.0")
        updated += "\nconst newFeature = true;\n"
        upstream = self.upstream(updated)
        old_head = self.git("rev-parse", "HEAD")
        first = self.sync("prepare", "v3.1.0", upstream)
        self.assertEqual(first.returncode, 0, first.stderr)
        candidate = first.stdout.strip()
        self.assertEqual(self.git("show", "-s", "--format=%P", candidate), f"{old_head} {upstream}")
        generated = self.git("show", f"{candidate}:{RENDERER.as_posix()}")
        self.assertIn("'3.1.0-proxy.1'", generated)
        self.assertIn("'Sheopeard/antigravity-community-kit'", generated)
        self.assertIn("newFeature", generated)
        self.assertEqual(self.git("rev-parse", "HEAD"), old_head)
        self.git("merge", "--abort")
        second = self.sync("prepare", "v3.1.0", upstream)
        self.assertEqual(second.stdout.strip(), candidate, second.stderr)

    def test_substantive_renderer_conflict_requires_review(self):
        self.renderer.write_text(self.fork_js.replace("'original'", "'fork'"), encoding="utf-8")
        self.git("commit", "-qam", "Fork behavior")
        upstream = self.upstream(UPSTREAM_JS.replace("3.0.0", "3.1.0").replace("'original'", "'upstream'"))
        result = self.sync("prepare", "v3.1.0", upstream)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("conflicts beyond KIT_VERSION", result.stderr)

    def test_release_logic_changes_require_review(self):
        upstream = self.upstream(UPSTREAM_JS.replace("3.0.0", "3.1.0"), ".github/workflows/extra.yml")
        result = self.sync("prepare", "v3.1.0", upstream)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(".github/workflows/extra.yml", result.stderr)


if __name__ == "__main__":
    unittest.main()
