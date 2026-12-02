// The screenshot scenes behind ?shot=cover|play|surge|over. Each one plays the real rules
// forward from a fresh world with the autopilot, then keeps the densest frame it saw —
// most enemies, particles and popups in flight — so the shot is what a good run really
// looks like and the same seed always gives the same frame.

import { EVENT_OVER } from './world.js';
import { STEP } from './config.js';
import { autopilot } from './sim.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

export const SHOT_SEEDS = { cover: 54, play: 7331, surge: 1, over: 17 };

const SCENES = {
  // Cover: an explosive climax frame (comet and/or shockwave in flight, chain hot,
  // ring surge live) — panel verdict: the old cover was WAVE 3 with no explosion
  // and half the frame empty.
  cover: { seed: 54, skill: 0.95, seconds: 180, wantWave: 5, wantChain: 4, wantRing: true, wantClimax: true },
  play: { seed: 7331, skill: 0.9, seconds: 60, wantWave: 3, wantChain: 2 },
  surge: { seed: 1, skill: 0.9, seconds: 120, wantWave: 3, wantRing: true, wantClimax: true },
  // SS4 is no longer a GAME OVER typography screen (panel verdict: a wasted slot).
  // It stages late-game escalation: wave 7 with the dreadnought boss-lite, ring
  // surge and comet — the peak threat that separates wave 7 from wave 3.
  over: { seed: 17, skill: 0.9, seconds: 300, wantWave: 7, wantChain: 3, wantRing: true, wantDread: true },
};

function snapshot(state) {
  return JSON.parse(JSON.stringify(state));
}

function restore(world, snap) {
  const state = world.state;
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, snap);
}

/** How photogenic a frame is. Centre staging and spread-out action win; popup
 * pile-ups no longer score (the old formula rewarded the exact frames both panels
 * condemned). Quadrant density: every quadrant must hold action, or the frame reads
 * as an empty arena. */
export function frameScore(state) {
  const p = state.player;
  const rings = state.rings || [];
  const flashes = state.flashes || [];
  let score =
    state.enemies.length * 10 +
    state.particles.length * 0.7 +
    Math.min(state.popups.length, 3) * 12 +
    state.chain * 14 +
    state.wave * 4 +
    (state.comet ? 40 : 0) +
    (state.ring ? 30 : 0) +
    state.cores.length * 4 +
    // Climax evidence: a shockwave in flight or a fresh light bloom is worth more
    // than a quiet frame with the same enemy count (cover must show an explosion).
    (rings.length > 0 ? 50 : 0) +
    (flashes.length > 0 ? 30 : 0) +
    (state.particles.length > 50 ? 20 : 0);
  // A dreadnought on screen is the peak-threat proof for the late-game shot.
  const dreads = state.enemies.filter((e) => e.kind === 'dread').length;
  const brutes = state.enemies.filter((e) => e.kind === 'brute').length;
  score += dreads * 60 + Math.min(2, brutes) * 15;
  // Centre staging: the ship and the fight belong in the middle of the frame.
  if (p && p.x > 320 && p.x < 960 && p.y > 180 && p.y < 540) score += 120;
  // Kind variety: a frame showing darts AND weavers AND splitters proves the game.
  const kinds = new Set(state.enemies.map((e) => e.kind));
  score += Math.min(4, kinds.size) * 15;
  // Quadrant density: the sparsest quadrant caps the bonus.
  const quad = [0, 0, 0, 0];
  const countIn = (x, y) => {
    quad[(x >= 640 ? 1 : 0) + (y >= 360 ? 2 : 0)] += 1;
  };
  for (const e of state.enemies) countIn(e.x, e.y);
  for (const c of state.cores) countIn(c.x, c.y);
  for (const pt of state.particles) countIn(pt.x, pt.y);
  for (const r of state.rocks) countIn(r.x, r.y);
  score += Math.min(3, Math.min(...quad)) * 12;
  // Any popup still crowding the ship is a defect, not a feature.
  for (const pp of state.popups) {
    if (p && Math.hypot(pp.x - p.x, pp.y - p.y) < 40) score -= 10;
  }
  return score;
}

/**
 * Set `world` to the named scene and return the screen to draw over it and the best
 * score to show. Any other name stages the title scene.
 */
export function stageShot(name, world) {
  const scene = SCENES[name] || null;
  const state = world.state;
  if (!scene) {
    world.reset();
    for (let i = 0; i < 5 / STEP; i += 1) world.step(STEP, autopilot(state, 0.9));
    return { screen: SCREEN_TITLE, best: 0 };
  }
  world.reset();
  // Re-seed deterministically per scene by rebuilding the random stream is the caller's
  // job (main.js passes a seeded random); here we only play forward.
  let bestSnap = null;
  let bestScore = -1;
  // Fallback tier: the densest action frame from ANY wave, so a run that dies early
  // still leaves a real action frame — a cover/play/surge shot must never be a
  // game-over frame (that exact failure shipped once before this guard existed).
  let bestAnySnap = null;
  let bestAnyScore = -1;
  // Last-resort tier: the most recent live frame with no enemy minimum — a run that
  // dies in wave 1 before four enemies exist still leaves a playable frame, never a
  // game-over snapshot (Luna review: the any-wave tier alone did not guarantee this).
  let bestAliveSnap = null;
  // Candidacy starts a wave before the target, so a run that dies early still leaves a
  // dense action frame; the frame score itself ranks chain, ring, comet and density.
  const minWave = scene.wantWave ? scene.wantWave - 1 : 1;
  const maxSteps = Math.floor(scene.seconds / STEP);
  let done = false;
  for (let step = 0; step < maxSteps && !done; step += 1) {
    const events = world.step(STEP, autopilot(state, scene.skill));
    if (scene.wantOver && events & EVENT_OVER) {
      bestSnap = snapshot(state);
      done = true;
      break;
    }
    if (!scene.wantOver && state.player.alive && step % 30 === 0) {
      bestAliveSnap = snapshot(state);
    }
    const hasDread = state.enemies.some((e) => e.kind === 'dread');
    const climax =
      state.comet || state.rings.length > 0 || state.flashes.length > 0 || state.particles.length > 50;
    const candidate =
      state.waveState === 'active' &&
      state.wave >= minWave &&
      state.player.alive &&
      // A climax frame needs a real fight in it, not one stray drone.
      state.enemies.length >= (scene.wantClimax ? 5 : 4) &&
      // Climax scenes must show the explosion/surge itself, not a quiet wave.
      (!scene.wantClimax || climax) &&
      // The late-game shot must show the dreadnought, or it is just wave 3 again.
      (!scene.wantDread || hasDread);
    if (candidate) {
      const score = frameScore(state);
      if (score > bestScore) {
        bestScore = score;
        bestSnap = snapshot(state);
      }
    }
    if (!scene.wantOver && state.waveState === 'active' && state.player.alive && state.enemies.length >= 4) {
      const score = frameScore(state);
      if (score > bestAnyScore) {
        bestAnyScore = score;
        bestAnySnap = snapshot(state);
      }
    }
    if (state.over) done = true;
  }
  if (!bestSnap) bestSnap = bestAnySnap;
  if (!bestSnap) bestSnap = bestAliveSnap;
  if (!bestSnap) bestSnap = snapshot(state);
  restore(world, bestSnap);
  const over = world.state.over || world.state.player.lives === 0;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
