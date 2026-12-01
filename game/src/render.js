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
  }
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
  const shipSprite = sprite(96, (g) => {
    g.shadowColor = '#7df9ff';
    g.shadowBlur = 14;
    g.fillStyle = '#0e2f3d';
    g.strokeStyle = '#062028';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(30, 0);
    g.lineTo(-14, -26);
    g.lineTo(-24, -8);
    g.lineTo(-10, 0);
    g.lineTo(-24, 8);
    g.lineTo(-14, 26);
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#7df9ff';
    g.beginPath();
    g.moveTo(34, 0);
    g.lineTo(-6, -12);
    g.lineTo(-16, 0);
    g.lineTo(-6, 12);
    g.closePath();
    g.fill();
    glowCircle(g, 12, 'rgba(234,255,255,0.95)', 'rgba(125,249,255,0)');
  });
  const dartSprite = sprite(72, (g) => {
    g.shadowColor = '#ff4d6d';
    g.shadowBlur = 12;
    g.fillStyle = '#ff4d6d';
    g.strokeStyle = '#4d0a18';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(26, 0);
    g.lineTo(-8, -18);
    g.lineTo(-20, 0);
    g.lineTo(-8, 18);
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#ffd7de';
    g.beginPath();
    g.arc(6, 0, 5, 0, Math.PI * 2);
    g.fill();
  });
  const weaverSprite = sprite(80, (g) => {
    g.shadowColor = '#ff8c42';
    g.shadowBlur = 12;
    g.fillStyle = '#ff8c42';
    g.strokeStyle = '#4d2200';
    g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 24;
      const y = Math.sin(a) * 24;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#ffe1c2';
    g.beginPath();
    g.arc(0, 0, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#4d2200';
    g.beginPath();
    g.arc(0, 0, 3.5, 0, Math.PI * 2);
    g.fill();
  });
  const splitterSprite = sprite(104, (g) => {
    g.shadowColor = '#c86bff';
    g.shadowBlur = 14;
    g.fillStyle = '#c86bff';
    g.strokeStyle = '#2a0a4d';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, 30, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = '#efe0ff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -30);
    g.lineTo(0, 30);
    g.moveTo(-26, -15);
    g.lineTo(26, 15);
    g.moveTo(-26, 15);
    g.lineTo(26, -15);
    g.stroke();
    g.fillStyle = '#efe0ff';
    g.beginPath();
    g.arc(0, 0, 7, 0, Math.PI * 2);
    g.fill();
  });
  const miniSprite = sprite(48, (g) => {
    g.shadowColor = '#ff5ce1';
    g.shadowBlur = 10;
    g.fillStyle = '#ff5ce1';
    g.strokeStyle = '#4d0a44';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(14, 0);
    g.lineTo(0, -14);
    g.lineTo(-14, 0);
    g.lineTo(0, 14);
    g.closePath();
    g.fill();
    g.stroke();
  });
  const bruteSprite = sprite(160, (g) => {
    g.shadowColor = '#ff2e4d';
    g.shadowBlur = 16;
    g.fillStyle = '#a31328';
    g.strokeStyle = '#3d050f';
    g.lineWidth = 4;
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
    g.fillStyle = '#ff2e4d';
    g.beginPath();
    g.arc(0, 0, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffd7de';
    g.beginPath();
    g.arc(0, 0, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3d050f';
    g.beginPath();
    g.arc(0, 0, 6, 0, Math.PI * 2);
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
  const boltSprite = sprite(48, (g) => {
    glowCircle(g, 14, 'rgba(255,233,168,0.9)', 'rgba(255,233,168,0)');
    g.fillStyle = '#fff6d8';
    g.beginPath();
    g.ellipse(0, 0, 16, 4, 0, 0, Math.PI * 2);
    g.fill();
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
  const cometSprite = sprite(96, (g) => {
    glowCircle(g, 30, 'rgba(255,243,176,0.95)', 'rgba(255,243,176,0)');
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, 0, 12, 0, Math.PI * 2);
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
    // Top-left: hull lives as little moths.
    panel(14, 12, 168, 46);
    ctx.fillStyle = PALETTE.brass;
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('HULL', 28, 30);
    for (let i = 0; i < 5; i += 1) {
      const x = 78 + i * 20;
      const y = 35;
      ctx.save();
      ctx.globalAlpha = i < p.lives ? 1 : 0.22;
      ctx.translate(x, y);
      ctx.scale(0.32, 0.32);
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
      ctx.fillStyle = '#3a2f10';
      ctx.font = `800 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${c.hp}`, c.x, c.y + 4);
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
    // Salvage train: the visible chain, gold and glowing.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const train = state.train;
    for (let i = train.length - 1; i >= 0; i -= 1) {
      const seg = train[i];
      const a = 0.3 + (0.7 * (train.length - i)) / train.length;
      ctx.fillStyle = `rgba(255,217,77,${a * 0.85})`;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, 11 - (i / train.length) * 5, 0, Math.PI * 2);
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
    for (const b of state.bolts) {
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
    for (const pp of state.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, pp.life * 1.6);
      ctx.fillStyle = pp.color;
      ctx.font = `800 ${pp.size}px ${FONT}`;
      ctx.textAlign = 'center';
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
    ctx.font = `800 58px ${FONT_DISPLAY}`;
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
