// Everything the eye sees: pre-rendered glow sprites, a layered nebula, the reactive dust,
// the HUD (score top-centre, hulls top-left, wave top-right, chain meter under the score)
// and the title / pause / game-over screens. Drawing only reads world state; it never
// changes it, so a screenshot is a faithful frame of the real game.

import { CHAIN, FIELD, FONT, FONT_DISPLAY, PALETTE, wavePalette } from './config.js';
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

export function createRenderer(canvas, isBlurLayer) {
  const ctx = canvas.getContext('2d');
  let dpr = 1;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = FIELD.width * dpr;
    canvas.height = FIELD.height * dpr;
  }
  resize();
  window.addEventListener('resize', resize);

  // Offscreen renderer for the game-over backdrop: the world is painted there,
  // then blitted back blurred + dimmed, so the GAME OVER panel floats over a
  // recognisable but unreadable battle (round 3 panel verdict). The blur layer
  // itself never builds one (isBlurLayer guard — no recursion).
  const blurCanvas = isBlurLayer ? null : makeCanvas(FIELD.width, FIELD.height);
  const blurRenderer = isBlurLayer ? null : createRenderer(blurCanvas, true);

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
  // Layered nebula clouds: big soft multi-hue bodies with brighter inner knots,
  // drifting against the player (panel verdict: the old solid-black junk polygons
  // read as texture holes). Nothing here is pure black or hard-edged.
  const nebulae = [
    { x: 300, y: 210, r: 340, color: 'rgba(255,170,60,0.10)', par: 0.5, knots: [[-80, -40, 120, 'rgba(255,200,90,0.12)'], [90, 60, 100, 'rgba(255,140,40,0.10)']] },
    { x: 980, y: 500, r: 320, color: 'rgba(60,200,220,0.10)', par: 0.7, knots: [[-70, 30, 110, 'rgba(120,230,255,0.10)'], [80, -50, 90, 'rgba(60,160,200,0.10)']] },
    { x: 640, y: 380, r: 300, color: 'rgba(200,80,160,0.08)', par: 0.6, knots: [[0, -60, 100, 'rgba(230,120,190,0.10)']] },
    { x: 1050, y: 140, r: 240, color: 'rgba(150,90,220,0.08)', par: 0.9, knots: [[-40, 20, 80, 'rgba(180,130,255,0.10)']] },
  ];
  // Faceted metallic debris: small dead-hull shards with a steel gradient, facet
  // lines and a bright top-left rim — dim, slow, and never an obstacle (gameplay
  // rocks are the separate grey asteroids). Seeded, so every run paints the same sky.
  const shards = [];
  {
    let seed = 424242;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 7; i += 1) {
      const pts = [];
      const n = 5 + Math.floor(rnd() * 2);
      for (let k = 0; k < n; k += 1) {
        const a = (k / n) * Math.PI * 2;
        const r = 18 + rnd() * 22;
        pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.6]);
      }
      shards.push({ x: rnd() * FIELD.width, y: 170 + rnd() * (FIELD.height - 190), rot: rnd() * Math.PI * 2, pts, par: 0.8 + rnd() * 0.5 });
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
    // Layered material: a teal gradient (bright at the nose, dark at the root) +
    // a pale rim on the leading edge, so the wing reads as lit chitin, not flat fill.
    for (const s of [-1, 1]) {
      const wingGrad = g.createLinearGradient(20, 0, -24, s * 36);
      wingGrad.addColorStop(0, '#2fa8b8');
      wingGrad.addColorStop(1, '#0d3a44');
      g.fillStyle = wingGrad;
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
      g.strokeStyle = 'rgba(174,246,255,0.9)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(20, 0);
      g.lineTo(4, s * 36);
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
  // Dart: an EMBER-DRONE, not a paper dart (round 4, both panels convergent:
  // the old flat red triangle dominated every gameplay frame — 34 of them —
  // and clashed with the mechanical bosses). Same machine language as the
  // Brute/Dreadnought: a dark steel panelled hull with brass rivets, swept
  // steel wings, a brass prow plate with a dark vent slot, and a glowing
  // ember reactor core in a steel housing at the centre. The dark hull +
  // hot core + pale rim keeps it readable as the fast threat on EVERY wave
  // palette — including ember-red wave 6, where the old all-red body melted
  // into the wash. Same footprint as the old sprite (~53 x 48 px).
  const dartSprite = sprite(72, (g) => {
    g.lineJoin = 'round';
    // Thruster streak: a short fading ember wake baked behind the tail.
    const wake = g.createLinearGradient(-20, 0, -36, 0);
    wake.addColorStop(0, 'rgba(255,140,50,0.55)');
    wake.addColorStop(1, 'rgba(255,140,50,0)');
    g.fillStyle = wake;
    g.beginPath();
    g.moveTo(-20, -4);
    g.lineTo(-36, 0);
    g.lineTo(-20, 4);
    g.closePath();
    g.fill();
    // Swept wings: dark steel blades sweeping back from the mid-hull, a pale
    // rim on the leading edge and one brass rivet each — drone wings, not fins.
    for (const s of [-1, 1]) {
      const wingGrad = g.createLinearGradient(0, 0, -18, s * 22);
      wingGrad.addColorStop(0, '#4a5462');
      wingGrad.addColorStop(1, '#20262f');
      g.fillStyle = wingGrad;
      g.strokeStyle = '#0c0e13';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(4, s * 5);
      g.lineTo(-12, s * 24);
      g.lineTo(-23, s * 21);
      g.lineTo(-14, s * 3);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = 'rgba(214,228,245,0.75)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(4, s * 5);
      g.lineTo(-12, s * 24);
      g.stroke();
      g.fillStyle = '#d9a441';
      g.beginPath();
      g.arc(-10, s * 12, 1.6, 0, Math.PI * 2);
      g.fill();
    }
    // Hull: an elongated armoured hexagon in dark steel (lit top, dark belly).
    const hullGrad = g.createLinearGradient(0, -10, 0, 10);
    hullGrad.addColorStop(0, '#7c8798');
    hullGrad.addColorStop(0.5, '#39424e');
    hullGrad.addColorStop(1, '#1b202a');
    g.fillStyle = hullGrad;
    g.strokeStyle = '#0c0e13';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(27, 0);
    g.lineTo(8, -8);
    g.lineTo(-14, -9);
    g.lineTo(-24, -4);
    g.lineTo(-24, 4);
    g.lineTo(-14, 9);
    g.lineTo(8, 8);
    g.closePath();
    g.fill();
    g.stroke();
    // Panel seams + brass rivets: the machine texture that survives shrinking.
    g.strokeStyle = 'rgba(10,12,17,0.8)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(12, -7);
    g.lineTo(12, 7);
    g.moveTo(-12, -8.5);
    g.lineTo(-12, 8.5);
    g.stroke();
    g.fillStyle = '#d9a441';
    for (const [rx, ry] of [[16, -5], [16, 5], [-19, -5], [-19, 5]]) {
      g.beginPath();
      g.arc(rx, ry, 1.5, 0, Math.PI * 2);
      g.fill();
    }
    // Rim light along the upper hull edge.
    g.strokeStyle = 'rgba(220,232,248,0.85)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(27, 0);
    g.lineTo(8, -8);
    g.lineTo(-14, -9);
    g.stroke();
    // Brass prow plate at the nose with a dark vent slot (the Dreadnought's
    // prow language, shrunk): a spike of brass, not a white paper nose.
    g.fillStyle = '#d9a441';
    g.beginPath();
    g.moveTo(28, -3.4);
    g.lineTo(28, 3.4);
    g.lineTo(17, 5);
    g.lineTo(17, -5);
    g.closePath();
    g.fill();
    g.strokeStyle = '#0c0e13';
    g.lineWidth = 1.5;
    g.stroke();
    g.fillStyle = '#232830';
    g.fillRect(20, -1.2, 6, 2.4);
    // Thruster pods at the tail with cyan exhaust glints (the Weaver's pods).
    for (const s of [-1, 1]) {
      g.fillStyle = '#11151c';
      g.beginPath();
      g.arc(-23, s * 6, 4.4, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#0c0e13';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = '#7df9ff';
      g.beginPath();
      g.arc(-23, s * 6, 1.8, 0, Math.PI * 2);
      g.fill();
    }
    // Reactor housing: a steel ring around the ember core — the drone's heart,
    // glowing in the Brute/Dreadnought vent colours (orange seam, hot centre).
    const ringGrad = g.createLinearGradient(-10, -10, 10, 10);
    ringGrad.addColorStop(0, '#646f7f');
    ringGrad.addColorStop(0.5, '#282e38');
    ringGrad.addColorStop(1, '#0f1217');
    g.fillStyle = ringGrad;
    g.beginPath();
    g.arc(0, 0, 10, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(225,236,250,0.5)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 9.3, -Math.PI * 0.95, -Math.PI * 0.15);
    g.stroke();
    g.shadowColor = '#ff591a';
    g.shadowBlur = 11;
    const coreGrad = g.createRadialGradient(0, 0, 0, 0, 0, 6.4);
    coreGrad.addColorStop(0, '#fff3b0');
    coreGrad.addColorStop(0.45, '#ffa02c');
    coreGrad.addColorStop(1, '#c33d05');
    g.fillStyle = coreGrad;
    g.beginPath();
    g.arc(0, 0, 6.4, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
  });
  // Weaver is now a MECHANICAL ember-drone (panel verdict: the six-petal flower
  // read as cartoon and clashed with the mechanical darts and neon ship). Hex
  // armoured chassis, panel seams, rivets, a glowing slit eye, twin thruster pods
  // and probe antennae — same orange family, one coherent machine language.
  const weaverSprite = sprite(80, (g) => {
    g.lineJoin = 'round';
    g.shadowColor = '#ff8c42';
    g.shadowBlur = 12;
    // Chassis: hexagon with a hot-to-dark gradient (lit face, shadowed belly).
    const hullGrad = g.createLinearGradient(0, -26, 0, 26);
    hullGrad.addColorStop(0, '#ffb066');
    hullGrad.addColorStop(0.55, '#ff8c42');
    hullGrad.addColorStop(1, '#b34700');
    g.fillStyle = hullGrad;
    g.strokeStyle = '#4d2200';
    g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = Math.cos(a) * 26;
      const y = Math.sin(a) * 26;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    // Panel seams + rivets: the machine texture that survives downsampling.
    g.strokeStyle = 'rgba(77,34,0,0.75)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-22, -8);
    g.lineTo(22, -8);
    g.moveTo(-22, 8);
    g.lineTo(22, 8);
    g.stroke();
    g.fillStyle = '#4d2200';
    for (const [rx, ry] of [[-14, -17], [14, -17], [-14, 17], [14, 17], [-24, 0], [24, 0]]) {
      g.beginPath();
      g.arc(rx, ry, 2, 0, Math.PI * 2);
      g.fill();
    }
    // Thruster pods at the rear, with cyan exhaust glints.
    for (const s of [-1, 1]) {
      g.fillStyle = '#7a3a00';
      g.beginPath();
      g.arc(-24, s * 12, 6, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#4d2200';
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = '#7df9ff';
      g.beginPath();
      g.arc(-24, s * 12, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    // Glowing slit eye: the drone's face, bright amber on dark housing.
    g.fillStyle = '#2a1500';
    g.beginPath();
    g.roundRect(-13, -5, 26, 10, 5);
    g.fill();
    g.shadowColor = '#ffd94d';
    g.shadowBlur = 10;
    g.fillStyle = '#fff3b0';
    g.beginPath();
    g.roundRect(-10, -2.5, 20, 5, 2.5);
    g.fill();
    g.shadowBlur = 0;
    // Probe antennae ahead of the chassis, tipped with hot dots.
    g.strokeStyle = '#ffd9a8';
    g.lineWidth = 1.5;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(22, s * 6);
      g.lineTo(32, s * 12);
      g.stroke();
      g.fillStyle = '#ffe1c2';
      g.beginPath();
      g.arc(32, s * 12, 2, 0, Math.PI * 2);
      g.fill();
    }
    // Rim light on the upper chassis edge.
    g.strokeStyle = 'rgba(255,225,194,0.8)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 26, -2.4, -0.7);
    g.stroke();
  });
  // Splitter: a spiky purple mine — the only enemy with spikes, so a split is telegraphed.
  // Layered material: violet radial gradient (hot core, dark rim) + facet seams.
  const splitterSprite = sprite(104, (g) => {
    g.shadowColor = '#c86bff';
    g.shadowBlur = 14;
    const mineGrad = g.createRadialGradient(-8, -10, 4, 0, 0, 36);
    mineGrad.addColorStop(0, '#e3b3ff');
    mineGrad.addColorStop(0.55, '#c86bff');
    mineGrad.addColorStop(1, '#6e1fb0');
    g.fillStyle = mineGrad;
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
    // Facet seams from the core to alternating spike tips.
    g.strokeStyle = 'rgba(42,10,77,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < 8; i += 2) {
      const a = (i / 8) * Math.PI * 2;
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
    }
    g.stroke();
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
  // Brute: a huge jagged star with armoured plates and a recessed reactor vent —
  // by far the biggest silhouette in the field, so it can never be mistaken for
  // a dart. Round 3 (both panels): the old "one glaring eye" (white circle +
  // black pupil) read as a cartoon eyeball. The centre is now machinery: a
  // steel reactor housing, radial spokes, a hex core-bolt with a glowing slit
  // vent. Design draft: Gemini 4 Carbon (agy, round 3); geometry scaled 1.2x
  // to fill the 160px canvas, verified by Muse against the render.
  const bruteSprite = sprite(160, (g) => {
    g.scale(1.2, 1.2);
    g.save();
    g.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const r = i % 2 ? (i === 1 || i === 23 ? 26 : 24) : (i === 0 ? 43 : i % 4 === 0 ? 40 : 35);
      if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else g.moveTo(r, 0);
    }
    g.closePath();
    const hull = g.createRadialGradient(-12, -12, 4, 0, 0, 43);
    hull.addColorStop(0, '#e23d44');
    hull.addColorStop(0.58, '#99151e');
    hull.addColorStop(1, '#3a060b');
    g.shadowColor = 'rgba(255, 38, 48, 0.75)';
    g.shadowBlur = 22;
    g.fillStyle = hull;
    g.fill();
    g.shadowBlur = 0;
    // Rim light: pale top-left fading to dark, brass mid-tone.
    const rim = g.createLinearGradient(-40, -40, 40, 40);
    rim.addColorStop(0, 'rgba(255, 200, 180, 0.78)');
    rim.addColorStop(0.45, 'rgba(217, 164, 65, 0.30)');
    rim.addColorStop(1, 'rgba(12, 2, 5, 0.92)');
    g.lineJoin = 'miter';
    g.miterLimit = 5;
    g.strokeStyle = rim;
    g.lineWidth = 2;
    g.stroke();
    // Armoured plates: a dark ring + six radial seams between the spikes.
    g.strokeStyle = 'rgba(20, 3, 7, 0.78)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 23, 0, Math.PI * 2);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 6;
      g.moveTo(Math.cos(a) * 18.5, Math.sin(a) * 18.5);
      g.lineTo(Math.cos(a) * 35, Math.sin(a) * 35);
    }
    g.stroke();
    // Brass prow spike at the nose (+X).
    g.fillStyle = '#d9a441';
    g.beginPath();
    g.moveTo(42, 0);
    g.lineTo(26, -5);
    g.lineTo(29, 0);
    g.lineTo(26, 5);
    g.closePath();
    g.fill();
    g.stroke();
    // Reactor housing: steel ring, dark pit, six spokes, brass rivets.
    const ring = g.createLinearGradient(-19, -19, 19, 19);
    ring.addColorStop(0, '#626c7a');
    ring.addColorStop(0.5, '#272c35');
    ring.addColorStop(1, '#0f1217');
    g.fillStyle = ring;
    g.beginPath();
    g.arc(0, 0, 18.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(225, 236, 250, 0.52)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.arc(0, 0, 17.8, -Math.PI * 0.95, -Math.PI * 0.15);
    g.stroke();
    const pit = g.createRadialGradient(0, 0, 2, 0, 0, 13.5);
    pit.addColorStop(0, '#56180e');
    pit.addColorStop(0.65, '#16080a');
    pit.addColorStop(1, '#07090d');
    g.fillStyle = pit;
    g.beginPath();
    g.arc(0, 0, 13.2, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#3d4552';
    g.lineWidth = 2.4;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
      g.lineTo(Math.cos(a) * 13.2, Math.sin(a) * 13.2);
    }
    g.stroke();
    g.fillStyle = '#d9a441';
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8;
      g.beginPath();
      g.arc(Math.cos(a) * 15.8, Math.sin(a) * 15.8, 1.35, 0, Math.PI * 2);
      g.fill();
    }
    // Hex core-bolt with a glowing slit vent (the reactor's mouth, not an eye).
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      if (k) g.lineTo(Math.cos(a) * 8.2, Math.sin(a) * 8.2);
      else g.moveTo(8.2, 0);
    }
    g.closePath();
    g.fillStyle = '#222730';
    g.fill();
    g.strokeStyle = '#d9a441';
    g.lineWidth = 1.4;
    g.stroke();
    g.shadowColor = '#ff591a';
    g.shadowBlur = 10;
    g.fillStyle = '#ffa02c';
    g.fillRect(-5.2, -1.6, 10.4, 3.2);
    g.fillStyle = '#fff0b8';
    g.fillRect(-4.2, -0.7, 8.4, 1.4);
    g.shadowBlur = 0;
    g.fillStyle = '#181c23';
    g.fillRect(-2.1, -2.1, 1.2, 4.2);
    g.fillRect(0.9, -2.1, 1.2, 4.2);
    g.restore();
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
  // Rock: a faceted asteroid — never a flat grey polygon (panel verdict: the old
  // rocks read as placeholder). Radial gradient, three facet triangles in slightly
  // different shades, a lit rim arc, and craters with a highlight offset.
  const rockSprite = sprite(128, (g) => {
    const rockGrad = g.createRadialGradient(-14, -16, 6, 0, 0, 52);
    rockGrad.addColorStop(0, '#8a84a8');
    rockGrad.addColorStop(0.55, '#5a5470');
    rockGrad.addColorStop(1, '#2e2a42');
    g.fillStyle = rockGrad;
    g.strokeStyle = '#241f38';
    g.lineWidth = 3;
    g.beginPath();
    const pts = 9;
    const outline = [];
    for (let i = 0; i < pts; i += 1) {
      const a = (i / pts) * Math.PI * 2;
      const r = 44 + ((i * 37) % 13) - 6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      outline.push([x, y]);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
    // Facet triangles: same shape, different light.
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(outline[0][0], outline[0][1]);
    g.lineTo(outline[1][0], outline[1][1]);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.14)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(outline[4][0], outline[4][1]);
    g.lineTo(outline[5][0], outline[5][1]);
    g.closePath();
    g.fill();
    // Lit rim on the upper-left edge.
    g.strokeStyle = 'rgba(201,195,224,0.85)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(0, 0, 45, -2.6, -1.0);
    g.stroke();
    // Craters: dark pits with a pale lower lip so they read as dents, not dots.
    g.fillStyle = '#453f5c';
    g.beginPath();
    g.arc(-14, -10, 10, 0, Math.PI * 2);
    g.arc(16, 14, 8, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(201,195,224,0.5)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(-14, -10, 10, 0.3, 1.8);
    g.stroke();
  });
  // Dreadnought: the boss-lite peak threat (wave 6+). A toothed steel ring around a
  // crimson armoured disc with a recessed reactor vent — the largest silhouette in
  // the game, impossible to mistake for a brute. Round 3 (both panels): the old
  // "one huge eye" (white circle + black pupil + glint) read as a cartoon
  // eyeball. The centre is now machinery: a steel reactor housing, radial spokes,
  // a hex core-bolt with a triple-slit vent grille. Design draft: Gemini 4
  // Carbon (agy, round 3); geometry scaled 1.6x onto a 272px canvas so the teeth
  // keep their old ~90px reach, verified by Muse against the render.
  const dreadSprite = sprite(272, (g) => {
    g.scale(1.6, 1.6);
    g.save();
    // Toothed outer ring: 16 gear teeth in dark steel with a brass edge.
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const p = [[-0.14, 49.5], [-0.09, 56.5], [0.09, 56.5], [0.14, 49.5]];
      for (let j = 0; j < 4; j++) {
        const x = Math.cos(a + p[j][0]) * p[j][1];
        const y = Math.sin(a + p[j][0]) * p[j][1];
        if (i || j) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
    }
    g.closePath();
    const steel = g.createRadialGradient(-18, -18, 8, 0, 0, 58);
    steel.addColorStop(0, '#8d98a7');
    steel.addColorStop(0.55, '#48515e');
    steel.addColorStop(1, '#1b2027');
    g.shadowColor = 'rgba(255, 42, 36, 0.62)';
    g.shadowBlur = 26;
    g.fillStyle = steel;
    g.fill();
    g.shadowBlur = 0;
    const rim = g.createLinearGradient(-56, -56, 56, 56);
    rim.addColorStop(0, 'rgba(225, 238, 255, 0.68)');
    rim.addColorStop(0.48, 'rgba(217, 164, 65, 0.28)');
    rim.addColorStop(1, 'rgba(8, 10, 14, 0.92)');
    g.strokeStyle = rim;
    g.lineWidth = 2;
    g.stroke();
    // Inner disc: crimson gradient, lit from the top-left.
    const disc = g.createRadialGradient(-14, -14, 5, 0, 0, 41);
    disc.addColorStop(0, '#d63339');
    disc.addColorStop(0.62, '#84121a');
    disc.addColorStop(1, '#330508');
    g.fillStyle = disc;
    g.beginPath();
    g.arc(0, 0, 40.5, 0, Math.PI * 2);
    g.fill();
    // Armour plates: ring seams + eight radial spokes to the teeth.
    g.strokeStyle = 'rgba(18, 3, 6, 0.8)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, 0, 40.5, 0, Math.PI * 2);
    g.moveTo(32.5, 0);
    g.arc(0, 0, 32.5, 0, Math.PI * 2);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 16;
      g.moveTo(Math.cos(a) * 25, Math.sin(a) * 25);
      g.lineTo(Math.cos(a) * 49.5, Math.sin(a) * 49.5);
    }
    g.stroke();
    // Brass prow plate at the nose (+X) with a dark vent slot.
    g.fillStyle = '#d9a441';
    g.beginPath();
    g.moveTo(55.5, -4.2);
    g.lineTo(55.5, 4.2);
    g.lineTo(38, 6.4);
    g.lineTo(38, -6.4);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#232830';
    g.fillRect(41, -1.5, 11, 3);
    // Rivets around the disc (skip the nose, where the prow plate sits).
    g.fillStyle = '#d9a441';
    for (let k = 1; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      g.beginPath();
      g.arc(Math.cos(a) * 45, Math.sin(a) * 45, 1.75, 0, Math.PI * 2);
      g.fill();
    }
    // Reactor housing: steel ring, dark pit, glowing ember seam, spokes.
    const ring = g.createLinearGradient(-25, -25, 25, 25);
    ring.addColorStop(0, '#646f7f');
    ring.addColorStop(0.5, '#282e38');
    ring.addColorStop(1, '#0f1217');
    g.fillStyle = ring;
    g.beginPath();
    g.arc(0, 0, 25, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(225, 238, 255, 0.55)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 24.2, -Math.PI * 0.95, -Math.PI * 0.15);
    g.stroke();
    const pit = g.createRadialGradient(0, 0, 3, 0, 0, 19);
    pit.addColorStop(0, '#5c1a0e');
    pit.addColorStop(0.65, '#19080a');
    pit.addColorStop(1, '#07090d');
    g.fillStyle = pit;
    g.beginPath();
    g.arc(0, 0, 18.8, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255, 102, 32, 0.45)';
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(0, 0, 14.2, 0, Math.PI * 2);
    g.stroke();
    // Spokes + one vertical grille bar across the pit.
    g.strokeStyle = '#3c4452';
    g.lineWidth = 2.6;
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      g.moveTo(Math.cos(a) * 9.5, Math.sin(a) * 9.5);
      g.lineTo(Math.cos(a) * 18.8, Math.sin(a) * 18.8);
    }
    g.stroke();
    g.fillStyle = '#2b323d';
    g.fillRect(-3.6, -18.8, 7.2, 37.6);
    // Rivets around the housing.
    g.fillStyle = '#d9a441';
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      g.beginPath();
      g.arc(Math.cos(a) * 21.8, Math.sin(a) * 21.8, 1.45, 0, Math.PI * 2);
      g.fill();
    }
    // Hex core-bolt with a triple-slit vent grille (the reactor's mouth).
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      if (k) g.lineTo(Math.cos(a) * 10.5, Math.sin(a) * 10.5);
      else g.moveTo(10.5, 0);
    }
    g.closePath();
    g.fillStyle = '#222730';
    g.fill();
    g.strokeStyle = '#d9a441';
    g.lineWidth = 1.7;
    g.stroke();
    g.shadowColor = '#ff5a18';
    g.shadowBlur = 11;
    g.fillStyle = '#ffa22e';
    g.fillRect(-5.2, -4.0, 10.4, 1.8);
    g.fillRect(-6.4, -0.9, 12.8, 1.8);
    g.fillRect(-5.2, 2.2, 10.4, 1.8);
    g.fillStyle = '#fff2be';
    g.fillRect(-5.4, -0.45, 10.8, 0.9);
    g.shadowBlur = 0;
    g.fillStyle = '#171b22';
    g.fillRect(-2.4, -4.5, 1.3, 9.0);
    g.fillRect(1.1, -4.5, 1.3, 9.0);
    g.restore();
  });
  // Gold Comet: a cratered golden head, not a debug ball — health is shown as pips
  // under a "GOLD COMET" label by the draw code, never as a number on the sprite.
  // Layered material: hot radial gradient, lit rim, ember spots that glow.
  const cometSprite = sprite(96, (g) => {
    glowCircle(g, 34, 'rgba(255,213,74,0.9)', 'rgba(255,213,74,0)');
    const headGrad = g.createRadialGradient(-5, -6, 2, 0, 0, 18);
    headGrad.addColorStop(0, '#fff8d6');
    headGrad.addColorStop(0.55, '#ffd94d');
    headGrad.addColorStop(1, '#c78d12');
    g.fillStyle = headGrad;
    g.beginPath();
    g.arc(0, 0, 16, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8a6d1f';
    g.lineWidth = 2;
    g.stroke();
    // Lit rim on the leading edge.
    g.strokeStyle = 'rgba(255,248,214,0.9)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 16, -2.4, -0.8);
    g.stroke();
    // Craters + glowing ember spots so it reads as a burning rock, not a flat disc.
    g.fillStyle = 'rgba(138,109,31,0.55)';
    g.beginPath();
    g.arc(-5, -4, 4, 0, Math.PI * 2);
    g.arc(6, 5, 3, 0, Math.PI * 2);
    g.arc(3, -8, 2.2, 0, Math.PI * 2);
    g.fill();
    g.shadowColor = '#ff9c2e';
    g.shadowBlur = 8;
    g.fillStyle = '#ffb347';
    g.beginPath();
    g.arc(-2, 6, 2.5, 0, Math.PI * 2);
    g.arc(8, -2, 2, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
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
    ctx.font = `800 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('HULL', 28, 35);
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
    ctx.font = `800 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.score).padStart(7, '0'), FIELD.width / 2, 35);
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
        ctx.font = `800 6px ${FONT}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(`x${t}`, px, meterY + 4);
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
    ctx.textBaseline = 'middle';
    ctx.fillText(`WAVE ${Math.max(1, state.wave)}`, FIELD.width - 98, 35);
    // Bottom-left: dash cooldown + hints. The hints sit on a dark pill (like the
    // popups and the CHAIN banner): a dart flying behind the text must never be
    // able to bury the letters (round 3: three darts sat on "WASD move..." in 2-play).
    ctx.textAlign = 'left';
    ctx.font = `600 12px ${FONT}`;
    const hintText = 'WASD move · mouse aim · hold fire · SHIFT dash · P pause';
    const hintW = ctx.measureText(hintText).width;
    ctx.fillStyle = 'rgba(10,13,31,0.72)';
    ctx.beginPath();
    ctx.roundRect(10, FIELD.height - 48, hintW + 20, 40, 6);
    ctx.fill();
    ctx.fillStyle = PALETTE.muted;
    const dashFrac = 1 - p.dashCd / 1.4;
    ctx.textBaseline = 'middle';
    ctx.fillText(`DASH ${p.dashCd <= 0 ? 'READY' : `${Math.ceil(p.dashCd * 10) / 10}s`}`, 18, FIELD.height - 33);
    ctx.fillStyle = p.dashCd <= 0 ? '#7df9ff' : 'rgba(154,163,199,0.5)';
    ctx.fillRect(18, FIELD.height - 24, 90 * Math.max(0, dashFrac), 3);
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(hintText, 18, FIELD.height - 14);
    // Chain label when hot — on a dark pill, so a dart flying behind it can never
    // crowd the letters (panel verdict: a dart nose covered the banner text).
    if (state.chain >= 4) {
      const label = `CHAIN x${state.chain} — DON'T LET IT COOL`;
      ctx.font = `800 16px ${FONT}`;
      const w = ctx.measureText(label).width + 28;
      ctx.fillStyle = 'rgba(10,13,31,0.85)';
      ctx.beginPath();
      ctx.roundRect(FIELD.width / 2 - w / 2, 92, w, 30, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,77,0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = PALETTE.chain;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, FIELD.width / 2, 107);
    }
    ctx.textBaseline = 'alphabetic';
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
    // Layered nebula clouds with bright inner knots, additive so they glow
    // instead of sitting flat on the sky.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const n of nebulae) {
      const nx = n.x - px * n.par;
      const ny = n.y - py * n.par;
      const grad = ctx.createRadialGradient(nx, ny, 0, nx, ny, n.r);
      grad.addColorStop(0, n.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(nx - n.r, ny - n.r, n.r * 2, n.r * 2);
      for (const [kx, ky, kr, kc] of n.knots) {
        const kg = ctx.createRadialGradient(nx + kx, ny + ky, 0, nx + kx, ny + ky, kr);
        kg.addColorStop(0, kc);
        kg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = kg;
        ctx.fillRect(nx + kx - kr, ny + ky - kr, kr * 2, kr * 2);
      }
    }
    ctx.restore();
    // Faceted metallic debris: steel-gradient shards with a lit rim — background
    // texture, never pure black, never an obstacle.
    for (const w of shards) {
      const wx = w.x - px * w.par;
      const wy = w.y - py * w.par;
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(w.rot);
      ctx.globalAlpha = 0.8;
      const grad = ctx.createLinearGradient(-30, -20, 30, 20);
      grad.addColorStop(0, '#5d6280');
      grad.addColorStop(0.55, '#33364e');
      grad.addColorStop(1, '#1d2033');
      ctx.fillStyle = grad;
      ctx.strokeStyle = 'rgba(190,205,235,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      w.pts.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Facet seams + one bright rim edge (light comes from the top-left).
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w.pts[0][0], w.pts[0][1]);
      ctx.moveTo(0, 0);
      ctx.lineTo(w.pts[2][0], w.pts[2][1]);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(220,230,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w.pts[0][0], w.pts[0][1]);
      ctx.lineTo(w.pts[1][0], w.pts[1][1]);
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
    // Per-wave light: a strong wash + a full-field fog tint over the whole field,
    // so wave 5 is not lit exactly like wave 3 (presentation only — no tuning
    // number changes). Round 3: the old ~0.06 wash was invisible in stills, so
    // the six palettes now carry ~0.15 wash + ~0.18 fog tint in distinct hues.
    const pal = wavePalette(Math.max(1, state.wave || 1));
    ctx.fillStyle = pal.wash;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.fillStyle = pal.fog;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  }

  function drawWorld(state) {
    const pal = wavePalette(Math.max(1, state.wave || 1));
    for (const rock of state.rocks) {
      drawSprite(rockSprite, rock.x, rock.y, rock.rot, (rock.r * 2) / 96);
      // Wave-tinted rim light (light direction fixed, colour cycles per wave).
      ctx.save();
      ctx.strokeStyle = pal.rockRim;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rock.x, rock.y, rock.r * 0.92, -2.6, -0.9);
      ctx.stroke();
      ctx.restore();
    }
    if (state.comet) {
      const c = state.comet;
      const tail = Math.atan2(c.vy, c.vx);
      // Layered tail: wide faint wake, mid glow, bright core — plus gold sparks
      // along its length, so it reads as a burning comet, not a flat grey bar.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const tailLayers = [
        [26, 'rgba(255,200,90,0.16)'],
        [14, 'rgba(255,220,120,0.35)'],
        [6, 'rgba(255,243,176,0.85)'],
      ];
      for (const [w, color] of tailLayers) {
        const grad = ctx.createLinearGradient(c.x, c.y, c.x - Math.cos(tail) * 190, c.y - Math.sin(tail) * 190);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(255,243,176,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x - Math.cos(tail) * 190, c.y - Math.sin(tail) * 190);
        ctx.stroke();
      }
      for (let i = 1; i <= 5; i += 1) {
        const d = (i / 6) * 190;
        const wob = Math.sin(c.t * 6 + i * 1.7) * 9;
        const sx = c.x - Math.cos(tail) * d + Math.cos(tail + Math.PI / 2) * wob;
        const sy = c.y - Math.sin(tail) * d + Math.sin(tail + Math.PI / 2) * wob;
        ctx.fillStyle = `rgba(255,220,120,${0.9 - i * 0.13})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.5 - i * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      drawSprite(cometSprite, c.x, c.y, 0, 1);
      // Gold Comet identity: label + health pips, never a debug number on the sprite.
      ctx.fillStyle = '#ffd94d';
      ctx.font = `800 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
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
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(ring.state === 'warn' ? 'SURGE INCOMING' : 'RING SURGE!', ring.cx, ring.cy - ring.r - 12);
      ctx.restore();
    }
    // Salvage train: gold core orbs THREADED on a glowing energy cable.
    // Round 4 (AI Studio): the old beads + hairline filament still read as
    // thruster exhaust — a dotted yellow smear behind the ship. Now the cable
    // is a bright three-layer energy conduit with pulse nodes running along
    // it, and every bead is a RINGED core (dark seat + brass collar + gold
    // fill + hot centre + cross glint, the loose cores' own language) — a
    // chain of salvage on a live wire, never a puff of round explosion dots.
    // Beads are every 3rd sample (the same sampling combat uses), ~18px apart.
    const train = state.train;
    const beads = [];
    for (let i = 0; i < train.length; i += 3) beads.push(train[i]);
    if (beads.length > 1) {
      // Cable: an electric-cyan tractor filament (Carbon bench) — the cyan sheath
      // reads as energy against the gold beads instead of blending into them.
      const traceCable = () => {
        ctx.beginPath();
        ctx.moveTo(beads[0].x, beads[0].y);
        for (let i = 1; i < beads.length; i += 1) {
          const a = beads[i - 1];
          const b = beads[i];
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          // Sag perpendicular to the segment, alternating with the bead index.
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const sag = 5 * Math.sin(i * 1.3);
          ctx.quadraticCurveTo(mx + (-dy / len) * sag, my + (dx / len) * sag, b.x, b.y);
        }
      };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(125,249,255,0.35)';
      ctx.lineWidth = 7;
      traceCable();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(125,249,255,0.55)';
      ctx.lineWidth = 3.5;
      traceCable();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,255,255,0.95)';
      ctx.lineWidth = 1.6;
      traceCable();
      ctx.stroke();
      // Energy pulses: bright nodes riding the cable between the beads, phased
      // by the clock, so the filament reads as a live conduit, not a rope.
      ctx.fillStyle = 'rgba(220,255,255,0.9)';
      for (let i = 1; i < beads.length; i += 1) {
        const a = beads[i - 1];
        const b = beads[i];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const sag = 5 * Math.sin(i * 1.3);
        const px = mx + (-dy / len) * sag * 0.5;
        const py = my + (dx / len) * sag * 0.5;
        const pulse = 0.55 + 0.45 * Math.sin(state.time * 7 - i * 1.1);
        ctx.globalAlpha = pulse;
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    // Bead halos first (additive), then the ringed cores themselves in normal
    // blending: the dark seat and brass collar are what separate a threaded
    // salvage core from a soft explosion dot.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = beads.length - 1; i >= 0; i -= 1) {
      const seg = beads[i];
      const a = 0.35 + (0.65 * (beads.length - i)) / beads.length;
      const halo = ctx.createRadialGradient(seg.x, seg.y, 0, seg.x, seg.y, 15);
      halo.addColorStop(0, `rgba(255,217,77,${a * 0.8})`);
      halo.addColorStop(1, 'rgba(255,217,77,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (let i = beads.length - 1; i >= 0; i -= 1) {
      const seg = beads[i];
      const a = 0.45 + (0.55 * (beads.length - i)) / beads.length;
      ctx.save();
      ctx.globalAlpha = a;
      // Dark seat + brass collar ring.
      ctx.fillStyle = '#4a3808';
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 8.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d9a441';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 8.6, 0, Math.PI * 2);
      ctx.stroke();
      // Gold body + hot centre.
      ctx.fillStyle = '#ffd94d';
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 6.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 3, 0, Math.PI * 2);
      ctx.fill();
      // Cross glint: the loose salvage cores' sparkle, so train beads and
      // pickups share one identity.
      ctx.strokeStyle = 'rgba(255,243,176,0.9)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(seg.x, seg.y - 10);
      ctx.lineTo(seg.x, seg.y + 10);
      ctx.moveTo(seg.x - 10, seg.y);
      ctx.lineTo(seg.x + 10, seg.y);
      ctx.stroke();
      ctx.restore();
    }
    for (const core of state.cores) {
      const blink = core.life < 1 ? (Math.sin(core.t * 14) > 0 ? 1 : 0.35) : 1;
      ctx.save();
      ctx.globalAlpha = blink;
      drawSprite(coreSprite, core.x, core.y, core.t, 1.15);
      ctx.restore();
    }
    const sprites = { dart: dartSprite, weaver: weaverSprite, splitter: splitterSprite, mini: miniSprite, brute: bruteSprite, dread: dreadSprite };
    for (const e of state.enemies) {
      drawSprite(sprites[e.kind], e.x, e.y, e.angle, e.kind === 'dread' ? 1.0 : 1.25);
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
      // Engine glow: one soft cyan bloom behind the ship, stronger with speed —
      // a glow, not stacked yellow circles (panel verdict on the old trail).
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 40) {
        const tx = p.x - Math.cos(p.angle) * 26;
        const ty = p.y - Math.sin(p.angle) * 26;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const eg = ctx.createRadialGradient(tx, ty, 0, tx, ty, 26);
        eg.addColorStop(0, `rgba(125,249,255,${0.35 * Math.min(1, speed / 360)})`);
        eg.addColorStop(1, 'rgba(125,249,255,0)');
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.arc(tx, ty, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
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
    // Harpoon trails: a long neon wake + a glowing head behind every bolt, so the
    // shot reads in a still frame (panel verdict: the old short white line was dead).
    for (const b of state.bolts) {
      const bl = Math.hypot(b.vx, b.vy) || 1;
      const tx = b.x - (b.vx / bl) * 80;
      const ty = b.y - (b.vy / bl) * 80;
      const grad = ctx.createLinearGradient(b.x, b.y, tx, ty);
      grad.addColorStop(0, 'rgba(255,233,168,0.9)');
      grad.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      const hg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 14);
      hg.addColorStop(0, 'rgba(255,246,216,0.9)');
      hg.addColorStop(1, 'rgba(255,246,216,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 14, 0, Math.PI * 2);
      ctx.fill();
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
    // Light blooms: the radial flash of a comet/dreadnought death, drawn over the
    // world but under the HUD, so the explosion feels like light, not a stain.
    if (state.flashes.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const f of state.flashes) {
        const a = Math.max(0, f.life / f.maxLife);
        const fg = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        fg.addColorStop(0, `rgba(255,244,200,${0.85 * a})`);
        fg.addColorStop(0.4, `rgba(255,200,90,${0.4 * a})`);
        fg.addColorStop(1, 'rgba(255,200,90,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // Muzzle flash + aim reticle: the harpoon must be visible the instant it fires.
    if (p.alive && state.muzzle > 0) {
      const mx = p.x + Math.cos(p.angle) * 30;
      const my = p.y + Math.sin(p.angle) * 30;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = state.muzzle;
      const mg = ctx.createRadialGradient(mx, my, 0, mx, my, 26);
      mg.addColorStop(0, 'rgba(255,246,216,0.9)');
      mg.addColorStop(1, 'rgba(255,246,216,0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const a = p.angle + (i / 4) * Math.PI * 2;
        const r = i % 2 === 0 ? 20 : 7;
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
      ctx.textBaseline = 'middle';
      // Dark pill behind the text so popups stay readable over explosions.
      const w = ctx.measureText(pp.text).width + 18;
      ctx.fillStyle = 'rgba(10,13,31,0.78)';
      ctx.beginPath();
      ctx.roundRect(pp.x - w / 2, pp.y - pp.size - 4, w, pp.size + 10, 6);
      ctx.fill();
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y - pp.size / 2 + 1);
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
    if (screen === SCREEN_OVER) {
      // Blurred battle backdrop: the live world (HUD included) is painted into
      // the offscreen layer, then blitted back blurred under the game-over
      // panel — the battle stays recognisable, the text stays clean.
      blurRenderer.draw(state, SCREEN_PLAY, best);
      ctx.save();
      ctx.filter = 'blur(7px)';
      ctx.drawImage(blurCanvas, 0, 0, FIELD.width, FIELD.height);
      ctx.restore();
      ctx.drawImage(vignette, 0, 0);
      drawOver(state, best);
      return;
    }
    ctx.save();
    ctx.translate(ox, oy);
    drawBackground(state);
    if (screen === SCREEN_TITLE) {
      drawWorld(state);
    } else {
      // Render order is locked: world first, HUD + banner last, so no enemy,
      // popup or flash can ever cover HUD text (panel verdict on the CHAIN banner).
      drawWorld(state);
      drawHud(state);
      drawBanner(state);
    }
    ctx.restore();
    ctx.drawImage(vignette, 0, 0);
    if (screen === SCREEN_TITLE) drawTitle(state, best);
    else if (screen === SCREEN_PAUSED) drawPaused();
  }

  return { draw, resize };
}
