'use strict';

const { execFile } = require('node:child_process');
const { NEW_CHAT_ADAPTER_HINT, createPetCommandMessage } = require('./protocol');

const WINDOWS_GEMINI_APP_ID = 'com.google.gemini.windows';

const ACTION_IDS = Object.freeze({
  NEW_CHAT: 'new-chat',
  OPEN_GEMINI: 'open-gemini',
  GEMINI_LIVE: 'gemini-live',
  RETURN_TO_DOCK: 'return-to-dock',
  MEOW: 'meow',
});

const MENU_LABELS = Object.freeze({
  NEW_CHAT: '\u65b0\u5efa Antigravity \u5bf9\u8bdd',
  OPEN_GEMINI: '\u6253\u5f00 Gemini',
  GEMINI_LIVE: '\u53cc\u5de5\u5b9e\u65f6\u8bed\u97f3',
  GEMINI_LIVE_UNAVAILABLE: '\u53cc\u5de5\u5b9e\u65f6\u8bed\u97f3\uff08\u672a\u8fde\u63a5\u5bbf\u4e3b\uff09',
  RETURN_TO_DOCK: '\u8fd4\u56de\u5bf9\u8bdd\u6846',
  MEOW: '\u55b5\u545c',
});

const VISIBLE_MESSAGES = Object.freeze({
  GEMINI_LIVE_UNAVAILABLE:
    '\u53cc\u5de5\u5b9e\u65f6\u8bed\u97f3\u672a\u5c31\u7eea\uff08\u8bf7\u901a\u8fc7 Antigravity \u5bbf\u4e3b\u8fde\u63a5\u53f3\u4e0b\u89d2\u7d2b\u8272\u58f0\u6ce2\u6309\u94ae\uff09',
  GEMINI_OPENED: '\u5df2\u8bf7\u6c42\u6253\u5f00 Windows \u539f\u751f Gemini',
  GEMINI_OPEN_FAILED: '\u6253\u5f00\u539f\u751f Gemini \u5931\u8d25',
  NEW_CHAT_DEMO_SIGNALED:
    '\u5df2\u5411\u6f14\u793a\u5bbf\u4e3b\u53d1\u9001\u300c\u65b0\u5efa\u5bf9\u8bdd\u300d\u4fe1\u53f7\uff08\u771f\u5b9e\u5bbf\u4e3b\u9002\u914d\u5668\u672a\u5b89\u88c5\uff09',
  NEW_CHAT_HOST_SIGNALED: '\u5df2\u5411\u5f53\u524d\u8fde\u63a5\u5bbf\u4e3b\u53d1\u9001\u300c\u65b0\u5efa\u5bf9\u8bdd\u300d\u547d\u4ee4',
  NEW_CHAT_HOST_DISCONNECTED:
    '\u672a\u8fde\u63a5\u53d7\u9650\u5bbf\u4e3b\uff0c\u672a\u53d1\u9001\u65b0\u5efa\u5bf9\u8bdd\u547d\u4ee4',
  RETURN_TO_DOCK: '\u6b63\u5728\u8fd4\u56de\u5bf9\u8bdd\u6846',
  MEOW_PLAYED: '\u55b5\u545c~',
  MEOW_MISSING: '\u55b5\u545c\uff08\u97f3\u9891\u7d20\u6750\u7f3a\u5931\uff0c\u5df2\u9759\u9ed8\u56de\u843d\uff09',
});

function defaultCapabilities() {
  return {
    geminiLive: {
      verified: false,
      provider: null,
      reason: 'no-verified-windows-entry',
    },
    newChat: {
      installed: false,
      mode: 'demo-harness',
      accessibleName: NEW_CHAT_ADAPTER_HINT.accessibleName,
      commandSemantics: NEW_CHAT_ADAPTER_HINT.commandSemantics,
    },
  };
}

function launchWindowsGeminiApp({
  platform = process.platform,
  appId = WINDOWS_GEMINI_APP_ID,
  execFileFn = execFile,
} = {}) {
  if (platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      status: 'unsupported-platform',
      appId,
      command: null,
      args: [],
      error: `unsupported platform: ${platform}`,
    });
  }

  const targetArg = `shell:AppsFolder\\${appId}`;
  return new Promise((resolve) => {
    try {
      execFileFn('explorer.exe', [targetArg], { windowsHide: true }, (err) => {
        // On Windows, explorer.exe commonly returns exit code 1 after delegating
        // a shell:AppsFolder launch to the existing Explorer shell process.
        const isExplorerDelegateSuccess =
          Boolean(err) &&
          err.code === 1 &&
          !err.killed &&
          !err.signal;
        if (err && !isExplorerDelegateSuccess) {
          resolve({
            ok: false,
            status: 'launch-error',
            appId,
            command: 'explorer.exe',
            args: [targetArg],
            error: err.message || String(err),
          });
          return;
        }
        resolve({
          ok: true,
          status: 'launched',
          appId,
          command: 'explorer.exe',
          args: [targetArg],
          error: null,
        });
      });
    } catch (err) {
      resolve({
        ok: false,
        status: 'launch-exception',
        appId,
        command: 'explorer.exe',
        args: [targetArg],
        error: err.message || String(err),
      });
    }
  });
}

class PetActionDispatcher {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.execFileFn = options.execFileFn || execFile;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.capabilities = {
      ...defaultCapabilities(),
      ...(options.capabilities || {}),
    };
    this.geminiLiveProvider =
      options.geminiLiveProvider && typeof options.geminiLiveProvider.invoke === 'function'
        ? options.geminiLiveProvider
        : null;
    this.isHostConnected =
      typeof options.isHostConnected === 'function' ? options.isHostConnected : () => true;
    this.emitHostCommand =
      typeof options.emitHostCommand === 'function' ? options.emitHostCommand : () => false;
    this.onReturnToDock =
      typeof options.onReturnToDock === 'function' ? options.onReturnToDock : () => ({ accepted: false });
    this.onPlayAudio =
      typeof options.onPlayAudio === 'function' ? options.onPlayAudio : () => ({ played: false, reason: 'no-audio-handler' });
    this.seqCounter = 0;
  }

  updateCapabilities(patch) {
    if (!patch || typeof patch !== 'object') {
      return this.getCapabilities();
    }
    if (patch.geminiLive && typeof patch.geminiLive === 'object') {
      this.capabilities.geminiLive = {
        ...this.capabilities.geminiLive,
        ...patch.geminiLive,
        verified: patch.geminiLive.verified === true,
      };
    }
    if (patch.newChat && typeof patch.newChat === 'object') {
      this.capabilities.newChat = {
        ...this.capabilities.newChat,
        ...patch.newChat,
      };
    }
    return this.getCapabilities();
  }

  getCapabilities() {
    return {
      geminiLive: { ...this.capabilities.geminiLive },
      newChat: { ...this.capabilities.newChat },
    };
  }

  isGeminiLiveAvailable() {
    return Boolean(
      this.capabilities.geminiLive &&
      this.capabilities.geminiLive.verified === true &&
      (this.geminiLiveProvider || this.capabilities.geminiLive.provider === 'host-command')
    );
  }

  getMenuItems({ phase = 'desktop' } = {}) {
    const liveReady = this.isGeminiLiveAvailable();
    return [
      {
        id: ACTION_IDS.NEW_CHAT,
        label: MENU_LABELS.NEW_CHAT,
        enabled: true,
        accelerator: null,
      },
      {
        id: ACTION_IDS.OPEN_GEMINI,
        label: MENU_LABELS.OPEN_GEMINI,
        enabled: true,
        accelerator: null,
      },
      {
        id: ACTION_IDS.GEMINI_LIVE,
        label: liveReady ? MENU_LABELS.GEMINI_LIVE : MENU_LABELS.GEMINI_LIVE_UNAVAILABLE,
        // Keep clickable so users and keyboard navigation get an explicit visible unavailable result.
        enabled: true,
        available: liveReady,
        accelerator: null,
      },
      { type: 'separator' },
      {
        id: ACTION_IDS.RETURN_TO_DOCK,
        label: MENU_LABELS.RETURN_TO_DOCK,
        enabled: phase !== 'dock',
        accelerator: null,
      },
      {
        id: ACTION_IDS.MEOW,
        label: MENU_LABELS.MEOW,
        enabled: true,
        accelerator: null,
      },
    ];
  }

  nextSeq() {
    this.seqCounter += 1;
    return this.seqCounter;
  }

  async execute(actionId) {
    const ts = this.now();

    if (actionId === ACTION_IDS.NEW_CHAT) {
      const hostConnected = Boolean(this.isHostConnected());
      const adapterInstalled = Boolean(this.capabilities.newChat && this.capabilities.newChat.installed);
      if (!hostConnected) {
        return {
          ok: false,
          action: ACTION_IDS.NEW_CHAT,
          status: 'host-not-connected',
          scope: 'connected-host',
          hostAdapterInstalled: adapterInstalled,
          adapterHint: { ...NEW_CHAT_ADAPTER_HINT },
          visibleMessage: VISIBLE_MESSAGES.NEW_CHAT_HOST_DISCONNECTED,
          ts,
        };
      }

      const cmdMsg = createPetCommandMessage({
        command: 'new-chat',
        scope: 'connected-host',
        adapterHint: {
          accessibleName: this.capabilities.newChat.accessibleName || NEW_CHAT_ADAPTER_HINT.accessibleName,
          commandSemantics: this.capabilities.newChat.commandSemantics || NEW_CHAT_ADAPTER_HINT.commandSemantics,
        },
        seq: this.nextSeq(),
        ts,
      });

      const delivered = Boolean(this.emitHostCommand(cmdMsg));
      return {
        ok: delivered,
        action: ACTION_IDS.NEW_CHAT,
        status: delivered
          ? (adapterInstalled ? 'host-signaled' : 'demo-signaled-adapter-uninstalled')
          : 'host-delivery-failed',
        scope: 'connected-host',
        hostAdapterInstalled: adapterInstalled,
        commandMessage: cmdMsg,
        visibleMessage: adapterInstalled
          ? VISIBLE_MESSAGES.NEW_CHAT_HOST_SIGNALED
          : VISIBLE_MESSAGES.NEW_CHAT_DEMO_SIGNALED,
        ts,
      };
    }

    if (actionId === ACTION_IDS.OPEN_GEMINI) {
      const launch = await launchWindowsGeminiApp({
        platform: this.platform,
        appId: WINDOWS_GEMINI_APP_ID,
        execFileFn: this.execFileFn,
      });
      return {
        ok: launch.ok,
        action: ACTION_IDS.OPEN_GEMINI,
        status: launch.status,
        appId: WINDOWS_GEMINI_APP_ID,
        command: launch.command,
        args: launch.args,
        error: launch.error,
        dictationTriggered: false,
        microphoneRequested: false,
        visibleMessage: launch.ok
          ? VISIBLE_MESSAGES.GEMINI_OPENED
          : `${VISIBLE_MESSAGES.GEMINI_OPEN_FAILED} (${launch.status})`,
        ts,
      };
    }

    if (actionId === ACTION_IDS.GEMINI_LIVE) {
      // Never substitute dictation (^Shift+D) or request microphone permission.
      if (!this.isGeminiLiveAvailable()) {
        return {
          ok: false,
          action: ACTION_IDS.GEMINI_LIVE,
          status: 'unavailable',
          reason:
            (this.capabilities.geminiLive && this.capabilities.geminiLive.reason) ||
            'no-verified-windows-entry',
          dictationTriggered: false,
          microphoneRequested: false,
          visibleMessage: VISIBLE_MESSAGES.GEMINI_LIVE_UNAVAILABLE,
          ts,
        };
      }

      if (this.geminiLiveProvider) {
        const providerRes = await this.geminiLiveProvider.invoke({ ts });
        return {
          ok: Boolean(providerRes && providerRes.ok),
          action: ACTION_IDS.GEMINI_LIVE,
          status: (providerRes && providerRes.status) || 'invoked',
          provider: this.capabilities.geminiLive.provider || 'injected',
          dictationTriggered: false,
          microphoneRequested: false,
          visibleMessage:
            (providerRes && providerRes.visibleMessage) || 'Gemini Live \u5df2\u901a\u8fc7\u5df2\u9a8c\u8bc1\u5165\u53e3\u89e6\u53d1',
          ts,
        };
      }

      const cmdMsg = createPetCommandMessage({
        command: 'gemini-live',
        scope: 'connected-host',
        seq: this.nextSeq(),
        ts,
      });
      const delivered = Boolean(this.emitHostCommand(cmdMsg));
      return {
        ok: delivered,
        action: ACTION_IDS.GEMINI_LIVE,
        status: delivered ? 'host-signaled' : 'host-delivery-failed',
        provider: 'host-command',
        commandMessage: cmdMsg,
        dictationTriggered: false,
        microphoneRequested: false,
        visibleMessage: delivered
          ? '\u5df2\u89e6\u53d1 Antigravity \u53cc\u5de5\u5b9e\u65f6\u8bed\u97f3'
          : VISIBLE_MESSAGES.GEMINI_LIVE_UNAVAILABLE,
        ts,
      };
    }

    if (actionId === ACTION_IDS.RETURN_TO_DOCK) {
      const res = this.onReturnToDock('menu-return-to-dock');
      return {
        ok: Boolean(res && res.accepted),
        action: ACTION_IDS.RETURN_TO_DOCK,
        status: res && res.accepted ? 'returning' : 'ignored',
        reactionCancelled: Boolean(res && res.reactionCancelled),
        visibleMessage: VISIBLE_MESSAGES.RETURN_TO_DOCK,
        ts,
      };
    }

    if (actionId === ACTION_IDS.MEOW) {
      const meowPool = ['meowSoft', 'meowCurious', 'meowShort'];
      const pickedMeow = meowPool[this.seqCounter % meowPool.length];
      this.seqCounter += 1;
      const audioRes = this.onPlayAudio(pickedMeow, 'menu-meow');
      return {
        ok: true,
        action: ACTION_IDS.MEOW,
        status: audioRes && audioRes.played ? 'played' : 'fallback-silent',
        audioKey: 'meowSoft',
        audioUrl: (audioRes && audioRes.url) || null,
        played: Boolean(audioRes && audioRes.played),
        reason: (audioRes && audioRes.reason) || null,
        visibleMessage:
          audioRes && audioRes.played
            ? VISIBLE_MESSAGES.MEOW_PLAYED
            : VISIBLE_MESSAGES.MEOW_MISSING,
        ts,
      };
    }

    return {
      ok: false,
      action: String(actionId),
      status: 'unknown-action',
      visibleMessage: null,
      ts,
    };
  }
}

module.exports = {
  WINDOWS_GEMINI_APP_ID,
  ACTION_IDS,
  MENU_LABELS,
  VISIBLE_MESSAGES,
  defaultCapabilities,
  launchWindowsGeminiApp,
  PetActionDispatcher,
};
