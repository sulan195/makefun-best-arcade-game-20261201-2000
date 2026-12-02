// Everything the eye sees: pre-rendered glow sprites, a layered nebula, the reactive dust,
// the HUD (score top-centre, hulls top-left, wave top-right, chain meter under the score)
// and the title / pause / game-over screens. Drawing only reads world state; it never
// changes it, so a screenshot is a faithful frame of the real game.

import { CHAIN, FIELD, FONT, FONT_DISPLAY, PALETTE } from './config.js';
import { EVENT_OVER } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** A sprite drawn once to its own canvas, then blitted (fast, and glow stays crisp). */
function sprite(size, draw) {
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  draw(g, size);
  return c;
}

function glowCircle(g, r, inner, outer) {
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
}

function outline(g, color, width) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.stroke();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let dpr = 1;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = FIELD.width * dpr;
    canvas.height = FIELD.height * dpr;
  }
  resize();
  window.addEventListener('resize', resize);

  // ---- background: one painted nebula + two parallax star layers ----
  const bg = makeCanvas(FIELD.width, FIELD.height);
  {
    const g = bg.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, FIELD.height);
    sky.addColorStop(0, '#0a0d1f');
    sky.addColorStop(0.55, '#141a3d');
    sky.addColorStop(1, '#0a0d1f');
    g.fillStyle = sky;
    g.fillRect(0, 0, FIELD.width, FIELD.height);
    const blob = (x, y, r, color) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    blob(220, 150, 320, 'rgba(61,26,77,0.55)');
    blob(1050, 120, 280, 'rgba(13,47,61,0.55)');
    blob(640, 620, 380, 'rgba(46,20,80,0.45)');
    blob(980, 560, 220, 'rgba(120,40,60,0.28)');
    // Warm amber + magenta fog banks: the nebula reads as junk-field dusk, not flat blue.
    blob(700, 170, 260, 'rgba(150,90,20,0.30)');
    blob(300, 540, 260, 'rgba(120,30,90,0.30)');
  }
  // Drifting wreck silhouettes: dark hull fragments of dead ships, mid-ground parallax.
  const wrecks = [];
  {
    let seed = 987654;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 9; i += 1) {
      const pts = [];
      const n = 6 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k += 1) {
        const a = (k / n) * Math.PI * 2;
        const r = 26 + rnd() * 46;
        pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.62]);
      }
      wrecks.push({ x: rnd() * FIELD.width, y: 170 + rnd() * (FIELD.height - 190), rot: rnd() * Math.PI * 2, pts });
    }
  }
  // Slow fog banks: two extra translucent layers that drift against the player.
  const fogs = [
    { x: 340, y: 200, r: 300, color: 'rgba(185,127,46,0.10)' },
    { x: 940, y: 520, r: 320, color: 'rgba(29,95,110,0.12)' },
    { x: 640, y: 380, r: 260, color: 'rgba(120,40,90,0.08)' },
  ];
  const starsFar = [];
  const starsNear = [];
  {
    let seed = 1234567;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 140; i += 1) {
      starsFar.push({ x: rnd() * FIELD.width, y: rnd() * FIELD.height, r: rnd() * 1.1 + 0.4, a: rnd() * 0.5 + 0.3 });
    }
    for (let i = 0; i < 80; i += 1) {
      starsNear.push({ x: rnd() * FIELD.width, y: rnd() * FIELD.height, r: rnd() * 1.6 + 0.7, a: rnd() * 0.6 + 0.4 });
    }
  }

  // ---- sprites (all drawn pointing +X so rotation matches the heading) ----
  // The ship is a lantern-moth, not an arrow: swept forewings + smaller hindwings on
  // both sides, curved antennae ahead of the nose, and a warm lantern core glowing
  // against the cyan wings — the silhouette must read as "moth" in half a second.
  const shipSprite = sprite(96, (g) => {
    g.lineJoin = 'round';
    // Forewings (upper + lower): big swept triangles with a scalloped trailing edge.
    for (const s of [-1, 1]) {
      g.fillStyle = '#1b6f7a';
      g.strokeStyle = '#7df9ff';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(20, 0);
      g.lineTo(4, s * 36);
      g.lineTo(-20, s * 30);
      g.lineTo(-14, s * 14);
      g.lineTo(-24, s * 6);
      g.closePath();
      g.fill();
      g.stroke();
      // Dark veins: chitin texture that survives downsampling as wing structure.
      g.strokeStyle = 'rgba(6,32,40,0.7)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(12, s * 6);
      g.lineTo(-8, s * 28);
      g.moveTo(16, s * 2);
      g.lineTo(-12, s * 16);
      g.stroke();
      g.strokeStyle = '#7df9ff';
      g.lineWidth = 2.5;
      // Hindwing: smaller, tucked behind the forewing.
      g.fillStyle = '#155a66';
      g.beginPath();
      g.moveTo(-6, 0);
      g.lineTo(-16, s * 26);
      g.lineTo(-30, s * 20);
      g.lineTo(-22, s * 6);
      g.closePath();
      g.fill();
      g.stroke();
    }
    // Slender body with a BLUNT head (Carbon review: a pointed nose + diagonal leading
    // edges collapse into a fighter delta at thumbnail scale) and a tail cleft.
    g.fillStyle = '#0e2f3d';
    g.strokeStyle = '#062028';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(28, -6);
    g.lineTo(28, 6);
    g.lineTo(8, 7);
    g.lineTo(-22, 5);
    g.lineTo(-16, 2);
    g.lineTo(-20, 0);
    g.lineTo(-16, -2);
    g.lineTo(-22, -5);
    g.lineTo(8, -7);
    g.closePath();
    g.fill();
    g.stroke();
    // Antennae: two curved feelers ahead of the nose, tipped with glowing dots.
    g.strokeStyle = '#bff6ff';
    g.lineWidth = 2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(30, s * 2);
      g.quadraticCurveTo(40, s * 8, 44, s * 14);
      g.stroke();
      g.fillStyle = '#eaffff';
      g.beginPath();
      g.arc(44, s * 14, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    // Lantern core: warm amber glow in the middle of the cyan wings.
    g.shadowColor = '#ffd94d';
    g.shadowBlur = 14;
    glowCircle(g, 13, 'rgba(255,217,77,0.95)', 'rgba(255,217,77,0)');
    g.shadowBlur = 0;
    g.fillStyle = '#fff3b0';
    g.beginPath();
    g.arc(4, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8a6d1f';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(4, 0, 10, 0, Math.PI * 2);
    g.stroke();
  });
  // Dart: a sleek arrow with twin swept tail fins — the fast chaser. The fins and the
  // white-hot nose are what set it apart from every other red shape in the field.
  const dartSprite = sprite(72, (g) => {
    g.shadowColor = '#ff4d6d';
    g.shadowBlur = 12;
    g.fillStyle = '#ff4d6d';
    g.strokeStyle = '#4d0a18';
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(28, 0);
    g.lineTo(-6, -14);
    g.lineTo(-22, -24);
    g.lineTo(-16, -6);
    g.lineTo(-20, 0);
    g.lineTo(-16, 6);
    g.lineTo(-22, 24);
    g.lineTo(-6, 14);
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(28, 0);
    g.lineTo(10, -5);
    g.lineTo(10, 5);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffd7de';
    g.beginPath();
    g.arc(2, 0, 4, 0, Math.PI * 2);
    g.fill();
  });
  // Weaver: a six-petal ember flower — round and soft, never pointed like the dart.
  const weaverSprite = sprite(80, (g) => {
    g.shadowColor = '#ff8c42';
    g.shadowBlur = 12;
    g.fillStyle = '#ff8c42';
    g.strokeStyle = '#4d2200';
    g.lineWidth = 3;
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      g.beginPath();
      g.ellipse(Math.cos(a) * 15, Math.sin(a) * 15, 11, 7, a, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.shadowBlur = 0;
    g.fillStyle = '#ffe1c2';
    g.beginPath();
    g.arc(0, 0, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#4d2200';
    g.beginPath();
    g.arc(0, 0, 3.5, 0, Math.PI * 2);
    g.fill();
  });
  // Splitter: a spiky purple mine — the only enemy with spikes, so a split is telegraphed.
  const splitterSprite = sprite(104, (g) => {
    g.shadowColor = '#c86bff';
    g.shadowBlur = 14;
    g.fillStyle = '#c86bff';
    g.strokeStyle = '#2a0a4d';
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const ax = Math.cos(a) * 34;
      const ay = Math.sin(a) * 34;
      const bx = Math.cos(a + Math.PI / 8) * 20;
      const by = Math.sin(a + Math.PI / 8) * 20;
      if (i === 0) g.moveTo(ax, ay);
      else g.lineTo(ax, ay);
      g.lineTo(bx, by);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#2a0a4d';
    g.beginPath();
    g.arc(0, 0, 16, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#efe0ff';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(10, 0);
    g.moveTo(0, -10);
    g.lineTo(0, 10);
    g.stroke();
    g.fillStyle = '#efe0ff';
    g.beginPath();
    g.arc(0, 0, 5, 0, Math.PI * 2);
    g.fill();
  });
  // Mini: a small magenta diamond with a comet tail — the only tiny enemy.
  const miniSprite = sprite(48, (g) => {
    g.shadowColor = '#ff5ce1';
    g.shadowBlur = 10;
    g.fillStyle = '#ff5ce1';
    g.strokeStyle = '#4d0a44';
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(14, 0);
    g.lineTo(0, -14);
    g.lineTo(-14, 0);
    g.lineTo(0, 14);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, 0, 3, 0, Math.PI * 2);
    g.fill();
  });
  // Brute: a huge jagged star with armoured plates and one glaring eye — by far the
  // biggest silhouette in the field, so it can never be mistaken for a dart.
  const bruteSprite = sprite(160, (g) => {
    g.shadowColor = '#ff2e4d';
    g.shadowBlur = 16;
    g.fillStyle = '#a31328';
    g.strokeStyle = '#3d050f';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const r = i % 2 === 0 ? 58 : 42;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    // Armoured plates: darker arcs between the spikes.
    g.strokeStyle = 'rgba(61,5,15,0.85)';
    g.lineWidth = 6;
    for (let i = 0; i < 6; i += 1) {
      const a0 = (i / 6) * Math.PI * 2 + 0.18;
      g.beginPath();
      g.arc(0, 0, 46, a0, a0 + 0.7);
      g.stroke();
    }
    g.fillStyle = '#ff2e4d';
    g.beginPath();
    g.arc(0, 0, 34, 0, Math.PI * 2);
    g.fill();
    // One glaring eye: pale ring, dark pupil, white glint.
    g.fillStyle = '#ffd7de';
    g.beginPath();
    g.arc(0, 0, 15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3d050f';
    g.beginPath();
    g.arc(2, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(4, -3, 2.5, 0, Math.PI * 2);
    g.fill();
  });
  const coreSprite = sprite(48, (g) => {
    glowCircle(g, 20, 'rgba(255,217,77,0.95)', 'rgba(255,217,77,0)');
    g.fillStyle = '#fff3b0';
    g.beginPath();
    g.arc(0, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffd94d';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -13);
    g.lineTo(0, 13);
    g.moveTo(-13, 0);
    g.lineTo(13, 0);
    g.stroke();
  });
  // Harpoon bolt: a barbed head on a glowing shaft — the shot must read as a harpoon,
  // so the head is drawn bright and the renderer adds a neon trail behind it.
  const boltSprite = sprite(56, (g) => {
    g.lineJoin = 'round';
    g.shadowColor = '#ffe9a8';
    g.shadowBlur = 8;
    g.strokeStyle = '#ffe9a8';
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-24, 0);
    g.lineTo(16, 0);
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#fff6d8';
    g.beginPath();
    g.moveTo(26, 0);
    g.lineTo(12, -6);
    g.lineTo(16, 0);
    g.lineTo(12, 6);
    g.closePath();
    g.fill();
    glowCircle(g, 8, 'rgba(255,233,168,0.9)', 'rgba(255,233,168,0)');
  });
  const rockSprite = sprite(128, (g) => {
    g.fillStyle = '#5a5470';
    g.strokeStyle = '#2c2740';
    g.lineWidth = 3;
    g.beginPath();
    const pts = 9;
    for (let i = 0; i < pts; i += 1) {
      const a = (i / pts) * Math.PI * 2;
      const r = 44 + ((i * 37) % 13) - 6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#453f5c';
    g.beginPath();
    g.arc(-14, -10, 10, 0, Math.PI * 2);
    g.arc(16, 14, 8, 0, Math.PI * 2);
    g.fill();
  });
  // Gold Comet: a cratered golden head, not a debug ball — health is shown as pips
  // under a "GOLD COMET" label by the draw code, never as a number on the sprite.
  const cometSprite = sprite(96, (g) => {
    glowCircle(g, 34, 'rgba(255,213,74,0.9)', 'rgba(255,213,74,0)');
    g.fillStyle = '#ffd94d';
    g.beginPath();
    g.arc(0, 0, 16, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8a6d1f';
    g.lineWidth = 2;
    g.stroke();
    // Craters + bright rim so it reads as a rock, not a flat disc.
    g.fillStyle = 'rgba(138,109,31,0.55)';
    g.beginPath();
    g.arc(-5, -4, 4, 0, Math.PI * 2);
    g.arc(6, 5, 3, 0, Math.PI * 2);
    g.arc(3, -8, 2.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff8d6';
    g.beginPath();
    g.arc(-4, -6, 5, 0, Math.PI * 2);
    g.fill();
  });

  // Vignette, painted once.
  const vignette = makeCanvas(FIELD.width, FIELD.height);
  {
    const g = vignette.getContext('2d');
    const grad = g.createRadialGradient(640, 360, 300, 640, 360, 760);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(4,6,18,0.55)');
    g.fillStyle = grad;
    g.fillRect(0, 0, FIELD.width, FIELD.height);
  }

  function drawSprite(img, x, y, angle, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(16,20,42,0.88)';
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.brass;
    for (const [rx, ry] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawHud(state) {
    const p = state.player;
    // Top-left: hull lives as little moths — bright label, bigger icons, high contrast
    // (panel verdict: the old HULL label was dim and the icons too small to read).
    panel(14, 12, 184, 46);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `800 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('HULL', 28, 31);
    for (let i = 0; i < 5; i += 1) {
      const x = 82 + i * 20;
      const y = 35;
      ctx.save();
      ctx.globalAlpha = i < p.lives ? 1 : 0.22;
      ctx.translate(x, y);
      ctx.scale(0.38, 0.38);
      ctx.drawImage(shipSprite, -48, -48);
      ctx.restore();
    }
    // Top-centre: the score, big enough to read at a glance when shrunk.
    panel(FIELD.width / 2 - 130, 12, 260, 46);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `800 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(state.score).padStart(7, '0'), FIELD.width / 2, 45);
    // Chain meter under the score: eight pips plus a draining bar.
    const meterW = 220;
    const meterX = FIELD.width / 2 - meterW / 2;
    const meterY = 64;
    ctx.fillStyle = 'rgba(16,20,42,0.88)';
    ctx.beginPath();
    ctx.roundRect(meterX - 6, meterY - 4, meterW + 12, 24, 7);
    ctx.fill();
    for (let t = 1; t <= CHAIN.maxTier; t += 1) {
      const px = meterX + ((t - 0.5) / CHAIN.maxTier) * meterW;
      ctx.fillStyle = t <= state.chain ? PALETTE.chain : 'rgba(154,163,199,0.35)';
      ctx.beginPath();
      ctx.arc(px, meterY + 4, 6, 0, Math.PI * 2);
      ctx.fill();
      if (t <= state.chain) {
        ctx.fillStyle = '#3a2f10';
        ctx.font = `800 8px ${FONT}`;
        ctx.fillText(`x${t}`, px, meterY + 7);
      }
    }
    if (state.chain > 1) {
      const frac = Math.max(0, state.chainTimer / 2.6);
      ctx.fillStyle = PALETTE.chain;
      ctx.fillRect(meterX, meterY + 15, meterW * frac, 3);
    }
    // Top-right: wave number.
    panel(FIELD.width - 182, 12, 168, 46);
    ctx.fillStyle = '#ffd94d';
    ctx.font = `800 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`WAVE ${Math.max(1, state.wave)}`, FIELD.width - 98, 42);
    // Bottom-left: dash cooldown + hints.
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 12px ${FONT}`;
    const dashFrac = 1 - p.dashCd / 1.4;
    ctx.fillText(`DASH ${p.dashCd <= 0 ? 'READY' : `${Math.ceil(p.dashCd * 10) / 10}s`}`, 18, FIELD.height - 34);
    ctx.fillStyle = p.dashCd <= 0 ? '#7df9ff' : 'rgba(154,163,199,0.5)';
    ctx.fillRect(18, FIELD.height - 28, 90 * Math.max(0, dashFrac), 4);
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('WASD move · mouse aim · hold fire · SHIFT dash · P pause', 18, FIELD.height - 12);
    // Chain label when hot.
    if (state.chain >= 4) {
      ctx.fillStyle = PALETTE.chain;
      ctx.font = `800 20px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(`CHAIN x${state.chain} — DON'T LET IT COOL`, FIELD.width / 2, 108);
    }
  }

  function drawBackground(state) {
    const p = state.player;
    const px = p ? (p.x - FIELD.width / 2) * 0.02 : 0;
    const py = p ? (p.y - FIELD.height / 2) * 0.02 : 0;
    ctx.drawImage(bg, 0, 0);
    // Junk nebula, layer 2: slow amber/teal fog banks drifting against the player.
    for (const f of fogs) {
      const fx = f.x - px * 0.6;
      const fy = f.y - py * 0.6;
      const grad = ctx.createRadialGradient(fx, fy, 0, fx, fy, f.r);
      grad.addColorStop(0, f.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(fx - f.r, fy - f.r, f.r * 2, f.r * 2);
    }
    // Junk nebula, layer 3: wreck silhouettes — dead hull fragments, darker than any
    // gameplay object so they read as background, never as obstacles.
    for (const w of wrecks) {
      const wx = w.x - px * 1.1;
      const wy = w.y - py * 1.1;
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(w.rot);
      ctx.fillStyle = 'rgba(8,10,24,0.85)';
      ctx.strokeStyle = 'rgba(217,164,65,0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      w.pts.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = PALETTE.star;
    for (const s of starsFar) {
      ctx.globalAlpha = s.a;
      ctx.beginPath();
      ctx.arc(s.x - px, s.y - py, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of starsNear) {
      ctx.globalAlpha = s.a;
      ctx.beginPath();
      ctx.arc(s.x - px * 2.2, s.y - py * 2.2, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Reactive dust: faint motes the explosions push around.
    ctx.globalCompositeOperation = 'lighter';
    for (const d of state.dust) {
      ctx.fillStyle = 'rgba(125,249,255,0.4)';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawWorld(state) {
    for (const rock of state.rocks) {
      drawSprite(rockSprite, rock.x, rock.y, rock.rot, (rock.r * 2) / 96);
    }
    if (state.comet) {
      const c = state.comet;
      const tail = Math.atan2(c.vy, c.vx);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createLinearGradient(c.x, c.y, c.x - Math.cos(tail) * 190, c.y - Math.sin(tail) * 190);
      grad.addColorStop(0, 'rgba(255,243,176,0.8)');
      grad.addColorStop(1, 'rgba(255,243,176,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x - Math.cos(tail) * 190, c.y - Math.sin(tail) * 190);
      ctx.stroke();
      ctx.restore();
      drawSprite(cometSprite, c.x, c.y, 0, 1);
      // Gold Comet identity: label + health pips, never a debug number on the sprite.
      ctx.fillStyle = '#ffd94d';
      ctx.font = `800 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('GOLD COMET', c.x, c.y - 30);
      for (let i = 0; i < 6; i += 1) {
        ctx.fillStyle = i < c.hp ? '#ffd94d' : 'rgba(255,217,77,0.25)';
        ctx.beginPath();
        ctx.arc(c.x - 25 + i * 10, c.y + 28, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (state.ring) {
      const ring = state.ring;
      ctx.save();
      ctx.strokeStyle = ring.state === 'warn' ? 'rgba(255,77,109,0.9)' : 'rgba(255,217,77,0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(ring.cx, ring.cy, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff4d6d';
      ctx.font = `800 18px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(ring.state === 'warn' ? 'SURGE INCOMING' : 'RING SURGE!', ring.cx, ring.cy - ring.r - 12);
      ctx.restore();
    }
    // Salvage train: gold orbs joined by a curving energy cable — the chain must read
    // as a tethered train, not a puff of exhaust (panel verdict on both panels).
    const train = state.train;
    if (train.length > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,217,77,0.55)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(train[0].x, train[0].y);
      for (let i = 1; i < train.length - 1; i += 2) {
        const mx = (train[i].x + train[i + 1].x) / 2;
        const my = (train[i].y + train[i + 1].y) / 2;
        ctx.quadraticCurveTo(train[i].x, train[i].y, mx, my);
      }
      ctx.lineTo(train[train.length - 1].x, train[train.length - 1].y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = train.length - 1; i >= 0; i -= 1) {
      const seg = train[i];
      const a = 0.3 + (0.7 * (train.length - i)) / train.length;
      ctx.fillStyle = `rgba(255,217,77,${a * 0.85})`;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 13 - (i / train.length) * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const core of state.cores) {
      const blink = core.life < 1 ? (Math.sin(core.t * 14) > 0 ? 1 : 0.35) : 1;
      ctx.save();
      ctx.globalAlpha = blink;
      drawSprite(coreSprite, core.x, core.y, core.t, 1.15);
      ctx.restore();
    }
    const sprites = { dart: dartSprite, weaver: weaverSprite, splitter: splitterSprite, mini: miniSprite, brute: bruteSprite };
    for (const e of state.enemies) {
      drawSprite(sprites[e.kind], e.x, e.y, e.angle, 1.25);
      if (e.flash > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.85, e.flash / 0.09);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (e.maxHp > 1) {
        ctx.fillStyle = 'rgba(16,20,42,0.8)';
        ctx.fillRect(e.x - 18, e.y - e.radius - 10, 36, 4);
        ctx.fillStyle = '#ff4d6d';
        ctx.fillRect(e.x - 18, e.y - e.radius - 10, 36 * (e.hp / e.maxHp), 4);
      }
    }
    // Dash ghosts.
    for (const ghost of state.ghosts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ghost.life * 2.2);
      drawSprite(shipSprite, ghost.x, ghost.y, ghost.angle, 0.9);
      ctx.restore();
    }
    const p = state.player;
    if (p.alive) {
      const blink = p.invuln > 0 && Math.floor(state.time * 12) % 2 === 0;
      if (!blink) drawSprite(shipSprite, p.x, p.y, p.angle, 1.15);
      if (p.dashCd > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(125,249,255,0.7)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.dashCd / 1.4));
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Harpoon trails: a neon wake behind every bolt so the shot reads in a still frame.
    for (const b of state.bolts) {
      const bl = Math.hypot(b.vx, b.vy) || 1;
      const tx = b.x - (b.vx / bl) * 52;
      const ty = b.y - (b.vy / bl) * 52;
      const grad = ctx.createLinearGradient(b.x, b.y, tx, ty);
      grad.addColorStop(0, 'rgba(255,233,168,0.85)');
      grad.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      drawSprite(boltSprite, b.x, b.y, Math.atan2(b.vy, b.vx), 1);
    }
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.5 + pt.life / pt.maxLife), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    // Muzzle flash + aim reticle: the harpoon must be visible the instant it fires.
    if (p.alive && state.muzzle > 0) {
      const mx = p.x + Math.cos(p.angle) * 30;
      const my = p.y + Math.sin(p.angle) * 30;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = state.muzzle;
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const a = p.angle + (i / 4) * Math.PI * 2;
        const r = i % 2 === 0 ? 14 : 5;
        const x = mx + Math.cos(a) * r;
        const y = my + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (p.alive && state.bolts.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(125,249,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(state.aimX, state.aimY, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[-16, 0], [16, 0], [0, -16], [0, 16]]) {
        ctx.moveTo(state.aimX + dx * 0.7, state.aimY + dy * 0.7);
        ctx.lineTo(state.aimX + dx, state.aimY + dy);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(125,249,255,0.9)';
      ctx.beginPath();
      ctx.arc(state.aimX, state.aimY, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Shockwave rings: expanding circle + radial sparks on brute/comet kills.
    for (const ring of state.rings) {
      const frac = 1 - ring.life / ring.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, ring.life / ring.maxLife);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 4 * (1 - frac) + 1;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2 + frac;
        ctx.beginPath();
        ctx.moveTo(ring.x + Math.cos(a) * ring.r * 0.85, ring.y + Math.sin(a) * ring.r * 0.85);
        ctx.lineTo(ring.x + Math.cos(a) * (ring.r + 14), ring.y + Math.sin(a) * (ring.r + 14));
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const pp of state.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, pp.life * 1.6);
      ctx.font = `800 ${pp.size}px ${FONT}`;
      ctx.textAlign = 'center';
      // Dark pill behind the text so popups stay readable over explosions.
      const w = ctx.measureText(pp.text).width + 14;
      ctx.fillStyle = 'rgba(10,13,31,0.78)';
      ctx.beginPath();
      ctx.roundRect(pp.x - w / 2, pp.y - pp.size - 4, w, pp.size + 10, 6);
      ctx.fill();
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
      ctx.restore();
    }
  }

  function drawBanner(state) {
    if (state.waveState === 'banner') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(10,13,31,0.55)';
      ctx.fillRect(0, 240, FIELD.width, 120);
      ctx.fillStyle = '#ffd94d';
      ctx.font = `800 44px ${FONT_DISPLAY}`;
      ctx.fillText(state.bannerText, FIELD.width / 2, 296);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 16px ${FONT}`;
      ctx.fillText('harpoon the embers · chain the cores · guard the train', FIELD.width / 2, 330);
      ctx.restore();
    } else if (state.waveState === 'clear') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7df9ff';
      ctx.font = `800 36px ${FONT_DISPLAY}`;
      ctx.fillText('WAVE CLEAR', FIELD.width / 2, 300);
      ctx.restore();
    }
  }

  function drawTitle(state, best) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,13,31,0.72)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd94d';
    ctx.font = `800 64px ${FONT_DISPLAY}`;
    ctx.fillText('GLOWMOTH', FIELD.width / 2, 210);
    ctx.fillStyle = '#7df9ff';
    ctx.font = `800 64px ${FONT_DISPLAY}`;
    ctx.fillText('SALVAGE', FIELD.width / 2, 282);
    ctx.fillStyle = PALETTE.text;
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText('Pilot a lantern-moth through a junk nebula.', FIELD.width / 2, 330);
    ctx.fillText('Harpoon ember-drones. Chain their salvage cores.', FIELD.width / 2, 358);
    ctx.fillText('Every core doubles your nerve — one touch breaks the chain.', FIELD.width / 2, 386);
    ctx.fillStyle = PALETTE.brass;
    ctx.font = `700 16px ${FONT}`;
    ctx.fillText('WASD / ARROWS — move      MOUSE — aim      HOLD CLICK / SPACE — fire', FIELD.width / 2, 440);
    ctx.fillText('SHIFT / RIGHT-CLICK — dash      P — pause', FIELD.width / 2, 466);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `800 22px ${FONT}`;
    const pulse = 0.65 + 0.35 * Math.sin(state.time * 4);
    ctx.globalAlpha = pulse;
    ctx.fillText('CLICK OR PRESS SPACE TO FLY', FIELD.width / 2, 530);
    ctx.globalAlpha = 1;
    if (best > 0) {
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 16px ${FONT}`;
      ctx.fillText(`BEST ${best}`, FIELD.width / 2, 566);
    }
    ctx.restore();
  }

  function drawOver(state, best) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,13,31,0.78)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff4d6d';
    // GAME OVER in the UI sans font (panel verdict: the serif clashed with the UI).
    ctx.font = `800 58px ${FONT}`;
    ctx.fillText('GAME OVER', FIELD.width / 2, 200);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `800 40px ${FONT}`;
    ctx.fillText(`FINAL SCORE  ${state.score}`, FIELD.width / 2, 268);
    if (state.score >= best && state.score > 0) {
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 5);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ffd94d';
      ctx.font = `800 24px ${FONT}`;
      ctx.fillText('★ NEW BEST ★', FIELD.width / 2, 308);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = PALETTE.text;
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(`BEST ${best}      WAVE ${Math.max(1, state.wave)}      MAX CHAIN x${state.maxChain}      DRONES DOWN ${state.kills}`, FIELD.width / 2, 352);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText('the nebula keeps the rest of your salvage', FIELD.width / 2, 392);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `800 20px ${FONT}`;
    const pulse = 0.65 + 0.35 * Math.sin(state.time * 4);
    ctx.globalAlpha = pulse;
    ctx.fillText('PRESS SPACE TO FLY AGAIN — INSTANT RESTART', FIELD.width / 2, 452);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawPaused() {
    ctx.save();
    ctx.fillStyle = 'rgba(10,13,31,0.66)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `800 48px ${FONT_DISPLAY}`;
    ctx.fillText('PAUSED', FIELD.width / 2, 340);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText('P or ESC to resume', FIELD.width / 2, 380);
    ctx.restore();
  }

  function draw(state, screen, best) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Trauma shake, from the clock so a staged frame is stable.
    const sh = state.shake * state.shake * 13;
    const ox = Math.sin(state.time * 91.7) * sh;
    const oy = Math.cos(state.time * 113.3) * sh;
    ctx.save();
    ctx.translate(ox, oy);
    drawBackground(state);
    if (screen === SCREEN_TITLE) {
      drawWorld(state);
    } else {
      drawWorld(state);
      drawHud(state);
      drawBanner(state);
    }
    ctx.restore();
    ctx.drawImage(vignette, 0, 0);
    if (screen === SCREEN_TITLE) drawTitle(state, best);
    else if (screen === SCREEN_OVER) drawOver(state, best);
    else if (screen === SCREEN_PAUSED) drawPaused();
  }

  return { draw, resize };
}
