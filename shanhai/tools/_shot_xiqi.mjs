/** CDP 截图：西岐城重做验证（全城俯瞰 / 宫城 / 石狮广场 / 官署 / 御河桥 / 市集横巷）
 *  切图方式：改 localStorage 存档的 mapId/px/py 后 reload（不改游戏代码）。
 *  用法：node tools/_shot_xiqi.mjs   （需先起 vite:5290 与无头 Chrome:9223） */
const DEBUG_PORT = 9223;
const GAME_URL = 'http://localhost:5290/';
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
const { writeFileSync } = await import('node:fs');

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: GAME_URL });
await sleep(4000);
for (let i = 0; i < 10; i++) {
  const ready = await evalJs('!!window.__shanhai').catch(() => false);
  if (ready) break;
  await sleep(1500);
}
// 1) 先开新档（生成合法存档结构），2) 改 mapId/落点，3) reload 后点「继续」
await evalJs(`(async () => {
  const input = document.querySelector('input.name-input, input');
  if (input && !input.value) { input.value = '冒烟侠'; input.dispatchEvent(new Event('input', { bubbles: true })); }
  const btn = [...document.querySelectorAll('button')].find(b => /开始冒险|继续/.test(b.textContent.replace(/\\s+/g, '')));
  btn?.click();
  await new Promise(r => setTimeout(r, 3500));
  return true;
})()`);
const patched = await evalJs(`(() => {
  const s = window.__shanhai;
  if (!s?.state) return 'NO_STATE';
  const gs = s.state();               // 活的 GameState（新档已在朝歌）
  gs.mapId = 'taoyuan';
  gs.px = 4928; gs.py = 1392;          // 姜子牙旁 tile(56,30)
  localStorage.setItem('shanhai-save-1', JSON.stringify(gs));
  return 'OK ' + Object.keys(gs).length;
})()`);
console.log('存档改写:', patched);
await send('Page.navigate', { url: GAME_URL });
await sleep(5000);
for (let i = 0; i < 12; i++) {
  const ready = await evalJs('!!window.__shanhai').catch(() => false);
  if (ready) break;
  await sleep(1500);
}
await evalJs(`(async () => {
  const btn = [...document.querySelectorAll('button')].find(b => /继续/.test(b.textContent.replace(/\\s+/g, '')));
  btn?.click();
  await new Promise(r => setTimeout(r, 3500));
  return true;
})()`);
for (let i = 0; i < 12; i++) {
  const ok = await evalJs('!!(window.__shanhai && window.__shanhai.teleport)').catch(() => false);
  if (ok) break;
  await sleep(1500);
}
console.log('当前地图:', await evalJs('window.__shanhai?.state?.().mapId ?? window.__shanhai?.info?.().mapId ?? "?"').catch(() => '?'));

// 西岐 128×128 → 世界 8192×4096（ox=4096）；tile(gx,gy) → (4096+(gx-gy)*32, 16+(gx+gy)*16)
const PARK = [4928, 1392];
const shots = [
  ['_xq_overview', 0.34, 4096, 2064],  // 全城中心 tile(64,64)
  ['_xq_palace', 0.7, 4032, 1008],     // 金瓦宫城（西北）tile(30,32)
  ['_xq_plaza', 0.9, 5184, 1328],      // 石狮广场 tile(58,24)
  ['_xq_guanshu', 0.8, 6592, 1808],    // 官署楼阁（东北）tile(95,17)
  ['_xq_bridge', 0.85, 3200, 2448],    // 御河主桥 tile(62,90)
  ['_xq_market', 0.9, 3712, 2128],     // 市集横巷 tile(60,72)
];
for (const [name, zoom, vx, vy] of shots) {
  await evalJs(`(async () => {
    const s = window.__shanhai;
    s.teleport(${PARK[0]}, ${PARK[1]});
    await new Promise(r => setTimeout(r, 350));
    s.view(${zoom}, ${vx}, ${vy});
    await new Promise(r => setTimeout(r, 1200));
    return true;
  })()`);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`tools/${name}.png`, Buffer.from(shot.result.data, 'base64'));
  console.log(`[完成] ${name}`);
}
console.log('all done');
ws.close();
process.exit(0);
