// Tests for the Glowmoth Salvage world: pure-logic unit tests plus headless AI gameplay
// simulations. No DOM is touched; run with `node tests/test-world.mjs` (exit 1 on failure).
import { strict as assert } from 'node:assert';
import { createRandom } from '../game/src/random.js';
import {
  CHAIN, ENEMY, FIELD, PLAYER, STEP, chainTierFor, chainWindowFor, waveComposition,
} from '../game/src/config.js';
import { EVENT_CLEAR, EVENT_OVER, EVENT_HIT, createWorld } from '../game/src/world.js';
import { autopilot, simulateGame } from '../game/src/sim.js';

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
  for (let w = 1; w <= 8; w += 1) {
    const comp = waveComposition(w);
    const total = comp.dart + comp.weaver + comp.splitter + comp.brute;
    assert.equal(total, 10 + 4 * w, `wave ${w}`);
  }
  assert.equal(waveComposition(1).weaver, 0);
  assert.ok(waveComposition(2).weaver > 0);
  assert.equal(waveComposition(2).splitter, 0);
  assert.ok(waveComposition(3).splitter > 0);
  assert.equal(waveComposition(3).brute, 0);
  assert.ok(waveComposition(4).brute > 0);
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

console.log(`\n${passed} tests passed, 0 failed`);
