// The autopilot: how the game plays itself. The same pilot stages the screenshot scenes
// and drives the headless gameplay simulations, so the screenshots are frames of real
// play and the simulations measure the game as played, not as imagined.
// Skill 1.0 plays well; skill 0.25 is a hurried player who loses the run.

import { FIELD, STEP } from './config.js';
import { EVENT_OVER, createWorld } from './world.js';

function nearestEnemy(state) {
  const p = state.player;
  let best = null;
  let bestD2 = Infinity;
  for (const e of state.enemies) {
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = e;
    }
  }
  return best;
}

function nearestCore(state) {
  const p = state.player;
  let best = null;
  let bestD2 = Infinity;
  for (const c of state.cores) {
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = c;
    }
  }
  return best;
}

export function autopilot(state, skill) {
  const p = state.player;
  const input = { moveX: 0, moveY: 0, aimX: p.x, aimY: p.y - 100, firing: false, dash: false };
  if (!p.alive) return input;

  const enemy = nearestEnemy(state);
  const core = nearestCore(state);
  const chainUrgent = state.chain > 1 && state.chainTimer < 1.2;

  let tx = p.x;
  let ty = p.y;
  if (enemy) {
    input.aimX = enemy.x;
    input.aimY = enemy.y;
    input.firing = true;
    const dx = enemy.x - p.x;
    const dy = enemy.y - p.y;
    const dist = Math.hypot(dx, dy) || 1;
    // Hold a fighting distance: close in when far, back off when crowded.
    const want = 240;
    const away = dist < 110;
    const dir = away ? -1 : dist > want ? 1 : 0;
    tx = p.x + (dx / dist) * dir * 120;
    ty = p.y + (dy / dist) * dir * 120;
    // A comet is worth a detour.
    if (state.comet && skill > 0.5) {
      tx = state.comet.x;
      ty = state.comet.y;
      input.aimX = state.comet.x;
      input.aimY = state.comet.y;
    }
    // Dash out when something is about to touch the hull.
    if (dist < 70 && p.dashCd <= 0 && skill > 0.5) {
      input.dash = true;
      tx = p.x - (dx / dist) * 200;
      ty = p.y - (dy / dist) * 200;
    }
  }
  // Chase cores while the chain is hot; a low-skill pilot dawdles and drops it.
  if (core && (chainUrgent || skill > 0.7 || Math.hypot(core.x - p.x, core.y - p.y) < 170)) {
    tx = core.x;
    ty = core.y;
  }
  // Keep off the rocks.
  for (const rock of state.rocks) {
    const dx = p.x - rock.x;
    const dy = p.y - rock.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist < rock.r + 70) {
      tx += (dx / dist) * 160;
      ty += (dy / dist) * 160;
    }
  }
  const mx = tx - p.x;
  const my = ty - p.y;
  const len = Math.hypot(mx, my);
  if (len > 8) {
    input.moveX = mx / len;
    input.moveY = my / len;
  }
  // Clamp the target inside the field so the pilot does not hug the walls.
  input.moveX = Math.max(-1, Math.min(1, input.moveX));
  input.moveY = Math.max(-1, Math.min(1, input.moveY));
  return input;
}

/**
 * Play a whole game headless from a seed. Returns measured play: score, wave reached,
 * time survived, kills, cores, best chain, whether it ended, and the peak density seen.
 * No DOM is touched, so this runs under plain Node.
 */
export function simulateGame(random, seed, skill, maxSeconds) {
  const world = createWorld(random);
  const state = world.state;
  let steps = 0;
  let peakEnemies = 0;
  let peakParticles = 0;
  const maxSteps = Math.floor((maxSeconds || 300) / STEP);
  for (steps = 0; steps < maxSteps; steps += 1) {
    if (state.over) break;
    const input = autopilot(state, skill);
    const events = world.step(STEP, input);
    if (state.enemies.length > peakEnemies) peakEnemies = state.enemies.length;
    if (state.particles.length > peakParticles) peakParticles = state.particles.length;
    void events;
  }
  return {
    seed,
    skill,
    score: state.score,
    wave: state.wave,
    seconds: +(steps * STEP).toFixed(2),
    kills: state.kills,
    cores: state.coresCollected,
    maxChain: state.maxChain,
    over: state.over,
    livesLeft: state.player.lives,
    peakEnemies,
    peakParticles,
    frames: steps,
  };
}
