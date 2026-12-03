/** CDP 截图：朝歌参考图重排验证（全城俯瞰 + 官署区 + 运河桥 + 宫前广场） */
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
// 等待游戏调试 API 就绪（vite 冷启动时较慢）
for (let i = 0; i < 10; i++) {
  const ready = await evalJs('!!window.__shanhai').catch(() => false);
  if (ready) break;
  await sleep(1500);
}
await evalJs(`(async () => {
  const input = document.querySelector('input.name-input, input');
  if (input && !input.value) { input.value = '冒烟侠'; input.dispatchEvent(new Event('input', { bubbles: true })); }
  [...document.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, '').includes('开始冒险'))?.click();
  await new Promise(r => setTimeout(r, 3500));
  return true;
})()`);

// 朝歌城 128×128 → 世界 8192×4096（ox=4096）；tile(gx,gy) → (4096+(gx-gy)*32, 16+(gx+gy)*16)
// 视野：全城俯瞰（zoom 0.34）/ 官署楼阁区 / 御河主桥 / 宫前广场+宫城
const PARK = [4096, 2108];   // 比干旁出生点（NPC tile(64,58) 南侧）
const shots = [
  ['_zg_overview', 0.34, 4096, 2064],  // 全城中心 tile(64,64)
  ['_zg_guanqu', 0.72, 6150, 2150],    // 官署楼阁区（大殿(94,42)+鼓楼(102,21)对角布局）
  ['_zg_bridge', 0.9, 4096, 2576],     // 御河主桥（tile(64,96)）
  ['_zg_palace', 0.7, 4096, 1776],     // 宫前广场（tile(64,46)）
];
for (const [name, zoom, vx, vy] of shots) {
  await evalJs(`(async () => {
    const s = window.__shanhai;
    s.teleport(${PARK[0]}, ${PARK[1]});
    await new Promise(r => setTimeout(r, 350));
    s.view(${zoom}, ${vx}, ${vy});
    await new Promise(r => setTimeout(r, 1100));
    return true;
  })()`);
  await sleep(450);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`tools/${name}.png`, Buffer.from(shot.result.data, 'base64'));
  console.log(`[完成] ${name}`);
}
console.log('all done');
ws.close();
process.exit(0);
