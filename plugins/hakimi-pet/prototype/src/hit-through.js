'use strict';

const { DEFAULT_GEOMETRY } = require('./manifest');

function pointInBox(point, box) {
  if (!point || !box) {
    return false;
  }
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  );
}

// Determines whether a window-local DIP point hits the opaque character or desk.
// Transparent margins always return false so clicks pass through to underlying apps.
function hitTestPetLocalPoint(localPoint, phase, geometry = DEFAULT_GEOMETRY) {
  if (!localPoint || typeof localPoint.x !== 'number' || typeof localPoint.y !== 'number') {
    return false;
  }
  if (phase === 'dock') {
    return false;
  }
  if (pointInBox(localPoint, geometry.bodyHitBox)) {
    return true;
  }
  if (phase === 'desktop' && pointInBox(localPoint, geometry.deskHitBox)) {
    return true;
  }
  return false;
}

// Coordinates Electron BrowserWindow.setIgnoreMouseEvents(ignore, { forward: true })
// so transparent areas always yield clicks back to underlying windows.
class ClickThroughController {
  constructor(windowAdapter, options = {}) {
    this.windowAdapter = windowAdapter;
    this.geometry = options.geometry || DEFAULT_GEOMETRY;
    this.ignoreMouse = null;
    this.forwardMouse = null;
    this.pointerOverOpaque = false;
    this.phase = 'dock';
    this.applyMode(true, true, 'init');
  }

  applyMode(ignore, forward, reason) {
    if (this.ignoreMouse === ignore && this.forwardMouse === forward) {
      return false;
    }
    this.ignoreMouse = ignore;
    this.forwardMouse = forward;
    if (this.windowAdapter && typeof this.windowAdapter.setIgnoreMouseEvents === 'function') {
      if (ignore) {
        this.windowAdapter.setIgnoreMouseEvents(true, { forward: Boolean(forward) });
      } else {
        this.windowAdapter.setIgnoreMouseEvents(false);
      }
    }
    this.lastReason = reason;
    return true;
  }

  recompute(reason = 'recompute') {
    if (this.phase === 'dock') {
      return this.applyMode(true, true, reason);
    }
    if (this.phase === 'press' || this.phase === 'air') {
      return this.applyMode(false, false, reason);
    }
    if (this.pointerOverOpaque) {
      return this.applyMode(false, false, reason);
    }
    return this.applyMode(true, true, reason);
  }

  setPhase(phase) {
    this.phase = phase;
    if (phase === 'dock') {
      this.pointerOverOpaque = false;
    }
    return this.recompute(`phase:${phase}`);
  }

  setPointerOverOpaque(isOpaque) {
    this.pointerOverOpaque = Boolean(isOpaque);
    return this.recompute(this.pointerOverOpaque ? 'hit-opaque' : 'hit-transparent');
  }

  updateFromLocalPoint(localPoint) {
    const hit = hitTestPetLocalPoint(localPoint, this.phase, this.geometry);
    return this.setPointerOverOpaque(hit);
  }

  handleBlur() {
    this.pointerOverOpaque = false;
    if (this.phase === 'press' || this.phase === 'air') {
      this.phase = 'desktop';
    }
    return this.applyMode(true, true, 'blur-yield');
  }

  getState() {
    return {
      ignoreMouse: this.ignoreMouse,
      forwardMouse: this.forwardMouse,
      pointerOverOpaque: this.pointerOverOpaque,
      phase: this.phase,
      lastReason: this.lastReason,
    };
  }
}

// Guards the single-pet-window invariant across the prototype runtime.
class SinglePetWindowManager {
  constructor(factory) {
    this.factory = factory;
    this.instance = null;
    this.createCount = 0;
  }

  ensureWindow(options = {}) {
    if (this.instance && !this.instance.isDestroyed()) {
      return { window: this.instance, created: false };
    }
    this.createCount += 1;
    this.instance = this.factory(options);
    return { window: this.instance, created: true };
  }

  getWindow() {
    if (this.instance && !this.instance.isDestroyed()) {
      return this.instance;
    }
    return null;
  }

  destroyWindow(reason = 'shutdown') {
    if (!this.instance) {
      return false;
    }
    const target = this.instance;
    this.instance = null;
    if (!target.isDestroyed() && typeof target.destroy === 'function') {
      target.destroy(reason);
    }
    return true;
  }
}

module.exports = {
  pointInBox,
  hitTestPetLocalPoint,
  ClickThroughController,
  SinglePetWindowManager,
};
