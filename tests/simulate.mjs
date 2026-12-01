// Headless AI gameplay simulation: plays whole games with the autopilot and prints the
// measured results (score, wave, survival, kills, chain, peak density). Run with
// `node tests/simulate.mjs [seeds] [skill] [maxSeconds]`. No DOM is touched.
import { createRandom } from '../game/src/random.js';
import { simulateGame } from '../game/src/sim.js';

const seeds = (process.argv[2] || '1,2,3,4,5').split(',').map(Number);
const skill = Number(process.argv[3] || '0.9');
const maxSeconds = Number(process.argv[4] || '180');

console.log('seed skill score wave secs kills cores maxChain over livesLeft peakEnemies peakParticles frames');
for (const seed of seeds) {
  const r = simulateGame(createRandom(seed), seed, skill, maxSeconds);
  console.log(
    `${r.seed} ${r.skill} ${r.score} ${r.wave} ${r.seconds} ${r.kills} ${r.cores} x${r.maxChain} ${r.over} ${r.livesLeft} ${r.peakEnemies} ${r.peakParticles} ${r.frames}`,
  );
}
