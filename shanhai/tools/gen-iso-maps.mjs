/**
 * 等距场景布局生成器（模块 12：一景一制）。
 *
 * 与模块 11 的「四张共用 128×128 十字城」不同，本版每张地图有：
 *  - 独立的 cols/rows 格网 ⇒ 菱形轮廓的胖瘦与歪斜方向不同、世界尺寸也不同；
 *  - 独立的地形轮廓与路网骨架（盘山之字 / 斜河双堤 / 环形洞厅 / 黄泉直道）；
 *  - 独立的地表铺装、植被、地标组合，不再共用中心券门与十字广场；
 *  - 全部出入口（路牌与跨图落点）贴在格网边界带上。
 *
 * 输出 public/assets/art/iso/<region>.json，供 world-renderer 合成等距地图。
 * 约定：layout.grid 与 src/core/world.ts 的 ISO_GRIDS 逐字段一致；
 *      layout.anchors 与 WORLD_MAPS 的格坐标逐条一致（npm test 校验）。
 *
 * 运行：npm run maps   （确定性、幂等；生成末尾自带 BFS 连通性自检）
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT_DIR = new URL('../public/assets/art/iso/', import.meta.url);
const TILE_W = 64;
const TILE_H = 32;

/** 由格网推导菱形世界：cell(0,0) 上顶点贴 (0,0)，四角恰好落在 w×h 内 */
function makeGrid(cols, rows) {
  return {
    cols, rows, tileW: TILE_W, tileH: TILE_H,
    ox: rows * TILE_W / 2, oy: TILE_H / 2,
    width: (cols + rows) * TILE_W / 2,
    height: (cols + rows) * TILE_H / 2,
  };
}

/** 确定性随机：同一主题每次生成完全一致，方便回归与 diff */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 每图的完整定义。anchors 一般落在边界带（距边 ≤1 格）：
 *   gx ∈ {1, cols-2} 或 gy ∈ {1, rows-2}。
 * 例外：西岐城的四个出城口改放在城门口内侧（2026-12-09 内移）：
 *   北门城台 (58,4) 12×6 券洞 gx61..66 gy4..9 → 路牌 (62,10)；南门 (62,121)；西门 (10,64)；东门 (117,64)。
 *   玩家不出墙即触发切图，跨图落点同样落在城门口内侧（落地保护会先屏蔽回程圈）。
 * 拓扑（成对的路牌互为对方落点，玩家一进图就站在回程路牌上）：
 *   西岐城城门内(62,10) ⇄ 山道(32,1)
 *   山道(1,62) ⇄ 黄泉(11,1)      山道(126,62) ⇄ 洞天(1,52)
 *   黄泉(73,126) ⇄ 地府(40,1)     地府(40,110) → 西岐城城门内(62,10)（单向还阳）
 */
const THEMES = [
  {
    id: 'wild_heifeng', name: '穿云岭古道', seed: 20261109,
    cols: 128, rows: 96,
    base: 'ground_grass', signature: 'switchback-ridge',
    tagline: '松柏官道 · 之字盘山 · 石桥涧溪',
    // 2026-12-09 西岐画风统一：松柏（西岐同款 tree_pine）+ 石板官道 + 灯杆成列（lampStep 8 同西岐）
    treeVariant: 'pine', rockVariant: 'moss',
    decoDensity: 0.050, lampStep: 8,
    deco: [['tree', 0.64], ['rock', 0.30], ['lantern_post', 0.03], ['crate', 0.015], ['stele', 0.015]],
    anchors: {
      spawns: [
        { gx: 32, gy: 12, group: ['yelang'] },
        { gx: 32, gy: 22, group: ['yelang', 'yelang'] },
        { gx: 72, gy: 14, group: ['yelang'] },
        { gx: 58, gy: 44, group: ['heixiong'] },
        { gx: 40, gy: 64, group: ['yelang'] },
        { gx: 22, gy: 64, group: ['yelang', 'yelang'] },
        { gx: 104, gy: 52, group: ['yelang'] },
        { gx: 116, gy: 62, group: ['heixiong'] },
      ],
      exits: [
        { gx: 32, gy: 1, to: 'taoyuan', toGx: 79, toGy: 10, label: '西岐城' },
        { gx: 126, gy: 62, to: 'wild_shanxiao', toGx: 1, toGy: 52, label: '骷髅山白骨洞' },
        { gx: 64, gy: 94, to: 'wild_kunlun', toGx: 60, toGy: 1, label: '昆仑山道' },
        { gx: 1, gy: 62, to: 'fengmingshan', toGx: 40, toGy: 1, label: '凤鸣山' },
      ],
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear } = c;
      // 三条蜿蜒溪涧（先画水，路后画 → 路跨水处自然成堤）
      waterLine([[24, 0], [30, 30], [20, 62], [26, 95]], 4);
      waterLine([[62, 0], [68, 34], [58, 66], [64, 95]], 4);
      waterLine([[100, 0], [94, 28], [104, 60], [98, 95]], 4);

      // 「之」字盘山主干：北口 → 枢纽 → 西口 / 东口，三个端点分别贴三条边界
      // 2026-12-09 西岐画风：进京官道改石板（同西岐御街铺装），支路保持土路做层次
      line([[32, 1], [32, 22], [62, 22], [62, 46]], 7, 'ground_stone');
      line([[62, 46], [62, 64], [22, 64], [1, 62]], 7, 'ground_stone');
      line([[62, 46], [104, 46], [104, 62], [126, 62]], 7, 'ground_stone');
      // 南支路：从中枢南下，通往昆仑山道山口（山野土路，与官道区分）
      line([[62, 64], [64, 94]], 6, 'ground_dirt');
      // 环山小径：把北段与东段接成回路，不必原路折返
      line([[32, 14], [104, 14], [104, 46]], 4, 'ground_dirt');
      // 北口进京石坪：出西岐城北上第一块官道石坪（同西岐北门内广场铺装）
      rect(27, 1, 14, 7, (x, y) => markR(x, y, 'ground_stone'));
      // 山腰歇脚坪（不是中心广场）
      rect(56, 40, 14, 14, (x, y) => markR(x, y, 'ground_stone'));

      // 溪桥：桥面全格可走；落点选在溪涧上、避开玩法锚点
      for (const [gx, gy] of [[22, 58], [60, 32], [98, 78], [26, 84]]) {
        prop('bridge', gx, gy, 3, 5);
      }
      // 四座指路牌坊分立四个山口，牌坊中列可穿行
      for (const [gx, gy] of [[36, 6], [7, 68], [118, 68], [60, 88]]) placeNear('paifang', gx, gy, 3, 3);
      // 西支路复辟：西堤古道通凤鸣山（岐山连脉）
      // （西行旧路 [[62,64],[22,64],[1,62]] 已在主干中，无需新铺）
      // 山神庙 + 山间木屋（远离主路，不挡行走）
      placeNear('hall', 78, 74, 6, 6);
      placeNear('house', 44, 32, 4, 4, { variant: 'lattice', facing: 'sw' });
      placeNear('stall', 72, 36, 2, 2, { variant: 'silk' });
      // 北口进京指路碑（「西岐城 · 四十里」），与石坪同列官道礼制
      placeNear('stele', 37, 4, 1, 2);
      for (const [type, gx, gy] of [['well', 52, 52], ['incense', 46, 76], ['stele', 88, 80]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'wild_luanzang', name: '黄泉鬼渡', seed: 20261110,
    cols: 96, rows: 128,
    base: 'ground_dirt', signature: 'diagonal-river',
    tagline: '黄泉斜贯 · 两岸石堤 · 六渡石桥',
    treeVariant: 'dead', rockVariant: 'dark', bridgeVariant: 'dark',
    decoDensity: 0.032, lampStep: 14,
    deco: [['tree', 0.44], ['rock', 0.38], ['fence', 0.10], ['lantern_post', 0.05], ['stele', 0.03]],
    anchors: {
      spawns: [
        { gx: 17, gy: 20, group: ['kulou'] },
        { gx: 53, gy: 40, group: ['kulou', 'kulou'] },
        { gx: 48, gy: 56, group: ['zhizhu'] },
        { gx: 45, gy: 76, group: ['kulou'] },
        { gx: 81, gy: 96, group: ['zhizhu', 'kulou'] },
        { gx: 65, gy: 116, group: ['zhizhu'] },
      ],
      exits: [
        { gx: 73, gy: 126, to: 'difu', toGx: 40, toGy: 1, label: '朝歌 · 鹿台' },
        { gx: 11, gy: 1, to: 'juelongling', toGx: 60, toGy: 1, label: '绝龙岭' },
        { gx: 1, gy: 64, to: 'wild_shanxiao', toGx: 52, toGy: 102, label: '骷髅山白骨洞' },
      ],
    },
    build(c) {
      const { setT, line, rect, markR, prop, tryProp, placeNear, rows } = c;
      const riverX = (gy) => 20 + gy * 0.5;
      // 斜向大河（宽 9 格），从西北角斜穿到东南，把地图切成两岸
      for (let gy = 0; gy < rows; gy++) {
        const cx = Math.round(riverX(gy));
        rect(cx - 4, gy, 9, 1, (x, y) => setT(x, y, 'ground_water'));
      }
      // 两岸平行石堤（宽 5），南北纵贯；后画 → 覆盖河面处成渡口
      for (let gy = 0; gy < rows; gy++) {
        for (const off of [-13, 13]) {
          rect(Math.round(riverX(gy) + off) - 2, gy, 5, 1, (x, y) => markR(x, y, 'ground_stone'));
        }
      }
      // 六座跨河石桥：横向铺路接两岸 + 桥面构件
      for (const gy of [16, 36, 56, 76, 96, 116]) {
        const cx = Math.round(riverX(gy));
        rect(cx - 14, gy - 2, 29, 5, (x, y) => markR(x, y, 'ground_stone'));
        prop('bridge', cx - 1, gy - 2, 3, 5, { variant: 'dark' });
      }
      // 西支路：西堤西出，通往骷髅山（原冀州官道旧址）
      line([[37, 64], [1, 64]], 5, 'ground_stone');
      // 北渡口 / 南渡口广场，锚点落在广场内且贴边界
      rect(6, 0, 12, 8, (x, y) => markR(x, y, 'ground_stone'));
      rect(68, 120, 12, 8, (x, y) => markR(x, y, 'ground_stone'));
      // 望乡台与两岸渡亭
      placeNear('hall', 66, 24, 6, 6);
      placeNear('house', 12, 44, 4, 4, { variant: 'lattice', facing: 'se' });
      placeNear('house', 76, 88, 4, 4, { variant: 'carved', facing: 'sw' });
      placeNear('paifang', 6, 12, 3, 3);
      for (const [type, gx, gy] of [['stele', 10, 28], ['incense', 13, 64], ['well', 9, 92], ['crate', 15, 108]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
      // 河岸芦苇（fence 2×1），只落在非路基地上
      for (let gy = 8; gy < rows - 8; gy += 7) {
        const cx = Math.round(riverX(gy));
        tryProp('fence', cx - 9, gy, 2, 1);
        tryProp('fence', cx + 7, gy, 2, 1);
      }
    },
  },

  {
    id: 'wild_shanxiao', name: '骷髅山白骨洞', seed: 20261111,
    cols: 104, rows: 104,
    base: 'ground_dirt', signature: 'ring-cavern',
    tagline: '青苔环廊 · 青石圆厅 · 四条放射石阶 · 晶壁围合',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.105, lampStep: 0,
    // 晶石按「洞厅留白 / 环廊通透 / 洞壁成丛」分层：旧版均匀撒点把环廊和石阶全淹了
    decoDensityAt: (gx, gy) => {
      const d = Math.hypot(gx - 52, gy - 52);
      if (d < 19) return 0.012;
      if (d < 31) return 0.032;
      return 0.095;
    },
    deco: [['rock', 0.90], ['tree', 0.06], ['lantern_post', 0.03], ['crate', 0.01]],
    anchors: {
      spawns: [
        { gx: 52, gy: 20, group: ['shanxiao'] },
        { gx: 52, gy: 38, group: ['shanxiao', 'shanxiao'] },
        { gx: 52, gy: 86, group: ['shanxiao'] },
        { gx: 52, gy: 92, group: ['shanxiaowang'] },
        { gx: 84, gy: 52, group: ['shanxiao', 'shanxiao'] },
        { gx: 20, gy: 52, group: ['shanxiao'] },
      ],
      exits: [
        { gx: 1, gy: 52, to: 'wild_heifeng', toGx: 126, toGy: 62, label: '穿云岭古道' },
        { gx: 102, gy: 52, to: 'meishan', toGx: 1, toGy: 44, label: '梅山' },
        { gx: 52, gy: 102, to: 'wild_luanzang', toGx: 1, toGy: 64, label: '黄泉鬼渡' },
        // 2026-12-12 打样期搭桥（恢复 2026-11-26 东口设计）：六图白名单内临潼关必须可达，
        // 东口 (102,80) ⇄ 临潼关西口 (1,55)；原三个出口中的梅山/黄泉鬼渡打样期隐藏
        { gx: 102, gy: 80, to: 'lintongguan', toGx: 1, toGy: 55, label: '临潼关' },
      ],
    },
    build(c) {
      const { markR, line, prop, placeNear, cols, rows, setT } = c;
      const cx = 52, cy = 52;
      // 中央圆形洞厅 + 一圈环形回廊（不是方形十字广场）
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d <= 16) markR(x, y, 'ground_stone');          // 青石圆厅
          else if (d >= 22 && d <= 27) markR(x, y, 'ground_grass'); // 青苔环廊（与土色洞底、石厅都不同色）
        }
      }
      // 四条青石放射阶道通往四条边界（与土色洞底区分，玩家一眼能看出路）；
      // 只有西口是路牌，其余三口为观景死路
      line([[cx, 1], [cx, cy]], 5, 'ground_stone');
      line([[cx, cy], [cx, rows - 2]], 5, 'ground_stone');
      line([[1, cy], [cx, cy]], 5, 'ground_stone');
      line([[cx, cy], [cols - 2, cy]], 5, 'ground_stone');
      for (const [gx, gy] of [[52, 4], [52, 101], [98, 52], [4, 52]]) {
        prop('stairs', gx, gy, 3, 1);
      }
      // 洞壁：四段真实城墙模块，围出「山壁夹道」
      for (const w of [
        { type: 'city_wall_u6', gx: 16, gy: 16, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 16, gy: 22, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 82, gy: 16, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 86, gy: 22, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 16, gy: 86, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 16, gy: 80, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 82, gy: 86, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 86, gy: 80, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      // 环内晶柱阵（八方位），洞厅中央留空给玩家与头目
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        placeNear('rock', Math.round(cx + Math.cos(a) * 12), Math.round(cy + Math.sin(a) * 12), 1, 1, { variant: 'crystal' });
      }
      // 洞府屋舍依崖而建 + 洞主祭台
      placeNear('house', 34, 34, 4, 4, { variant: 'carved', facing: 'sw' });
      placeNear('house', 66, 66, 4, 4, { variant: 'lattice', facing: 'se' });
      placeNear('hall', 64, 34, 6, 6);
      for (const [type, gx, gy] of [['incense', 52, 52], ['stele', 46, 58], ['well', 58, 46], ['crate', 40, 62]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
      // 洞顶暗河（一小段，视觉上区别于方整岩地）
      for (let gy = 6; gy < 20; gy++) for (let gx = 70; gx < 76; gx++) setT(gx, gy, 'ground_water');
    },
  },

  {
    id: 'difu', name: '朝歌 · 鹿台', seed: 20261112,
    cols: 80, rows: 112,
    base: 'ground_dirt', signature: 'straight-road',
    tagline: '黄泉直道 · 黄泉横河 · 奈何桥 · 碑阵引魂灯',
    treeVariant: 'dead', rockVariant: 'dark', bridgeVariant: 'dark',
    decoDensity: 0.018, lampStep: 0,
    deco: [['rock', 0.56], ['fence', 0.22], ['tree', 0.14], ['stele', 0.08]],
    anchors: {
      spawns: [{ gx: 40, gy: 90, group: ['daji'] }],
exits: [
{ gx: 40, gy: 1, to: 'wild_luanzang', toGx: 73, toGy: 126, label: '黄泉鬼渡' },
{ gx: 1, gy: 40, to: 'zhaoge', toGx: 127, toGy: 64, label: '朝歌城' },
{ gx: 78, gy: 48, to: 'nvwagong', toGx: 86, toGy: 44, label: '女娲宫' },
{ gx: 78, gy: 48, to: 'mianchi', toGx: 70, toGy: 1, label: '渑池县' },
],
      npc: { gx: 40, gy: 72, name: '妲己' },
    },
    build(c) {
      const { setT, line, rect, markR, prop, tryProp, placeNear, cols } = c;
      // 黄泉横河：把朝歌切成南北两半
      rect(0, 54, cols, 7, (x, y) => setT(x, y, 'ground_water'));
      // 一条笔直黄泉道贯穿南北（唯一主路，无十字、无广场）
      line([[40, 1], [40, 110]], 7, 'ground_stone');
      // 西支路：黄泉道西出，通往朝歌城；东支路：横河北岸东出，通女娲宫
      line([[40, 40], [1, 40]], 5, 'ground_stone');
      // 奈何桥：桥头平台 + 石桥
      rect(34, 52, 13, 11, (x, y) => markR(x, y, 'ground_stone'));
      prop('bridge', 38, 53, 3, 5, { variant: 'dark' });
      // 判官殿（桥南）+ 孟婆茶寮（孟婆身旁但有空隙）
      placeNear('hall', 54, 76, 6, 6);
      placeNear('house', 24, 68, 4, 4, { variant: 'carved', facing: 'se' });
      placeNear('paifang', 46, 68, 3, 3);
      // 碑阵：主街两侧每隔 8 格一碑，形成引导纵深
      for (let gy = 10; gy <= 104; gy += 8) {
        for (const gx of [33, 47]) tryProp('stele', gx, gy, 1, 2);
      }
      // 引魂灯：主街两侧每隔 6 格一对
      for (let gy = 6; gy <= 108; gy += 6) {
        for (const gx of [35, 45]) tryProp('lantern_post', gx, gy);
      }
      for (const [type, gx, gy] of [['incense', 36, 72], ['well', 44, 72], ['crate', 30, 90]]) {
        placeNear(type, gx, gy);
      }
    },
  },

  {
    id: 'wild_yunmeng', name: '云梦泽', seed: 20261114,
    cols: 112, rows: 90,
    base: 'ground_grass', signature: 'misty-lake',
    tagline: '烟波大泽 · 芦苇荡 · 环湖栈道',
    treeVariant: 'leaf', rockVariant: 'moss',
    decoDensity: 0.048, lampStep: 12,
    deco: [['tree', 0.52], ['rock', 0.24], ['lantern_post', 0.08], ['fence', 0.09], ['stall', 0.04], ['well', 0.03]],
    anchors: {
      spawns: [
        { gx: 30, gy: 24, group: ['kulou'] },
        { gx: 80, gy: 24, group: ['kulou', 'kulou'] },
        { gx: 94, gy: 40, group: ['yelang'] },
        { gx: 26, gy: 36, group: ['kulou'] },
        { gx: 30, gy: 64, group: ['yelang', 'kulou'] },
      ],
      exits: [
        { gx: 50, gy: 1, to: 'taoyuan', toGx: 79, toGy: 149, label: '西岐城' },
        { gx: 1, gy: 44, to: 'panxi', toGx: 1, toGy: 40, label: '磻溪' },
      ],
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, setT } = c;
      // 云梦大泽：水带拼出烟波湖形（中部偏南），路后画 → 跨湖段自然成堤
      waterLine([[20, 50], [40, 56], [64, 50], [88, 56]], 14);
      rect(30, 42, 50, 12, (x, y) => setT(x, y, 'ground_water'));
      // 环湖道路：北口 → 岔口 → 东岸渔村；西支路沿芦苇荡南伸
      line([[50, 1], [50, 16], [78, 20]], 6, 'ground_dirt');
      line([[78, 20], [94, 32], [94, 56]], 5, 'ground_dirt');
      line([[50, 16], [26, 24], [26, 44]], 5, 'ground_dirt');
      // 东支路：东岸渔村向东，出泽口通往陈塘关
      line([[94, 56], [104, 50], [110, 44]], 5, 'ground_dirt');
      // 南支路：西支路南下经泽畔苇荡，出南水口通往金鳌岛海路
      line([[26, 44], [30, 70], [50, 88]], 5, 'ground_dirt');
      // 西支路：西岸小径向西，通往磻溪（磻溪东口对开）
      line([[26, 44], [1, 44]], 5, 'ground_dirt');
      // 湖畔歇坪 × 2 + 曲岸栈桥跨水
      rect(40, 24, 12, 10, (x, y) => markR(x, y, 'ground_stone'));
      rect(84, 40, 10, 8, (x, y) => markR(x, y, 'ground_stone'));
      for (const [gx, gy] of [[48, 46], [72, 44]]) prop('bridge', gx, gy, 3, 5);
      // 泽口牌坊 + 水榭楼阁 + 渔家摊 + 石井
      for (const [gx, gy] of [[44, 6], [92, 28]]) placeNear('paifang', gx, gy, 3, 3);
      placeNear('hall', 90, 22, 6, 6);
      placeNear('house', 26, 32, 4, 4, { variant: 'lattice', facing: 'sw' });
      placeNear('stall', 56, 14, 2, 2, { variant: 'silk' });
      placeNear('well', 40, 38, 1, 1);
    },
  },

  {
    id: 'wild_kunlun', name: '昆仑山道', seed: 20261121,
    cols: 120, rows: 88,
    base: 'ground_dirt', signature: 'sacred-switchback',
    tagline: '仙阶之字 · 雪岭牌坊 · 截教妖修伏道',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.052, lampStep: 12,
    deco: [['rock', 0.28], ['tree', 0.40], ['lantern_post', 0.08], ['stele', 0.06], ['crate', 0.04]],
    anchors: {
      spawns: [
        { gx: 44, gy: 26, group: ['jiaotu'] },
        { gx: 82, gy: 22, group: ['jiaotu', 'jiaotu'] },
        { gx: 28, gy: 50, group: ['zhizhu'] },
        { gx: 92, gy: 58, group: ['jiaotu'] },
        { gx: 44, gy: 72, group: ['jiaotu', 'zhizhu'] },
        { gx: 76, gy: 70, group: ['heixiong'] },
      ],
      exits: [
        { gx: 60, gy: 1, to: 'wild_heifeng', toGx: 64, toGy: 94, label: '穿云岭古道' },
        { gx: 118, gy: 44, to: 'yuxugong', toGx: 1, toGy: 44, label: '玉虚宫' },
        { gx: 1, gy: 44, to: 'emeishan', toGx: 70, toGy: 52, label: '罗浮洞' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, tryProp, setT } = c;
      // 山巅云海：北段一线浅水带作云海意象（不可走，只作观感分隔）
      setT(0, 0, 'ground_dirt');
      // 仙阶之字主道：北口 → 三折 → 山腰平台 → 东口
      line([[60, 1], [60, 16], [38, 30]], 6, 'ground_stone');
      line([[38, 30], [60, 44], [82, 32]], 6, 'ground_stone');
      line([[60, 44], [60, 60], [40, 72], [58, 86]], 6, 'ground_stone');
      line([[82, 32], [104, 40], [118, 44]], 5, 'ground_stone');
      // 山腰拜道平台（玉虚宫方向的中继）
      rect(52, 40, 16, 12, (x, y) => markR(x, y, 'ground_stone'));
      // 西支路：拜道平台西出，通往峨眉山罗浮洞
      line([[60, 44], [1, 44]], 5, 'ground_stone');
      // 山门牌坊分立两处山口
      for (const [gx, gy] of [[56, 8], [112, 46]]) placeNear('paifang', gx, gy, 3, 3);
      // 道观与碑阵：截教伏兵据点意象
      placeNear('hall', 88, 62, 6, 6);
      for (const [type, gx, gy] of [['stele', 50, 22], ['stele', 70, 52], ['incense', 58, 44], ['well', 66, 64]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'yuxugong', name: '玉虚宫', seed: 20261122,
    cols: 72, rows: 88,
    base: 'ground_stone', signature: 'celestial-terrace',
    tagline: '云台石殿 · 阶陛三重 · 圣人道场',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.036, lampStep: 10,
    deco: [['lantern_post', 0.30], ['tree', 0.28], ['incense', 0.16], ['stele', 0.14], ['rock', 0.12]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 1, gy: 44, to: 'wild_kunlun', toGx: 118, toGy: 44, label: '昆仑山道' },
      ],
      npc: { gx: 36, gy: 36, name: '元始天尊' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 西口 → 三重阶陛 → 宫前广场 → 大殿；东支路：宫墙东出，通峨眉罗浮洞；东支路：宫墙东出，通峨眉罗浮洞
      line([[1, 44], [20, 44]], 6, 'ground_stone');
      line([[36, 44], [70, 44]], 5, 'ground_stone');
      line([[36, 44], [70, 44]], 5, 'ground_stone');
      rect(20, 38, 10, 12, (x, y) => markR(x, y, 'ground_stone'));
      line([[30, 44], [36, 44]], 6, 'ground_stone');
      rect(32, 34, 20, 20, (x, y) => markR(x, y, 'ground_stone'));
      line([[36, 44], [36, 30]], 6, 'ground_stone');
      // 玉虚大殿居中高台，圣人 NPC 立于殿前丹陛
      placeNear('hall', 33, 20, 7, 6);
      // 山门牌坊 + 两翼碑亭
      placeNear('paifang', 14, 40, 3, 3);
      for (const [type, gx, gy] of [['stele', 16, 52], ['stele', 50, 50], ['incense', 32, 40], ['incense', 42, 40], ['well', 50, 62]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'chentangguan', name: '陈塘关', seed: 20261123,
    cols: 88, rows: 72,
    base: 'ground_grass', signature: 'seafront-town',
    tagline: '海滨关城 · 十里横街 · 总兵府 · 九湾河口',
    treeVariant: 'leaf', rockVariant: 'moss',
    decoDensity: 0.050, lampStep: 10,
    deco: [['tree', 0.24], ['stall', 0.20], ['lantern_post', 0.16], ['fence', 0.14], ['well', 0.10], ['crate', 0.16]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 1, gy: 36, to: 'zhaixinglou', toGx: 70, toGy: 52, label: '摘星楼' },
        { gx: 86, gy: 36, to: 'qianyuan', toGx: 1, toGy: 36, label: '乾元山金光洞' },
        { gx: 44, gy: 70, to: 'jinaodao', toGx: 52, toGy: 1, label: '金鳌岛碧游宫' },
      ],
      npc: { gx: 52, gy: 32, name: '李靖' },
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, setT } = c;
      // 九湾河口：南缘一带海水（码头栈桥跨水观景）
      waterLine([[0, 64], [24, 62], [52, 66], [87, 62]], 10);
      // 横街：西关口 → 十里横街 → 东关厢
      line([[1, 36], [86, 36]], 6, 'ground_dirt');
      line([[44, 58], [44, 70]], 4, 'ground_dirt');
      // 纵街：北门校场 → 横街 → 码头前街
      line([[44, 4], [44, 58]], 5, 'ground_dirt');
      line([[60, 36], [66, 56]], 4, 'ground_dirt');
      // 总兵府（李靖理政处）+ 校场歇坪
      placeNear('hall', 54, 24, 7, 6);
      rect(36, 10, 14, 10, (x, y) => markR(x, y, 'ground_stone'));
      // 关门牌坊 + 码头栈桥 + 市井摊贩
      placeNear('paifang', 8, 32, 3, 3);
      prop('bridge', 64, 58, 3, 5);
      placeNear('stall', 30, 40, 1, 1, { variant: 'silk' });
      placeNear('stall', 52, 42, 1, 1);
      placeNear('well', 38, 30, 1, 1);
      placeNear('crate', 70, 44, 1, 1);
      for (const [gx, gy] of [[24, 40], [60, 44]]) placeNear('house', gx, gy, 4, 4, { variant: 'lattice', facing: 'sw' });
    },
  },

  {
    id: 'qianyuan', name: '乾元山金光洞', seed: 20261131,
    cols: 96, rows: 72,
    base: 'ground_dirt', signature: 'immortal-cave',
    tagline: '金光洞府 · 仙山石阶 · 太乙真人道场',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.042, lampStep: 10,
    deco: [['tree', 0.38], ['rock', 0.30], ['lantern_post', 0.14], ['incense', 0.10], ['stele', 0.08]],
    anchors: {
      spawns: [],
exits: [
{ gx: 1, gy: 36, to: 'chentangguan', toGx: 86, toGy: 36, label: '陈塘关' },
{ gx: 46, gy: 70, to: 'meishan', toGx: 40, toGy: 1, label: '梅山' },
{ gx: 46, gy: 1, to: 'jinaodao', toGx: 1, toGy: 44, label: '金鳌岛碧游宫' },
],
npc: { gx: 46, gy: 34, name: '太乙真人' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 西口 → 之字山道 → 山腰洞前广场 → 金光洞大殿；南支路：通梅山；北支路：海路通金鳌岛；南支路：通梅山；北支路：山巅北望，海路通金鳌岛
      line([[1, 36], [28, 36], [46, 24], [46, 40]], 6, 'ground_stone');
      line([[46, 52], [46, 70]], 4, 'ground_stone');
      line([[46, 24], [46, 1]], 4, 'ground_stone');
      line([[46, 52], [46, 70]], 4, 'ground_stone');
      line([[46, 24], [46, 1]], 4, 'ground_stone');
      rect(38, 40, 18, 12, (x, y) => markR(x, y, 'ground_stone'));
      line([[46, 40], [46, 52], [70, 58]], 5, 'ground_stone');
      // 金光洞大殿（洞府）居上，真人立于洞前
      placeNear('hall', 44, 26, 7, 6);
      // 山门牌坊分立来路
      placeNear('paifang', 8, 32, 3, 3);
      for (const [type, gx, gy] of [['stele', 34, 44], ['incense', 42, 42], ['incense', 52, 42], ['well', 64, 48]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'jinaodao', name: '金鳌岛碧游宫', seed: 20261132,
    cols: 104, rows: 88,
    base: 'ground_grass', signature: 'island-sanctum',
    tagline: '东海仙岛 · 碧游宫阙 · 截教总舵',
    treeVariant: 'leaf', rockVariant: 'dark',
    decoDensity: 0.048, lampStep: 12,
    deco: [['tree', 0.40], ['rock', 0.28], ['lantern_post', 0.14], ['stele', 0.10], ['fence', 0.08]],
    anchors: {
      spawns: [
        { gx: 30, gy: 24, group: ['jiaotu'] },
        { gx: 72, gy: 20, group: ['jiaotu', 'jiaotu'] },
        { gx: 22, gy: 52, group: ['shanxiao'] },
        { gx: 84, gy: 54, group: ['jiaotu', 'zhizhu'] },
        { gx: 48, gy: 68, group: ['shanxiao', 'jiaotu'] },
      ],
      exits: [
        { gx: 52, gy: 1, to: 'chentangguan', toGx: 44, toGy: 70, label: '陈塘关' },
        { gx: 1, gy: 44, to: 'emeishan', toGx: 1, toGy: 52, label: '峨眉山罗浮洞' },
        { gx: 102, gy: 44, to: 'sanxiandao', toGx: 1, toGy: 36, label: '三仙岛' },
      ],
      npc: { gx: 52, gy: 38, name: '通天教主' },
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, setT } = c;
      // 东海环岛：南缘与东南角海水（岛心高、四缘滩涂意象）
      waterLine([[0, 78], [30, 82], [64, 78], [103, 74]], 11);
      // 北口 → 环岛干道 → 宫前广场
      line([[52, 1], [52, 18], [30, 30]], 6, 'ground_dirt');
      line([[52, 18], [74, 30], [52, 44]], 5, 'ground_dirt');
      line([[30, 30], [24, 52], [52, 44]], 5, 'ground_dirt');
      line([[52, 44], [80, 56], [78, 74]], 5, 'ground_dirt');
      // 东支路：宫前广场东出，通往三仙岛海路；西支路：环岛西行，通峨眉罗浮洞
      line([[80, 56], [102, 44]], 5, 'ground_dirt');
      line([[24, 52], [1, 44]], 5, 'ground_dirt');
      // 东支路：宫前广场东出，通往三仙岛海路
      line([[80, 56], [102, 44]], 5, 'ground_dirt');
      // 碧游宫大殿 + 宫前广场
      rect(42, 36, 22, 14, (x, y) => markR(x, y, 'ground_stone'));
      placeNear('hall', 46, 26, 7, 6);
      // 岛门牌坊 + 沿滩栅栏
      placeNear('paifang', 48, 8, 3, 3);
      for (const [type, gx, gy] of [['stele', 38, 40], ['stele', 66, 40], ['well', 36, 62], ['crate', 70, 66]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'taoyuan', name: '西岐城', seed: 20261204,
    cols: 160, rows: 160,
    // 2026-12-04 第二次重做（用户要求「完全清空重做」+ 画风统一 + 摆放合理）：
    //  - 素材走 iso/xiqi/ 专用线（宫殿系原位换皮、城墙/城台重绘、石板暖米白 / 草地鲜绿 / 松树明亮绿）
    // 2026-12-12 第三次重做（参考大话西游3 长安城/洛阳城布局，唐长安格局）：
    //  - 宫城居北正中（中轴御街正对宫门，原西北）；宫城西侧新增宗庙坊（塔+祠殿，对应化生寺位）
    //  - 石狮广场移宫城东南；官署院缩进东北角；东西两市对称分列御街两侧（市楼+坊门+货堆）
    //  - 御河横贯南坊 + 三座白玉桥 + 两岸垂柳桃花（洛阳洛水元素保留）
    //  - 四门仍居中（N/S x62、E/W y64），四邻图传送落点不变；姜子牙移宫前广场、酒肆掌柜入西市
    // 2026-12-12 扩城（用户「朝歌城太小，摆不开皇宫」）：128→160，宫城扩到 81×55（前朝+后寝三进），
    //  - 左祖（宗庙塔坊）右社（官署院）分列宫城两翼；两市扩到 43 格宽；御河南移三桥加宽
    //  - 四门随边界居中（N/S x79、E/W y79），四邻图传送落点同步（world.ts 与邻图 THEMES 同批）
    base: 'ground_grass', signature: 'zhou-capital',
    tagline: '周都西岐 · 宫城居北 · 东西两市 · 御河坊市',
    treeVariant: 'pine', rockVariant: 'moss', bridgeVariant: 'default',
    decoDensity: 0, lampStep: 8,
    deco: [['tree', 1]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 79, gy: 10, to: 'wild_heifeng', toGx: 32, toGy: 1, label: '穿云岭古道' },
        { gx: 149, gy: 79, to: 'xidacamp', toGx: 48, toGy: 70, label: '西岐大营' },
        { gx: 79, gy: 149, to: 'wild_yunmeng', toGx: 50, toGy: 1, label: '云梦泽' },
        { gx: 10, gy: 79, to: 'panxi', toGx: 86, toGy: 44, label: '磻溪' },
      ],
      npc: { gx: 79, gy: 70, name: '姜子牙' },
    },
    build(c) {
      const { line, rect, setT, prop, tryProp, placeNear } = c;

      // ===== 路网（石板；建筑一律 tryProp/placeNear 自动避让路面与预留区）=====
      line([[79, 1], [79, 158]], 6, 'ground_stone');      // 南北御街 x76..81
      line([[1, 79], [158, 79]], 6, 'ground_stone');      // 东西御道 y76..81
      line([[8, 71], [152, 71]], 6, 'ground_stone');      // 宫前横街 y68..73
      line([[8, 100], [152, 100]], 6, 'ground_stone');    // 市坊北街 y97..102
      line([[26, 100], [26, 132]], 4, 'ground_stone');    // 西市中巷 x24..27（跨西桥）
      line([[133, 100], [133, 132]], 4, 'ground_stone');  // 东市中巷 x132..135（跨东桥）

      // ===== 四门内广场：进门先落一块石坪，再汇入御街/御道 =====
      rect(70, 10, 20, 6, (x, y) => setT(x, y, 'ground_stone'));    // 北门 → 宫前横街
      rect(72, 143, 16, 7, (x, y) => setT(x, y, 'ground_stone'));   // 南门 → 南坊
      rect(144, 73, 10, 14, (x, y) => setT(x, y, 'ground_stone'));  // 东门 → 御道
      rect(6, 73, 10, 14, (x, y) => setT(x, y, 'ground_stone'));    // 西门 → 御道

      // ===== 城墙环 + 四门城台（u6/v6 为主，余数用 u2/v2 补齐）=====
      // 2026-12-05 修「门侧缺口」：旧实现按 6 格步进铺墙，一旦某段与门洞区间相交就整段跳过、
      // 直接跳到门洞末端，于是「墙尾 → 门台」之间剩下的 4 格永远没人填（四门各一道黑缝）。
      // 改为先把墙线按门洞切成若干「段」，每段从段首精确铺到段末：整 6 格用 u6/v6，
      // 余数（2 或 4 格）用 u2/v2 收口。gaps 采左闭右开 [起, 终)，与 prop 足迹区间一致。
      const fillRunU = (gy, from, to, kind) => {
        for (let x = from; x < to;) {
          if (x + 6 <= to) { prop(`${kind}_u6`, x, gy, 6, 2); x += 6; }
          else { prop(`${kind}_u2`, x, gy, 2, 2); x += 2; }
        }
      };
      const fillRunV = (gx, from, to, kind) => {
        for (let y = from; y < to;) {
          if (y + 6 <= to) { prop(`${kind}_v6`, gx, y, 2, 6); y += 6; }
          else { prop(`${kind}_v2`, gx, y, 2, 2); y += 2; }
        }
      };
      const fillU = (gy, gaps, from = 6, to = 122, kind = 'palace_wall') => {
        let cur = from;
        for (const [a, b] of gaps) {
          if (a > cur) fillRunU(gy, cur, Math.min(a, to), kind);
          cur = Math.max(cur, b);
        }
        if (cur < to) fillRunU(gy, cur, to, kind);
      };
      const fillV = (gx, gaps, from = 6, to = 122, kind = 'palace_wall') => {
        let cur = from;
        for (const [a, b] of gaps) {
          if (a > cur) fillRunV(gx, cur, Math.min(a, to), kind);
          cur = Math.max(cur, b);
        }
        if (cur < to) fillRunV(gx, cur, to, kind);
      };
      // 外城：北/南门台 12×6（x74..85），东/西门台 6×12（y74..85）；墙线 4..153（150=25×6 整除）
      // 2026-12-05：外城改「城墙」制式（city_wall_*，浅灰白石砌墙身 + 深炭灰垛口，墙身顶 200/垛口顶 224），
      // 与 gate_keep 城台（走面 210/垛口 250）同料同高；宫城仍用 palace_wall_*（朱红墙身 + 黄琉璃压顶）。
      // 四角不再放 corner 构件（原通用 corner 是光秃方柱，接不上带垛口的墙身），
      // 改由两面直墙各自铺到 4/153（150=25×6 整除），四角自然叠压交接；
      // 墙段向门台里塞 4 格（74→86 门洞），通行巷道是 6 列（gx 77..82 / gy 77..82）。
      fillU(4, [[74, 86]], 4, 154, 'city_wall');
      fillU(154, [[74, 86]], 4, 154, 'city_wall');
      fillV(4, [[74, 86]], 4, 154, 'city_wall');
      fillV(154, [[74, 86]], 4, 154, 'city_wall');
      prop('gate_keep', 74, 4, 12, 6, { facing: 'sw' });
      prop('gate_keep', 74, 150, 12, 6, { facing: 'sw' });
      prop('gate_keep', 4, 74, 6, 12, { facing: 'se' });
      prop('gate_keep', 150, 74, 6, 12, { facing: 'se' });

      // ===== 金瓦宫城（北面正中，仿唐长安「宫城居北中央」）：外框 x40..120 / y12..66，中轴 gx79.5 =====
      // 三进院落：前朝（主殿+两翼配殿）→ 后寝（两殿）；前朝后寝均压中轴，宫苑曲水居西南
      rect(42, 14, 76, 50, (x, y) => setT(x, y, 'ground_marble'));   // 内院 x42..117 / y14..63
      fillU(12, [[76, 84]], 42, 120);        // 北墙正中留玄武门洞 x76..83（通北门横街）
      fillU(64, [[76, 88]], 42, 120);        // 南墙正中留宫门（palace_gate x77..80）；洞右缘东移到 x87——墙段离开宫门贴图，消除墙盖门檐穿帮（2026-12-13）
      fillV(40, [], 14, 64);                 // 西墙 50 格 = 8×v6 + v2
      fillV(118, [], 14, 64);                // 东墙
      prop('palace_corner', 40, 12, 2, 2);
      prop('palace_corner', 118, 12, 2, 2);
      prop('palace_corner', 40, 62, 2, 2);
      prop('palace_corner', 118, 62, 2, 2);
      prop('palace_gate', 77, 62, 4, 2, { facing: 'sw' });           // 宫门正对御街（x76..81 中轴）
      prop('palace_hall', 75, 24, 10, 10);   // 前朝主殿压中轴（x75..84，中心 79.5）
      // 前朝两翼配殿 + 后寝两殿（三进院落）；北面两座 y≥16 距北墙 ≥4 格——y14 时与北墙排序翻转、墙盖殿檐（2026-12-13 穿帮修复）
      prop('palace_hall_s', 58, 34, 4, 4);
      prop('palace_hall_s', 96, 34, 4, 4);
      prop('palace_hall_s', 64, 16, 4, 4);
      prop('palace_hall_s', 90, 16, 4, 4);
      // 宫苑曲水 + 置石 + 垂柳（洛阳风），置于宫城内西南
      rect(46, 50, 14, 4, (x, y) => setT(x, y, 'ground_water'));
      prop('rock', 45, 51, 1, 1, { variant: 'moss' });
      prop('rock', 61, 51, 1, 1, { variant: 'moss' });
      for (const [gx, gy] of [[44, 49], [52, 49], [61, 49], [44, 56], [52, 56], [61, 56]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'willow' });
      }
      for (const [gx, gy] of [[44, 16], [50, 16], [72, 16], [106, 16], [44, 24], [44, 32], [106, 24], [106, 32], [56, 48], [100, 48], [86, 46], [72, 46]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'pine' });
      }
      // 宫前广场（汉白玉）：宫门 → 御道之间，姜子牙立此迎客
      rect(58, 66, 44, 10, (x, y) => setT(x, y, 'ground_marble'));
      for (const gx of [60, 64, 94, 98]) {
        prop('tree', gx, 67, 1, 1, { variant: 'pine' });
        prop('tree', gx, 74, 1, 1, { variant: 'pine' });
      }

      // ===== 宗庙坊（宫城西北翼，左祖右社之「左祖」…等距屏幕左上）：山门 + 祠殿 + 镇国塔 + 香炉石碑 =====
      // 前庭石板分东西两块绕开祠殿基址（回归约束「大殿不压石板」）
      rect(8, 22, 4, 26, (x, y) => setT(x, y, 'ground_stone'));     // 西带 x8..11 / y22..47
      rect(20, 22, 8, 26, (x, y) => setT(x, y, 'ground_stone'));    // 东带 x20..27
      rect(8, 48, 22, 6, (x, y) => setT(x, y, 'ground_stone'));     // 山门前坪 y48..53
      prop('paifang', 16, 50, 3, 3, { facing: 'sw' });              // 山门牌坊（中列可穿行）
      prop('hall', 12, 26, 6, 6);                                    // 祠庙大殿（x12..17，坐草地）
      prop('pagoda', 24, 18, 3, 3);                                  // 镇国塔
      prop('incense', 24, 34, 1, 1);
      prop('stele', 24, 38, 1, 2);
      for (const [gx, gy] of [[8, 16], [14, 16], [24, 14], [8, 30], [8, 44], [28, 26], [28, 38], [28, 46], [10, 40], [26, 44]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'pine' });
      }

      // ===== 石狮广场（中轴，御街穿场）：x60..100 / y76..99，石狮台基压中轴 =====
      rect(60, 76, 40, 24, (x, y) => setT(x, y, 'ground_stone'));
      prop('monument', 76, 82, 6, 6);
      for (const gx of [61, 72, 88, 99]) {
        prop('tree', gx, 83, 1, 1, { variant: 'pine' });
        prop('tree', gx, 95, 1, 1, { variant: 'pine' });
      }
      prop('rock', 99, 92, 1, 1, { variant: 'moss' });
      prop('paifang', 58, 101, 3, 3, { facing: 'sw' });   // 广场西南口牌楼接市坊北街

      // ===== 官署院（宫城东北翼，右社位）：x124..152 / y12..56，轴线接御道 =====
      // 回归约束「建筑不压石板」：大殿 x138..143 / y18..23 坐草地，前庭分块铺石绕开它
      rect(124, 12, 28, 6, (x, y) => setT(x, y, 'ground_stone'));   // 北带 y12..17
      rect(124, 18, 14, 6, (x, y) => setT(x, y, 'ground_stone'));   // 大殿西侧 x124..137
      rect(144, 18, 8, 6, (x, y) => setT(x, y, 'ground_stone'));    // 大殿东侧 x144..151
      rect(124, 24, 28, 14, (x, y) => setT(x, y, 'ground_stone'));  // 南院 y24..37
      prop('hall', 138, 18, 6, 6);
      prop('bell_tower', 126, 26, 7, 7);
      line([[136, 40], [136, 76]], 4, 'ground_stone');              // 官署轴线：仪门 → 御道
      prop('paifang', 134, 40, 3, 3, { facing: 'sw' });
      prop('well', 134, 28, 1, 1);
      prop('lantern_post', 134, 39, 1, 1);
      prop('lantern_post', 140, 39, 1, 1);
      prop('incense', 132, 34, 1, 1);
      prop('stele', 138, 34, 1, 2);
      for (const [gx, gy] of [[126, 42], [132, 42], [148, 42], [148, 14], [148, 26], [148, 46], [148, 52], [122, 14], [122, 26], [122, 40]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'pine' });
      }

      // ===== 沿墙林带：填补西/东/北墙根的窄空地 =====
      for (let gy = 84; gy <= 124; gy += 8) {
        tryProp('tree', 8, gy, 1, 1, { variant: 'pine' });
        tryProp('tree', 150, gy, 1, 1, { variant: 'pine' });
      }
      for (let gy = 86; gy <= 122; gy += 12) {
        tryProp('tree', 144, gy, 1, 1, { variant: 'leaf' });
      }
      for (let gx = 12; gx <= 60; gx += 10) {
        tryProp('tree', gx, 8, 1, 1, { variant: 'pine' });
      }
      for (const gy of [12, 26, 40, 52]) {
        tryProp('tree', 8, gy, 1, 1, { variant: 'pine' });
      }

      // ===== 坊市民居（9×9，三形制 × 色差轮换，一律朝右下 se）=====
      // 大话长安格局：东西两市占御河南主坊位，民居收缩为南坊两行棋盘
      const HOUSE_VARIANTS = [undefined, 'v2', 'v3'];
      const HOUSE_FORMS = [undefined, 'tower', 'manor'];
      const putHouse = (gx, gy, row, colIdx = 0) => {
        const form = HOUSE_FORMS[row % HOUSE_FORMS.length];
        const cv = HOUSE_VARIANTS[colIdx % HOUSE_VARIANTS.length];
        const variant = form === undefined ? cv : [form, cv].filter(Boolean).join('_');
        placeNear('house', gx, gy, 9, 9, { facing: 'se', ...(variant ? { variant } : {}) });
      };
      // 南坊：两行（y135 / y144；避开御街南延 x76..84 与荷池 x52..73），
      // 形制随列轮换，避免整行同形制
      for (const [ci, gx] of [10, 24, 90, 106, 126, 140].entries()) putHouse(gx, 135, ci % 3, ci);
      for (const [ci, gx] of [10, 24, 90, 106, 126, 140].entries()) putHouse(gx, 144, (ci + 2) % 3, ci);

      // ===== 御河：南坊横贯运河（加宽到 5 格）+ 三座白玉桥（桥面全格可穿行）=====
      rect(6, 130, 148, 5, (x, y) => setT(x, y, 'ground_water'));
      prop('bridge', 78, 130, 3, 5);
      prop('bridge', 25, 130, 3, 5);
      prop('bridge', 132, 130, 3, 5);
      for (const [gx, gy] of [[76, 128], [82, 128], [76, 136], [82, 136]]) tryProp('lantern_post', gx, gy, 1, 1);
      for (const [gx, gy] of [[23, 128], [134, 128], [23, 136], [134, 136]]) tryProp('rock', gx, gy, 1, 1, { variant: 'moss' });
      // 河岸垂柳：北岸密植、南岸疏植（换成柳树，洛阳水岸的识别特征）
      const bridgeHead = (x) => (x >= 23 && x <= 29) || (x >= 76 && x <= 82) || (x >= 130 && x <= 136);
      for (let x = 8; x < 152; x += 6) {
        if (bridgeHead(x)) continue;
        tryProp('tree', x, 129, 1, 1, { variant: 'willow' });
      }
      for (let x = 11; x < 152; x += 12) {
        if (bridgeHead(x)) continue;
        tryProp('tree', x, 136, 1, 1, { variant: 'willow' });
      }

      // ===== 南坊荷池：民居间的低洼水塘 + 石岸 + 岸柳 =====
      rect(51, 137, 23, 14, (x, y) => setT(x, y, 'ground_stone'));
      rect(52, 138, 21, 12, (x, y) => setT(x, y, 'ground_water'));
      // 抹掉四角，避免生硬的矩形边
      for (const [gx, gy] of [[52, 138], [72, 138], [52, 149], [72, 149]]) setT(gx, gy, 'ground_stone');
      for (const [gx, gy] of [[50, 136], [74, 136], [50, 151], [74, 151], [62, 136], [62, 151]]) {
        tryProp('rock', gx, gy, 1, 1, { variant: 'moss' });
      }
      for (const [gx, gy] of [[50, 138], [75, 141], [50, 149], [75, 148], [62, 135], [62, 152]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'willow' });
      }

      // ===== 东西两市（大话长安「东市/西市」格局）：市坊北街 y97..102，两市分列御街两侧 =====
      // 西市 x12..54 / y102..126（南口接西桥）；东市 x106..148 / y102..126（南口接东桥）——不用摊棚（画风统一）
      // 市楼（house tower 形制）居中先落，货物/井/碑/灯杆环绕避让；每市另配一栋大宅铺面
      placeNear('house', 22, 106, 9, 9, { facing: 'se', variant: 'tower' });      // 西市楼
      placeNear('house', 116, 106, 9, 9, { facing: 'se', variant: 'tower_v2' });  // 东市楼
      placeNear('house', 38, 106, 9, 9, { facing: 'se', variant: 'manor' });      // 西市大宅铺面
      placeNear('house', 132, 106, 9, 9, { facing: 'se', variant: 'manor_v3' });  // 东市大宅铺面
      prop('paifang', 22, 98, 3, 3, { facing: 'sw' });    // 西市北口坊门（跨市坊北街）
      prop('paifang', 116, 98, 3, 3, { facing: 'sw' });   // 东市北口坊门
      prop('paifang', 18, 127, 3, 3, { facing: 'sw' });   // 西市南口坊门（西桥头）
      prop('paifang', 130, 127, 3, 3, { facing: 'sw' });  // 东市南口坊门（东桥头）
      for (const [gx, gy] of [[14, 108], [16, 108], [14, 116], [50, 116], [16, 126], [50, 108], [20, 104], [50, 112]]) tryProp('crate', gx, gy, 1, 1);
      for (const [gx, gy] of [[108, 108], [146, 108], [108, 116], [146, 116], [148, 108], [110, 126], [106, 104], [148, 112]]) tryProp('crate', gx, gy, 1, 1);
      for (const [type, gx, gy] of [['well', 50, 110], ['well', 108, 110], ['stele', 12, 108], ['stele', 148, 118]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
      for (const [gx, gy] of [[12, 104], [34, 102], [12, 126], [34, 126], [106, 102], [130, 102], [106, 126], [130, 126]]) {
        tryProp('lantern_post', gx, gy, 1, 1);
      }

      // ===== 行道松柏 / 城外点缀 =====
      for (let x = 8; x < 152; x += 6) {
        tryProp('tree', x, 74, 1, 1, { variant: 'pine' });
        tryProp('tree', x, 85, 1, 1, { variant: 'pine' });
      }
      for (let y = 84; y < 128; y += 5) {
        tryProp('tree', 73, y, 1, 1, { variant: 'pine' });
        tryProp('tree', 86, y, 1, 1, { variant: 'pine' });
      }
      for (const [gx, gy] of [[2, 20], [2, 120], [20, 2], [140, 2], [156, 30], [156, 120], [20, 156], [140, 156]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'leaf' });
      }
      // 桃花点缀（洛阳风）：广场/街口/水岸；tryProp 只在空位落点
      for (const [gx, gy] of [[70, 15], [90, 40], [16, 58], [56, 62], [56, 74], [64, 98],
        [90, 84], [98, 98], [36, 135], [90, 135], [2, 20], [156, 120], [46, 152], [84, 128]]) {
        tryProp('tree', gx, gy, 1, 1, { variant: 'blossom' });
      }
    },
  },

  {
    id: 'zhaoge', name: '朝歌城', seed: 20261133,
    cols: 128, rows: 128,
    // 2026-12-01 扩图 96→128：用户反馈"地图太小、建筑太密集"。全城按中心放大 1/3，
    // 民居行列间距 2~3 格 → 5~14 格；保持参考图风格：草绿基底 + 石板路网 + 御河三桥 + 官署楼阁区
    base: 'ground_grass', signature: 'occupied-capital',
    tagline: '商都妖城 · 鹿台宫阙 · 御河坊市',
    treeVariant: 'pine', rockVariant: 'moss', bridgeVariant: 'default',
    // 帝京全城夯土 + 石板御街;植被只进御苑桑林(黑色枯木/黑石不再散落全城)
    decoDensity: 0, lampStep: 8,
    deco: [['tree', 1]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 62, gy: 1, to: 'nvwagong', toGx: 44, toGy: 86, label: '女娲宫' },
        { gx: 66, gy: 1, to: 'jizhou', toGx: 86, toGy: 52, label: '冀州' },
        { gx: 127, gy: 64, to: 'difu', toGx: 1, toGy: 40, label: '朝歌 · 鹿台' },
        { gx: 64, gy: 127, to: 'zhaixinglou', toGx: 1, toGy: 48, label: '摘星楼' },
        { gx: 1, gy: 64, to: 'mianchi', toGx: 102, toGy: 48, label: '渑池县' },
      ],
      npc: { gx: 64, gy: 58, name: '比干' },
    },
    build(c) {
      const { line, rect, setT, prop, tryProp, placeNear } = c;

      // ===== 路网（石板御街；建筑一律走 tryProp/placeNear 自动避让路面与预留区） =====
      // 四门归中（2026-12-01 扩图）：北主门(64) / 东鹿台门(64) / 西渑池门(64) / 南摘星楼门(64)，
      // 东西大御道横贯（西门 ⇄ 东门），南北御道纵贯（北门 → 宫城 → 比干 → 南门）
      // 北环城路（主门 ⇄ 东环）
      line([[28, 12], [112, 12]], 5, 'ground_stone');
      // 主门御街（北主门 → 环城路；门洞下女娲宫/冀州双路牌并立）
      line([[64, 1], [64, 12]], 8, 'ground_stone');
      // 东环（北环 → 东西大御道）
      line([[112, 12], [112, 64]], 5, 'ground_stone');
      // 东西大御道（西渑池门 ⇄ 东鹿台门，贯穿全城）
      line([[1, 64], [127, 64]], 6, 'ground_stone');
      // 南北御街（宫城正门 → 比干 → 南坊 → 南摘星楼门）
      line([[64, 42], [64, 127]], 6, 'ground_stone');
      // 南坊横巷：贯通东西两墙，把南半城等分为上下两带
      line([[6, 80], [121, 80]], 3, 'ground_stone');
      // 城门侧收口：先按门洞切段、再逐段铺满，余数用 u2/v2 补齐（同西岐修法，避免门侧 4 格缺口）
      const fillRunU = (gy, from, to) => {
        for (let x = from; x < to;) {
          if (x + 6 <= to) { prop('palace_wall_u6', x, gy, 6, 2); x += 6; }
          else { prop('palace_wall_u2', x, gy, 2, 2); x += 2; }
        }
      };
      const fillRunV = (gx, from, to) => {
        for (let y = from; y < to;) {
          if (y + 6 <= to) { prop('palace_wall_v6', gx, y, 2, 6); y += 6; }
          else { prop('palace_wall_v2', gx, y, 2, 2); y += 2; }
        }
      };
      const fillU = (gy, gaps) => {
        let cur = 6;
        for (const [a, b] of gaps) {
          if (a > cur) fillRunU(gy, cur, Math.min(a, 122));
          cur = Math.max(cur, b);
        }
        if (cur < 122) fillRunU(gy, cur, 122);
      };
      const fillV = (gx, gaps) => {
        let cur = 6;
        for (const [a, b] of gaps) {
          if (a > cur) fillRunV(gx, cur, Math.min(a, 122));
          cur = Math.max(cur, b);
        }
        if (cur < 122) fillRunV(gx, cur, 122);
      };
      fillU(4, [[58, 70]]);
      fillU(122, [[58, 70]]);
      fillV(4, [[58, 70]]);
      fillV(122, [[58, 70]]);
      prop('palace_corner', 4, 4, 2, 2);
      prop('palace_corner', 122, 4, 2, 2);
      prop('palace_corner', 4, 122, 2, 2);
      prop('palace_corner', 122, 122, 2, 2);
      // 四门归中：N 主门/S 摘星楼门（sw 原版）、W 渑池门/E 鹿台门（se 镜像）；中性石灰城台
      prop('gate_keep', 58, 4, 12, 6, { facing: 'sw' });
      prop('gate_keep', 58, 122, 12, 6, { facing: 'sw' });
      prop('gate_keep', 4, 58, 6, 12, { facing: 'se' });
      prop('gate_keep', 118, 58, 6, 12, { facing: 'se' });

      // ===== 鹿台宫城（北城中央）：宫墙环 + 汉白玉广场 + 太和殿式主殿 + 双配殿 + 白塔 =====
      rect(52, 22, 26, 20, (x, y) => setT(x, y, 'ground_marble'));
      for (let x = 52; x <= 70; x += 6) prop('palace_wall_u6', x, 20, 6, 2);
      prop('palace_wall_u2', 76, 20, 2, 2);
      prop('palace_wall_u6', 52, 42, 6, 2);
      prop('palace_wall_u2', 58, 42, 2, 2);
      prop('palace_wall_u2', 60, 42, 2, 2);
      prop('palace_wall_u6', 66, 42, 6, 2);
      prop('palace_wall_u6', 72, 42, 6, 2);
      for (const gx of [50, 78]) {
        for (let y = 22; y <= 34; y += 6) prop('palace_wall_v6', gx, y, 2, 6);
        prop('palace_wall_v2', gx, 40, 2, 2);
      }
      prop('palace_corner', 50, 20, 2, 2);
      prop('palace_corner', 78, 20, 2, 2);
      prop('palace_corner', 50, 42, 2, 2);
      prop('palace_corner', 78, 42, 2, 2);
      prop('palace_gate', 62, 42, 4, 2, { facing: 'sw' });
      prop('palace_hall', 59, 24, 10, 10);
      prop('palace_hall_s', 52, 28, 4, 4);
      prop('palace_hall_s', 72, 28, 4, 4);
      prop('pagoda', 73, 22, 3, 3);
      // 宫前广场（汉白玉）：宫门 → 东西大御道之间
      rect(52, 44, 26, 6, (x, y) => setT(x, y, 'ground_marble'));
      // 宫前广场松柏列植（参考图广场行道树）+ 殿角置石
      // marble 广场非 base 地面，canPlace 拒收 → 构件用 prop 强制放置
      for (const gx of [54, 58, 70, 74]) prop('tree', gx, 45, 1, 1, { variant: 'pine' });
      for (const gx of [54, 58, 70, 74]) prop('tree', gx, 48, 1, 1, { variant: 'pine' });
      prop('rock', 53, 46, 1, 1, { variant: 'moss' });
      prop('rock', 75, 46, 1, 1, { variant: 'moss' });

      // ===== 官署楼阁区：宫城东侧，青瓦鼓楼 + 灰瓦大殿 =====
      // bell_tower（三层青瓦鼓楼 7×7）+ hall（灰瓦重檐大殿 6×6 + 汉白玉台基）。
      // 广场为 marble（非 base），全部构件 prop 强制放置；坐标避开东环路 x110..114。
      // 2026-12-03 修放置：hall 贴图内容宽 815px ≈ 足迹屏幕宽 384px 的 2.1 倍，左右各
      // 溢出约 6 格——与鼓楼同摆半场时东翼必压鼓楼台基（用户截图反馈「歪 + 重叠」，
      // 实为右侧被遮挡后整座殿视觉左重右轻）。两殿分置广场对角：大殿西南 (86,42)、
      // 鼓楼东北 (102,21)，等距屏幕净距 540px，溢出翼全部落在空旷白石上。
      rect(81, 20, 29, 30, (x, y) => setT(x, y, 'ground_marble'));
      prop('bell_tower', 102, 21, 7, 7);
      prop('hall', 94, 42, 6, 6);
      // 广场四周松柏行植 + 太湖石点缀（避开两殿足迹与其贴图溢出区）
      for (const gx of [84, 88, 92]) prop('tree', gx, 20, 1, 1, { variant: 'pine' });
      for (const gx of [84, 88, 96, 101]) prop('tree', gx, 49, 1, 1, { variant: 'pine' });
      prop('tree', 98, 30, 1, 1, { variant: 'pine' });   // 两殿之间广场中心
      prop('rock', 100, 34, 1, 1, { variant: 'moss' });  // 中心树旁置石
      prop('rock', 84, 49, 1, 1, { variant: 'moss' });   // 大殿西南角前景

      // ===== 四坊规划（2026-11-29 对称重排）=====
      // 宫城居北、十字御街分四坊：西北/西南/东南为居民坊（9×9 合院成行成列），
      // 宫城东侧补一列两座合院；东南坊临街首格作「市楼」（大宅形制）。
      // 全城只保留两种画风——宫城/城门金瓦宫殿系 + 民居/市楼灰瓦合院系；
      // 原金瓦配殿坊署（palace_hall_s）贴图 604px 远超 4×4 足迹投影 256px，
      // 压在民居屋面上显乱，已全部撤除，市坊改由坊门 + 市楼 + 货箱表现。
      // 民居朝向按坊对称：西半城 se（面朝东）、东半城 sw（面朝西）；
      // 变体按行三档轮换（基础图 / v2 / v3），同排同款、邻排不同，消除随机镜像感。
      const HOUSE_VARIANTS = [undefined, 'v2', 'v3'];
      // 民居三形制轮换（2026-12-01 用户反馈"建筑大量重复"）：house 合院 / tower 二层临街楼 /
      // manor 纵深多进大宅；形制并入 variant 通道（候选 city/house_9x9_<f>_<form>[_vN].png，
      // 缺图自动回落基础合院）。同坊形制按行轮换、色差按列轮换——30 座民居同款组合不重复出现。
      const HOUSE_FORMS = [undefined, 'tower', 'manor'];
      const putHouse = (gx, gy, facing, row, colIdx = 0) => {
        const form = HOUSE_FORMS[row % HOUSE_FORMS.length];
        const cv = HOUSE_VARIANTS[colIdx % HOUSE_VARIANTS.length];
        const variant = form === undefined ? cv : [form, cv].filter(Boolean).join('_');
        placeNear('house', gx, gy, 9, 9, { facing, ...(variant ? { variant } : {}) });
      };

      // ===== 四坊民居（9×9 合院，成行成列；2026-12-01 扩图：行列间距 2~3 格 → 5~14 格）=====
      // 列坐标避开两侧城门城台：西门 gate_keep(4,58) 占 x4..9、东门(118,58) 占 x118..123。
      // 西半城列 x10/24/38、东半城列 x53/67/81/95；西北坊行 y16/30/44，
      // 南半城行 y68/84/102（横巷 y79..81、御河 y96..98 穿插其间）
      // 西北坊：三行三列（形制：行0 合院 / 行1 二层楼 / 行2 大宅）
      for (let r = 0; r < 3; r++) for (const [ci, gx] of [10, 24, 38].entries()) putHouse(gx, [16, 30, 44][r], 'se', r, ci);
      // 西南坊：三行三列（形制错开西北坊：行0 大宅 / 行1 合院 / 行2 二层楼）
      for (let r = 0; r < 3; r++) for (const [ci, gx] of [10, 24, 38].entries()) putHouse(gx, [68, 84, 102][r], 'se', (r + 2) % 3, ci);
      // 东南坊：三行四列，首格 (53,68) 为市楼（大宅形制 v3）；形制：行0 大宅 / 行1 二层楼 / 行2 合院
      // 2026-12-02 朝向统一：全城民居一律 se（朝屏幕右下）——原东半城 sw 与西半城
      // 相对夹御街的对称布局观感杂乱，用户两次反馈朝向不对，改为一律右下朝向。
      for (let r = 0; r < 3; r++) for (const [ci, gx] of [53, 67, 81, 95].entries()) {
        if (gx === 53 && r === 0) { placeNear('house', 53, 68, 9, 9, { facing: 'se', variant: 'manor_v3' }); continue; }
        putHouse(gx, [68, 84, 102][r], 'se', (r + 2) % 3, ci);
      }

      // ===== 御河：南坊中段横贯运河 + 三座三孔石桥 =====
      // 河道 y96..98（西南/东南坊第二行 y84..92 与第三行 y102..110 之间），东西两端贴内墙 x6..121。
      rect(6, 96, 116, 3, (x, y) => setT(x, y, 'ground_water'));
      // 石桥 3×5（桥面全部格可穿行）：主桥在南北御街（x61..67）中线上，另两座方便坊间南北通行
      prop('bridge', 63, 94, 3, 5);
      prop('bridge', 23, 94, 3, 5);
      prop('bridge', 80, 94, 3, 5);
      // 桥头石灯与置石（参考图桥头绿化小品）
      for (const [gx, gy] of [[61, 92], [67, 92], [61, 102], [67, 102]]) {
        tryProp('lantern_post', gx, gy, 1, 1);
      }
      for (const [gx, gy] of [[21, 92], [84, 92], [21, 102], [84, 102]]) {
        tryProp('rock', gx, gy, 1, 1, { variant: 'moss' });
      }
      // 河岸柳树行（leaf 树贴河缘，参考图河岸密植）；桥头 x19..27 / 59..69 / 76..86
      // 已有石灯与太湖石占位（2026-12-02 修放置：柳树避开桥头，不再与石灯叠置）
      for (let x = 8; x < 120; x += 4) {
        if ((x >= 19 && x <= 27) || (x >= 59 && x <= 69) || (x >= 76 && x <= 86)) continue;
        tryProp('tree', x, 93, 1, 1, { variant: 'leaf' });
        tryProp('tree', x, 101, 1, 1, { variant: 'leaf' });
      }

      // ===== 御街行道松柏（参考图行道树）：东西大御道两侧成行，御街两缘列植 =====
      for (let x = 8; x < 120; x += 6) {
        tryProp('tree', x, 58, 1, 1, { variant: 'pine' });
        tryProp('tree', x, 69, 1, 1, { variant: 'pine' });
      }
      for (let y = 84; y < 120; y += 5) {
        tryProp('tree', 58, y, 1, 1, { variant: 'pine' });
        tryProp('tree', 70, y, 1, 1, { variant: 'pine' });
      }
      for (const gy of [58, 88]) for (const gx of [32, 50, 78, 96]) tryProp('tree', gx, gy, 1, 1, { variant: 'leaf' });

      // ===== 南横巷市坊：双坊门 + 酒池 + 少量货箱/井/碑——全部是建筑与石作构件。
      // 市楼在东南坊首格（大宅形制）俯瞰整条横巷。
      // 酒池夹在西南坊第三列（x38..46）与市楼（x53..61）之间：x47..50
      // （2026-12-02 收窄 5→4：市楼贴图西溢 ~30px，池宽 5 时西翼压到水面，留出 x51..52 绿隔）
      rect(47, 74, 4, 4, (x, y) => setT(x, y, 'ground_water'));
      // 坊门横跨横巷：canPlace 拒收路面格，这里必须用 prop 强制放置（paifang 中列/中行
      // 在 prop() 里已登记为 passable 通道，与 core/iso.ts 的 archLane 一致，不会堵路）
      prop('paifang', 44, 79, 3, 3, { facing: 'sw' });   // 西坊门（横巷西段）
      prop('paifang', 70, 79, 3, 3, { facing: 'sw' });   // 东坊门（横巷东段）
      for (const [gx, gy] of [[42, 77], [50, 84], [60, 77], [78, 84]]) tryProp('crate', gx, gy, 1, 1);
      for (const [type, gx, gy] of [['well', 52, 84], ['well', 50, 73], ['stele', 40, 84], ['stele', 76, 77]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'nvwagong', name: '女娲宫', seed: 20261141,
    cols: 88, rows: 88,
    base: 'ground_stone', signature: 'sacred-temple',
    tagline: '圣庙香庭 · 娲皇宫阙 · 七宝池畔',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.040, lampStep: 10,
    deco: [['lantern_post', 0.30], ['incense', 0.26], ['tree', 0.22], ['stele', 0.14], ['rock', 0.08]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 44, gy: 86, to: 'zhaoge', toGx: 62, toGy: 1, label: '朝歌城' },
        { gx: 86, gy: 44, to: 'difu', toGx: 78, toGy: 48, label: '朝歌 · 鹿台' },
      ],
      npc: { gx: 44, gy: 40, name: '女娲娘娘' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, setT } = c;
      // 南口 → 三重阶陛 → 宫前广场 → 娲皇大殿
      line([[44, 86], [44, 64]], 6, 'ground_stone');
      rect(34, 58, 22, 12, (x, y) => markR(x, y, 'ground_stone'));
      line([[44, 58], [44, 46]], 6, 'ground_stone');
      rect(32, 34, 26, 18, (x, y) => markR(x, y, 'ground_stone'));
      // 娲皇大殿居中高台
      placeNear('hall', 41, 22, 7, 6);
      // 山门牌坊 + 七宝池（浅水方池）+ 香炉阵
      placeNear('paifang', 38, 62, 3, 3);
      for (const [gx, gy] of [[30, 44], [58, 44]]) rect(gx - 3, gy - 2, 7, 5, (x, y) => setT(x, y, 'ground_water'));
      // 东支路：宫前广场东出，通摘星楼（后画覆盖池面，天然成堤）
      line([[44, 46], [86, 44]], 5, 'ground_stone');
      // 东支路：宫前广场东出，通摘星楼（后画覆盖池面，天然成堤）
      line([[44, 46], [86, 44]], 5, 'ground_stone');
      for (const [type, gx, gy] of [['incense', 36, 42], ['incense', 52, 42], ['stele', 26, 56], ['stele', 62, 56], ['well', 44, 70]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'sishuiguan', name: '汜水关', seed: 20261142,
    cols: 96, rows: 88,
    base: 'ground_dirt', signature: 'border-pass',
    tagline: '一夫当关 · 关楼横贯 · 妖兵列阵',
    treeVariant: 'dead', rockVariant: 'dark',
    decoDensity: 0.030, lampStep: 10,
    deco: [['rock', 0.34], ['fence', 0.26], ['tree', 0.16], ['stele', 0.14], ['lantern_post', 0.10]],
    anchors: {
      spawns: [
        { gx: 24, gy: 22, group: ['jiaotu', 'kulou'] },
        { gx: 70, gy: 20, group: ['kulou', 'kulou'] },
        { gx: 30, gy: 44, group: ['jiaotu'] },
        { gx: 66, gy: 44, group: ['jiaotu', 'zhizhu'] },
        { gx: 24, gy: 64, group: ['kulou'] },
        { gx: 72, gy: 66, group: ['jiaotu', 'heixiong'] },
      ],
      exits: [
        { gx: 94, gy: 44, to: 'mianchi', toGx: 1, toGy: 44, label: '渑池县' },
        { gx: 1, gy: 44, to: 'chuanyunguan', toGx: 86, toGy: 52, label: '穿云关' },
        { gx: 48, gy: 1, to: 'juelongling', toGx: 118, toGy: 52, label: '绝龙岭' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 关道横贯东西：东口 → 关楼广场 → 西口；北支路：关楼北上，通绝龙岭
      line([[94, 44], [1, 44]], 7, 'ground_stone');
      line([[48, 44], [48, 1]], 5, 'ground_stone');
      rect(38, 36, 20, 16, (x, y) => markR(x, y, 'ground_stone'));
      // 关楼居中（一夫当关）+ 两侧城墙段
      placeNear('hall', 44, 30, 7, 6);
      for (const w of [
        { type: 'city_wall_u6', gx: 24, gy: 30, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 24, gy: 34, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 66, gy: 30, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 70, gy: 34, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 24, gy: 56, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 24, gy: 50, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 66, gy: 56, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 70, gy: 50, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      // 关门牌坊 + 关厢石碑
      placeNear('paifang', 86, 40, 3, 3);
      for (const [type, gx, gy] of [['stele', 40, 50], ['crate', 32, 52], ['well', 58, 52]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'panxi', name: '磻溪', seed: 20261143,
    cols: 88, rows: 96,
    base: 'ground_grass', signature: 'angling-creek',
    tagline: '渭水一湾 · 直钩钓台 · 柳岸柴扉',
    treeVariant: 'leaf', rockVariant: 'moss',
    decoDensity: 0.052, lampStep: 14,
    deco: [['tree', 0.46], ['fence', 0.20], ['rock', 0.14], ['stall', 0.10], ['well', 0.10]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 86, gy: 44, to: 'taoyuan', toGx: 10, toGy: 79, label: '西岐城' },
        { gx: 44, gy: 1, to: 'fengmingshan', toGx: 40, toGy: 78, label: '凤鸣山' },
        { gx: 44, gy: 94, to: 'zhongnanshan', toGx: 44, toGy: 102, label: '终南山' },
        { gx: 1, gy: 40, to: 'wild_yunmeng', toGx: 1, toGy: 44, label: '云梦泽' },
      ],
      npc: { gx: 56, gy: 40, name: '武吉' },
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, tryProp } = c;
      // 渭水一湾：斜贯西南的溪流
      waterLine([[0, 70], [24, 60], [52, 66], [87, 58]], 9);
      // 东口 → 溪畔小径 → 钓台坪；北支路：通凤鸣山；南支路：通终南山；西支路：泽畔西行，通云梦泽
      line([[86, 44], [56, 40], [40, 52]], 5, 'ground_dirt');
      line([[56, 40], [44, 1]], 5, 'ground_dirt');
      line([[40, 52], [44, 94]], 5, 'ground_dirt');
      line([[56, 40], [1, 40]], 5, 'ground_dirt');
      rect(34, 48, 14, 10, (x, y) => markR(x, y, 'ground_stone'));
      // 直钩钓台（临水石台）+ 茅屋柴扉 + 溪畔草堂
      prop('bridge', 36, 60, 3, 5);
      placeNear('house', 22, 40, 4, 4, { variant: 'lattice', facing: 'se' });
      placeNear('hall', 66, 34, 6, 6);
      // 溪畔石碑与栅栏
      for (const [type, gx, gy] of [['stele', 46, 54], ['well', 64, 44], ['crate', 70, 48]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
      // 沿溪栅栏点缀
      for (let gx = 8; gx < 80; gx += 9) tryProp('fence', gx, 66, 2, 1);
    },
  },

  {
    id: 'juelongling', name: '绝龙岭', seed: 20261144,
    cols: 120, rows: 104,
    base: 'ground_dirt', signature: 'dead-dragon-ridge',
    tagline: '枯木怪岭 · 石阵天绝 · 太师亲征之地',
    treeVariant: 'dead', rockVariant: 'dark', bridgeVariant: 'dark',
    decoDensity: 0.046, lampStep: 0,
    deco: [['rock', 0.44], ['tree', 0.34], ['stele', 0.12], ['fence', 0.10]],
    decoDensityAt: (gx, gy) => {
      const d = Math.hypot(gx - 30, gy - 52);
      if (d < 14) return 0.012;
      if (d < 24) return 0.030;
      return 0.075;
    },
    anchors: {
      spawns: [
        { gx: 60, gy: 20, group: ['jiaotu', 'jiaotu'] },
        { gx: 92, gy: 36, group: ['jiaotu'] },
        { gx: 88, gy: 70, group: ['zhizhu', 'kulou'] },
        { gx: 56, gy: 82, group: ['jiaotu', 'heixiong'] },
        { gx: 20, gy: 52, group: ['wenzhong'] },
      ],
      exits: [
        { gx: 118, gy: 52, to: 'sishuiguan', toGx: 48, toGy: 1, label: '汜水关' },
        { gx: 60, gy: 1, to: 'wild_luanzang', toGx: 11, toGy: 1, label: '黄泉鬼渡' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, setT } = c;
      // 东口 → 岭脊干道 → 深谷场坪（太师结阵处）；北支路：岭脊北上黄泉古道
      line([[118, 52], [76, 52]], 6, 'ground_dirt');
      line([[76, 52], [60, 1]], 5, 'ground_dirt');
      line([[76, 52], [60, 36], [44, 52]], 5, 'ground_dirt');
      line([[44, 52], [30, 52]], 6, 'ground_stone');
      rect(16, 42, 26, 20, (x, y) => markR(x, y, 'ground_stone'));
      // 岭上石阵（八方位黑石柱）
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        placeNear('rock', Math.round(29 + Math.cos(a) * 9), Math.round(52 + Math.sin(a) * 9), 1, 1, { variant: 'dark' });
      }
      // 枯木关隘牌坊 + 殒命碑 + 太师行辕
      placeNear('paifang', 108, 48, 3, 3);
      placeNear('hall', 48, 34, 6, 6);
      for (const [type, gx, gy] of [['stele', 24, 48], ['stele', 24, 56], ['crate', 70, 48]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'fengmingshan', name: '凤鸣山', seed: 20261151,
    cols: 80, rows: 80,
    base: 'ground_grass', signature: 'phoenix-hill',
    tagline: '凤鸣岐山 · 梧桐引凤 · 祥瑞之台',
    treeVariant: 'leaf', rockVariant: 'moss',
    decoDensity: 0.056, lampStep: 14,
    deco: [['tree', 0.58], ['rock', 0.16], ['fence', 0.12], ['lantern_post', 0.08], ['well', 0.06]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 40, gy: 78, to: 'panxi', toGx: 44, toGy: 1, label: '磻溪' },
        { gx: 78, gy: 40, to: 'xidacamp', toGx: 1, toGy: 44, label: '西岐大营' },
        { gx: 40, gy: 1, to: 'wild_heifeng', toGx: 1, toGy: 62, label: '穿云岭古道' },
      ],
      npc: { gx: 40, gy: 40, name: '散宜生' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 南口 → 山道 → 凤鸣台；北支路：凤鸣台北上，通穿云岭；北支路：凤鸣台北上，通穿云岭
      line([[40, 78], [40, 52]], 5, 'ground_dirt');
      line([[40, 52], [40, 1]], 4, 'ground_dirt');
      line([[40, 52], [40, 1]], 4, 'ground_dirt');
      rect(32, 44, 17, 14, (x, y) => markR(x, y, 'ground_stone'));
      line([[40, 44], [40, 34]], 5, 'ground_dirt');
      line([[49, 44], [78, 40]], 5, 'ground_dirt');
      // 凤栖殿 + 凤鸣台
      placeNear('hall', 36, 26, 7, 6);
      placeNear('paifang', 36, 50, 3, 3);
      for (const [type, gx, gy] of [['stele', 34, 40], ['stele', 48, 40], ['well', 52, 52], ['crate', 30, 54]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'xidacamp', name: '西岐大营', seed: 20261152,
    cols: 100, rows: 72,
    base: 'ground_dirt', signature: 'military-camp',
    tagline: '伐商大营 · 连营军帐 · 粮秣如山',
    treeVariant: 'pine', rockVariant: 'moss',
    decoDensity: 0.034, lampStep: 12,
    deco: [['fence', 0.34], ['crate', 0.24], ['lantern_post', 0.20], ['tree', 0.14], ['stall', 0.08]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 48, gy: 1, to: 'jiepaiguan', toGx: 44, toGy: 78, label: '界牌关' },
        { gx: 48, gy: 70, to: 'taoyuan', toGx: 149, toGy: 79, label: '西岐城' },
        { gx: 1, gy: 44, to: 'fengmingshan', toGx: 78, toGy: 40, label: '凤鸣山' },
      ],
      npc: { gx: 48, gy: 40, name: '南宫适' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, tryProp } = c;
      // 西口 → 营内主道 → 北口；南支路：中军帐南出，通西岐城东门
      line([[1, 44], [48, 44], [48, 1]], 6, 'ground_dirt');
      line([[48, 44], [48, 70]], 5, 'ground_dirt');
      // 校场与中军帐
      rect(30, 34, 36, 20, (x, y) => markR(x, y, 'ground_stone'));
      placeNear('hall', 40, 28, 7, 6);
      placeNear('hall', 62, 36, 6, 5);
      // 连营栅栏 + 粮秣
      for (let gx = 8; gx < 92; gx += 12) tryProp('fence', gx, 60, 3, 1);
      for (const [type, gx, gy] of [['crate', 12, 38], ['crate', 16, 42], ['crate', 20, 36], ['stall', 72, 50, { variant: 'silk' }], ['well', 24, 48]]) {
        placeNear(type, gx, gy, 1, 1, gx === 72 ? { variant: 'silk' } : {});
      }
    },
  },

  {
    id: 'jiepaiguan', name: '界牌关', seed: 20261153,
    cols: 96, rows: 80,
    base: 'ground_dirt', signature: 'border-fortress',
    tagline: '五关首镇 · 关墙夹道 · 妖兵前哨',
    treeVariant: 'dead', rockVariant: 'dark',
    decoDensity: 0.032, lampStep: 10,
    deco: [['fence', 0.30], ['rock', 0.28], ['stele', 0.16], ['lantern_post', 0.14], ['tree', 0.12]],
    anchors: {
      spawns: [
        { gx: 26, gy: 22, group: ['jiaotu', 'kulou'] },
        { gx: 68, gy: 20, group: ['kulou', 'kulou'] },
        { gx: 26, gy: 44, group: ['jiaotu'] },
        { gx: 70, gy: 46, group: ['jiaotu', 'zhizhu'] },
        { gx: 46, gy: 64, group: ['kulou', 'heixiong'] },
      ],
      exits: [
        { gx: 44, gy: 78, to: 'xidacamp', toGx: 48, toGy: 1, label: '西岐大营' },
        { gx: 44, gy: 1, to: 'lintongguan', toGx: 40, toGy: 98, label: '临潼关' },
        { gx: 1, gy: 44, to: 'yanshan', toGx: 78, toGy: 44, label: '燕山' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 南口 → 关道 → 关楼广场 → 北口；西支路通燕山
      line([[44, 78], [44, 44], [44, 1]], 6, 'ground_stone');
      rect(32, 38, 26, 14, (x, y) => markR(x, y, 'ground_stone'));
      line([[32, 44], [1, 44]], 5, 'ground_stone');
      // 关楼 + 两侧关墙
      placeNear('hall', 38, 30, 7, 6);
      for (const w of [
        { type: 'city_wall_u6', gx: 22, gy: 34, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 22, gy: 38, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 64, gy: 34, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 68, gy: 38, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      placeNear('paifang', 40, 72, 3, 3);
      for (const [type, gx, gy] of [['stele', 36, 52], ['stele', 54, 52], ['crate', 28, 56]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'yanshan', name: '燕山', seed: 20261154,
    cols: 80, rows: 88,
    base: 'ground_grass', signature: 'cliff-path',
    tagline: '燕山栈道 · 悬崖松风 · 云中子别院',
    treeVariant: 'pine', rockVariant: 'moss',
    decoDensity: 0.048, lampStep: 14,
    deco: [['tree', 0.44], ['rock', 0.30], ['fence', 0.14], ['stele', 0.06], ['lantern_post', 0.06]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 1, gy: 44, to: 'jizhou', toGx: 1, toGy: 52, label: '冀州' },
        { gx: 78, gy: 44, to: 'jiepaiguan', toGx: 1, toGy: 44, label: '界牌关' },
        { gx: 40, gy: 1, to: 'zhongnanshan', toGx: 44, toGy: 102, label: '终南山' },
      ],
      npc: { gx: 40, gy: 44, name: '雷震子' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, setT } = c;
      // 西口 → 栈道 → 山腰平台；北支路：山腰北上天门，通终南山
      line([[78, 44], [40, 44], [40, 20]], 5, 'ground_dirt');
      line([[40, 44], [1, 44]], 5, 'ground_dirt');
      line([[40, 20], [40, 1]], 4, 'ground_dirt');
      line([[40, 20], [40, 1]], 4, 'ground_dirt');
      rect(32, 38, 18, 12, (x, y) => markR(x, y, 'ground_stone'));
      // 悬崖（东缘断崖水带意象）
      setT(74, 30, 'ground_water');
      for (let gy = 26; gy < 36; gy++) setT(75, gy, 'ground_water');
      // 云中子别院 + 山亭
      placeNear('hall', 34, 26, 6, 6);
      placeNear('paifang', 36, 50, 3, 3);
      for (const [type, gx, gy] of [['stele', 34, 52], ['well', 48, 52], ['crate', 26, 48]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'zhongnanshan', name: '终南山', seed: 20261155,
    cols: 96, rows: 104,
    base: 'ground_grass', signature: 'immortal-forest',
    tagline: '终南福地 · 巨阙松林 · 炼气士洞天',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.058, lampStep: 14,
    deco: [['tree', 0.56], ['rock', 0.20], ['incense', 0.10], ['lantern_post', 0.08], ['stele', 0.06]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 44, gy: 102, to: 'panxi', toGx: 44, toGy: 94, label: '磻溪' },
        { gx: 1, gy: 52, to: 'yanshan', toGx: 40, toGy: 1, label: '燕山' },
      ],
      npc: { gx: 48, gy: 44, name: '云中子' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 南口 → 林间道 → 洞府广场
      line([[44, 102], [44, 66], [48, 52]], 5, 'ground_dirt');
      rect(38, 38, 22, 14, (x, y) => markR(x, y, 'ground_stone'));
      // 终南山洞府
      placeNear('hall', 44, 28, 7, 6);
      placeNear('paifang', 40, 62, 3, 3);
      for (const [type, gx, gy] of [['incense', 40, 46], ['incense', 56, 46], ['stele', 34, 54], ['well', 62, 56]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'lintongguan', name: '临潼关', seed: 20261156,
    cols: 80, rows: 100,
    base: 'ground_dirt', signature: 'towered-pass',
    tagline: '五关次镇 · 纵贯关道 · 妖兵列栈',
    treeVariant: 'dead', rockVariant: 'dark',
    decoDensity: 0.032, lampStep: 10,
    deco: [['rock', 0.32], ['fence', 0.28], ['stele', 0.16], ['lantern_post', 0.14], ['tree', 0.10]],
    anchors: {
      spawns: [
        { gx: 30, gy: 24, group: ['jiaotu', 'kulou'] },
        { gx: 52, gy: 22, group: ['kulou'] },
        { gx: 30, gy: 44, group: ['jiaotu'] },
        { gx: 52, gy: 46, group: ['kulou', 'zhizhu'] },
        { gx: 40, gy: 64, group: ['jiaotu', 'heixiong'] },
      ],
      exits: [
        { gx: 40, gy: 98, to: 'jiepaiguan', toGx: 44, toGy: 1, label: '界牌关' },
        { gx: 40, gy: 1, to: 'chuanyunguan', toGx: 44, toGy: 102, label: '穿云关' },
        // 打样期搭桥：西口回骷髅山白骨洞（界牌关/穿云关打样期隐藏，原出口保留数据）
        { gx: 1, gy: 55, to: 'wild_shanxiao', toGx: 102, toGy: 80, label: '骷髅山白骨洞' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 纵贯关道：南口 → 关楼 → 北口
      line([[40, 98], [40, 1]], 6, 'ground_stone');
      rect(30, 38, 22, 14, (x, y) => markR(x, y, 'ground_stone'));
      placeNear('hall', 34, 30, 7, 6);
      for (const w of [
        { type: 'city_wall_u6', gx: 18, gy: 34, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 18, gy: 38, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 54, gy: 34, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 58, gy: 38, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      placeNear('paifang', 36, 80, 3, 3);
      for (const [type, gx, gy] of [['stele', 34, 52], ['crate', 48, 52], ['well', 26, 52]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'chuanyunguan', name: '穿云关', seed: 20261157,
    cols: 88, rows: 104,
    base: 'ground_dirt', signature: 'misty-pass',
    tagline: '云雾锁关 · 石阶穿云 · 妖幡招展',
    treeVariant: 'dead', rockVariant: 'dark',
    decoDensity: 0.036, lampStep: 10,
    deco: [['rock', 0.34], ['fence', 0.24], ['lantern_post', 0.18], ['stele', 0.14], ['tree', 0.10]],
    decoDensityAt: (gx, gy) => (gy > 20 && gy < 40 ? 0.014 : 0.05),
    anchors: {
      spawns: [
        { gx: 36, gy: 26, group: ['jiaotu', 'kulou'] },
        { gx: 56, gy: 28, group: ['kulou', 'kulou'] },
        { gx: 34, gy: 50, group: ['jiaotu'] },
        { gx: 58, gy: 52, group: ['jiaotu', 'zhizhu'] },
        { gx: 44, gy: 72, group: ['kulou', 'heixiong'] },
      ],
      exits: [
        { gx: 44, gy: 102, to: 'lintongguan', toGx: 40, toGy: 1, label: '临潼关' },
        { gx: 86, gy: 52, to: 'sishuiguan', toGx: 1, toGy: 44, label: '汜水关' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, setT } = c;
      // 云雾带（浅水意象横贯中部，关道穿雾而上）
      for (let gy = 22; gy < 38; gy++) for (let gx = 0; gx < 16; gx++) setT(gx, gy, 'ground_water');
      for (let gy = 24; gy < 36; gy++) for (let gx = 72; gx < 88; gx++) setT(gx, gy, 'ground_water');
      // 纵贯关道；东支路：关城东出，通汜水关
      line([[44, 102], [44, 1]], 6, 'ground_stone');
      line([[44, 52], [86, 52]], 5, 'ground_stone');
      rect(32, 42, 26, 16, (x, y) => markR(x, y, 'ground_stone'));
      placeNear('hall', 36, 34, 7, 6);
      for (const w of [
        { type: 'city_wall_u6', gx: 20, gy: 46, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 20, gy: 50, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 62, gy: 46, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 66, gy: 50, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      placeNear('paifang', 40, 96, 3, 3);
      for (const [type, gx, gy] of [['stele', 36, 58], ['stele', 54, 58], ['crate', 30, 64]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'mianchi', name: '渑池县', seed: 20261158,
    cols: 104, rows: 96,
    base: 'ground_dirt', signature: 'last-pass',
    tagline: '五关最后一城 · 县城坚壁 · 妖氛最重',
    treeVariant: 'dead', rockVariant: 'dark', bridgeVariant: 'dark',
    decoDensity: 0.034, lampStep: 10,
    deco: [['rock', 0.30], ['fence', 0.26], ['stele', 0.18], ['lantern_post', 0.14], ['crate', 0.12]],
    anchors: {
      spawns: [
        { gx: 28, gy: 26, group: ['jiaotu', 'jiaotu'] },
        { gx: 74, gy: 24, group: ['kulou', 'kulou'] },
        { gx: 26, gy: 48, group: ['zhizhu'] },
        { gx: 78, gy: 50, group: ['jiaotu', 'zhizhu'] },
        { gx: 34, gy: 70, group: ['kulou', 'heixiong'] },
        { gx: 72, gy: 72, group: ['jiaotu', 'kulou'] },
      ],
      exits: [
        { gx: 1, gy: 44, to: 'sishuiguan', toGx: 94, toGy: 44, label: '汜水关' },
        { gx: 102, gy: 48, to: 'zhaoge', toGx: 1, toGy: 64, label: '朝歌城' },
        { gx: 70, gy: 1, to: 'difu', toGx: 78, toGy: 48, label: '朝歌 · 鹿台' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 纵贯官道：南口 → 县城广场 → 北口；东官道：县城东出，直通朝歌城
      line([[44, 94], [44, 1]], 6, 'ground_stone');
      line([[44, 48], [1, 44]], 5, 'ground_stone');
      line([[44, 48], [102, 48]], 5, 'ground_stone');
      rect(32, 40, 28, 18, (x, y) => markR(x, y, 'ground_stone'));
      // 张奎行辕（守将府邸）
      placeNear('hall', 38, 32, 7, 6);
      for (const w of [
        { type: 'city_wall_u6', gx: 22, gy: 44, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 22, gy: 48, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 68, gy: 44, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 72, gy: 48, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 22, gy: 60, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 22, gy: 54, w: 2, h: 6 },
        { type: 'city_wall_u6', gx: 68, gy: 60, w: 6, h: 2 },
        { type: 'city_wall_v6', gx: 72, gy: 54, w: 2, h: 6 },
      ]) placeNear(w.type, w.gx, w.gy, w.w, w.h);
      placeNear('paifang', 40, 88, 3, 3);
      for (const [type, gx, gy] of [['stele', 36, 60], ['stele', 58, 60], ['crate', 40, 62], ['well', 60, 40]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'jizhou', name: '冀州', seed: 20261159,
    cols: 88, rows: 112,
    base: 'ground_grass', signature: 'rebel-city',
    tagline: '冀州侯城 · 反商义旗 · 妲己故里',
    treeVariant: 'leaf', rockVariant: 'moss',
    decoDensity: 0.046, lampStep: 12,
    deco: [['tree', 0.34], ['stall', 0.22], ['lantern_post', 0.18], ['fence', 0.14], ['well', 0.12]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 44, gy: 1, to: 'beihai', toGx: 56, toGy: 78, label: '北海' },
        { gx: 86, gy: 52, to: 'zhaoge', toGx: 66, toGy: 1, label: '朝歌城' },
        { gx: 1, gy: 52, to: 'yanshan', toGx: 1, toGy: 44, label: '燕山' },
      ],
      npc: { gx: 48, gy: 44, name: '苏护' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 东口 → 十字街 → 侯府；北支路：十字街北出，通北海；西支路：西出通燕山
      line([[86, 52], [48, 52], [48, 20]], 6, 'ground_dirt');
      line([[48, 52], [48, 96]], 5, 'ground_dirt');
      line([[48, 52], [16, 52]], 5, 'ground_dirt');
      line([[48, 20], [44, 1]], 5, 'ground_dirt');
      line([[16, 52], [1, 52]], 5, 'ground_dirt');
      rect(40, 36, 22, 16, (x, y) => markR(x, y, 'ground_stone'));
      // 冀州侯府
      placeNear('hall', 42, 24, 7, 6);
      placeNear('paifang', 44, 58, 3, 3);
      for (const [type, gx, gy] of [['stall', 36, 60, { variant: 'silk' }], ['stall', 60, 58], ['well', 30, 46], ['crate', 66, 46]]) {
        placeNear(type, gx, gy, 1, 1, gx === 36 ? { variant: 'silk' } : {});
      }
      for (const [gx, gy] of [[26, 62], [68, 64]]) placeNear('house', gx, gy, 4, 4, { variant: 'lattice', facing: 'sw' });
    },
  },

  {
    id: 'meishan', name: '梅山', seed: 20261160,
    cols: 104, rows: 72,
    base: 'ground_grass', signature: 'bandit-stronghold',
    tagline: '梅山七怪 · 木寨围山 · 白猿称尊',
    treeVariant: 'leaf', rockVariant: 'dark',
    decoDensity: 0.050, lampStep: 0,
    deco: [['tree', 0.44], ['rock', 0.30], ['fence', 0.22], ['crate', 0.04]],
    anchors: {
      spawns: [
        { gx: 40, gy: 20, group: ['jiaotu'] },
        { gx: 66, gy: 24, group: ['jiaotu', 'zhizhu'] },
        { gx: 26, gy: 44, group: ['shanxiao'] },
        { gx: 76, gy: 48, group: ['jiaotu', 'shanxiao'] },
        { gx: 24, gy: 44, group: ['yuanhong'] },
      ],
      exits: [
        { gx: 1, gy: 44, to: 'wild_shanxiao', toGx: 102, toGy: 52, label: '骷髅山白骨洞' },
        { gx: 40, gy: 1, to: 'qianyuan', toGx: 46, toGy: 70, label: '乾元山金光洞' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear, tryProp } = c;
      // 西口 → 山寨主道 → 寨心场坪（袁洪称尊处）；北支路：寨北小径，通乾元山
      line([[1, 44], [40, 44]], 6, 'ground_dirt');
      line([[40, 44], [40, 1]], 4, 'ground_dirt');
      rect(16, 34, 22, 20, (x, y) => markR(x, y, 'ground_stone'));
      // 木寨栅栏围山
      for (let gy = 10; gy < 66; gy += 8) tryProp('fence', 88, gy, 2, 1);
      for (let gx = 20; gx < 84; gx += 9) tryProp('fence', gx, 8, 2, 1);
      // 寨主大堂 + 分寨
      placeNear('hall', 52, 30, 6, 6);
      placeNear('paifang', 8, 40, 3, 3);
      for (const [type, gx, gy] of [['crate', 44, 40], ['crate', 48, 52], ['well', 40, 58]]) {
        placeNear(type, gx, gy, 1, 1);
      }
    },
  },

  {
    id: 'sanxiandao', name: '三仙岛', seed: 20261161,
    cols: 112, rows: 72,
    base: 'ground_grass', signature: 'immortal-array',
    tagline: '海上仙岛 · 九曲石阵 · 三霄布阵',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.044, lampStep: 12,
    deco: [['rock', 0.38], ['tree', 0.28], ['lantern_post', 0.16], ['stele', 0.10], ['incense', 0.08]],
    anchors: {
      spawns: [
        { gx: 30, gy: 22, group: ['jiaotu', 'jiaotu'] },
        { gx: 78, gy: 24, group: ['jiaotu', 'zhizhu'] },
        { gx: 28, gy: 52, group: ['zhizhu'] },
        { gx: 80, gy: 54, group: ['jiaotu'] },
        { gx: 84, gy: 36, group: ['yunxiao'] },
      ],
      exits: [
        { gx: 1, gy: 36, to: 'jinaodao', toGx: 102, toGy: 44, label: '金鳌岛碧游宫' },
      ],
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, setT } = c;
      // 环岛海水（四缘滩涂）
      waterLine([[0, 4], [56, 2], [111, 6]], 6);
      // 西口 → 环岛道 → 九曲阵场坪
      line([[1, 36], [40, 36], [40, 56], [70, 56], [70, 36], [84, 36]], 5, 'ground_dirt');
      rect(56, 28, 30, 18, (x, y) => markR(x, y, 'ground_stone'));
      // 九曲石阵（环形阵列）+ 三仙殿
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        placeNear('rock', Math.round(70 + Math.cos(a) * 10), Math.round(37 + Math.sin(a) * 7), 1, 1, { variant: 'crystal' });
      }
      placeNear('hall', 66, 20, 7, 6);
      placeNear('paifang', 8, 32, 3, 3);
      for (const [type, gx, gy] of [['incense', 64, 34], ['incense', 76, 34], ['stele', 46, 34], ['well', 44, 50]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'emeishan', name: '峨眉山罗浮洞', seed: 20261162,
    cols: 72, rows: 104,
    base: 'ground_dirt', signature: 'treasure-cave',
    tagline: '罗浮洞府 · 财宝盈库 · 黑虎玄坛',
    treeVariant: 'pine', rockVariant: 'crystal',
    decoDensity: 0.046, lampStep: 12,
    deco: [['tree', 0.36], ['rock', 0.26], ['crate', 0.18], ['lantern_post', 0.12], ['incense', 0.08]],
    anchors: {
      spawns: [],
      exits: [
        { gx: 70, gy: 52, to: 'wild_kunlun', toGx: 1, toGy: 44, label: '昆仑山道' },
        { gx: 1, gy: 52, to: 'jinaodao', toGx: 1, toGy: 44, label: '金鳌岛碧游宫' },
      ],
      npc: { gx: 40, gy: 44, name: '赵公明' },
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 东口 → 山道 → 洞前广场；西支路：洞府西出，海路通金鳌岛
      line([[70, 52], [40, 52]], 5, 'ground_dirt');
      line([[40, 52], [1, 52]], 5, 'ground_dirt');
      rect(30, 38, 22, 16, (x, y) => markR(x, y, 'ground_stone'));
      // 罗浮洞大殿 + 财宝库
      placeNear('hall', 34, 30, 7, 6);
      for (const [type, gx, gy] of [['crate', 28, 44], ['crate', 32, 48], ['crate', 56, 44], ['stele', 44, 50], ['incense', 36, 46], ['incense', 50, 46], ['well', 62, 56]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'beihai', name: '北海', seed: 20261163,
    cols: 112, rows: 80,
    base: 'ground_dirt', signature: 'frozen-battlefield',
    tagline: '北海关外 · 冰海战场 · 十年征伐',
    treeVariant: 'dead', rockVariant: 'dark', bridgeVariant: 'dark',
    decoDensity: 0.036, lampStep: 12,
    deco: [['rock', 0.38], ['fence', 0.24], ['tree', 0.16], ['stele', 0.12], ['crate', 0.10]],
    anchors: {
      spawns: [
        { gx: 30, gy: 24, group: ['kulou', 'kulou'] },
        { gx: 78, gy: 22, group: ['jiaotu'] },
        { gx: 26, gy: 48, group: ['zhizhu', 'kulou'] },
        { gx: 82, gy: 50, group: ['jiaotu', 'heixiong'] },
        { gx: 52, gy: 64, group: ['kulou', 'zhizhu'] },
      ],
      exits: [
        { gx: 56, gy: 78, to: 'jizhou', toGx: 44, toGy: 1, label: '冀州' },
      ],
    },
    build(c) {
      const { waterLine, line, rect, markR, prop, placeNear, tryProp } = c;
      // 冰海：北部大水带 + 南岸冰滩
      waterLine([[0, 14], [56, 10], [111, 14]], 12);
      // 南口 → 战场官道 → 前哨营寨
      line([[56, 78], [56, 44], [30, 32]], 6, 'ground_stone');
      rect(20, 24, 24, 14, (x, y) => markR(x, y, 'ground_stone'));
      // 前哨营寨栅栏 + 粮台
      for (let gx = 16; gx < 48; gx += 8) tryProp('fence', gx, 40, 3, 1);
      placeNear('hall', 24, 16, 6, 6);
      placeNear('paifang', 52, 72, 3, 3);
      for (const [type, gx, gy] of [['crate', 44, 36], ['crate', 50, 34], ['stele', 60, 40], ['well', 66, 60]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },

  {
    id: 'zhaixinglou', name: '摘星楼', seed: 20261164,
    cols: 72, rows: 96,
    base: 'ground_stone', signature: 'star-tower',
    tagline: '摘星高楼 · 玉栏金阶 · 帝辛亲守',
    treeVariant: 'dead', rockVariant: 'dark',
    decoDensity: 0.032, lampStep: 8,
    deco: [['lantern_post', 0.34], ['stele', 0.22], ['rock', 0.22], ['fence', 0.14], ['incense', 0.08]],
    anchors: {
      spawns: [
        { gx: 40, gy: 40, group: ['kulou', 'kulou'] },
        { gx: 30, gy: 62, group: ['jiaotu'] },
        { gx: 36, gy: 26, group: ['zhouwang'] },
      ],
      exits: [
        { gx: 1, gy: 48, to: 'zhaoge', toGx: 64, toGy: 127, label: '朝歌城' },
        { gx: 70, gy: 52, to: 'chentangguan', toGx: 1, toGy: 36, label: '陈塘关' },
      ],
    },
    build(c) {
      const { line, rect, markR, prop, placeNear } = c;
      // 西口 → 金阶 → 高台广场 → 摘星高楼
      line([[1, 48], [28, 48]], 6, 'ground_stone');
      rect(28, 40, 24, 16, (x, y) => markR(x, y, 'ground_stone'));
      line([[40, 40], [40, 26]], 6, 'ground_stone');
      // 摘星高楼（两层 hall 叠意象）
      placeNear('hall', 36, 14, 7, 6);
      placeNear('paifang', 24, 52, 3, 3);
      for (const [type, gx, gy] of [['stele', 32, 58], ['stele', 48, 58], ['incense', 36, 42], ['incense', 44, 42], ['crate', 56, 34]]) {
        placeNear(type, gx, gy, 1, type === 'stele' ? 2 : 1);
      }
    },
  },
];

function buildLayout(theme) {
  const grid = makeGrid(theme.cols, theme.rows);
  const { cols, rows } = grid;
  const terrain = new Array(cols * rows).fill(theme.base);
  const road = new Uint8Array(cols * rows);
  const items = [];
  const occupied = new Set();
  const passable = new Set();
  const reserved = new Set();
  const propCount = {};
  const rnd = mulberry32(theme.seed);
  const key = (x, y) => `${x},${y}`;
  const idx = (x, y) => y * cols + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
  const setT = (x, y, t) => { if (inside(x, y)) terrain[idx(x, y)] = t; };
  const markR = (x, y, t) => { if (!inside(x, y)) return; terrain[idx(x, y)] = t; road[idx(x, y)] = 1; };
  const rect = (x, y, w, h, fn) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (inside(i, j)) fn(i, j);
  };
  /** 折线刷成连续路面：逐格插值，每步铺 width×width 的方刷（拐角自然变宽） */
  const line = (pts, width, type) => {
    const half = Math.floor(width / 2);
    for (let s = 1; s < pts.length; s++) {
      const [x0, y0] = pts[s - 1], [x1, y1] = pts[s];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let k = 0; k <= steps; k++) {
        const x = Math.round(x0 + (x1 - x0) * k / steps);
        const y = Math.round(y0 + (y1 - y0) * k / steps);
        rect(x - half, y - half, width, width, (i, j) => markR(i, j, type));
      }
    }
  };
  const waterLine = (pts, width) => {
    const half = Math.floor(width / 2);
    for (let s = 1; s < pts.length; s++) {
      const [x0, y0] = pts[s - 1], [x1, y1] = pts[s];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let k = 0; k <= steps; k++) {
        const x = Math.round(x0 + (x1 - x0) * k / steps);
        const y = Math.round(y0 + (y1 - y0) * k / steps);
        rect(x - half, y - half, width, width, (i, j) => setT(i, j, 'ground_water'));
      }
    }
  };
  const prop = (type, gx, gy, w = 1, h = 1, extra = {}) => {
    items.push({ type, gx, gy, w, h, ...extra });
    propCount[type] = (propCount[type] ?? 0) + 1;
    rect(gx, gy, w, h, (x, y) => occupied.add(key(x, y)));
    // 桥面 / 券门通道与 core/iso.ts 的 passable 规则（gateKeepLane / gateTowerLane /
    // wideGateLane / archLane）逐条一致
    if (type === 'bridge') rect(gx, gy, w, h, (x, y) => passable.add(key(x, y)));
    if (type === 'paifang' || type === 'gate_arch') {
      for (let dy = 0; dy < h; dy++) passable.add(key(gx + Math.floor(w / 2), gy + dy));
      for (let dx = 0; dx < w; dx++) passable.add(key(gx + dx, gy + Math.floor(h / 2)));
    }
    if (type === 'gate_keep') {
      if (w >= h) rect(gx + Math.floor((w - 6) / 2), gy, 6, h, (x, y) => passable.add(key(x, y)));
      else rect(gx, gy + Math.floor((h - 6) / 2), w, 6, (x, y) => passable.add(key(x, y)));
    }
    if (type === 'city_gate_tower') {
      rect(gx + Math.floor((w - 2) / 2), gy, 2, h, (x, y) => passable.add(key(x, y)));
    }
    if (type === 'city_gate_wide') {
      rect(gx + Math.floor((w - 8) / 2), gy, 8, h, (x, y) => passable.add(key(x, y)));
    }
    if (type === 'city_gate_wide_v') {
      rect(gx, gy + Math.floor((h - 8) / 2), w, 8, (x, y) => passable.add(key(x, y)));
    }
  };
  const reserve = (gx, gy, r = 2) => rect(gx - r, gy - r, 2 * r + 1, 2 * r + 1, (x, y) => reserved.add(key(x, y)));
  /** 大件只落在「原始基地、非路面、非预留、未占用」的格上 */
  const canPlace = (gx, gy, w = 1, h = 1) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      const x = gx + dx, y = gy + dy;
      if (!inside(x, y)) return false;
      const k = key(x, y);
      if (reserved.has(k) || occupied.has(k) || road[idx(x, y)] || terrain[idx(x, y)] !== theme.base) return false;
    }
    return true;
  };
  const tryProp = (type, gx, gy, w = 1, h = 1, extra = {}) => {
    if (!canPlace(gx, gy, w, h)) return false;
    prop(type, gx, gy, w, h, extra);
    return true;
  };
  /** 地标「就近找空位」：路网形状各异，写死的坐标可能正好压在路/环廊上，环形外扩找最近可用的基地 */
  const placeNear = (type, gx, gy, w = 1, h = 1, extra = {}, maxR = 16) => {
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (canPlace(gx + dx, gy + dy, w, h)) {
            prop(type, gx + dx, gy + dy, w, h, extra);
            return true;
          }
        }
      }
    }
    return false;
  };

  // 1) 玩法锚点先预留，任何构件都不得侵占出入口与刷怪点周围 2 格
  const anchors = theme.anchors;
  for (const s of anchors.spawns) reserve(s.gx, s.gy);
  for (const e of anchors.exits) reserve(e.gx, e.gy);
  if (anchors.npc) reserve(anchors.npc.gx, anchors.npc.gy);

  // 2) 每图专属地形 / 路网 / 地标
  theme.build({ cols, rows, setT, markR, rect, line, waterLine, prop, tryProp, placeNear, canPlace, reserve });

  // 3) 场景装饰：只落在原始基地上，跳过路面、水面、锚点预留与已占格
  const roll = () => {
    const r = rnd();
    let acc = 0;
    for (const [type, weight] of theme.deco) { acc += weight; if (r < acc) return type; }
    return theme.deco[theme.deco.length - 1][0];
  };
  const SOFT = new Set(['stele', 'incense', 'crate', 'stall', 'well', 'fence', 'lantern_post']);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const k = key(gx, gy);
      if (occupied.has(k) || reserved.has(k) || road[idx(gx, gy)]) continue;
      if (terrain[idx(gx, gy)] !== theme.base) continue;
      const density = theme.decoDensityAt ? theme.decoDensityAt(gx, gy) : theme.decoDensity;
      if (rnd() > density) continue;
      let type = roll();
      const cap = type === 'fence' ? 40 : 12;
      if (SOFT.has(type) && (propCount[type] ?? 0) >= cap) type = theme.deco[0][0];
      const variant = type === 'tree' ? { variant: theme.treeVariant }
        : type === 'rock' ? { variant: theme.rockVariant } : {};
      prop(type, gx, gy, 1, type === 'stele' ? 2 : type === 'fence' ? 1 : 1, variant);
    }
  }

  // 4) 沿路灯笼：从路面格向外找一格空基地，按主题步长成列
  if (theme.lampStep > 0) {
    const step = theme.lampStep;
    for (let gy = 6; gy < rows - 6; gy += step) {
      for (let gx = 6; gx < cols - 6; gx += step) {
        if (!road[idx(gx, gy)]) continue;
        for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
          const x = gx + dx, y = gy + dy;
          if (!inside(x, y)) continue;
          const k = key(x, y);
          if (occupied.has(k) || reserved.has(k) || road[idx(x, y)] || terrain[idx(x, y)] !== theme.base) continue;
          prop('lantern_post', x, y);
          break;
        }
      }
    }
  }

  // 5) 地面按行 RLE 合并成矩形（每格只出现一次，顺序不影响碰撞）
  const groundItems = [];
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      const t = terrain[idx(x, y)];
      let n = 1;
      while (x + n < cols && terrain[idx(x + n, y)] === t) n++;
      groundItems.push({ type: t, gx: x, gy: y, w: n, h: 1 });
      x += n;
    }
  }

  // 6) 内置 BFS 自检：所有出入口、刷怪点、NPC 必须四邻接连通且落在可走格
  const walkable = (x, y) => {
    if (!inside(x, y)) return false;
    const k = key(x, y);
    if (passable.has(k)) return true;
    if (terrain[idx(x, y)] === 'ground_water') return false;
    return !occupied.has(k);
  };
  const points = [
    ...anchors.exits.map((e) => ({ gx: e.gx, gy: e.gy, name: `路牌 ${e.label}` })),
    ...anchors.spawns.map((s) => ({ gx: s.gx, gy: s.gy, name: `怪组 (${s.gx},${s.gy})` })),
    ...(anchors.npc ? [{ ...anchors.npc, name: `NPC ${anchors.npc.name}` }] : []),
  ];
  for (const p of points) {
    if (!walkable(p.gx, p.gy)) throw new Error(`[${theme.id}] ${p.name} 落在不可走格`);
  }
  if (points.length > 1) {
    const start = points[0];
    const seen = new Set([key(start.gx, start.gy)]);
    const queue = [[start.gx, start.gy]];
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (seen.has(k) || !walkable(nx, ny)) continue;
        seen.add(k); queue.push([nx, ny]);
      }
    }
    for (const p of points.slice(1)) {
      if (!seen.has(key(p.gx, p.gy))) throw new Error(`[${theme.id}] ${p.name} 与 ${start.name} 不连通`);
    }
  }

  return {
    grid: { cols: grid.cols, rows: grid.rows, tileW: grid.tileW, tileH: grid.tileH, ox: grid.ox, oy: grid.oy },
    rules: { streetWidth: theme.signature === 'straight-road' ? 7 : 5, houseClearanceFromStreetCenter: 5, roofLift: 0 },
    signature: theme.signature,
    tagline: theme.tagline,
    size: { width: grid.width, height: grid.height },
    anchors,
    items: [...groundItems, ...items],
  };
}

mkdirSync(OUT_DIR, { recursive: true });
for (const theme of THEMES) {
  const layout = buildLayout(theme);
  const file = new URL(`${theme.id}.json`, OUT_DIR);
  writeFileSync(file, `${JSON.stringify(layout)}\n`);
  const kinds = {};
  for (const it of layout.items) kinds[it.type] = (kinds[it.type] ?? 0) + 1;
  console.log(`${theme.name} (${theme.id}) ${theme.cols}×${theme.rows} → ${layout.size.width}×${layout.size.height}  ${layout.items.length} 件`);
  console.log(`  ${theme.tagline}`);
  console.log(`  ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join('  ')}`);
}
