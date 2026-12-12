/** 画风检查第三步：可疑点局部特写（放大到 0.5-0.7 zoom 看贴图细节） */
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

const meta = {};
for (const m of ['chentangguan', 'panxi', 'wild_kunlun', 'qianyuan', 'chuanyunguan', 'emeishan', 'wild_shanxiao']) {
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

// 每个可疑点: [map, tileGx, tileGy, zoom, filename]
const SPOTS = [
  ['chentangguan', 34, 30, 0.62, '_audit_shots/z_chentangguan_house'],   // 左上白屋区域
  ['chentangguan', 52, 62, 0.62, '_audit_shots/z_chentangguan_mid'],    // 中部白屋区域
  ['panxi', 20, 16, 0.62, '_audit_shots/z_panxi_house'],                // 左上白屋
  ['wild_kunlun', 40, 40, 0.5, '_audit_shots/z_kunlun_trees'],          // 蓝白树
  ['qianyuan', 40, 40, 0.5, '_audit_shots/z_qianyuan_trees'],           // 蓝白树
  ['emeishan', 44, 44, 0.5, '_audit_shots/z_emeishan_trees'],           // 蓝白树
  ['chuanyunguan', 36, 20, 0.55, '_audit_shots/z_chuanyunguan_water'],  // 亮蓝水
  ['wild_shanxiao', 40, 40, 0.5, '_audit_shots/z_shanxiao_trees'],      // 蓝白树对照
];
let first = true;
for (const [m, gx, gy, zoom, name] of SPOTS) {
  const meta1 = meta[m];
  const cx = meta1.ox + (gx - gy) * 32;
  const cy = meta1.oy + (gx + gy) * 16;
  if (first) {
    // 首次：开新档并存到第一张图
    await evalJs(`(async () => {
      const input = document.querySelector('input.name-input, input');
      if (input && !input.value) { input.value = '冒烟侠'; input.dispatchEvent(new Event('input', { bubbles: true })); }
      const btn = [...document.querySelectorAll('button')].find(b => /开始冒险|继续/.test(b.textContent.replace(/\\s+/g, '')));
      btn?.click();
      await new Promise(r => setTimeout(r, 3500));
      const s = window.__shanhai;
      const gs = s.state();
      gs.mapId = '${m}'; gs.px = ${Math.round(cx)}; gs.py = ${Math.round(cy)};
      localStorage.setItem('shanhai-save-1', JSON.stringify(gs));
      return 'OK';
    })()`);
    await send('Page.navigate', { url: GAME_URL });
    await sleep(4500);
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
    first = false;
  } else {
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
  }
  const cur = await evalJs(`window.__shanhai?.state?.().mapId ?? '?'`).catch(() => '?');
  if (cur !== m) { console.log(`[跳过] ${m}: 实际 ${cur}`); continue; }
  await evalJs(`(async () => {
    const s = window.__shanhai;
    s.teleport(${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 350));
    s.view(${zoom}, ${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 1200));
    return true;
  })()`);
  await sleep(600);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, 'tools', `${name}.png`), Buffer.from(shot.result.data, 'base64'));
  console.log(`[完成] ${name}`);
}
console.log('all done');
ws.close();
process.exit(0);
