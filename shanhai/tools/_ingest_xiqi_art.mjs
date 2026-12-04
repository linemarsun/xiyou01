#!/usr/bin/env node
/**
 * 西岐城专用素材线入库（iso/xiqi/，2026-12-04）。
 *
 * 背景：用户要求西岐「全部建筑统一重绘成参考图那套明亮手绘风 + 石板暖米白 / 树木明亮绿 / 草地鲜绿」。
 * 朝歌仍用 iso/city/ + 公共贴图，本线只对 mapId='taoyuan' 生效（art.ts 的 ISO_XIQI_MAPS 前置候选）。
 *
 * 两类处理器：
 *  - groundSingle / propTall：与 _ingest_city_art.mjs 同语义（裁 alpha bbox → 目标画布）
 *  - restyleInPlace：把 AI 重绘图「原位换皮」到原版画布——保持原画布尺寸与原内容 bbox 的
 *    位置/大小，锚点（ISO_ANCHOR_OFFSET）与无缝拼接语义完全不变。
 *
 * 用法：node tools/_ingest_xiqi_art.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const GEN = path.join(ROOT, '..', 'generated-images');
const ISO = path.join(ROOT, 'public', 'assets', 'art', 'iso');
const OUT = path.join(ISO, 'xiqi');
fs.mkdirSync(OUT, { recursive: true });

const loadPng = (p) => PNG.sync.read(fs.readFileSync(p));
const savePng = (png, p) => fs.writeFileSync(p, PNG.sync.write(png, { filterType: 0 }));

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
  // 封闭白底残留（屋脊凹槽等被构件包围的背景缺口）：整块 min(rgb)≥240 且面积≤12000px 清除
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

/**
 * 碎屑与水印清除：AI 图右下角常带「AI生成」水印文字（细笔画、面积小、与主体不连通）。
 * 按连通块清除：面积 < smallMax 的孤立块整块删除；位于图像底部/右侧 15% 区域内的
 * 孤立块放宽到 watermarkMax（覆盖水印笔画），避免误删主体细节（主体都是大连通块）。
 */
function stripSpecks(png, { smallMax = 300, watermarkMax = 2500 } = {}) {
  const { width: W, height: H, data } = png;
  const seen = new Uint8Array(W * H);
  const kill = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    if (seen[k] || data[k * 4 + 3] === 0) continue;
    const comp = [k];
    seen[k] = 1;
    let minX = x, maxX = x, minY = y, maxY = y;
    for (let h = 0; h < comp.length; h++) {
      const cx = comp[h] % W, cy = Math.floor(comp[h] / W);
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        if (seen[nk] || data[nk * 4 + 3] === 0) continue;
        seen[nk] = 1;
        comp.push(nk);
      }
    }
    const inCorner = minX > W * 0.80 && minY > H * 0.85;
    const limit = inCorner ? watermarkMax : smallMax;
    if (comp.length < limit) for (const kk of comp) kill.push(kk);
  }
  for (const kk of kill) data[kk * 4 + 3] = 0;
  return png;
}

/**
 * 角落修补：把 rect 内的像素用「沿 dir 平移」的同图内容覆盖（墙体沿 2:1 斜向延伸，
 * 沿该方向平移即可取到同构的墙体像素）。用于清除压在主体上的 AI 水印文字。
 */
function inpaintRect(png, x0, y0, x1, y1, dx, dy) {
  const { width: W, height: H, data } = png;
  const copy = Buffer.from(data);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const sx = x + dx, sy = y + dy;
    const di = (y * W + x) * 4;
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) { data[di + 3] = 0; continue; }
    const si = (sy * W + sx) * 4;
    for (let c = 0; c < 4; c++) data[di + c] = copy[si + c];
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

function crop(png, b) {
  const sw = b.x1 - b.x0 + 1, sh = b.y1 - b.y0 + 1;
  const out = new PNG({ width: sw, height: sh });
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const si = ((b.y0 + y) * png.width + (b.x0 + x)) * 4, di = (y * sw + x) * 4;
    for (let c = 0; c < 4; c++) out.data[di + c] = png.data[si + c];
  }
  return out;
}

/** 单菱形地面砖：裁 alpha bbox → resize 128×64 */
function groundSingle(src, outW = 128, outH = 64) {
  const cut = removeWhiteBg(src);
  return defringe(erodeWhiteEdge(resize(crop(cut, alphaBBox(cut)), outW, outH)));
}

/** 竖直构件：高度铺满目标画布、宽按比例，居中 */
function propTall(src, w, h, thr = 238) {
  const cut = removeWhiteBg(src, thr);
  const b = alphaBBox(cut);
  const cell = crop(cut, b);
  const rw = Math.max(1, Math.round(cell.width * (h / cell.height)));
  const scaled = resize(cell, rw, h);
  const out = new PNG({ width: Math.max(w, rw), height: h });
  const ox = Math.floor((out.width - rw) / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < rw; x++) {
    const si = (y * rw + x) * 4, di = (y * out.width + (ox + x)) * 4;
    for (let c = 0; c < 4; c++) out.data[di + c] = scaled.data[si + c];
  }
  return defringe(erodeWhiteEdge(out));
}

/**
 * 原位换皮：AI 重绘图的内容 bbox 缩放后放进「原版画布的原内容 bbox」里
 * （水平居中、底边对齐），画布尺寸与锚点语义不变。
 */
function restyleInPlace(src, orig, pre = null) {
  let cut = removeWhiteBg(src);
  if (pre) cut = pre(cut);
  cut = stripSpecks(cut);
  const ob = alphaBBox(orig);
  const cell = crop(cut, alphaBBox(cut));
  const ow = ob.x1 - ob.x0 + 1, oh = ob.y1 - ob.y0 + 1;
  const s = Math.min(ow / cell.width, oh / cell.height);
  const rw = Math.max(1, Math.round(cell.width * s)), rh = Math.max(1, Math.round(cell.height * s));
  const scaled = resize(cell, rw, rh);
  const out = new PNG({ width: orig.width, height: orig.height });
  const ox = ob.x0 + Math.floor((ow - rw) / 2);
  const oy = ob.y1 + 1 - rh;   // 底边对齐原内容底边
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const si = (y * rw + x) * 4, di = ((oy + y) * out.width + (ox + x)) * 4;
    for (let c = 0; c < 4; c++) out.data[di + c] = scaled.data[si + c];
  }
  return defringe(erodeWhiteEdge(out));
}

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
    else { r2 = x; b2 = c; }
    const m = l - c / 2;
    d[i] = Math.round((r2 + m) * 255);
    d[i + 1] = Math.round((g2 + m) * 255);
    d[i + 2] = Math.round((b2 + m) * 255);
  }
  return out;
}

/**
 * 城墙/宫墙无缝保证（v2）：只对「两端都不透明」的行，把右侧 N 列的 RGB 向左侧 N 列线性
 * 过渡，**绝不改 alpha**——v1 连透明度一起混，会把右端染成半透明灰条（每段墙右侧一条竖线）。
 */
function seamBlend(png, n = 8) {
  const { width: W, height: H, data } = png;
  for (let y = 0; y < H; y++) {
    const li = (y * W + 0) * 4, ri = (y * W + (W - 1)) * 4;
    if (data[li + 3] < 200 || data[ri + 3] < 200) continue;
    for (let k = 0; k < n; k++) {
      const t = (k + 1) / (n + 1);
      const i = (y * W + (W - n + k)) * 4;
      if (data[i + 3] < 200) continue;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * (1 - t) + data[li + c] * t);
    }
  }
  return png;
}

/**
 * 水平镜像：等距贴图沿竖轴镜像后 sw 朝向严格变为 se（几何正确，锚点=画布底中不变）。
 * 用于把「正面朝左下」的素材统一成全城一致的「朝右下」。
 */
function flipH(src) {
  const out = new PNG({ width: src.width, height: src.height });
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const si = (y * src.width + (src.width - 1 - x)) * 4, di = (y * src.width + x) * 4;
    for (let c = 0; c < 4; c++) out.data[di + c] = src.data[si + c];
  }
  return out;
}

// —— 入库清单 ——
// [AI 源图, 处理器, 目标名(可多个), 原版参考(原位换皮用)]
const jobs = [
  // 第一批：配色校正（石板暖米白 / 草地鲜绿 / 松树明亮绿）
  ['From_the_reference_image__extr_2026-12-04T13-50-30.png', 'ground_stone', null, null],
  ['From_the_reference_image__extr_2026-12-04T13-50-46.png', 'ground_grass', null, null],
  ['Keep_the_exact_same_shape__sil_2026-12-04T13-50-55.png', 'tree_pine', null, null],
  // 第二批：宫殿系原位换皮（画风统一为明亮手绘厚涂）
  ['Repaint_this_isometric_Chinese_2026-12-04T13-51-31.png', 'restyle', 'palace_hall.png', 'palace_hall.png'],
  // 配殿：原 AI 工笔稿透视歪斜（屋脊不平行台基前缘、左侧出檐过大，底轮廓斜率 2.39/-0.10，标准 ±0.5）
  // → 2026-12-04 改以透视正确的主殿为基准重画单檐小殿
  ['Using_the_exact_same_isometric_2026-12-04T14-09-41.png', 'restyle', 'palace_hall_s.png', 'palace_hall_s.png'],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-51-58.png', 'restyle', 'palace_gate.png', 'palace_gate.png'],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-52-11.png', 'restyle', 'palace_corner.png', 'palace_corner.png'],
  ['Repaint_this_isometric_white_m_2026-12-04T13-52-25.png', 'restyle', 'pagoda.png', 'pagoda.png'],
  // 第三批：城墙（接缝过渡保证无缝）+ 城台门楼（SW 原版 / SE 镜像）
  // wall_u6 的「AI生成」水印压在墙基上（与主体连通，碎屑清除够不到）→ 沿墙体 2:1 斜向平移修补右下角
  ['Repaint_this_isometric_Chinese_2026-12-04T13-54-08.png', 'restyle_seam', 'palace_wall_u6.png', 'palace_wall_u6.png',
    (png) => inpaintRect(png, 860, 900, 1024, 1024, -180, -90)],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-54-18.png', 'restyle_seam', 'palace_wall_v6.png', 'palace_wall_v6.png'],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-54-32.png', 'restyle', 'gate_keep.png', 'gate_keep.png'],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-54-49.png', 'restyle', 'gate_keep_se.png', 'gate_keep_se.png'],
  // 2026-12-04 朝向统一：官署大殿原图正面朝左下（sw），与全城「朝右下（se）」不一致
  // → 水平镜像出 se 版本（几何严格正确），只放 xiqi/ 不影响朝歌
  ['@city/hall.png', 'flip', 'hall.png', null],
  // 第四批：2 格短墙段（补齐墙环余数，避免混入未重绘的旧墙）
  ['Repaint_this_isometric_Chinese_2026-12-04T13-56-56.png', 'restyle_seam', 'palace_wall_u2.png', 'palace_wall_u2.png'],
  ['Repaint_this_isometric_Chinese_2026-12-04T13-57-07.png', 'restyle_seam', 'palace_wall_v2.png', 'palace_wall_v2.png'],
];

let ok = 0, fail = 0;
for (const [src, kind, target, origName, pre] of jobs) {
  try {
    const raw = src.startsWith('@') ? loadPng(path.join(ISO, src.slice(1))) : loadPng(path.join(GEN, src));
    let targets = [];
    if (kind === 'ground_stone') {
      const out = groundSingle(raw);
      targets = [['ground_stone.png', out], ['ground_stone_a.png', derive(out, { dl: 0.03 })],
        ['ground_stone_b.png', derive(out, { dl: -0.03, dh: 5 })]];
    } else if (kind === 'ground_grass') {
      const out = groundSingle(raw);
      targets = [['ground_grass.png', out], ['ground_grass_a.png', derive(out, { dl: 0.04 })],
        ['ground_grass_b.png', derive(out, { dl: -0.04, dh: 4 })], ['ground_grass_c.png', derive(out, { dl: 0.02, dh: -5 })],
        ['ground_grass_d.png', derive(out, { dl: -0.02, dh: 8, ds: 0.06 })]];
    } else if (kind === 'tree_pine') {
      targets = [['tree_pine.png', propTall(raw, 196, 220)]];
    } else if (kind === 'flip') {
      targets = [[target, flipH(raw)]];
    } else if (kind === 'restyle') {
      const orig = loadPng(path.join(ISO, origName));
      targets = [[target, restyleInPlace(raw, orig, pre ?? null)]];
    } else if (kind === 'restyle_seam') {
      const orig = loadPng(path.join(ISO, origName));
      targets = [[target, seamBlend(restyleInPlace(raw, orig, pre ?? null))]];
    }
    for (const [name, png] of targets) {
      savePng(png, path.join(OUT, name));
      console.log('入库 ✓ xiqi/' + name, `(${png.width}x${png.height})`);
    }
    ok++;
  } catch (e) {
    fail++;
    console.log('入库 ✗', kind, src, '—', e.message);
  }
}
console.log(`\n完成 ${ok} 组 / 失败 ${fail} 组`);
