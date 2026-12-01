// The screenshot scenes behind ?shot=cover|play|surge|over. Each one plays the real rules
// forward from a fresh world with the autopilot, then keeps the densest frame it saw —
// most enemies, particles and popups in flight — so the shot is what a good run really
// looks like and the same seed always gives the same frame.

import { EVENT_OVER } from './world.js';
import { STEP } from './config.js';
import { autopilot } from './sim.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

export const SHOT_SEEDS = { cover: 1337, play: 7331, surge: 9001, over: 4242 };

const SCENES = {
  cover: { seed: 1337, skill: 0.95, seconds: 150, wantWave: 5, wantChain: 4, wantRing: true },
  play: { seed: 7331, skill: 0.9, seconds: 60, wantWave: 3, wantChain: 2 },
  surge: { seed: 9001, skill: 0.9, seconds: 120, wantWave: 3, wantRing: true },
  over: { seed: 4242, skill: 0.25, seconds: 600, wantOver: true },
};

function snapshot(state) {
  return JSON.parse(JSON.stringify(state));
}

function restore(world, snap) {
  const state = world.state;
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, snap);
}

/** How photogenic a frame is: enemies, particles, popups, chain heat, a comet. */
function frameScore(state) {
  return (
    state.enemies.length * 10 +
    state.particles.length * 0.7 +
    state.popups.length * 12 +
    state.chain * 14 +
    state.wave * 4 +
    (state.comet ? 40 : 0) +
    (state.ring ? 30 : 0) +
    state.cores.length * 4
  );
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
    const candidate = state.waveState === 'active' && state.wave >= minWave && state.player.alive;
    if (candidate) {
      const score = frameScore(state);
      if (score > bestScore) {
        bestScore = score;
        bestSnap = snapshot(state);
      }
    }
    if (state.over) done = true;
  }
  if (!bestSnap) bestSnap = snapshot(state);
  restore(world, bestSnap);
  const over = world.state.over || world.state.player.lives === 0;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
