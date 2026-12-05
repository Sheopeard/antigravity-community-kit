'use strict';

const http = require('node:http');

const DEFAULT_HOVER_DELAY_MS = 350;
const DEFAULT_CACHE_TTL_MS = 15000;
const NO_DATA_TEXT = '\u6682\u65e0\u6570\u636e';
const LABEL_5H = '5h \u5269\u4f59';
const LABEL_TODAY_TOKENS = '\u4eca\u65e5 Token';

function formatLocalDateKey(nowMs = Date.now()) {
  const dt = new Date(nowMs);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatTokenCount(tokens) {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) {
    return NO_DATA_TEXT;
  }
  if (tokens === 0) {
    return '0';
  }
  if (tokens < 1000) {
    return String(Math.round(tokens));
  }
  if (tokens < 1000000) {
    if (tokens >= 100000) {
      return `${Math.round(tokens / 1000)}K`;
    }
    const tenths = Math.round(tokens / 100);
    const text = (tenths / 10).toFixed(1).replace(/\.0$/, '');
    return `${text}K`;
  }
  const hundredths = Math.round(tokens / 10000);
  const text = (hundredths / 100).toFixed(2).replace(/\.?0+$/, '');
  return `${text}M`;
}

function resolveActive5hRemainingPct(payload) {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  // Optional direct normalized field from host contract (never falls back to weekly).
  if (typeof payload.window5hRemainingPct === 'number' && Number.isFinite(payload.window5hRemainingPct)) {
    return Math.max(0, Math.min(100, Math.round(payload.window5hRemainingPct)));
  }

  const quota = payload.quota && typeof payload.quota === 'object' ? payload.quota : null;
  if (!quota) {
    return null;
  }

  let pool = quota.activePool && typeof quota.activePool === 'object' ? quota.activePool : null;
  if (!pool && Array.isArray(quota.pools) && quota.pools.length === 1) {
    pool = quota.pools[0];
  }
  if (!pool || typeof pool !== 'object') {
    return null;
  }

  // Strictly use window5h.remainingPct; never substitute windowWeekly.
  const win5h = pool.window5h && typeof pool.window5h === 'object' ? pool.window5h : null;
  if (!win5h || typeof win5h.remainingPct !== 'number' || !Number.isFinite(win5h.remainingPct)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(win5h.remainingPct)));
}

function resolveTodayTotalTokens(payload, todayKey) {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  // Optional direct normalized field from host contract if date matches or omitted.
  if (typeof payload.todayTokens === 'number' && Number.isFinite(payload.todayTokens) && payload.todayTokens >= 0) {
    if (!payload.todayDate || payload.todayDate === todayKey) {
      return Math.round(payload.todayTokens);
    }
  }

  const days =
    payload.trend7d && Array.isArray(payload.trend7d.days)
      ? payload.trend7d.days
      : null;
  if (!days) {
    return null;
  }

  const matched = days.find(
    (item) => item && typeof item === 'object' && item.date === todayKey
  );
  if (!matched) {
    return null;
  }
  if (typeof matched.total !== 'number' || !Number.isFinite(matched.total) || matched.total < 0) {
    return null;
  }
  return Math.round(matched.total);
}

function extractQuotaSummary(payload, options = {}) {
  const nowMs = typeof options.now === 'function' ? options.now() : (options.nowMs ?? Date.now());
  const todayKey = typeof options.todayKey === 'string' && options.todayKey ? options.todayKey : formatLocalDateKey(nowMs);

  const remaining5hPct = resolveActive5hRemainingPct(payload);
  const todayTokens = resolveTodayTotalTokens(payload, todayKey);

  const line5h =
    remaining5hPct !== null
      ? `${LABEL_5H}: ${remaining5hPct}%`
      : `${LABEL_5H}: ${NO_DATA_TEXT}`;
  const lineToday =
    todayTokens !== null
      ? `${LABEL_TODAY_TOKENS}: ${formatTokenCount(todayTokens)}`
      : `${LABEL_TODAY_TOKENS}: ${NO_DATA_TEXT}`;

  return {
    todayKey,
    remaining5hPct,
    todayTokens,
    has5hData: remaining5hPct !== null,
    hasTodayData: todayTokens !== null,
    lines: [line5h, lineToday],
  };
}

function isAllowedLocalPulseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost';
  } catch (_err) {
    return false;
  }
}

function fetchLocalPulseJson(pulseUrl, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    if (!isAllowedLocalPulseUrl(pulseUrl)) {
      reject(new Error('pulse-url-must-be-local-loopback'));
      return;
    }
    const req = http.get(pulseUrl, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`pulse-http-${res.statusCode}`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
        if (body.length > 512 * 1024) {
          req.destroy(new Error('pulse-response-too-large'));
        }
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(new Error(`pulse-invalid-json:${err.message}`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('pulse-timeout'));
    });
    req.on('error', reject);
  });
}

class QuotaHoverController {
  constructor(options = {}) {
    this.hoverDelayMs = Number.isFinite(options.hoverDelayMs) ? options.hoverDelayMs : DEFAULT_HOVER_DELAY_MS;
    this.cacheTtlMs = Number.isFinite(options.cacheTtlMs) ? options.cacheTtlMs : DEFAULT_CACHE_TTL_MS;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.pulseUrl = isAllowedLocalPulseUrl(options.pulseUrl) ? options.pulseUrl : null;
    this.fetchPulse =
      typeof options.fetchPulse === 'function'
        ? options.fetchPulse
        : (url) => fetchLocalPulseJson(url);
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;

    this.hovering = false;
    this.visible = false;
    this.hoverStartedAt = null;
    this.showAt = null;
    this.summary = extractQuotaSummary(null, { now: this.now });
    this.source = 'none';
    this.updatedAt = null;
    this.lastFetchAt = null;
    this.inFlight = false;
    this.fetchCount = 0;
    this.lastFetchError = null;
  }

  emitChange(reason) {
    if (this.onChange) {
      this.onChange(this.getState(), reason);
    }
  }

  updateFromHost(payload, source = 'host') {
    this.summary = extractQuotaSummary(payload, { now: this.now });
    this.source = payload ? source : 'none';
    this.updatedAt = this.now();
    this.lastFetchError = null;
    this.emitChange('quota-update');
    return this.getState();
  }

  // Never called automatically on every hover entry; strictly guarded by TTL cache.
  async refreshIfStale(force = false) {
    if (!this.pulseUrl || this.inFlight) {
      return { fetched: false, reason: !this.pulseUrl ? 'no-pulse-url' : 'in-flight', state: this.getState() };
    }
    const nowMs = this.now();
    if (!force && this.lastFetchAt !== null && nowMs - this.lastFetchAt < this.cacheTtlMs) {
      return { fetched: false, reason: 'cache-fresh', state: this.getState() };
    }
    this.inFlight = true;
    this.lastFetchAt = nowMs;
    this.fetchCount += 1;
    try {
      const payload = await this.fetchPulse(this.pulseUrl);
      this.summary = extractQuotaSummary(payload, { now: this.now });
      this.source = 'local-pulse';
      this.updatedAt = this.now();
      this.lastFetchError = null;
      this.emitChange('pulse-refresh');
      return { fetched: true, reason: 'ok', state: this.getState() };
    } catch (err) {
      this.lastFetchError = err ? err.message : 'pulse-fetch-failed';
      return { fetched: false, reason: this.lastFetchError, state: this.getState() };
    } finally {
      this.inFlight = false;
    }
  }

  // Hover start/stop only toggles visibility after 350ms; it never re-fetches on every hover.
  setHovering(isHovering, { eligible = true } = {}) {
    const nextHover = Boolean(isHovering && eligible);
    if (!nextHover) {
      const changed = this.hovering || this.visible || this.showAt !== null;
      this.hovering = false;
      this.visible = false;
      this.hoverStartedAt = null;
      this.showAt = null;
      if (changed) {
        this.emitChange('hover-hide');
      }
      return { changed, showAt: null, state: this.getState() };
    }

    if (this.hovering) {
      return { changed: false, showAt: this.showAt, state: this.getState() };
    }

    const nowMs = this.now();
    this.hovering = true;
    this.hoverStartedAt = nowMs;
    if (this.hoverDelayMs <= 0) {
      this.visible = true;
      this.showAt = null;
      this.emitChange('hover-show');
    } else {
      this.visible = false;
      this.showAt = nowMs + this.hoverDelayMs;
    }
    return { changed: true, showAt: this.showAt, state: this.getState() };
  }

  hide(reason = 'hide') {
    const changed = this.hovering || this.visible || this.showAt !== null;
    this.hovering = false;
    this.visible = false;
    this.hoverStartedAt = null;
    this.showAt = null;
    if (changed) {
      this.emitChange(reason);
    }
    return changed;
  }

  tick(nowOverride = null) {
    const current = nowOverride !== null ? nowOverride : this.now();
    if (!this.hovering || this.visible || this.showAt === null) {
      return { shown: false, state: this.getState() };
    }
    if (current < this.showAt) {
      return { shown: false, state: this.getState() };
    }
    this.visible = true;
    this.showAt = null;
    this.emitChange('hover-delay-elapsed');
    return { shown: true, state: this.getState() };
  }

  getState() {
    return {
      hovering: this.hovering,
      visible: this.visible,
      showAt: this.showAt,
      hoverDelayMs: this.hoverDelayMs,
      lines: this.summary.lines.slice(),
      remaining5hPct: this.summary.remaining5hPct,
      todayTokens: this.summary.todayTokens,
      todayKey: this.summary.todayKey,
      source: this.source,
      updatedAt: this.updatedAt,
      fetchCount: this.fetchCount,
      lastFetchError: this.lastFetchError,
    };
  }
}

module.exports = {
  DEFAULT_HOVER_DELAY_MS,
  DEFAULT_CACHE_TTL_MS,
  NO_DATA_TEXT,
  formatLocalDateKey,
  formatTokenCount,
  extractQuotaSummary,
  isAllowedLocalPulseUrl,
  fetchLocalPulseJson,
  QuotaHoverController,
};
