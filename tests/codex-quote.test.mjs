import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO = path.resolve(import.meta.dirname, '..');
const DIST_JS = path.join(REPO, 'theme', 'dist', 'renderer.js');
const DIST_CSS = path.join(REPO, 'theme', 'dist', 'theme.css');

test('v2.1.4 renderer & css ship codexQuote and mediaModalFix safeguards', () => {
  const js = fs.readFileSync(DIST_JS, 'utf8');
  const css = fs.readFileSync(DIST_CSS, 'utf8');

  assert.match(js, /const KIT_VERSION = '2\.1\.4';/);
  assert.match(js, /codexQuote:\s*true/);
  assert.match(js, /mediaModalFix:\s*true/);
  assert.match(js, /window\.__AGY_CODEX_QUOTE__/);
  assert.match(js, /data-agy-media-fix/);
  assert.match(js, /data-agy-codex-quote/);
  assert.match(js, /selection-btw-button/);

  assert.match(css, /html:not\(\[data-agy-media-fix="off"\]\)\s+\[data-testid="media-modal-header"\]/);
  assert.match(js, /ensureCodexQuoteStyle/);
  assert.match(js, /#agy-cq-bar/);
  assert.match(js, /#agy-cq-sel-pop/);
  assert.match(js, /#agy-cq-note-pop/);
  assert.match(js, /#agy-cq-card/);
  assert.match(js, /#agy-cq-sent-pop/);
});

test('formatCodexQuotePrompt formats pure quotes and annotated quotes cleanly', () => {
  const js = fs.readFileSync(DIST_JS, 'utf8');
  const m = js.match(/function formatCodexQuotePrompt\([\s\S]*?\n\}/);
  assert.ok(m, 'formatCodexQuotePrompt should exist in dist/renderer.js');
  const fn = vm.runInNewContext('(' + m[0] + ')');

  const withUser = fn(
    [
      { id: 1, quote: 'first quoted line', note: 'adjust spacing' },
      { id: 2, quote: 'second quoted line', note: '' },
    ],
    true,
  );
  assert.equal(
    withUser,
    '[引用注释]\n1. 引用：“first quoted line”\n   批注：adjust spacing\n2. 引用：“second quoted line”\n\n[补充说明]\n',
  );

  const withoutUser = fn([{ id: 1, quote: 'only quote', note: '' }], false);
  assert.equal(withoutUser, '[引用注释]\n1. 引用：“only quote”\n');

  assert.equal(fn([], true), '');
});

test('parseSentCodexQuoteText separates annotations from main user message cleanly', () => {
  const js = fs.readFileSync(DIST_JS, 'utf8');
  const m = js.match(/function parseSentCodexQuoteText\([\s\S]*?\n\}/);
  assert.ok(m, 'parseSentCodexQuoteText should exist in dist/renderer.js');
  const parseFn = vm.runInNewContext('(' + m[0] + ')');

  const res = parseFn(
    '[引用注释]\n1. 引用：“hello\nworld”\n   批注：tighten spacing\n2. 引用：“second snippet”\n\n[补充说明]\n111',
  );
  assert.ok(res);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].quote, 'hello\nworld');
  assert.equal(res.items[0].note, 'tighten spacing');
  assert.equal(res.items[1].quote, 'second snippet');
  assert.equal(res.items[1].note, '');
  assert.equal(res.mainText, '111');

  assert.equal(parseFn('plain message without marker'), null);
});
