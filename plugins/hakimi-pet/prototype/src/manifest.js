'use strict';

// Canonical RGBA PNG keyframe manifest order required by the prototype contract.
const FRAME_SEQUENCE = Object.freeze([
  'lift',
  'settle',
  'cloud',
  'idle',
  'think',
  'type',
  'done',
]);

// Extended sequences supported by real art manifests and click reactions.
const EXTENDED_SEQUENCES = Object.freeze([
  'return',
  'desk',
  'cover',
  'nose_fan',
  'blep',
]);

const WORK_STATES = Object.freeze(['idle', 'think', 'type', 'done']);
const REACTION_KEYS = Object.freeze(['cover', 'nose_fan', 'blep']);

const SEQUENCE_FRAME_DURATION_MS = Object.freeze({
  lift: 85,
  settle: 70,
  cloud: 65,
  desk: 75,
  return: 45,
  idle: 700,
  think: 320,
  type: 170,
  done: 420,
  cover: 240,
  nose_fan: 240,
  blep: 260,
});

// Shared DIP geometry for both geometric placeholder and final RGBA PNG frames.
const DEFAULT_GEOMETRY = Object.freeze({
  windowWidth: 168,
  windowHeight: 196,
  // Collar anchor where the cursor holds the character during lift/air dragging.
  collarAnchor: Object.freeze({ x: 84, y: 66 }),
  // Seat baseline inside the window so settling lands cleanly near cursor release.
  seatAnchor: Object.freeze({ x: 84, y: 150 }),
  // Character bounding box in window-local DIP for hit-testing (transparent outside).
  bodyHitBox: Object.freeze({ x: 38, y: 24, width: 92, height: 146 }),
  // Foreground cloud work desk in front of the seated character.
  deskHitBox: Object.freeze({ x: 24, y: 118, width: 120, height: 52 }),
  // Waist-below transition cloud bounds used briefly during settle/return.
  waistCloudBox: Object.freeze({ x: 30, y: 112, width: 108, height: 54 }),
});

// Rendering z-order layers: workCloudDesk stays strictly in front of the character body.
const RENDER_LAYERS = Object.freeze({
  shadow: 0,
  waistCloudTransition: 10,
  characterBody: 20,
  characterOutfitAndHair: 25,
  workCloudDesk: 30,
  statusBadge: 40,
});

function createDefaultManifest(overrides = {}) {
  const entries = {
    lift: {
      key: 'lift',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.collarAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: false,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.lift,
      frames: [],
      placeholder: 'lift-collar-rig',
    },
    settle: {
      key: 'settle',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: true,
      loop: false,
      durationMs: 260,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.settle,
      frames: [],
      placeholder: 'settle-tuck-legs',
    },
    cloud: {
      key: 'cloud',
      format: 'rgba-png',
      anchor: { x: 84, y: 136 },
      alignRig: true,
      layer: 'waistCloudTransition',
      belowWaistOnly: true,
      transitionOnly: true,
      loop: false,
      durationMs: 260,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.cloud,
      frames: [],
      placeholder: 'waist-cloud-puff',
    },
    idle: {
      key: 'idle',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      showDeskInFront: true,
      loop: true,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.idle,
      frames: [],
      placeholder: 'desktop-idle',
    },
    think: {
      key: 'think',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      showDeskInFront: true,
      loop: true,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.think,
      frames: [],
      placeholder: 'desktop-think',
    },
    type: {
      key: 'type',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      showDeskInFront: true,
      loop: true,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.type,
      frames: [],
      placeholder: 'desktop-type',
    },
    done: {
      key: 'done',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      showDeskInFront: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.done,
      frames: [],
      placeholder: 'desktop-done',
    },
  };

  const defaultExtraEntries = {
    return: {
      key: 'return',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.collarAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.return,
      frames: [],
      placeholder: 'return-to-dock',
    },
    desk: {
      key: 'desk',
      format: 'rgba-png',
      anchor: { x: 84, y: 136 },
      alignRig: true,
      layer: 'workCloudDesk',
      transitionOnly: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.desk,
      frames: [],
      placeholder: 'foreground-cloud-desk',
    },
    cover: {
      key: 'cover',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.cover,
      frames: [],
      placeholder: 'reaction-cover',
    },
    nose_fan: {
      key: 'nose_fan',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.nose_fan,
      frames: [],
      placeholder: 'reaction-nose-fan',
    },
    blep: {
      key: 'blep',
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      transitionOnly: true,
      loop: false,
      frameDurationMs: SEQUENCE_FRAME_DURATION_MS.blep,
      frames: [],
      placeholder: 'reaction-blep',
    },
  };

  const mergedEntries = {};
  for (const key of FRAME_SEQUENCE) {
    const patch = overrides.entries && overrides.entries[key] ? overrides.entries[key] : {};
    const definedPatch = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        definedPatch[k] = v;
      }
    }
    mergedEntries[key] = {
      ...entries[key],
      ...definedPatch,
      key,
      frames: Array.isArray(patch.frames) ? patch.frames.slice() : entries[key].frames.slice(),
    };
  }

  const mergedExtraEntries = {};
  const extraKeys = Array.from(
    new Set([
      ...EXTENDED_SEQUENCES,
      ...Object.keys(overrides.extraEntries || {}),
    ])
  );
  for (const key of extraKeys) {
    const base = defaultExtraEntries[key] || {
      key,
      format: 'rgba-png',
      anchor: { ...DEFAULT_GEOMETRY.seatAnchor },
      alignRig: true,
      layer: 'characterBody',
      loop: false,
      frameDurationMs: 180,
      frames: [],
      placeholder: `extra-${key}`,
    };
    const patch = overrides.extraEntries && overrides.extraEntries[key] ? overrides.extraEntries[key] : {};
    const definedPatch = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        definedPatch[k] = v;
      }
    }
    mergedExtraEntries[key] = {
      ...base,
      ...definedPatch,
      key,
      frames: Array.isArray(patch.frames) ? patch.frames.slice() : base.frames.slice(),
    };
  }

  return {
    schemaVersion: 1,
    coordinateSpace: 'electron-dip',
    mediaFormat: 'rgba-png',
    order: FRAME_SEQUENCE.slice(),
    geometry: {
      ...DEFAULT_GEOMETRY,
      ...(overrides.geometry || {}),
    },
    layers: { ...RENDER_LAYERS },
    entries: mergedEntries,
    extraEntries: mergedExtraEntries,
    sourceMeta: overrides.sourceMeta ? { ...overrides.sourceMeta } : null,
    assetFallbackReason: overrides.assetFallbackReason || null,
  };
}

function getSequenceEntry(manifest, key) {
  if (!manifest || !key) {
    return null;
  }
  if (manifest.entries && manifest.entries[key]) {
    return manifest.entries[key];
  }
  if (manifest.extraEntries && manifest.extraEntries[key]) {
    return manifest.extraEntries[key];
  }
  return null;
}

function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['manifest must be an object'] };
  }
  if (!Array.isArray(manifest.order) || manifest.order.length !== FRAME_SEQUENCE.length) {
    errors.push('manifest.order must match the canonical 7-key frame sequence');
  } else {
    for (let i = 0; i < FRAME_SEQUENCE.length; i += 1) {
      if (manifest.order[i] !== FRAME_SEQUENCE[i]) {
        errors.push(`manifest.order[${i}] must be "${FRAME_SEQUENCE[i]}"`);
      }
    }
  }
  if (!manifest.entries || typeof manifest.entries !== 'object') {
    errors.push('manifest.entries must be an object');
  } else {
    for (const key of FRAME_SEQUENCE) {
      const entry = manifest.entries[key];
      if (!entry || entry.key !== key) {
        errors.push(`manifest.entries.${key} is missing or mismatched`);
      }
    }
    if (manifest.entries.cloud && manifest.entries.cloud.belowWaistOnly !== true) {
      errors.push('manifest.entries.cloud must remain belowWaistOnly');
    }
  }
  if (manifest.layers) {
    if (!(manifest.layers.workCloudDesk > manifest.layers.characterBody)) {
      errors.push('workCloudDesk layer must render in front of characterBody');
    }
    if (!(manifest.layers.characterBody > manifest.layers.waistCloudTransition)) {
      errors.push('waistCloudTransition should stay below character torso/head');
    }
  }
  return { valid: errors.length === 0, errors };
}

function selectFrame(entry, frameIndex) {
  if (!entry || !Array.isArray(entry.frames) || entry.frames.length === 0) {
    return null;
  }
  const safeIndex = Math.max(0, Math.floor(Math.abs(frameIndex)));
  if (entry.loop === false) {
    return entry.frames[Math.min(safeIndex, entry.frames.length - 1)];
  }
  return entry.frames[safeIndex % entry.frames.length];
}

function resolveVisualFrame(manifest, phase, state, frameIndex = 0, options = {}) {
  const safeState = WORK_STATES.includes(state) ? state : 'idle';
  const reactionKey =
    options && REACTION_KEYS.includes(options.reactionKey) ? options.reactionKey : null;

  let primaryKey = safeState;
  let showWaistCloud = false;
  let showWorkDeskInFront = false;
  let showDeskOverlay = false;

  if (phase === 'press' || phase === 'air') {
    primaryKey = 'lift';
    showWaistCloud = false;
  } else if (phase === 'settle') {
    primaryKey = 'settle';
    showWaistCloud = true;
    showWorkDeskInFront = false;
    showDeskOverlay = false;
  } else if (phase === 'return') {
    primaryKey = 'lift';
    showWaistCloud = true;
    showWorkDeskInFront = false;
  } else if (phase === 'desktop') {
    primaryKey = reactionKey || safeState;
    showWaistCloud = false;
    showWorkDeskInFront = true;
  } else {
    primaryKey = safeState;
    showWaistCloud = false;
    showWorkDeskInFront = false;
  }

  let entry = getSequenceEntry(manifest, primaryKey);
  let fallbackMarker = null;

  const is3DEngine = Boolean(manifest && manifest.sourceMeta && manifest.sourceMeta.engine === 'four-state-3d');
  const cloudEntry = getSequenceEntry(manifest, 'cloud');
  const deskEntry = getSequenceEntry(manifest, 'desk');
  const primaryFrame = selectFrame(entry, frameIndex);
  const cloudFrame = showWaistCloud ? selectFrame(cloudEntry, frameIndex) : null;
  const deskFrame = showDeskOverlay ? selectFrame(deskEntry, frameIndex) : null;

  let mode = 'placeholder';
  if (is3DEngine) {
    mode = 'four-state-3d';
  } else if (primaryFrame) {
    mode = 'rgba-png';
  } else if (manifest && manifest.sourceMeta && !fallbackMarker) {
    fallbackMarker = `missing:${primaryKey}`;
  }

  const overlayDeskFrames =
    showDeskOverlay && deskEntry && deskEntry.frames.length > 0
      ? deskEntry.frames.slice()
      : [];

  return {
    primaryKey,
    requestedKey: reactionKey || primaryKey,
    mode,
    primaryFrame,
    frames: entry && Array.isArray(entry.frames) ? entry.frames.slice() : [],
    loop: entry && typeof entry.loop === 'boolean' ? entry.loop : true,
    frameDurationMs:
      (entry && entry.frameDurationMs) || SEQUENCE_FRAME_DURATION_MS[primaryKey] || 180,
    showWaistCloud,
    cloudFrame,
    cloudFrames:
      showWaistCloud && cloudEntry && Array.isArray(cloudEntry.frames)
        ? cloudEntry.frames.slice()
        : [],
    cloudFrameDurationMs:
      (cloudEntry && cloudEntry.frameDurationMs) || SEQUENCE_FRAME_DURATION_MS.cloud,
    showWorkDeskInFront,
    showDeskOverlay: Boolean(overlayDeskFrames.length > 0 && !(entry && entry.includesDeskInArtwork)),
    deskFrame: overlayDeskFrames.length > 0 && !(entry && entry.includesDeskInArtwork) ? deskFrame : null,
    deskFrames:
      overlayDeskFrames.length > 0 && !(entry && entry.includesDeskInArtwork)
        ? overlayDeskFrames
        : [],
    deskFrameDurationMs:
      (deskEntry && deskEntry.frameDurationMs) || SEQUENCE_FRAME_DURATION_MS.desk,
    fallbackMarker,
    anchor: entry ? { ...entry.anchor } : { ...DEFAULT_GEOMETRY.seatAnchor },
    sourceAnchor: entry && entry.sourceAnchor ? { ...entry.sourceAnchor } : null,
    sourceCanvas: entry && Array.isArray(entry.sourceCanvas) ? entry.sourceCanvas.slice() : null,
    layers: { ...manifest.layers },
  };
}

module.exports = {
  FRAME_SEQUENCE,
  EXTENDED_SEQUENCES,
  WORK_STATES,
  REACTION_KEYS,
  SEQUENCE_FRAME_DURATION_MS,
  DEFAULT_GEOMETRY,
  RENDER_LAYERS,
  createDefaultManifest,
  getSequenceEntry,
  validateManifest,
  resolveVisualFrame,
};
