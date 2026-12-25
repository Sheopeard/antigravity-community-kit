// Antigravity Community Kit v3.6.1 - Christmas Interactive Engine & New Year Countdown
// Standalone module executed after renderer.js (or as an independent IIFE).
// Visual language: crisp flat geometry, bold ink outlines, zero neon blur, 100% GPU CSS snow.
// Zero external dependencies; reads window.__AGY_THEME__, window.__agyTelemetryPort,
// #hakimi-muse-stage, .surface-composer, and #agy-inline-theme-btn.

;(function () {
  'use strict';

  if (window.__AGY_XMAS_LOADED__) return;
  window.__AGY_XMAS_LOADED__ = true;

  const PREFS_KEY = 'agy-xmas-prefs:v1';
  const NY_CELEBRATED_PREFIX = 'agy-xmas-ny-celebrated:';
  const ASSET_VERSION = '374';
  const ASSET_NAMES = [
    'hakimi-idle.webp',
    'hakimi-sleepy.webp',
    'hakimi-think.webp',
    'hakimi-think2.webp',
    'hakimi-type.webp',
    'hakimi-type2.webp',
    'hakimi-done.webp',
    'hakimi-tree.webp',
    'hakimi-dyn-idle.webp',
    'hakimi-dyn-think.webp',
    'hakimi-dyn-type.webp',
    'hakimi-dyn-done.webp',
    'hakimi-dyn-tree.webp',
    'xmas-tree.webp',
    'xmas-snowman.webp'
  ];
  const HAKIMI_STATIC_POSE_ASSETS = Object.freeze({
    idle: 'hakimi-idle.webp',
    sleepy: 'hakimi-sleepy.webp',
    think: 'hakimi-think.webp',
    write1: 'hakimi-think.webp',
    write2: 'hakimi-think2.webp',
    type: 'hakimi-type.webp',
    laptop1: 'hakimi-type.webp',
    laptop2: 'hakimi-type2.webp',
    done: 'hakimi-done.webp'
  });
  const HAKIMI_DYNAMIC_POSE_ASSETS = Object.freeze({
    idle: 'hakimi-dyn-idle.webp',
    sleepy: 'hakimi-sleepy.webp',
    think: 'hakimi-dyn-think.webp',
    write1: 'hakimi-dyn-think.webp',
    write2: 'hakimi-dyn-think.webp',
    type: 'hakimi-dyn-type.webp',
    laptop1: 'hakimi-dyn-type.webp',
    laptop2: 'hakimi-dyn-type.webp',
    done: 'hakimi-dyn-done.webp'
  });
  const HAKIMI_POSE_CLASSES = [
    'agy-xmas-pose-idle',
    'agy-xmas-pose-sleepy',
    'agy-xmas-pose-think',
    'agy-xmas-pose-type',
    'agy-xmas-pose-done'
  ];

  const DEFAULT_PREFS = Object.freeze({
    enabled: true,
    lights: true,
    snow: true,
    composerScene: true,
    props: true,
    hakimiXmas: true,
    countdown: true
  });

  // Flat-geometric dark-ink catchable props (1.6px uniform ink outline, zero neon blur)
  const PROP_CATALOG = [
    {
      kind: 'gift',
      label: '条纹礼盒',
      burst: 'confetti',
      blessing: '拆开今日份冬日好运礼盒！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><rect x="7" y="16" width="26" height="18" rx="2" fill="var(--xmas-bulb-1, #4285F4)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><line x1="14" y1="16" x2="14" y2="34" stroke="var(--xmas-ink, #182230)" stroke-width="1.2" opacity="0.28"/><line x1="26" y1="16" x2="26" y2="34" stroke="var(--xmas-ink, #182230)" stroke-width="1.2" opacity="0.28"/><rect x="5" y="12" width="30" height="5.5" rx="1.5" fill="var(--xmas-snow, #FFFFFF)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><rect x="17.5" y="12" width="5" height="22" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4"/><path d="M20 12 C15 6, 10 8.5, 14 12 M20 12 C25 6, 30 8.5, 26 12" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linecap="round"/></svg>'
    },
    {
      kind: 'bell',
      label: '细线铃铛',
      burst: 'shockwave',
      blessing: '叮当叮当！灵感与顺遂正赶来~',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><path d="M20 8 C14 8, 11 13, 10 21 L7.5 27.5 H32.5 L30 21 C29 13, 26 8, 20 8 Z" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linejoin="round"/><path d="M14.5 14.5 C15.2 12, 17 10.6, 19 10.4" fill="none" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round"/><circle cx="20" cy="30.2" r="2.8" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.5"/><path d="M15.5 8 C17 4.5, 23 4.5, 24.5 8" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linecap="round"/></svg>'
    },
    {
      kind: 'gingerbread',
      label: '几何姜饼人',
      burst: 'icing',
      blessing: '咬一口酥脆姜饼，代码丝滑无报错！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><circle cx="20" cy="11.5" r="6" fill="#C98349" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><path d="M10.5 19 H29.5 C31.5 19, 31.5 23, 29.5 23 H25.5 L26.5 32.5 C26.8 34.5, 23.2 35, 22.2 33 L20 28.5 L17.8 33 C16.8 35, 13.2 34.5, 13.5 32.5 L14.5 23 H10.5 C8.5 23, 8.5 19, 10.5 19 Z" fill="#C98349" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linejoin="round"/><circle cx="17.8" cy="10.8" r="1.1" fill="var(--xmas-ink, #182230)"/><circle cx="22.2" cy="10.8" r="1.1" fill="var(--xmas-ink, #182230)"/><path d="M17.5 13.6 Q20 15.5 22.5 13.6" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/><circle cx="20" cy="22.2" r="1.5" fill="var(--xmas-accent, #EA4335)"/><circle cx="20" cy="25.8" r="1.5" fill="var(--xmas-bulb-3, #34A853)"/></svg>'
    },
    {
      kind: 'cane',
      label: '斜纹拐杖糖',
      burst: 'peppermint',
      blessing: '捕获红白拐杖糖，冬日心情加满糖！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><path d="M25 14.5 C25 8.5, 14 8.5, 14 14.5 V32 C14 34.2, 18.2 34.2, 18.2 32 V15 C18.2 12.6, 21 12.6, 21 15 C21 16.8, 25 16.8, 25 14.5 Z" fill="#FFFFFF" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linejoin="round"/><path d="M14.2 19.5 L18 17.2 M14.2 25 L18 22.7 M14.2 30.2 L18 27.9" stroke="var(--xmas-accent, #EA4335)" stroke-width="2.4" stroke-linecap="round"/></svg>'
    },
    {
      kind: 'snowman',
      label: '迷你雪人',
      burst: 'snowswirl',
      blessing: '小雪人送你一捧清脆冬雪祝福！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><circle cx="20" cy="26.5" r="8.2" fill="var(--xmas-snow, #FFFFFF)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><circle cx="20" cy="15.5" r="5.8" fill="var(--xmas-snow, #FFFFFF)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><line x1="14.2" y1="20.2" x2="25.8" y2="20.2" stroke="var(--xmas-accent, #EA4335)" stroke-width="2.8" stroke-linecap="round"/><line x1="23.5" y1="20.8" x2="25.5" y2="25.5" stroke="var(--xmas-accent, #EA4335)" stroke-width="2.2" stroke-linecap="round"/><circle cx="18" cy="14.5" r="1" fill="var(--xmas-ink, #182230)"/><circle cx="22" cy="14.5" r="1" fill="var(--xmas-ink, #182230)"/><polygon points="20,15.5 25,16.8 20,17.8" fill="#F28B30" stroke="var(--xmas-ink, #182230)" stroke-width="0.9"/><rect x="14.8" y="6.2" width="10.4" height="4" rx="1" fill="var(--xmas-ink, #182230)"/><line x1="12.5" y1="10.2" x2="27.5" y2="10.2" stroke="var(--xmas-ink, #182230)" stroke-width="1.8" stroke-linecap="round"/></svg>'
    },
    {
      kind: 'cocoa',
      label: '暖心热可可',
      burst: 'steam',
      blessing: '捧一杯热可可，愿冬夜清爽又松弛！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><path d="M14.5 11.5 Q13.5 9 15 7 M20 10.5 Q19 8 20.5 6 M25.5 11.5 Q24.5 9 26 7" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linecap="round" opacity="0.65"/><rect x="9" y="15" width="19" height="17" rx="3" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><path d="M28 18 H31.2 C33.4 18, 34 19.8, 34 22 C34 24.2, 33.4 26, 31.2 26 H28" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="2" stroke-linecap="round"/><rect x="11" y="16.8" width="15" height="3" rx="1.2" fill="#FFFFFF"/></svg>'
    },
    {
      kind: 'star',
      label: '八芒许愿星',
      burst: 'starflare',
      blessing: '摘下几何许愿星，来年星河皆顺意！',
      svg: '<svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><polygon points="20,4 23.4,14.6 34,11 26.4,20 34,29 23.4,25.4 20,36 16.6,25.4 6,29 13.6,20 6,11 16.6,14.6" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linejoin="round"/><circle cx="20" cy="20" r="3.2" fill="#FFFFFF" stroke="var(--xmas-ink, #182230)" stroke-width="1.2"/></svg>'
    }
  ];

  // Phase 1 Spec: Sparse 4 flat-geometric ink-outlined micro-ornaments along the thin snow contour
  // Left: Bauhaus striped gift (6%), slanted candy cane (25%)
  // Right (clear of Hakimi & tree): 3-leaf holly cluster (68%), crisp 8-pt & 4-pt snow stars (89%)
  const TRINKET_ITEMS = [
    {
      kind: 'gift',
      pos: '6%',
      title: '条纹小礼盒',
      svg: '<svg viewBox="0 0 22 20" width="18" height="16" aria-hidden="true"><rect x="3" y="6" width="16" height="12" rx="1.5" fill="var(--xmas-bulb-1, #4285F4)" stroke="var(--xmas-ink, #182230)" stroke-width="1.6"/><line x1="7.5" y1="6" x2="7.5" y2="18" stroke="var(--xmas-snow, #FFFFFF)" stroke-width="1.6"/><line x1="14.5" y1="6" x2="14.5" y2="18" stroke="var(--xmas-snow, #FFFFFF)" stroke-width="1.6"/><line x1="11" y1="6" x2="11" y2="18" stroke="var(--xmas-accent, #EA4335)" stroke-width="2.2"/><path d="M11 6 C8 2.2, 5.5 3.6, 8 6 M11 6 C14 2.2, 16.5 3.6, 14 6" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linecap="round"/></svg>'
    },
    {
      kind: 'cane',
      pos: '25%',
      title: '斜纹拐杖糖',
      svg: '<svg viewBox="0 0 20 22" width="16" height="17" aria-hidden="true"><g transform="rotate(-14 10 11)"><path d="M14.5 7.5 C14.5 3.5, 7.5 3.5, 7.5 7.5 V18.2 C7.5 19.8, 10.6 19.8, 10.6 18.2 V8 C10.6 6.4, 12 6.4, 12 8 C12 9.2, 14.5 9.2, 14.5 7.5 Z" fill="#FFFFFF" stroke="var(--xmas-ink, #182230)" stroke-width="1.6" stroke-linejoin="round"/><line x1="7.8" y1="11.5" x2="10.4" y2="10" stroke="var(--xmas-accent, #EA4335)" stroke-width="2" stroke-linecap="round"/><line x1="7.8" y1="14.8" x2="10.4" y2="13.3" stroke="var(--xmas-accent, #EA4335)" stroke-width="2" stroke-linecap="round"/><line x1="7.8" y1="18" x2="10.4" y2="16.5" stroke="var(--xmas-accent, #EA4335)" stroke-width="2" stroke-linecap="round"/></g></svg>'
    },
    {
      kind: 'holly',
      pos: '68%',
      title: '冬青红果',
      svg: '<svg viewBox="0 0 24 16" width="20" height="13" aria-hidden="true"><path d="M12 10 L4 5 L5.5 11.5 Z" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 10 L20 5 L18.5 11.5 Z" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 10 L9 3 L15 3 Z" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="9.2" r="2" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.2"/><circle cx="9.8" cy="11.6" r="1.8" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.2"/><circle cx="14.2" cy="11.6" r="1.8" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.2"/></svg>'
    },
    {
      kind: 'star',
      pos: '89%',
      title: '几何雪花星',
      svg: '<svg viewBox="0 0 22 18" width="18" height="15" aria-hidden="true"><g stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linecap="round"><line x1="7" y1="3" x2="7" y2="11"/><line x1="3" y1="7" x2="11" y2="7"/><line x1="4.2" y1="4.2" x2="9.8" y2="9.8"/><line x1="9.8" y1="4.2" x2="4.2" y2="9.8"/></g><circle cx="7" cy="7" r="1.6" fill="var(--xmas-bulb-2, #FBBC05)"/><polygon points="16.5,8 17.5,11 20.5,12 17.5,13 16.5,16 15.5,13 12.5,12 15.5,11" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.1" stroke-linejoin="round"/></svg>'
    }
  ];

  // Crisp 4-point mini star dots on the tree (no blur, pure opacity twinkle)
  const TREE_LIGHT_DOTS = [
    { left: '49%', top: '13%', b: 2, delay: '0.0s', dur: '2.8s' },
    { left: '41%', top: '36%', b: 1, delay: '0.6s', dur: '3.2s' },
    { left: '58%', top: '40%', b: 3, delay: '1.1s', dur: '3.0s' },
    { left: '35%', top: '58%', b: 2, delay: '1.6s', dur: '3.4s' },
    { left: '52%', top: '61%', b: 1, delay: '0.9s', dur: '2.9s' },
    { left: '66%', top: '64%', b: 3, delay: '2.0s', dur: '3.2s' }
  ];

  const FALLBACK_SNOWMAN_SVG =
    '<svg class="agy-xmas-snowman-svg" viewBox="0 0 96 104" width="58" height="64" aria-hidden="true">' +
    '<circle cx="48" cy="73" r="24" fill="var(--xmas-snow, #FFFFFF)" stroke="var(--xmas-ink, #182230)" stroke-width="2.6"/>' +
    '<circle cx="48" cy="39" r="17" fill="var(--xmas-snow, #FFFFFF)" stroke="var(--xmas-ink, #182230)" stroke-width="2.6"/>' +
    '<path d="M24 67 L11 56 M72 67 L85 56" stroke="var(--xmas-ink, #182230)" stroke-width="2.8" stroke-linecap="round"/>' +
    '<path d="M33 53 H63" stroke="var(--xmas-accent, #EA4335)" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M55 55 L60 70" stroke="var(--xmas-accent, #EA4335)" stroke-width="6" stroke-linecap="round"/>' +
    '<circle cx="42" cy="36" r="2.3" fill="var(--xmas-ink, #182230)"/>' +
    '<circle cx="54" cy="36" r="2.3" fill="var(--xmas-ink, #182230)"/>' +
    '<polygon points="48,38.5 61,41.8 48,44.5" fill="#F28B30" stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linejoin="round"/>' +
    '<path d="M43 46.5 Q48 50 53 46.5" fill="none" stroke="var(--xmas-ink, #182230)" stroke-width="1.8" stroke-linecap="round"/>' +
    '<circle cx="48" cy="68" r="2.2" fill="var(--xmas-ink, #182230)"/>' +
    '<circle cx="48" cy="78" r="2.2" fill="var(--xmas-ink, #182230)"/>' +
    '<rect x="34" y="10" width="28" height="12" rx="2" fill="var(--xmas-ink, #182230)"/>' +
    '<rect x="27" y="20" width="42" height="4.5" rx="2" fill="var(--xmas-ink, #182230)"/>' +
    '<rect x="34" y="17" width="28" height="3" fill="var(--xmas-accent, #EA4335)"/>' +
    '</svg>';

  const FALLBACK_TREE_SVG =
    '<svg class="agy-xmas-tree-svg" viewBox="0 0 112 130" width="74" height="86" aria-hidden="true">' +
    '<rect x="49" y="105" width="14" height="18" rx="2" fill="#8C5B38" stroke="var(--xmas-ink, #182230)" stroke-width="2.4"/>' +
    '<polygon points="56,22 83,55 29,55" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<polygon points="56,46 91,84 21,84" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<polygon points="56,70 98,110 14,110" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<line x1="40" y1="44" x2="72" y2="44" stroke="var(--xmas-snow, #FFFFFF)" stroke-width="3.4" stroke-linecap="round"/>' +
    '<line x1="31" y1="74" x2="81" y2="74" stroke="var(--xmas-snow, #FFFFFF)" stroke-width="3.6" stroke-linecap="round"/>' +
    '<circle cx="45" cy="64" r="3.6" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4"/>' +
    '<circle cx="66" cy="69" r="3.6" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4"/>' +
    '<circle cx="39" cy="95" r="3.8" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4"/>' +
    '<circle cx="62" cy="93" r="3.8" fill="var(--xmas-bulb-1, #4285F4)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4"/>' +
    '<polygon class="agy-xmas-tree-star" points="56,5 60,14 70,15 62.5,21.5 64.5,31 56,26 47.5,31 49.5,21.5 42,15 52,14" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.8" stroke-linejoin="round"/>' +
    '</svg>';

  // --- Runtime state ---
  let destroyed = false;
  let prefs = loadPrefs();

  // Asset cache
  const assetCache = Object.create(null);
  let lastLoadedAssetBase = '';
  let portWatchHooked = false;
  let origSetTelemetryPort = null;

  // DOM handles
  let topbarLightsEl = null;
  let newchatGarlandEl = null;
  let cornerAccentsEl = null;
  let snowLayerEl = null;
  let composerStageEl = null;
  let treeSlotEl = null;
  let snowmanSlotEl = null;
  let hollyLeftEl = null;
  let hollyRightEl = null;
  let propsLayerEl = null;
  let countdownBtnEl = null;
  let countdownPopEl = null;
  let nyOverlayEl = null;
  let nyCanvasEl = null;

  // Layout & observers
  let composerEl = null;
  let composerResizeObserver = null;
  let hakimiStageObserver = null;
  let hakimiImgObserver = null;
  let hakimiPillObserver = null;
  let rootMuseModeObserver = null;
  let observedHakimiStage = null;
  let observedHakimiImg = null;
  let observedHakimiPill = null;
  let layoutRaf = 0;
  let lastStageRectKey = '';
  let lastBadgeText = '';
  let syncIntervalId = 0;
  let hakimiEvalTimer = 0;
  let hakimiSyncTimer = 0;

  // Hakimi state machine
  let hakimiOnComposer = false;
  let hakimiWasBusy = false;
  let lastDetectedPose = 'idle';
  let initialHakimiWelcomeDone = false;
  let treeInteracting = false;
  let treeInteractTimer = 0;
  let lastTreeInteractAt = 0;
  let savedOriginalHakimiSrc = '';
  let appliedXmasSrc = '';

  // Catchable props engine
  let propSpawnTimer = 0;
  let propDespawnTimer = 0;
  let activePropEl = null;
  let sessionCatchCount = 0;

  // Countdown & New Year celebration
  let countdownOpen = false;
  let countdownTickTimer = 0;
  let midnightWatchTimer = 0;
  let lastSeenYear = new Date().getFullYear();
  let nyActive = false;
  let nyRaf = 0;
  let nyAutoDismissTimer = 0;

  // Media query & listener tracking for clean destroy()
  let reducedMotionMql = null;
  let reducedMotionListener = null;
  const cleanups = [];

  function addListener(target, event, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(event, handler, options);
    cleanups.push(() => {
      try {
        target.removeEventListener(event, handler, options);
      } catch (_) {}
    });
  }

  // --- Preferences & DOM attributes ---
  function loadPrefs() {
    const out = Object.assign({}, DEFAULT_PREFS);
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const key of Object.keys(DEFAULT_PREFS)) {
            if (typeof parsed[key] === 'boolean') out[key] = parsed[key];
          }
        }
      }
    } catch (_) {}
    return out;
  }

  function savePrefs(next) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch (_) {}
  }

  function syncDomEnabledVisibility() {
    const on = !!prefs.enabled;
    const nodes = [
      topbarLightsEl,
      newchatGarlandEl,
      cornerAccentsEl,
      snowLayerEl,
      composerStageEl,
      propsLayerEl,
      countdownBtnEl,
      countdownPopEl
    ];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (!el) continue;
      el.hidden = !on;
      el.style.display = on ? '' : 'none';
    }
  }

  function syncRootAttributes() {
    const root = document.documentElement;
    if (!root) return;
    const on = !!prefs.enabled;
    root.setAttribute('data-agy-xmas', on ? '1' : '0');
    root.setAttribute('data-agy-xmas-lights', on && prefs.lights ? '1' : '0');
    root.setAttribute('data-agy-xmas-snow', on && prefs.snow ? '1' : '0');
    root.setAttribute('data-agy-xmas-stage', on && prefs.composerScene ? '1' : '0');
    root.setAttribute('data-agy-xmas-props', on && prefs.props ? '1' : '0');
    root.setAttribute('data-agy-xmas-countdown', on && prefs.countdown ? '1' : '0');
    root.setAttribute('data-agy-xmas-hakimi', on && prefs.hakimiXmas ? '1' : '0');
    syncDomEnabledVisibility();
  }

  function isMotionReduced() {
    if (document.documentElement.getAttribute('data-agy-motion') === 'off') return true;
    try {
      if (reducedMotionMql) return !!reducedMotionMql.matches;
      if (window.matchMedia) return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_) {}
    return false;
  }

  // --- Asset URL & Preloading ---
  function normalizePort(raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return 0;
    return n;
  }

  function getAssetBaseUrl() {
    if (typeof window.__agyXmasAssetBase === 'string' && window.__agyXmasAssetBase.trim()) {
      return window.__agyXmasAssetBase.replace(/\/+$/, '');
    }
    const port = normalizePort(window.__agyTelemetryPort);
    if (!port) return '';
    return 'http://127.0.0.1:' + port + '/outfits/christmas';
  }

  function isAssetReady(name) {
    const entry = assetCache[name];
    return !!(entry && entry.loaded && entry.img && entry.img.complete && entry.img.naturalWidth > 0);
  }

  function preloadChristmasAssets(force) {
    const base = getAssetBaseUrl();
    if (!base) return;
    if (!force && base === lastLoadedAssetBase) return;
    lastLoadedAssetBase = base;

    for (let i = 0; i < ASSET_NAMES.length; i++) {
      const name = ASSET_NAMES[i];
      const url = base + '/' + name + '?v=' + ASSET_VERSION;
      const prev = assetCache[name];
      if (prev && prev.url === url && prev.loaded) continue;

      const img = new Image();
      assetCache[name] = { url, loaded: false, img };
      img.onload = () => {
        if (destroyed) return;
        if (img.complete && img.naturalWidth > 0) {
          assetCache[name] = { url, loaded: true, img };
          applyLoadedAssetToStage(name);
        }
      };
      img.onerror = () => {
        if (assetCache[name] && assetCache[name].url === url) {
          assetCache[name].loaded = false;
        }
      };
      img.src = url;
    }
  }

  function applyLoadedAssetToStage(name) {
    if (name === 'xmas-tree.webp') {
      hydrateSlotImage(treeSlotEl, '.agy-xmas-tree-img', '.agy-xmas-tree-svg', name, '圣诞树');
    } else if (name === 'xmas-snowman.webp') {
      hydrateSlotImage(snowmanSlotEl, '.agy-xmas-snowman-img', '.agy-xmas-snowman-svg', name, '圣诞雪人');
    } else if (
      name === 'hakimi-idle.webp' ||
      name === 'hakimi-sleepy.webp' ||
      name === 'hakimi-think.webp' ||
      name === 'hakimi-think2.webp' ||
      name === 'hakimi-type.webp' ||
      name === 'hakimi-type2.webp' ||
      name === 'hakimi-done.webp' ||
      name === 'hakimi-dyn-idle.webp' ||
      name === 'hakimi-dyn-think.webp' ||
      name === 'hakimi-dyn-type.webp' ||
      name === 'hakimi-dyn-done.webp'
    ) {
      syncHakimiChristmasOutfit();
      syncControlCenterPreviewImage();
    } else if (name === 'hakimi-tree.webp' || name === 'hakimi-dyn-tree.webp') {
      const wantDynTree = isDynamicMuseMode();
      if ((wantDynTree && name === 'hakimi-dyn-tree.webp') || (!wantDynTree && name === 'hakimi-tree.webp')) {
        if (hakimiOnComposer && !initialHakimiWelcomeDone && prefs.enabled && prefs.composerScene && prefs.hakimiXmas) {
          initialHakimiWelcomeDone = true;
          window.setTimeout(() => {
            if (!destroyed && hakimiOnComposer && !treeInteracting) {
              triggerTreeInteraction({ source: 'welcome' });
            }
          }, 420);
        }
      }
    }
  }

  function hydrateSlotImage(slotEl, imgSel, svgSel, assetName, altText) {
    if (!slotEl || !isAssetReady(assetName)) return;
    const entry = assetCache[assetName];
    let img = slotEl.querySelector(imgSel);
    if (!img) {
      img = document.createElement('img');
      img.className = imgSel.slice(1);
      img.alt = altText;
      img.draggable = false;
      slotEl.insertBefore(img, slotEl.firstChild);
    }
    if (img.src !== entry.url) img.src = entry.url;
    img.style.display = '';
    const svg = slotEl.querySelector(svgSel);
    if (svg) svg.style.display = 'none';
    slotEl.classList.add('has-webp');
  }

  function hookTelemetryPortUpdates() {
    if (portWatchHooked) return;
    portWatchHooked = true;
    if (typeof window.__agySetTelemetryPort === 'function' && !window.__agySetTelemetryPort.__agyXmasWrapped) {
      origSetTelemetryPort = window.__agySetTelemetryPort;
      const wrapped = function () {
        const res = origSetTelemetryPort.apply(this, arguments);
        if (!destroyed) {
          preloadChristmasAssets(false);
        }
        return res;
      };
      wrapped.__agyXmasWrapped = true;
      window.__agySetTelemetryPort = wrapped;
    }
  }

  // --- Shared crisp geometric burst particles & blessing toast ---
  function spawnBurstParticles(x, y, styleKind) {
    const host = propsLayerEl || document.body;
    if (!host || isMotionReduced()) return;

    const burst = document.createElement('div');
    burst.className = 'agy-xmas-burst-fx notranslate is-' + (styleKind || 'sparkle');
    burst.style.left = Math.round(x) + 'px';
    burst.style.top = Math.round(y) + 'px';

    if (styleKind === 'shockwave' || styleKind === 'starflare') {
      const ring = document.createElement('span');
      ring.className = 'agy-xmas-burst-ring';
      burst.appendChild(ring);
    }

    const paletteByStyle = {
      confetti: ['var(--xmas-bulb-1, #4285F4)', 'var(--xmas-bulb-2, #FBBC05)', 'var(--xmas-bulb-3, #34A853)', 'var(--xmas-accent, #EA4335)'],
      shockwave: ['var(--xmas-bulb-2, #FBBC05)', 'var(--xmas-accent, #EA4335)', 'var(--xmas-snow, #FFFFFF)'],
      icing: ['#FFFFFF', 'var(--xmas-bulb-2, #FBBC05)', 'var(--xmas-accent, #EA4335)', 'var(--xmas-bulb-3, #34A853)'],
      peppermint: ['var(--xmas-accent, #EA4335)', '#FFFFFF', 'var(--xmas-ink, #182230)'],
      snowswirl: ['var(--xmas-snow, #FFFFFF)', 'var(--xmas-snow-lip, #D2E3FC)', 'var(--xmas-cord, #CBD5E1)'],
      steam: ['var(--xmas-snow, #FFFFFF)', 'var(--xmas-bulb-2, #FBBC05)', 'var(--xmas-accent, #EA4335)'],
      starflare: ['var(--xmas-bulb-2, #FBBC05)', '#FFFFFF', 'var(--xmas-bulb-1, #4285F4)'],
      sparkle: ['var(--xmas-bulb-2, #FBBC05)', 'var(--xmas-bulb-1, #4285F4)', '#FFFFFF']
    };
    const colors = paletteByStyle[styleKind] || paletteByStyle.sparkle;
    const count = styleKind === 'starflare' ? 10 : 8;

    for (let i = 0; i < count; i++) {
      const p = document.createElement('span');
      p.className = 'agy-xmas-burst-particle';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 22 + Math.random() * 38;
      const dx = Math.round(Math.cos(angle) * dist);
      const dy = Math.round(Math.sin(angle) * dist - (styleKind === 'steam' ? 22 : 8));
      p.style.setProperty('--dx', dx + 'px');
      p.style.setProperty('--dy', dy + 'px');
      p.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 220) + 'deg');
      p.style.setProperty('--p-color', colors[i % colors.length]);
      p.style.setProperty('--p-size', (styleKind === 'confetti' ? 7 : 5 + (i % 2)) + 'px');
      p.style.setProperty('--p-radius', styleKind === 'confetti' ? '1px' : '50%');
      p.style.setProperty('--p-dur', (0.58 + Math.random() * 0.24).toFixed(2) + 's');
      burst.appendChild(p);
    }

    host.appendChild(burst);
    window.setTimeout(() => {
      if (burst.parentNode) burst.parentNode.removeChild(burst);
    }, 900);
  }

  function showBlessingToast(x, y, text) {
    const host = propsLayerEl || document.body;
    if (!host) return;
    const toast = document.createElement('div');
    toast.className = 'agy-xmas-toast notranslate';
    const dot = document.createElement('span');
    dot.className = 'agy-xmas-toast-dot';
    toast.appendChild(dot);
    toast.appendChild(document.createTextNode(text));

    const safeX = Math.max(168, Math.min((window.innerWidth || 1280) - 168, x));
    const safeY = Math.max(66, Math.min((window.innerHeight || 800) - 56, y - 24));
    toast.style.left = Math.round(safeX) + 'px';
    toast.style.top = Math.round(safeY) + 'px';
    host.appendChild(toast);

    window.requestAnimationFrame(() => {
      if (toast.parentNode) toast.classList.add('is-visible');
    });

    window.setTimeout(() => {
      toast.classList.remove('is-visible');
      window.setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 360);
    }, 1900);
  }

  // --- Feature 2: Precision Catenary Fairy Lights & Minimal New-Chat Star Pendant ---
  let lightsResizeTimer = 0;

  function createInteractiveBulb(index, xPx, yPx, tiltDeg) {
    const colorIdx = (index % 4) + 1;
    const bulb = document.createElement('div');
    bulb.setAttribute('role', 'button');
    bulb.tabIndex = -1;
    bulb.className = 'agy-xmas-bulb b' + colorIdx + ' is-b' + colorIdx;
    bulb.setAttribute('data-bulb', String(colorIdx));
    bulb.style.left = xPx.toFixed(1) + 'px';
    bulb.style.top = yPx.toFixed(1) + 'px';
    bulb.style.setProperty('--bulb-color', 'var(--xmas-bulb-' + (colorIdx === 4 ? '4, var(--xmas-accent)' : colorIdx) + ')');
    bulb.style.setProperty('--bulb-tilt', tiltDeg.toFixed(1) + 'deg');
    bulb.style.setProperty('--bulb-delay', ((index * 0.47) % 3.6).toFixed(2) + 's');
    bulb.style.setProperty('--sparkle-delay', ((index * 0.47) % 3.6).toFixed(2) + 's');

    // Refined slender boutique glass teardrop bulb (22x28) anchored cleanly at (11, 0) on the cord
    bulb.innerHTML =
      '<svg class="agy-xmas-bulb-svg" viewBox="0 0 22 28" width="22" height="28" aria-hidden="true">' +
      // Delicate 4-pt geometric glint beside glass (opacity-only twinkle, zero diffuse blob)
      '<g class="agy-xmas-bulb-sparkle">' +
      '<path d="M18.4 13.5 L19.0 15.3 L20.8 15.9 L19.0 16.5 L18.4 18.3 L17.8 16.5 L16.0 15.9 L17.8 15.3 Z" fill="var(--xmas-sparkle)"/>' +
      '<circle class="agy-xmas-bulb-dot" cx="3.6" cy="18.2" r="0.95"/>' +
      '</g>' +
      // Tiny sage pine sprig accent behind metal socket on alternating bulbs
      (index % 2 === 0
        ? '<path class="agy-xmas-pine-sprig" d="M11 4.2 L6.4 1.6 M11 4.2 L15.6 1.6 M11 4.8 L7.5 4.4 M11 4.8 L14.5 4.4" stroke-width="1.05"/>'
        : '') +
      // Short vertical drop stem & brushed metal socket anchored exactly to cord y=0
      '<line class="agy-xmas-bulb-stem" x1="11" y1="0" x2="11" y2="3.8"/>' +
      '<path class="agy-xmas-bulb-cap-svg" d="M8.4 3.6 H13.6 L14.2 7.4 H7.8 Z"/>' +
      '<line class="agy-xmas-bulb-thread" x1="8.4" y1="5.4" x2="13.6" y2="5.0"/>' +
      // Slender faceted glass teardrop body
      '<path class="agy-xmas-bulb-body" d="M8.2 7.4 H13.8 C15.7 10.6, 15.8 15.8, 13.8 19.6 C12.7 21.8, 11.7 23.4, 11 24.4 C10.3 23.4, 9.3 21.8, 8.2 19.6 C6.2 15.8, 6.3 10.6, 8.2 7.4 Z"/>' +
      // Subtle shaded facet on left inner curve for glass depth
      '<path class="agy-xmas-bulb-shade" d="M8.8 8.4 C7.4 11.4, 7.5 15.6, 9.2 19.0 C9.9 20.5, 10.5 21.6, 10.9 22.3 C9.8 19.6, 9.2 15.2, 9.6 8.4 Z"/>' +
      // Fine filament & delicate inner white specular crescent
      '<path class="agy-xmas-bulb-filament" d="M11 8.8 V15.4 M9.9 14.2 L11 15.6 L12.1 14.2"/>' +
      '<path class="agy-xmas-bulb-crescent" d="M13.2 10.2 C14.1 12.6, 14.0 15.6, 12.8 18.2"/>' +
      '</svg>';

    const swingBulb = (e) => {
      if (!isMotionReduced()) {
        const rect = bulb.getBoundingClientRect();
        const fromLeft = e && typeof e.clientX === 'number' ? e.clientX < rect.left + rect.width / 2 : (index % 2 === 0);
        bulb.classList.remove('is-swinging', 'swing-left', 'swing-right', 'is-flared');
        void bulb.offsetWidth;
        bulb.classList.add('is-swinging', 'is-flared', fromLeft ? 'swing-right' : 'swing-left');
        window.clearTimeout(bulb.__xmasTimer);
        bulb.__xmasTimer = window.setTimeout(() => {
          bulb.classList.remove('is-swinging', 'swing-left', 'swing-right', 'is-flared');
        }, 1050);
      } else {
        bulb.classList.add('is-flared');
        window.setTimeout(() => bulb.classList.remove('is-flared'), 450);
      }
    };

    bulb.addEventListener('pointerenter', swingBulb);
    bulb.addEventListener('click', (e) => {
      e.stopPropagation();
      swingBulb(e);
    });
    return bulb;
  }

  function renderTopbarLightsGeometry(wrap) {
    if (!wrap) return;
    const vw = Math.max(640, Math.round(window.innerWidth || 1280));
    const vh = 44;
    // Always use an EVEN number of catenary arcs (4 or 6) so screen center (50%) is a graceful peak knot
    // and NEVER collides with the centered New-Chat star pendant!
    const spans = vw >= 1680 ? 6 : 4;
    const spanW = vw / spans;
    const peakY = 1.8;
    const sagY = 16.5; // true trough y ~= 9.1px: delicate, never blocks sidebar/header items

    let cordD = 'M 0 ' + peakY.toFixed(1);
    const knotXs = [];
    const bulbPoints = [];

    for (let s = 0; s < spans; s++) {
      const x0 = s * spanW;
      const x2 = (s + 1) * spanW;
      const cx = (x0 + x2) * 0.5;
      const cy = sagY + (s % 2 === 0 ? 1.5 : -1.0);
      cordD += ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + peakY.toFixed(1);

      if (s > 0) knotXs.push(x0);

      // Place 3 bulbs per graceful catenary arc at exact mathematical points on the quadratic Bezier
      const ts = [0.22, 0.5, 0.78];
      for (let k = 0; k < ts.length; k++) {
        const t = ts[k];
        const mt = 1 - t;
        const bx = mt * mt * x0 + 2 * mt * t * cx + t * t * x2;
        const by = mt * mt * peakY + 2 * mt * t * cy + t * t * peakY;
        // Exact tangent slope dy/dx -> subtle gentle natural tilt along the curve
        const dx = 2 * mt * (cx - x0) + 2 * t * (x2 - cx);
        const dy = 2 * mt * (cy - peakY) + 2 * t * (peakY - cy);
        const tilt = Math.max(-10, Math.min(10, Math.atan2(dy, dx) * (180 / Math.PI) * 0.85));
        bulbPoints.push({ x: bx, y: by, tilt });
      }
    }

    const svgNS = 'http://www.w3.org/2000/svg';
    const wireSvg = document.createElementNS(svgNS, 'svg');
    wireSvg.setAttribute('class', 'agy-xmas-wire-svg');
    wireSvg.setAttribute('viewBox', '0 0 ' + vw + ' ' + vh);
    wireSvg.setAttribute('width', String(vw));
    wireSvg.setAttribute('height', String(vh));

    // Delicate dual-tone cord: subtle dark shadow base + fine metallic/cord highlight
    const outline = document.createElementNS(svgNS, 'path');
    outline.setAttribute('class', 'agy-xmas-wire-outline');
    outline.setAttribute('d', cordD);
    wireSvg.appendChild(outline);

    const core = document.createElementNS(svgNS, 'path');
    core.setAttribute('class', 'agy-xmas-wire-core');
    core.setAttribute('d', cordD);
    wireSvg.appendChild(core);

    // Subtle botanical holly & single-berry knot at each arc peak
    for (let i = 0; i < knotXs.length; i++) {
      const kx = knotXs[i];
      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('class', 'agy-xmas-cord-knot');
      g.setAttribute('transform', 'translate(' + kx.toFixed(1) + ',' + (peakY + 0.5).toFixed(1) + ')');
      g.innerHTML =
        '<path class="agy-xmas-knot-leaf" d="M0 0 C-4.2 -1.2 -7.4 1.2 -9.4 4.4 C-6.0 4.6 -2.6 3.0 0 0 Z"/>' +
        '<path class="agy-xmas-knot-leaf" d="M0 0 C4.2 -1.2 7.4 1.2 9.4 4.4 C6.0 4.6 2.6 3.0 0 0 Z"/>' +
        '<circle class="agy-xmas-knot-berry" cx="0" cy="1.8" r="2.2"/>' +
        '<circle cx="-0.7" cy="1.1" r="0.6" fill="#FFFFFF" opacity="0.85"/>';
      wireSvg.appendChild(g);
    }

    const bulbRow = document.createElement('div');
    bulbRow.className = 'agy-xmas-bulb-row';
    for (let i = 0; i < bulbPoints.length; i++) {
      bulbRow.appendChild(createInteractiveBulb(i, bulbPoints[i].x, bulbPoints[i].y, bulbPoints[i].tilt));
    }

    wrap.textContent = '';
    wrap.appendChild(wireSvg);
    wrap.appendChild(bulbRow);
  }

  function buildTopbarLights() {
    const existing = document.getElementById('agy-xmas-topbar-lights');
    if (existing) {
      topbarLightsEl = existing;
      renderTopbarLightsGeometry(existing);
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'agy-xmas-topbar-lights';
    wrap.className = 'notranslate';
    wrap.setAttribute('aria-hidden', 'true');
    renderTopbarLightsGeometry(wrap);

    document.body.appendChild(wrap);
    topbarLightsEl = wrap;
  }

  function buildNewchatGarland() {
    const existing = document.getElementById('agy-xmas-newchat-garland');
    if (existing) {
      newchatGarlandEl = existing;
      return;
    }

    // Minimalist boutique single vertical fine-gold star & pine pendant on empty new-chat view
    // (Never collides with the topbar catenary fairy lights!)
    const wrap = document.createElement('div');
    wrap.id = 'agy-xmas-newchat-garland';
    wrap.className = 'notranslate';
    wrap.setAttribute('aria-hidden', 'true');

    const inner = document.createElement('div');
    inner.className = 'agy-xmas-garland-inner';
    inner.innerHTML =
      '<svg class="agy-xmas-pendant-svg" viewBox="0 0 96 76" width="96" height="76" aria-hidden="true">' +
      // Fine vertical hanging gold thread
      '<line class="agy-xmas-pendant-thread" x1="48" y1="0" x2="48" y2="27"/>' +
      // Delicate symmetrical fine-line botanical sprigs flanking top of star
      '<g class="agy-xmas-pendant-botanical">' +
      '<path d="M48 25 C40 23 32 19 25 14 M41 22 L38 16 M35 19 L30 20 M31 17 L28 11"/>' +
      '<path d="M48 25 C56 23 64 19 71 14 M55 22 L58 16 M61 19 L66 20 M65 17 L68 11"/>' +
      '<circle class="agy-xmas-pendant-berry" cx="44.2" cy="24.5" r="1.7"/>' +
      '<circle class="agy-xmas-pendant-berry" cx="51.8" cy="24.5" r="1.7"/>' +
      '</g>' +
      // Fine concentric Art-Deco ring + crisp 8-point gold North Star emblem
      '<circle class="agy-xmas-pendant-ring" cx="48" cy="45" r="15.5"/>' +
      '<polygon class="agy-xmas-garland-star" points="48,29.5 50.6,41.6 62.5,45 50.6,48.4 48,60.5 45.4,48.4 33.5,45 45.4,41.6"/>' +
      '<polygon class="agy-xmas-pendant-substar" points="48,37.2 49.4,43.2 55.2,45 49.4,46.8 48,52.8 46.6,46.8 40.8,45 46.6,43.2"/>' +
      '<circle class="agy-xmas-pendant-dot" cx="48" cy="67.5" r="1.8"/>' +
      '<line class="agy-xmas-pendant-thread" x1="48" y1="60.5" x2="48" y2="65.7"/>' +
      '</svg>';

    wrap.appendChild(inner);
    document.body.appendChild(wrap);
    newchatGarlandEl = wrap;
  }

  function buildCornerAccents() {
    const existing = document.getElementById('agy-xmas-corner-accents');
    if (existing) {
      cornerAccentsEl = existing;
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'agy-xmas-corner-accents';
    wrap.className = 'notranslate';
    wrap.setAttribute('aria-hidden', 'true');
    // Minimal fine-line geometric 6-ray snow crystals in safe corners
    wrap.innerHTML =
      '<div class="agy-xmas-corner-item is-top-right">' +
      '<svg class="agy-xmas-frost-star" viewBox="0 0 64 64" width="56" height="56">' +
      '<g transform="translate(38, 22)" stroke="currentColor" stroke-width="1.35" stroke-linecap="round">' +
      '<line x1="-11" y1="0" x2="11" y2="0"/><line x1="-5.5" y1="-9.5" x2="5.5" y2="9.5"/><line x1="5.5" y1="-9.5" x2="-5.5" y2="9.5"/>' +
      '<circle cx="0" cy="0" r="2" fill="var(--xmas-snow, #FFFFFF)"/>' +
      '</g></svg></div>' +
      '<div class="agy-xmas-corner-item is-bottom-right">' +
      '<svg class="agy-xmas-frost-star" viewBox="0 0 64 64" width="52" height="52">' +
      '<g transform="translate(38, 38)" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">' +
      '<line x1="-9" y1="0" x2="9" y2="0"/><line x1="0" y1="-9" x2="0" y2="9"/>' +
      '<line x1="-6" y1="-6" x2="6" y2="6"/><line x1="6" y1="-6" x2="-6" y2="6"/>' +
      '</g></svg></div>';

    document.body.appendChild(wrap);
    cornerAccentsEl = wrap;
  }

  // --- Feature 3: Thin 2-Tone Composer Snow Contour + Flat Ornaments + Hakimi Interaction ---
  function buildComposerStage() {
    const existing = document.getElementById('agy-xmas-composer-stage');
    if (existing) {
      composerStageEl = existing;
      treeSlotEl = existing.querySelector('.agy-xmas-tree-slot');
      snowmanSlotEl = existing.querySelector('.agy-xmas-snowman-slot');
      hollyLeftEl = existing.querySelector('.agy-xmas-holly-corner.is-left');
      hollyRightEl = existing.querySelector('.agy-xmas-holly-corner.is-right');
      return;
    }

    const stage = document.createElement('div');
    stage.id = 'agy-xmas-composer-stage';
    stage.className = 'notranslate is-hidden';

    // Phase 1 Spec: Low, graceful 10-14px undulating 2-tone snow contour tapering to 3px at ends
    // Sits strictly behind Hakimi (z-index: 2 vs Hakimi z-index: 4) with crisp 1.5px ink outline
    const snowdrift = document.createElement('div');
    snowdrift.className = 'agy-xmas-snowdrift';
    snowdrift.setAttribute('aria-hidden', 'true');
    snowdrift.innerHTML =
      '<svg class="agy-xmas-snowdrift-svg agy-xmas-snow-svg" viewBox="0 0 640 16" preserveAspectRatio="none">' +
      // Crisp 3px cool snow-lip shadow band along bottom edge
      '<path class="agy-xmas-snow-lip" d="M 4 16 L 4 12.5 C 76 6.5, 162 11, 246 8.5 C 330 6, 412 11.5, 496 7.5 C 556 5, 606 9.5, 636 12.5 L 636 16 Z"/>' +
      // Pure upper snow face (leaves crisp 3px snow-lip visible below)
      '<path class="agy-xmas-snow-top" d="M 4 13 L 4 11.5 C 76 5, 162 9.5, 246 7 C 330 4.5, 412 10, 496 6 C 556 3.5, 606 8, 636 11.5 L 636 13 Z"/>' +
      // Crisp 1.5px ink top contour line
      '<path class="agy-xmas-snow-outline" d="M 4 12 C 76 5, 162 9.5, 246 7 C 330 4.5, 412 10, 496 6 C 556 3.5, 606 8, 636 12" fill="none" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg>';
    stage.appendChild(snowdrift);

    // Restrained fine-line corner jingle bells
    const makeHolly = (side) => {
      const el = document.createElement('div');
      el.setAttribute('role', 'button');
      el.tabIndex = -1;
      el.className = 'agy-xmas-holly-corner is-' + side;
      el.title = '点一下摇响圣诞小铃铛';
      el.innerHTML =
        '<svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true">' +
        '<path d="M14 11 L6 7 L8 13 Z" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<path d="M14 11 L22 7 L20 13 Z" fill="var(--xmas-bulb-3, #34A853)" stroke="var(--xmas-ink, #182230)" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<path d="M14 11 C11 12.5, 10.2 17, 9.5 20.5 H18.5 C17.8 17, 17 12.5, 14 11 Z" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<circle cx="14" cy="21.8" r="1.6" fill="var(--xmas-ink, #182230)"/>' +
        '<circle cx="12.6" cy="11" r="1.8" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.1"/>' +
        '<circle cx="15.4" cy="11" r="1.8" fill="var(--xmas-accent, #EA4335)" stroke="var(--xmas-ink, #182230)" stroke-width="1.1"/>' +
        '</svg>';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        ringHollyCorners(el);
        const r = el.getBoundingClientRect();
        spawnBurstParticles(r.left + r.width / 2, r.top + r.height / 2, 'shockwave');
      });
      return el;
    };
    hollyLeftEl = makeHolly('left');
    hollyRightEl = makeHolly('right');
    stage.appendChild(hollyLeftEl);
    stage.appendChild(hollyRightEl);

    // Sparse flat-geometric ink-outlined micro-ornaments (4 total)
    const scatter = document.createElement('div');
    scatter.className = 'agy-xmas-scatter';
    for (let i = 0; i < TRINKET_ITEMS.length; i++) {
      const item = TRINKET_ITEMS[i];
      const t = document.createElement('div');
      t.setAttribute('role', 'button');
      t.tabIndex = -1;
      t.className = 'agy-xmas-trinket is-' + item.kind;
      t.setAttribute('data-kind', item.kind);
      t.style.left = item.pos;
      t.title = item.title;
      t.innerHTML = item.svg;
      t.addEventListener('click', (e) => {
        e.stopPropagation();
        t.classList.remove('is-bouncing');
        void t.offsetWidth;
        t.classList.add('is-bouncing');
        window.clearTimeout(t.__xmasTimer);
        t.__xmasTimer = window.setTimeout(() => t.classList.remove('is-bouncing'), 620);
        const r = t.getBoundingClientRect();
        spawnBurstParticles(r.left + r.width / 2, r.top + 6, item.kind === 'gift' ? 'confetti' : 'sparkle');
      });
      scatter.appendChild(t);
    }
    stage.appendChild(scatter);

    // Iconic smiling snowman slot (left side of snow contour)
    const snowman = document.createElement('div');
    snowman.setAttribute('role', 'button');
    snowman.tabIndex = -1;
    snowman.className = 'agy-xmas-snowman-slot';
    snowman.title = '点点圣诞雪人，抖落小雪花！';
    snowman.innerHTML = FALLBACK_SNOWMAN_SVG;
    snowman.addEventListener('click', (e) => {
      e.stopPropagation();
      snowman.classList.remove('is-wobbling');
      void snowman.offsetWidth;
      snowman.classList.add('is-wobbling');
      window.clearTimeout(snowman.__xmasTimer);
      snowman.__xmasTimer = window.setTimeout(() => snowman.classList.remove('is-wobbling'), 720);
      const r = snowman.getBoundingClientRect();
      spawnBurstParticles(r.left + r.width / 2, r.top + r.height * 0.35, 'snowswirl');
      playJingleBell();
      if (hakimiOnComposer && !treeInteracting && prefs.hakimiXmas) {
        triggerTreeInteraction({ source: 'snowman-click' });
      }
    });
    stage.appendChild(snowman);
    snowmanSlotEl = snowman;

    // Snow-dusted mini Christmas tree slot (right side beside Hakimi)
    const tree = document.createElement('div');
    tree.setAttribute('role', 'button');
    tree.tabIndex = -1;
    tree.className = 'agy-xmas-tree-slot';
    tree.title = '点亮圣诞树星星';
    tree.innerHTML = FALLBACK_TREE_SVG;

    const lightsOverlay = document.createElement('div');
    lightsOverlay.className = 'agy-xmas-tree-lights';
    for (let i = 0; i < TREE_LIGHT_DOTS.length; i++) {
      const d = TREE_LIGHT_DOTS[i];
      const dot = document.createElement('span');
      dot.className = 'agy-xmas-tree-light';
      dot.style.left = d.left;
      dot.style.top = d.top;
      dot.style.setProperty('--bulb-color', 'var(--xmas-bulb-' + d.b + ')');
      dot.style.setProperty('--twinkle-delay', d.delay);
      dot.style.setProperty('--twinkle-dur', d.dur);
      lightsOverlay.appendChild(dot);
    }
    tree.appendChild(lightsOverlay);

    tree.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerTreeInteraction({ source: 'tree-click', force: true });
    });
    stage.appendChild(tree);
    treeSlotEl = tree;

    document.body.appendChild(stage);
    composerStageEl = stage;

    if (isAssetReady('xmas-tree.webp')) applyLoadedAssetToStage('xmas-tree.webp');
    if (isAssetReady('xmas-snowman.webp')) applyLoadedAssetToStage('xmas-snowman.webp');
  }

  function ringHollyCorners(singleEl) {
    const targets = singleEl ? [singleEl] : [hollyLeftEl, hollyRightEl];
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      if (!el) continue;
      el.classList.remove('is-ringing');
      void el.offsetWidth;
      el.classList.add('is-ringing');
      window.clearTimeout(el.__ringTimer);
      el.__ringTimer = window.setTimeout(() => el.classList.remove('is-ringing'), 860);
    }
    playJingleBell();
  }

  function scheduleComposerLayout() {
    if (destroyed || layoutRaf) return;
    layoutRaf = window.requestAnimationFrame(() => {
      layoutRaf = 0;
      syncComposerStageLayout();
    });
  }

  function bindComposerObserver(nextComposer) {
    if (composerEl === nextComposer) return;
    if (composerResizeObserver && composerEl) {
      try { composerResizeObserver.unobserve(composerEl); } catch (_) {}
    }
    composerEl = nextComposer;
    if (composerEl && typeof window.ResizeObserver === 'function') {
      if (!composerResizeObserver) {
        composerResizeObserver = new window.ResizeObserver(() => {
          scheduleComposerLayout();
        });
      }
      try { composerResizeObserver.observe(composerEl); } catch (_) {}
    }
  }

  function syncComposerStageLayout() {
    if (!composerStageEl) return;
    if (!prefs.enabled || !prefs.composerScene) {
      if (lastStageRectKey !== 'off') {
        lastStageRectKey = 'off';
        composerStageEl.classList.add('is-hidden');
      }
      return;
    }

    const composer = document.querySelector('.surface-composer');
    bindComposerObserver(composer);

    if (!composer) {
      if (lastStageRectKey !== 'hidden') {
        lastStageRectKey = 'hidden';
        composerStageEl.classList.add('is-hidden');
      }
      return;
    }

    const cr = composer.getBoundingClientRect();
    if (cr.width < 180 || cr.top < 80 || cr.height === 0) {
      if (lastStageRectKey !== 'hidden') {
        lastStageRectKey = 'hidden';
        composerStageEl.classList.add('is-hidden');
      }
      return;
    }

    const left = Math.round(cr.left);
    const width = Math.round(cr.width);
    const bottom = Math.round((window.innerHeight || 800) - cr.top);
    const compact = width < 460 ? 1 : 0;
    const key = left + ',' + width + ',' + bottom + ',' + compact;

    if (key !== lastStageRectKey) {
      lastStageRectKey = key;
      composerStageEl.classList.remove('is-hidden');
      composerStageEl.style.left = left + 'px';
      composerStageEl.style.width = width + 'px';
      composerStageEl.style.bottom = bottom + 'px';
      composerStageEl.classList.toggle('is-compact', compact === 1);
    }
  }

  // --- Hakimi x Tree State Machine (zero forced-reflow hot path) ---
  function isHakimiStageOnComposer() {
    const stage = document.getElementById('hakimi-muse-stage');
    if (!stage) return false;
    if (stage.style.display === 'none') return false;
    if (
      stage.classList.contains('collapsed') ||
      stage.classList.contains('muse-pos-top') ||
      stage.classList.contains('pet-detached') ||
      stage.classList.contains('yield-hidden')
    ) {
      return false;
    }
    // offsetWidth/offsetHeight is 0 whenever stage (or any ancestor) is display:none
    return stage.offsetWidth > 16 && stage.offsetHeight > 16;
  }

  function isXmasAssetUrl(src) {
    return typeof src === 'string' && src.indexOf('/outfits/christmas/') !== -1;
  }

  function isDynamicMuseMode() {
    const root = document.documentElement;
    return !!(root && root.getAttribute('data-agy-muse-dynamic') === '1');
  }

  function normalizeBroadPose(poseKey) {
    if (poseKey === 'laptop1' || poseKey === 'laptop2' || poseKey === 'type') return 'type';
    if (poseKey === 'write1' || poseKey === 'write2' || poseKey === 'think') return 'think';
    if (poseKey === 'done') return 'done';
    if (poseKey === 'sleepy') return 'sleepy';
    return 'idle';
  }

  function resolveHakimiAssetUrl(poseKey, preferDynamic) {
    if (destroyed || !prefs.enabled || !prefs.hakimiXmas) return '';
    const dyn = typeof preferDynamic === 'boolean' ? preferDynamic : isDynamicMuseMode();
    const k = String(poseKey || 'idle').toLowerCase();
    const broad = normalizeBroadPose(k);
    const primaryName = dyn
      ? (HAKIMI_DYNAMIC_POSE_ASSETS[k] || HAKIMI_DYNAMIC_POSE_ASSETS[broad] || 'hakimi-dyn-idle.webp')
      : (HAKIMI_STATIC_POSE_ASSETS[k] || HAKIMI_STATIC_POSE_ASSETS[broad] || 'hakimi-idle.webp');
    const fallbackName = HAKIMI_STATIC_POSE_ASSETS[k] || HAKIMI_STATIC_POSE_ASSETS[broad] || 'hakimi-idle.webp';
    if (isAssetReady(primaryName)) return assetCache[primaryName].url;
    if (isAssetReady(fallbackName)) return assetCache[fallbackName].url;
    // Even before first preload finishes, return deterministic sidecar URL so renderer never flashes non-Christmas sprite
    const base = getAssetBaseUrl();
    if (!base) return '';
    return base + '/' + primaryName + '?v=' + ASSET_VERSION;
  }

  function isTreeInteracting() {
    return !!treeInteracting;
  }

  function getPreviewUrl(preferDynamic) {
    return resolveHakimiAssetUrl('idle', preferDynamic);
  }

  function syncControlCenterPreviewImage() {
    const prevImg = document.getElementById('agy-cc-muse-prev-img');
    if (!prevImg || prevImg.style.display === 'none') return;
    const url = getPreviewUrl(isDynamicMuseMode());
    if (url && prevImg.src !== url) {
      prevImg.src = url;
    }
  }

  function detectHakimiPoseKey() {
    const img = document.getElementById('hakimi-muse-img');
    const pill = document.getElementById('hakimi-muse-pill');
    const pillVisible = !!(pill && pill.classList.contains('show'));

    if (!img) return 'idle';

    // 0. Exact pose key written by renderer.js applyPoseFrame()
    const exactKey = String(img.getAttribute('data-agy-pose-key') || '').trim().toLowerCase();
    if (
      exactKey === 'idle' ||
      exactKey === 'sleepy' ||
      exactKey === 'write1' ||
      exactKey === 'write2' ||
      exactKey === 'laptop1' ||
      exactKey === 'laptop2' ||
      exactKey === 'think' ||
      exactKey === 'type' ||
      exactKey === 'done'
    ) {
      lastDetectedPose = exactKey;
      return exactKey;
    }

    // 1. Inspect fresh non-Christmas src written by renderer.js applyPoseFrame()
    const rawSrc = String(img.getAttribute('src') || '');
    if (rawSrc && !isXmasAssetUrl(rawSrc)) {
      savedOriginalHakimiSrc = rawSrc;
      if (/(?:^|\/)muse-laptop2\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'laptop2';
        return 'laptop2';
      }
      if (/(?:^|\/)(?:type|muse-laptop1?)\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'laptop1';
        return 'laptop1';
      }
      if (/(?:^|\/)muse-write2\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'write2';
        return 'write2';
      }
      if (/(?:^|\/)(?:think|muse-write1?)\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'write1';
        return 'write1';
      }
      if (/(?:^|\/)(?:done|muse-done)\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'done';
        return 'done';
      }
      if (/(?:^|\/)(?:sleepy|muse-sleepy)\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'sleepy';
        return 'sleepy';
      }
      if (/(?:^|\/)(?:idle|muse-idle)\.webp(?:\?|$)/i.test(rawSrc)) {
        lastDetectedPose = 'idle';
        return 'idle';
      }
    }

    // 2. renderer.js strictly toggles .pose-idle when currentMode === 'idle'
    if (img.classList.contains('pose-idle')) {
      lastDetectedPose = 'idle';
      return 'idle';
    }

    // 3. Distinguish think vs type via #hakimi-muse-pill text when working
    if (pillVisible) {
      const txtEl = pill.querySelector('.muse-pill-txt');
      const txt = String(txtEl ? txtEl.textContent : pill.textContent || '');
      const isThinking = /(构思|思考|分析|阅读|查|规划|推理|think|write)/i.test(txt);
      const pose = isThinking ? 'think' : 'type';
      lastDetectedPose = pose;
      return pose;
    }

    // 4. Not idle and pill hidden -> done celebration state (or previously detected done)
    const prevBroad = normalizeBroadPose(lastDetectedPose);
    if (hakimiWasBusy || prevBroad === 'done' || prevBroad === 'type' || prevBroad === 'think') {
      lastDetectedPose = 'done';
      return 'done';
    }

    lastDetectedPose = 'idle';
    return 'idle';
  }

  function detectHakimiPose() {
    return normalizeBroadPose(detectHakimiPoseKey());
  }

  function isHakimiBusy() {
    const pose = detectHakimiPose();
    return pose === 'type' || pose === 'think';
  }

  function removeLegacyMiniBadges() {
    const stale = document.querySelectorAll('#hakimi-muse-stage .agy-xmas-mini-badge');
    for (let i = 0; i < stale.length; i++) {
      if (stale[i].parentNode) stale[i].parentNode.removeChild(stale[i]);
    }
  }

  function setClassFlag(el, cls, want) {
    if (!el || !el.classList) return false;
    const next = !!want;
    if (el.classList.contains(cls) === next) return false;
    el.classList.toggle(cls, next);
    return true;
  }

  function setStageClassFlags(stage, interacting, wearing, activePose) {
    if (!stage) return;
    let mutated = false;
    if (typeof interacting === 'boolean') {
      if (setClassFlag(stage, 'agy-xmas-interacting', interacting)) mutated = true;
    }
    if (typeof wearing === 'boolean') {
      if (setClassFlag(stage, 'agy-xmas-wearing', wearing)) mutated = true;
    }
    if (typeof activePose === 'string') {
      const wantCls = activePose ? 'agy-xmas-pose-' + activePose : '';
      for (let i = 0; i < HAKIMI_POSE_CLASSES.length; i++) {
        const cls = HAKIMI_POSE_CLASSES[i];
        if (setClassFlag(stage, cls, cls === wantCls)) mutated = true;
      }
    }
    if (mutated && hakimiStageObserver && typeof hakimiStageObserver.takeRecords === 'function') {
      try { hakimiStageObserver.takeRecords(); } catch (_) {}
    }
  }

  function setHakimiImgSrcSafe(img, nextSrc) {
    if (!img || !nextSrc || img.src === nextSrc) return;
    img.src = nextSrc;
    // Drain self-inflicted src mutation so hakimiImgObserver never loops back
    if (hakimiImgObserver && typeof hakimiImgObserver.takeRecords === 'function') {
      try { hakimiImgObserver.takeRecords(); } catch (_) {}
    }
  }

  function scheduleHakimiEval() {
    if (destroyed || hakimiEvalTimer) return;
    hakimiEvalTimer = window.setTimeout(() => {
      hakimiEvalTimer = 0;
      if (!destroyed) evaluateHakimiState(false);
    }, 0);
  }

  function scheduleHakimiOutfitSync() {
    if (destroyed || hakimiSyncTimer) return;
    hakimiSyncTimer = window.setTimeout(() => {
      hakimiSyncTimer = 0;
      if (!destroyed) syncHakimiChristmasOutfit();
    }, 0);
  }

  function restoreOriginalHakimiImage() {
    removeLegacyMiniBadges();
    const stage = document.getElementById('hakimi-muse-stage');
    if (stage) {
      setStageClassFlags(stage, false, false, '');
    }
    const img = document.getElementById('hakimi-muse-img');
    if (img && appliedXmasSrc && img.src === appliedXmasSrc) {
      if (savedOriginalHakimiSrc && !isXmasAssetUrl(savedOriginalHakimiSrc)) {
        setHakimiImgSrcSafe(img, savedOriginalHakimiSrc);
      }
    }
    appliedXmasSrc = '';
  }

  function syncHakimiChristmasOutfit() {
    const stage = document.getElementById('hakimi-muse-stage');
    const img = document.getElementById('hakimi-muse-img');
    if (!stage || !img) return;

    removeLegacyMiniBadges();
    const poseKey = detectHakimiPoseKey();
    const pose = normalizeBroadPose(poseKey);
    const busy = pose === 'type' || pose === 'think';

    if (hakimiWasBusy && !busy && prefs.enabled && prefs.composerScene) {
      ringHollyCorners();
    }
    hakimiWasBusy = busy;

    if (!prefs.enabled || !prefs.hakimiXmas) {
      if (treeInteracting) finishTreeInteraction(true);
      restoreOriginalHakimiImage();
      return;
    }

    if (busy && treeInteracting) {
      finishTreeInteraction(true);
    }

    if (treeInteracting) return;

    const dynMode = isDynamicMuseMode();
    const targetUrl = resolveHakimiAssetUrl(poseKey, dynMode);

    if (targetUrl) {
      if (img.src && !isXmasAssetUrl(img.src)) {
        savedOriginalHakimiSrc = img.src;
      }
      setHakimiImgSrcSafe(img, targetUrl);
      appliedXmasSrc = targetUrl;
      setStageClassFlags(stage, false, true, pose);
    } else if (pose === 'idle') {
      setStageClassFlags(stage, false, false, '');
    } else {
      // Graceful fallback while sidecar port is unavailable: keep host pose image cleanly
      if (appliedXmasSrc && img.src === appliedXmasSrc && savedOriginalHakimiSrc && !isXmasAssetUrl(savedOriginalHakimiSrc)) {
        setHakimiImgSrcSafe(img, savedOriginalHakimiSrc);
      }
      appliedXmasSrc = '';
      setStageClassFlags(stage, false, false, '');
    }
  }

  function finishTreeInteraction(aborted) {
    window.clearTimeout(treeInteractTimer);
    treeInteractTimer = 0;
    treeInteracting = false;

    const stage = document.getElementById('hakimi-muse-stage');
    if (stage) setStageClassFlags(stage, false, undefined, undefined);
    if (treeSlotEl) {
      setClassFlag(treeSlotEl, 'is-interacting', false);
      setClassFlag(treeSlotEl, 'is-hidden-for-pose', false);
      if (hakimiOnComposer && prefs.enabled && prefs.composerScene) {
        setClassFlag(treeSlotEl, 'is-lit', true);
      }
    }

    if (!aborted) {
      syncHakimiChristmasOutfit();
      if (typeof window.__AGY_REFRESH_MUSE__ === 'function') {
        try { window.__AGY_REFRESH_MUSE__(); } catch (_) {}
      }
    }
  }

  function triggerTreeInteraction(options) {
    const opts = options || {};
    if (destroyed || !prefs.enabled || !prefs.composerScene) return false;

    const now = Date.now();
    if (!opts.force && (treeInteracting || now - lastTreeInteractAt < 1400)) {
      return false;
    }
    lastTreeInteractAt = now;

    const onComposer = isHakimiStageOnComposer();
    hakimiOnComposer = onComposer;

    if (composerStageEl) {
      setClassFlag(composerStageEl, 'hakimi-on-composer', onComposer);
    }

    const stage = document.getElementById('hakimi-muse-stage');
    const img = document.getElementById('hakimi-muse-img');
    const canCombinedPose =
      onComposer &&
      prefs.hakimiXmas &&
      !isHakimiBusy() &&
      stage &&
      img &&
      (isAssetReady('hakimi-dyn-tree.webp') || isAssetReady('hakimi-tree.webp'));

    if (treeSlotEl) {
      setClassFlag(treeSlotEl, 'is-lit', true);
      setClassFlag(treeSlotEl, 'is-interacting', true);
    }

    const anchorEl = canCombinedPose ? stage : (treeSlotEl || composerStageEl);
    if (anchorEl) {
      const r = anchorEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const sx = canCombinedPose ? r.left + r.width * 0.66 : r.left + r.width * 0.5;
        const sy = r.top + Math.min(20, r.height * 0.18);
        spawnBurstParticles(sx, sy, 'starflare');
        window.setTimeout(() => {
          if (!destroyed) spawnBurstParticles(sx + 8, sy + 10, 'snowswirl');
        }, 280);
      }
    }

    window.clearTimeout(treeInteractTimer);

    if (canCombinedPose) {
      treeInteracting = true;
      removeLegacyMiniBadges();
      if (img.src && !isXmasAssetUrl(img.src)) {
        savedOriginalHakimiSrc = img.src;
      }
      const useDynTree = isDynamicMuseMode() && isAssetReady('hakimi-dyn-tree.webp');
      const treeAssetKey = useDynTree ? 'hakimi-dyn-tree.webp' : (isAssetReady('hakimi-tree.webp') ? 'hakimi-tree.webp' : 'hakimi-dyn-tree.webp');
      const treePoseUrl = assetCache[treeAssetKey].url;
      setStageClassFlags(stage, true, true, '');
      if (treeSlotEl) setClassFlag(treeSlotEl, 'is-hidden-for-pose', true);
      setHakimiImgSrcSafe(img, treePoseUrl);
      appliedXmasSrc = treePoseUrl;

      treeInteractTimer = window.setTimeout(() => {
        finishTreeInteraction(false);
      }, useDynTree ? 3400 : 2800);
      return true;
    }

    treeInteracting = true;
    treeInteractTimer = window.setTimeout(() => {
      treeInteracting = false;
      treeInteractTimer = 0;
      if (treeSlotEl) {
        setClassFlag(treeSlotEl, 'is-interacting', false);
        setClassFlag(treeSlotEl, 'is-hidden-for-pose', false);
      }
    }, 1500);
    return true;
  }

  function observeHakimiElements() {
    const stage = document.getElementById('hakimi-muse-stage');
    const img = document.getElementById('hakimi-muse-img');
    const pill = document.getElementById('hakimi-muse-pill');

    if (stage !== observedHakimiStage) {
      if (hakimiStageObserver) {
        try { hakimiStageObserver.disconnect(); } catch (_) {}
      }
      observedHakimiStage = stage;
      if (stage && typeof window.MutationObserver === 'function') {
        hakimiStageObserver = new window.MutationObserver(() => {
          scheduleHakimiEval();
        });
        hakimiStageObserver.observe(stage, {
          attributes: true,
          attributeFilter: ['class', 'style']
        });
      }
    }

    if (img !== observedHakimiImg) {
      if (hakimiImgObserver) {
        try { hakimiImgObserver.disconnect(); } catch (_) {}
      }
      observedHakimiImg = img;
      if (img && typeof window.MutationObserver === 'function') {
        hakimiImgObserver = new window.MutationObserver(() => {
          scheduleHakimiOutfitSync();
        });
        hakimiImgObserver.observe(img, {
          attributes: true,
          attributeFilter: ['class', 'src', 'data-agy-pose-key']
        });
      }
    }

    if (pill !== observedHakimiPill) {
      if (hakimiPillObserver) {
        try { hakimiPillObserver.disconnect(); } catch (_) {}
      }
      observedHakimiPill = pill;
      if (pill && typeof window.MutationObserver === 'function') {
        hakimiPillObserver = new window.MutationObserver(() => {
          scheduleHakimiOutfitSync();
        });
        hakimiPillObserver.observe(pill, {
          attributes: true,
          attributeFilter: ['class'],
          childList: true,
          characterData: true,
          subtree: true
        });
      }
    }
  }

  function evaluateHakimiState(isInitialCheck) {
    if (destroyed) return;
    observeHakimiElements();

    const nowOnComposer = isHakimiStageOnComposer();
    const prevOnComposer = hakimiOnComposer;
    hakimiOnComposer = nowOnComposer;

    if (composerStageEl) {
      setClassFlag(composerStageEl, 'hakimi-on-composer', nowOnComposer);
    }
    if (treeSlotEl) {
      setClassFlag(treeSlotEl, 'is-lit', nowOnComposer);
    }

    if (!nowOnComposer) {
      if (treeInteracting) finishTreeInteraction(true);
      // Even when Hakimi is in top-circle badge or off-composer, keep her Christmas outfit active!
      syncHakimiChristmasOutfit();
      return;
    }

    if ((!prevOnComposer && nowOnComposer) || (isInitialCheck && nowOnComposer && !initialHakimiWelcomeDone)) {
      if (isInitialCheck) {
        initialHakimiWelcomeDone = true;
        window.setTimeout(() => {
          if (!destroyed && isHakimiStageOnComposer() && prefs.enabled && prefs.composerScene) {
            triggerTreeInteraction({ source: 'initial-mount' });
          }
        }, 720);
      } else if (prefs.enabled && prefs.composerScene) {
        triggerTreeInteraction({ source: 'stand-on-composer' });
      }
    } else {
      syncHakimiChristmasOutfit();
    }
  }

  // --- Feature 4A: 100% GPU Compositor-Thread CSS Snow Layer (Zero Main-Thread rAF) ---
  const FLAKE_HEX_SVG =
    '<svg viewBox="0 0 14 14" width="11" height="11" aria-hidden="true">' +
    '<g stroke="currentColor" stroke-width="1.25" stroke-linecap="round">' +
    '<line x1="7" y1="1.2" x2="7" y2="12.8"/>' +
    '<line x1="2" y1="4.1" x2="12" y2="9.9"/>' +
    '<line x1="12" y1="4.1" x2="2" y2="9.9"/>' +
    '</g></svg>';

  function buildSnowLayer() {
    const existing = document.getElementById('agy-xmas-snow-canvas');
    if (existing && existing.tagName === 'DIV') {
      snowLayerEl = existing;
      return;
    }
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }

    // Keep #agy-xmas-snow-canvas ID for OWN_CONTROL_SEL & CSS gate compatibility
    // while using pure GPU transform: translate3d(...) CSS animation (0 main-thread frame cost)
    const layer = document.createElement('div');
    layer.id = 'agy-xmas-snow-canvas';
    layer.className = 'agy-xmas-snow-layer notranslate';
    layer.setAttribute('aria-hidden', 'true');

    // Phase 1 Spec: 24 flakes - 60% sharp dots (14), 25% 4-pt diamonds (6), 15% 6-ray hex (4)
    const total = 24;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < total; i++) {
      const flake = document.createElement('span');
      let shapeClass = 'is-dot';
      let sizePx = 2.2 + ((i * 7) % 13) * 0.1; // 2.2px - 3.4px sharp dot
      if (i >= 14 && i < 20) {
        shapeClass = 'is-diamond';
        sizePx = 6 + (i % 3); // 6-8px 4-point diamond (rendered via CSS clip-path)
      } else if (i >= 20) {
        shapeClass = 'is-hex is-crystal';
        sizePx = 9 + (i % 3); // 9-11px 6-ray snow crystal
        flake.innerHTML = FLAKE_HEX_SVG;
      }

      // Deterministic well-distributed horizontal spacing + organic variation
      const laneX = ((i + 0.5) / total) * 96 + (((i * 19) % 7) - 3) * 0.6;
      const driftPx = (((i * 29) % 5) - 2) * 14;
      const durSec = shapeClass === 'is-dot' ? (10 + (i % 7) * 1.35) : shapeClass === 'is-diamond' ? (13 + (i % 4) * 1.4) : (15 + (i % 3) * 1.6);
      const delaySec = -((i * 1.73) % durSec);
      const alpha = (0.44 + ((i * 11) % 9) * 0.04).toFixed(2); // 0.44 - 0.76

      flake.className = 'agy-xmas-flake ' + shapeClass;
      const xVal = laneX.toFixed(2) + 'vw';
      const driftVal = driftPx + 'px';
      const durVal = durSec.toFixed(2) + 's';
      const delVal = delaySec.toFixed(2) + 's';
      const sizeVal = sizePx.toFixed(1) + 'px';
      flake.style.setProperty('--flake-x', xVal);
      flake.style.setProperty('--flake-drift', driftVal);
      flake.style.setProperty('--flake-dur', durVal);
      flake.style.setProperty('--flake-delay', delVal);
      flake.style.setProperty('--flake-size', sizeVal);
      flake.style.setProperty('--flake-alpha', alpha);
      // Mirror short aliases expected by xmas-css (#32)
      flake.style.setProperty('--fx', xVal);
      flake.style.setProperty('--fdrift', driftVal);
      flake.style.setProperty('--fdur', durVal);
      flake.style.setProperty('--fdel', delVal);
      flake.style.setProperty('--fsize', sizeVal);
      flake.style.setProperty('--fo', alpha);
      frag.appendChild(flake);
    }

    layer.appendChild(frag);
    document.body.appendChild(layer);
    snowLayerEl = layer;
  }

  function syncSnowState() {
    if (!snowLayerEl) return;
    const paused = destroyed || !prefs.enabled || !prefs.snow || document.hidden || isMotionReduced();
    setClassFlag(snowLayerEl, 'is-paused', paused);
  }

  // --- Feature 4B: Random Catchable Christmas Props ---
  function buildPropsLayer() {
    const existing = document.getElementById('agy-xmas-props-layer');
    if (existing) {
      propsLayerEl = existing;
      return;
    }
    const layer = document.createElement('div');
    layer.id = 'agy-xmas-props-layer';
    layer.className = 'notranslate';
    document.body.appendChild(layer);
    propsLayerEl = layer;
  }

  function pickSafePropPosition() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const composer = document.querySelector('.surface-composer');
    const cr = composer ? composer.getBoundingClientRect() : null;

    const centerLeft = vw * 0.22;
    const centerRight = vw * 0.78;
    const candidates = [];

    if (centerLeft >= 96) {
      candidates.push({
        xMin: 26,
        xMax: Math.max(46, centerLeft - 56),
        yMin: 86,
        yMax: Math.max(180, vh - 140),
        side: 'left'
      });
    }
    if (vw - centerRight >= 96) {
      candidates.push({
        xMin: Math.min(vw - 74, centerRight + 14),
        xMax: vw - 66,
        yMin: 86,
        yMax: Math.max(180, vh - 140),
        side: 'right'
      });
    }
    if (candidates.length === 0) {
      candidates.push({
        xMin: 24,
        xMax: Math.max(48, vw * 0.22),
        yMin: 74,
        yMax: Math.max(120, Math.min(220, (cr ? cr.top : vh) - 90)),
        side: 'left'
      });
      candidates.push({
        xMin: Math.min(vw - 72, vw * 0.78),
        xMax: vw - 64,
        yMin: 74,
        yMax: Math.max(120, Math.min(220, (cr ? cr.top : vh) - 90)),
        side: 'right'
      });
    }

    for (let attempt = 0; attempt < 6; attempt++) {
      const zone = candidates[Math.floor(Math.random() * candidates.length)];
      const x = Math.round(zone.xMin + Math.random() * Math.max(1, zone.xMax - zone.xMin));
      const y = Math.round(zone.yMin + Math.random() * Math.max(1, zone.yMax - zone.yMin));
      const hitsComposer =
        cr &&
        cr.width > 0 &&
        x + 56 > cr.left - 14 &&
        x < cr.right + 14 &&
        y + 56 > cr.top - 52 &&
        y < cr.bottom + 14;
      if (!hitsComposer) {
        return { x, y, side: zone.side };
      }
    }

    return {
      x: Math.max(24, vw - 76),
      y: 96,
      side: 'right'
    };
  }

  function clearActiveProp() {
    window.clearTimeout(propDespawnTimer);
    propDespawnTimer = 0;
    if (activePropEl && activePropEl.parentNode) {
      activePropEl.parentNode.removeChild(activePropEl);
    }
    activePropEl = null;
  }

  function scheduleNextProp(delayMs) {
    window.clearTimeout(propSpawnTimer);
    propSpawnTimer = 0;
    if (destroyed || !prefs.enabled || !prefs.props || document.hidden) return;
    const wait = typeof delayMs === 'number' ? delayMs : (22000 + Math.floor(Math.random() * 16000));
    propSpawnTimer = window.setTimeout(() => {
      propSpawnTimer = 0;
      if (!destroyed && prefs.enabled && prefs.props && !document.hidden) {
        spawnPropNow();
      }
    }, wait);
  }

  function spawnPropNow(requestedKind) {
    if (destroyed || !prefs.enabled || !prefs.props) return null;
    if (!propsLayerEl) buildPropsLayer();

    clearActiveProp();

    let item = null;
    if (requestedKind) {
      item = PROP_CATALOG.find((p) => p.kind === requestedKind) || null;
    }
    if (!item) {
      item = PROP_CATALOG[Math.floor(Math.random() * PROP_CATALOG.length)];
    }

    const pos = pickSafePropPosition();
    const el = document.createElement('div');
    el.setAttribute('role', 'button');
    el.tabIndex = -1;
    el.className = 'agy-xmas-prop notranslate is-' + item.kind + ' from-' + pos.side;
    el.setAttribute('data-prop-kind', item.kind);
    el.setAttribute('aria-label', '点击捕捉' + item.label);
    el.title = '点我抓住' + item.label + '！';
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
    el.innerHTML = '<span class="agy-xmas-prop-inner">' + item.svg + '</span>';

    let caught = false;
    const catchProp = (e) => {
      if (caught) return;
      caught = true;
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      window.clearTimeout(propDespawnTimer);
      propDespawnTimer = 0;

      sessionCatchCount += 1;
      el.classList.add('is-caught');

      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      spawnBurstParticles(cx, cy, item.burst);

      showBlessingToast(cx, cy, item.blessing + ' · 已收集 ×' + sessionCatchCount);
      updateCountdownStatsText();

      window.setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
        if (activePropEl === el) activePropEl = null;
        scheduleNextProp();
      }, 500);
    };

    el.addEventListener('pointerdown', catchProp);
    el.addEventListener('click', catchProp);

    propsLayerEl.appendChild(el);
    activePropEl = el;

    const stayMs = 11000 + Math.floor(Math.random() * 4000);
    propDespawnTimer = window.setTimeout(() => {
      propDespawnTimer = 0;
      if (caught || !el.parentNode) return;
      el.classList.add('is-exiting');
      window.setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
        if (activePropEl === el) activePropEl = null;
        scheduleNextProp();
      }, 420);
    }, stayMs);

    return el;
  }

  // --- Feature 5: Editorial Poster New Year Countdown & Fireworks Celebration ---
  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function computeNewYearClock(now) {
    const d = now instanceof Date ? now : new Date();
    const year = d.getFullYear();
    const isNewYearDay = d.getMonth() === 0 && d.getDate() === 1;
    const localStamp =
      year + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());

    if (isNewYearDay) {
      return {
        isNewYearDay: true,
        targetYear: year,
        days: 0,
        hours: d.getHours(),
        minutes: d.getMinutes(),
        seconds: d.getSeconds(),
        remainingMs: 0,
        localStamp
      };
    }

    const targetYear = year + 1;
    const targetDate = new Date(targetYear, 0, 1, 0, 0, 0, 0);
    const diff = Math.max(0, targetDate.getTime() - d.getTime());
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;

    return {
      isNewYearDay: false,
      targetYear,
      days,
      hours,
      minutes,
      seconds,
      remainingMs: diff,
      localStamp
    };
  }

  function mountCountdownButton() {
    if (destroyed) return;
    const themeBtn = document.getElementById('agy-inline-theme-btn');
    let host = themeBtn ? themeBtn.parentElement : null;
    if (!host) {
      host = document.querySelector('[data-testid="title-menu-bar"]');
    }
    if (!host) return;

    let btn = document.getElementById('agy-xmas-countdown-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'agy-xmas-countdown-btn';
      btn.type = 'button';
      btn.className = 'notranslate';
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.title = '查看实时跨年倒计时与圣诞装饰开关';
      btn.innerHTML =
        '<span class="agy-xmas-cd-ico" aria-hidden="true">' +
        '<svg viewBox="0 0 18 18" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
        '<line x1="9" y1="2" x2="9" y2="16"/><line x1="2" y1="9" x2="16" y2="9"/>' +
        '<line x1="4" y1="4" x2="14" y2="14"/><line x1="14" y1="4" x2="4" y2="14"/>' +
        '<circle cx="9" cy="9" r="1.8" fill="var(--xmas-accent, #EA4335)" stroke="none"/>' +
        '</svg></span>' +
        '<span class="agy-xmas-cd-label">跨年</span>';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openCountdown('toggle');
      });
    }

    if (themeBtn && themeBtn.parentElement === host) {
      if (btn.parentElement !== host || themeBtn.nextElementSibling !== btn) {
        themeBtn.insertAdjacentElement('afterend', btn);
      }
    } else if (btn.parentElement !== host) {
      host.appendChild(btn);
    }

    countdownBtnEl = btn;
    countdownBtnEl.hidden = !prefs.enabled;
    countdownBtnEl.style.display = prefs.enabled ? '' : 'none';
    updateCountdownBadgeText();
  }

  function updateCountdownBadgeText() {
    if (!countdownBtnEl) return;
    const label = countdownBtnEl.querySelector('.agy-xmas-cd-label');
    if (!label) return;
    const info = computeNewYearClock(new Date());
    let nextText = '';
    if (info.isNewYearDay) {
      nextText = info.targetYear + '快乐';
    } else if (info.days > 0) {
      nextText = info.targetYear + ' · ' + info.days + '天';
    } else {
      nextText = pad2(info.hours) + ':' + pad2(info.minutes);
    }
    if (nextText !== lastBadgeText) {
      lastBadgeText = nextText;
      label.textContent = nextText;
    }
  }

  function updateCountdownStatsText() {
    if (!countdownPopEl) return;
    const statsEl = countdownPopEl.querySelector('[data-cd="stats"]');
    if (statsEl) {
      statsEl.textContent = '已捕捉 ×' + sessionCatchCount;
    }
  }

  function buildToggleRow(prefKey, labelText) {
    return (
      '<label class="agy-xmas-cd-toggle">' +
      '<input type="checkbox" data-xmas-pref="' + prefKey + '"/>' +
      '<span class="agy-xmas-cd-toggle-box" aria-hidden="true"></span>' +
      '<span class="agy-xmas-cd-toggle-txt">' + labelText + '</span>' +
      '</label>'
    );
  }

  function ensureCountdownPopover() {
    if (countdownPopEl && document.body.contains(countdownPopEl)) return countdownPopEl;

    const pop = document.createElement('div');
    pop.id = 'agy-xmas-countdown-pop';
    pop.className = 'notranslate';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '新年艺术倒计时与圣诞装饰设置');

    // Phase 1 Editorial Poster Spec:
    // Damion script eyebrow (2 words, normal letter-spacing) + Fugaz One year pill + 1px divider
    // + 4 fixed-width .agy-xmas-digit-box cells (anti-jitter for Fugaz One) + minimal 8-pt emblem
    pop.innerHTML =
      '<div class="agy-xmas-cd-header">' +
      '<div class="agy-xmas-cd-title-col">' +
      '<div class="agy-xmas-cd-eyebrow">Season\u2019s Greetings</div>' +
      '<div class="agy-xmas-cd-subtitle" data-cd="sub">距离新年零点钟声</div>' +
      '</div>' +
      '<div class="agy-xmas-cd-right-col" style="display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
      '<span class="agy-xmas-cd-year" data-cd="year">2027</span>' +
      '<button type="button" class="agy-xmas-cd-close" data-cd="close" aria-label="关闭">&times;</button>' +
      '</div>' +
      '</div>' +
      '<div class="agy-xmas-cd-grid" data-cd="grid">' +
      '<div class="agy-xmas-cd-cell"><span class="agy-xmas-digit-box"><span class="agy-xmas-cd-num" data-cd="days">00</span></span><span class="agy-xmas-cd-unit">天</span></div>' +
      '<div class="agy-xmas-cd-cell"><span class="agy-xmas-digit-box"><span class="agy-xmas-cd-num" data-cd="hours">00</span></span><span class="agy-xmas-cd-unit">时</span></div>' +
      '<div class="agy-xmas-cd-cell"><span class="agy-xmas-digit-box"><span class="agy-xmas-cd-num" data-cd="minutes">00</span></span><span class="agy-xmas-cd-unit">分</span></div>' +
      '<div class="agy-xmas-cd-cell"><span class="agy-xmas-digit-box"><span class="agy-xmas-cd-num" data-cd="seconds">00</span></span><span class="agy-xmas-cd-unit">秒</span></div>' +
      '</div>' +
      '<div class="agy-xmas-cd-ny-badge" data-cd="ny-msg">新年快乐 · 万事胜意</div>' +
      '<div class="agy-xmas-cd-meta">' +
      '<span class="agy-xmas-cd-clock"><span class="agy-xmas-cd-clock-dot"></span><span data-cd="clock">--</span></span>' +
      '<span class="agy-xmas-cd-stats" data-cd="stats">已捕捉 ×0</span>' +
      '</div>' +
      '<div class="agy-xmas-cd-toggles">' +
      buildToggleRow('lights', '圣诞灯串') +
      buildToggleRow('snow', '冬日飘雪') +
      buildToggleRow('composerScene', '输入栏雪景') +
      buildToggleRow('props', '随机小道具') +
      buildToggleRow('hakimiXmas', '圣诞哈基米') +
      '</div>' +
      '<div class="agy-xmas-cd-actions">' +
      '<button type="button" class="agy-xmas-cd-preview-btn" data-cd="preview">体验跨年烟花祝福</button>' +
      '<button type="button" class="agy-xmas-cd-sub-btn" data-cd="tree-btn">点亮树星</button>' +
      '<span class="agy-xmas-cd-emblem agy-xmas-cd-badge-ico" aria-hidden="true">' +
      '<svg viewBox="0 0 20 20" width="16" height="16"><polygon points="10,1.5 12,7.2 17.8,5.2 13.6,10 17.8,14.8 12,12.8 10,18.5 8,12.8 2.2,14.8 6.4,10 2.2,5.2 8,7.2" fill="var(--xmas-bulb-2, #FBBC05)" stroke="var(--xmas-ink, #182230)" stroke-width="1.2" stroke-linejoin="round"/></svg>' +
      '</span>' +
      '</div>';

    pop.addEventListener('click', (e) => e.stopPropagation());

    const closeBtn = pop.querySelector('[data-cd="close"]');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => openCountdown(false));
    }

    const inputs = pop.querySelectorAll('input[data-xmas-pref]');
    inputs.forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.getAttribute('data-xmas-pref');
        if (key) setPrefs({ [key]: !!input.checked });
      });
    });

    const previewBtn = pop.querySelector('[data-cd="preview"]');
    if (previewBtn) {
      previewBtn.addEventListener('click', () => {
        openCountdown(false);
        triggerNewYearCelebration({ preview: true });
      });
    }

    const treeBtn = pop.querySelector('[data-cd="tree-btn"]');
    if (treeBtn) {
      treeBtn.addEventListener('click', () => {
        openCountdown(false);
        triggerTreeInteraction({ source: 'popover-btn', force: true });
      });
    }

    document.body.appendChild(pop);
    countdownPopEl = pop;
    countdownPopEl.hidden = !prefs.enabled;
    countdownPopEl.style.display = prefs.enabled ? '' : 'none';
    return pop;
  }

  function syncCountdownToggleInputs() {
    if (!countdownPopEl) return;
    const inputs = countdownPopEl.querySelectorAll('input[data-xmas-pref]');
    inputs.forEach((input) => {
      const key = input.getAttribute('data-xmas-pref');
      if (key && key in prefs) {
        input.checked = !!prefs[key];
      }
    });
  }

  function renderCountdownPopoverClock() {
    if (!countdownPopEl) return;
    const info = computeNewYearClock(new Date());
    const yearEl = countdownPopEl.querySelector('[data-cd="year"]');
    const subEl = countdownPopEl.querySelector('[data-cd="sub"]');
    const nyMsgEl = countdownPopEl.querySelector('[data-cd="ny-msg"]');
    const clockEl = countdownPopEl.querySelector('[data-cd="clock"]');
    const daysEl = countdownPopEl.querySelector('[data-cd="days"]');
    const hoursEl = countdownPopEl.querySelector('[data-cd="hours"]');
    const minutesEl = countdownPopEl.querySelector('[data-cd="minutes"]');
    const secondsEl = countdownPopEl.querySelector('[data-cd="seconds"]');

    if (yearEl) yearEl.textContent = String(info.targetYear);
    if (clockEl) clockEl.textContent = info.localStamp;

    if (info.isNewYearDay) {
      countdownPopEl.classList.add('is-newyear');
      if (subEl) subEl.textContent = '新年已至 · 岁启新章';
      if (nyMsgEl) nyMsgEl.textContent = '新年快乐 ' + info.targetYear + ' · 万事胜意';
    } else {
      countdownPopEl.classList.remove('is-newyear');
      if (subEl) subEl.textContent = '距离 ' + info.targetYear + ' 新年零点';
      if (daysEl) daysEl.textContent = info.days < 100 ? pad2(info.days) : String(info.days);
      if (hoursEl) hoursEl.textContent = pad2(info.hours);
      if (minutesEl) minutesEl.textContent = pad2(info.minutes);
      if (secondsEl) secondsEl.textContent = pad2(info.seconds);
    }
    updateCountdownStatsText();
    updateCountdownBadgeText();
  }

  function positionCountdownPopover() {
    if (!countdownPopEl) return;
    const vw = window.innerWidth || 1280;
    const popW = countdownPopEl.offsetWidth || 336;
    let left = Math.round((vw - popW) / 2);
    let top = 46;

    if (countdownBtnEl) {
      const r = countdownBtnEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        left = Math.round(r.left + r.width / 2 - popW / 2);
        top = Math.round(r.bottom + 8);
      }
    }

    left = Math.max(12, Math.min(vw - popW - 12, left));
    countdownPopEl.style.left = left + 'px';
    countdownPopEl.style.top = top + 'px';
  }

  function openCountdown(mode) {
    if (destroyed) return false;
    const wantOpen = mode === 'toggle' ? !countdownOpen : mode !== false;

    if (!wantOpen || !prefs.enabled || !prefs.countdown) {
      countdownOpen = false;
      window.clearInterval(countdownTickTimer);
      countdownTickTimer = 0;
      if (countdownPopEl) countdownPopEl.classList.remove('is-open');
      if (countdownBtnEl) {
        countdownBtnEl.classList.remove('is-open');
        countdownBtnEl.setAttribute('aria-expanded', 'false');
      }
      return false;
    }

    const pop = ensureCountdownPopover();
    countdownOpen = true;
    syncCountdownToggleInputs();
    renderCountdownPopoverClock();
    pop.classList.add('is-open');
    positionCountdownPopover();
    if (countdownBtnEl) {
      countdownBtnEl.classList.add('is-open');
      countdownBtnEl.setAttribute('aria-expanded', 'true');
    }

    window.clearInterval(countdownTickTimer);
    countdownTickTimer = window.setInterval(() => {
      if (!countdownOpen || destroyed) {
        window.clearInterval(countdownTickTimer);
        countdownTickTimer = 0;
        return;
      }
      renderCountdownPopoverClock();
    }, 1000);

    return true;
  }

  // --- Automatic Midnight New Year Watch & Editorial Fireworks Celebration ---
  function checkMidnightRollover() {
    if (destroyed || !prefs.enabled || !prefs.countdown) return;
    const now = new Date();
    const year = now.getFullYear();
    const isJan1 = now.getMonth() === 0 && now.getDate() === 1;

    if (isJan1) {
      const flagKey = NY_CELEBRATED_PREFIX + year;
      let already = false;
      try { already = localStorage.getItem(flagKey) === '1'; } catch (_) {}
      const crossedMidnight = year > lastSeenYear || (now.getHours() === 0 && now.getMinutes() === 0 && now.getSeconds() <= 5);
      if (!already && crossedMidnight) {
        try { localStorage.setItem(flagKey, '1'); } catch (_) {}
        triggerNewYearCelebration({ year, automatic: true });
      }
    }
    lastSeenYear = year;

    const info = computeNewYearClock(now);
    const nextInterval = (!info.isNewYearDay && info.remainingMs <= 65000) ? 500 : 30000;
    window.clearTimeout(midnightWatchTimer);
    midnightWatchTimer = window.setTimeout(checkMidnightRollover, nextInterval);
  }

  function dismissNewYearCelebration() {
    nyActive = false;
    window.clearTimeout(nyAutoDismissTimer);
    nyAutoDismissTimer = 0;
    if (nyRaf) {
      window.cancelAnimationFrame(nyRaf);
      nyRaf = 0;
    }
    if (nyOverlayEl) {
      const el = nyOverlayEl;
      el.style.transition = 'opacity 0.3s ease';
      el.style.opacity = '0';
      window.setTimeout(() => {
        if (!nyActive && el.parentNode) el.parentNode.removeChild(el);
        if (nyOverlayEl === el) {
          nyOverlayEl = null;
          nyCanvasEl = null;
        }
      }, 320);
    }
  }

  function triggerNewYearCelebration(options) {
    if (destroyed) return false;
    const opts = options || {};
    const now = new Date();
    const info = computeNewYearClock(now);
    const displayYear = opts.year || (info.isNewYearDay ? now.getFullYear() : info.targetYear);

    if (nyActive) dismissNewYearCelebration();
    if (nyOverlayEl && nyOverlayEl.parentNode) nyOverlayEl.parentNode.removeChild(nyOverlayEl);

    const overlay = document.createElement('div');
    overlay.id = 'agy-xmas-ny-overlay';
    overlay.className = 'notranslate';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', '新年快乐跨年祝福');

    const canvas = document.createElement('canvas');
    canvas.id = 'agy-xmas-ny-canvas';
    overlay.appendChild(canvas);

    const card = document.createElement('div');
    card.className = 'agy-xmas-ny-banner';
    card.innerHTML =
      // Art-Deco geometric gold corner brackets + subtle top botanical arch watermark
      '<svg class="agy-xmas-ny-ornament" viewBox="0 0 460 340" preserveAspectRatio="none" aria-hidden="true">' +
      '<g fill="none" stroke="rgba(236, 200, 118, 0.58)" stroke-width="1">' +
      '<path d="M18 38 V18 H38 M24 32 V24 H32"/>' +
      '<path d="M442 38 V18 H422 M436 32 V24 H428"/>' +
      '<path d="M18 302 V322 H38 M24 308 V316 H32"/>' +
      '<path d="M442 302 V322 H422 M436 308 V316 H428"/>' +
      '</g>' +
      '<g fill="none" stroke="rgba(236, 200, 118, 0.16)" stroke-width="0.9">' +
      '<path d="M135 42 Q230 10 325 42"/>' +
      '<path d="M168 34 L178 24 M192 26 L200 18 M292 34 L282 24 M268 26 L260 18"/>' +
      '</g>' +
      '<polygon points="230,14 231.6,19.4 237,21 231.6,22.6 230,28 228.4,22.6 223,21 228.4,19.4" fill="rgba(242, 207, 120, 0.85)"/>' +
      '</svg>' +
      '<div class="agy-xmas-ny-eyebrow">Season\u2019s Greetings</div>' +
      '<div class="agy-xmas-ny-year-row">' +
      '<span class="agy-xmas-ny-date-tag">DEC 31</span>' +
      '<div class="agy-xmas-ny-year">' + String(displayYear) + '</div>' +
      '<span class="agy-xmas-ny-date-tag">JAN 01</span>' +
      '</div>' +
      '<div class="agy-xmas-ny-divider" aria-hidden="true">' +
      '<span class="agy-xmas-ny-div-line"></span>' +
      '<svg viewBox="0 0 16 16" width="12" height="12"><polygon points="8,1 9.5,6.2 15,8 9.5,9.8 8,15 6.5,9.8 1,8 6.5,6.2" fill="#F2CF78"/></svg>' +
      '<span class="agy-xmas-ny-div-line"></span>' +
      '</div>' +
      '<div class="agy-xmas-ny-title">新年快乐 · 万事胜意</div>' +
      '<div class="agy-xmas-ny-sub">愿新岁清朗从容，灵感常驻，所念皆成真</div>' +
      '<button type="button" class="agy-xmas-ny-dismiss">收下这份祝福</button>';
    overlay.appendChild(card);

    overlay.addEventListener('click', () => dismissNewYearCelebration());
    const dismissBtn = card.querySelector('.agy-xmas-ny-dismiss');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissNewYearCelebration();
      });
    }

    document.body.appendChild(overlay);
    nyOverlayEl = overlay;
    nyCanvasEl = canvas;
    nyActive = true;

    startNewYearFireworksCanvas(canvas);

    nyAutoDismissTimer = window.setTimeout(() => {
      dismissNewYearCelebration();
    }, 10500);

    return true;
  }

  function startNewYearFireworksCanvas(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = window.innerWidth || 1280;
    let h = window.innerHeight || 800;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reduced = isMotionReduced();
    // Champagne gold, warm ivory, blush rose-gold, ice sapphire, emerald mint
    const palettes = [
      { outer: '#F7DC94', inner: '#FFF7E0', trail: 'rgba(247, 212, 124, ' },
      { outer: '#F4978E', inner: '#FFE8B6', trail: 'rgba(244, 151, 142, ' },
      { outer: '#9CC8FA', inner: '#F4F8FF', trail: 'rgba(156, 200, 250, ' },
      { outer: '#F2C96B', inner: '#8CE0B8', trail: 'rgba(242, 201, 107, ' }
    ];
    const rockets = [];
    const sparks = [];
    const flashes = [];
    const foil = [];
    const stars = [];

    // Ambient twinkling 4-point stardust in the night sky
    const starCount = reduced ? 18 : 42;
    for (let i = 0; i < starCount; i++) {
      stars.push({
        x: Math.random() * w,
        y: Math.random() * h * 0.85,
        r: 0.9 + Math.random() * 1.9,
        phase: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 2.2
      });
    }

    // Delicate drifting champagne gold & ivory foil flakes
    const foilCount = reduced ? 16 : 44;
    const foilColors = ['#F4D27A', '#FFF4D4', '#E8A598', '#B8D4F8'];
    for (let i = 0; i < foilCount; i++) {
      foil.push({
        x: Math.random() * w,
        y: -Math.random() * h * 0.5,
        vx: (Math.random() - 0.5) * 26,
        vy: 34 + Math.random() * 54,
        w: 4.5 + Math.random() * 3.5,
        h: 2.2 + Math.random() * 2.2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 4.2,
        color: foilColors[i % foilColors.length]
      });
    }

    const burstAt = (bx, by, palIdx, styleKind) => {
      const pal = palettes[palIdx % palettes.length];
      flashes.push({ x: bx, y: by, r: 8, maxR: styleKind === 'willow' ? 88 : 68, life: 1, color: pal.inner });

      const isWillow = styleKind === 'willow';
      const outerN = reduced ? 24 : (isWillow ? 52 : 42);
      const innerN = reduced ? 10 : 20;

      for (let i = 0; i < outerN; i++) {
        const angle = (Math.PI * 2 * i) / outerN + (Math.random() - 0.5) * 0.14;
        const speed = (isWillow ? 165 : 195) + Math.random() * (isWillow ? 155 : 135);
        sparks.push({
          x: bx, y: by,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          drag: isWillow ? 0.966 : 0.970,
          grav: isWillow ? 128 : 94,
          life: 1,
          decay: isWillow ? (0.38 + Math.random() * 0.20) : (0.50 + Math.random() * 0.24),
          size: isWillow ? (1.9 + Math.random() * 1.1) : (2.1 + Math.random() * 1.1),
          color: pal.outer,
          trailPrefix: pal.trail,
          twinkle: Math.random() < 0.72,
          hist: [{ x: bx, y: by }]
        });
      }

      for (let i = 0; i < innerN; i++) {
        const angle = (Math.PI * 2 * i) / innerN + (Math.random() - 0.5) * 0.12;
        const speed = 72 + Math.random() * 78;
        sparks.push({
          x: bx, y: by,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          drag: 0.962,
          grav: 66,
          life: 1,
          decay: 0.64 + Math.random() * 0.24,
          size: 1.6 + Math.random() * 0.9,
          color: pal.inner,
          trailPrefix: 'rgba(255, 245, 214, ',
          twinkle: true,
          hist: [{ x: bx, y: by }]
        });
      }
    };

    let rocketSeq = 0;
    const launchRocket = () => {
      const palIdx = rocketSeq % palettes.length;
      const styleKind = rocketSeq % 2 === 0 ? 'willow' : 'peony';
      rocketSeq++;
      // Keep launches framing left & right of center banner gracefully
      const leftSide = rocketSeq % 2 === 0;
      const rx = leftSide ? w * (0.12 + Math.random() * 0.26) : w * (0.62 + Math.random() * 0.26);
      rockets.push({
        x: rx,
        y: h + 8,
        vx: (Math.random() - 0.5) * 34,
        vy: -(h * (0.68 + Math.random() * 0.2)),
        targetY: h * (0.14 + Math.random() * 0.28),
        palIdx,
        styleKind,
        hist: [{ x: rx, y: h + 8 }]
      });
    };

    // Immediate curated opening triad framing the card gracefully!
    burstAt(w * 0.22, h * 0.26, 0, 'willow');
    burstAt(w * 0.78, h * 0.24, 1, 'peony');
    burstAt(w * 0.50, h * 0.14, 2, 'willow');
    if (!reduced) {
      launchRocket();
    }

    let lastTs = 0;
    let nextLaunchIn = 0.65;

    const frame = (ts) => {
      if (!nyActive || destroyed) {
        nyRaf = 0;
        return;
      }
      const dt = lastTs ? Math.min(0.033, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      // Clean clear every frame — crisp curved ribbon trails drawn from each particle's history (zero muddy grey streaks!)
      ctx.clearRect(0, 0, w, h);

      // Twinkling background stardust
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        const a = 0.22 + 0.58 * (0.5 + 0.5 * Math.sin(ts * 0.001 * st.speed + st.phase));
        ctx.fillStyle = 'rgba(248, 232, 184, ' + a.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reduced) {
        nextLaunchIn -= dt;
        if (nextLaunchIn <= 0) {
          launchRocket();
          nextLaunchIn = 0.72 + Math.random() * 0.65;
        }
      }

      // Soft radial burst core flash
      for (let i = flashes.length - 1; i >= 0; i--) {
        const fl = flashes[i];
        fl.life -= dt * 2.4;
        fl.r += (fl.maxR - fl.r) * Math.min(1, dt * 8);
        if (fl.life <= 0) {
          flashes.splice(i, 1);
          continue;
        }
        const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r);
        g.addColorStop(0, 'rgba(255, 246, 212, ' + (fl.life * 0.36).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255, 246, 212, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ascending golden rockets with curved fading spark tails
      ctx.lineCap = 'round';
      for (let i = rockets.length - 1; i >= 0; i--) {
        const rk = rockets[i];
        rk.x += rk.vx * dt;
        rk.y += rk.vy * dt;
        rk.vy += 290 * dt;
        rk.hist.push({ x: rk.x, y: rk.y });
        if (rk.hist.length > 9) rk.hist.shift();

        for (let k = 1; k < rk.hist.length; k++) {
          const p0 = rk.hist[k - 1];
          const p1 = rk.hist[k];
          const frac = k / rk.hist.length;
          ctx.strokeStyle = 'rgba(252, 224, 146, ' + (frac * 0.78).toFixed(3) + ')';
          ctx.lineWidth = 1.2 + frac * 1.4;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }

        if (rk.y <= rk.targetY || rk.vy >= -48) {
          burstAt(rk.x, rk.y, rk.palIdx, rk.styleKind);
          rockets.splice(i, 1);
        }
      }

      // Smooth willow & double-ring peony sparks with tapered arc trails
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        const dragStep = Math.pow(sp.drag, dt * 60);
        sp.vx *= dragStep;
        sp.vy = sp.vy * dragStep + sp.grav * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.life -= sp.decay * dt;
        if (sp.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        sp.hist.push({ x: sp.x, y: sp.y });
        if (sp.hist.length > 11) sp.hist.shift();

        const alphaBase = Math.max(0, Math.min(1, sp.life));
        const flicker = (sp.twinkle && sp.life < 0.45) ? (0.45 + 0.55 * Math.abs(Math.sin(ts * 0.03 + i))) : 1;
        const aHead = alphaBase * flicker;

        for (let k = 1; k < sp.hist.length; k++) {
          const p0 = sp.hist[k - 1];
          const p1 = sp.hist[k];
          const seg = k / sp.hist.length;
          ctx.strokeStyle = sp.trailPrefix + (aHead * seg * 0.72).toFixed(3) + ')';
          ctx.lineWidth = Math.max(0.6, sp.size * seg * (0.45 + 0.55 * alphaBase));
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }

        ctx.globalAlpha = aHead;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, Math.max(0.8, sp.size * (0.5 + 0.5 * alphaBase)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Delicate drifting gold foil
      for (let i = 0; i < foil.length; i++) {
        const c = foil[i];
        c.x += c.vx * dt + Math.sin(ts * 0.0022 + i) * 14 * dt;
        c.y += c.vy * dt;
        c.rot += c.vrot * dt;
        if (c.y > h + 18) {
          c.y = -12;
          c.x = Math.random() * w;
        }
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * (0.32 + 0.68 * Math.abs(Math.cos(c.rot))));
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      nyRaf = window.requestAnimationFrame(frame);
    };

    nyRaf = window.requestAnimationFrame(frame);
  }

  // --- Public API ---
  function getPrefs() {
    return Object.assign({}, prefs);
  }

  function setPrefs(patch) {
    if (destroyed) return getPrefs();
    if (patch && typeof patch === 'object') {
      let changed = false;
      for (const key of Object.keys(DEFAULT_PREFS)) {
        if (typeof patch[key] === 'boolean' && prefs[key] !== patch[key]) {
          prefs[key] = patch[key];
          changed = true;
        }
      }
      if (changed) savePrefs(prefs);
    }

    syncRootAttributes();
    syncCountdownToggleInputs();
    syncComposerStageLayout();
    syncSnowState();

    if (prefs.enabled && prefs.props) {
      if (!activePropEl && !propSpawnTimer) scheduleNextProp(6000);
    } else {
      window.clearTimeout(propSpawnTimer);
      propSpawnTimer = 0;
      clearActiveProp();
    }

    if (!prefs.enabled || !prefs.countdown) {
      openCountdown(false);
    }

    if (!prefs.enabled && nyActive) {
      dismissNewYearCelebration();
    }

    evaluateHakimiState(false);
    if (typeof window.__AGY_REFRESH_MUSE__ === 'function') {
      try { window.__AGY_REFRESH_MUSE__(); } catch (_) {}
    }
    syncControlCenterPreviewImage();
    return getPrefs();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;

    window.clearInterval(syncIntervalId);
    window.clearInterval(countdownTickTimer);
    window.clearTimeout(midnightWatchTimer);
    window.clearTimeout(propSpawnTimer);
    window.clearTimeout(propDespawnTimer);
    window.clearTimeout(treeInteractTimer);
    window.clearTimeout(nyAutoDismissTimer);
    window.clearTimeout(hakimiEvalTimer);
    window.clearTimeout(hakimiSyncTimer);
    window.clearTimeout(lightsResizeTimer);
    hakimiEvalTimer = 0;
    hakimiSyncTimer = 0;
    if (layoutRaf) window.cancelAnimationFrame(layoutRaf);
    if (nyRaf) window.cancelAnimationFrame(nyRaf);

    if (composerResizeObserver) {
      try { composerResizeObserver.disconnect(); } catch (_) {}
      composerResizeObserver = null;
    }
    if (hakimiStageObserver) {
      try { hakimiStageObserver.disconnect(); } catch (_) {}
      hakimiStageObserver = null;
    }
    if (hakimiImgObserver) {
      try { hakimiImgObserver.disconnect(); } catch (_) {}
      hakimiImgObserver = null;
    }
    if (hakimiPillObserver) {
      try { hakimiPillObserver.disconnect(); } catch (_) {}
      hakimiPillObserver = null;
    }
    if (rootMuseModeObserver) {
      try { rootMuseModeObserver.disconnect(); } catch (_) {}
      rootMuseModeObserver = null;
    }

    if (reducedMotionMql && reducedMotionListener) {
      try {
        if (typeof reducedMotionMql.removeEventListener === 'function') {
          reducedMotionMql.removeEventListener('change', reducedMotionListener);
        } else if (typeof reducedMotionMql.removeListener === 'function') {
          reducedMotionMql.removeListener(reducedMotionListener);
        }
      } catch (_) {}
    }

    for (let i = 0; i < cleanups.length; i++) cleanups[i]();
    cleanups.length = 0;

    restoreOriginalHakimiImage();

    if (origSetTelemetryPort && window.__agySetTelemetryPort && window.__agySetTelemetryPort.__agyXmasWrapped) {
      window.__agySetTelemetryPort = origSetTelemetryPort;
    }

    const domNodes = [
      topbarLightsEl,
      newchatGarlandEl,
      cornerAccentsEl,
      snowLayerEl,
      composerStageEl,
      propsLayerEl,
      countdownBtnEl,
      countdownPopEl,
      nyOverlayEl
    ];
    for (let i = 0; i < domNodes.length; i++) {
      const node = domNodes[i];
      if (node && node.parentNode) node.parentNode.removeChild(node);
    }

    const root = document.documentElement;
    if (root) {
      root.removeAttribute('data-agy-xmas');
      root.removeAttribute('data-agy-xmas-lights');
      root.removeAttribute('data-agy-xmas-snow');
      root.removeAttribute('data-agy-xmas-stage');
      root.removeAttribute('data-agy-xmas-props');
      root.removeAttribute('data-agy-xmas-countdown');
      root.removeAttribute('data-agy-xmas-hakimi');
    }

    window.__AGY_XMAS_LOADED__ = false;
    try { delete window.__AGY_XMAS__; } catch (_) { window.__AGY_XMAS__ = undefined; }
  }

  // --- Bootstrap ---
  function init() {
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', init, { once: true });
      return;
    }

    syncRootAttributes();
    hookTelemetryPortUpdates();
    preloadChristmasAssets(false);

    buildSnowLayer();
    buildCornerAccents();
    buildTopbarLights();
    buildNewchatGarland();
    buildComposerStage();
    buildPropsLayer();
    mountCountdownButton();

    syncDomEnabledVisibility();
    syncComposerStageLayout();
    evaluateHakimiState(true);
    if (typeof window.__AGY_REFRESH_MUSE__ === 'function') {
      try { window.__AGY_REFRESH_MUSE__(); } catch (_) {}
    }
    syncSnowState();

    // Gentle welcome prop ~5s after load so the user can test catching immediately
    if (prefs.enabled && prefs.props) {
      scheduleNextProp(5000);
    }

    // Start host-clock midnight New Year monitor
    checkMidnightRollover();

    // Watch live toggle between Static & Dynamic Hakimi mode
    if (typeof window.MutationObserver === 'function' && document.documentElement) {
      rootMuseModeObserver = new window.MutationObserver(() => {
        if (!destroyed) {
          scheduleHakimiOutfitSync();
          syncControlCenterPreviewImage();
        }
      });
      rootMuseModeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-agy-muse-dynamic']
      });
    }

    // Global responsive & lifecycle listeners
    addListener(window, 'resize', () => {
      scheduleComposerLayout();
      if (countdownOpen) positionCountdownPopover();
      if (topbarLightsEl) {
        window.clearTimeout(lightsResizeTimer);
        lightsResizeTimer = window.setTimeout(() => {
          if (!destroyed && topbarLightsEl) renderTopbarLightsGeometry(topbarLightsEl);
        }, 140);
      }
    }, { passive: true });

    addListener(document, 'visibilitychange', () => {
      syncSnowState();
      if (document.hidden) {
        window.clearTimeout(propSpawnTimer);
        propSpawnTimer = 0;
      } else if (prefs.enabled && prefs.props && !activePropEl && !propSpawnTimer) {
        scheduleNextProp(10000);
      }
    });

    addListener(document, 'click', () => {
      if (countdownOpen) openCountdown(false);
    });

    addListener(window, 'keydown', (e) => {
      if (!e || e.key !== 'Escape') return;
      if (nyActive) dismissNewYearCelebration();
      else if (countdownOpen) openCountdown(false);
    });

    if (window.matchMedia) {
      reducedMotionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotionListener = () => syncSnowState();
      if (typeof reducedMotionMql.addEventListener === 'function') {
        reducedMotionMql.addEventListener('change', reducedMotionListener);
      } else if (typeof reducedMotionMql.addListener === 'function') {
        reducedMotionMql.addListener(reducedMotionListener);
      }
    }

    // Relaxed 4.5s fallback safety check (zero per-frame snow loop, zero forced reflow during streaming)
    syncIntervalId = window.setInterval(() => {
      if (destroyed || document.hidden) return;
      preloadChristmasAssets(false);
      if (!countdownBtnEl || !document.body.contains(countdownBtnEl)) {
        mountCountdownButton();
      } else {
        updateCountdownBadgeText();
      }
      if (!composerEl || !document.body.contains(composerEl)) {
        syncComposerStageLayout();
      }
      if (!observedHakimiStage || !document.body.contains(observedHakimiStage)) {
        evaluateHakimiState(false);
      }
      syncSnowState();
    }, 4500);
  }

  window.__AGY_XMAS__ = {
    getPrefs,
    setPrefs,
    getPreviewUrl,
    resolveHakimiAssetUrl,
    isTreeInteracting,
    triggerTreeInteraction,
    triggerNewYearCelebration,
    openCountdown,
    spawnPropNow,
    destroy
  };

  init();
})();
