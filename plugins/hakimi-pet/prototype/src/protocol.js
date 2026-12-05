'use strict';

const PHASES = Object.freeze(['dock', 'press', 'air', 'settle', 'desktop', 'return']);
const STATES = Object.freeze(['idle', 'think', 'type', 'done']);
const HOST_COMMANDS = Object.freeze(['new-chat', 'gemini-live']);

const MESSAGE_TYPES = Object.freeze({
  HANDSHAKE_HELLO: 'handshake:hello',
  HANDSHAKE_ACK: 'handshake:ack',
  HOST_SYNC: 'host:sync',
  HOST_CANCEL: 'host:cancel',
  HOST_SHUTDOWN: 'host:shutdown',
  HOST_COMMAND_ACK: 'host:command-ack',
  PET_EVENT: 'pet:event',
  PET_STATE: 'pet:state',
  PET_COMMAND: 'pet:command',
});

const NEW_CHAT_ADAPTER_HINT = Object.freeze({
  accessibleName: '\u65b0\u5efa\u5bf9\u8bdd',
  commandSemantics: 'antigravity.newChat',
});

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizePoint(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
    return null;
  }
  return { x: raw.x, y: raw.y };
}

function normalizeRect(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  if (
    !isFiniteNumber(raw.x) ||
    !isFiniteNumber(raw.y) ||
    !isFiniteNumber(raw.width) ||
    !isFiniteNumber(raw.height) ||
    raw.width <= 0 ||
    raw.height <= 0
  ) {
    return null;
  }
  return {
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
  };
}

function isValidPhase(phase) {
  return typeof phase === 'string' && PHASES.includes(phase);
}

function isValidState(state) {
  return typeof state === 'string' && STATES.includes(state);
}

function isValidHostCommand(command) {
  return typeof command === 'string' && HOST_COMMANDS.includes(command);
}

function normalizeCapabilities(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const caps = {};
  if (raw.geminiLive && typeof raw.geminiLive === 'object') {
    caps.geminiLive = {
      verified: raw.geminiLive.verified === true,
      provider: typeof raw.geminiLive.provider === 'string' ? raw.geminiLive.provider : null,
      reason: typeof raw.geminiLive.reason === 'string' ? raw.geminiLive.reason : null,
    };
  }
  if (raw.newChat && typeof raw.newChat === 'object') {
    caps.newChat = {
      installed: raw.newChat.installed === true,
      mode: typeof raw.newChat.mode === 'string' ? raw.newChat.mode : 'uninstalled',
      accessibleName:
        typeof raw.newChat.accessibleName === 'string'
          ? raw.newChat.accessibleName
          : NEW_CHAT_ADAPTER_HINT.accessibleName,
      commandSemantics:
        typeof raw.newChat.commandSemantics === 'string'
          ? raw.newChat.commandSemantics
          : NEW_CHAT_ADAPTER_HINT.commandSemantics,
    };
  }
  return caps;
}

// Normalizes either the minimal host contract payload
// { phase, state, pointer, dockRect } or a full enveloped IPC message.
function normalizeProtocolMessage(raw, fallbackType = MESSAGE_TYPES.HOST_SYNC) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'message must be an object' };
  }

  const type = typeof raw.type === 'string' ? raw.type : fallbackType;
  const msg = {
    type,
    seq: isFiniteNumber(raw.seq) ? raw.seq : null,
    ts: isFiniteNumber(raw.ts) ? raw.ts : null,
    expiresAt: isFiniteNumber(raw.expiresAt) ? raw.expiresAt : null,
    gestureId: typeof raw.gestureId === 'string' && raw.gestureId.length > 0 ? raw.gestureId : null,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    action: typeof raw.action === 'string' ? raw.action : null,
    cancel: raw.cancel === true,
    sessionToken: typeof raw.sessionToken === 'string' ? raw.sessionToken : null,
    coordinateSpace: 'electron-dip',
    command: null,
    scope: typeof raw.scope === 'string' ? raw.scope : null,
    requestId: typeof raw.requestId === 'string' ? raw.requestId : null,
    adapterHint: null,
    status: typeof raw.status === 'string' ? raw.status : null,
    dryRun: raw.dryRun === true,
    detail: typeof raw.detail === 'string' ? raw.detail : null,
    quotaPayload: null,
    capabilities: null,
  };

  if (raw.command !== undefined && raw.command !== null) {
    if (!isValidHostCommand(raw.command)) {
      return { ok: false, error: `invalid host command: ${String(raw.command)}` };
    }
    msg.command = raw.command;
  }

  if (raw.adapterHint && typeof raw.adapterHint === 'object') {
    msg.adapterHint = {
      accessibleName:
        typeof raw.adapterHint.accessibleName === 'string' ? raw.adapterHint.accessibleName : null,
      commandSemantics:
        typeof raw.adapterHint.commandSemantics === 'string' ? raw.adapterHint.commandSemantics : null,
    };
  }

  if (raw.quotaPayload !== undefined) {
    if (raw.quotaPayload !== null && typeof raw.quotaPayload !== 'object') {
      return { ok: false, error: 'invalid quotaPayload' };
    }
    msg.quotaPayload = raw.quotaPayload;
    msg.hasQuotaPayload = true;
  } else if (raw.quota !== undefined && (raw.quota === null || typeof raw.quota === 'object')) {
    msg.quotaPayload = raw.quota;
    msg.hasQuotaPayload = true;
  } else {
    msg.hasQuotaPayload = false;
  }

  if (raw.capabilities !== undefined && raw.capabilities !== null) {
    msg.capabilities = normalizeCapabilities(raw.capabilities);
  }

  if (raw.phase !== undefined) {
    if (!isValidPhase(raw.phase)) {
      return { ok: false, error: `invalid phase: ${String(raw.phase)}` };
    }
    msg.phase = raw.phase;
  } else {
    msg.phase = null;
  }

  if (raw.state !== undefined) {
    if (!isValidState(raw.state)) {
      return { ok: false, error: `invalid state: ${String(raw.state)}` };
    }
    msg.state = raw.state;
  } else {
    msg.state = null;
  }

  if (raw.pointer !== undefined && raw.pointer !== null) {
    const pointer = normalizePoint(raw.pointer);
    if (!pointer) {
      return { ok: false, error: 'invalid pointer DIP coordinates' };
    }
    msg.pointer = pointer;
  } else {
    msg.pointer = null;
  }

  if (raw.dockRect !== undefined && raw.dockRect !== null) {
    const dockRect = normalizeRect(raw.dockRect);
    if (!dockRect) {
      return { ok: false, error: 'invalid dockRect DIP bounds' };
    }
    msg.dockRect = dockRect;
  } else {
    msg.dockRect = null;
  }

  if (raw.workArea !== undefined && raw.workArea !== null) {
    const workArea = normalizeRect(raw.workArea);
    if (!workArea) {
      return { ok: false, error: 'invalid workArea DIP bounds' };
    }
    msg.workArea = workArea;
  } else {
    msg.workArea = null;
  }

  if (raw.windowPos !== undefined && raw.windowPos !== null) {
    const windowPos = normalizePoint(raw.windowPos);
    if (!windowPos) {
      return { ok: false, error: 'invalid windowPos DIP coordinates' };
    }
    msg.windowPos = windowPos;
  } else {
    msg.windowPos = null;
  }

  return { ok: true, message: msg };
}

function createHostSyncMessage({
  phase,
  state,
  pointer = null,
  dockRect = null,
  workArea = null,
  quotaPayload = undefined,
  capabilities = null,
  seq = null,
  ts = Date.now(),
  expiresAt = null,
  gestureId = null,
  cancel = false,
  reason = null,
}) {
  const payload = {
    type: cancel ? MESSAGE_TYPES.HOST_CANCEL : MESSAGE_TYPES.HOST_SYNC,
    phase,
    state,
    pointer,
    dockRect,
    workArea,
    capabilities,
    seq,
    ts,
    expiresAt,
    gestureId,
    cancel,
    reason,
    coordinateSpace: 'electron-dip',
  };
  if (quotaPayload !== undefined) {
    payload.quotaPayload = quotaPayload;
  }
  return payload;
}

function createPetEventMessage({
  action,
  phase,
  state,
  pointer = null,
  dockRect = null,
  windowPos = null,
  dockSnapCandidate = false,
  reactionKey = null,
  seq = null,
  ts = Date.now(),
  gestureId = null,
  reason = null,
}) {
  return {
    type: MESSAGE_TYPES.PET_EVENT,
    action,
    phase,
    state,
    pointer,
    dockRect,
    windowPos,
    dockSnapCandidate: Boolean(dockSnapCandidate),
    reactionKey,
    seq,
    ts,
    gestureId,
    reason,
    coordinateSpace: 'electron-dip',
  };
}

function createPetCommandMessage({
  command,
  scope = 'connected-host',
  requestId = null,
  adapterHint = null,
  seq = null,
  ts = Date.now(),
}) {
  if (!isValidHostCommand(command)) {
    throw new Error(`unsupported host command: ${String(command)}`);
  }
  const resolvedHint =
    adapterHint ||
    (command === 'new-chat' ? { ...NEW_CHAT_ADAPTER_HINT } : null);

  return {
    type: MESSAGE_TYPES.PET_COMMAND,
    command,
    scope: scope || 'connected-host',
    requestId: requestId || `cmd-${ts}-${seq || 0}`,
    adapterHint: resolvedHint,
    seq,
    ts,
    coordinateSpace: 'electron-dip',
  };
}

function createHostCommandAckMessage({
  requestId,
  command,
  status = 'accepted',
  accepted = true,
  dryRun = false,
  reason = null,
  detail = null,
  seq = null,
  ts = Date.now(),
}) {
  return {
    type: MESSAGE_TYPES.HOST_COMMAND_ACK,
    requestId,
    command,
    status,
    accepted: Boolean(accepted),
    dryRun: Boolean(dryRun),
    reason,
    detail,
    seq,
    ts,
  };
}

module.exports = {
  PHASES,
  STATES,
  HOST_COMMANDS,
  MESSAGE_TYPES,
  NEW_CHAT_ADAPTER_HINT,
  isFiniteNumber,
  normalizePoint,
  normalizeRect,
  isValidPhase,
  isValidState,
  isValidHostCommand,
  normalizeCapabilities,
  normalizeProtocolMessage,
  createHostSyncMessage,
  createPetEventMessage,
  createPetCommandMessage,
  createHostCommandAckMessage,
};
