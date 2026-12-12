/** 画风检查第二步：全部地图批量截图（每张一张全图概览）
 *  用法：node tools/_shot_style_audit.mjs  （需 vite:5288 与无头 Chrome:9223 已启动）
 *  切图方式：改 localStorage 存档 mapId 后 reload（不改游戏代码），与 _shot_xiqi.mjs 同管线 */
const DEBUG_PORT = 9223;
const GAME_URL = 'http://localhost:5288/';
const OUT_DIR = 'tools/_audit_shots';
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(ROOT, OUT_DIR), { recursive: true });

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

// 地图清单与 grid 尺寸（从 iso json 读，计算全图概览的 zoom 与视口中心）
const MAPS = ['taoyuan','zhaoge','wild_heifeng','wild_luanzang','wild_shanxiao','difu','wild_yunmeng','wild_kunlun','yuxugong','chentangguan','qianyuan','jinaodao','fengmingshan','xidacamp','jiepaiguan','yanshan','zhongnanshan','lintongguan','chuanyunguan','mianchi','jizhou','meishan','sanxiandao','emeishan','beihai','zhaixinglou','nvwagong','sishuiguan','panxi','juelongling'];
const JSON_FILE = { taoyuan:'taoyuan', zhaoge:'zhaoge', wild_heifeng:'wild_heifeng', wild_luanzang:'wild_luanzang', wild_shanxiao:'wild_shanxiao', difu:'difu', wild_yunmeng:'wild_yunmeng', wild_kunlun:'wild_kunlun', yuxugong:'yuxugong', chentangguan:'chentangguan', qianyuan:'qianyuan', jinaodao:'jinaodao', fengmingshan:'fengmingshan', xidacamp:'xidacamp', jiepaiguan:'jiepaiguan', yanshan:'yanshan', zhongnanshan:'zhongnanshan', lintongguan:'lintongguan', chuanyunguan:'chuanyunguan', mianchi:'mianchi', jizhou:'jizhou', meishan:'meishan', sanxiandao:'sanxiandao', emeishan:'emeishan', beihai:'beihai', zhaixinglou:'zhaixinglou', nvwagong:'nvwagong', sishuiguan:'sishuiguan', panxi:'panxi', juelongling:'juelongling' };
const meta = {};
for (const m of MAPS) {
  const j = JSON.parse(readFileSync(join(ROOT, 'public/assets/art/iso', `${JSON_FILE[m]}.json`), 'utf-8'));
  meta[m] = { w: j.size.width, h: j.size.height, ox: j.grid.ox, oy: j.grid.oy, cols: j.grid.cols, rows: j.grid.rows, name: j.tagline ?? '' };
}

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: GAME_URL });
await sleep(4000);
for (let i = 0; i < 10; i++) {
  if (await evalJs('!!window.__shanhai').catch(() => false)) break;
  await sleep(1500);
}
// 开新档
await evalJs(`(async () => {
  const input = document.querySelector('input.name-input, input');
  if (input && !input.value) { input.value = '冒烟侠'; input.dispatchEvent(new Event('input', { bubbles: true })); }
  const btn = [...document.querySelectorAll('button')].find(b => /开始冒险|继续/.test(b.textContent.replace(/\\s+/g, '')));
  btn?.click();
  await new Promise(r => setTimeout(r, 3500));
  return true;
})()`);

let done = 0;
const fresh = MAPS.filter(m => !(existsSync(join(ROOT, OUT_DIR, `${m}.png`)) && statSync(join(ROOT, OUT_DIR, `${m}.png`)).size > 20000));
console.log('已存在跳过:', MAPS.length - fresh.length, '张，待拍:', fresh.length);
for (const m of fresh) {
  const meta1 = meta[m];
  const cx = meta1.ox + (meta1.cols / 2 - meta1.rows / 2) * 32;
  const cy = meta1.oy + (meta1.cols / 2 + meta1.rows / 2) * 16;
  const zoom = Math.max(0.14, Math.min(0.75, 1350 / meta1.w, 620 / meta1.h));
  // 改存档切图
  await evalJs(`(() => {
    const s = window.__shanhai;
    const gs = s.state();
    gs.mapId = '${m}';
    gs.px = ${Math.round(cx)}; gs.py = ${Math.round(cy)};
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
  const cur = await evalJs(`window.__shanhai?.state?.().mapId ?? '?'`).catch(() => '?');
  if (cur !== m) {
    console.log(`[跳过] ${m}: 当前地图 ${cur}（落点可能不可达或切图失败）`);
    continue;
  }
  await evalJs(`(async () => {
    const s = window.__shanhai;
    s.teleport(${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 350));
    s.view(${zoom.toFixed(3)}, ${Math.round(cx)}, ${Math.round(cy)});
    await new Promise(r => setTimeout(r, 1200));
    return true;
  })()`);
  await sleep(600);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(ROOT, OUT_DIR, `${m}.png`), Buffer.from(shot.result.data, 'base64'));
  done++;
  console.log(`[完成 ${done}/${MAPS.length}] ${m} (zoom ${zoom.toFixed(2)})`);
}
console.log('all done:', done, 'shots');
ws.close();
process.exit(0);
