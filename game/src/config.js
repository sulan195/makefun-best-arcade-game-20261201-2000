// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on screen size.
// Tuning starting values come from the lead-designer review (Opus 5.5, agy --print),
// scaled from its 960x540 reference field to this 1280x720 field.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display rate. */
export const STEP = 1 / 60;

export const PLAYER = {
  radius: 16,
  speed: 360,
  accel: 14,
  fireInterval: 1 / 9,
  boltSpeed: 1250,
  boltSpread: 0.035,
  invulnerable: 1.5,
  dashDistance: 200,
  dashTime: 0.15,
  dashInvulnerable: 0.3,
  dashCooldown: 1.4,
  magnetRadius: 70,
  magnetRadiusDashing: 110,
  collectRadius: 28,
};

export const LIVES = 3;
export const MAX_LIVES = 5;
export const EXTRA_LIFE_EVERY = 75000;

export const BOLT = { radius: 5, life: 1.1 };

export const ENEMY = {
  dart: { radius: 15, speed: 290, hp: 1, score: 50, turnRate: 2.5, coreChance: 0.6 },
  weaver: { radius: 17, speed: 185, hp: 2, score: 100, coreChance: 0.8, swayAmp: 60, swayHz: 1.3 },
  splitter: { radius: 22, speed: 145, hp: 3, score: 150, coreChance: 1.0 },
  mini: { radius: 10, speed: 250, hp: 1, score: 25, turnRate: 3.2, coreChance: 0.4 },
  brute: { radius: 34, speed: 85, hp: 14, score: 500, coreChance: 1.0, coreCount: 3 },
  // Dreadnought: boss-lite peak threat (wave 6+). Huge, slow, armoured; its death
  // is the biggest spectacle in the game, so wave 7+ reads differently from wave 3.
  dread: { radius: 52, speed: 62, hp: 26, score: 1500, coreChance: 1.0, coreCount: 5 },
};

/** Wave n (1-based) composition. Sizes follow 10 + 4n enemies; new kinds join over time. */
export function waveComposition(wave) {
  const darts = 6 + 3 * wave;
  const weavers = wave >= 2 ? 2 + 2 * (wave - 2) : 0;
  const splitters = wave >= 3 ? 1 + (wave - 3) : 0;
  const brutes = wave >= 4 ? Math.floor((wave - 2) / 2) : 0;
  const dread = wave >= 6 ? (wave >= 8 ? 2 : 1) : 0;
  const total = 10 + 4 * wave;
  const listed = darts + weavers + splitters + brutes + dread;
  // Pad or trim the dart count so the wave always totals 10 + 4n.
  return { dart: Math.max(0, darts + (total - listed)), weaver: weavers, splitter: splitters, brute: brutes, dread };
}

/** Human-readable name for the wave banner, so the incoming mix is visible. */
export function waveBannerName(wave) {
  if (wave === 1) return 'EMBER DRIFT';
  if (wave === 2) return 'WEAVERS WAKE';
  if (wave === 3) return 'SPLITTER SWARM';
  if (wave === 4) return 'BRUTES ARRIVE';
  if (wave === 6) return 'DREADNOUGHT WAKES';
  if (wave % 3 === 0) return 'RING SURGE';
  return 'THE NEBULA THICKENS';
}

/**
 * Per-wave art palette (cycles every 6 waves): a light wash over the whole field,
 * the rim-light colour of the rocks, and the fog tint. Pure presentation — no
 * tuning number changes with the wave, so the game plays identically and only the
 * light changes. Round 3 (both panels): waves 3/4/6/8 looked identical with the
 * old 3-palette cycle at ~0.06 alpha — six distinct hues at ~0.15 alpha, so
 * adjacent waves are visibly different in a still screenshot.
 */
export function wavePalette(wave) {
  // Values: Gemini 4 Carbon bench, round 3 (stronger alphas + purer hues than
  // the round-2 set, so adjacent waves read differently in a still).
  const palettes = [
    { wash: 'rgba(245,176,24,0.16)', rockRim: '#ffd05c', fog: 'rgba(218,142,16,0.19)' },
    { wash: 'rgba(20,210,245,0.16)', rockRim: '#66f0ff', fog: 'rgba(12,168,215,0.19)' },
    { wash: 'rgba(240,36,158,0.17)', rockRim: '#ff6cca', fog: 'rgba(198,22,132,0.20)' },
    { wash: 'rgba(32,224,108,0.16)', rockRim: '#68ffa2', fog: 'rgba(18,178,82,0.19)' },
    { wash: 'rgba(132,56,255,0.18)', rockRim: '#b684ff', fog: 'rgba(104,36,224,0.21)' },
    { wash: 'rgba(242,46,24,0.18)', rockRim: '#ff6e4e', fog: 'rgba(198,28,14,0.21)' },
  ];
  return palettes[(wave - 1) % palettes.length];
}

export const WAVE = {
  spawnInterval: 0.9,
  spawnScale: 0.9,
  minSpawnInterval: 0.25,
  speedPerWave: 0.03,
  maxSpeedBonus: 0.45,
  maxAlive: (wave) => Math.min(22 + 3 * wave, 80),
  bannerSeconds: 2.5,
  clearBonus: (wave) => 250 * wave,
  ringAtWave: 3,
};

export const CHAIN = {
  maxTier: 8,
  // Cumulative cores needed to reach each tier (index = tier): x1 at 0, x2 at 3, ... x8 at 42.
  tierCores: [0, 0, 3, 7, 12, 18, 25, 33, 42],
  windowBase: 2.6,
  windowPerTier: 0.15,
  minWindow: 1.4,
  coreScore: 10,
  coreLife: 4,
  trainMax: 28,
};

/** Chain tier for a cumulative core count. */
export function chainTierFor(cores) {
  let tier = 1;
  for (let t = 2; t <= CHAIN.maxTier; t += 1) {
    if (cores >= CHAIN.tierCores[t]) tier = t;
  }
  return tier;
}

/** Seconds the chain timer holds at a tier; each collected core refills it fully. */
export function chainWindowFor(tier) {
  return Math.max(CHAIN.minWindow, CHAIN.windowBase - CHAIN.windowPerTier * (tier - 1));
}

export const ROCK = { count: 3, minRadius: 26, maxRadius: 44, maxSpeed: 24 };

export const COMET = { score: 2500, hp: 6, speed: 420, firstAtSeconds: 18, everySeconds: 25 };
export const RING = { count: 12, radius: 300, warnSeconds: 1.0, clearScore: 1500 };

export const FX = {
  hitstopBrute: 0.04,
  shakeHit: 0.55,
  shakeBrute: 1.0,
  shakeDeath: 1.0,
  dustCount: 170,
  ghostCount: 4,
};

export const PALETTE = {
  backdrop: '#0a0d1f',
  nebulaDeep: '#141a3d',
  nebulaPink: '#3d1a4d',
  nebulaTeal: '#0d2f3d',
  star: '#dfe8ff',
  player: '#7df9ff',
  playerCore: '#eaffff',
  bolt: '#ffe9a8',
  dart: '#ff4d6d',
  weaver: '#ff8c42',
  splitter: '#c86bff',
  mini: '#ff5ce1',
  brute: '#ff2e4d',
  rock: '#5a5470',
  core: '#ffd94d',
  comet: '#fff3b0',
  panel: '#10142a',
  panelEdge: '#3a2f5e',
  brass: '#d9a441',
  text: '#f2f0ff',
  muted: '#9aa3c7',
  danger: '#ff4d6d',
  chain: '#ffd94d',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_DISPLAY = 'Georgia, "Times New Roman", serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'glowmoth-salvage.best';
