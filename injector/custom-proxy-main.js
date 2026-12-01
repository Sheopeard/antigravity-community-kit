'use strict';

// Antigravity in-app proxy configuration module.
// Injected into app.asar/dist/custom-proxy-main.js by patch_asar_stable.py.
//
// Design notes:
//  - Reads editable user config from ~/.gemini/antigravity/proxy-config.json
//    (outside custom_theme/ so community kit updates never overwrite it).
//  - Configures Electron's session.defaultSession BEFORE any window is created,
//    leaving official independent <webview> PAC sessions untouched.
//  - Sets HTTP_PROXY, HTTPS_PROXY, and NO_PROXY on the final env passed to
//    native Windows language_server.exe AFTER login-shell env merge, removing
//    any case-variant duplicates to prevent Windows env block collisions.
//  - Always keeps localhost, 127.0.0.1, and ::1 direct.
//  - Never logs proxy credentials, authorization headers, or tokens.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REQUIRED_LOCAL_NO_PROXY = ['localhost', '127.0.0.1', '::1'];
const OAUTH_TEST_HOSTS = ['oauth2.googleapis.com', 'accounts.google.com'];
const SUPPORTED_SCHEMES = new Set(['http:', 'https:', 'socks5:', 'socks5h:', 'socks4:']);

let proxyAuthHandlerRegistered = false;
let activeProxyAuth = null;

function getDefaultConfigPath() {
    const override = String(process.env.ANTIGRAVITY_PROXY_CONFIG || '').trim();
    if (override) {
        return path.resolve(override);
    }
    return path.join(os.homedir(), '.gemini', 'antigravity', 'proxy-config.json');
}

function maskSensitiveText(input) {
    if (input === null || input === undefined) return '';
    let text = String(input);
    // Mask scheme://user:pass@host or scheme://user@host
    text = text.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+)(?::[^/\s@]*)?@/gi, '$1***@');
    // Mask Bearer / Basic tokens
    text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***');
    // Mask common token query params
    text = text.replace(/([?&](?:access_token|id_token|refresh_token|token|csrf|code|secret|password|key)=)[^&\s]+/gi, '$1***');
    return text;
}

function formatHostForUrl(hostname) {
    const clean = String(hostname || '').replace(/^\[|\]$/g, '');
    return clean.includes(':') ? `[${clean}]` : clean;
}

function validateAndNormalizeProxyUrl(rawInput) {
    if (typeof rawInput !== 'string' || !rawInput.trim()) {
        return { isValid: false, error: 'proxyUrl is empty' };
    }
    let trimmed = rawInput.trim();
    if (/[\s\r\n\t]/.test(trimmed)) {
        return { isValid: false, error: 'proxyUrl must not contain whitespace' };
    }
    if (!trimmed.includes('://')) {
        trimmed = 'http://' + trimmed;
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (_) {
        return { isValid: false, error: 'proxyUrl is not a valid URL' };
    }

    const scheme = String(parsed.protocol || '').toLowerCase();
    if (!SUPPORTED_SCHEMES.has(scheme)) {
        return { isValid: false, error: `unsupported proxy scheme: ${scheme}` };
    }

    const rawHost = String(parsed.hostname || '').replace(/^\[|\]$/g, '');
    if (!rawHost) {
        return { isValid: false, error: 'proxy host is empty' };
    }

    // Require an explicit port (1..65535) so omitted default ports do not silently misroute.
    const authorityMatch = trimmed.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?(?:[/?#]|$)/i);
    const explicitPortStr = authorityMatch && authorityMatch[2] ? authorityMatch[2] : '';
    const port = explicitPortStr ? Number(explicitPortStr) : Number(parsed.port || 0);
    if (!explicitPortStr || !Number.isInteger(port) || port < 1 || port > 65535) {
        return { isValid: false, error: 'proxyUrl must include an explicit port between 1 and 65535' };
    }

    if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
        return { isValid: false, error: 'proxyUrl must not contain a path, query string, or fragment' };
    }

    const hostPart = formatHostForUrl(rawHost);
    const sanitizedUrl = `${scheme}//${hostPart}:${port}`;
    const hasCredentials = Boolean(parsed.username || parsed.password);
    let username = '';
    let password = '';
    if (hasCredentials) {
        try {
            username = decodeURIComponent(parsed.username || '');
            password = decodeURIComponent(parsed.password || '');
        } catch (_) {
            username = parsed.username || '';
            password = parsed.password || '';
        }
    }

    const effectiveUrl = hasCredentials
        ? `${scheme}//${encodeURIComponent(username)}:${encodeURIComponent(password)}@${hostPart}:${port}`
        : sanitizedUrl;
    const maskedUrl = hasCredentials ? `${scheme}//***@${hostPart}:${port}` : sanitizedUrl;

    return {
        isValid: true,
        scheme,
        host: rawHost,
        hostPart,
        port,
        sanitizedUrl,
        effectiveUrl,
        maskedUrl,
        hasCredentials,
        username,
        password,
    };
}

function splitNoProxyItems(value) {
    if (!value) return [];
    if (Array.isArray(value)) {
        const out = [];
        for (const item of value) {
            if (typeof item === 'string') {
                out.push(...splitNoProxyItems(item));
            }
        }
        return out;
    }
    if (typeof value !== 'string') return [];
    return value
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

function doesNoProxyMatchOAuthHost(rule) {
    let normalized = String(rule || '').trim().toLowerCase();
    if (!normalized) return false;
    if (normalized === '*') return true;
    if (normalized.startsWith('*.')) {
        normalized = normalized.slice(2);
    }
    const colon = normalized.lastIndexOf(':');
    if (colon > 0 && !normalized.startsWith('[')) {
        normalized = normalized.slice(0, colon);
    }
    normalized = normalized.replace(/^\.+/, '');
    if (!normalized) return false;
    for (const host of OAUTH_TEST_HOSTS) {
        if (host === normalized || host.endsWith('.' + normalized)) {
            return true;
        }
    }
    return false;
}

function mergeNoProxy(configNoProxy, existingNoProxy) {
    const merged = [];
    const seen = new Set();

    const add = (raw) => {
        const item = String(raw || '').trim();
        if (!item) return;
        const key = item.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            merged.push(item);
        }
    };

    for (const req of REQUIRED_LOCAL_NO_PROXY) {
        add(req);
    }
    for (const item of splitNoProxyItems(configNoProxy)) {
        add(item);
    }
    for (const item of splitNoProxyItems(existingNoProxy)) {
        add(item);
    }

    const bypassingOAuth = merged.filter(doesNoProxyMatchOAuthHost);
    return {
        items: merged,
        value: merged.join(','),
        bypassingOAuth,
    };
}

function buildChromiumBypassRules(noProxyItems) {
    const out = [];
    const seen = new Set();
    const add = (rule) => {
        const item = String(rule || '').trim();
        if (!item) return;
        const key = item.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            out.push(item);
        }
    };

    add('localhost');
    add('127.0.0.1');
    add('::1');
    add('[::1]');
    add('<local>');

    for (const raw of noProxyItems || []) {
        const item = String(raw || '').trim();
        if (!item) continue;
        if (item.startsWith('.') && item.length > 1) {
            add('*' + item);
        } else {
            add(item);
        }
    }
    return out.join(',');
}

function loadProxyConfig(configPath) {
    const resolvedPath = configPath || getDefaultConfigPath();
    if (!fs.existsSync(resolvedPath)) {
        return { exists: false, enabled: false, configPath: resolvedPath, reason: 'config_missing' };
    }
    let rawText;
    try {
        rawText = fs.readFileSync(resolvedPath, 'utf8');
        if (rawText.charCodeAt(0) === 0xFEFF) {
            rawText = rawText.slice(1);
        }
    } catch (err) {
        return {
            exists: true,
            enabled: false,
            configPath: resolvedPath,
            reason: 'read_error',
            error: maskSensitiveText(err && err.message),
        };
    }

    let parsedJson;
    try {
        parsedJson = JSON.parse(rawText);
    } catch (err) {
        return {
            exists: true,
            enabled: false,
            configPath: resolvedPath,
            reason: 'invalid_json',
            error: maskSensitiveText(err && err.message),
        };
    }

    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
        return {
            exists: true,
            enabled: false,
            configPath: resolvedPath,
            reason: 'invalid_schema',
            error: 'proxy config must be a JSON object',
        };
    }

    const enabled = parsedJson.enabled !== false;
    if (!enabled) {
        return {
            exists: true,
            enabled: false,
            configPath: resolvedPath,
            reason: 'disabled',
        };
    }

    const proxy = validateAndNormalizeProxyUrl(parsedJson.proxyUrl);
    if (!proxy.isValid) {
        return {
            exists: true,
            enabled: false,
            configPath: resolvedPath,
            reason: 'invalid_proxy_url',
            error: proxy.error,
        };
    }

    return {
        exists: true,
        enabled: true,
        configPath: resolvedPath,
        proxy,
        noProxy: parsedJson.noProxy,
        mergeProcessNoProxy: parsedJson.mergeProcessNoProxy !== false,
        applyToDefaultSession: parsedJson.applyToDefaultSession !== false,
        applyToLanguageServer: parsedJson.applyToLanguageServer !== false,
    };
}

function ensureProxyAuthHandler(proxy) {
    if (!proxy || !proxy.hasCredentials) {
        activeProxyAuth = null;
        return;
    }
    activeProxyAuth = {
        host: proxy.host.toLowerCase(),
        port: proxy.port,
        username: proxy.username,
        password: proxy.password,
    };
    if (proxyAuthHandlerRegistered) return;
    proxyAuthHandlerRegistered = true;
    try {
        const electron = require('electron');
        if (electron && electron.app && typeof electron.app.on === 'function') {
            electron.app.on('login', (event, _webContents, _details, authInfo, callback) => {
                if (!activeProxyAuth || !authInfo || !authInfo.isProxy) {
                    return;
                }
                const reqHost = String(authInfo.host || '').replace(/^\[|\]$/g, '').toLowerCase();
                if (reqHost === activeProxyAuth.host && Number(authInfo.port) === activeProxyAuth.port) {
                    event.preventDefault();
                    callback(activeProxyAuth.username, activeProxyAuth.password);
                }
            });
        }
    } catch (_) {
        // Non-Electron test context or unavailable app API.
    }
}

async function configureDefaultSessionProxy(defaultSession, options = {}) {
    const logger = options.logger || console;
    const cfg = loadProxyConfig(options.configPath);

    if (!cfg.exists) {
        logger.info(`[agy-proxy] config not found (${cfg.configPath}); leaving defaultSession proxy unchanged.`);
        return { applied: false, reason: cfg.reason, configPath: cfg.configPath };
    }
    if (!cfg.enabled) {
        if (cfg.reason === 'disabled') {
            logger.info(`[agy-proxy] disabled in ${cfg.configPath}; leaving defaultSession proxy unchanged.`);
        } else {
            logger.warn(`[agy-proxy] invalid config (${cfg.reason}): ${maskSensitiveText(cfg.error || '')}`);
        }
        return { applied: false, reason: cfg.reason, configPath: cfg.configPath };
    }
    if (!cfg.applyToDefaultSession) {
        logger.info('[agy-proxy] applyToDefaultSession=false; skipping defaultSession proxy.');
        return { applied: false, reason: 'session_disabled', configPath: cfg.configPath };
    }
    if (!defaultSession || typeof defaultSession.setProxy !== 'function') {
        logger.warn('[agy-proxy] defaultSession.setProxy is unavailable.');
        return { applied: false, reason: 'no_session', configPath: cfg.configPath };
    }

    const existingNoProxy = cfg.mergeProcessNoProxy
        ? (process.env.NO_PROXY || process.env.no_proxy || '')
        : '';
    const merged = mergeNoProxy(cfg.noProxy, existingNoProxy);
    const bypassRules = buildChromiumBypassRules(merged.items);

    if (merged.bypassingOAuth.length > 0) {
        logger.warn(`[agy-proxy] WARN: NO_PROXY contains rule(s) that may bypass Google OAuth: ${merged.bypassingOAuth.join(', ')}`);
    }

    ensureProxyAuthHandler(cfg.proxy);

    const proxyRules = cfg.proxy.scheme === 'socks5h:'
        ? `socks5://${cfg.proxy.hostPart}:${cfg.proxy.port}`
        : cfg.proxy.sanitizedUrl;

    try {
        await defaultSession.setProxy({
            mode: 'fixed_servers',
            proxyRules,
            proxyBypassRules: bypassRules,
        });
    } catch (err) {
        logger.error(`[agy-proxy] defaultSession.setProxy failed: ${maskSensitiveText(err && err.message)}`);
        return { applied: false, reason: 'set_proxy_failed', error: maskSensitiveText(err && err.message) };
    }

    const resolutions = {};
    if (typeof defaultSession.resolveProxy === 'function') {
        const probes = [
            ['oauth2', 'https://oauth2.googleapis.com/'],
            ['loopbackV4', 'http://127.0.0.1:80/'],
            ['localhost', 'http://localhost:80/'],
            ['loopbackV6', 'http://[::1]:80/'],
        ];
        for (const [key, probeUrl] of probes) {
            try {
                resolutions[key] = maskSensitiveText(await defaultSession.resolveProxy(probeUrl));
            } catch (_) {
                resolutions[key] = 'unknown';
            }
        }
    }

    logger.info(
        `[agy-proxy] defaultSession configured -> ${cfg.proxy.maskedUrl}` +
        ` | bypass=${bypassRules}` +
        (resolutions.oauth2
            ? ` | resolve(oauth2)=${resolutions.oauth2}, resolve(127.0.0.1)=${resolutions.loopbackV4}, resolve(localhost)=${resolutions.localhost}, resolve([::1])=${resolutions.loopbackV6}`
            : '')
    );

    return {
        applied: true,
        configPath: cfg.configPath,
        maskedUrl: cfg.proxy.maskedUrl,
        proxyRules,
        proxyBypassRules: bypassRules,
        resolutions,
    };
}

function collectAndStripProxyKeys(env) {
    const existingNoProxyParts = [];
    for (const key of Object.keys(env)) {
        const upper = key.toUpperCase();
        if (upper === 'NO_PROXY') {
            if (typeof env[key] === 'string' && env[key].trim()) {
                existingNoProxyParts.push(env[key]);
            }
            delete env[key];
        } else if (upper === 'HTTP_PROXY' || upper === 'HTTPS_PROXY') {
            delete env[key];
        }
    }
    return existingNoProxyParts.join(',');
}

function applyLanguageServerProxyEnv(env, options = {}) {
    const logger = options.logger || console;
    if (!env || typeof env !== 'object') {
        return { applied: false, reason: 'invalid_env' };
    }

    const cfg = loadProxyConfig(options.configPath);
    if (!cfg.exists) {
        logger.info(`[agy-proxy] config not found (${cfg.configPath}); leaving languageServer env unchanged.`);
        return { applied: false, reason: cfg.reason, configPath: cfg.configPath };
    }
    if (!cfg.enabled) {
        if (cfg.reason === 'disabled') {
            logger.info(`[agy-proxy] disabled in ${cfg.configPath}; leaving languageServer env unchanged.`);
        } else {
            logger.warn(`[agy-proxy] invalid config (${cfg.reason}): ${maskSensitiveText(cfg.error || '')}`);
        }
        return { applied: false, reason: cfg.reason, configPath: cfg.configPath };
    }
    if (!cfg.applyToLanguageServer) {
        logger.info('[agy-proxy] applyToLanguageServer=false; skipping languageServer env.');
        return { applied: false, reason: 'ls_disabled', configPath: cfg.configPath };
    }

    const existingNoProxy = collectAndStripProxyKeys(env);
    const merged = mergeNoProxy(
        cfg.noProxy,
        cfg.mergeProcessNoProxy ? existingNoProxy : ''
    );

    if (merged.bypassingOAuth.length > 0) {
        logger.warn(`[agy-proxy] WARN: languageServer NO_PROXY contains rule(s) that may bypass Google OAuth: ${merged.bypassingOAuth.join(', ')}`);
    }

    env.HTTP_PROXY = cfg.proxy.effectiveUrl;
    env.HTTPS_PROXY = cfg.proxy.effectiveUrl;
    env.NO_PROXY = merged.value;

    logger.info(
        `[agy-proxy] languageServer env configured -> HTTP_PROXY/HTTPS_PROXY=${cfg.proxy.maskedUrl}` +
        ` | NO_PROXY=${merged.value}`
    );

    return {
        applied: true,
        configPath: cfg.configPath,
        maskedUrl: cfg.proxy.maskedUrl,
        noProxy: merged.value,
        bypassingOAuth: merged.bypassingOAuth,
    };
}

module.exports = {
    REQUIRED_LOCAL_NO_PROXY,
    getDefaultConfigPath,
    maskSensitiveText,
    validateAndNormalizeProxyUrl,
    mergeNoProxy,
    buildChromiumBypassRules,
    loadProxyConfig,
    configureDefaultSessionProxy,
    applyLanguageServerProxyEnv,
};
