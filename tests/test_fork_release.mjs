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

test("composer renders independent quota halves and shows only the five-hour number", () => {
  function meter() {
    const number = { dataset: {} };
    const createArc = () => {
      const attributes = new Map();
      const fill = {
        getAttribute: (name) => attributes.get(name),
        setAttribute: (name, value) => attributes.set(name, value)
      };
      return { dataset: {}, querySelector: () => fill };
    };
    const fiveHour = createArc();
    const weekly = createArc();
    const children = {
      '.agy-quota-pct': number,
      '[data-window="5h"]': fiveHour,
      '[data-window="weekly"]': weekly
    };
    return { number, fiveHour, weekly, querySelector: (selector) => children[selector] };
  }
  const gemini = meter();
  const claude = meter();
  const labels = new Map();
  const button = {
    querySelector: (selector) => selector === '[data-family="gemini"]' ? gemini : claude,
    getAttribute: (name) => labels.get(name),
    setAttribute: (name, value) => labels.set(name, value)
  };
  const helpers = renderer.match(/const COMPOSER_QUOTA_METERS = \[[\s\S]*?\n(?=function fmtResetCompact)/)?.[0];
  assert.ok(helpers);
  const render = runInNewContext(helpers + "\nrenderComposerQuota", {
    document: { getElementById: () => button }
  });
  render({ pools: [
    { family: "gemini", window5h: { remainingPct: 64 }, windowWeekly: { remainingPct: 17 } },
    { family: "claude_gpt", window5h: { remainingPct: 37 }, windowWeekly: { remainingPct: 83 } }
  ] });
  assert.equal(gemini.number.textContent, "64%");
  assert.equal(claude.number.textContent, "37%");
  assert.equal(gemini.fiveHour.dataset.level, "good");
  assert.equal(gemini.weekly.dataset.level, "danger");
  assert.equal(claude.fiveHour.dataset.level, "warn");
  assert.equal(claude.weekly.dataset.level, "good");
  assert.match(claude.title, /83%/);
});
