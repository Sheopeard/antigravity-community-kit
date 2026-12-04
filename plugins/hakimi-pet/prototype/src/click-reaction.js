'use strict';

const REACTION_ROTATION = Object.freeze(['cover', 'nose_fan']);
const NON_BUSY_STATES = Object.freeze(['idle', 'done']);

const DEFAULT_REACTION_CONFIG = Object.freeze({
  cooldownMs: 900,
  maxShortPressMs: 450,
  chainNoseFanToBlep: false,
  durationsMs: Object.freeze({
    cover: 1150,
    nose_fan: 1150,
    blep: 620,
  }),
  audioKeys: Object.freeze({
    cover: Object.freeze(['meowSoft', 'meowShort']),
    nose_fan: Object.freeze(['meowCurious', 'meowShort']),
    blep: Object.freeze(['meowShort', 'meowSoft']),
  }),
});

class ClickReactionController {
  constructor(options = {}) {
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.config = {
      ...DEFAULT_REACTION_CONFIG,
      ...(options.config || {}),
      durationsMs: {
        ...DEFAULT_REACTION_CONFIG.durationsMs,
        ...((options.config && options.config.durationsMs) || {}),
      },
      audioKeys: {
        ...DEFAULT_REACTION_CONFIG.audioKeys,
        ...((options.config && options.config.audioKeys) || {}),
      },
    };

    this.rotationIndex = 0;
    this.activeSteps = [];
    this.stepIndex = -1;
    this.stepEndsAt = null;
    this.cooldownUntil = 0;
    this.lastTriggeredGroup = null;
    this.lastCancelReason = null;
    this.triggerCount = 0;
  }

  isActive() {
    return this.stepIndex >= 0 && this.stepIndex < this.activeSteps.length;
  }

  getCurrentKey() {
    if (!this.isActive()) {
      return null;
    }
    return this.activeSteps[this.stepIndex].key;
  }

  emitChange(reason) {
    if (this.onChange) {
      this.onChange(this.getState(), reason);
    }
  }

  pickAudioKey(groupKey, fallback) {
    const entry = this.config.audioKeys ? this.config.audioKeys[groupKey] : null;
    if (Array.isArray(entry) && entry.length > 0) {
      const idx = Math.floor(this.triggerCount / REACTION_ROTATION.length) % entry.length;
      return entry[idx] || fallback;
    }
    return typeof entry === 'string' && entry ? entry : fallback;
  }

  buildStepsForGroup(groupKey) {
    const durations = this.config.durationsMs;
    if (groupKey === 'nose_fan' && this.config.chainNoseFanToBlep) {
      return [
        { key: 'nose_fan', durationMs: durations.nose_fan, audioKey: this.pickAudioKey('nose_fan', 'meowCurious') },
        { key: 'blep', durationMs: durations.blep, audioKey: null },
      ];
    }
    return [
      { key: groupKey, durationMs: durations[groupKey] || 650, audioKey: this.pickAudioKey(groupKey, 'meowShort') },
    ];
  }

  triggerShortPress({
    phase,
    state,
    dragged = false,
    button = 0,
    pressDurationMs = 0,
  } = {}) {
    const nowMs = this.now();

    if (button !== 0) {
      return { triggered: false, reason: 'non-primary-button', audioKey: null, state: this.getState() };
    }
    if (dragged) {
      return { triggered: false, reason: 'drag-gesture', audioKey: null, state: this.getState() };
    }
    if (phase !== 'desktop') {
      return { triggered: false, reason: 'not-desktop-phase', audioKey: null, state: this.getState() };
    }
    if (!NON_BUSY_STATES.includes(state)) {
      return { triggered: false, reason: 'busy-state', audioKey: null, state: this.getState() };
    }
    if (
      typeof pressDurationMs === 'number' &&
      Number.isFinite(pressDurationMs) &&
      this.config.maxShortPressMs > 0 &&
      pressDurationMs > this.config.maxShortPressMs
    ) {
      return { triggered: false, reason: 'press-too-long', audioKey: null, state: this.getState() };
    }
    if (this.isActive()) {
      return { triggered: false, reason: 'reaction-active', audioKey: null, state: this.getState() };
    }
    if (nowMs < this.cooldownUntil) {
      return { triggered: false, reason: 'cooldown', audioKey: null, state: this.getState() };
    }

    const groupKey = REACTION_ROTATION[this.rotationIndex % REACTION_ROTATION.length];
    this.rotationIndex = (this.rotationIndex + 1) % REACTION_ROTATION.length;

    const steps = this.buildStepsForGroup(groupKey);
    this.activeSteps = steps;
    this.stepIndex = 0;
    this.stepEndsAt = nowMs + steps[0].durationMs;
    this.cooldownUntil = nowMs + this.config.cooldownMs;
    this.lastTriggeredGroup = groupKey;
    this.lastCancelReason = null;
    this.triggerCount += 1;

    this.emitChange(`reaction-start:${groupKey}`);
    return {
      triggered: true,
      reason: 'ok',
      groupKey,
      reactionKey: steps[0].key,
      steps: steps.map((s) => s.key),
      audioKey: steps[0].audioKey,
      state: this.getState(),
    };
  }

  tick(nowOverride = null) {
    const current = nowOverride !== null ? nowOverride : this.now();
    if (!this.isActive() || this.stepEndsAt === null) {
      return { transitioned: false, finished: false, state: this.getState() };
    }
    if (current < this.stepEndsAt) {
      return { transitioned: false, finished: false, state: this.getState() };
    }

    const nextIndex = this.stepIndex + 1;
    if (nextIndex < this.activeSteps.length) {
      this.stepIndex = nextIndex;
      this.stepEndsAt = current + this.activeSteps[nextIndex].durationMs;
      this.emitChange(`reaction-step:${this.activeSteps[nextIndex].key}`);
      return {
        transitioned: true,
        finished: false,
        reactionKey: this.activeSteps[nextIndex].key,
        state: this.getState(),
      };
    }

    this.activeSteps = [];
    this.stepIndex = -1;
    this.stepEndsAt = null;
    this.emitChange('reaction-complete');
    return { transitioned: true, finished: true, reactionKey: null, state: this.getState() };
  }

  cancel(reason = 'cancel') {
    if (!this.isActive()) {
      return false;
    }
    this.activeSteps = [];
    this.stepIndex = -1;
    this.stepEndsAt = null;
    this.lastCancelReason = reason;
    this.emitChange(`reaction-cancel:${reason}`);
    return true;
  }

  getState() {
    return {
      active: this.isActive(),
      currentKey: this.getCurrentKey(),
      steps: this.activeSteps.map((s) => s.key),
      stepIndex: this.stepIndex,
      stepEndsAt: this.stepEndsAt,
      cooldownUntil: this.cooldownUntil,
      nextRotationKey: REACTION_ROTATION[this.rotationIndex % REACTION_ROTATION.length],
      lastTriggeredGroup: this.lastTriggeredGroup,
      lastCancelReason: this.lastCancelReason,
      triggerCount: this.triggerCount,
    };
  }
}

module.exports = {
  REACTION_ROTATION,
  NON_BUSY_STATES,
  DEFAULT_REACTION_CONFIG,
  ClickReactionController,
};
