"""
西岐城「洛阳风」重绘：把现有 xiqi 素材按大话西游2 洛阳城 2D 场景的用色重排。

参考：洛阳城实景截图（灰绿琉璃瓦 / 朱红柱 / 青灰石街 / 深绿草木 / 翡翠水）
策略：不改结构，只做「材质换色」——
  1) 金色屋面 → 青绿琉璃（保留瓦垄明暗与高光走向）
  2) 城门台/汉白玉 → 青灰石（只对 gate_keep 的石身，避免误伤其他白墙）
  3) 地面石板 → 青灰 + 苔痕；草地/树 → 深绿；水 → 翡翠绿
  4) 宫墙金色压顶 → 青灰瓦压顶

源文件保存在 assets_src/xiqi_base/（脚本只读），输出写回 public/assets/art/iso/xiqi/。
复跑：python tools/gen_xiqi_style.py [--only palace_hall]
"""
import os
import sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = ROOT + '/assets_src/xiqi_base'
DST = ROOT + '/public/assets/art/iso/xiqi'


def load(name):
    return np.array(Image.open(f'{BASE}/{name}.png').convert('RGBA')).astype(np.float64)


def save(arr, name):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(f'{DST}/{name}.png')


def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0] / 255.0, rgb[..., 1] / 255.0, rgb[..., 2] / 255.0
    mx = np.max(rgb / 255.0, axis=-1)
    mn = np.min(rgb / 255.0, axis=-1)
    d = mx - mn
    v = mx
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    h = np.zeros_like(mx)
    m = (d > 1e-6)
    rmask = m & (mx == r)
    gmask = m & (mx == g) & ~rmask
    bmask = m & (mx == b) & ~rmask & ~gmask
    h[rmask] = (60 * ((g[rmask] - b[rmask]) / d[rmask]) + 360) % 360
    h[gmask] = 60 * ((b[gmask] - r[gmask]) / d[gmask]) + 120
    h[bmask] = 60 * ((r[bmask] - g[bmask]) / d[bmask]) + 240
    return h, s, v


def hsv_to_rgb(h, s, v):
    h = (h % 360.0) / 60.0
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p = v * (1 - s)
    q = v * (1 - s * f)
    t = v * (1 - s * (1 - f))
    out = np.zeros(h.shape + (3,))
    conds = [i == 0, i == 1, i == 2, i == 3, i == 4, i == 5]
    vals = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]
    for c, val in zip(conds, vals):
        for k in range(3):
            out[..., k] = np.where(c, val[k], out[..., k])
    return out * 255.0


def smooth(e0, e1, x):
    t = np.clip((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def roof_to_celadon(rgb, strength=1.0):
    """金色琉璃 → 青绿琉璃。色相 154~162、去饱和、压暗，保留原明暗层次。"""
    h, s, v = rgb_to_hsv(rgb)
    w = (smooth(18, 27, h) * (1 - smooth(58, 70, h))
         * smooth(0.24, 0.38, s) * smooth(0.08, 0.18, v) * strength)
    h2 = 164 + (h - 40) * 0.16
    s2 = 0.26 + 0.05 * (1 - s)
    v2 = v * 0.50 + 0.035
    new = hsv_to_rgb(h2, np.clip(s2, 0, 1), np.clip(v2, 0, 1))
    return rgb * (1 - w[..., None]) + new * w[..., None]


def stone_to_bluestone(rgb, strength=1.0):
    """暖白石（城台石身 / 台基）→ 青灰石。"""
    h, s, v = rgb_to_hsv(rgb)
    w = (smooth(10, 22, h) * (1 - smooth(62, 78, h))
         * (1 - smooth(0.20, 0.30, s)) * smooth(0.02, 0.08, s)
         * smooth(0.30, 0.45, v) * strength)
    h2 = np.full_like(h, 104.0)
    s2 = 0.07 + s * 0.15
    v2 = v * 0.70
    new = hsv_to_rgb(h2, np.clip(s2, 0, 1), np.clip(v2, 0, 1))
    return rgb * (1 - w[..., None]) + new * w[..., None]


def deepen_green(rgb, dv=0.78, ds=0.90, dh=6.0):
    """草木：压暗、稍微收饱和、色相略偏青。"""
    h, s, v = rgb_to_hsv(rgb)
    m = (h > 60) & (h < 165) & (s > 0.12)
    h2 = h + dh
    s2 = s * ds
    v2 = v * dv
    new = hsv_to_rgb(h2, np.clip(s2, 0, 1), np.clip(v2, 0, 1))
    return np.where(m[..., None], new, rgb)


def add_moss(rgb, alpha, seed=7, density=0.10):
    """青石板加苔痕：低频噪声控制，绿色斑块只落在中间调。"""
    rng = np.random.default_rng(seed)
    H, W = rgb.shape[:2]
    n = rng.random((H // 4 + 1, W // 4 + 1))
    n = np.array(Image.fromarray((n * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)) / 255.0
    m = (n > (1 - density)) & (alpha > 8)
    moss = np.array([86, 104, 62], dtype=np.float64)
    a = 0.30
    out = rgb.copy()
    out[m] = out[m] * (1 - a) + moss * a
    return out


def water_to_jade(rgb):
    """河水：亮蓝 → 洛阳那种翡翠绿。"""
    h, s, v = rgb_to_hsv(rgb)
    m = (h > 150) & (h < 260) & (s > 0.10)
    h2 = 160 + (h - 200) * 0.10
    s2 = np.clip(s * 0.80 + 0.10, 0, 0.52)
    v2 = v * 0.96
    new = hsv_to_rgb(h2, s2, np.clip(v2, 0, 1))
    return np.where(m[..., None], new, rgb)


def green_to_blossom(rgb):
    """绿冠 → 桃花粉：保留叶片明暗，只把绿色系改成淡粉（洛阳城里的桃树）。"""
    h, s, v = rgb_to_hsv(rgb)
    m = (h > 55) & (h < 175) & (s > 0.12)
    h2 = np.full_like(h, 345.0)
    s2 = np.clip(s * 0.42 + 0.10, 0, 0.40)
    v2 = np.clip(v * 1.38, 0, 1)
    new = hsv_to_rgb(h2, s2, v2)
    return np.where(m[..., None], new, rgb)


def add_ripples(arr, seed=11):
    """水面加等距方向的细波纹（亮/暗各几道），否则平铺出来是一块死绿。"""
    from PIL import ImageDraw
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    W, H = img.size
    overlay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    rng = np.random.default_rng(seed)
    for light in (True, False):
        for _ in range(9 if light else 5):
            x = float(rng.uniform(W * 0.14, W * 0.86))
            y = float(rng.uniform(H * 0.22, H * 0.78))
            ln = float(rng.uniform(10, 26))
            a = int(rng.uniform(70, 120)) if light else int(rng.uniform(36, 66))
            col = (206, 240, 226, a) if light else (18, 74, 58, a)
            d.line([(x - ln * 0.5, y - ln * 0.25), (x + ln * 0.5, y + ln * 0.25)], fill=col, width=1)
    ov = np.array(overlay).astype(np.float64)
    base_a = arr[..., 3:4] / 255.0
    ov[..., 3:4] *= base_a                          # 只在菱形内可见
    img2 = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    out = Image.alpha_composite(img2, Image.fromarray(ov.astype(np.uint8)))
    return np.array(out).astype(np.float64)


# —— 各素材的换色方案 ——
PLAN = {
    # 皇宫：保留明黄琉璃瓦（用户 2026-12-06 明确：皇宫仍用明黄），只做石身微调
    'palace_hall': [],
    'palace_hall_s': [],
    'palace_corner': [],
    'palace_gate': [],
    # 城墙城台 / 官署 / 塔：青绿琉璃
    'gate_keep': [('roof', 1.0), ('stone', 1.0)],
    'gate_keep_se': [('roof', 1.0), ('stone', 1.0)],
    'hall': [('roof', 1.0), ('stone', 0.45)],
    'pagoda': [('roof', 1.0), ('stone', 0.35)],
    # 宫墙：黄琉璃压顶回到原图
    'palace_wall_u6': [],
    'palace_wall_v6': [],
    'palace_wall_u2': [],
    'palace_wall_v2': [],
    # 地面
    'ground_stone': [('ground', 1.0)],
    'ground_stone_a': [('ground', 1.0), ('moss', 0.10)],
    'ground_stone_b': [('ground', 1.0), ('moss', 0.10)],
    'ground_grass': [('grass', 1.0)],
    'ground_grass_a': [('grass', 1.0)],
    'ground_grass_b': [('grass', 1.0)],
    'ground_grass_c': [('grass', 1.0)],
    'ground_grass_d': [('grass', 1.0)],
    # 树
    'tree_pine': [('tree', 1.0)],
    'tree_leaf': [('tree', 1.0)],
    'tree_blossom': [('blossom', 1.0)],
    # 水（xiqi 原本没有，从 city 线取源）
    'ground_water': [('water', 1.0), ('ripple', 1.0)],
    'ground_water_a': [('water', 1.0), ('ripple', 1.0)],
    'ground_water_b': [('water', 1.0), ('ripple', 1.0)],
}


def ground_to_slate(rgb):
    """石板：去蓝去黄，落成青灰；接缝压暗。"""
    h, s, v = rgb_to_hsv(rgb)
    # 近白高光保持，中间调压到青灰
    h2 = np.full_like(h, 92.0)
    s2 = np.clip(s * 0.45 + 0.03, 0, 0.11)
    v2 = v * 0.70
    new = hsv_to_rgb(h2, s2, np.clip(v2, 0, 1))
    m = v > 0.55
    return np.where(m[..., None], new, rgb)


def main():
    only = None
    if '--only' in sys.argv:
        only = sys.argv[sys.argv.index('--only') + 1]
    os.makedirs(BASE, exist_ok=True)
    # 首次运行：把当前成品拷进源目录（只做一次）
    for name in PLAN:
        src = f'{DST}/{name}.png'
        base = f'{BASE}/{name}.png'
        if not os.path.exists(base) and os.path.exists(src):
            Image.open(src).save(base)
        if not os.path.exists(base) and name.startswith('ground_water'):
            city = f'{ROOT}/public/assets/art/iso/city/{name}.png'
            if os.path.exists(city):
                Image.open(city).save(base)
        if not os.path.exists(base) and name.startswith('tree_'):
            city = f'{ROOT}/public/assets/art/iso/city/tree_leaf.png'
            if os.path.exists(city):
                Image.open(city).save(base)

    names = [only] if only else list(PLAN)
    for name in names:
        img = load(name)
        rgb, a = img[..., :3], img[..., 3]
        for op, k in PLAN[name]:
            if op == 'roof':
                rgb = roof_to_celadon(rgb, k)
            elif op == 'stone':
                rgb = stone_to_bluestone(rgb, k)
            elif op == 'ground':
                rgb = ground_to_slate(rgb)
            elif op == 'moss':
                rgb = add_moss(rgb, a, density=k)
            elif op == 'grass':
                rgb = deepen_green(rgb, dv=0.62, ds=0.78, dh=2)
            elif op == 'tree':
                rgb = deepen_green(rgb, dv=0.70, ds=0.74, dh=4)
            elif op == 'water':
                rgb = water_to_jade(rgb)
            elif op == 'blossom':
                rgb = green_to_blossom(rgb)
            elif op == 'ripple':
                rgb = add_ripples(np.dstack([rgb, a]))[..., :3]
        save(np.dstack([np.clip(rgb, 0, 255), a]), name)
        print('styled', name)


if __name__ == '__main__':
    main()
