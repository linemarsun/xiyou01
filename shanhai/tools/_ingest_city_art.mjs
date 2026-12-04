#!/usr/bin/env node
/**
 * 朝歌/西岐参考图风格专用素材入库（iso/city/ 专用线，2026-12-01）。
 *
 * 源图：AI 图生图产物（generated-images/，风格参考 = 用户提供的古都参考图 map_01.jpg）
 * 产物：public/assets/art/iso/city/*.png —— 渲染层 isoModuleCandidates/isoHouseCandidates
 *       对 mapId ∈ {zhaoge, taoyuan} 前置 city/ 候选，缺图自动回落公共贴图。
 *
 * 规格：city 版画布与公共版逐像素一致（锚点 anchor.set(0.5,1) 语义直接复用）；
 *       草/石/水变体与合院 v2/v3 由脚本做色差派生（渲染层另有 tint 抖动叠加）。
 * 用法：node tools/_ingest_city_art.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const GEN = path.join(ROOT, '..', 'generated-images');
const ISO = path.join(ROOT, 'public', 'assets', 'art', 'iso');
const CITY = path.join(ISO, 'city');
fs.mkdirSync(CITY, { recursive: true });

function loadPng(p) { return PNG.sync.read(fs.readFileSync(p)); }
/** filterType 0 是本仓库 PNG 编码契约：回归测试的轻量解码器只认逐行 filter 0 */
function savePng(png, p) { fs.writeFileSync(p, PNG.sync.write(png, { filterType: 0 })); }

function removeWhiteBg(png, thr = 238) {
  const { width: W, height: H, data } = png;
  const idx = (x, y) => (y * W + x) * 4;
  const isWhite = (i) => data[i] >= thr && data[i + 1] >= thr && data[i + 2] >= thr;
  const visited = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) stack.push(x, 0, x, H - 1);
  for (let y = 0; y < H; y++) stack.push(0, y, W - 1, y);
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const k = y * W + x;
    if (visited[k]) continue;
    const i = idx(x, y);
    if (!isWhite(i)) continue;
    visited[k] = 1;
    data[i + 3] = 0;
    stack.push(x + 1, y, x - 1, y, x, y - 1, x - 1, y, x + 1, y);
  }
  // 封闭白底残留：屋脊凹槽等处被构件完全包围、与图外不连通的 AI 背景缺口。
  // 洪泛填充够不到、白边侵蚀也只处理与透明相邻的像素——按连通块整体清除。
  // 判据：整块所有像素 min(r,g,b) ≥ 240（AI 纯白背景；构件浅色墙受手绘光影
  // 影响不会整块 ≥240），面积 ≤ 12000px（大块浅色构件区不会误伤）。
  const nearWhite = (i) => Math.min(data[i], data[i + 1], data[i + 2]) >= 240;
  const seen = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    if (seen[k] || data[k * 4 + 3] === 0 || !nearWhite(k * 4)) continue;
    const comp = [k];
    seen[k] = 1;
    for (let h = 0; h < comp.length; h++) {
      const cx = comp[h] % W, cy = Math.floor(comp[h] / W);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        if (seen[nk] || data[nk * 4 + 3] === 0 || !nearWhite(nk * 4)) continue;
        seen[nk] = 1;
        comp.push(nk);
      }
    }
    if (comp.length <= 12000) for (const kk of comp) data[kk * 4 + 3] = 0;
  }
  return png;
}

/**
 * 白边侵蚀（多层渐进）：AI 出图的白边是抗锯齿渐变（亮度 200~250 连续分布），
 * 单层高阈值抠不干净。逐层从外向内侵蚀，阈值逐层收紧——外层抠亮白、中层抠灰白、
 * 内层抠淡白；白墙等大面积浅色区域只会在轮廓处被削 1~2px，游戏尺度下不可见。
 */
function erodeWhiteEdge(png, thr = 236, passes = 3) {
  const { width: W, height: H, data } = png;
  for (let p = 0; p < passes; p++) {
    const t = thr - p * 12;
    const kill = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] === 0) continue;
      if (!(data[i] >= t && data[i + 1] >= t && data[i + 2] >= t)) continue;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) { edge = true; break; }
        if (data[(ny * W + nx) * 4 + 3] < 128) { edge = true; break; }
      }
      if (edge) kill.push(i);
    }
    for (const i of kill) data[i + 3] = 0;
    if (kill.length === 0) break;
  }
  return png;
}

/**
 * 边缘去污混色（消除残余白晕）：与透明相邻、且亮而低饱和的像素（典型白边残留）
 * 不再整颗删掉（避免轮廓缺口），而是向 5×5 邻域内正常色（不亮或够饱和）的不透明
 * 像素混色——屋顶深绿的描边色会自然"染"过来，白晕消失。
 */
function defringe(png, { lumThr = 205, satThr = 30 } = {}) {
  const { width: W, height: H, data } = png;
  const lum = (i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const spread = (i) => Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3] > 128;
  const isBad = (i) => lum(i) >= lumThr && spread(i) <= satThr;
  const fix = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (!op(x, y) || !isBad(i)) continue;
    let touch = false;
    for (let dy = -1; dy <= 1 && !touch; dy++) for (let dx = -1; dx <= 1 && !touch; dx++) {
      if (!dx && !dy) continue;
      if (!op(x + dx, y + dy)) touch = true;
    }
    if (touch) fix.push(i);
  }
  for (const i of fix) {
    const x0 = (i / 4) % W, y0 = Math.floor(i / 4 / W);
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (!op(x, y)) continue;
      const j = (y * W + x) * 4;
      if (isBad(j)) continue;
      r += data[j]; g += data[j + 1]; b += data[j + 2]; n++;
    }
    if (n >= 3) { data[i] = r / n; data[i + 1] = g / n; data[i + 2] = b / n; }
  }
  return png;
}

function alphaBBox(png) {
  const { width: W, height: H, data } = png;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (data[(y * W + x) * 4 + 3] > 8) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) throw new Error('全透明');
  return { x0, y0, x1, y1 };
}

function resize(src, dw, dh) {
  const out = new PNG({ width: dw, height: dh });
  const { width: sw, height: sh, data: sd } = src;
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const gx = Math.min(sw - 1, ((x + 0.5) * sw) / dw - 0.5);
    const gy = Math.min(sh - 1, ((y + 0.5) * sh) / dh - 0.5);
    const x0 = Math.max(0, Math.floor(gx)), y0 = Math.max(0, Math.floor(gy));
    const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
    const fx = gx - x0, fy = gy - y0;
    const di = (y * dw + x) * 4;
    for (let c = 0; c < 4; c++) {
      const v00 = sd[(y0 * sw + x0) * 4 + c], v10 = sd[(y0 * sw + x1) * 4 + c];
      const v01 = sd[(y1 * sw + x0) * 4 + c], v11 = sd[(y1 * sw + x1) * 4 + c];
      out.data[di + c] = Math.round(v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy);
    }
  }
  return out;
}

/** 单菱形地面砖（源图 = AI 出的单块大菱形，非砖阵）：裁 alpha bbox → resize 128×64 */
function groundSingle(src, outW = 128, outH = 64) {
  const cut = removeWhiteBg(src);
  const b = alphaBBox(cut);
  const sw = b.x1 - b.x0 + 1, sh = b.y1 - b.y0 + 1;
  const cell = new PNG({ width: sw, height: sh });
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const si = ((b.y0 + y) * cut.width + (b.x0 + x)) * 4, di = (y * sw + x) * 4;
    for (let c = 0; c < 4; c++) cell.data[di + c] = cut.data[si + c];
  }
  return defringe(erodeWhiteEdge(resize(cell, outW, outH)));
}

/** 竖直构件：高度铺满目标画布、宽按原始比例，超出 cropLimit 居中裁切（与主管线 propTall 同语义） */
function propTall(src, w, h, thr = 238, cropLimit = Infinity) {
  const cut = removeWhiteBg(src, thr);
  const bbox = alphaBBox(cut);
  let sw = bbox.x1 - bbox.x0 + 1;
  const sh = bbox.y1 - bbox.y0 + 1;
  const scale = h / sh;
  if (sw * scale > cropLimit) {
    const keep = Math.ceil(cropLimit / scale);
    const nx0 = bbox.x0 + Math.floor((sw - keep) / 2);
    bbox.x1 = nx0 + keep - 1;
    sw = keep;
  }
  const rw = Math.max(1, Math.round(sw * scale));
  const trimmed = new PNG({ width: sw, height: sh });
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const si = ((bbox.y0 + y) * cut.width + (bbox.x0 + x)) * 4, di = (y * sw + x) * 4;
    for (let c = 0; c < 4; c++) trimmed.data[di + c] = cut.data[si + c];
  }
  const scaled = resize(trimmed, rw, h);
  const out = new PNG({ width: Math.max(w, rw), height: h });
  const ox = Math.floor((out.width - rw) / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < rw; x++) {
    const si = (y * rw + x) * 4, di = (y * out.width + (ox + x)) * 4;
    for (let c = 0; c < 4; c++) out.data[di + c] = scaled.data[si + c];
  }
  return defringe(erodeWhiteEdge(out));
}

/** HSL 色差派生（变体池）：dl 亮度系数、dh 色相偏移、ds 饱和系数 */
function derive(src, { dl = 0, dh = 0, ds = 0 } = {}) {
  const out = new PNG({ width: src.width, height: src.height });
  out.data.set(src.data);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const dd = max - min;
      s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min);
      if (max === r) h = ((g - b) / dd + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / dd + 2) * 60;
      else h = ((r - g) / dd + 4) * 60;
    }
    h = (h + dh + 360) % 360;
    s = Math.min(1, Math.max(0, s * (1 + ds)));
    l = Math.min(1, Math.max(0, l * (1 + dl)));
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = h / 60, x = c * (1 - Math.abs((hp % 2) - 1));
    let r2 = 0, g2 = 0, b2 = 0;
    if (hp < 1) { r2 = c; g2 = x; } else if (hp < 2) { r2 = x; g2 = c; }
    else if (hp < 3) { g2 = c; b2 = x; } else if (hp < 4) { g2 = x; b2 = c; }
    else if (hp < 5) { r2 = x; b2 = c; } else { r2 = c; b2 = x; }
    const m = l - c / 2;
    d[i] = Math.round((r2 + m) * 255);
    d[i + 1] = Math.round((g2 + m) * 255);
    d[i + 2] = Math.round((b2 + m) * 255);
  }
  return out;
}

// —— 入库清单：[源文件, 处理器] ——
const jobs = [
  ['Extract_the_ground_style_from__2026-12-01T15-05-37.png', 'grass'],
  ['From_the_reference_image__extr_2026-12-01T15-07-38.png', 'stone'],
  ['From_the_reference_image__extr_2026-12-01T15-07-52.png', 'water'],
  ['From_the_reference_image__isol_2026-12-01T15-06-40.png', 'tree_pine'],
  ['From_the_reference_image__isol_2026-12-01T15-07-00.png', 'tree_leaf'],
  ['Keep_the_exact_composition__ge_2026-12-01T15-08-19.png', 'house_se'],
  ['Keep_the_exact_composition__ge_2026-12-01T15-08-31.png', 'house_sw'],
  // 2026-12-01 民居多形制：二层临街楼（tower）+ 纵深多进大宅（manor），破除 30 座同款重复感
  ['Redesign_this_isometric_Chines_2026-12-01T15-27-50.png', 'house_tower_se'],
  ['Redesign_this_isometric_Chines_2026-12-01T15-28-04.png', 'house_tower_sw'],
  ['Redesign_this_isometric_Chines_2026-12-01T15-28-21.png', 'house_manor_se'],
  ['Redesign_this_isometric_Chines_2026-12-01T15-28-35.png', 'house_manor_sw'],
  ['Keep_the_exact_composition__ge_2026-12-01T15-08-43.png', 'hall'],
  ['Keep_the_exact_composition__ge_2026-12-01T15-08-55.png', 'bell_tower'],
  // 2026-12-02 小件/桥坊换 city 版（明亮风格收尾）：白玉桥 / 白石牌坊 / 太湖石 / 石灯 / 井 / 碑 / 货箱
  ['Keep_the_exact_composition__ge_2026-12-02T13-48-18.png', 'bridge'],
  ['Keep_the_exact_composition__ge_2026-12-02T13-48-30.png', 'gate_arch'],
  ['Keep_the_exact_composition__sh_2026-12-02T13-48-41.png', 'rock'],
  ['Keep_the_exact_composition__sh_2026-12-02T13-48-54.png', 'lantern_post'],
  ['Keep_the_exact_composition__sh_2026-12-02T13-49-14.png', 'well'],
  ['Keep_the_exact_composition__sh_2026-12-02T13-49-26.png', 'stele'],
  ['Keep_the_exact_composition__sh_2026-12-02T13-49-39.png', 'crate'],
  // 2026-12-04 西岐重做：石雕广场的「阶梯白石台基 + 灰色石狮」地标（参考图顶部中央）
  ['From_the_reference_image__isol_2026-12-04T13-10-00.png', 'monument'],
];

let ok = 0, fail = 0;
for (const [src, kind] of jobs) {
  try {
    const raw = loadPng(path.join(GEN, src));
    let out, targets = [];
    if (kind === 'grass') {
      out = groundSingle(raw);
      targets = [['ground_grass.png', out], ['ground_grass_a.png', derive(out, { dl: 0.04 })],
        ['ground_grass_b.png', derive(out, { dl: -0.04, dh: 4 })], ['ground_grass_c.png', derive(out, { dl: 0.02, dh: -5 })],
        ['ground_grass_d.png', derive(out, { dl: -0.02, dh: 8, ds: 0.06 })]];
    } else if (kind === 'stone' || kind === 'water') {
      out = groundSingle(raw);
      const name = kind === 'stone' ? 'ground_stone' : 'ground_water';
      targets = [[`${name}.png`, out], [`${name}_a.png`, derive(out, { dl: 0.03 })], [`${name}_b.png`, derive(out, { dl: -0.03, dh: 5 })]];
    } else if (kind === 'tree_pine') {
      out = propTall(raw, 196, 220);
      targets = [['tree_pine.png', out]];
    } else if (kind === 'tree_leaf') {
      out = propTall(raw, 196, 204);
      targets = [['tree_leaf.png', out]];
    } else if (kind.startsWith('house')) {
      // 民居三形制：house（合院）/ house_tower（二层楼）/ house_manor（多进大宅），
      // 画布统一 581×520 与基础合院逐像素一致；每形制各派生 v2/v3 色差
      const m = kind.match(/^house(?:_(tower|manor))?_(se|sw)$/);
      if (!m) throw new Error('未知民居 kind: ' + kind);
      const f = m[2];
      const suffix = m[1] ? `_${m[1]}` : '';
      out = propTall(raw, 581, 520, 238, 640);
      targets = [
        [`house_9x9_${f}${suffix}.png`, out],
        [`house_9x9_${f}${suffix}_v2.png`, derive(out, { dl: 0.05, dh: 6 })],
        [`house_9x9_${f}${suffix}_v3.png`, derive(out, { dl: -0.05, dh: -6, ds: 0.05 })],
      ];
    } else if (kind === 'hall') {
      out = propTall(raw, 874, 590, 238, 900);
      targets = [['hall.png', out]];
    } else if (kind === 'bell_tower') {
      out = propTall(raw, 471, 606, 238, 620);
      targets = [['bell_tower.png', out]];
    } else if (kind === 'bridge') {
      out = propTall(raw, 320, 211);
      targets = [['bridge.png', out]];
    } else if (kind === 'gate_arch') {
      out = propTall(raw, 301, 226);
      targets = [['gate_arch.png', out]];
    } else if (kind === 'rock') {
      out = propTall(raw, 140, 110);
      targets = [['rock.png', out]];
    } else if (kind === 'lantern_post') {
      out = propTall(raw, 110, 150);
      targets = [['lantern_post.png', out]];
    } else if (kind === 'well') {
      out = propTall(raw, 147, 115);
      targets = [['well.png', out]];
    } else if (kind === 'stele') {
      out = propTall(raw, 170, 135);
      targets = [['stele.png', out]];
    } else if (kind === 'crate') {
      out = propTall(raw, 108, 70);
      targets = [['crate.png', out]];
    } else if (kind === 'monument') {
      // 6×6 足迹（屏幕菱形 384×192）：台基底边贴画布底中，宽度按内容比例
      out = propTall(raw, 420, 360);
      targets = [['monument.png', out]];
    }
    for (const [name, png] of targets) {
      savePng(png, path.join(CITY, name));
      console.log('入库 ✓ city/' + name, `(${png.width}x${png.height})`);
    }
    ok++;
  } catch (e) {
    fail++;
    console.log('入库 ✗', kind, '—', e.message);
  }
}
console.log(`\n完成 ${ok} 组 / 失败 ${fail} 组`);
