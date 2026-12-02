// Tests for the Glowmoth Salvage world: pure-logic unit tests plus headless AI gameplay
// simulations. No DOM is touched; run with `node tests/test-world.mjs` (exit 1 on failure).
import { strict as assert } from 'node:assert';
import { createRandom } from '../game/src/random.js';
import {
  CHAIN, ENEMY, FIELD, PLAYER, STEP, chainTierFor, chainWindowFor, waveComposition, wavePalette,
} from '../game/src/config.js';
import { EVENT_CLEAR, EVENT_OVER, EVENT_HIT, createWorld } from '../game/src/world.js';
import { autopilot, simulateGame } from '../game/src/sim.js';
import { frameScore, SHOT_SEEDS } from '../game/src/shots.js';
import { stageShot } from '../game/src/shots.js';
import { SCREEN_OVER } from '../game/src/render.js';

const IDLE = { moveX: 0, moveY: 0, aimX: FIELD.width / 2, aimY: 100, firing: false, dash: false };
const FIRE_UP = { moveX: 0, moveY: 0, aimX: FIELD.width / 2, aimY: 0, firing: true, dash: false };

function fresh(seed = 7) {
  return createWorld(createRandom(seed));
}

function stepN(world, n, input = IDLE, attract = false) {
  let events = 0;
  for (let i = 0; i < n; i += 1) events |= world.step(STEP, input, attract);
  return events;
}

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// --- config ---
check('chain tiers follow the cumulative core table', () => {
  assert.equal(chainTierFor(0), 1);
  assert.equal(chainTierFor(2), 1);
  assert.equal(chainTierFor(3), 2);
  assert.equal(chainTierFor(42), 8);
  assert.equal(chainTierFor(500), 8);
  assert.equal(chainWindowFor(1), 2.6);
  assert.ok(chainWindowFor(8) >= CHAIN.minWindow);
});

check('wave composition totals 10 + 4n and unlocks kinds over time', () => {
  for (let w = 1; w <= 12; w += 1) {
    const comp = waveComposition(w);
    const total = comp.dart + comp.weaver + comp.splitter + comp.brute + comp.dread;
    assert.equal(total, 10 + 4 * w, `wave ${w}`);
  }
  assert.equal(waveComposition(1).weaver, 0);
  assert.ok(waveComposition(2).weaver > 0);
  assert.equal(waveComposition(2).splitter, 0);
  assert.ok(waveComposition(3).splitter > 0);
  assert.equal(waveComposition(3).brute, 0);
  assert.ok(waveComposition(4).brute > 0);
  assert.equal(waveComposition(5).dread, 0);
  assert.equal(waveComposition(6).dread, 1);
  assert.equal(waveComposition(8).dread, 2);
});

check('wave palette cycles six distinct lightings and repeats every 6 waves', () => {
  const seen = new Set();
  for (let w = 1; w <= 6; w += 1) seen.add(wavePalette(w).wash);
  assert.equal(seen.size, 6, 'six waves, six distinct washes');
  assert.deepEqual(wavePalette(7), wavePalette(1));
  assert.deepEqual(wavePalette(12), wavePalette(6));
  assert.notDeepEqual(wavePalette(4), wavePalette(1));
});

// --- determinism ---
check('same seed, same play: deterministic simulation', () => {
  const a = simulateGame(createRandom(99), 99, 0.9, 120);
  const b = simulateGame(createRandom(99), 99, 0.9, 120);
  assert.deepEqual(a, b);
  assert.ok(a.score > 0, 'autopilot scores');
  assert.ok(a.wave >= 2, `autopilot reaches wave 2+, got ${a.wave}`);
});

// --- waves ---
check('wave 1 starts in banner, then spawns darts only', () => {
  const world = fresh();
  assert.equal(world.state.wave, 1);
  assert.equal(world.state.waveState, 'banner');
  stepN(world, Math.ceil(2.6 / STEP));
  assert.equal(world.state.waveState, 'active');
  stepN(world, Math.ceil(3 / STEP));
  assert.ok(world.state.enemies.length > 0, 'enemies spawn');
  assert.ok(world.state.enemies.every((e) => e.kind === 'dart'), 'wave 1 is darts only');
});

check('wave clear pays 250 x wave and advances', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  s.spawnQueue = [];
  for (const e of [...s.enemies]) world.killEnemy(e, false);
  const before = s.score;
  const events = stepN(world, 1);
  assert.ok(events & EVENT_CLEAR, 'clear event fires when queue and field are empty');
  assert.equal(s.score, before + 250 * s.wave);
});

// --- combat & scoring ---
check('bolt kills a dart and pays base x chain', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  const dart = { id: 999, kind: 'dart', x: s.player.x, y: s.player.y - 120, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 1, radius: 15, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 50 };
  s.enemies.push(dart);
  // A decoy far from the bolt lane, so the wave cannot clear mid-test.
  s.enemies.push({ ...dart, id: 990, x: 120, y: 120, score: 50 });
  s.spawnQueue = [];
  const before = s.score;
  stepN(world, 30, FIRE_UP);
  assert.ok(!s.enemies.includes(dart), 'dart died to bolts');
  assert.equal(s.score, before + 50, 'kill pays 50 at chain x1');
});

check('chain multiplier grows with cores and pays multiplied kills', () => {
  const world = fresh();
  const s = world.state;
  s.chainCores = 7;
  s.chain = chainTierFor(7);
  assert.equal(s.chain, 3);
  s.chainTimer = 2;
  const brute = { id: 998, kind: 'brute', x: s.player.x, y: s.player.y - 120, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 14, radius: 34, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 500 };
  s.enemies.push(brute);
  // A decoy far from the bolt lane, so the wave cannot clear mid-test.
  s.enemies.push({ id: 989, kind: 'dart', x: 120, y: 120, vx: 0, vy: 0, angle: 0, hp: 5, maxHp: 5, radius: 15, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 50 });
  s.spawnQueue = [];
  const before = s.score;
  stepN(world, 30, FIRE_UP);
  assert.ok(!s.enemies.includes(brute), 'brute died');
  assert.equal(s.score, before + 500 * 3, 'kill pays base x chain tier');
});

check('splitter death spawns two minis', () => {
  const world = fresh();
  const s = world.state;
  const splitter = { id: 997, kind: 'splitter', x: 400, y: 300, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 3, radius: 22, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 150 };
  s.enemies.push(splitter);
  world.killEnemy(splitter);
  const minis = s.enemies.filter((e) => e.kind === 'mini');
  assert.equal(minis.length, 2);
});

check('core expires after its lifetime and chain timer lapses reset the chain', () => {
  const world = fresh();
  const s = world.state;
  s.cores.push({ x: 100, y: 100, vx: 0, vy: 0, t: 0, life: 0.05 });
  stepN(world, 10);
  assert.equal(s.cores.length, 0, 'expired core despawns');
  s.chainCores = 7;
  s.chain = 3;
  s.chainTimer = 0.05;
  stepN(world, 10);
  assert.equal(s.chain, 1, 'lapsed chain resets to x1');
});

// --- player damage ---
check('enemy hit costs a life, resets the chain, grants invulnerability', () => {
  const world = fresh();
  const s = world.state;
  s.chainCores = 12;
  s.chain = 4;
  s.train = [{ x: 1, y: 1 }, { x: 2, y: 2 }];
  const lives = s.player.lives;
  const dart = { id: 996, kind: 'dart', x: s.player.x, y: s.player.y, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 1, radius: 15, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 50 };
  s.enemies.push(dart);
  const events = stepN(world, 1);
  assert.ok(events & EVENT_HIT);
  assert.equal(s.player.lives, lives - 1);
  assert.equal(s.chain, 1);
  assert.equal(s.train.length, 0);
  assert.ok(s.player.invuln > 0);
  // A second hit during invulnerability is ignored.
  s.enemies.push({ ...dart, id: 995 });
  stepN(world, 1);
  assert.equal(s.player.lives, lives - 1);
});

check('three hits end the game', () => {
  const world = fresh();
  const s = world.state;
  for (let hit = 0; hit < 3; hit += 1) {
    s.player.invuln = 0;
    s.player.dashTime = 0;
    const events = world.damagePlayer();
    if (hit < 2) assert.ok(events & EVENT_HIT);
    else assert.ok(events & EVENT_OVER, 'third hit ends the game');
  }
  assert.equal(s.over, true);
  assert.equal(s.player.lives, 0);
});

// --- dash ---
check('dash moves fast, grants invulnerability, then cools down', () => {
  const world = fresh();
  const s = world.state;
  const x0 = s.player.x;
  const events = world.step(STEP, { ...IDLE, moveX: 1, dash: true });
  assert.ok(s.player.dashTime > 0 || s.player.dashCd > 0);
  assert.ok(s.player.dashCd > 0, 'dash starts its cooldown');
  assert.ok(s.player.invuln > 0, 'dash grants invulnerability');
  stepN(world, 12, { ...IDLE, moveX: 1 });
  assert.ok(s.player.x - x0 > 60, `dash covers ground, moved ${s.player.x - x0}`);
  void events;
  // A second dash during cooldown is ignored.
  const cd = s.player.dashCd;
  world.step(STEP, { ...IDLE, moveX: 1, dash: true });
  assert.ok(s.player.dashCd <= cd, 'no second dash during cooldown');
});

// Regression (Luna review 2 Des): dash speed was divided by the REMAINING dash time,
// so on the last step the speed exploded and the ship teleported to the wall.
check('dash covers ~dashDistance and never teleports to the wall', () => {
  const world = fresh();
  const s = world.state;
  const x0 = s.player.x;
  const y0 = s.player.y;
  world.step(STEP, { ...IDLE, moveX: 1, dash: true });
  for (let i = 0; i < 12; i += 1) {
    world.step(STEP, { ...IDLE, moveX: 1 });
    assert.ok(Number.isFinite(s.player.x) && Number.isFinite(s.player.y), 'position stays finite');
    assert.ok(Number.isFinite(s.player.vx) && Number.isFinite(s.player.vy), 'velocity stays finite');
  }
  const dx = s.player.x - x0;
  const dy = s.player.y - y0;
  assert.ok(dx > 150 && dx < 280, `dash displacement ~200px, got ${dx.toFixed(1)}`);
  assert.ok(Math.abs(dy) < 1, `dash goes straight, dy ${dy.toFixed(2)}`);
  assert.ok(s.player.x < FIELD.width - 100, 'ship is nowhere near the right wall');
});

// --- rocks & bolts ---
check('bolt dies on a rock instead of passing through', () => {
  const world = fresh();
  const s = world.state;
  s.rocks = [{ x: s.player.x, y: s.player.y - 90, vx: 0, vy: 0, r: 30, rot: 0, rotSpeed: 0 }];
  stepN(world, 12, FIRE_UP);
  assert.equal(s.bolts.length, 0, 'bolt blocked by the rock');
});

// --- train ---
check('salvage train hurts enemies and a tail bite cuts the chain', () => {
  const world = fresh();
  const s = world.state;
  s.chainCores = 12;
  s.chain = 4;
  // A long train pointing left from the player.
  s.train = [];
  for (let i = 0; i < 16; i += 1) s.train.push({ x: s.player.x - i * 6, y: s.player.y });
  const tail = s.train[s.train.length - 1];
  const dart = { id: 994, kind: 'dart', x: tail.x, y: tail.y, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 1, radius: 15, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 50 };
  s.enemies.push(dart);
  stepN(world, 1, IDLE);
  assert.ok(!s.enemies.includes(dart), 'train killed the dart');
  assert.ok(s.chainCores < 12, 'tail bite cut the chain down');
});

// --- extra life ---
check('crossing 75,000 points grants one extra hull, at most 5', () => {
  const world = fresh();
  const s = world.state;
  s.score = 74999;
  stepN(world, 1);
  assert.equal(s.player.lives, 3);
  s.score = 75000;
  stepN(world, 1);
  assert.equal(s.player.lives, 4);
  s.score = 150000;
  stepN(world, 1);
  assert.equal(s.player.lives, 5);
  s.score = 225000;
  stepN(world, 1);
  assert.equal(s.player.lives, 5, 'never above 5 hulls');
});

// --- bounds ---
check('player clamps to the field and bolts despawn outside it', () => {
  const world = fresh();
  const s = world.state;
  s.player.x = 5;
  stepN(world, 30, { ...IDLE, moveX: -1 });
  assert.ok(s.player.x >= PLAYER.radius, 'player stays inside the left edge');
  s.bolts.push({ x: -30, y: 100, vx: -100, vy: 0, life: 1 });
  stepN(world, 1);
  assert.equal(s.bolts.length, 0);
});

// --- attract mode ---
check('title attract mode never hurts the player or scores', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, 60 * 20, null, true);
  assert.equal(s.player.lives, 3);
  assert.equal(s.score, 0);
  assert.equal(s.over, false);
});

// --- simulations ---
check('skilled autopilot survives and scores; hurried pilot loses the run', () => {
  const good = simulateGame(createRandom(5), 5, 0.9, 180);
  assert.ok(good.score > 1000, `skilled run scores, got ${good.score}`);
  assert.ok(good.wave >= 3, `skilled run reaches wave 3+, got ${good.wave}`);
  assert.ok(good.peakEnemies >= 10, `arena gets crowded, peak ${good.peakEnemies}`);
  assert.ok(good.peakParticles > 0, 'explosions produce particles');
  const bad = simulateGame(createRandom(4242), 4242, 0.25, 600);
  assert.ok(bad.over, 'hurried pilot eventually loses');
  assert.ok(bad.seconds < 600, 'hurried run ends before the cap');
});

check('autopilot never stalls: five seeds all finish without errors', () => {
  for (const seed of [11, 22, 33, 44, 55]) {
    const r = simulateGame(createRandom(seed), seed, 0.9, 120);
    assert.ok(Number.isFinite(r.score) && r.frames > 0, `seed ${seed} plays`);
  }
});

// --- rework: popup de-overlap (panel verdict, both panels) ---
check('a dodged popup that clamps back onto the ship is dropped, not kept (round 3)', () => {
  // GPT-OSS 120B review (verified): near the top edge the straight-up dodge
  // lands above y=104 and the clamp pulls the popup back onto the ship.
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  s.player.x = 640;
  s.player.y = 130;
  s.popups.push({ x: 640, y: 130, text: '+50', color: '#ffd94d', size: 18, life: 1.0 });
  stepN(world, 1);
  for (const pp of s.popups) {
    const d = Math.hypot(pp.x - s.player.x, pp.y - s.player.y);
    assert.ok(d >= 44, `popup ${pp.text} is ${d.toFixed(1)}px from the top-edge ship after the dodge (>=44)`);
  }
});

check('popups keep clear of the ship while the ship moves into them (round 3)', () => {
  // Spawn-time clearance is not enough: the ship flies into a live popup a
  // moment later (cover frame: a fading +200 sat on the hull). The per-step
  // dodge must hold the 48px clearance at all times.
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  world.addScore(200, s.player.x, s.player.y - 60);
  assert.ok(s.popups.length >= 1, 'popup recorded');
  // Teleport the ship onto the popup, then step: the popup must be pushed out.
  s.player.x = s.popups[0].x;
  s.player.y = s.popups[0].y;
  stepN(world, 3);
  for (const pp of s.popups) {
    const d = Math.hypot(pp.x - s.player.x, pp.y - s.player.y);
    assert.ok(d >= 44, `popup ${pp.text} is ${d.toFixed(1)}px from the ship after the dodge (>=44)`);
    assert.ok(pp.y >= 104, `dodged popup stays below the HUD band, y=${pp.y}`);
  }
});

check('popups never stack on the ship or on each other', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  // Flood the exact ship position with popups, as a multi-kill frame does.
  for (let i = 0; i < 6; i += 1) world.addScore(50, s.player.x, s.player.y - 20);
  assert.ok(s.popups.length >= 6, 'popups recorded');
  for (const pp of s.popups) {
    const d = Math.hypot(pp.x - s.player.x, pp.y - s.player.y);
    assert.ok(d >= 44, `popup ${pp.text} is ${d.toFixed(1)}px from the ship (>=44)`);
  }
  for (let i = 0; i < s.popups.length; i += 1) {
    for (let j = i + 1; j < s.popups.length; j += 1) {
      const a = s.popups[i];
      const b = s.popups[j];
      const overlap = Math.abs(a.x - b.x) < 96 && Math.abs(a.y - b.y) < 20;
      assert.ok(!overlap, `popups ${i}/${j} overlap at (${a.x},${a.y}) vs (${b.x},${b.y})`);
    }
  }
});

// --- rework: shockwave rings + muzzle + aim state ---
check('brute kill spawns a shockwave ring that expands and fades', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  const brute = { id: 991, kind: 'brute', x: 640, y: 360, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 14, radius: 34, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 500 };
  s.enemies.push(brute);
  world.killEnemy(brute);
  assert.equal(s.rings.length, 1, 'one ring spawned');
  const r0 = s.rings[0].r;
  stepN(world, 10);
  assert.ok(s.rings.length === 1 && s.rings[0].r > r0, 'ring expands');
  stepN(world, 60);
  assert.equal(s.rings.length, 0, 'ring fades away');
});

check('firing sets muzzle flash and records the aim point', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  stepN(world, 1, { ...FIRE_UP, aimX: 900, aimY: 200 });
  assert.ok(s.muzzle > 0.8 && s.muzzle <= 1, `muzzle flash lit on the firing step, got ${s.muzzle}`);
  assert.equal(s.aimX, 900);
  assert.equal(s.aimY, 200);
  assert.ok(s.bolts.length >= 1, 'a harpoon bolt left the ship');
  stepN(world, 30, IDLE);
  assert.equal(s.muzzle, 0, 'muzzle flash decays');
});

// --- rework: staged shots must never be a game-over frame ---
// --- rework: popup guard at the top edge + reset clearing muzzle/aim (Luna review) ---
check('popups stay clear of the ship even when the player hugs the top edge', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  s.player.x = 640;
  s.player.y = 90;
  for (let i = 0; i < 4; i += 1) world.addScore(50, 640, 80);
  assert.ok(s.popups.length >= 1, 'at least one popup survived');
  for (const pp of s.popups) {
    const d = Math.hypot(pp.x - s.player.x, pp.y - s.player.y);
    assert.ok(d >= 44, `popup ${pp.text} is ${d.toFixed(1)}px from the top-edge ship (>=44)`);
    assert.ok(pp.y >= 104, `popup stays below the HUD band, y=${pp.y}`);
  }
});

check('a kill at the very top edge never puts a popup inside the HUD band', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  s.player.x = 640;
  s.player.y = 400;
  // Flood the top edge (y=20) so the stacking loop wraps: every popup must land
  // at y >= 104 (below the HUD) and inside the field.
  for (let i = 0; i < 8; i += 1) world.addScore(50, 640, 20);
  assert.ok(s.popups.length >= 1, 'at least one popup survived');
  for (const pp of s.popups) {
    assert.ok(pp.y >= 104 && pp.y <= FIELD.height - 24, `popup y=${pp.y} inside the field, below the HUD`);
    assert.ok(pp.x >= 60 && pp.x <= FIELD.width - 60, `popup x=${pp.x} inside the field`);
  }
});

check('reset clears muzzle flash and restores the default aim', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  stepN(world, 1, { ...FIRE_UP, aimX: 900, aimY: 200 });
  assert.ok(s.muzzle > 0, 'muzzle lit before reset');
  world.reset();
  assert.equal(s.muzzle, 0, 'muzzle cleared by reset');
  assert.equal(s.aimX, 640, 'aimX back to default');
  assert.equal(s.aimY, 240, 'aimY back to default');
  assert.equal(s.rings.length, 0, 'rings cleared by reset');
});

check('cover/play/surge staging never returns a game-over frame', () => {
  for (const seed of [1337, 7, 99, 5, 42]) {
    for (const name of ['cover', 'play', 'surge']) {
      const world = createWorld(createRandom(seed));
      const scene = stageShot(name, world);
      assert.notEqual(scene.screen, SCREEN_OVER, `${name} seed ${seed} staged game-over`);
      assert.ok(world.state.player.alive, `${name} seed ${seed} staged a dead player`);
      assert.ok(world.state.enemies.length >= 4, `${name} seed ${seed} staged a near-empty frame`);
    }
  }
});

check('frame score prefers a centred dense fight over an edge popup pile', () => {
  function fakeFrame({ px, py, enemies, popups }) {
    return {
      player: { x: px, y: py },
      enemies: enemies.map(([x, y]) => ({ x, y })),
      particles: [],
      popups: popups.map(([x, y]) => ({ x, y })),
      cores: [],
      rocks: [],
      chain: 2,
      wave: 3,
      comet: null,
      ring: null,
    };
  }
  const centred = fakeFrame({
    px: 640, py: 360,
    enemies: [[300, 200], [900, 200], [300, 500], [900, 500], [640, 300]],
    popups: [[500, 300]],
  });
  const edgePile = fakeFrame({
    px: 120, py: 100,
    enemies: [[150, 120], [200, 150], [180, 200]],
    popups: [[120, 90], [125, 92], [118, 88], [122, 95], [121, 91], [119, 93]],
  });
  assert.ok(frameScore(centred) > frameScore(edgePile), `centred dense ${frameScore(centred)} should beat edge pile ${frameScore(edgePile)}`);
});

// --- rework ronde 2: comet popup tunggal, dreadnought, rock re-scatter, SS4 ---
check('comet death shows ONE popup (COMET +N) and never a bare duplicated +N', () => {
  const world = fresh();
  const s = world.state;
  stepN(world, Math.ceil(2.6 / STEP));
  s.chainCores = 12;
  s.chain = 4;
  s.chainTimer = 2;
  s.comet = { x: 640, y: 200, vx: 0, vy: 0, hp: 1, t: 0 };
  s.bolts.push({ x: 640, y: 200, vx: 0, vy: 0, life: 1 });
  s.rocks = []; // keep the bolt off the rocks so it must reach the comet
  stepN(world, 1);
  assert.equal(s.comet, null, 'comet died to the bolt');
  const cometPopups = s.popups.filter((pp) => pp.text.startsWith('COMET +'));
  assert.equal(cometPopups.length, 1, 'exactly one COMET popup');
  assert.equal(cometPopups[0].text, 'COMET +10000', '2500 base x chain x4 = 10000');
  assert.ok(!s.popups.some((pp) => pp.text === '+10000'), 'no bare duplicated +10000 popup');
  assert.ok(s.rings.length >= 2, 'comet death fires two shockwave rings');
  assert.ok(s.flashes.length >= 1, 'comet death fires a light bloom');
});

check('a comet killed at the frame edge never lets its popup run off-screen', () => {
  // Full-res scan of the 3-surge shot caught "COMET +750" cut off mid-text at
  // the right edge: the old fixed 60px margin is narrower than the pill of a
  // 12-char popup. The pill half-width is estimated the same way as world.js.
  for (const edgeX of [1270, 10]) {
    const world = fresh();
    const s = world.state;
    stepN(world, Math.ceil(2.6 / STEP));
    s.chainCores = 12;
    s.chain = 4;
    s.chainTimer = 2;
    s.comet = { x: edgeX, y: 360, vx: 0, vy: 0, hp: 1, t: 0 };
    s.bolts.push({ x: edgeX, y: 360, vx: 0, vy: 0, life: 1 });
    s.rocks = [];
    stepN(world, 1);
    const pp = s.popups.find((q) => q.text.startsWith('COMET +'));
    assert.ok(pp, `COMET popup exists at edge x=${edgeX}`);
    const half = Math.ceil(pp.text.length * pp.size * 0.36) + 10;
    assert.ok(pp.x - half >= 0 && pp.x + half <= 1280, `popup pill fully in-frame at edge x=${edgeX}, got x=${pp.x} half=${half}`);
  }
});

check('dreadnought death is the biggest spectacle: two rings, a flash, a huge burst', () => {
  const world = fresh();
  const s = world.state;
  const dread = { id: 993, kind: 'dread', x: 640, y: 360, vx: 0, vy: 0, angle: 0, hp: 1, maxHp: 26, radius: 52, speed: 0, t: 0, flash: 0, trainCd: 0, swaySeed: 0, score: 1500 };
  s.enemies.push(dread);
  world.killEnemy(dread);
  assert.equal(s.rings.length, 2, 'two shockwave rings');
  assert.equal(s.flashes.length, 1, 'one light bloom');
  assert.ok(s.particles.length > 100, `huge particle burst, got ${s.particles.length}`);
});

check('rocks re-scatter on every wave after the first, keeping clear of the player', () => {
  const world = fresh();
  const s = world.state;
  const before = s.rocks.map((r) => [r.x, r.y]);
  world.startWave(2);
  assert.equal(s.rocks.length, 3, 'still three rocks');
  const moved = s.rocks.some((r, i) => Math.abs(r.x - before[i][0]) > 1 || Math.abs(r.y - before[i][1]) > 1);
  assert.ok(moved, 'at least one rock moved to a new spot');
  // Half the rocks move per wave, alternating by (index + wave) parity, so the
  // layout changes every wave without the whole arena jumping at once.
  const movedIdx = s.rocks.map((r, i) => (Math.abs(r.x - before[i][0]) > 1 || Math.abs(r.y - before[i][1]) > 1 ? i : -1)).filter((i) => i >= 0);
  assert.ok(movedIdx.length >= 1 && movedIdx.length <= 2, `half the rocks move, got ${movedIdx.length}`);
  for (const [i, r] of s.rocks.entries()) {
    const d = Math.hypot(r.x - s.player.x, r.y - s.player.y);
    const movedRock = movedIdx.includes(i);
    // Moved rocks keep the new 280px clearance; unmoved rocks keep the reset
    // layout's 200px clearance (they were never re-placed this wave).
    assert.ok(d >= (movedRock ? 280 : 200), `rock ${i} keeps ${movedRock ? 280 : 200}px clear of the player, got ${d.toFixed(1)}`);
  }
  // Wave 3 moves the OTHER half, so over two waves every rock has moved.
  const before2 = s.rocks.map((r) => [r.x, r.y]);
  world.startWave(3);
  const moved2 = s.rocks.map((r, i) => (Math.abs(r.x - before2[i][0]) > 1 || Math.abs(r.y - before2[i][1]) > 1 ? i : -1)).filter((i) => i >= 0);
  assert.ok(moved2.length >= 1, 'wave 3 moves the other half');
  assert.ok(moved2.every((i) => !movedIdx.includes(i)), 'wave 3 moves a different half than wave 2');
});

check('SS4 stages a real GAME OVER screen with final score + stats (round 3)', () => {
  // Both panels: deleting the game-over screen broke Criterion #1. The over
  // scene plays a real run to its death (seed 17 / skill 0.9 staged path:
  // wave 8, 80,255 — round 4 raised the pilot skill from 0.7 so the final
  // score clears the cover frame's mid-run score; see the pins below).
  for (const seed of [17, 54, 4242, 7, 99]) {
    const world = createWorld(createRandom(seed));
    const scene = stageShot('over', world);
    const s = world.state;
    assert.equal(scene.screen, SCREEN_OVER, `over seed ${seed} staged ${scene.screen}, not game-over`);
    assert.ok(s.over, `over seed ${seed} staged a live run`);
    assert.ok(!s.player.alive, `over seed ${seed} staged a live player`);
    assert.ok(s.score > 10000, `over seed ${seed} final score ${s.score} is a real run's score`);
    assert.ok(s.wave >= 4, `over seed ${seed} died on wave ${s.wave}, too early to show a run`);
    assert.ok(s.maxChain >= 3, `over seed ${seed} max chain x${s.maxChain}`);
    assert.ok(s.kills >= 100, `over seed ${seed} kills ${s.kills}`);
    assert.ok(s.particles.length >= 40, `over seed ${seed} death frame carries ${s.particles.length} particles — the blurred backdrop must be a real battle, not an empty field`);
  }
  // The pinned shot seed shows the exact stats the panel asked for (staged
  // path values, probed 3 Dec — the staged run re-seeds on reset, so its
  // numbers differ from the raw simulateGame probe).
  const world = createWorld(createRandom(17));
  stageShot('over', world);
  assert.equal(world.state.score, 80255, 'seed 17 final score is the probed 80,255');
  assert.equal(world.state.wave, 8, 'seed 17 died on wave 8');
  assert.equal(world.state.maxChain, 6, 'seed 17 max chain x6');
  assert.equal(world.state.kills, 306, 'seed 17 drones down is the probed 306');
  // Round 4 consistency (AI Studio): the GAME OVER final must not contradict
  // the cover frame — round 3 billed a 25,535 wave-5 final as NEW BEST under
  // a cover already showing 52,585 on wave 6. The completed run's final score
  // and wave must sit at or above the cover's mid-run frame.
  const coverWorld = createWorld(createRandom(54));
  stageShot('cover', coverWorld);
  assert.ok(world.state.score > coverWorld.state.score,
    `over final ${world.state.score} must exceed the cover frame's ${coverWorld.state.score}`);
  assert.ok(world.state.wave >= coverWorld.state.wave,
    `over wave ${world.state.wave} must reach the cover frame's wave ${coverWorld.state.wave}`);
});

check('frame score prefers a climax frame (rings + bloom) over the same quiet frame', () => {
  const base = {
    player: { x: 640, y: 360 },
    enemies: [
      { x: 300, y: 200, kind: 'dart' }, { x: 900, y: 200, kind: 'dart' },
      { x: 300, y: 500, kind: 'weaver' }, { x: 900, y: 500, kind: 'dart' },
      { x: 640, y: 300, kind: 'splitter' },
    ],
    particles: new Array(60).fill(0).map((_, i) => ({ x: 200 + i * 10, y: 200 })),
    popups: [{ x: 500, y: 300 }],
    cores: [],
    rocks: [],
    chain: 4,
    wave: 5,
    comet: null,
    ring: null,
    rings: [],
    flashes: [],
  };
  const climax = { ...base, rings: [{ x: 640, y: 360 }], flashes: [{ x: 640, y: 360 }] };
  assert.ok(frameScore(climax) > frameScore(base), `climax ${frameScore(climax)} should beat quiet ${frameScore(base)}`);
  const withDread = { ...base, enemies: [...base.enemies, { x: 640, y: 200, kind: 'dread' }] };
  assert.ok(frameScore(withDread) > frameScore(base), 'a dreadnought on screen raises the frame score');
});

check('frame score penalises popup pile-ups (round 3)', () => {
  const base = {
    player: { x: 640, y: 360 },
    enemies: [{ x: 300, y: 200, kind: 'dart' }, { x: 900, y: 500, kind: 'dart' }],
    particles: [], popups: [{ x: 400, y: 300 }, { x: 800, y: 300 }],
    cores: [], rocks: [], chain: 2, wave: 3, comet: null, ring: null, rings: [], flashes: [], train: [],
  };
  const pile = { ...base, popups: [{ x: 400, y: 300 }, { x: 420, y: 310 }] };
  assert.ok(frameScore(pile) < frameScore(base), `piled popups ${frameScore(pile)} should score below spread popups ${frameScore(base)}`);
});

check('frame score penalises a popup crowding the ship and a flash on the ship (round 3)', () => {
  const base = {
    player: { x: 640, y: 360 },
    enemies: [{ x: 300, y: 200, kind: 'dart' }, { x: 900, y: 500, kind: 'dart' }],
    particles: [], popups: [{ x: 500, y: 300 }],
    cores: [], rocks: [], chain: 2, wave: 3, comet: null, ring: null, rings: [], flashes: [], train: [],
  };
  const crowded = { ...base, popups: [{ x: 650, y: 360 }] };
  assert.ok(frameScore(crowded) < frameScore(base), `popup on the ship ${frameScore(crowded)} should score below a clear popup ${frameScore(base)}`);
  const farFlash = { ...base, flashes: [{ x: 200, y: 200 }] };
  const onShipFlash = { ...base, flashes: [{ x: 640, y: 360 }] };
  assert.ok(frameScore(onShipFlash) < frameScore(farFlash), `flash on the ship ${frameScore(onShipFlash)} should score below a flash elsewhere ${frameScore(farFlash)}`);
});

check('frame score penalises the salvage train crossing the footer hints (round 3)', () => {
  const base = {
    player: { x: 640, y: 360 },
    enemies: [{ x: 300, y: 200, kind: 'dart' }, { x: 900, y: 500, kind: 'dart' }],
    particles: [], popups: [],
    cores: [], rocks: [], chain: 2, wave: 3, comet: null, ring: null, rings: [], flashes: [],
    train: [{ x: 300, y: 300 }, { x: 320, y: 320 }],
  };
  const crossing = { ...base, train: [{ x: 100, y: 700 }, { x: 200, y: 705 }, { x: 300, y: 700 }] };
  assert.ok(frameScore(crossing) < frameScore(base), `train over the footer ${frameScore(crossing)} should score below a clear train ${frameScore(base)}`);
});

check('frame score penalises popups crossing the CHAIN banner band and the ring label (round 3)', () => {
  const base = {
    player: { x: 640, y: 360 },
    enemies: [{ x: 300, y: 200, kind: 'dart' }, { x: 900, y: 500, kind: 'dart' }],
    particles: [], popups: [{ x: 500, y: 300 }],
    cores: [], rocks: [], chain: 4, wave: 3, comet: null, ring: null, rings: [], flashes: [], train: [],
  };
  const onBanner = { ...base, popups: [{ x: 640, y: 110 }] };
  assert.ok(frameScore(onBanner) < frameScore(base), `popup on the CHAIN banner ${frameScore(onBanner)} should score below a clear popup ${frameScore(base)}`);
  const withRing = { ...base, ring: { cx: 640, cy: 360, r: 300, state: 'active' } };
  const onLabel = { ...withRing, popups: [{ x: 640, y: 60 }] };
  assert.ok(frameScore(onLabel) < frameScore(withRing), `popup on the ring label ${frameScore(onLabel)} should score below a clear popup ${frameScore(withRing)}`);
});

check('cover seed stages the comet-kill climax (shockwave + bloom + COMET popup)', () => {
  // Seed 54 (re-probed after the rock re-scatter retune changed the stream;
  // old seed 99 no longer stages a comet kill): Wave 6, chain x5, dread +
  // brute on screen, frameScore 835.5 — the strongest climax frame found.
  const world = createWorld(createRandom(54));
  const scene = stageShot('cover', world);
  const s = world.state;
  assert.notEqual(scene.screen, SCREEN_OVER, 'cover is live gameplay');
  assert.ok(s.rings.length > 0 || s.flashes.length > 0, 'an explosion is in flight in the cover frame');
  assert.ok(s.popups.some((pp) => pp.text.startsWith('COMET +')), 'the COMET +10000 popup is visible');
  assert.ok(!s.popups.some((pp) => pp.text === '+10000'), 'no bare duplicated +10000');
  assert.ok(s.chain >= 3, `cover chain is hot (x${s.chain})`);
});

check('every staged GAMEPLAY shot is dense in all four quadrants (>=3 non-ground objects)', () => {
  // 'over' is excluded: it is the GAME OVER typography panel over a blurred
  // battle backdrop, not a gameplay frame — its backdrop density is asserted
  // in the SS4 test above (death frame carries 100+ particles).
  for (const [name, seed] of Object.entries(SHOT_SEEDS)) {
    if (name === 'over') continue;
    const world = createWorld(createRandom(seed));
    stageShot(name, world);
    const s = world.state;
    const quad = [0, 0, 0, 0];
    const countIn = (x, y) => { quad[(x >= 640 ? 1 : 0) + (y >= 360 ? 2 : 0)] += 1; };
    for (const e of s.enemies) countIn(e.x, e.y);
    for (const c of s.cores) countIn(c.x, c.y);
    for (const p of s.particles) countIn(p.x, p.y);
    for (const r of s.rocks) countIn(r.x, r.y);
    assert.ok(Math.min(...quad) >= 3, `${name} (seed ${seed}) thinnest quadrant has ${Math.min(...quad)}, quad ${JSON.stringify(quad)}`);
  }
});

console.log(`\n${passed} tests passed, 0 failed`);
