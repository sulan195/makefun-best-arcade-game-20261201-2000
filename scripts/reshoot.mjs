// Headless screenshot reshoot for GLOWMOTH SALVAGE (?shot=cover|play|surge|over).
// Serves game/ over HTTP, loads each shot in headless Chromium via CDP, waits for
// window.__shotReady, captures 1280x720 JPEG (quality 82, <=256 KiB) into
// screenshots/<n>-<name>.jpg. No DOM in the game is touched by this script beyond
// the shot flag the game itself sets. Usage:
//   node scripts/reshoot.mjs [port]   (default port 8123)
// Requires: chromium binary from ~/.cache/ms-playwright (chromium_headless_shell).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const GAME = join(ROOT, 'game');
const SHOTS = [['1-cover', 'cover'], ['2-play', 'play'], ['3-surge', 'surge'], ['4-over', 'over']];
const PORT = Number(process.argv[2] || '8123');
const CHROME = resolve(process.env.HOME, '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const CHROME_FULL = resolve(process.env.HOME, '.cache/ms-playwright/chromium-1255/chrome-linux/chrome');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(GAME, pathname.slice(1)));
  if (!file.startsWith(GAME)) { res.writeHead(403); res.end(); return; }
  try {
    const data = readFileSync(file);
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  console.log(`serving game/ on http://127.0.0.1:${PORT}`);
  const debugPort = 9333;
  const chrome = spawn(CHROME, [
    '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${debugPort}`, `--window-size=1280,720`, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    // Wait for the DevTools endpoint.
    let targets = null;
    for (let i = 0; i < 50; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        targets = await res.json();
        break;
      } catch { await sleep(200); }
    }
    if (!targets) throw new Error('chrome DevTools endpoint never came up');
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolveWs, rejectWs) => { ws.onopen = resolveWs; ws.onerror = rejectWs; });
    let msgId = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    };
    const send = (method, params) => new Promise((resolveSend) => {
      const id = ++msgId;
      pending.set(id, resolveSend);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    mkdirSync(join(ROOT, 'screenshots'), { recursive: true });
    for (const [file, shot] of SHOTS) {
      await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?shot=${shot}` });
      // Wait for the game's own ready flag (staged frame painted twice).
      let ready = false;
      for (let i = 0; i < 100; i += 1) {
        const r = await send('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true });
        if (r?.result?.result?.value) { ready = true; break; }
        await sleep(100);
      }
      if (!ready) throw new Error(`shot ${shot} never became ready`);
      const shotRes = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      const buf = Buffer.from(shotRes.result.data, 'base64');
      const out = join(ROOT, 'screenshots', `${file}.jpg`);
      writeFileSync(out, buf);
      console.log(`${file}.jpg ${buf.length} bytes sha256 ${await sha256(buf)}`);
    }
    ws.close();
  } finally {
    chrome.kill();
    server.close();
  }
}

async function sha256(buf) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(buf).digest('hex');
}

main().catch((e) => { console.error(e); process.exit(1); });
