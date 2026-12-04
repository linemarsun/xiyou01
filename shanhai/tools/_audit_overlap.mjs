#!/usr/bin/env node
/** 屏幕空间贴图重叠审计：把每张贴图的真实内容 bbox 投影到等距屏幕两两求交。
 *  用法：node tools/_audit_overlap.mjs <mapId> [阈值px²]  （默认 30000） */
import fs from 'node:fs';
import { PNG } from 'pngjs';
const id = process.argv[2] ?? 'taoyuan';
const TH = Number(process.argv[3] ?? 30000);
const j = JSON.parse(fs.readFileSync(`public/assets/art/iso/${id}.json`, 'utf8'));
const TW = 64, TH2 = 32;
const cache = {};
function bbox(f) {
  if (cache[f]) return cache[f];
  try {
    const p = PNG.sync.read(fs.readFileSync('public/assets/art/iso/' + f));
    let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
      if (p.data[(y * p.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return (cache[f] = x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1 });
  } catch { return (cache[f] = null); }
}
function cand(it) {
  const t = it.type, f = it.facing || '', v = it.variant || '';
  if (t === 'house') {
    return ['city/house_9x9_' + f + (v ? '_' + v : '') + '.png', 'city/house_9x9_' + f + '.png', 'house_9x9_' + f + '.png']
      .filter((x) => fs.existsSync('public/assets/art/iso/' + x));
  }
  const l = [];
  if (f) l.push('city/' + t + '_' + f + '.png', t + '_' + f + '.png');
  l.push('city/' + t + '.png', t + '.png');
  return l.filter((x) => fs.existsSync('public/assets/art/iso/' + x));
}
const BIG = new Set(['house', 'hall', 'bell_tower', 'palace_hall', 'palace_hall_s', 'pagoda', 'monument', 'gate_keep', 'palace_gate', 'palace_corner']);
const arts = [];
for (const it of j.items) {
  if (it.type.startsWith('ground_') || !BIG.has(it.type)) continue;
  for (const c of cand(it)) {
    const bb = bbox(c);
    if (bb) {
      const sx = ((it.gx + it.w - 1) - (it.gy + it.h - 1)) * TW / 2;
      const sy = ((it.gx + it.w - 1) + (it.gy + it.h - 1) + 2) * TH2 / 2;
      arts.push({ t: it.type, gx: it.gx, gy: it.gy, x0: sx - bb.w / 2, x1: sx + bb.w / 2, y0: sy - bb.h, y1: sy, depth: it.gx + it.w - 1 + it.gy + it.h - 1 });
      break;
    }
  }
}
let n = 0;
console.log(`== ${id}：非民居类屏幕重叠 > ${TH / 1000}k px² ==`);
for (let a = 0; a < arts.length; a++) for (let b = a + 1; b < arts.length; b++) {
  const A = arts[a], B = arts[b];
  if (A.t === 'house' && B.t === 'house') continue;
  if (A.t === 'palace_corner' && B.t === 'palace_corner') continue;
  const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
  const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  if (ox > 0 && oy > 0 && ox * oy > TH) {
    const f = A.depth > B.depth ? A : B, k = f === A ? B : A;
    console.log(`  ${k.t}(${k.gx},${k.gy}) 被 ${f.t}(${f.gx},${f.gy}) 压 ${Math.round(ox * oy / 1000)}k`);
    n++;
  }
}
const hs = arts.filter((a) => a.t === 'house');
let m = 0, worst = 0;
for (let a = 0; a < hs.length; a++) for (let b = a + 1; b < hs.length; b++) {
  const A = hs[a], B = hs[b];
  const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  if (ox > 0 && oy > 0) { m++; worst = Math.max(worst, ox * oy); }
}
console.log(`非民居重叠 ${n} 处；民居两两重叠 ${m} 对（最严重 ${Math.round(worst / 1000)}k，属等距前后遮挡）`);
