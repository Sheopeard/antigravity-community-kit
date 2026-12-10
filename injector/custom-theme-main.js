'use strict';

// Antigravity custom theme + localization + telemetry port mount module.
// Injected into app.asar/dist/custom-theme-main.js by patch_asar_stable.py.
//
// Design notes:
//  - attach() is called from dist/utils.js createWindow() BEFORE win.loadURL(),
//    so the 'dom-ready' listener is registered before the first navigation.
//  - Assets live under ~/.gemini/antigravity/custom_theme/app so updates never
//    delete them.
//  - Telemetry port is discovered in the main process from
//    ~/.gemini/config/plugins/gemini-pulse/sidecars/pulse/port.txt and pushed
//    to renderers on dom-ready, on bounded startup backoff if Sidecar starts
//    slightly later, and on port.txt change (zero continuous polling).

const { app, BaseWindow, BrowserWindow, ipcMain, Menu, shell, clipboard } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const assetDirs = [
    path.join(os.homedir(), '.gemini', 'antigravity', 'custom_theme', 'app'),
];

const TELEMETRY_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'gemini-pulse', 'sidecars', 'pulse');
const TELEMETRY_PORT_FILE = path.join(TELEMETRY_DIR, 'port.txt');
const CUSTOM_THEME_ROOT = path.join(os.homedir(), '.gemini', 'antigravity', 'custom_theme');
const PET_BRIDGE_FILE = path.join(CUSTOM_THEME_ROOT, 'pet_bridge.json');
const PET_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'hakimi-pet');
const PET_PLUGIN_HOST = path.join(PET_PLUGIN_DIR, 'plugin-host.js');
const PLUGINS_CONFIG_FILE = path.join(os.homedir(), '.gemini', 'config', 'config.json');

const CHANNEL = 'custom-theme:set-mode:v1';

const attached = new WeakSet();
const activeContents = new Set();
let ipcReady = false;

let knownTelemetryPort = null;
let knownPetBridge = null;
let embeddedPetHost = null;
let embeddedPetStarting = null;
let petAutoStopTimer = null;
let petQuitFallbackTimer = null;
let portWatch = null;
let petBridgeWatch = null;
let watchDebounce = null;
let petBridgeDebounce = null;
let retryTimer = null;
let retryStep = 0;
const RETRY_DELAYS = [500, 1000, 1500, 2000, 3000, 5000, 5000, 5000];

function ensureIpc() {
    if (ipcReady) return;
    ipcReady = true;
    try {
        ipcMain.handle(CHANNEL, () => 'paper');
    } catch (_) {
        // Channel already registered - harmless.
    }
}

function readAsset(name) {
    for (const dir of assetDirs) {
        try {
            const file = path.join(dir, name);
            if (fs.existsSync(file)) {
                return fs.readFileSync(file, 'utf8');
            }
        } catch (error) {
            console.error('[agy-theme] read asset:', error.message);
        }
    }
    return null;
}

function parsePortFile() {
    try {
        if (!fs.existsSync(TELEMETRY_PORT_FILE)) return null;
        const raw = fs.readFileSync(TELEMETRY_PORT_FILE, 'utf8').trim();
        if (!/^\d{1,5}$/.test(raw)) return null;
        const port = Number(raw);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
        return port;
    } catch (_) {
        return null;
    }
}

function checkHealth(port) {
    return new Promise((resolve) => {
        if (!port) { resolve(false); return; }
        let settled = false;
        const done = (ok) => {
            if (settled) return;
            settled = true;
            resolve(ok);
        };
        const req = http.get(
            { hostname: '127.0.0.1', port, path: '/healthz', timeout: 700 },
            (res) => {
                res.resume();
                done(res.statusCode === 200);
            }
        );
        req.on('timeout', () => { req.destroy(); done(false); });
        req.on('error', () => done(false));
    });
}

function pushPortToAll(port) {
    if (!port) return;
    for (const wc of Array.from(activeContents)) {
        if (!wc || (wc.isDestroyed && wc.isDestroyed())) {
            activeContents.delete(wc);
            continue;
        }
        wc.executeJavaScript(
            `window.__agySetTelemetryPort && window.__agySetTelemetryPort(${port});`,
            true
        ).catch(() => {});
    }
}

function parsePetBridgeFile() {
    try {
        if (!fs.existsSync(PET_BRIDGE_FILE)) return null;
        const parsed = JSON.parse(fs.readFileSync(PET_BRIDGE_FILE, 'utf8'));
        if (!parsed || typeof parsed !== 'object') return null;
        const port = Number(parsed.port);
        const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
        if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) return null;
        return { port, token };
    } catch (_) {
        return null;
    }
}

function pushPetBridgeToAll(info) {
    const payload = info ? JSON.stringify({ port: info.port, token: info.token }) : 'null';
    for (const wc of Array.from(activeContents)) {
        if (!wc || (wc.isDestroyed && wc.isDestroyed())) {
            activeContents.delete(wc);
            continue;
        }
        wc.executeJavaScript(
            `window.__agySetPetBridge && window.__agySetPetBridge(${payload});`,
            true
        ).catch(() => {});
    }
}

function isPetPluginEnabled() {
    try {
        if (!fs.existsSync(PET_PLUGIN_HOST)) return false;
        if (fs.existsSync(PLUGINS_CONFIG_FILE)) {
            const cfg = JSON.parse(fs.readFileSync(PLUGINS_CONFIG_FILE, 'utf8'));
            const entry = cfg && cfg.plugins && cfg.plugins['hakimi-pet'];
            if (entry && entry.enabled === false) return false;
        }
        return true;
    } catch (_) {
        return fs.existsSync(PET_PLUGIN_HOST);
    }
}

function registerPetAuxWindow(win) {
    try {
        const hw = require('./hubWindows');
        if (hw && typeof hw.registerAuxWindow === 'function') {
            hw.registerAuxWindow(win);
        }
    } catch (_) {}
}

function focusOrCreateHostWindow(options = {}) {
    const mode = options && options.mode === 'toggle' ? 'toggle' : 'show';
    try {
        const utils = require('./utils');
        const ls = require('./languageServer');
        const wins = typeof utils.getLocalHubWindows === 'function' ? utils.getLocalHubWindows() : [];
        if (wins.length > 0) {
            const hostWin = wins[0];
            if (mode === 'toggle' && !hostWin.isMinimized() && hostWin.isVisible() && hostWin.isFocused()) {
                hostWin.minimize();
                return { ok: true, action: 'minimized' };
            }
            if (hostWin.isMinimized()) hostWin.restore();
            hostWin.show();
            if (process.platform === 'win32' && typeof hostWin.setAlwaysOnTop === 'function') {
                const wasOnTop = typeof hostWin.isAlwaysOnTop === 'function' ? hostWin.isAlwaysOnTop() : false;
                if (!wasOnTop) {
                    hostWin.setAlwaysOnTop(true);
                    setTimeout(() => {
                        try {
                            if (!hostWin.isDestroyed()) hostWin.setAlwaysOnTop(false);
                        } catch (_) {}
                    }, 60);
                }
            }
            hostWin.focus();
            try { app.focus({ steal: true }); } catch (_) {}
            return { ok: true, action: 'focused' };
        }
        const port = ls && typeof ls.getLsPort === 'function' ? ls.getLsPort() : 0;
        if (typeof utils.showOrCreateWindow === 'function') {
            utils.showOrCreateWindow(port);
            try { app.focus({ steal: true }); } catch (_) {}
            return { ok: true, action: 'created' };
        }
    } catch (err) {
        console.error('[agy-theme] focusOrCreateHostWindow error:', err && err.message);
    }
    return { ok: false, action: 'unavailable' };
}

async function ensureEmbeddedPetPlugin() {
    if (!isPetPluginEnabled()) return null;
    if (embeddedPetHost && typeof embeddedPetHost.isRunning === 'function' && embeddedPetHost.isRunning()) {
        return embeddedPetHost.getBridgeInfo();
    }
    if (embeddedPetStarting) return embeddedPetStarting;
    embeddedPetStarting = (async () => {
        try {
            const mod = require(PET_PLUGIN_HOST);
            if (!mod || typeof mod.start !== 'function') return null;
            embeddedPetHost = mod;
            const info = await mod.start({
                assetsDir: path.join(PET_PLUGIN_DIR, 'assets'),
                getTelemetryPort: () => knownTelemetryPort,
                registerAuxWindow: registerPetAuxWindow,
                focusOrCreateHostWindow: focusOrCreateHostWindow,
            });
            return info && info.port && info.token ? info : null;
        } catch (err) {
            console.error('[agy-theme] embedded hakimi-pet start failed:', err && err.message);
            return null;
        } finally {
            embeddedPetStarting = null;
        }
    })();
    return embeddedPetStarting;
}

async function refreshPetBridge() {
    let candidate = parsePetBridgeFile();
    if (candidate && await checkHealth(candidate.port)) {
        const changed =
            !knownPetBridge ||
            knownPetBridge.port !== candidate.port ||
            knownPetBridge.token !== candidate.token;
        knownPetBridge = candidate;
        if (changed) pushPetBridgeToAll(candidate);
        return candidate;
    }
    // Auto-mount embedded hakimi-pet plugin inside Antigravity main process if installed & enabled
    const embedded = await ensureEmbeddedPetPlugin();
    if (embedded && await checkHealth(embedded.port)) {
        const changed =
            !knownPetBridge ||
            knownPetBridge.port !== embedded.port ||
            knownPetBridge.token !== embedded.token;
        knownPetBridge = embedded;
        if (changed) pushPetBridgeToAll(embedded);
        return embedded;
    }
    if (knownPetBridge !== null) {
        knownPetBridge = null;
        pushPetBridgeToAll(null);
    }
    return null;
}

function ensurePetBridgeWatcher() {
    if (petBridgeWatch) return;
    try {
        if (!fs.existsSync(CUSTOM_THEME_ROOT)) return;
        petBridgeWatch = fs.watch(CUSTOM_THEME_ROOT, { persistent: false }, (_event, filename) => {
            if (filename && String(filename) !== 'pet_bridge.json') return;
            if (petBridgeDebounce) clearTimeout(petBridgeDebounce);
            petBridgeDebounce = setTimeout(() => {
                petBridgeDebounce = null;
                void refreshPetBridge();
            }, 250);
        });
        petBridgeWatch.on('error', () => {
            try { petBridgeWatch.close(); } catch (_) {}
            petBridgeWatch = null;
        });
    } catch (_) {
        petBridgeWatch = null;
    }
}

function stopRetry() {
    if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
    }
    retryStep = 0;
}

function scheduleProbe() {
    if (retryTimer || activeContents.size === 0) return;
    if (retryStep >= RETRY_DELAYS.length) return;
    const delay = RETRY_DELAYS[retryStep++];
    retryTimer = setTimeout(async () => {
        retryTimer = null;
        if (activeContents.size === 0) return;
        const candidate = parsePortFile();
        if (candidate && await checkHealth(candidate)) {
            knownTelemetryPort = candidate;
            pushPortToAll(candidate);
            stopRetry();
            return;
        }
        scheduleProbe();
    }, delay);
}

async function refreshTelemetryPort() {
    const candidate = parsePortFile();
    if (candidate && await checkHealth(candidate)) {
        const changed = knownTelemetryPort !== candidate;
        knownTelemetryPort = candidate;
        stopRetry();
        if (changed) pushPortToAll(candidate);
        return candidate;
    }
    knownTelemetryPort = null;
    scheduleProbe();
    return null;
}

function ensurePortWatcher() {
    if (portWatch) return;
    try {
        if (!fs.existsSync(TELEMETRY_DIR)) return;
        portWatch = fs.watch(TELEMETRY_DIR, { persistent: false }, (_event, filename) => {
            if (filename && String(filename) !== 'port.txt') return;
            if (watchDebounce) clearTimeout(watchDebounce);
            watchDebounce = setTimeout(() => {
                watchDebounce = null;
                void refreshTelemetryPort();
            }, 300);
        });
        portWatch.on('error', () => {
            try { portWatch.close(); } catch (_) {}
            portWatch = null;
        });
    } catch (_) {
        portWatch = null;
    }
}

function isRunInBackgroundEnabled() {
    try {
        let storagePath = '';
        try {
            const paths = require('./paths');
            if (paths && typeof paths.getAppStoragePath === 'function') {
                storagePath = paths.getAppStoragePath();
            }
        } catch (_) {}
        if (!storagePath && app && typeof app.getPath === 'function') {
            storagePath = path.join(app.getPath('userData'), 'app_storage.json');
        }
        if (storagePath && fs.existsSync(storagePath)) {
            const parsed = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
            if (parsed && Object.prototype.hasOwnProperty.call(parsed, 'runInBackground')) {
                const val = parsed.runInBackground;
                if (val === true || val === 'true') return true;
                if (val === false || val === 'false') return false;
            }
        }
    } catch (_) {}
    // Matches Antigravity SettingsService DEFAULTS: true on macOS, false on Windows/Linux.
    return process.platform === 'darwin';
}

function getRemainingNonPetWindows(petWin) {
    const unique = new Set();
    try {
        if (BrowserWindow && typeof BrowserWindow.getAllWindows === 'function') {
            for (const w of BrowserWindow.getAllWindows()) unique.add(w);
        }
    } catch (_) {}
    try {
        if (BaseWindow && typeof BaseWindow.getAllWindows === 'function') {
            for (const w of BaseWindow.getAllWindows()) unique.add(w);
        }
    } catch (_) {}
    const remaining = [];
    for (const w of unique) {
        if (!w || (typeof w.isDestroyed === 'function' && w.isDestroyed())) continue;
        if (petWin && w === petWin) continue;
        remaining.push(w);
    }
    return remaining;
}

function cancelPendingPetAutoStop() {
    if (petAutoStopTimer) {
        clearTimeout(petAutoStopTimer);
        petAutoStopTimer = null;
    }
    if (petQuitFallbackTimer) {
        clearTimeout(petQuitFallbackTimer);
        petQuitFallbackTimer = null;
    }
}

function schedulePetCleanupIfHostClosed() {
    cancelPendingPetAutoStop();
    if (activeContents.size > 0) return;
    if (isRunInBackgroundEnabled()) return;
    if (!embeddedPetHost || typeof embeddedPetHost.stop !== 'function') return;

    // Wait briefly so reloads / window handoffs are never interrupted.
    petAutoStopTimer = setTimeout(() => {
        petAutoStopTimer = null;
        if (activeContents.size > 0) return;
        if (isRunInBackgroundEnabled()) return;

        const petWin = (embeddedPetHost && typeof embeddedPetHost.getPetWindow === 'function')
            ? embeddedPetHost.getPetWindow()
            : null;
        if (getRemainingNonPetWindows(petWin).length > 0) return;

        knownPetBridge = null;
        const hostToStop = embeddedPetHost;
        void Promise.resolve(hostToStop.stop('host-windows-closed')).catch(() => {});

        // Fallback in case Electron suppresses 'window-all-closed' after destroy() of a hidden window.
        petQuitFallbackTimer = setTimeout(() => {
            petQuitFallbackTimer = null;
            if (activeContents.size > 0) return;
            if (isRunInBackgroundEnabled()) return;
            if (getRemainingNonPetWindows(null).length > 0) return;
            try {
                if (app && typeof app.quit === 'function') {
                    app.quit();
                }
            } catch (_) {}
        }, 160);
    }, 80);
}

exports.attach = function attach(wc) {
    if (!wc || typeof wc !== 'object' || attached.has(wc)) return;
    attached.add(wc);
    activeContents.add(wc);
    cancelPendingPetAutoStop();
    ensureIpc();
    ensurePortWatcher();
    ensurePetBridgeWatcher();

    wc.once('destroyed', () => {
        activeContents.delete(wc);
        if (activeContents.size === 0) {
            stopRetry();
            if (watchDebounce) { clearTimeout(watchDebounce); watchDebounce = null; }
            if (petBridgeDebounce) { clearTimeout(petBridgeDebounce); petBridgeDebounce = null; }
            if (portWatch) { try { portWatch.close(); } catch (_) {} portWatch = null; }
            if (petBridgeWatch) { try { petBridgeWatch.close(); } catch (_) {} petBridgeWatch = null; }
            // Tear down embedded pet window when "Run in background" is OFF (Windows default)
            // so Electron triggers window-all-closed -> app.quit() cleanly without zombie processes.
            schedulePetCleanupIfHostClosed();
        }
    });

    let css = null;
    let js = null;
    let phrases = null;
    let savedPrefs = {};
    let loadedAt = 0;

    function loadAssets() {
        const rawSaved = readAsset('kit_prefs.json');
        try {
            const p = rawSaved ? JSON.parse(rawSaved) : {};
            savedPrefs = (p && typeof p === 'object') ? p : {};
        } catch (_) {
            savedPrefs = {};
        }
        if (css !== null && Date.now() - loadedAt < 3000) return true;
        css = readAsset('theme.css');
        js = readAsset('renderer.js');
        const rawDict = readAsset('localization_dict.json');
        try {
            phrases = rawDict ? JSON.parse(rawDict) : [];
        } catch (error) {
            console.error('[agy-theme] bad localization_dict.json:', error.message);
            phrases = [];
        }
        loadedAt = Date.now();
        return css !== null && js !== null;
    }

    let generation = 0;

    async function mount() {
        const gen = generation;
        if (wc.isDestroyed && wc.isDestroyed()) return;
        if (!loadAssets()) {
            console.error('[agy-theme] assets missing in', assetDirs.join(' | '));
            return;
        }
        try {
            const [port, petBridge] = await Promise.all([
                refreshTelemetryPort(),
                refreshPetBridge(),
            ]);
            if (gen !== generation) return;
            if (wc.isDestroyed && wc.isDestroyed()) return;
            await wc.insertCSS(css, { cssOrigin: 'user' });
            if (gen !== generation) return;
            if (wc.isDestroyed && wc.isDestroyed()) return;
            await wc.executeJavaScript(
                `(() => {
                    const AGY_PHRASES = ${JSON.stringify(phrases)};
                    const AGY_TELEMETRY_PORT = ${JSON.stringify(port)};
                    const AGY_PET_BRIDGE = ${JSON.stringify(petBridge)};
                    const AGY_SAVED_PREFS = ${JSON.stringify(savedPrefs)};
                    ${js}
                })()`,
                true
            );
        } catch (error) {
            console.error('[agy-theme] mount failed:', error && error.message);
        }
    }

    function normalizeLocalPathFromMenu(raw) {
        if (!raw || typeof raw !== 'string') return '';
        let s = raw.trim().replace(/^["'`]+|["'`]+$/g, '');
        if (/^file:\/\//i.test(s)) {
            try {
                const u = new URL(s);
                s = decodeURIComponent(u.pathname || '');
                if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(s)) s = s.slice(1);
            } catch (_) {
                s = s.replace(/^file:\/\/\/?/i, '');
                try { s = decodeURIComponent(s); } catch (_) {}
            }
        }
        s = s.replace(/#L?\d+(?:-L?\d+)?$/i, '').replace(/#.*$/, '').replace(/:(\d+)(?::\d+)?$/, '');
        if (process.platform === 'win32') s = s.replace(/\//g, '\\');
        return s;
    }

    // Native Electron context-menu fallback for file:/// links & selected local paths
    // (runs only when the renderer custom menu did not preventDefault)
    wc.on('context-menu', (event, params) => {
        try {
            const rawCandidate = (params.linkURL && /^file:\/\//i.test(params.linkURL))
                ? params.linkURL
                : ((params.selectionText && /^[A-Za-z]:[\\/][^\r\n]+$/.test(params.selectionText.trim()))
                    ? params.selectionText.trim()
                    : '');
            if (!rawCandidate) return;
            const filePath = normalizeLocalPathFromMenu(rawCandidate);
            if (!filePath || !fs.existsSync(filePath)) return;
            event.preventDefault();
            const isDir = (() => { try { return fs.statSync(filePath).isDirectory(); } catch (_) { return false; } })();
            const items = [
                {
                    label: isDir ? '打开文件夹' : '在文件夹中显示',
                    click: () => {
                        if (isDir) void shell.openPath(filePath);
                        else shell.showItemInFolder(filePath);
                    }
                },
                {
                    label: '用默认程序打开',
                    click: () => { void shell.openPath(filePath); }
                }
            ];
            if (process.platform === 'win32' && !isDir) {
                items.push({
                    label: '选择打开方式…',
                    click: () => {
                        execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', filePath], { windowsHide: false }, () => {});
                    }
                });
            }
            items.push(
                { type: 'separator' },
                {
                    label: '复制完整路径',
                    click: () => { clipboard.writeText(filePath); }
                }
            );
            if (params.selectionText) {
                items.push({
                    label: '复制选中文本',
                    click: () => { clipboard.writeText(params.selectionText); }
                });
            }
            Menu.buildFromTemplate(items).popup();
        } catch (_) {}
    });

    wc.on('dom-ready', () => {
        generation += 1;
        void mount();
    });
};
