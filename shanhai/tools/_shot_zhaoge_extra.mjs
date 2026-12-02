/** CDP 截图：朝歌朝向/重叠专项验证（东门坊 / 西门坊 / 市楼横巷 / 官署区 / 宫城内部） */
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
  const ready = await evalJs('!!window.__shanhai && typeof window.__shanhai.teleport === "function"').catch(() => false);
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

// tile(gx,gy) → 世界 (4096+(gx-gy)*32, 16+(gx+gy)*16)
const PARK = [4096, 2108];
const t = (gx, gy) => [4096 + (gx - gy) * 32, 16 + (gx + gy) * 16];
const shots = [
  ['_zg_dongmen', 0.75, ...t(108, 58)],   // 东门城台 + 东南坊西侧民居（原 sw 朝向区）
  ['_zg_ximen', 0.75, ...t(14, 62)],      // 西门城台 + 西南坊民居
  ['_zg_shilou', 0.85, ...t(58, 84)],     // 市楼(53,68) + 横巷双坊门 + 酒池
  ['_zg_gongnei', 0.8, ...t(64, 32)],     // 宫城内部：主殿/配殿/白塔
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
