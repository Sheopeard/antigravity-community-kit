'use strict';

const {
  DEFAULT_GEOMETRY,
  createDefaultManifest,
  resolveVisualFrame,
} = require('./manifest');
const {
  MESSAGE_TYPES,
  normalizePoint,
  normalizeRect,
  normalizeProtocolMessage,
  isValidState,
} = require('./protocol');

const DEFAULT_CONFIG = Object.freeze({
  dragThresholdDip: 6,
  snapMarginDip: 18,
  settleDurationMs: 260,
  returnDurationMs: 180,
  maxMessageAgeMs: 5000,
});

function clamp(value, min, max) {
  if (max < min) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function rectCenter(rect) {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function isPointInRect(point, rect, margin = 0) {
  if (!point || !rect) {
    return false;
  }
  return (
    point.x >= rect.x - margin &&
    point.x <= rect.x + rect.width + margin &&
    point.y >= rect.y - margin &&
    point.y <= rect.y + rect.height + margin
  );
}

function computeCollarWindowPosition(pointer, geometry, workArea) {
  const rawX = Math.round(pointer.x - geometry.collarAnchor.x);
  const rawY = Math.round(pointer.y - geometry.collarAnchor.y);
  if (!workArea) {
    return { x: rawX, y: rawY };
  }
  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - geometry.windowWidth;
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - geometry.windowHeight;
  return {
    x: Math.round(clamp(rawX, minX, maxX)),
    y: Math.round(clamp(rawY, minY, maxY)),
  };
}

function computeDockWindowPosition(dockRect, geometry, workArea) {
  if (!dockRect) {
    return { x: 0, y: 0 };
  }
  const center = rectCenter(dockRect);
  const rawX = Math.round(center.x - geometry.seatAnchor.x);
  const rawY = Math.round(dockRect.y + dockRect.height - geometry.seatAnchor.y);
  if (!workArea) {
    return { x: rawX, y: rawY };
  }
  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - geometry.windowWidth;
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - geometry.windowHeight;
  return {
    x: Math.round(clamp(rawX, minX, maxX)),
    y: Math.round(clamp(rawY, minY, maxY)),
  };
}

class PetStateMachine {
  constructor(options = {}) {
    this.config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
    this.manifest = options.manifest || createDefaultManifest();
    this.geometry = { ...DEFAULT_GEOMETRY, ...(this.manifest.geometry || {}) };
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;

    this.phase = 'dock';
    this.state = isValidState(options.initialState) ? options.initialState : 'idle';
    this.pointer = null;
    this.dockRect = normalizeRect(options.dockRect) || {
      x: 100,
      y: 100,
      width: 120,
      height: 120,
    };
    this.workArea = normalizeRect(options.workArea) || {
      x: 0,
      y: 0,
      width: 1920,
      height: 1040,
    };

    this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
    this.desktopAnchorPos = null;
    this.originPhase = 'dock';
    this.pressStartPointer = null;
    this.pressStartedAt = null;
    this.activeGestureId = null;
    this.dockSnapCandidate = false;

    this.lastSeqBySource = new Map();
    this.transitionEndsAt = null;
    this.transitionTargetPhase = null;
    this.lastIgnored = null;
    this.lastTransitionReason = 'init';
    this.gestureCounter = 0;
  }

  nextGestureId(prefix = 'g') {
    this.gestureCounter += 1;
    return `${prefix}-${this.gestureCounter}`;
  }

  getSnapshot(visualOptions = null) {
    const visual = resolveVisualFrame(this.manifest, this.phase, this.state, 0, {
      originPhase: this.originPhase,
      ...(visualOptions || {}),
    });
    return {
      phase: this.phase,
      state: this.state,
      pointer: this.pointer ? { ...this.pointer } : null,
      dockRect: this.dockRect ? { ...this.dockRect } : null,
      workArea: this.workArea ? { ...this.workArea } : null,
      windowPos: { ...this.windowPos },
      windowSize: {
        width: this.geometry.windowWidth,
        height: this.geometry.windowHeight,
      },
      collarAnchor: { ...this.geometry.collarAnchor },
      originPhase: this.originPhase,
      activeGestureId: this.activeGestureId,
      dockSnapCandidate: this.dockSnapCandidate,
      petWindowVisible: this.phase !== 'dock',
      transitionEndsAt: this.transitionEndsAt,
      transitionTargetPhase: this.transitionTargetPhase,
      lastTransitionReason: this.lastTransitionReason,
      lastIgnored: this.lastIgnored ? { ...this.lastIgnored } : null,
      visual,
    };
  }

  emitChange(meta = {}) {
    if (this.onChange) {
      this.onChange(this.getSnapshot(), meta);
    }
  }

  recordIgnored(reason, rawMeta = {}) {
    this.lastIgnored = {
      reason,
      at: this.now(),
      ...rawMeta,
    };
    return { accepted: false, ignoredReason: reason, snapshot: this.getSnapshot() };
  }

  checkFreshness(source, msg) {
    const now = this.now();
    if (msg.expiresAt !== null && now > msg.expiresAt) {
      return 'expired';
    }
    if (
      msg.ts !== null &&
      this.config.maxMessageAgeMs > 0 &&
      now - msg.ts > this.config.maxMessageAgeMs
    ) {
      return 'stale-timestamp';
    }
    if (msg.seq !== null) {
      const prevSeq = this.lastSeqBySource.get(source);
      if (prevSeq !== undefined && msg.seq <= prevSeq) {
        return 'stale-seq';
      }
    }
    return null;
  }

  commitSeq(source, msg) {
    if (msg.seq !== null) {
      this.lastSeqBySource.set(source, msg.seq);
    }
  }

  updateWorkArea(workArea) {
    const valid = normalizeRect(workArea);
    if (!valid) {
      return false;
    }
    this.workArea = valid;
    if (this.phase === 'desktop' || this.phase === 'settle') {
      this.windowPos = {
        x: Math.round(
          clamp(
            this.windowPos.x,
            this.workArea.x,
            this.workArea.x + this.workArea.width - this.geometry.windowWidth
          )
        ),
        y: Math.round(
          clamp(
            this.windowPos.y,
            this.workArea.y,
            this.workArea.y + this.workArea.height - this.geometry.windowHeight
          )
        ),
      };
    }
    return true;
  }

  updateDockRect(dockRect) {
    const valid = normalizeRect(dockRect);
    if (!valid) {
      return false;
    }
    this.dockRect = valid;
    if (this.phase === 'dock') {
      this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
    }
    return true;
  }

  setState(state, reason = 'state-update') {
    if (!isValidState(state)) {
      return { accepted: false, ignoredReason: 'invalid-state', snapshot: this.getSnapshot() };
    }
    this.state = state;
    this.lastTransitionReason = reason;
    this.emitChange({ kind: 'state', reason });
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  isInDockSnapZone(pointer) {
    const targetPoint = pointer || this.pointer;
    if (!targetPoint || !this.dockRect) {
      return false;
    }
    return isPointInRect(targetPoint, this.dockRect, this.config.snapMarginDip);
  }

  startPress({ pointer, origin = null, gestureId = null, reason = 'press' } = {}) {
    const pt = normalizePoint(pointer);
    if (!pt) {
      return this.recordIgnored('invalid-pointer');
    }
    const resolvedOrigin = origin || (this.phase === 'desktop' ? 'desktop' : 'dock');
    if (resolvedOrigin === 'desktop' && this.phase === 'desktop') {
      this.desktopAnchorPos = { ...this.windowPos };
    }
    this.originPhase = resolvedOrigin;
    this.pressStartPointer = { ...pt };
    this.pressStartedAt = this.now();
    this.pointer = { ...pt };
    this.activeGestureId = gestureId || this.nextGestureId(resolvedOrigin);
    this.phase = 'press';
    this.transitionEndsAt = null;
    this.transitionTargetPhase = null;
    this.dockSnapCandidate = this.isInDockSnapZone(pt);
    if (resolvedOrigin === 'dock') {
      this.windowPos = computeCollarWindowPosition(pt, this.geometry, this.workArea);
    }
    this.lastTransitionReason = reason;
    this.emitChange({ kind: 'press', reason });
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  movePointer({ pointer, gestureId = null, forceAir = false, reason = 'move' } = {}) {
    const pt = normalizePoint(pointer);
    if (!pt) {
      return this.recordIgnored('invalid-pointer');
    }
    if (gestureId && this.activeGestureId && gestureId !== this.activeGestureId) {
      return this.recordIgnored('gesture-mismatch', { gestureId });
    }
    this.pointer = { ...pt };

    if (this.phase === 'press') {
      const moved = this.pressStartPointer ? distance(this.pressStartPointer, pt) : 0;
      const leftDock = this.originPhase === 'dock' && !isPointInRect(pt, this.dockRect, 0);
      if (forceAir || moved >= this.config.dragThresholdDip || leftDock) {
        this.phase = 'air';
        this.windowPos = computeCollarWindowPosition(pt, this.geometry, this.workArea);
        this.dockSnapCandidate = this.isInDockSnapZone(pt);
        this.lastTransitionReason = 'drag-out-air';
        this.emitChange({ kind: 'air', reason: 'drag-out-air' });
        return { accepted: true, snapshot: this.getSnapshot() };
      }
      this.dockSnapCandidate = this.isInDockSnapZone(pt);
      this.emitChange({ kind: 'press-move', reason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    if (this.phase === 'air') {
      this.windowPos = computeCollarWindowPosition(pt, this.geometry, this.workArea);
      this.dockSnapCandidate = this.isInDockSnapZone(pt);
      this.lastTransitionReason = reason;
      this.emitChange({ kind: 'air-move', reason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    return this.recordIgnored('move-outside-gesture', { phase: this.phase });
  }

  releasePointer({ pointer = null, gestureId = null, reason = 'release' } = {}) {
    if (gestureId && this.activeGestureId && gestureId !== this.activeGestureId) {
      return this.recordIgnored('gesture-mismatch', { gestureId });
    }
    const pt = pointer ? normalizePoint(pointer) : this.pointer;
    if (pointer && !pt) {
      return this.recordIgnored('invalid-pointer');
    }
    if (pt) {
      this.pointer = { ...pt };
    }

    if (this.phase === 'press') {
      // Short press without crossing drag threshold returns immediately to origin.
      const restorePhase = this.originPhase === 'desktop' ? 'desktop' : 'dock';
      const pressDurationMs =
        this.pressStartedAt !== null ? Math.max(0, this.now() - this.pressStartedAt) : 0;
      this.phase = restorePhase;
      if (restorePhase === 'desktop' && this.desktopAnchorPos) {
        this.windowPos = { ...this.desktopAnchorPos };
      } else {
        this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
      }
      this.activeGestureId = null;
      this.pressStartPointer = null;
      this.pressStartedAt = null;
      this.dockSnapCandidate = false;
      this.lastTransitionReason = 'press-release-noop';
      this.emitChange({
        kind: 'release-noop',
        reason: 'press-release-noop',
        shortPress: true,
        originPhase: restorePhase,
        pressDurationMs,
      });
      return {
        accepted: true,
        shortPress: true,
        originPhase: restorePhase,
        pressDurationMs,
        snapshot: this.getSnapshot(),
      };
    }

    if (this.phase !== 'air') {
      return this.recordIgnored('release-outside-gesture', { phase: this.phase });
    }

    const snapToDock = this.isInDockSnapZone(this.pointer);
    this.activeGestureId = null;
    this.pressStartPointer = null;
    this.pressStartedAt = null;
    this.dockSnapCandidate = false;

    if (snapToDock) {
      this.phase = 'return';
      this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
      this.transitionEndsAt = this.now() + this.config.returnDurationMs;
      this.transitionTargetPhase = 'dock';
      this.lastTransitionReason = 'release-snap-return';
      this.emitChange({ kind: 'return', reason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    // Valid release outside dock: tuck legs & show brief waist-below cloud before seated desktop state.
    if (this.pointer) {
      this.windowPos = computeCollarWindowPosition(this.pointer, this.geometry, this.workArea);
    }
    this.desktopAnchorPos = { ...this.windowPos };
    this.phase = 'settle';
    this.transitionEndsAt = this.now() + this.config.settleDurationMs;
    this.transitionTargetPhase = 'desktop';
    this.lastTransitionReason = 'release-settle';
    this.emitChange({ kind: 'settle', reason });
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  requestReturnToDock(reason = 'host-recall') {
    if (this.phase === 'dock') {
      return { accepted: true, snapshot: this.getSnapshot() };
    }
    this.activeGestureId = null;
    this.pressStartPointer = null;
    this.pressStartedAt = null;
    this.dockSnapCandidate = false;
    this.phase = 'return';
    this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
    this.transitionEndsAt = this.now() + this.config.returnDurationMs;
    this.transitionTargetPhase = 'dock';
    this.lastTransitionReason = reason;
    this.emitChange({ kind: 'return', reason });
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  cancel(reason = 'cancel') {
    if (this.phase === 'dock') {
      this.lastTransitionReason = reason;
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    // Desktop stable state stays seated on blur or secondary-click context menu;
    // explicit cancel/escape during active gesture reverts safely.
    if (this.phase === 'desktop' && (reason === 'blur' || reason === 'secondary-click')) {
      this.lastTransitionReason = reason === 'blur' ? 'desktop-blur-keep' : 'desktop-context-keep';
      this.emitChange({ kind: reason === 'blur' ? 'blur-keep' : 'context-keep', reason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    const activeDragFromDesktop =
      (this.phase === 'press' || this.phase === 'air') &&
      this.originPhase === 'desktop' &&
      this.desktopAnchorPos !== null;

    this.activeGestureId = null;
    this.pressStartPointer = null;
    this.pressStartedAt = null;
    this.dockSnapCandidate = false;
    this.transitionEndsAt = null;
    this.transitionTargetPhase = null;

    if (activeDragFromDesktop) {
      this.phase = 'desktop';
      this.windowPos = { ...this.desktopAnchorPos };
      this.lastTransitionReason = `cancel-restore-desktop:${reason}`;
      this.emitChange({ kind: 'cancel', reason: this.lastTransitionReason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    this.phase = 'dock';
    this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
    this.lastTransitionReason = `cancel-restore-dock:${reason}`;
    this.emitChange({ kind: 'cancel', reason: this.lastTransitionReason });
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  tick(nowOverride = null) {
    const current = nowOverride !== null ? nowOverride : this.now();
    if (this.transitionEndsAt === null || !this.transitionTargetPhase) {
      return { transitioned: false, snapshot: this.getSnapshot() };
    }
    if (current < this.transitionEndsAt) {
      return { transitioned: false, snapshot: this.getSnapshot() };
    }
    const nextPhase = this.transitionTargetPhase;
    this.phase = nextPhase;
    this.transitionEndsAt = null;
    this.transitionTargetPhase = null;
    if (nextPhase === 'desktop') {
      this.desktopAnchorPos = { ...this.windowPos };
      this.lastTransitionReason = 'settle-complete';
    } else if (nextPhase === 'dock') {
      this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
      this.lastTransitionReason = 'return-complete';
    }
    this.emitChange({ kind: 'transition-complete', reason: this.lastTransitionReason });
    return { transitioned: true, snapshot: this.getSnapshot() };
  }

  // Applies a host protocol message { phase, state, pointer, dockRect, ... }
  // while enforcing sequence/expiry freshness and cancellation rules.
  applyHostMessage(raw, source = 'host') {
    const parsed = normalizeProtocolMessage(raw, MESSAGE_TYPES.HOST_SYNC);
    if (!parsed.ok) {
      return this.recordIgnored(`invalid-message:${parsed.error}`);
    }
    const msg = parsed.message;
    const freshnessIssue = this.checkFreshness(source, msg);
    if (freshnessIssue) {
      return this.recordIgnored(freshnessIssue, { seq: msg.seq, ts: msg.ts });
    }
    this.commitSeq(source, msg);

    if (msg.workArea) {
      this.updateWorkArea(msg.workArea);
    }
    if (msg.dockRect) {
      this.updateDockRect(msg.dockRect);
    }
    if (msg.state) {
      this.state = msg.state;
    }

    if (msg.type === MESSAGE_TYPES.HOST_CANCEL || msg.cancel) {
      return this.cancel(msg.reason || 'host-cancel');
    }

    if (!msg.phase) {
      this.lastTransitionReason = 'host-metadata-sync';
      this.emitChange({ kind: 'host-sync', reason: this.lastTransitionReason });
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    switch (msg.phase) {
      case 'dock':
        this.activeGestureId = null;
        this.pressStartPointer = null;
        this.transitionEndsAt = null;
        this.transitionTargetPhase = null;
        this.dockSnapCandidate = false;
        this.phase = 'dock';
        this.windowPos = computeDockWindowPosition(this.dockRect, this.geometry, this.workArea);
        this.lastTransitionReason = 'host-dock';
        this.emitChange({ kind: 'host-dock', reason: 'host-dock' });
        return { accepted: true, snapshot: this.getSnapshot() };

      case 'press':
        return this.startPress({
          pointer: msg.pointer || rectCenter(this.dockRect),
          origin: this.phase === 'desktop' ? 'desktop' : 'dock',
          gestureId: msg.gestureId,
          reason: 'host-press',
        });

      case 'air':
        if (this.phase === 'dock' || this.phase === 'desktop') {
          this.startPress({
            pointer: msg.pointer || rectCenter(this.dockRect),
            origin: this.phase,
            gestureId: msg.gestureId,
            reason: 'host-air-implicit-press',
          });
        }
        return this.movePointer({
          pointer: msg.pointer || this.pointer || rectCenter(this.dockRect),
          gestureId: msg.gestureId,
          forceAir: true,
          reason: 'host-air',
        });

      case 'settle':
        if (msg.pointer) {
          this.pointer = { ...msg.pointer };
          this.windowPos = computeCollarWindowPosition(msg.pointer, this.geometry, this.workArea);
        }
        this.activeGestureId = null;
        this.pressStartPointer = null;
        this.dockSnapCandidate = false;
        this.phase = 'settle';
        this.desktopAnchorPos = { ...this.windowPos };
        this.transitionEndsAt = this.now() + this.config.settleDurationMs;
        this.transitionTargetPhase = 'desktop';
        this.lastTransitionReason = 'host-settle';
        this.emitChange({ kind: 'host-settle', reason: 'host-settle' });
        return { accepted: true, snapshot: this.getSnapshot() };

      case 'desktop':
        if (msg.pointer) {
          this.pointer = { ...msg.pointer };
          this.windowPos = computeCollarWindowPosition(msg.pointer, this.geometry, this.workArea);
        }
        this.activeGestureId = null;
        this.pressStartPointer = null;
        this.transitionEndsAt = null;
        this.transitionTargetPhase = null;
        this.dockSnapCandidate = false;
        this.phase = 'desktop';
        this.desktopAnchorPos = { ...this.windowPos };
        this.lastTransitionReason = 'host-desktop';
        this.emitChange({ kind: 'host-desktop', reason: 'host-desktop' });
        return { accepted: true, snapshot: this.getSnapshot() };

      case 'return':
        return this.requestReturnToDock('host-return');

      default:
        return this.recordIgnored('unsupported-phase', { phase: msg.phase });
    }
  }
}

module.exports = {
  DEFAULT_CONFIG,
  clamp,
  distance,
  rectCenter,
  isPointInRect,
  computeCollarWindowPosition,
  computeDockWindowPosition,
  PetStateMachine,
};
