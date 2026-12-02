// The game itself, as pure logic: no DOM, no canvas, no audio in this file, so the same
// code runs in the browser and headless in Node for tests and AI gameplay simulation.
// One fixed step advances everything: player, bolts, enemies, cores, rocks, the salvage
// train, particles, popups, waves, surges and the chain economy.

import {
  BOLT, CHAIN, COMET, ENEMY, FIELD, FX, LIVES, MAX_LIVES, EXTRA_LIFE_EVERY,
  PLAYER, RING, ROCK, STEP, WAVE, chainTierFor, chainWindowFor, waveBannerName,
  waveComposition,
} from './config.js';

export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_WAVE = 4;
export const EVENT_CLEAR = 8;
export const EVENT_COMET = 16;
export const EVENT_EXTRA_LIFE = 32;
export const EVENT_RING = 64;
export const EVENT_TRAIN_CUT = 128;

const TAU = Math.PI * 2;

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function edgeSpawn(random, margin) {
  const side = Math.floor(random.next() * 4);
  if (side === 0) return { x: random.range(margin, FIELD.width - margin), y: -margin };
  if (side === 1) return { x: random.range(margin, FIELD.width - margin), y: FIELD.height + margin };
  if (side === 2) return { x: -margin, y: random.range(margin, FIELD.height - margin) };
  return { x: FIELD.width + margin, y: random.range(margin, FIELD.height - margin) };
}

export function createWorld(random) {
  let nextId = 1;

  const state = {
    time: 0,
    score: 0,
    wave: 0,
    waveState: 'banner',
    waveTimer: WAVE.bannerSeconds,
    bannerText: '',
    spawnQueue: [],
    spawnTimer: 0,
    ringTriggered: false,
    ring: null,
    comet: null,
    cometTimer: COMET.firstAtSeconds,
    shake: 0,
    hitstop: 0,
    kills: 0,
    coresCollected: 0,
    chain: 1,
    chainCores: 0,
    chainTimer: 0,
    maxChain: 1,
    nextExtraLife: EXTRA_LIFE_EVERY,
    shotsFired: 0,
    over: false,
    player: null,
    enemies: [],
    bolts: [],
    cores: [],
    rocks: [],
    particles: [],
    ghosts: [],
    popups: [],
    rings: [],
    flashes: [],
    dust: [],
    train: [],
    aimX: FIELD.width / 2,
    aimY: FIELD.height / 3,
    muzzle: 0,
  };

  function freshPlayer() {
    return {
      x: FIELD.width / 2,
      y: FIELD.height / 2,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      lives: LIVES,
      invuln: 0,
      dashTime: 0,
      dashCd: 0,
      dashX: 0,
      dashY: -1,
      fireCd: 0,
      alive: true,
    };
  }

  function makeEnemy(kind, x, y, waveScale) {
    const def = ENEMY[kind];
    return {
      id: nextId,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: random.range(0, TAU),
      hp: def.hp,
      maxHp: def.hp,
      radius: def.radius,
      speed: def.speed * (1 + Math.min(WAVE.maxSpeedBonus, WAVE.speedPerWave * (state.wave - 1))),
      t: random.range(0, 10),
      flash: 0,
      trainCd: 0,
      swaySeed: random.range(0, TAU),
      // Per-instance variation (panel verdict: waves felt identical, drones flew in
      // lockstep): turn rate and weave amplitude jitter so no two drones of a kind
      // behave exactly alike. Deterministic — drawn from the seeded stream.
      turnRate: def.turnRate ? def.turnRate * (0.9 + random.next() * 0.25) : 0,
      swayAmp: def.swayAmp ? def.swayAmp * (0.85 + random.next() * 0.35) : 0,
      score: def.score,
    };
  }

  function burst(x, y, color, count, speed, size, life) {
    for (let i = 0; i < count; i += 1) {
      const a = random.range(0, TAU);
      const s = random.range(speed * 0.3, speed);
      state.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: random.range(life * 0.5, life),
        maxLife: life,
        size: random.range(size * 0.6, size * 1.4),
        color,
      });
    }
    if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
  }

  // Popups must never stack on each other or cover the ship: every popup is pushed
  // at least 48px clear of the player and re-stacked vertically until it is clear of
  // every live popup (panel verdict: popups piled into unreadable text over the ship).
  function popup(x, y, text, color, size) {
    const p = state.player;
    // The pill is text-width + 14px, centred on px: a fixed 60px margin lets long
    // texts ("COMET +10000", 12 chars) run past the frame edge — caught in the
    // full-res scan of the 3-surge shot, where the popup was cut off mid-text.
    // Clamp by the estimated half-width instead (bold ~0.36em per char + margin).
    const half = Math.min(Math.ceil(text.length * (size || 18) * 0.36) + 10, FIELD.width / 2 - 10);
    let px = Math.max(half, Math.min(FIELD.width - half, x));
    let py = Math.max(104, Math.min(FIELD.height - 24, y));
    if (p && p.alive) {
      const dx = px - p.x;
      const dy = py - p.y;
      const d = Math.hypot(dx, dy);
      // Round 3: a 30px push still let a wide pill (+100, ~60px half-width)
      // cover the ship sprite. 48px clears the pill edge past the hull.
      if (d < 48) {
        const push = (48 - d) / (d || 1);
        px += dx * push;
        py += dy * push;
        px = Math.max(half, Math.min(FIELD.width - half, px));
        py = Math.max(104, Math.min(FIELD.height - 24, py));
      }
    }
    for (let tries = 0; tries < 8; tries += 1) {
      const clash = state.popups.some(
        (q) => Math.abs(q.x - px) < 96 && Math.abs(q.y - py) < 20,
      );
      if (!clash) break;
      py -= 22;
      if (py < 104) py = Math.min(FIELD.height - 24, py + 46 + tries * 22);
    }
    // Final guard (Luna review, verified): the clamp above can pull a popup back
    // within 48px of the ship when the player hugs the top edge, and the loop can
    // run out of tries while still clashing. Re-place at exactly 48px in the first
    // in-bounds direction, or drop the popup — a missing "+50" beats unreadable text.
    if (p && p.alive && Math.hypot(px - p.x, py - p.y) < 48) {
      const cands = [
        [p.x, p.y + 48],
        [p.x, p.y - 48],
        [p.x + 48, p.y],
        [p.x - 48, p.y],
      ];
      let placed = false;
      for (const [cx, cy] of cands) {
        if (cx >= half && cx <= FIELD.width - half && cy >= 104 && cy <= FIELD.height - 24) {
          px = cx;
          py = cy;
          placed = true;
          break;
        }
      }
      if (!placed) return;
    }
    if (state.popups.some((q) => Math.abs(q.x - px) < 96 && Math.abs(q.y - py) < 20)) return;
    state.popups.push({ x: px, y: py, text, color, size: size || 18, life: 1.1 });
    if (state.popups.length > 24) state.popups.shift();
  }

  /** An expanding shockwave ring + radial sparks, spawned on brute/comet kills. */
  function spawnRing(x, y, color, maxR) {
    state.rings.push({ x, y, r: 12, maxR: maxR || 150, life: 0.55, maxLife: 0.55, color });
    if (state.rings.length > 8) state.rings.shift();
  }

  /** A short-lived radial light bloom (comet/dreadnought death, muzzle-adjacent hits). */
  function spawnFlash(x, y, r, life) {
    state.flashes.push({ x, y, r, life: life || 0.35, maxLife: life || 0.35 });
    if (state.flashes.length > 6) state.flashes.shift();
  }

  function pushDust(x, y, strength) {
    for (const d of state.dust) {
      const dx = d.x - x;
      const dy = d.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 260 * 260 && d2 > 1) {
        const dist = Math.sqrt(d2);
        const push = (strength * (1 - dist / 260)) / dist;
        d.vx += dx * push;
        d.vy += dy * push;
      }
    }
  }

  function addScore(base, x, y) {
    const gained = base * state.chain;
    state.score += gained;
    if (x !== undefined) popup(x, y, `+${gained}`, '#ffe9a8', 16);
    return gained;
  }

  function recomputeChain() {
    state.chain = chainTierFor(state.chainCores);
    if (state.chain > state.maxChain) state.maxChain = state.chain;
  }

  function dropCore(x, y, vx, vy) {
    state.cores.push({
      x, y,
      vx: vx || random.range(-40, 40),
      vy: vy || random.range(-40, 40),
      t: 0,
      life: CHAIN.coreLife,
    });
  }

  function killEnemy(enemy, awardScore) {
    const def = ENEMY[enemy.kind];
    const idx = state.enemies.indexOf(enemy);
    if (idx !== -1) state.enemies.splice(idx, 1);
    state.kills += 1;
    const color = enemy.kind === 'dread' ? '#ff2e7a' : enemy.kind === 'brute' ? '#ff2e4d' : enemy.kind === 'splitter' ? '#c86bff' : '#ff8c42';
    // Death spectacle scales with the victim: a dreadnought dies as the biggest
    // event in the game (panel verdict: the 10.000-point comet died as a grey stain).
    const burstCount = enemy.kind === 'dread' ? 70 : enemy.kind === 'brute' ? 42 : 18;
    burst(enemy.x, enemy.y, color, burstCount, enemy.kind === 'dread' ? 380 : 260, 5, 0.7);
    burst(enemy.x, enemy.y, '#ffffff', enemy.kind === 'dread' ? 14 : 6, 140, 3, 0.4);
    // Round 4: regular kills get a small shockwave ring too, so a dart death is
    // an event, not a scatter of dots (panel verdict). Presentation only:
    // spawnRing consumes no RNG and touches no gameplay state, so the sim
    // stream is unchanged. Brutes/dreadnoughts keep their own bigger rings.
    if (enemy.kind !== 'dread' && enemy.kind !== 'brute') {
      spawnRing(enemy.x, enemy.y, color, 90);
    }
    if (enemy.kind === 'dread') {
      burst(enemy.x, enemy.y, '#ffd94d', 40, 320, 6, 0.9);
      spawnRing(enemy.x, enemy.y, '#ff2e7a', 260);
      spawnRing(enemy.x, enemy.y, '#ffd94d', 180);
      spawnFlash(enemy.x, enemy.y, 300, 0.5);
      pushDust(enemy.x, enemy.y, 600);
      state.shake = 1;
      state.hitstop = Math.max(state.hitstop, FX.hitstopBrute);
    }
    if (enemy.kind === 'brute') {
      spawnRing(enemy.x, enemy.y, '#ff2e4d', 170);
      spawnFlash(enemy.x, enemy.y, 180, 0.3);
    }
    pushDust(enemy.x, enemy.y, 260);
    state.shake = Math.min(1, state.shake + (enemy.kind === 'brute' ? FX.shakeBrute : 0.25));
    if (enemy.kind === 'brute') state.hitstop = Math.max(state.hitstop, FX.hitstopBrute);
    if (awardScore !== false) addScore(enemy.score, enemy.x, enemy.y - 20);
    const cores = def.coreCount || 1;
    for (let i = 0; i < cores; i += 1) {
      if (random.next() < def.coreChance) dropCore(enemy.x, enemy.y);
    }
    if (enemy.kind === 'splitter') {
      for (let i = 0; i < 2; i += 1) {
        const mini = makeEnemy('mini', enemy.x + random.range(-16, 16), enemy.y + random.range(-16, 16), 1);
        mini.t = enemy.t;
        state.enemies.push(mini);
      }
      popup(enemy.x, enemy.y + 24, 'SPLIT!', '#ff5ce1', 15);
    }
  }

  function damagePlayer() {
    const p = state.player;
    if (!p.alive || p.invuln > 0 || p.dashTime > 0) return 0;
    p.lives -= 1;
    p.invuln = PLAYER.invulnerable;
    state.chain = 1;
    state.chainCores = 0;
    state.chainTimer = 0;
    state.train = [];
    burst(p.x, p.y, '#7df9ff', 36, 320, 6, 0.8);
    pushDust(p.x, p.y, 420);
    state.shake = 1;
    let events = EVENT_HIT;
    if (p.lives <= 0) {
      p.alive = false;
      state.over = true;
      events |= EVENT_OVER;
      burst(p.x, p.y, '#ffffff', 60, 420, 7, 1.2);
    }
    return events;
  }

  function startWave(n) {
    state.wave = n;
    state.waveState = 'banner';
    state.waveTimer = WAVE.bannerSeconds;
    state.bannerText = `WAVE ${n} — ${waveBannerName(n)}`;
    state.ringTriggered = false;
    // Rocks drift to new spots each wave (panel verdict: obstacle positions were
    // identical wave 3→7), but only HALF of them move per wave, alternating by
    // (index + wave) parity, and new spots keep 280px clear of the player.
    // Full re-scatter every wave cost hurried pilots −22% mean score (A/B:
    // 31,687 vs 40,501 baseline, seeds 1–20 skill 0.25; without re-scatter the
    // same build scored 42,946): the arena changed faster than a casual pilot
    // could re-read it. Half-per-wave keeps the layout visibly non-repeating
    // while half the landmarks stay where the player left them. Wave 1 keeps
    // the reset layout, so the opening frame is stable.
    if (n > 1) {
      state.rocks.forEach((rock, i) => {
        if ((i + n) % 2 !== 0) return;
        let x = rock.x;
        let y = rock.y;
        for (let tries = 0; tries < 12; tries += 1) {
          x = random.range(120, FIELD.width - 120);
          y = random.range(130, FIELD.height - 130);
          if (dist2(x, y, state.player.x, state.player.y) >= 280 * 280) break;
        }
        // Guaranteed fallback (GPT-OSS 120B review: the 12-try loop could in theory
        // keep a too-close spot): the far corner from the player is always clear.
        if (dist2(x, y, state.player.x, state.player.y) < 280 * 280) {
          x = state.player.x < FIELD.width / 2 ? FIELD.width - 120 : 120;
          y = state.player.y < FIELD.height / 2 ? FIELD.height - 130 : 130;
        }
        rock.x = x;
        rock.y = y;
        rock.rot = random.range(0, TAU);
      });
    }
    const comp = waveComposition(n);
    const queue = [];
    for (const [kind, count] of Object.entries(comp)) {
      for (let i = 0; i < count; i += 1) queue.push(kind);
    }
    // Shuffle the queue so the mix arrives interleaved, not in blocks.
    for (let i = queue.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random.next() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    state.spawnQueue = queue;
    state.spawnTimer = 0.4;
  }

  function spawnInterval() {
    return Math.max(
      WAVE.minSpawnInterval,
      WAVE.spawnInterval * Math.pow(WAVE.spawnScale, state.wave - 1),
    );
  }

  function spawnFromQueue() {
    if (state.spawnQueue.length === 0) return;
    if (state.enemies.length >= WAVE.maxAlive(state.wave)) return;
    const kind = state.spawnQueue.shift();
    const pos = edgeSpawn(random, 30);
    const enemy = makeEnemy(kind, pos.x, pos.y, 1);
    // Never spawn on top of the player.
    if (dist2(enemy.x, enemy.y, state.player.x, state.player.y) < 160 * 160) {
      enemy.x = FIELD.width - enemy.x;
      enemy.y = FIELD.height - enemy.y;
    }
    state.enemies.push(enemy);
  }

  function triggerRing() {
    const p = state.player;
    state.ring = { cx: p.x, cy: p.y, r: RING.radius, state: 'warn', t: RING.warnSeconds };
    state.ringTriggered = true;
  }

  function spawnRingDarts() {
    const ring = state.ring;
    spawnRing(ring.cx, ring.cy, '#ffd94d', RING.radius + 60);
    for (let i = 0; i < RING.count; i += 1) {
      const a = (i / RING.count) * TAU;
      const enemy = makeEnemy('dart', ring.cx + Math.cos(a) * ring.r, ring.cy + Math.sin(a) * ring.r, 1);
      state.enemies.push(enemy);
    }
    state.ring = null;
  }

  function spawnComet() {
    const fromLeft = random.next() < 0.5;
    state.comet = {
      x: fromLeft ? -60 : FIELD.width + 60,
      y: random.range(90, FIELD.height - 90),
      vx: (fromLeft ? 1 : -1) * COMET.speed,
      vy: random.range(-40, 40),
      hp: COMET.hp,
      t: 0,
    };
  }

  function reset() {
    nextId = 1;
    state.time = 0;
    state.score = 0;
    state.wave = 0;
    state.waveState = 'banner';
    state.waveTimer = WAVE.bannerSeconds;
    state.bannerText = '';
    state.spawnQueue = [];
    state.spawnTimer = 0;
    state.ringTriggered = false;
    state.ring = null;
    state.comet = null;
    state.cometTimer = COMET.firstAtSeconds;
    state.shake = 0;
    state.hitstop = 0;
    state.kills = 0;
    state.coresCollected = 0;
    state.chain = 1;
    state.chainCores = 0;
    state.chainTimer = 0;
    state.maxChain = 1;
    state.nextExtraLife = EXTRA_LIFE_EVERY;
    state.shotsFired = 0;
    state.over = false;
    state.player = freshPlayer();
    state.enemies = [];
    state.bolts = [];
    state.cores = [];
    state.particles = [];
    state.ghosts = [];
    state.popups = [];
    state.rings = [];
    state.flashes = [];
    state.train = [];
    state.aimX = FIELD.width / 2;
    state.aimY = FIELD.height / 3;
    state.muzzle = 0;
    state.rocks = [];
    for (let i = 0; i < ROCK.count; i += 1) {
      state.rocks.push({
        x: random.range(120, FIELD.width - 120),
        y: random.range(120, FIELD.height - 120),
        vx: random.range(-ROCK.maxSpeed, ROCK.maxSpeed),
        vy: random.range(-ROCK.maxSpeed, ROCK.maxSpeed),
        r: random.range(ROCK.minRadius, ROCK.maxRadius),
        rot: random.range(0, TAU),
        rotSpeed: random.range(-0.4, 0.4),
      });
    }
    state.dust = [];
    for (let i = 0; i < FX.dustCount; i += 1) {
      state.dust.push({
        x: random.range(0, FIELD.width),
        y: random.range(0, FIELD.height),
        vx: 0,
        vy: 0,
        size: random.range(1, 2.4),
      });
    }
    startWave(1);
  }

  function stepPlayer(dt, input) {
    const p = state.player;
    if (!p.alive) return 0;
    p.invuln = Math.max(0, p.invuln - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);

    const aimDx = input.aimX - p.x;
    const aimDy = input.aimY - p.y;
    if (aimDx !== 0 || aimDy !== 0) p.angle = Math.atan2(aimDy, aimDx);
    state.aimX = input.aimX;
    state.aimY = input.aimY;

    if (input.dash && p.dashCd <= 0 && p.dashTime <= 0) {
      const mx = input.moveX;
      const my = input.moveY;
      const len = Math.hypot(mx, my);
      p.dashX = len > 0.01 ? mx / len : Math.cos(p.angle);
      p.dashY = len > 0.01 ? my / len : Math.sin(p.angle);
      p.dashTime = PLAYER.dashTime;
      p.dashCd = PLAYER.dashCooldown;
      p.invuln = Math.max(p.invuln, PLAYER.dashInvulnerable);
      for (let i = 0; i < FX.ghostCount; i += 1) {
        state.ghosts.push({ x: p.x, y: p.y, angle: p.angle, life: 0.22 - i * 0.04 });
      }
    }

    if (p.dashTime > 0) {
      p.dashTime -= dt;
      const dashSpeed = PLAYER.dashDistance / PLAYER.dashTime;
      p.vx = p.dashX * dashSpeed;
      p.vy = p.dashY * dashSpeed;
    } else {
      const tx = input.moveX * PLAYER.speed;
      const ty = input.moveY * PLAYER.speed;
      const k = Math.min(1, dt * PLAYER.accel);
      p.vx += (tx - p.vx) * k;
      p.vy += (ty - p.vy) * k;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.x < PLAYER.radius) { p.x = PLAYER.radius; p.vx = Math.abs(p.vx) * 0.4; }
    if (p.x > FIELD.width - PLAYER.radius) { p.x = FIELD.width - PLAYER.radius; p.vx = -Math.abs(p.vx) * 0.4; }
    if (p.y < PLAYER.radius) { p.y = PLAYER.radius; p.vy = Math.abs(p.vy) * 0.4; }
    if (p.y > FIELD.height - PLAYER.radius) { p.y = FIELD.height - PLAYER.radius; p.vy = -Math.abs(p.vy) * 0.4; }

    if (input.firing && p.fireCd <= 0) {
      p.fireCd = PLAYER.fireInterval;
      const spread = random.range(-PLAYER.boltSpread, PLAYER.boltSpread);
      const a = p.angle + spread;
      state.bolts.push({
        x: p.x + Math.cos(p.angle) * (PLAYER.radius + 6),
        y: p.y + Math.sin(p.angle) * (PLAYER.radius + 6),
        vx: Math.cos(a) * PLAYER.boltSpeed,
        vy: Math.sin(a) * PLAYER.boltSpeed,
        life: BOLT.life,
      });
      state.shotsFired += 1;
      state.muzzle = 1;
      burst(p.x + Math.cos(p.angle) * 26, p.y + Math.sin(p.angle) * 26, '#ffe9a8', 2, 90, 3, 0.25);
    }

    // The salvage train trails the skiff: one sampled position per step, capped by tier.
    // Minimum 20 points so the cable reads as a train even at chain x1 (panel verdict:
    // the old 7-point train looked like a puff of exhaust, not a tethered chain).
    state.train.unshift({ x: p.x, y: p.y });
    const trainMax = Math.min(CHAIN.trainMax, Math.max(20, 4 + state.chain * 3));
    while (state.train.length > trainMax) state.train.pop();
    return 0;
  }

  function stepEnemies(dt, attract) {
    const p = state.player;
    for (const e of state.enemies) {
      e.t += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.trainCd = Math.max(0, e.trainCd - dt);
      if (attract) {
        // Title-screen drift: glide straight and bounce off the walls, never hunt.
        e.x += Math.cos(e.angle) * 46 * dt;
        e.y += Math.sin(e.angle) * 46 * dt;
        if (e.x < e.radius || e.x > FIELD.width - e.radius) e.angle = Math.PI - e.angle;
        if (e.y < e.radius || e.y > FIELD.height - e.radius) e.angle = -e.angle;
        e.x = Math.max(e.radius, Math.min(FIELD.width - e.radius, e.x));
        e.y = Math.max(e.radius, Math.min(FIELD.height - e.radius, e.y));
        continue;
      }
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (e.kind === 'dart' || e.kind === 'mini') {
        const want = Math.atan2(dy, dx);
        let diff = want - e.angle;
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        const turn = (e.turnRate || ENEMY[e.kind].turnRate) * dt;
        e.angle += Math.max(-turn, Math.min(turn, diff));
        e.vx = Math.cos(e.angle) * e.speed;
        e.vy = Math.sin(e.angle) * e.speed;
      } else if (e.kind === 'weaver') {
        const sway = Math.sin(e.t * ENEMY.weaver.swayHz * TAU + e.swaySeed) * (e.swayAmp || ENEMY.weaver.swayAmp);
        const nx = -dy / dist;
        const ny = dx / dist;
        e.vx = (dx / dist) * e.speed + nx * sway;
        e.vy = (dy / dist) * e.speed + ny * sway;
        e.angle = Math.atan2(e.vy, e.vx);
      } else {
        e.vx = (dx / dist) * e.speed;
        e.vy = (dy / dist) * e.speed;
        e.angle = Math.atan2(e.vy, e.vx);
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = Math.max(e.radius, Math.min(FIELD.width - e.radius, e.x));
      e.y = Math.max(e.radius, Math.min(FIELD.height - e.radius, e.y));
    }
  }

  function stepBolts(dt) {
    for (let i = state.bolts.length - 1; i >= 0; i -= 1) {
      const b = state.bolts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      let dead = b.life <= 0 || b.x < -20 || b.x > FIELD.width + 20 || b.y < -20 || b.y > FIELD.height + 20;
      if (!dead) {
        for (const rock of state.rocks) {
          if (dist2(b.x, b.y, rock.x, rock.y) < rock.r * rock.r) {
            burst(b.x, b.y, '#8a84a8', 4, 120, 3, 0.3);
            dead = true;
            break;
          }
        }
      }
      if (!dead && state.comet) {
        const c = state.comet;
        if (dist2(b.x, b.y, c.x, c.y) < 26 * 26) {
          c.hp -= 1;
          burst(b.x, b.y, '#fff3b0', 6, 160, 3, 0.35);
          dead = true;
          if (c.hp <= 0) {
            // ONE popup only: "COMET +10000". The old code also fired addScore's
            // bare "+10000" popup at the same spot (panel verdict: duplicated number).
            const gained = addScore(COMET.score);
            popup(c.x, c.y - 30, `COMET +${gained}`, '#fff3b0', 22);
            burst(c.x, c.y, '#fff3b0', 90, 420, 6, 0.9);
            burst(c.x, c.y, '#ffd94d', 40, 300, 5, 0.8);
            burst(c.x, c.y, '#ffffff', 16, 200, 3, 0.4);
            spawnRing(c.x, c.y, '#ffd94d', 190);
            spawnRing(c.x, c.y, '#ffffff', 130);
            spawnFlash(c.x, c.y, 280, 0.45);
            pushDust(c.x, c.y, 500);
            state.shake = Math.min(1, state.shake + 0.6);
            state.comet = null;
          }
        }
      }
      if (!dead) {
        for (let j = state.enemies.length - 1; j >= 0; j -= 1) {
          const e = state.enemies[j];
          const rr = e.radius + BOLT.radius;
          if (dist2(b.x, b.y, e.x, e.y) < rr * rr) {
            e.hp -= 1;
            e.flash = 0.09;
            burst(b.x, b.y, '#ffffff', 4, 130, 3, 0.25);
            dead = true;
            if (e.hp <= 0) killEnemy(e);
            break;
          }
        }
      }
      if (dead) state.bolts.splice(i, 1);
    }
  }

  function stepCores(dt, attract) {
    const p = state.player;
    const magnet = p.dashTime > 0 ? PLAYER.magnetRadiusDashing : PLAYER.magnetRadius;
    for (let i = state.cores.length - 1; i >= 0; i -= 1) {
      const c = state.cores[i];
      c.t += dt;
      c.life -= dt;
      const d2 = dist2(c.x, c.y, p.x, p.y);
      if (!attract && p.alive && d2 < magnet * magnet) {
        const dist = Math.sqrt(d2) || 1;
        const pull = 900 * dt;
        c.vx += ((p.x - c.x) / dist) * pull;
        c.vy += ((p.y - c.y) / dist) * pull;
      }
      c.vx *= 1 - Math.min(1, dt * 1.5);
      c.vy *= 1 - Math.min(1, dt * 1.5);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      if (!attract && p.alive && d2 < PLAYER.collectRadius * PLAYER.collectRadius) {
        state.cores.splice(i, 1);
        state.coresCollected += 1;
        state.chainCores += 1;
        recomputeChain();
        state.chainTimer = chainWindowFor(state.chain);
        const gained = CHAIN.coreScore * state.chain;
        state.score += gained;
        popup(c.x, c.y - 14, `+${gained} x${state.chain}`, '#ffd94d', 15);
        burst(c.x, c.y, '#ffd94d', 5, 120, 3, 0.3);
        continue;
      }
      if (c.life <= 0 || c.x < -20 || c.x > FIELD.width + 20 || c.y < -20 || c.y > FIELD.height + 20) {
        state.cores.splice(i, 1);
      }
    }
    if (state.chainTimer > 0) {
      state.chainTimer -= dt;
      if (state.chainTimer <= 0 && state.chain > 1) {
        state.chain = 1;
        state.chainCores = 0;
        popup(p.x, p.y - 40, 'CHAIN LOST', '#9aa3c7', 16);
      }
    }
  }

  function stepTrainCombat() {
    // The salvage train hurts what it touches; an enemy biting the tail cuts it off.
    const train = state.train;
    if (train.length < 6) return 0;
    let events = 0;
    for (const e of [...state.enemies]) {
      if (e.trainCd > 0) continue;
      // Combat samples every 3rd point: the visual train is long (20+ points) but the
      // damage surface stays what the game was tuned for — length is presentation.
      for (let s = 3; s < train.length; s += 3) {
        const seg = train[s];
        const rr = e.radius + 11;
        if (dist2(e.x, e.y, seg.x, seg.y) < rr * rr) {
          e.hp -= 1;
          e.flash = 0.09;
          e.trainCd = 0.3;
          burst(seg.x, seg.y, '#ffd94d', 5, 140, 3, 0.3);
          if (s >= train.length - 5) {
            const cut = train.length - s;
            train.length = s;
            const lost = Math.min(state.chainCores, cut);
            state.chainCores -= lost;
            recomputeChain();
            popup(seg.x, seg.y, 'TRAIN CUT!', '#ff4d6d', 16);
            events |= EVENT_TRAIN_CUT;
          }
          if (e.hp <= 0) killEnemy(e);
          break;
        }
      }
    }
    return events;
  }

  function stepCollisions() {
    const p = state.player;
    if (!p.alive) return 0;
    let events = 0;
    for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
      const e = state.enemies[i];
      const rr = e.radius + PLAYER.radius - 4;
      if (dist2(e.x, e.y, p.x, p.y) < rr * rr) {
        state.enemies.splice(i, 1);
        burst(e.x, e.y, '#ff4d6d', 14, 220, 4, 0.5);
        events |= damagePlayer();
        if (!p.alive) return events;
      }
    }
    for (const rock of state.rocks) {
      const rr = rock.r + PLAYER.radius - 6;
      if (dist2(rock.x, rock.y, p.x, p.y) < rr * rr) {
        const dx = p.x - rock.x;
        const dy = p.y - rock.y;
        const dist = Math.hypot(dx, dy) || 1;
        p.x = rock.x + (dx / dist) * rr;
        p.y = rock.y + (dy / dist) * rr;
        events |= damagePlayer();
        if (!p.alive) return events;
      }
    }
    if (state.comet) {
      const c = state.comet;
      if (dist2(c.x, c.y, p.x, p.y) < 30 * 30) {
        events |= damagePlayer();
      }
    }
    return events;
  }

  function stepFx(dt) {
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 1 - Math.min(1, dt * 2);
      pt.vy *= 1 - Math.min(1, dt * 2);
    }
    for (let i = state.ghosts.length - 1; i >= 0; i -= 1) {
      state.ghosts[i].life -= dt;
      if (state.ghosts[i].life <= 0) state.ghosts.splice(i, 1);
    }
    for (let i = state.popups.length - 1; i >= 0; i -= 1) {
      const pp = state.popups[i];
      pp.life -= dt;
      pp.y -= 34 * dt;
      // Round 3: a popup placed clear of the ship can end up under it a moment
      // later when the ship flies into it (cover frame: a fading +200 sat on
      // the hull). Keep the 48px clearance true every step, not just at spawn.
      const p = state.player;
      if (p && p.alive) {
        const dx = pp.x - p.x;
        const dy = pp.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 48 && d > 0.01) {
          const push = (48 - d) / d;
          pp.x += dx * push;
          pp.y += dy * push;
        } else if (d <= 0.01) {
          pp.y -= 48;
        }
        const half = Math.min(Math.ceil(pp.text.length * pp.size * 0.36) + 10, FIELD.width / 2 - 10);
        pp.x = Math.max(half, Math.min(FIELD.width - half, pp.x));
        pp.y = Math.max(104, Math.min(FIELD.height - 24, pp.y));
        // GPT-OSS 120B review (verified): the clamp above can pull a dodged
        // popup back within 48px when the player hugs an edge (top edge: the
        // straight-up push lands above y=104 and gets clamped back onto the
        // ship). Drop it instead — a missing "+50" beats unreadable text.
        if (Math.hypot(pp.x - p.x, pp.y - p.y) < 48) {
          state.popups.splice(i, 1);
          continue;
        }
      }
      if (pp.life <= 0) state.popups.splice(i, 1);
    }
    for (const d of state.dust) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 1 - Math.min(1, dt * 1.2);
      d.vy *= 1 - Math.min(1, dt * 1.2);
      if (d.x < 0) d.x += FIELD.width;
      if (d.x > FIELD.width) d.x -= FIELD.width;
      if (d.y < 0) d.y += FIELD.height;
      if (d.y > FIELD.height) d.y -= FIELD.height;
    }
    for (const rock of state.rocks) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.rot += rock.rotSpeed * dt;
      if (rock.x < -rock.r) rock.x = FIELD.width + rock.r;
      if (rock.x > FIELD.width + rock.r) rock.x = -rock.r;
      if (rock.y < -rock.r) rock.y = FIELD.height + rock.r;
      if (rock.y > FIELD.height + rock.r) rock.y = -rock.r;
    }
    for (let i = state.rings.length - 1; i >= 0; i -= 1) {
      const ring = state.rings[i];
      ring.life -= dt;
      ring.r += 460 * dt;
      if (ring.life <= 0 || ring.r >= ring.maxR) state.rings.splice(i, 1);
    }
    for (let i = state.flashes.length - 1; i >= 0; i -= 1) {
      state.flashes[i].life -= dt;
      if (state.flashes[i].life <= 0) state.flashes.splice(i, 1);
    }
    state.muzzle = Math.max(0, state.muzzle - dt * 7);
    state.shake = Math.max(0, state.shake - dt * 1.8);
  }

  function stepWaves(dt) {
    let events = 0;
    if (state.waveState === 'banner') {
      state.waveTimer -= dt;
      if (state.waveTimer <= 0) {
        state.waveState = 'active';
        state.spawnTimer = 0.2;
      }
      return events;
    }
    if (state.waveState === 'active') {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        spawnFromQueue();
        state.spawnTimer = spawnInterval();
      }
      if (!state.ringTriggered && state.wave >= WAVE.ringAtWave && state.spawnQueue.length < waveComposition(state.wave).dart * 0.5 + 4) {
        triggerRing();
        events |= EVENT_RING;
      }
      if (state.spawnQueue.length === 0 && state.enemies.length === 0) {
        const bonus = WAVE.clearBonus(state.wave);
        state.score += bonus;
        popup(FIELD.width / 2, FIELD.height / 2 - 60, `WAVE CLEAR +${bonus}`, '#7df9ff', 26);
        state.waveState = 'clear';
        state.waveTimer = WAVE.bannerSeconds;
        events |= EVENT_CLEAR;
      }
      return events;
    }
    // 'clear': pause, then the next wave's banner.
    state.waveTimer -= dt;
    if (state.waveTimer <= 0) {
      startWave(state.wave + 1);
      events |= EVENT_WAVE;
    }
    return events;
  }

  function stepSurges(dt) {
    let events = 0;
    if (state.ring) {
      state.ring.t -= dt;
      if (state.ring.state === 'warn' && state.ring.t <= 0) {
        state.ring.state = 'close';
        state.ring.t = 0.6;
        spawnRingDarts();
      } else if (state.ring.state === 'close' && state.ring.t <= 0) {
        state.ring = null;
      }
    }
    state.cometTimer -= dt;
    if (state.cometTimer <= 0 && !state.comet) {
      spawnComet();
      state.cometTimer = COMET.everySeconds;
      events |= EVENT_COMET;
    }
    if (state.comet) {
      const c = state.comet;
      c.t += dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt + Math.sin(c.t * 2.2) * 24 * dt;
      if (c.x < -90 || c.x > FIELD.width + 90) state.comet = null;
    }
    return events;
  }

  // Idle input for the title screen: the ship hovers, nothing fires.
  const IDLE_INPUT = { moveX: 0, moveY: 0, aimX: FIELD.width / 2, aimY: FIELD.height / 3, firing: false, dash: false };

  /**
   * Advance one fixed step. `attract` runs the title-screen idle: the world drifts and
   * spawns, but nothing can hurt the player and nothing is collected or scored.
   */
  function step(dt, input, attract) {
    if (state.over) return 0;
    if (state.hitstop > 0) {
      state.hitstop -= dt;
      return 0;
    }
    state.time += dt;
    let events = 0;
    events |= stepPlayer(dt, attract ? IDLE_INPUT : input);
    stepEnemies(dt, attract);
    stepBolts(dt);
    stepCores(dt, attract);
    if (!attract) {
      events |= stepTrainCombat();
      events |= stepCollisions();
    }
    events |= stepWaves(dt);
    events |= stepSurges(dt);
    stepFx(dt);
    // Extra life: one per 75,000-point crossing, at most 5 hulls.
    if (!attract && state.player.alive && state.score >= state.nextExtraLife) {
      state.nextExtraLife += EXTRA_LIFE_EVERY;
      if (state.player.lives < MAX_LIVES) {
        state.player.lives += 1;
        popup(state.player.x, state.player.y - 44, 'EXTRA HULL!', '#7df9ff', 20);
        events |= EVENT_EXTRA_LIFE;
      }
    }
    return events;
  }

  reset();

  return {
    state,
    reset,
    step,
    startWave,
    killEnemy,
    damagePlayer,
    addScore,
    chainTierFor,
  };
}
