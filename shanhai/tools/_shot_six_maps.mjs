/** 打样期六图验证截图：主线六图全图概览 + 临潼关西口特写（新搭桥路牌） */
const DEBUG_PORT = 9223;
const GAME_URL = 'http://localhost:5288/';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(ROOT, 'tools/_audit_shots'), { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res) => pending.set(id, res));
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SIX = ['taoyuan', 'wild_heifeng', 'wild_shanxiao', 'lintongguan', 'wild_kunlun', 'yuxugong'];
const meta = {};
for (const m of SIX) {
  const j = JSON.parse(readFileSync(join(ROOT, 'public/assets/art/iso', `${m}.json`), 'utf-8'));
  meta[m] = { w: j.size.width, h: j.size.height, ox: j.grid.ox, oy: j.grid.oy, cols: j.grid.cols, rows: j.grid.rows };
}

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: GAME_URL });
await sleep(4000);
for (let i = 0; i < 10; i++) {
  if (await evalJs('!!window.__shanhai').catch(() => false)) break;
  await sleep(1500);
}
await evalJs(`(async () => {
  const input = document.querySelector('input.name-input, input');
  if (input && !input.value) { input.value = '冒烟侠'; input.dispatchEvent(new Event('input', { bubbles: true })); }
  const btn = [...document.querySelectorAll('button')].find(b => /开始冒险|继续/.test(b.textContent.replace(/\\s+/g, '')));
  btn?.click();
  await new Promise(r => setTimeout(r, 3500));
  return true;
})()`);

async function goto(m, cx, cy, zoom) {
  await evalJs(`(() => {
    const s = window.__shanhai;
    const gs = s.state();
    gs.mapId = '${m}'; gs.px = ${Math.round(cx)}; gs.py = ${Math.round(cy)};
    localStorage.setItem('shanhai-save-1', JSON.stringify(gs));
    return 'OK';
  })()`);
  await send('Page.navigate', { url: GAME_URL });
  await sleep(4200);
  for (let i = 0; i < 10; i++) {
    if (await evalJs('!!window.__shanhai').catch(() => false)) break;
    await sleep(1500);
  }
  await evalJs(`(async () => {
    const btn = [...document.querySelectorAll('button')].find(b => /继续/.test(b.textContent.replace(/\\s+/g, '')));
    btn?.click();
    await new Promise(r => setTimeout(r, 3000));
    return true;
  })()`);
  for (let i = 0; i < 10; i++) {
    if (await evalJs('!!(window.__shanhai && window.__shanhai.teleport)').catch(() => false)) break;
    await sleep(1500);
  }
  const cur = await evalJs(`window.__shanhai?.state?.().mapId ?? '?'`).catch(() => '?');
  if (cur !== m) { console.log(`[跳过] ${m}: 实际 ${cur}`); return false; }
  await evalJs(`(async () => {
    const s = window.__shanhai;
    s.teleport(${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 350));
    s.view(${zoom}, ${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 1200));
    return true;
  })()`);
  await sleep(600);
  return true;
}

for (const m of SIX) {
  const mt = meta[m];
  const cx = mt.ox + (mt.cols / 2 - mt.rows / 2) * 32;
  const cy = mt.oy + (mt.cols / 2 + mt.rows / 2) * 16;
  const zoom = Math.max(0.14, Math.min(0.75, 1350 / mt.w, 620 / mt.h));
  if (await goto(m, cx, cy, zoom)) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(ROOT, 'tools/_audit_shots', `six_${m}.png`), Buffer.from(shot.result.data, 'base64'));
    console.log(`[概览] ${m} zoom=${zoom.toFixed(2)}`);
  }
}

// 临潼关西口特写：白骨洞西口 (1,55) 格 → 世界坐标，验证新搭桥路牌
const lg = meta.lintongguan;
const gx = 1 + 6, gy = 55; // 稍微往图内偏移看路牌
const px = lg.ox + (gx - gy) * 32;
const py = lg.oy + (gx + gy) * 16;
if (await goto('lintongguan', px, py, 0.62)) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, 'tools/_audit_shots', 'six_lintongguan_westgate.png'), Buffer.from(shot.result.data, 'base64'));
  console.log('[特写] lintongguan 西口');
}
console.log('all done');
ws.close();
process.exit(0);
