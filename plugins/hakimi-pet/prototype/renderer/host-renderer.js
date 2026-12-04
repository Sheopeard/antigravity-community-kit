'use strict';

(function initHostRenderer() {
  const bridge = window.hakimiHostBridge;
  if (!bridge) {
    return;
  }

  const dockZone = document.getElementById('dock-zone');
  const dockLabel = document.getElementById('dock-label');
  const statusEl = document.getElementById('status');
  const metaStatusEl = document.getElementById('meta-status');
  const logEl = document.getElementById('log');

  let hostDragging = false;
  let activeGestureId = null;
  let gestureSeq = 0;
  let demoNewChatCount = 0;
  let lastMetaSnapshot = null;

  function appendLog(text) {
    const line = `[${new Date().toISOString().slice(11, 19)}] ${text}\n`;
    logEl.textContent = (logEl.textContent + line).slice(-6000);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function reportDockRect() {
    const rect = dockZone.getBoundingClientRect();
    bridge.sendDockRect({
      relativeToContent: true,
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
  }

  function updateMetaStatus(snapshot) {
    if (snapshot) {
      lastMetaSnapshot = snapshot;
    }
    const snap = lastMetaSnapshot;
    const assetMode = snap && snap.assets ? snap.assets.mode : 'placeholder';
    const lines = snap && snap.quotaHover && Array.isArray(snap.quotaHover.lines)
      ? snap.quotaHover.lines.join(' / ')
      : '-';
    metaStatusEl.textContent = `assets=${assetMode} | demoNewChat=${demoNewChatCount} | quota=${lines}`;
  }

  function updateStatus(info) {
    if (!info) {
      return;
    }
    const phase = info.phase || 'dock';
    const state = info.state || 'idle';
    const pos = info.windowPos ? `(${info.windowPos.x}, ${info.windowPos.y})` : '(n/a)';
    const reaction = info.reactionKey || (info.reaction && info.reaction.currentKey) || '-';
    statusEl.textContent = `phase=${phase} | state=${state} | reaction=${reaction} | petPos=${pos} | reason=${info.reason || info.lastTransitionReason || '-'}`;
    dockZone.classList.toggle('out', phase !== 'dock');
    dockZone.classList.toggle('snap-active', Boolean(info.dockSnapCandidate));
    dockLabel.textContent = phase === 'dock' ? 'Hold & Drag Out' : 'Drop Here to Dock';
    if (info.assets || info.quotaHover) {
      updateMetaStatus(info);
    }
  }

  dockZone.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    reportDockRect();
    hostDragging = true;
    gestureSeq += 1;
    activeGestureId = `host-g-${gestureSeq}`;
    try {
      dockZone.setPointerCapture(event.pointerId);
    } catch (_err) {
      // Ignore if pointer capture is unavailable.
    }
    bridge.press({ x: event.screenX, y: event.screenY }, activeGestureId);
    appendLog(`host:press gesture=${activeGestureId}`);
  });

  dockZone.addEventListener('pointerup', (event) => {
    if (!hostDragging) {
      return;
    }
    hostDragging = false;
    bridge.release({ x: event.screenX, y: event.screenY }, activeGestureId);
    appendLog(`host:release gesture=${activeGestureId}`);
    activeGestureId = null;
  });

  dockZone.addEventListener('pointercancel', () => {
    if (!hostDragging) {
      return;
    }
    hostDragging = false;
    activeGestureId = null;
    bridge.cancel('host-pointercancel');
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && hostDragging) {
      hostDragging = false;
      activeGestureId = null;
      bridge.cancel('host-escape');
    }
  });

  document.querySelectorAll('button[data-state]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const state = btn.getAttribute('data-state');
      bridge.sendSync({ state, ts: Date.now() });
      appendLog(`host:sync state=${state}`);
    });
  });

  document.querySelectorAll('button[data-quota]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sample = btn.getAttribute('data-quota');
      bridge.sendQuotaSample(sample);
      appendLog(`host:quota-sample ${sample}`);
      bridge.getSnapshot().then(updateMetaStatus);
    });
  });

  document.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const actionId = btn.getAttribute('data-action');
      const res = await bridge.executeAction(actionId);
      appendLog(`action:${actionId} status=${res ? res.status : 'null'} ok=${res ? res.ok : false}`);
      bridge.getSnapshot().then(updateStatus);
    });
  });

  document.getElementById('btn-recall').addEventListener('click', () => {
    bridge.sendSync({ phase: 'return', ts: Date.now() });
    appendLog('host:sync phase=return');
  });

  document.getElementById('btn-cancel').addEventListener('click', () => {
    bridge.cancel('host-button-cancel');
    appendLog('host:cancel');
  });

  document.getElementById('btn-stale').addEventListener('click', () => {
    bridge.sendSync({ phase: 'desktop', state: 'done', seq: 0, ts: Date.now() - 60000 });
    appendLog('host:sync stale test packet sent (seq=0)');
  });

  document.getElementById('btn-shutdown').addEventListener('click', () => {
    bridge.shutdownDemo();
  });

  bridge.onPetEvent((msg) => {
    updateStatus(msg);
  });

  bridge.onIpcLog((entry) => {
    appendLog(`${entry.direction} ${entry.msg.type} cmd=${entry.msg.command || '-'} phase=${entry.msg.phase || '-'} state=${entry.msg.state || '-'}`);
  });

  if (typeof bridge.onCommandReceived === 'function') {
    bridge.onCommandReceived((entry) => {
      demoNewChatCount = entry.count || demoNewChatCount + 1;
      appendLog(`demo-host handled scoped command=${entry.command.command} count=${demoNewChatCount} dryRun=${entry.ack.dryRun}`);
      updateMetaStatus(null);
    });
  }

  bridge.onBoundsChanged(() => {
    reportDockRect();
  });

  window.addEventListener('resize', reportDockRect);
  bridge.getSnapshot().then((snapshot) => {
    updateStatus(snapshot);
    reportDockRect();
  });
})();
