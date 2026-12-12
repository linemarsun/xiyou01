// 画风检查第一步：模拟 art.ts 的取图候选链，找出所有素材缺失/回退风险
// 候选链逻辑与 src/core/art.ts 保持一致（ISO_MODULE_ALIAS / hw / city / city-style / xiqi / house_9x9）
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');

// —— 与 art.ts 同步的常量 ——
const ISO_MODULE_ALIAS = { paifang: 'gate_arch' };
const ISO_HW_MAPS = new Set(['wild_heifeng', 'wild_luanzang', 'wild_shanxiao', 'difu']);
const ISO_CITY_MAPS = new Set(['zhaoge', 'taoyuan']);
const ISO_CITY_STYLE_MAPS = new Set(['wild_heifeng']);
const CITY_STYLE_TYPES = new Set([
  'ground_grass', 'ground_stone', 'ground_water', 'ground_dirt',
  'tree', 'rock', 'lantern_post', 'stele', 'bridge', 'crate', 'well', 'incense',
  'gate_arch', 'hall',
]);
const ISO_XIQI_MAPS = new Set(['taoyuan']);
const HOUSE_9X9_MAPS = new Set(['taoyuan', 'zhaoge']);
const HOUSE_BACK_FACINGS = new Set(['ne', 'nw']);

// —— world.ts 的 mapId → json 映射（手工同步）——
const MAP_JSON = {
  taoyuan: 'iso/taoyuan.json', wild_heifeng: 'iso/wild_heifeng.json',
  wild_luanzang: 'iso/wild_luanzang.json', wild_shanxiao: 'iso/wild_shanxiao.json',
  difu: 'iso/difu.json', wild_yunmeng: 'iso/wild_yunmeng.json',
  wild_kunlun: 'iso/wild_kunlun.json', yuxugong: 'iso/yuxugong.json',
  chentangguan: 'iso/chentangguan.json', qianyuan: 'iso/qianyuan.json',
  jinaodao: 'iso/jinaodao.json', zhaoge: 'iso/zhaoge.json',
  fengmingshan: 'iso/fengmingshan.json', xidacamp: 'iso/xidacamp.json',
  jiepaiguan: 'iso/jiepaiguan.json', yanshan: 'iso/yanshan.json',
  zhongnanshan: 'iso/zhongnanshan.json', lintongguan: 'iso/lintongguan.json',
  chuanyunguan: 'iso/chuanyunguan.json', mianchi: 'iso/mianchi.json',
  jizhou: 'iso/jizhou.json', meishan: 'iso/meishan.json',
  sanxiandao: 'iso/sanxiandao.json', emeishan: 'iso/emeishan.json',
  beihai: 'iso/beihai.json', zhaixinglou: 'iso/zhaixinglou.json',
  nvwagong: 'iso/nvwagong.json', sishuiguan: 'iso/sishuiguan.json',
  panxi: 'iso/panxi.json', juelongling: 'iso/juelongling.json',
};

function isoModuleCandidates(type, variant, facing, mapId) {
  const base0 = ISO_MODULE_ALIAS[type] ?? type;
  const bases = variant ? [`${base0}_${variant}`, base0] : [base0];
  const out = [];
  for (const base of bases) {
    if (facing) {
      out.push(`iso/${base}_${facing}.png`);
      if (facing !== 'sw') out.push(`iso/${base}_sw.png`);
    }
    out.push(`iso/${base}.png`);
  }
  let urls = out;
  if (ISO_HW_MAPS.has(mapId)) urls = [...out.map(u => u.replace('iso/', 'iso/hw/')), ...urls];
  if (ISO_CITY_MAPS.has(mapId)) urls = [...urls.map(u => u.replace('iso/', 'iso/city/')), ...urls];
  if (ISO_CITY_STYLE_MAPS.has(mapId) && CITY_STYLE_TYPES.has(base0)) {
    urls = [...out.map(u => u.replace('iso/', 'iso/city/')), ...urls];
  }
  if (ISO_XIQI_MAPS.has(mapId)) urls = [...urls.map(u => u.replace('iso/', 'iso/xiqi/')), ...urls];
  return urls;
}

function isoHouseCandidates(variant, facing, mapId) {
  const f = facing ?? 'sw';
  const out = [];
  const prefix = HOUSE_9X9_MAPS.has(mapId) ? 'house_9x9' : 'house_4x4';
  if (variant && !HOUSE_BACK_FACINGS.has(f)) out.push(`iso/${prefix}_${f}_${variant}.png`);
  out.push(`iso/${prefix}_${f}.png`);
  if (HOUSE_9X9_MAPS.has(mapId) && f === 'sw') out.push(`iso/house_4x4_${f}.png`);
  if (ISO_CITY_MAPS.has(mapId)) {
    return [...out.map(u => u.replace('iso/', 'iso/city/')), ...out];
  }
  return out;
}

const allMissing = [];   // 所有候选都缺 → 渲染空白/占位
const variantFallback = []; // 变体缺图回落基础图 → 可能回落到旧卡通风格
const seen = new Set();

for (const [mapId, rel] of Object.entries(MAP_JSON)) {
  const data = JSON.parse(readFileSync(join(PUB, 'assets/art', rel), 'utf-8'));
  for (const it of data.items) {
    const key = `${mapId}|${it.type}|${it.variant ?? ''}|${it.facing ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (String(it.type).startsWith('ground_')) {
      // 地面与普通构件走同一候选链（ground_grass[_variant].png），仅无 facing
      const cands = isoModuleCandidates(it.type, it.variant, undefined, mapId);
      const hit = cands.map(u => join(PUB, 'assets/art', u)).findIndex(p => existsSync(p));
      if (hit === -1) {
        allMissing.push({ mapId, type: it.type, cands });
      } else if (it.variant && hit > 0) {
        variantFallback.push({ mapId, type: it.type, variant: it.variant, hitPath: cands[hit], firstMissing: cands[0] });
      }
      continue;
    }
    let cands;
    if (it.type === 'house') cands = isoHouseCandidates(it.variant, it.facing, mapId);
    else cands = isoModuleCandidates(it.type, it.variant, it.facing, mapId);
    const hit = cands.map(u => join(PUB, 'assets/art', u)).findIndex(p => existsSync(p));
    if (hit === -1) {
      allMissing.push({ mapId, type: it.type, variant: it.variant, facing: it.facing, cands });
    } else if (it.variant && hit > 0 && it.type !== 'house') {
      // 命中的不是变体首选（变体缺，回落基础）
      variantFallback.push({ mapId, type: it.type, variant: it.variant, hitPath: cands[hit], firstMissing: cands[0] });
    } else if (it.type === 'house' && it.variant && hit > 0 && !HOUSE_BACK_FACINGS.has(it.facing ?? 'sw')) {
      variantFallback.push({ mapId, type: 'house', variant: it.variant, hitPath: cands[hit], firstMissing: cands[0] });
    }
  }
}

console.log('=== A. 所有候选全缺（渲染空白/占位）===');
if (!allMissing.length) console.log('（无）');
for (const m of allMissing) console.log(JSON.stringify(m));

console.log('\n=== B. 变体缺图回落基础图（风格可能不统一）===');
if (!variantFallback.length) console.log('（无）');
const dedup = new Map();
for (const v of variantFallback) {
  const k = `${v.mapId}|${v.type}|${v.variant}`;
  if (!dedup.has(k)) dedup.set(k, v);
}
for (const v of dedup.values()) console.log(`${v.mapId}: ${v.type} variant=${v.variant} → 命中 ${v.hitPath}（首选缺 ${v.firstMissing}）`);
