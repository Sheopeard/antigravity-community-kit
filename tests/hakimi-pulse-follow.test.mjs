import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import {
  buildFullTelemetryPayload,
  isValidConversationId,
  listConversations,
  normalizeConvParam,
  resetTelemetryCaches
} from "../plugins/gemini-pulse/sidecars/pulse/telemetry.mjs";
import {
  buildTelemetrySignature,
  createPulseServer
} from "../plugins/gemini-pulse/sidecars/pulse/server.mjs";

const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TESTS_DIR, "..");
const TEMPLATE_PATH = join(REPO_ROOT, "theme", "renderer.template.js");
const DIST_PATH = join(REPO_ROOT, "theme", "dist", "renderer.js");
const UI_HTML_PATH = join(REPO_ROOT, "plugins", "gemini-pulse", "sidecars", "pulse", "ui.html");

// ---------------- Minimal DOM & Browser Harness for Renderer + ui.html ----------------

class FakeClassList {
  constructor(owner) {
    this._owner = owner;
    this._set = new Set();
  }
  _syncFromAttr(str) {
    this._set = new Set(String(str || "").split(/\s+/).filter(Boolean));
  }
  _syncToAttr() {
    this._owner._attrs.set("class", [...this._set].join(" "));
  }
  add(...names) {
    for (const n of names) if (n) this._set.add(n);
    this._syncToAttr();
  }
  remove(...names) {
    for (const n of names) this._set.delete(n);
    this._syncToAttr();
  }
  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) { this._set.delete(name); this._syncToAttr(); return false; }
      this._set.add(name); this._syncToAttr(); return true;
    }
    if (force) this._set.add(name);
    else this._set.delete(name);
    this._syncToAttr();
    return Boolean(force);
  }
  contains(name) {
    return this._set.has(name);
  }
}

class FakeStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(k, v) {
    this._props.set(String(k), String(v));
  }
  getPropertyValue(k) {
    return this._props.get(String(k)) || "";
  }
}

function matchesSimpleSelector(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  const trimmed = sel.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;

  // Handle simple compound selectors: tag, #id, .class, [attr], [attr="val"], [attr*="val"]
  let rest = trimmed;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  const tokenRx = /(#[a-zA-Z0-9_-]+)|(\.[a-zA-Z0-9_-]+)|(\[([^\]=*]+)(?:(\*?)=["']?([^\]"']*)["']?)?\])/g;
  let consumed = 0;
  let m;
  while ((m = tokenRx.exec(rest)) !== null) {
    if (m.index !== consumed) return false;
    consumed = tokenRx.lastIndex;
    if (m[1]) {
      if (el.id !== m[1].slice(1)) return false;
    } else if (m[2]) {
      if (!el.classList.contains(m[2].slice(1))) return false;
    } else if (m[3]) {
      const attrName = m[4];
      const op = m[5];
      const expected = m[6];
      const actual = el.getAttribute(attrName);
      if (expected === undefined) {
        if (actual === null) return false;
      } else if (op === "*") {
        if (actual === null || !String(actual).includes(expected)) return false;
      } else {
        if (actual !== expected) return false;
      }
    }
  }
  return consumed === rest.length;
}

function matchesSingleChain(el, selector) {
  const parts = selector.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSimpleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchesSimpleSelector(cur, parts[i])) {
        found = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function matchesSelectorList(el, selectorList) {
  const groups = String(selectorList || "").split(",");
  for (const g of groups) {
    if (matchesSingleChain(el, g)) return true;
  }
  return false;
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName || "DIV").toUpperCase();
    this.ownerDocument = ownerDocument;
    this._attrs = new Map();
    this.classList = new FakeClassList(this);
    this.style = new FakeStyle();
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this._textContent = "";
    this._innerHTML = "";
    this._listeners = new Map();
    this._rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    this._computed = { display: "block", visibility: "visible", opacity: "1", pointerEvents: "auto", position: "static", overflowY: "visible" };
    this.hidden = false;
    this.disabled = false;
    this.inert = false;
    this.tabIndex = -1;
    this.value = "";
    this.src = "";
    this.contentWindow = null;
    this.offsetWidth = 0;
    this.offsetHeight = 0;
  }
  get id() { return this._attrs.get("id") || ""; }
  set id(v) { this.setAttribute("id", v); }
  get className() { return this._attrs.get("class") || ""; }
  set className(v) {
    this._attrs.set("class", String(v || ""));
    this.classList._syncFromAttr(v);
  }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
  }
  get nextElementSibling() { return this.nextSibling; }
  get previousElementSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx > 0 ? this.parentElement.children[idx - 1] : null;
  }
  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this._textContent = String(v ?? "");
    this.children = [];
  }
  get innerText() { return this.textContent; }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(html) {
    this._innerHTML = String(html || "");
    this.children = [];
    // Parse simple option tags for <select> and child elements with id/class for UI tests
    const optRx = /<option\s+value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
    let om;
    while ((om = optRx.exec(this._innerHTML)) !== null) {
      const opt = new FakeElement("option", this.ownerDocument);
      opt.value = om[1];
      opt.textContent = om[2];
      this.appendChild(opt);
    }
    const idRx = /<(button|div|span|iframe|svg|circle|aside)\b([^>]*)>/gi;
    let im;
    while ((im = idRx.exec(this._innerHTML)) !== null) {
      const attrs = im[2] || "";
      const idM = attrs.match(/\bid="([^"]+)"/);
      const clsM = attrs.match(/\bclass="([^"]+)"/);
      if (idM || clsM) {
        const child = new FakeElement(im[1], this.ownerDocument);
        if (idM) child.id = idM[1];
        if (clsM) child.className = clsM[1];
        this.appendChild(child);
      }
    }
  }
  get options() {
    return this.children.filter((c) => c.tagName === "OPTION");
  }
  setAttribute(k, v) {
    const key = String(k);
    const val = String(v);
    this._attrs.set(key, val);
    if (key === "class") this.classList._syncFromAttr(val);
    if (key.startsWith("data-")) {
      const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = val;
    }
    if (key === "src") this.src = val;
  }
  getAttribute(k) {
    const key = String(k);
    return this._attrs.has(key) ? this._attrs.get(key) : null;
  }
  hasAttribute(k) { return this._attrs.has(String(k)); }
  removeAttribute(k) {
    const key = String(k);
    this._attrs.delete(key);
    if (key === "src") this.src = "";
  }
  appendChild(child) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  insertBefore(newNode, refNode) {
    if (newNode.parentElement) newNode.remove();
    newNode.parentElement = this;
    const idx = this.children.indexOf(refNode);
    if (idx < 0) this.children.push(newNode);
    else this.children.splice(idx, 0, newNode);
    return newNode;
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (matchesSelectorList(cur, sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (matchesSelectorList(ch, sel)) out.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  dispatchEvent(ev) {
    const list = this._listeners.get(ev.type) || [];
    for (const fn of list) fn(ev);
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  setRect(r) {
    const right = r.right !== undefined ? r.right : r.left + r.width;
    const bottom = r.bottom !== undefined ? r.bottom : r.top + r.height;
    this._rect = { left: r.left, top: r.top, width: r.width, height: r.height, right, bottom };
  }
  getBoundingClientRect() {
    return { ...this._rect };
  }
}

function createFakeBrowserEnv({ url = "http://127.0.0.1:41234/conversation/11111111-1111-4111-8111-111111111111", reducedMotion = false, innerWidth = 1280, innerHeight = 800 } = {}) {
  const parsedUrl = new URL(url);
  const locationObj = {
    href: parsedUrl.href,
    origin: parsedUrl.origin,
    pathname: parsedUrl.pathname,
    search: parsedUrl.search,
    hash: parsedUrl.hash
  };

  const docListeners = new Map();
  const winListeners = new Map();
  const timers = new Set();
  const intervals = new Set();
  const eventSources = [];
  const postedToParent = [];

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    contains(el) { return doc.documentElement.contains(el); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of docListeners.get(ev.type) || []) fn(ev);
    }
  };
  doc.documentElement = new FakeElement("html", doc);
  doc.head = new FakeElement("head", doc);
  doc.body = new FakeElement("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  class FakeEventSource {
    constructor(esUrl) {
      this.url = esUrl;
      this.closed = false;
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      eventSources.push(this);
    }
    close() {
      this.closed = true;
    }
    emitData(obj) {
      if (this.closed) return;
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
  }

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  }

  class FakeResizeObserver {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  }

  const storage = new Map();
  const win = {
    document: doc,
    location: locationObj,
    innerWidth,
    innerHeight,
    Element: FakeElement,
    EventSource: FakeEventSource,
    MutationObserver: FakeMutationObserver,
    ResizeObserver: FakeResizeObserver,
    URL,
    URLSearchParams,
    Image: class FakeImage { constructor() { this.src = ""; } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    matchMedia: (q) => ({ matches: q.includes("prefers-reduced-motion") ? reducedMotion : false }),
    getComputedStyle: (el) => ({
      display: el._computed.display,
      visibility: el._computed.visibility,
      opacity: el._computed.opacity,
      pointerEvents: el._computed.pointerEvents,
      position: el._computed.position,
      overflowY: el._computed.overflowY
    }),
    history: {
      pushState(_state, _title, nextUrl) {
        const u = new URL(nextUrl, locationObj.href);
        locationObj.href = u.href;
        locationObj.pathname = u.pathname;
        locationObj.search = u.search;
        locationObj.hash = u.hash;
      },
      replaceState(_state, _title, nextUrl) {
        const u = new URL(nextUrl, locationObj.href);
        locationObj.href = u.href;
        locationObj.pathname = u.pathname;
        locationObj.search = u.search;
        locationObj.hash = u.hash;
      }
    },
    performance: { now: () => Date.now() },
    requestAnimationFrame: (cb) => {
      const id = setTimeout(() => cb(Date.now()), 0);
      timers.add(id);
      return id;
    },
    cancelAnimationFrame: (id) => {
      timers.delete(id);
      clearTimeout(id);
    },
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
      timers.add(id);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
      clearTimeout(id);
    },
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      intervals.add(id);
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id);
      clearInterval(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of winListeners.get(ev.type) || []) fn(ev);
    },
    fetch: async () => ({ json: async () => ({}) }),
    parent: null,
    postMessage(data, origin) {
      for (const fn of winListeners.get("message") || []) {
        fn({ data, origin: origin || locationObj.origin, source: win });
      }
    }
  };
  win.window = win;
  win.parent = win;

  function cleanup() {
    for (const id of timers) clearTimeout(id);
    for (const id of intervals) clearInterval(id);
    timers.clear();
    intervals.clear();
  }

  return {
    win,
    doc,
    locationObj,
    docListeners,
    winListeners,
    eventSources,
    postedToParent,
    cleanup
  };
}

function runRendererScript(scriptPath, env, telemetryPort = 43210) {
  let code = readFileSync(scriptPath, "utf8");
  if (scriptPath === TEMPLATE_PATH) {
    code = code
      .replace("__HAKIMI_POSES__", JSON.stringify({ idle: "data:image/png;base64,AA==", laptop1: "data:image/png;base64,AA==", laptop2: "data:image/png;base64,AA==", write1: "data:image/png;base64,AA==", write2: "data:image/png;base64,AA==", done: "data:image/png;base64,AA==", sleepy: "data:image/png;base64,AA==" }))
      .replace("__AGY_THEMES__", "{}");
  }
  const wrapped = `(function(window, document, localStorage, location, EventSource, MutationObserver, ResizeObserver, Image, URL, URLSearchParams, Element, AGY_PHRASES, AGY_TELEMETRY_PORT, AGY_SAVED_PREFS) {\n${code}\n})`;
  const fn = vm.runInNewContext(wrapped, { console, setTimeout: env.win.setTimeout, clearTimeout: env.win.clearTimeout, setInterval: env.win.setInterval, clearInterval: env.win.clearInterval, Math, Date, Number, String, Boolean, Array, Object, Set, Map, RegExp, JSON, Promise, parseFloat, parseInt, isFinite, encodeURIComponent, decodeURIComponent });
  return fn(
    env.win,
    env.doc,
    env.win.localStorage,
    env.locationObj,
    env.win.EventSource,
    env.win.MutationObserver,
    env.win.ResizeObserver,
    env.win.Image,
    URL,
    URLSearchParams,
    FakeElement,
    [],
    telemetryPort,
    {}
  );
}

function mountPulseUiInEnv(url, { parentWindow = null, fetchHandler = null } = {}) {
  const html = readFileSync(UI_HTML_PATH, "utf8");
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "ui.html must contain inline script");

  const env = createFakeBrowserEnv({ url });
  if (parentWindow) {
    env.win.parent = parentWindow;
  }
  if (fetchHandler) {
    env.win.fetch = fetchHandler;
  }

  // Build required UI nodes from ui.html ids
  const ids = [
    ["span", "liveDot"],
    ["select", "convSelect"],
    ["div", "segTabs"],
    ["button", "refreshBtn"],
    ["div", "tabLive"],
    ["div", "tabTrend"],
    ["span", "activeModelBadge"],
    ["button", "capModeBtn"],
    ["span", "sessionTitleMeta"],
    ["span", "pinBadge"],
    ["div", "ctxMainNum"],
    ["div", "ctxRemBadge"],
    ["div", "segBarTrack"],
    ["div", "legendList"],
    ["span", "vitalSpeed"],
    ["span", "vitalSpeedSub"],
    ["span", "vitalCache"],
    ["span", "vitalCacheRead"],
    ["span", "vitalCum"],
    ["span", "vitalCurTok"],
    ["span", "quotaStatusMeta"],
    ["div", "quotaList"],
    ["span", "turnsMeta"],
    ["tbody", "stepsTbody"],
    ["span", "trendTotalMeta"],
    ["div", "barsGrid"],
    ["div", "barLabels"],
    ["span", "t7Total"],
    ["span", "t7Out"],
    ["span", "t7Cache"],
    ["div", "modelRankList"]
  ];
  for (const [tag, id] of ids) {
    const el = env.doc.createElement(tag);
    el.id = id;
    env.doc.body.appendChild(el);
  }
  env.doc.getElementById("convSelect").value = "auto";

  const wrapped = `(function(window, document, location, EventSource, URL, URLSearchParams, performance, requestAnimationFrame, cancelAnimationFrame, fetch) {\n${scriptMatch[1]}\n})`;
  const fn = vm.runInNewContext(wrapped, {
    console,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    JSON,
    Promise,
    encodeURIComponent,
    decodeURIComponent
  });
  fn(
    env.win,
    env.doc,
    env.locationObj,
    env.win.EventSource,
    URL,
    URLSearchParams,
    env.win.performance,
    env.win.requestAnimationFrame,
    env.win.cancelAnimationFrame,
    env.win.fetch
  );

  return env;
}

// ---------------- Temporary Telemetry Fixture Helpers ----------------

function createFixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), "agy-pulse-test-"));
  const agyDir = join(root, ".gemini", "antigravity");
  const brainDir = join(agyDir, "brain");
  const configDir = join(root, ".gemini", "config");
  const dataDir = join(agyDir, "sidecar_data", "gemini-pulse");
  const dbPath = join(agyDir, "conversation_summaries.db");
  mkdirSync(brainDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT,
      nesting_depth INTEGER DEFAULT 0,
      source TEXT DEFAULT 'CORTEX_TRAJECTORY_SOURCE_DESKTOP',
      last_user_input_time INTEGER DEFAULT 0,
      last_modified_time INTEGER DEFAULT 0
    );
  `);
  db.close();

  return { root, agyDir, brainDir, configDir, dataDir, dbPath };
}

function writeConversationFixture(fx, { id, title, events, mtimeSec }) {
  const logDir = join(fx.brainDir, id, ".system_generated", "logs");
  mkdirSync(logDir, { recursive: true });
  const logPath = join(logDir, "transcript.jsonl");
  const content = events.map((e) => JSON.stringify(e)).join("\n") + "\n";
  writeFileSync(logPath, content, "utf8");
  if (mtimeSec) {
    const dt = new Date(mtimeSec * 1000);
    utimesSync(logPath, dt, dt);
  }
  const db = new DatabaseSync(fx.dbPath);
  db.prepare(`
    INSERT OR REPLACE INTO conversation_summaries
      (conversation_id, title, nesting_depth, source, last_user_input_time, last_modified_time)
    VALUES (?, ?, 0, 'CORTEX_TRAJECTORY_SOURCE_DESKTOP', ?, ?)
  `).run(id, title || "", mtimeSec || Math.floor(Date.now() / 1000), mtimeSec || Math.floor(Date.now() / 1000));
  db.close();
  return logPath;
}

function applyFixtureEnv(fx) {
  const keys = [
    "ANTIGRAVITY_HOME",
    "ANTIGRAVITY_DIR",
    "ANTIGRAVITY_BRAIN_DIR",
    "ANTIGRAVITY_DB_PATH",
    "ANTIGRAVITY_CONFIG_DIR",
    "ANTIGRAVITY_SIDECAR_DATA_DIR",
    "ANTIGRAVITY_LS_ADDRESS"
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];

  process.env.ANTIGRAVITY_HOME = fx.root;
  process.env.ANTIGRAVITY_DIR = fx.agyDir;
  process.env.ANTIGRAVITY_BRAIN_DIR = fx.brainDir;
  process.env.ANTIGRAVITY_DB_PATH = fx.dbPath;
  process.env.ANTIGRAVITY_CONFIG_DIR = fx.configDir;
  process.env.ANTIGRAVITY_SIDECAR_DATA_DIR = fx.dataDir;
  delete process.env.ANTIGRAVITY_LS_ADDRESS;
  resetTelemetryCaches();

  return () => {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
    resetTelemetryCaches();
  };
}

function connectSseStream(port, path) {
  const frames = [];
  let waiters = [];
  let req = null;
  let resRef = null;

  const ready = new Promise((resolveReady, rejectReady) => {
    req = http.get({ hostname: "127.0.0.1", port, path }, (res) => {
      resRef = res;
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const dataLines = block.split(/\r?\n/).filter((l) => l.startsWith("data: "));
          if (dataLines.length) {
            const parsed = JSON.parse(dataLines.map((l) => l.slice(6)).join("\n"));
            frames.push(parsed);
            const cur = waiters;
            waiters = [];
            cur.forEach((w) => w());
          }
        }
      });
      resolveReady();
    });
    req.on("error", rejectReady);
  });

  async function waitForCount(n, timeoutMs = 3000) {
    await ready;
    const deadline = Date.now() + timeoutMs;
    while (frames.length < n) {
      const rem = deadline - Date.now();
      if (rem <= 0) throw new Error(`Timed out waiting for SSE frame #${n}, got ${frames.length}`);
      await new Promise((r) => {
        const t = setTimeout(r, Math.min(rem, 100));
        waiters.push(() => { clearTimeout(t); r(); });
      });
    }
    return frames[n - 1];
  }

  function close() {
    try { req?.destroy(); } catch {}
    try { resRef?.destroy(); } catch {}
  }

  return { frames, waitForCount, close };
}

// ==================== Test Suite 1: Scroll-to-Bottom Avoidance ====================

for (const [label, scriptPath] of [["template", TEMPLATE_PATH], ["dist", DIST_PATH]]) {
  test(`scroll-to-bottom avoidance, narrow yield, fallback exclusion, reduced-motion & a11y (${label})`, () => {
    const env = createFakeBrowserEnv({
      url: "http://127.0.0.1:41234/conversation/11111111-1111-4111-8111-111111111111",
      innerWidth: 1200,
      innerHeight: 800
    });

    const main = env.doc.createElement("main");
    const composer = env.doc.createElement("div");
    composer.className = "surface-composer";
    composer.setRect({ left: 260, top: 650, width: 680, height: 110 });
    main.appendChild(composer);
    env.doc.body.appendChild(main);

    const res = runRendererScript(scriptPath, env);
    assert.equal(res, "AGY_MUSE_PULSE_OK");

    const stage = env.doc.getElementById("hakimi-muse-stage");
    const img = env.doc.getElementById("hakimi-muse-img");
    const mini = env.doc.getElementById("hakimi-muse-mini");
    const pill = env.doc.getElementById("hakimi-muse-pill");
    assert.ok(stage && img && mini && pill, "Muse stage elements must exist");

    // Keyboard focus support preserved
    assert.equal(img.tabIndex, 0);
    assert.equal(mini.tabIndex, 0);
    assert.equal(pill.tabIndex, 0);
    assert.equal(img.getAttribute("role"), "button");

    // Verify reduced-motion CSS is injected
    const styleEl = env.doc.getElementById("agy-custom-ui-style");
    assert.ok(styleEl && styleEl.textContent.includes("prefers-reduced-motion: reduce"));

    // 1. No scroll button yet -> centered (shiftX = 0)
    assert.equal(stage.style.getPropertyValue("--hakimi-shift-x"), "0px");
    assert.equal(stage.classList.contains("yield-hidden"), false);

    // 2. Irrelevant buttons inside markdown / offscreen / own controls must be ignored
    const mdWrap = env.doc.createElement("div");
    mdWrap.className = "markdown-body";
    const copyBtn = env.doc.createElement("button");
    copyBtn.setRect({ left: 580, top: 600, width: 32, height: 32 });
    copyBtn._computed.position = "absolute";
    copyBtn.appendChild(env.doc.createElement("svg"));
    mdWrap.appendChild(copyBtn);
    main.appendChild(mdWrap);

    const offscreenBtn = env.doc.createElement("button");
    offscreenBtn.setAttribute("aria-label", "Scroll to bottom");
    offscreenBtn.setRect({ left: 580, top: -80, width: 36, height: 36 });
    main.appendChild(offscreenBtn);

    env.win.__HAKIMI_AVOIDANCE__.layoutMuseStage();
    assert.equal(stage.style.getPropertyValue("--hakimi-shift-x"), "0px", "Irrelevant or offscreen icons must not move Hakimi");

    // 3. Semantic scroll-to-bottom button appears at center above composer -> Hakimi stays centered while button shifts left
    const scrollBtn = env.doc.createElement("button");
    scrollBtn.setAttribute("data-testid", "scroll-to-bottom-button");
    scrollBtn.setAttribute("aria-label", "Scroll to bottom");
    scrollBtn.setRect({ left: 582, top: 606, width: 36, height: 36 });
    main.appendChild(scrollBtn);

    env.win.__HAKIMI_AVOIDANCE__.layoutMuseStage();
    const btnShift = parseInt(scrollBtn.getAttribute("data-agy-scroll-shifted") || "0", 10);
    assert.ok(btnShift <= -60, `Expected scroll button left shift <= -60px, got ${btnShift}`);
    assert.equal(stage.style.getPropertyValue("--hakimi-shift-x"), "0px", "Hakimi stays centered while scroll button moves left");
    assert.equal(stage.classList.contains("yield-hidden"), false);

    // Confirm resulting shifted scroll button bounding box stays clear to the left of Hakimi
    const centerX = 260 + 680 / 2;
    const imgW = Math.round(90 * (560 / 460));
    const stageLeft = centerX - imgW / 2;
    const shiftedBtnRight = 582 + 36 + btnShift;
    assert.ok(shiftedBtnRight <= stageLeft - 10, "Shifted scroll-to-bottom button must stay clear to the left of Hakimi");

    // 4. Narrow window where neither side fits -> yield-hidden + inert
    env.win.innerWidth = 280;
    composer.setRect({ left: 20, top: 650, width: 240, height: 110 });
    scrollBtn.setRect({ left: 122, top: 606, width: 36, height: 36 });
    env.win.__HAKIMI_AVOIDANCE__.layoutMuseStage();
    assert.equal(stage.classList.contains("yield-hidden"), true, "Narrow window must temporarily yield-hide Hakimi");
    assert.equal(stage.inert, true);
    assert.equal(stage.getAttribute("aria-hidden"), "true");

    // 5. Scroll button removed -> restores center & visible
    scrollBtn.remove();
    env.win.innerWidth = 1200;
    composer.setRect({ left: 260, top: 650, width: 680, height: 110 });
    env.win.__HAKIMI_AVOIDANCE__.layoutMuseStage();
    assert.equal(stage.classList.contains("yield-hidden"), false);
    assert.equal(stage.inert, false);
    assert.equal(stage.style.getPropertyValue("--hakimi-shift-x"), "0px");

    // 6. Geometric fallback detects floating unlabeled icon button above composer and shifts it left of Hakimi
    const geomBtn = env.doc.createElement("button");
    geomBtn.setRect({ left: 582, top: 604, width: 36, height: 36 });
    geomBtn._computed.position = "absolute";
    geomBtn.appendChild(env.doc.createElement("svg"));
    main.appendChild(geomBtn);
    env.win.__HAKIMI_AVOIDANCE__.layoutMuseStage();
    const geomShift = parseInt(geomBtn.getAttribute("data-agy-scroll-shifted") || "0", 10);
    assert.ok(geomShift <= -60, `Geometric fallback should shift unlabeled floating button left, got ${geomShift}`);

    // 7. Duplicate scroll listeners are prevented on repeated mount calls
    const scrollListenersBefore = (env.docListeners.get("scroll") || []).length;
    env.win.__AGY_I18N__.refresh();
    const scrollListenersAfter = (env.docListeners.get("scroll") || []).length;
    assert.equal(scrollListenersAfter, scrollListenersBefore, "Must not register duplicate scroll listeners");

    // 8. Original right-click collapse and mini expand interactions still work
    img.dispatchEvent({ type: "contextmenu", preventDefault() {}, stopPropagation() {} });
    assert.equal(stage.classList.contains("collapsed"), true);
    mini.dispatchEvent({ type: "click", stopPropagation() {} });
    assert.equal(stage.classList.contains("collapsed"), false);

    env.cleanup();
  });
}

// ==================== Test Suite 2: Host Conversation Detection & No Telemetry Inference ====================

test("host conversation detection uses route/DOM only and never infers from previous telemetry", () => {
  const env = createFakeBrowserEnv({ url: "http://127.0.0.1:41234/" });
  const main = env.doc.createElement("main");
  const msg = env.doc.createElement("div");
  msg.setAttribute("data-testid", "planner-response-text");
  msg.textContent = "existing message";
  const composer = env.doc.createElement("div");
  composer.className = "surface-composer";
  composer.setRect({ left: 200, top: 640, width: 700, height: 110 });
  main.appendChild(msg);
  main.appendChild(composer);
  env.doc.body.appendChild(main);

  runRendererScript(DIST_PATH, env);

  // Inject stale telemetry from another conversation; host must NOT infer convId from it
  env.win.__agyLastTelemetry = { activeConversationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" };
  const unknownState = env.win.__AGY_PULSE_FOLLOW__.resolveHostConversationState(env.doc, env.locationObj);
  assert.equal(unknownState.mode, "unknown");
  assert.equal(unknownState.convId, null);

  // The Windows Antigravity sidebar also lists unselected conversation IDs.
  // Titles, artifacts and other UUID-bearing elements cannot elect the current conversation.
  const unselected = env.doc.createElement("button");
  unselected.setAttribute("data-conversation-id", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  env.doc.body.appendChild(unselected);
  env.win.history.pushState({}, "", "/artifact/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  const artifactState = env.win.__AGY_PULSE_FOLLOW__.syncHostConversation();
  assert.equal(artifactState.mode, "unknown");

  // Route UUID -> explicit
  env.win.history.pushState({}, "", "/c/22222222-2222-4222-8222-222222222222?project=outside-of-project");
  const routeState = env.win.__AGY_PULSE_FOLLOW__.syncHostConversation();
  assert.equal(routeState.mode, "explicit");
  assert.equal(routeState.convId, "22222222-2222-4222-8222-222222222222");

  // Route /new -> explicit blank
  env.win.history.pushState({}, "", "/new");
  const blankState = env.win.__AGY_PULSE_FOLLOW__.syncHostConversation();
  assert.equal(blankState.mode, "blank");
  assert.equal(blankState.convId, null);

  // Selected nav item fallback when route has no id
  env.win.history.pushState({}, "", "/");
  const nav = env.doc.createElement("div");
  nav.setAttribute("role", "navigation");
  const navItem = env.doc.createElement("a");
  navItem.setAttribute("aria-current", "page");
  navItem.setAttribute("data-conversation-id", "33333333-3333-4333-8333-333333333333");
  nav.appendChild(navItem);
  env.doc.body.appendChild(nav);

  const navState = env.win.__AGY_PULSE_FOLLOW__.syncHostConversation();
  assert.equal(navState.mode, "explicit");
  assert.equal(navState.convId, "33333333-3333-4333-8333-333333333333");

  env.cleanup();
});

// ==================== Test Suite 3: Telemetry Backend & Old Conversations & Blank & Validation ====================

test("backend supports explicit old conversation outside recent 15, blank/waiting isolation, and safe ID validation", async () => {
  const fx = createFixtureRoot();
  const restore = applyFixtureEnv(fx);
  try {
    // Security validation
    assert.equal(isValidConversationId("../secret"), false);
    assert.equal(isValidConversationId("a/b/c"), false);
    assert.equal(isValidConversationId("blank"), false);
    assert.equal(isValidConversationId("conv-old-0001"), true);
    assert.equal(normalizeConvParam("../etc/passwd").kind, "invalid");
    assert.equal(normalizeConvParam("blank").kind, "blank");

    const baseSec = Math.floor(Date.now() / 1000) - 3600;
    // Create 18 conversations; conv-old-0001 is oldest (#18)
    writeConversationFixture(fx, {
      id: "conv-old-0001",
      title: "Archived Old Session",
      mtimeSec: baseSec - 5000,
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Old question", created_at: "2026-12-01T10:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 3000, cache_read_tokens: 7000, output_tokens: 400, created_at: "2026-12-01T10:00:04.000Z" }
      ]
    });

    for (let i = 1; i <= 17; i++) {
      writeConversationFixture(fx, {
        id: `conv-recent-${String(i).padStart(2, "0")}`,
        title: `Recent Session ${i}`,
        mtimeSec: baseSec + i * 10,
        events: [
          { source: "USER_EXPLICIT", type: "USER_INPUT", content: `Recent ${i}`, created_at: "2026-12-01T11:00:00.000Z" },
          { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 1000 * i, cache_read_tokens: 500 * i, output_tokens: 100, created_at: "2026-12-01T11:00:03.000Z" }
        ]
      });
    }

    // Recent 15 does NOT include conv-old-0001
    const recent15 = listConversations(15);
    assert.equal(recent15.length, 15);
    assert.equal(recent15.some((c) => c.id === "conv-old-0001"), false);

    // Explicit query for conv-old-0001 reads it directly with title + metrics
    const oldPayload = await buildFullTelemetryPayload({ convId: "conv-old-0001", compact: false });
    assert.equal(oldPayload.requestedConv, "conv-old-0001");
    assert.equal(oldPayload.conversationState, "ready");
    assert.equal(oldPayload.activeConversationId, "conv-old-0001");
    assert.equal(oldPayload.activeTitle, "Archived Old Session");
    assert.equal(oldPayload.metrics.totalCacheRead, 7000);
    assert.equal(oldPayload.metrics.cumulativeTokens, 10400);
    assert.equal(oldPayload.metrics.avgCacheHitPct, 70);
    assert.equal(oldPayload.metrics.steps, 1);

    // Blank query never falls back to recent conversation; quota & trend7d stay intact
    const blankPayload = await buildFullTelemetryPayload({ convId: "blank", compact: false });
    assert.equal(blankPayload.requestedConv, "blank");
    assert.equal(blankPayload.conversationState, "blank");
    assert.equal(blankPayload.activeConversationId, null);
    assert.equal(blankPayload.activeTitle, "");
    assert.equal(blankPayload.metrics, null);
    assert.ok(Array.isArray(blankPayload.quota.pools));
    assert.ok(Array.isArray(blankPayload.trend7d.days) && blankPayload.trend7d.days.length === 7);

    // Explicit waiting conversation (valid ID with no transcript file yet) does NOT fall back
    const waitingPayload = await buildFullTelemetryPayload({ convId: "conv-brand-new-9999", compact: false });
    assert.equal(waitingPayload.requestedConv, "conv-brand-new-9999");
    assert.equal(waitingPayload.conversationState, "waiting");
    assert.equal(waitingPayload.activeConversationId, "conv-brand-new-9999");
    assert.equal(waitingPayload.metrics, null);

    // Invalid traversal ID returns invalid with null metrics
    const invalidPayload = await buildFullTelemetryPayload({ convId: "../conv-old-0001", compact: false });
    assert.equal(invalidPayload.conversationState, "invalid");
    assert.equal(invalidPayload.activeConversationId, null);
    assert.equal(invalidPayload.metrics, null);
  } finally {
    restore();
    rmSync(fx.root, { recursive: true, force: true });
  }
});

// ==================== Test Suite 4: Full Panel A->B->A, Dual Windows, Blank Clear, Pin Lock, Stale Ignore ====================

test("full Pulse panel: fast A->B->A switch, dual windows independence, blank clear, manual pin lock, stale/untrusted rejection", async () => {
  const fx = createFixtureRoot();
  const restore = applyFixtureEnv(fx);
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    writeConversationFixture(fx, {
      id: "conv-alpha-0001",
      title: "Alpha Topic",
      mtimeSec: nowSec - 20,
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Alpha prompt", created_at: "2026-12-01T12:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 2000, cache_read_tokens: 8000, output_tokens: 500, created_at: "2026-12-01T12:00:05.000Z" }
      ]
    });
    writeConversationFixture(fx, {
      id: "conv-beta-0002",
      title: "Beta Topic",
      mtimeSec: nowSec - 10,
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Beta prompt", created_at: "2026-12-01T12:01:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "claude-sonnet-4-5-high", input_tokens: 6000, cache_read_tokens: 2000, output_tokens: 1000, created_at: "2026-12-01T12:01:05.000Z" },
        { type: "PLANNER_RESPONSE", model: "claude-sonnet-4-5-high", input_tokens: 3000, cache_read_tokens: 5000, output_tokens: 800, created_at: "2026-12-01T12:01:10.000Z" }
      ]
    });

    const payloadA = await buildFullTelemetryPayload({ convId: "conv-alpha-0001", compact: false });
    const payloadB = await buildFullTelemetryPayload({ convId: "conv-beta-0002", compact: false });
    const payloadBlank = await buildFullTelemetryPayload({ convId: "blank", compact: false });

    const parent1 = { postMessage() {} };
    const parent2 = { postMessage() {} };

    // Two independent windows embedding their own full Pulse panels
    const panel1 = mountPulseUiInEnv("http://127.0.0.1:45555/?theme=google&embedded=1&hostConv=conv-alpha-0001", { parentWindow: parent1 });
    const panel2 = mountPulseUiInEnv("http://127.0.0.1:45555/?theme=google&embedded=1&hostConv=conv-beta-0002", { parentWindow: parent2 });

    assert.equal(panel1.eventSources.at(-1).url, "/api/events?conv=conv-alpha-0001");
    assert.equal(panel2.eventSources.at(-1).url, "/api/events?conv=conv-beta-0002");

    // Emit initial frames for Window 1 (A) and Window 2 (B)
    const es1A = panel1.eventSources.at(-1);
    const es2B = panel2.eventSources.at(-1);
    es1A.emitData(payloadA);
    es2B.emitData(payloadB);

    assert.ok(panel1.doc.getElementById("sessionTitleMeta").textContent.includes("Alpha Topic"));
    assert.equal(panel1.doc.getElementById("vitalCache").textContent, "80% / 80%");
    assert.equal(panel1.doc.getElementById("turnsMeta").textContent, "1 轮 · 1 步");

    assert.ok(panel2.doc.getElementById("sessionTitleMeta").textContent.includes("Beta Topic"));
    assert.equal(panel2.doc.getElementById("turnsMeta").textContent, "1 轮 · 2 步");

    // Helper to send host message to panel
    function sendHostMsg(panelEnv, parentObj, origin, data) {
      for (const fn of panelEnv.winListeners.get("message") || []) {
        fn({ source: parentObj, origin, data });
      }
    }

    // Security: untrusted origin must be ignored
    sendHostMsg(panel1, parent1, "https://evil.example", {
      type: "gemini-pulse:host-conversation",
      seq: 99,
      mode: "explicit",
      convId: "conv-beta-0002"
    });
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "conv-alpha-0001");

    // Fast switch Window 1: A -> B -> A
    sendHostMsg(panel1, parent1, "null", {
      type: "gemini-pulse:host-conversation",
      seq: 1,
      mode: "explicit",
      convId: "conv-beta-0002"
    });
    const es1B = panel1.eventSources.at(-1);
    assert.equal(es1A.closed, true, "Old A stream must be closed");
    assert.equal(es1B.url, "/api/events?conv=conv-beta-0002");
    // Stale A numbers must be cleared immediately on switch before B arrives
    assert.equal(panel1.doc.getElementById("vitalCum").textContent, "--");
    assert.equal(panel1.doc.getElementById("turnsMeta").textContent, "0 轮 · 0 步");

    // Immediately switch back to A (seq=2) before B delivers
    sendHostMsg(panel1, parent1, "null", {
      type: "gemini-pulse:host-conversation",
      seq: 2,
      mode: "explicit",
      convId: "conv-alpha-0001"
    });
    const es1A2 = panel1.eventSources.at(-1);
    assert.equal(es1B.closed, true);
    assert.equal(es1A2.url, "/api/events?conv=conv-alpha-0001");

    // Late message from closed B stream (or mismatched payload) must be ignored
    if (es1B.onmessage) es1B.onmessage({ data: JSON.stringify(payloadB) });
    assert.equal(panel1.doc.getElementById("vitalCum").textContent, "--");

    // Fresh A frame arrives
    es1A2.emitData(payloadA);
    assert.ok(panel1.doc.getElementById("sessionTitleMeta").textContent.includes("Alpha Topic"));
    assert.equal(panel1.doc.getElementById("vitalCum").textContent, "10.5K");

    // Stale host message with older seq=1 must be ignored
    sendHostMsg(panel1, parent1, "null", {
      type: "gemini-pulse:host-conversation",
      seq: 1,
      mode: "explicit",
      convId: "conv-beta-0002"
    });
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "conv-alpha-0001");

    // Switch Window 1 to blank -> immediately clears old metrics & step table, Window 2 unaffected!
    sendHostMsg(panel1, parent1, "null", {
      type: "gemini-pulse:host-conversation",
      seq: 3,
      mode: "blank",
      convId: null
    });
    assert.equal(panel1.eventSources.at(-1).url, "/api/events?conv=blank");
    assert.equal(panel1.doc.getElementById("vitalCum").textContent, "--");
    assert.equal(panel1.doc.getElementById("vitalCache").textContent, "--% / --%");
    assert.equal(panel1.doc.getElementById("turnsMeta").textContent, "0 轮 · 0 步");
    assert.ok(!panel1.doc.getElementById("stepsTbody").innerHTML.includes("#1"));
    panel1.eventSources.at(-1).emitData(payloadBlank);
    assert.equal(panel1.doc.getElementById("activeModelBadge").textContent, "空白对话");

    // Window 2 is still showing Beta Topic intact
    assert.ok(panel2.doc.getElementById("sessionTitleMeta").textContent.includes("Beta Topic"));
    assert.equal(panel2.doc.getElementById("turnsMeta").textContent, "1 轮 · 2 步");

    // Manual pin lock in panel 1: user picks conv-beta-0002 from select
    const select1 = panel1.doc.getElementById("convSelect");
    select1.value = "conv-beta-0002";
    select1.dispatchEvent({ type: "change" });
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().selectionMode, "pinned");
    assert.equal(panel1.eventSources.at(-1).url, "/api/events?conv=conv-beta-0002");
    assert.equal(panel1.doc.getElementById("pinBadge").classList.contains("hidden"), false);

    // Host switches Window 1 back to conv-alpha-0001 -> pinned panel MUST stay on conv-beta-0002
    sendHostMsg(panel1, parent1, "null", {
      type: "gemini-pulse:host-conversation",
      seq: 4,
      mode: "explicit",
      convId: "conv-alpha-0001"
    });
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().selectionMode, "pinned");
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "conv-beta-0002");
    assert.equal(panel1.eventSources.at(-1).url, "/api/events?conv=conv-beta-0002");

    // User switches dropdown back to auto -> unlocks and follows latest host conversation (conv-alpha-0001)
    select1.value = "auto";
    select1.dispatchEvent({ type: "change" });
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().selectionMode, "follow");
    assert.equal(panel1.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "conv-alpha-0001");
    assert.equal(panel1.eventSources.at(-1).url, "/api/events?conv=conv-alpha-0001");

    // Standalone open (no parent, no embedded=1) still uses conv=auto cleanly
    const standalone = mountPulseUiInEnv("http://127.0.0.1:45555/?theme=google");
    assert.equal(standalone.eventSources.at(-1).url, "/api/events?conv=auto");

    panel1.cleanup();
    panel2.cleanup();
    standalone.cleanup();
  } finally {
    restore();
    rmSync(fx.root, { recursive: true, force: true });
  }
});

// ==================== Test Suite 5: Real HTTP/SSE Server Updates on Constant-Total Cache / Step Changes ====================

test("SSE pushes updates when cache ratio or step details change even if cumulative total stays identical", async () => {
  const fx = createFixtureRoot();
  const restore = applyFixtureEnv(fx);
  const server = createPulseServer({ pollIntervalMs: 35 });

  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;

  let sseA = null;
  let sseB = null;
  try {
    const convA = "conv-cache-delta-0001";
    const convB = "conv-second-win-0002";

    writeConversationFixture(fx, {
      id: convA,
      title: "Cache Delta Session",
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Check cache", created_at: "2026-12-01T13:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 4000, cache_read_tokens: 1000, output_tokens: 500, created_at: "2026-12-01T13:00:05.000Z" }
      ]
    });
    writeConversationFixture(fx, {
      id: convB,
      title: "Second Window Session",
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Window 2", created_at: "2026-12-01T13:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 1200, cache_read_tokens: 800, output_tokens: 200, created_at: "2026-12-01T13:00:04.000Z" }
      ]
    });

    sseA = connectSseStream(port, `/api/events?conv=${convA}`);
    sseB = connectSseStream(port, `/api/events?conv=${convB}`);

    const f1 = await sseA.waitForCount(1);
    const fb1 = await sseB.waitForCount(1);
    assert.equal(f1.activeConversationId, convA);
    assert.equal(f1.metrics.cumulativeTokens, 5500);
    assert.equal(f1.metrics.totalCacheRead, 1000);
    assert.equal(f1.metrics.avgCacheHitPct, 20);
    assert.equal(fb1.activeConversationId, convB);
    assert.equal(fb1.metrics.cumulativeTokens, 2200);

    // Mutate convA: SAME cumulative total (5500), SAME steps (1), SAME contextTokens (5500), ONLY cache vs input split changes!
    writeConversationFixture(fx, {
      id: convA,
      title: "Cache Delta Session",
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Check cache", created_at: "2026-12-01T13:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 1000, cache_read_tokens: 4000, output_tokens: 500, created_at: "2026-12-01T13:00:05.000Z" }
      ]
    });

    const f2 = await sseA.waitForCount(2);
    assert.equal(f2.metrics.cumulativeTokens, 5500, "Cumulative total stayed identical");
    assert.equal(f2.metrics.steps, 1, "Step count stayed identical");
    assert.equal(f2.metrics.totalCacheRead, 4000, "Cache read tokens updated via SSE");
    assert.equal(f2.metrics.avgCacheHitPct, 80, "Average cache hit pct updated via SSE");
    assert.equal(f2.metrics.latestCacheHitPct, 80, "Latest cache hit pct updated via SSE");

    // Mutate convA again: SAME total (5500), SAME cache split (1000/4000/500), ONLY step timing/rate changes!
    writeConversationFixture(fx, {
      id: convA,
      title: "Cache Delta Session",
      events: [
        { source: "USER_EXPLICIT", type: "USER_INPUT", content: "Check cache", created_at: "2026-12-01T13:00:00.000Z" },
        { type: "PLANNER_RESPONSE", model: "gemini-2.5-pro-high", input_tokens: 1000, cache_read_tokens: 4000, output_tokens: 500, created_at: "2026-12-01T13:00:10.000Z" }
      ]
    });

    const f3 = await sseA.waitForCount(3);
    assert.equal(f3.metrics.cumulativeTokens, 5500);
    assert.equal(f3.metrics.recentSteps[0].durationSec, 10);
    assert.equal(f3.metrics.recentSteps[0].tokPerSec, 50);

    // Signature helper sanity check for compact mode cache change too
    const sig1 = buildTelemetrySignature(f1, true);
    const sig2 = buildTelemetrySignature(f2, true);
    assert.notEqual(sig1, sig2, "Compact signature must distinguish cache changes at constant total");
  } finally {
    sseA?.close();
    sseB?.close();
    await new Promise((r) => server.close(r));
    restore();
    rmSync(fx.root, { recursive: true, force: true });
  }
});

// ==================== Test Suite 6: Host Drawer <-> Panel Handshake & Stale Fetch Rejection ====================

test("host drawer handshake passes initial hostConv and ignores stale refresh fetch after switch", async () => {
  const hostEnv = createFakeBrowserEnv({
    url: "http://127.0.0.1:41234/conversation/44444444-4444-4444-8444-444444444444"
  });
  const main = hostEnv.doc.createElement("main");
  const composer = hostEnv.doc.createElement("div");
  composer.className = "surface-composer";
  composer.setRect({ left: 200, top: 640, width: 700, height: 110 });
  main.appendChild(composer);
  hostEnv.doc.body.appendChild(main);

  runRendererScript(DIST_PATH, hostEnv, 46666);

  // Open Pulse drawer from host -> iframe src includes embedded=1 and current hostConv
  hostEnv.win.__AGY_THEME__.openPulse();
  const frame = hostEnv.doc.getElementById("agy-pulse-iframe");
  assert.ok(frame && frame.src.includes("embedded=1"));
  assert.ok(frame.src.includes("hostConv=44444444-4444-4444-8444-444444444444"));

  // Wire fake iframe contentWindow -> full panel UI with delayed fetch
  let resolveSlowFetch;
  const slowFetchPromise = new Promise((r) => { resolveSlowFetch = r; });
  const parentBridge = {
    postMessage(data) {
      for (const fn of hostEnv.winListeners.get("message") || []) {
        fn({ source: panelEnv.win, origin: "http://127.0.0.1:46666", data });
      }
    }
  };
  const panelEnv = mountPulseUiInEnv(frame.src, {
    parentWindow: parentBridge,
    fetchHandler: () => slowFetchPromise
  });

  frame.contentWindow = {
    postMessage(msg, targetOrigin) {
      assert.equal(targetOrigin, "http://127.0.0.1:46666", "Host must target exact iframe origin");
      for (const fn of panelEnv.winListeners.get("message") || []) {
        fn({ source: parentBridge, origin: "http://127.0.0.1:41234", data: msg });
      }
    }
  };

  assert.equal(panelEnv.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "44444444-4444-4444-8444-444444444444");

  // Trigger manual refresh on conv 4444... (stays in-flight)
  panelEnv.doc.getElementById("refreshBtn").dispatchEvent({ type: "click" });

  // Before slow fetch resolves, host switches to conv 5555...
  hostEnv.win.history.pushState({}, "", "/conversation/55555555-5555-4555-8555-555555555555");
  hostEnv.win.__AGY_PULSE_FOLLOW__.syncHostConversation();
  assert.equal(panelEnv.win.__GEMINI_PULSE_STATE__.getState().effectiveConv, "55555555-5555-4555-8555-555555555555");

  // Now the late fetch response for 4444... resolves -> must be ignored!
  resolveSlowFetch({
    json: async () => ({
      requestedConv: "44444444-4444-4444-8444-444444444444",
      conversationState: "ready",
      activeConversationId: "44444444-4444-4444-8444-444444444444",
      activeTitle: "Stale Old Response",
      conversations: [],
      settings: { capMode: "compact" },
      quota: { pools: [], activePool: null },
      metrics: {
        turns: 3, steps: 9, activeModel: "gemini-2.5-pro-high", activeModelLabel: "Gemini 2.5 Pro",
        cumulativeTokens: 99999, totalCacheRead: 50000, latestCacheTokens: 10000,
        avgCacheHitPct: 50, latestCacheHitPct: 50, avgTokPerSec: 40, latestStepTokPerSec: 40,
        latestContextTokens: 20000, contextLimit: 524288, compactCap: 524288, physicalCap: 1048576,
        contextPct: 3.8, remainingPct: 96.2, breakdown: [], recentSteps: []
      },
      trend7d: { days: [], models: [], totals: { tokens: 0, output: 0, cacheHitPct: 0 } }
    })
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(panelEnv.doc.getElementById("vitalCum").textContent, "--", "Stale fetch response must not overwrite new session");
  assert.ok(!panelEnv.doc.getElementById("sessionTitleMeta").textContent.includes("Stale Old Response"));

  panelEnv.cleanup();
  hostEnv.cleanup();
});

test("host new-chat adapter matches exact '新建对话' and ignores unrelated '+' buttons; main titlebar hides update dot", () => {
  const env = createFakeBrowserEnv({
    url: "https://127.0.0.1:42000/conversation/11111111-1111-4111-8111-111111111111"
  });
  const main = env.doc.createElement("main");
  const composer = env.doc.createElement("div");
  composer.className = "surface-composer";
  composer.setRect({ left: 320, top: 640, width: 640, height: 110 });
  main.appendChild(composer);
  env.doc.body.appendChild(main);

  runRendererScript(DIST_PATH, env, 46667);

  const nav = env.doc.createElement("div");
  nav.setAttribute("role", "navigation");
  env.doc.body.appendChild(nav);

  const historyPlus = env.doc.createElement("button");
  historyPlus.textContent = "+";
  historyPlus.setAttribute("aria-label", "+");
  historyPlus.setRect({ left: 220, top: 480, width: 24, height: 24 });
  nav.appendChild(historyPlus);

  const composerPlus = env.doc.createElement("button");
  composerPlus.textContent = "+";
  composerPlus.setAttribute("aria-label", "Add attachment");
  composerPlus.setRect({ left: 340, top: 700, width: 24, height: 24 });
  composer.appendChild(composerPlus);

  // Without an explicit 新建对话 control, adapter must refuse to click bare '+' buttons.
  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.findHostNewChatControl(env.doc), null);
  const miss = env.win.__HAKIMI_HOST_ADAPTER__.triggerHostNewChat({ root: env.doc, dryRun: true });
  assert.equal(miss.ok, false);

  const newChatBtn = env.doc.createElement("button");
  newChatBtn.textContent = "+ 新建对话";
  newChatBtn.setAttribute("aria-label", "新建对话");
  newChatBtn.setRect({ left: 16, top: 64, width: 200, height: 36 });
  nav.appendChild(newChatBtn);

  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.findHostNewChatControl(env.doc), newChatBtn);
  const hit = env.win.__HAKIMI_HOST_ADAPTER__.triggerHostNewChat({ root: env.doc, dryRun: true });
  assert.equal(hit.ok, true);
  assert.equal(hit.matchedName, "新建对话");

  // Verify main titlebar button never receives .has-update class (dot only lives inside Control Center).
  const src = readFileSync(DIST_PATH, "utf8");
  assert.ok(!src.includes("btn.classList.toggle('has-update'"), "Main titlebar button must not show update dot");
  assert.ok(src.includes("btn.classList.remove('has-update')"), "Main titlebar button must keep has-update removed");
  assert.ok(src.includes("navDot.style.display = hasKitUpdateAvailable()"), "Control Center update tab must keep red dot");

  // Voice Live button linkage: must ignore ordinary mic dictation button and match the composer right-side voice live button.
  const micBtn = env.doc.createElement("button");
  micBtn.setAttribute("aria-label", "Voice input microphone");
  micBtn.setRect({ left: 860, top: 700, width: 28, height: 28 });
  composer.appendChild(micBtn);

  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.findHostVoiceLiveControl(env.doc), null);
  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.getHostCapabilities(env.doc).geminiLive.verified, false);

  const unrelatedBtn = env.doc.createElement("button");
  unrelatedBtn.setAttribute("aria-label", "切换工具栏");
  unrelatedBtn.setRect({ left: 892, top: 700, width: 28, height: 28 });
  composer.appendChild(unrelatedBtn);
  const unavailable = env.win.__HAKIMI_HOST_ADAPTER__.dispatchHostCommand(
    { command: "gemini-live" }, { root: env.doc }
  );
  assert.equal(unavailable.status, "unavailable");

  const liveBtn = env.doc.createElement("button");
  liveBtn.setAttribute("aria-label", "Start voice mode");
  liveBtn.setRect({ left: 896, top: 696, width: 36, height: 36 });
  composer.appendChild(liveBtn);

  liveBtn.setAttribute("aria-disabled", "true");
  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.findHostVoiceLiveControl(env.doc), null);
  liveBtn.setAttribute("aria-disabled", "false");
  assert.equal(env.win.__HAKIMI_HOST_ADAPTER__.findHostVoiceLiveControl(env.doc), liveBtn);
  const caps = env.win.__HAKIMI_HOST_ADAPTER__.getHostCapabilities(env.doc);
  assert.equal(caps.newChat.installed, true);
  assert.equal(caps.geminiLive.verified, true);
  const liveDry = env.win.__HAKIMI_HOST_ADAPTER__.dispatchHostCommand({ command: "gemini-live" }, { root: env.doc, dryRun: true });
  assert.equal(liveDry.ok, true);
  assert.equal(liveDry.dictationTriggered, false);

  // Issue #2: explicit model-selector-trigger must beat project button named "Google gemini"
  assert.ok(src.includes('[data-testid="model-selector-trigger"]'), "Must prefer explicit model-selector-trigger");
  assert.ok(src.includes('/project|permission|voice|mic/i.test(tid)'), "Must skip project/permission/voice/mic buttons");

  // Issue #4: top circular badge position toggle & live preview inside Control Center
  assert.ok(src.includes('data-seg="musePosition"'), "Control Center must include musePosition toggle");
  assert.ok(src.includes('id="agy-cc-muse-preview"'), "Control Center must include live muse preview");
  const stage = env.doc.getElementById("hakimi-muse-stage");
  assert.ok(stage);
  env.win.__AGY_THEME__.setPrefs({ musePosition: "top" });
  assert.equal(stage.classList.contains("muse-pos-top"), true, "musePosition=top must apply .muse-pos-top");
  assert.equal(stage.style.top, "46px");
  env.win.__AGY_THEME__.setPrefs({ musePosition: "composer" });
  assert.equal(stage.classList.contains("muse-pos-top"), false, "musePosition=composer must restore dock position");

  // 2.37+ windows-titlebar-redesign: mount control center pill into top-left floating cluster when title-menu-bar is absent
  assert.ok(src.includes('function findTopbarMountHost()'), "Must define findTopbarMountHost");
  assert.ok(src.includes('[data-testid="app-logo-menu-trigger"]'), "Must support redesigned app-logo-menu-trigger anchor");
  assert.ok(src.includes('function ensureControlCenterHotkey()'), "Must register Ctrl+Alt+K fallback hotkey");

  env.cleanup();
});

test("redesigned 2.37+ titlebar without title-menu-bar still mounts #agy-inline-theme-btn", () => {
  const env = createFakeBrowserEnv({
    url: "https://127.0.0.1:42000/conversation/22222222-2222-4222-8222-222222222222"
  });
  const cluster = env.doc.createElement("div");
  cluster.className = "absolute left-0 top-0 flex items-center gap-1";
  cluster.setRect({ left: 0, top: 0, width: 180, height: 38 });
  const logoBtn = env.doc.createElement("button");
  logoBtn.setAttribute("data-testid", "app-logo-menu-trigger");
  const sidebarBtn = env.doc.createElement("button");
  sidebarBtn.setAttribute("data-testid", "sidebar-toggle");
  cluster.appendChild(logoBtn);
  cluster.appendChild(sidebarBtn);
  env.doc.body.appendChild(cluster);

  runRendererScript(DIST_PATH, env, 46668);

  const mountedBtn = env.doc.getElementById("agy-inline-theme-btn");
  assert.ok(mountedBtn, "#agy-inline-theme-btn must mount on redesigned titlebar");
  assert.equal(mountedBtn.parentElement, cluster, "Pill must attach inside top-left floating tool cluster");
  env.cleanup();
});
