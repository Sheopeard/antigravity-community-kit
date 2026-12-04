'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  FRAME_SEQUENCE,
  EXTENDED_SEQUENCES,
  createDefaultManifest,
} = require('./manifest');

const DEFAULT_AUDIO_FILES = Object.freeze({
  meowSoft: 'audio/meow-soft.wav',
  meowShort: 'audio/meow-short.wav',
  meowCurious: 'audio/meow-curious.wav',
  doneYay: 'audio/done-yay.wav',
});

const DEFAULT_GLB_MODEL_FILE = 'model/Hakimi.glb';

function isInsideDir(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function constrainPathToRoot(rootDir, relativePath) {
  if (typeof rootDir !== 'string' || rootDir.trim() === '') {
    return { ok: false, reason: 'invalid-root', path: null, url: null, exists: false };
  }
  if (typeof relativePath !== 'string' || relativePath.trim() === '' || relativePath.includes('\0')) {
    return { ok: false, reason: 'invalid-relative-path', path: null, url: null, exists: false };
  }
  if (
    path.isAbsolute(relativePath) ||
    /^[a-zA-Z]:/.test(relativePath) ||
    relativePath.startsWith('\\') ||
    relativePath.startsWith('/')
  ) {
    return { ok: false, reason: 'path-must-be-relative', path: null, url: null, exists: false };
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, relativePath);
  if (!isInsideDir(resolvedRoot, candidate)) {
    return { ok: false, reason: 'path-escapes-root', path: null, url: null, exists: false };
  }

  let realRoot = resolvedRoot;
  try {
    if (fs.existsSync(resolvedRoot)) {
      realRoot = fs.realpathSync(resolvedRoot);
    }
  } catch (_err) {
    return { ok: false, reason: 'root-unreadable', path: null, url: null, exists: false };
  }

  const exists = fs.existsSync(candidate);
  if (exists) {
    try {
      const realCandidate = fs.realpathSync(candidate);
      if (!isInsideDir(realRoot, realCandidate)) {
        return { ok: false, reason: 'symlink-escapes-root', path: null, url: null, exists: false };
      }
      return {
        ok: true,
        reason: null,
        path: realCandidate,
        url: pathToFileURL(realCandidate).href,
        exists: true,
      };
    } catch (_err) {
      return { ok: false, reason: 'file-unreadable', path: null, url: null, exists: false };
    }
  }

  return {
    ok: true,
    reason: 'file-missing',
    path: candidate,
    url: null,
    exists: false,
  };
}

function resolveGlbModel(rootDir, manifestGlbModel = null) {
  const rel =
    typeof manifestGlbModel === 'string' && manifestGlbModel.trim()
      ? manifestGlbModel.trim()
      : DEFAULT_GLB_MODEL_FILE;
  if (!rootDir) {
    return {
      model: { relativePath: rel, path: null, url: null, exists: false, reason: 'no-assets-dir' },
      rejectedPath: null,
    };
  }
  const checked = constrainPathToRoot(rootDir, rel);
  if (!checked.ok) {
    return {
      model: { relativePath: rel, path: null, url: null, exists: false, reason: checked.reason },
      rejectedPath: { key: 'glbModel', relativePath: rel, reason: checked.reason },
    };
  }
  if (!checked.exists) {
    return {
      model: { relativePath: rel, path: checked.path, url: null, exists: false, reason: 'missing' },
      rejectedPath: null,
    };
  }
  return {
    model: { relativePath: rel, path: checked.path, url: checked.url, exists: true, reason: null },
    rejectedPath: null,
  };
}

function resolveAudioCatalog(rootDir, manifestAudio = null) {
  const audioMap = {};
  const warnings = [];
  const rejectedPaths = [];

  for (const [key, defaultRel] of Object.entries(DEFAULT_AUDIO_FILES)) {
    const rel =
      manifestAudio && typeof manifestAudio[key] === 'string' && manifestAudio[key].trim()
        ? manifestAudio[key].trim()
        : defaultRel;
    const checked = constrainPathToRoot(rootDir, rel);
    if (!checked.ok) {
      rejectedPaths.push({ key, relativePath: rel, reason: checked.reason });
      warnings.push(`audio.${key}: ${checked.reason}`);
      audioMap[key] = {
        key,
        relativePath: rel,
        path: null,
        url: null,
        exists: false,
        reason: checked.reason,
      };
    } else if (!checked.exists) {
      warnings.push(`audio.${key}: missing (${rel})`);
      audioMap[key] = {
        key,
        relativePath: rel,
        path: checked.path,
        url: null,
        exists: false,
        reason: 'missing',
      };
    } else {
      audioMap[key] = {
        key,
        relativePath: rel,
        path: checked.path,
        url: checked.url,
        exists: true,
        reason: null,
      };
    }
  }

  return { audioMap, warnings, rejectedPaths };
}

function createEmptyAudioCatalog() {
  const audioMap = {};
  for (const [key, rel] of Object.entries(DEFAULT_AUDIO_FILES)) {
    audioMap[key] = {
      key,
      relativePath: rel,
      path: null,
      url: null,
      exists: false,
      reason: 'no-assets-dir',
    };
  }
  return audioMap;
}

function loadArtAssets(assetsDir) {
  if (!assetsDir || typeof assetsDir !== 'string' || assetsDir.trim() === '') {
    return {
      enabled: false,
      mode: 'placeholder',
      rootDir: null,
      manifestPath: null,
      manifest: createDefaultManifest(),
      audio: createEmptyAudioCatalog(),
      glbModel: resolveGlbModel(null).model,
      availableSequences: [],
      missingSequences: [...FRAME_SEQUENCE, ...EXTENDED_SEQUENCES],
      rejectedPaths: [],
      warnings: [],
      fallbackReason: null,
    };
  }

  const resolvedRoot = path.resolve(assetsDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    return {
      enabled: true,
      mode: 'placeholder',
      rootDir: resolvedRoot,
      manifestPath: path.join(resolvedRoot, 'manifest.json'),
      manifest: createDefaultManifest({ assetFallbackReason: 'assets-dir-missing' }),
      audio: createEmptyAudioCatalog(),
      glbModel: resolveGlbModel(null).model,
      availableSequences: [],
      missingSequences: [...FRAME_SEQUENCE, ...EXTENDED_SEQUENCES],
      rejectedPaths: [],
      warnings: [`assets directory not found: ${resolvedRoot}`],
      fallbackReason: 'assets-dir-missing',
    };
  }

  const manifestCheck = constrainPathToRoot(resolvedRoot, 'manifest.json');
  const warnings = [];
  const rejectedPaths = [];
  let rawManifest = null;

  if (manifestCheck.ok && manifestCheck.exists) {
    try {
      rawManifest = JSON.parse(fs.readFileSync(manifestCheck.path, 'utf8'));
    } catch (err) {
      warnings.push(`manifest.json parse error: ${err.message}`);
    }
  }

  const audioResult = resolveAudioCatalog(resolvedRoot, rawManifest && rawManifest.audio ? rawManifest.audio : null);
  const glbResult = resolveGlbModel(resolvedRoot, rawManifest && rawManifest.glbModel ? rawManifest.glbModel : null);
  warnings.push(...audioResult.warnings);
  rejectedPaths.push(...audioResult.rejectedPaths);
  if (glbResult.rejectedPath) {
    rejectedPaths.push(glbResult.rejectedPath);
    warnings.push(`glbModel: ${glbResult.rejectedPath.reason}`);
  }

  const hasGlb = Boolean(glbResult.model && glbResult.model.exists);
  const availableStates = hasGlb ? ['idle', 'think', 'type', 'lift'] : [];
  const manifest = createDefaultManifest({
    sourceMeta: {
      version: (rawManifest && rawManifest.version) || 2,
      engine: 'four-state-3d',
      rootDir: resolvedRoot,
      manifestPath: manifestCheck.path,
    },
    assetFallbackReason: hasGlb ? null : 'glb-model-missing',
  });

  return {
    enabled: true,
    mode: hasGlb ? 'four-state-3d' : 'placeholder',
    rootDir: resolvedRoot,
    manifestPath: manifestCheck.path,
    manifest,
    audio: audioResult.audioMap,
    glbModel: glbResult.model,
    availableSequences: availableStates,
    missingSequences: hasGlb ? [] : ['idle', 'think', 'type', 'lift'],
    rejectedPaths,
    warnings,
    fallbackReason: hasGlb ? null : 'glb-model-missing',
  };
}

module.exports = {
  DEFAULT_AUDIO_FILES,
  DEFAULT_GLB_MODEL_FILE,
  constrainPathToRoot,
  loadArtAssets,
};
