'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
if (!process.versions.electron) {
  console.error('hakimi-pet prototype main.js must be launched with Electron (e.g. `npx electron .`).');
  process.exit(1);
}
const { app, BrowserWindow, Menu, ipcMain, screen } = require('electron');
const { PetRuntimeCoordinator } = require('./src/pet-runtime');
const { LocalIpcServer, LocalIpcClient } = require('./src/ipc-transport');
const { HostLifecycleGuard } = require('./src/host-lifecycle');
const { HostHttpBridge } = require('./src/host-bridge');
const {
  MESSAGE_TYPES,
  createHostSyncMessage,
  createHostCommandAckMessage,
} = require('./src/protocol');
const { formatLocalDateKey, isAllowedLocalPulseUrl } = require('./src/quota-hover');

function parseCliArgs(argv) {
  const args = {
    pipe: process.env.HAKIMI_PET_PIPE || null,
    token: process.env.HAKIMI_PET_TOKEN || null,
    hostPid: process.env.HAKIMI_HOST_PID ? Number(process.env.HAKIMI_HOST_PID) : null,
    assets: process.env.HAKIMI_PET_ASSETS || null,
    pulseUrl: process.env.HAKIMI_PULSE_URL || null,
    renderMode: 'four-state-3d',
    hostBridge: process.env.HAKIMI_HOST_BRIDGE === '1',
    noDemoHost: process.env.HAKIMI_NO_DEMO_HOST === '1',
    bridgeFile: process.env.HAKIMI_BRIDGE_FILE || null,
    idleActivityDelayMs: process.env.HAKIMI_IDLE_ACTIVITY_DELAY_MS
      ? Number(process.env.HAKIMI_IDLE_ACTIVITY_DELAY_MS)
      : null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--pipe' && argv[i + 1]) {
      args.pipe = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--token' && argv[i + 1]) {
      args.token = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--host-pid' && argv[i + 1]) {
      args.hostPid = Number(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--assets' && argv[i + 1]) {
      args.assets = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--pulse-url' && argv[i + 1]) {
      args.pulseUrl = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--host-bridge') {
      args.hostBridge = true;
    } else if (argv[i] === '--no-demo-host') {
      args.noDemoHost = true;
    } else if (argv[i] === '--bridge-file' && argv[i + 1]) {
      args.bridgeFile = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--idle-activity-delay-ms' && argv[i + 1]) {
      args.idleActivityDelayMs = Number(argv[i + 1]);
      i += 1;
    }
  }
  return args;
}

const cli = parseCliArgs(process.argv);
const isSidecarMode = Boolean(cli.pipe && cli.token);

// Enforce single prototype application instance to guarantee at most one pet window.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let hostWindow = null;
let coordinator = null;
let localServer = null;
let localClient = null;
let hostBridge = null;
let lifecycleGuard = null;
let pulseRefreshTimer = null;
let hostSeq = 0;
let demoNewChatCount = 0;
let isShuttingDown = false;

function buildDemoQuotaSample(kind = 'normal') {
  const today = formatLocalDateKey(Date.now());
  const yesterday = formatLocalDateKey(Date.now() - 86400000);
  if (kind === 'zero') {
    return {
      quota: {
        activePool: {
          key: 'gemini',
          window5h: { remainingPct: 100 },
          windowWeekly: { remainingPct: 96 },
        },
      },
      trend7d: {
        days: [
          { date: yesterday, total: 18400 },
          { date: today, total: 0 },
        ],
      },
    };
  }
  if (kind === 'weekly-only') {
    return {
      quota: {
        activePool: {
          key: 'gemini',
          window5h: null,
          windowWeekly: { remainingPct: 88 },
        },
      },
      trend7d: {
        days: [{ date: yesterday, total: 12000 }],
      },
    };
  }
  if (kind === 'empty') {
    return null;
  }
  return {
    quota: {
      activePool: {
        key: 'gemini',
        window5h: { remainingPct: 78 },
        windowWeekly: { remainingPct: 91 },
      },
    },
    trend7d: {
      days: [
        { date: yesterday, total: 31200 },
        { date: today, total: 42500 },
      ],
    },
  };
}

function getDisplayWorkAreaForPoint(point) {
  const display = point
    ? screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) })
    : screen.getPrimaryDisplay();
  return display ? display.workArea : null;
}

function createPetBrowserWindow(winOpts) {
  const win = new BrowserWindow({
    x: winOpts.x,
    y: winOpts.y,
    width: winOpts.width,
    height: winOpts.height,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    movable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    focusable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload-pet.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'renderer', 'pet.html'));

  win.on('blur', () => {
    if (coordinator && !isShuttingDown) {
      coordinator.handlePetBlur();
    }
  });

  win.webContents.on('did-finish-load', () => {
    if (coordinator && !win.isDestroyed()) {
      win.webContents.send('pet:snapshot', coordinator.getSnapshot());
    }
  });

  return win;
}

function createDemoHostWindow() {
  const primary = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    x: primary.x + 80,
    y: primary.y + 80,
    width: 640,
    height: 560,
    title: 'Hakimi Pet Prototype Host Harness',
    webPreferences: {
      preload: path.join(__dirname, 'preload-host.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'host.html'));
  const notifyBoundsChanged = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('host:bounds-changed', win.getContentBounds());
    }
  };
  win.on('move', notifyBoundsChanged);
  win.on('resize', notifyBoundsChanged);
  win.on('closed', () => {
    hostWindow = null;
    shutdownAll('host-window-closed');
  });

  return win;
}

async function shutdownAll(reason) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  if (pulseRefreshTimer) {
    clearInterval(pulseRefreshTimer);
    pulseRefreshTimer = null;
  }
  if (lifecycleGuard) {
    lifecycleGuard.stop();
  }
  if (localClient) {
    localClient.close();
  }
  if (localServer) {
    await localServer.shutdown(reason);
  }
  if (hostBridge) {
    await hostBridge.stop();
    hostBridge = null;
  }
  if (coordinator) {
    coordinator.dispose(reason);
  }
  if (hostWindow && !hostWindow.isDestroyed()) {
    hostWindow.destroy();
  }
  app.quit();
}

function popupNativeContextMenu() {
  if (!coordinator) {
    return;
  }
  const win = coordinator.getPetWindow();
  if (!win || win.isDestroyed()) {
    return;
  }
  const items = coordinator.getContextMenuItems();
  const template = items.map((item) => {
    if (item.type === 'separator') {
      return { type: 'separator' };
    }
    if (item.type === 'checkbox') {
      return {
        label: item.label,
        type: 'checkbox',
        checked: Boolean(item.checked),
        click: (menuItem) => {
          coordinator.setSoundEnabled(Boolean(menuItem.checked));
        },
      };
    }
    if (item.sizes) {
      return { label: item.label, submenu: item.sizes.map((percent) => ({
        label: `${percent}%`, type: 'radio', checked: percent === item.value,
        click: () => coordinator.setPetSize(percent),
      })) };
    }
    return {
      label: item.label,
      enabled: item.enabled !== false,
      click: () => {
        void coordinator.executeAction(item.id);
      },
    };
  });
  const menu = Menu.buildFromTemplate(template);
  menu.popup({
    window: win,
    callback: () => {
      if (coordinator && !isShuttingDown) {
        coordinator.setMenuOpen(false);
      }
    },
  });
}

function registerIpcHandlers() {
  ipcMain.on('pet:hover-hit', (_event, isOpaque) => {
    if (coordinator) {
      coordinator.handlePetHoverHit(Boolean(isOpaque));
    }
  });

  ipcMain.on('pet:pointer-down', (_event, payload) => {
    if (!coordinator) {
      return;
    }
    const pt = screen.getCursorScreenPoint();
    coordinator.handlePetPress(pt, payload ? payload.gestureId : null);
  });

  ipcMain.on('pet:pointer-move', (_event, payload) => {
    if (!coordinator) {
      return;
    }
    const pt = screen.getCursorScreenPoint();
    coordinator.handlePointerMove(pt, payload ? payload.gestureId : null);
  });

  ipcMain.on('pet:pointer-up', (_event, payload) => {
    if (!coordinator) {
      return;
    }
    const pt = screen.getCursorScreenPoint();
    coordinator.handlePointerRelease(pt, payload ? payload.gestureId : null);
  });

  ipcMain.on('pet:cancel', (_event, reason) => {
    if (coordinator) {
      coordinator.handleCancel(typeof reason === 'string' ? reason : 'pet-cancel');
    }
  });

  ipcMain.on('pet:open-context-menu', () => {
    popupNativeContextMenu();
  });

  ipcMain.handle('pet:execute-action', async (_event, actionId) => {
    if (!coordinator) {
      return null;
    }
    return coordinator.executeAction(actionId);
  });

  ipcMain.handle('pet:get-glb-model', () => {
    return coordinator ? coordinator.getGlbModelBase64() : null;
  });

  ipcMain.on('host:dock-rect', (_event, dockRect) => {
    if (!coordinator || !dockRect) {
      return;
    }
    let resolvedRect = dockRect;
    if (dockRect.relativeToContent && hostWindow && !hostWindow.isDestroyed()) {
      const content = hostWindow.getContentBounds();
      resolvedRect = {
        x: Math.round(content.x + dockRect.x),
        y: Math.round(content.y + dockRect.y),
        width: Math.round(dockRect.width),
        height: Math.round(dockRect.height),
      };
    }
    hostSeq += 1;
    const msg = createHostSyncMessage({
      phase: undefined,
      state: undefined,
      dockRect: resolvedRect,
      seq: hostSeq,
    });
    if (localServer) {
      localServer.send(msg);
    } else {
      coordinator.applyHostMessage(msg, 'host');
    }
  });

  ipcMain.on('host:sync', (_event, raw) => {
    if (!coordinator) {
      return;
    }
    const payload = { ...raw };
    if (payload.seq === undefined) {
      hostSeq += 1;
      payload.seq = hostSeq;
    }
    if (localServer) {
      localServer.send(payload);
    } else {
      coordinator.applyHostMessage(payload, 'host');
    }
  });

  ipcMain.on('host:quota-sample', (_event, sampleKind) => {
    if (!coordinator) {
      return;
    }
    hostSeq += 1;
    const msg = createHostSyncMessage({
      phase: undefined,
      state: undefined,
      quotaPayload: buildDemoQuotaSample(sampleKind),
      seq: hostSeq,
    });
    if (localServer) {
      localServer.send(msg);
    } else {
      coordinator.applyHostMessage(msg, 'host');
    }
  });

  ipcMain.handle('host:execute-action', async (_event, actionId) => {
    if (!coordinator) {
      return null;
    }
    return coordinator.executeAction(actionId);
  });

  ipcMain.on('host:press', (_event, payload) => {
    if (!coordinator) {
      return;
    }
    const pt = payload && payload.pointer ? payload.pointer : screen.getCursorScreenPoint();
    coordinator.handleHostPress(pt, payload ? payload.gestureId : null);
  });

  ipcMain.on('host:release', (_event, payload) => {
    if (!coordinator) {
      return;
    }
    const pt = payload && payload.pointer ? payload.pointer : screen.getCursorScreenPoint();
    coordinator.handlePointerRelease(pt, payload ? payload.gestureId : null);
  });

  ipcMain.on('host:cancel', (_event, reason) => {
    if (!coordinator) {
      return;
    }
    hostSeq += 1;
    const msg = {
      type: MESSAGE_TYPES.HOST_CANCEL,
      cancel: true,
      reason: typeof reason === 'string' ? reason : 'host-ui-cancel',
      seq: hostSeq,
      ts: Date.now(),
    };
    if (localServer) {
      localServer.send(msg);
    } else {
      coordinator.applyHostMessage(msg, 'host');
    }
  });

  ipcMain.on('host:shutdown-demo', () => {
    shutdownAll('host-ui-shutdown');
  });

  ipcMain.handle('host:get-snapshot', () => {
    return coordinator ? coordinator.getSnapshot() : null;
  });
}

function detectLocalPulseMetricsUrl() {
  try {
    const portFile = path.join(
      os.homedir(),
      '.gemini',
      'config',
      'plugins',
      'gemini-pulse',
      'sidecars',
      'pulse',
      'port.txt',
    );
    if (!fs.existsSync(portFile)) return null;
    const raw = fs.readFileSync(portFile, 'utf8').trim();
    if (!/^\d{1,5}$/.test(raw)) return null;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return `http://127.0.0.1:${port}/api/metrics`;
  } catch (_err) {
    return null;
  }
}

async function boot() {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const initialPulseCandidate = cli.pulseUrl || detectLocalPulseMetricsUrl();
  const safePulseUrl = isAllowedLocalPulseUrl(initialPulseCandidate) ? initialPulseCandidate : null;

  coordinator = new PetRuntimeCoordinator({
    workArea: primaryWorkArea,
    assetsDir: cli.assets,
    pulseUrl: safePulseUrl,
    renderMode: cli.renderMode,
    idleActivityDelayMs: cli.idleActivityDelayMs,
    createPetWindow: createPetBrowserWindow,
    getCursorScreenPoint: () => screen.getCursorScreenPoint(),
    getDisplayWorkArea: getDisplayWorkAreaForPoint,
    isHostConnected: () =>
      Boolean((localClient && localClient.handshakeComplete) || (hostBridge && hostBridge.hasConnectedHost())),
    emitToPetRenderer: (snapshot) => {
      const win = coordinator ? coordinator.getPetWindow() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send('pet:snapshot', snapshot);
      }
    },
    emitAudioCommand: (audioPayload) => {
      const win = coordinator ? coordinator.getPetWindow() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send('pet:play-audio', audioPayload);
      }
    },
    emitGazeUpdate: (gazePayload) => {
      const win = coordinator ? coordinator.getPetWindow() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send('pet:gaze', gazePayload);
      }
    },
    emitToHost: (eventMsg) => {
      if (hostBridge) {
        hostBridge.sendPetEvent(eventMsg);
      }
      if (localClient) {
        localClient.send(eventMsg);
      }
      if (hostWindow && !hostWindow.isDestroyed()) {
        hostWindow.webContents.send('host:pet-event', eventMsg);
      }
    },
  });

  registerIpcHandlers();

  const refreshPulseNow = (force) => {
    if (!coordinator || isShuttingDown) return;
    if (!cli.pulseUrl) {
      const latestUrl = detectLocalPulseMetricsUrl();
      if (latestUrl && isAllowedLocalPulseUrl(latestUrl) && coordinator.quotaHover) {
        coordinator.quotaHover.pulseUrl = latestUrl;
      }
    }
    if (coordinator.quotaHover && coordinator.quotaHover.pulseUrl) {
      void coordinator.refreshQuotaIfStale(force);
    }
  };
  refreshPulseNow(true);
  pulseRefreshTimer = setInterval(() => refreshPulseNow(false), 15000);
  if (typeof pulseRefreshTimer.unref === 'function') {
    pulseRefreshTimer.unref();
  }

  if (isSidecarMode) {
    // External host sidecar mode: connect to local named pipe / unix socket and guard host PID.
    localClient = new LocalIpcClient({
      ipcPath: cli.pipe,
      sessionToken: cli.token,
      petPid: process.pid,
    });
    lifecycleGuard = new HostLifecycleGuard({
      hostPid: Number.isInteger(cli.hostPid) ? cli.hostPid : null,
      pollIntervalMs: 500,
      onReclaim: (reason) => {
        shutdownAll(reason);
      },
    });
    lifecycleGuard.attachIpcClient(localClient);
    localClient.on('message', (msg) => {
      coordinator.applyHostMessage(msg, 'host');
    });

    try {
      const ack = await localClient.connect(3000);
      if (ack && ack.initial) {
        coordinator.applyHostMessage(ack.initial, 'host');
      }
      if (!lifecycleGuard.hostPid && Number.isInteger(ack && ack.hostPid)) {
        lifecycleGuard.hostPid = ack.hostPid;
      }
      lifecycleGuard.start();
    } catch (_err) {
      await shutdownAll('ipc-connect-failed');
    }
    return;
  }

  if (cli.hostBridge) {
    hostBridge = new HostHttpBridge({
      coordinator,
      bridgeFilePath: cli.bridgeFile || undefined,
    });
    await hostBridge.start();
    if (cli.noDemoHost) {
      coordinator.ensurePetWindow();
      return;
    }
  }

  // Standalone prototype harness mode: host and pet communicate over a real local named pipe.
  localServer = new LocalIpcServer({
    hostPid: process.pid,
    getInitialSync: () => ({
      type: MESSAGE_TYPES.HOST_SYNC,
      phase: 'dock',
      state: 'idle',
      dockRect: coordinator.getSnapshot().dockRect,
      quotaPayload: safePulseUrl ? undefined : buildDemoQuotaSample('normal'),
      capabilities: {
        geminiLive: {
          verified: false,
          provider: null,
          reason: 'no-verified-windows-entry',
        },
        newChat: {
          installed: false,
          mode: 'demo-harness',
          accessibleName: '\u65b0\u5efa\u5bf9\u8bdd',
          commandSemantics: 'antigravity.newChat',
        },
      },
      seq: 1,
      ts: Date.now(),
    }),
  });
  const serverInfo = await localServer.start();
  hostSeq = 1;

  localServer.on('message', (msg) => {
    if (hostWindow && !hostWindow.isDestroyed()) {
      hostWindow.webContents.send('host:ipc-log', { direction: 'pet->host', msg });
    }
    if (msg && msg.type === MESSAGE_TYPES.PET_COMMAND && msg.command === 'new-chat') {
      demoNewChatCount += 1;
      hostSeq += 1;
      const ack = createHostCommandAckMessage({
        requestId: msg.requestId,
        command: 'new-chat',
        status: 'demo-simulated',
        accepted: true,
        dryRun: true,
        reason: 'real-host-adapter-not-installed',
        detail: `\u6f14\u793a\u5bbf\u4e3b\u5df2\u6a21\u62df\u65b0\u5efa\u5bf9\u8bdd #${demoNewChatCount}\uff08\u771f\u5b9e\u5bbf\u4e3b\u9002\u914d\u5668\u672a\u5b89\u88c5\uff09`,
        seq: hostSeq,
      });
      localServer.send(ack);
      if (hostWindow && !hostWindow.isDestroyed()) {
        hostWindow.webContents.send('host:command-received', {
          count: demoNewChatCount,
          command: msg,
          ack,
        });
      }
    }
  });

  localClient = new LocalIpcClient({
    ipcPath: serverInfo.ipcPath,
    sessionToken: serverInfo.sessionToken,
    petPid: process.pid,
  });
  lifecycleGuard = new HostLifecycleGuard({
    hostPid: process.pid,
    pollIntervalMs: 1000,
    onReclaim: (reason) => {
      shutdownAll(reason);
    },
  });
  lifecycleGuard.attachIpcClient(localClient);
  localClient.on('message', (msg) => {
    if (hostWindow && !hostWindow.isDestroyed()) {
      hostWindow.webContents.send('host:ipc-log', { direction: 'host->pet', msg });
    }
    coordinator.applyHostMessage(msg, 'host');
  });

  const ack = await localClient.connect(3000);
  if (ack && ack.initial) {
    coordinator.applyHostMessage(ack.initial, 'host');
  }
  coordinator.ensurePetWindow();
  hostWindow = createDemoHostWindow();
}

app.on('second-instance', () => {
  if (hostWindow && !hostWindow.isDestroyed()) {
    if (hostWindow.isMinimized()) {
      hostWindow.restore();
    }
    hostWindow.focus();
  }
});

app.on('before-quit', () => {
  if (!isShuttingDown) {
    shutdownAll('app-before-quit');
  }
});

if (gotSingleInstanceLock) {
  app.whenReady().then(boot);
}
