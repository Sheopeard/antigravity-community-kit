import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { buildTelemetrySignature } from "../plugins/gemini-pulse/sidecars/pulse/server.mjs";

const renderer = readFileSync(new URL("../theme/dist/renderer.js", import.meta.url), "utf8");

test("fork renderer checks fork releases, including its own packaging revisions", () => {
  assert.match(renderer, /const KIT_REPO = 'Sheopeard\/antigravity-community-kit'/);
  assert.match(renderer, /\/main\/fork-version\.json/);
  const versionFn = renderer.match(/function compareSemver\(a, b\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(versionFn);
  const compare = runInNewContext(versionFn + "\ncompareSemver");
  assert.ok(compare("v3.0.0-proxy.2", "3.0.0-proxy.1") > 0);
  assert.ok(compare("v3.1.0-proxy.1", "3.0.0-proxy.9") > 0);
  assert.equal(compare("v3.0.0-proxy.1", "3.0.0-proxy.1"), 0);
  assert.match(renderer, /id = 'agy-composer-quota'/);
  assert.match(renderer, /renderComposerQuotaArc\(meter, '5h', fiveHour\)/);
  assert.match(renderer, /renderComposerQuotaArc\(meter, 'weekly', weekly\)/);
});

test("compact telemetry emits changes to both quota pools, even within the same rounded percent", () => {
  const payload = {
    quota: {
      stale: false,
      pools: [
        { key: "gemini", family: "gemini", window5h: { remainingPct: 60, remainingFraction: 0.6 } },
        { key: "claude_gpt", family: "claude_gpt", windowWeekly: { remainingPct: 50, remainingFraction: 0.5 } }
      ]
    }
  };
  payload.quota.activePool = payload.quota.pools[0];
  const original = buildTelemetrySignature(payload, true);
  payload.quota.pools[1].windowWeekly.remainingFraction = 0.501;
  assert.notEqual(buildTelemetrySignature(payload, true), original);
});
