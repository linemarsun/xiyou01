"""
v4（2026-12-05）「整条垛口直接取城台像素」→ v5（2026-12-06）「可平铺直段 + 程序化垛口」。
v5 两处修正（都来自实拍反馈）：
  a. 平铺断口：v4 在 x>192 改走东南端面基线，右端抬起一段端面垛口，平铺时每 6 格露出天空楔形缺口
     → 改为一律沿前沿基线延伸（相邻段重叠区像素一致），画布左右各留 8px 出血再裁回；
  b. 垛口变平顶：v4 反切出的「垛口带」本身不是周期图案（一条带上只有零星几颗齿），平铺后
     出现整段无齿 → 改为程序化「女墙身 14 + 一齿一格（齿距 32 / 齿宽 20 / 齿高 22）」，
     色值仍取城台石面明暗，保证同一套配色且六格一段齿距连续。

几何：严格 2:1 等距（6×2 足迹 → 256×128 菱形 + 高度）。画布高 = 96（左端抬高）+ 总高 + 1，
南角（足迹前底顶点）落在画布底边 x=192 → `ISO_ANCHOR_OFFSET` 的 ay = 0。
v6 = u6 水平镜像；u2 = u6 右半（末 2 格墙身 + 2 格延伸）；v2 = v6 左半。
贴图为「可平铺直段」：右端不再画独立端面，按前沿基线一路延伸，相邻段重叠区像素一致。

输出：public/assets/art/iso/xiqi/city_wall_{u6,v6,u2,v2}.png（朝歌不用这套，仍走 palace_wall_*）
复跑：python tools/gen_city_wall_xiqi.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = ROOT + '/public/assets/art/iso/xiqi'
DST = ROOT + '/public/assets/art/iso/xiqi'

TILE_W, TILE_H = 64, 32

H_BODY = 178          # 墙身（石砌面）高：与城台反切坐标同一把尺，实测 178
H_COP = 8             # 压顶亮带（墙身顶的浅色出檐，实测 8 行）
H_WALK = 14           # 马道面（齿缝里透出的浅色走面，178+8+14 = 墙身顶 200）
H_MER = 24            # 垛口齿高（女墙之上，200+24 = 垛口顶 224）
MER_PERIOD = 32       # 齿距 = 1 格；192 整除 → 六格一段的段缝处齿距连续
MER_W = 20            # 齿宽（齿缝 12）
H_TOP = H_BODY + H_COP + H_WALK + H_MER

# —— 城台反切取样参数（西南受光长面）——
# 沿 +u 时屏幕 y 每像素 +0.5；基准点取垛口根线上的一点
GK_STONE = dict(X0=175, Y0=345, U=96, V=120)      # 石面贴图
GK_PAR = dict(X0=240, Y0=350, U=192, V=64, off=62)  # 压顶亮带取样（垛口改为程序化后只留亮带）
R_COP = (44, 52)       # 压顶亮带行区间


def bilinear(img, xs, ys):
    """img: (H,W,4) float，按浮点坐标双线性采样，越界取边缘"""
    H, W = img.shape[:2]
    x0 = np.floor(xs).astype(int); y0 = np.floor(ys).astype(int)
    fx = xs - x0; fy = ys - y0
    x1 = np.clip(x0 + 1, 0, W - 1); y1 = np.clip(y0 + 1, 0, H - 1)
    x0 = np.clip(x0, 0, W - 1); y0 = np.clip(y0, 0, H - 1)
    a = img[y0, x0] * ((1 - fx) * (1 - fy))[..., None] + img[y0, x1] * (fx * (1 - fy))[..., None]
    b = img[y1, x0] * ((1 - fx) * fy)[..., None] + img[y1, x1] * (fx * fy)[..., None]
    return a + b


def unshear(X0, Y0, U, V, off=0):
    """从 gate_keep 的西南面按正面坐标反切一块 U×V 贴图"""
    gk = np.array(Image.open(f'{SRC}/gate_keep.png').convert('RGBA')).astype(np.float64)
    us, vs = np.meshgrid(np.arange(U, dtype=np.float64), np.arange(V, dtype=np.float64))
    return bilinear(gk, X0 + us, Y0 + 0.5 * us + (vs - off))


def sample_stone():
    """石面贴图 96×120（v3 逻辑不变）。"""
    px = unshear(**GK_STONE)
    rgb, al = px[..., :3], px[..., 3:4]
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    low = np.array(im.filter(ImageFilter.GaussianBlur(30))).astype(np.float64)
    med = np.median(rgb.reshape(-1, 3), axis=0)
    patch = np.clip(rgb - low + med, 0, 255)
    L = patch @ np.array([0.299, 0.587, 0.114])
    rL = L.mean(axis=1, keepdims=True)
    cL = L.mean(axis=0, keepdims=True)
    gL = L.mean()
    patch = np.clip(patch * (gL / np.clip(rL + cL - gL, 1.0, None))[..., None], 0, 255)
    return np.dstack([patch, np.clip(al, 0, 255)])


def sample_coping():
    """压顶亮带：仍取城台原像素（平直亮带，不涉及齿形周期）。"""
    band = unshear(**GK_PAR)
    return band[R_COP[0]:R_COP[1]]


def mono(rgb, sat, mul):
    """向灰度收拢（sat=1 全灰）+ 明度缩放：把米白石面调成城台那种炭灰垛口/浅灰走面。"""
    L = (rgb @ np.array([0.299, 0.587, 0.114]))[..., None]
    return np.clip((rgb * (1 - sat) + L * sat) * mul, 0, 255)


def tiled(patch, x, y):
    """石面：以 96 为半周期、镜像平铺（周期 192 = u6 一段墙宽）"""
    U = patch.shape[1]; V = patch.shape[0]
    u = np.floor(x) % (2 * U); u = np.where(u < U, u, 2 * U - 1 - u)
    v = np.floor(y) % (2 * V); v = np.where(v < V, v, 2 * V - 1 - v)
    return patch[v.astype(int), u.astype(int)]


def paint_u6(stone, cop):
    Y_S = 96 + H_TOP                       # 南角（足迹前底顶点）在画布底边
    W, H = 256, Y_S + 1
    PAD = 8                                # 横向多画 8px 再裁回：模糊/边缘处理不落在段缝上
    WX = W + 2 * PAD
    img = np.zeros((H, WX, 4), dtype=np.float64)
    yy = np.arange(H)[:, None] * np.ones((1, WX))
    xx = np.ones((H, 1)) * np.arange(-PAD, W + PAD)[None, :]

    # 地面线：沿 +gx 的前沿一条直线 west(0, Y_S-96) → east(256, Y_S+32)。
    # 2026-12-05 修「六格一断」：旧版 x>192 改走东南端面基线，右端会多画一段抬起的
    # 端面垛口；平铺时它高过下一段轮廓，每隔 6 格露出一个天空楔形缺口。
    # 改为一律按前沿基线延伸：相邻段在重叠区画出的像素完全一致 → 无缝平铺。
    # 画布右下越界部分（x>192 且 y>Y_S）由下一段覆盖，不需要也不应在本段补。
    base = Y_S - 96 + 0.5 * xx
    uv = np.floor(base - yy).astype(int)           # v：自地面线向上计数
    ui = np.ones((H, 1), dtype=int) * ((np.arange(-PAD, W + PAD) % 192)[None, :])

    # —— 墙身石砌面 ——
    face = (uv >= 0) & (uv <= H_BODY)
    st = tiled(stone, xx, uv)
    shade = 1.0 - 0.13 * np.clip((12 - uv) / 12.0, 0, 1)          # 墙根 AO
    fcol = np.clip(st[..., :3] * shade[..., None], 0, 255)
    img[face] = np.dstack([fcol, st[..., 3:4]])[face]

    # —— 压顶亮带（城台像素）——
    dc = uv - H_BODY
    cm = (dc > 0) & (dc <= H_COP)
    crow = np.clip(H_COP - dc, 0, H_COP - 1)
    img[cm] = cop[crow[cm], ui[cm]]

    # —— 女墙身（连续实体，垛口齿根以下）——
    band0 = H_BODY + H_COP
    # —— 马道面（齿缝里透出的浅色走面；直接铺满，齿缝才不会漏出天空）——
    band0 = H_BODY + H_COP
    dw = uv - band0
    walkm = (dw > 0) & (dw <= H_WALK)
    st2 = tiled(stone, xx, uv)
    cw = mono(st2[..., :3], 0.55, 1.0) * (0.62 + 0.10 * np.clip((H_WALK - dw) / H_WALK, 0, 1))[..., None]
    img[walkm] = np.dstack([cw, st2[..., 3:4]])[walkm]

    # —— 垛口齿（2026-12-06 改为程序化：一齿一格）——
    # 旧版从城台反切「垛口带」平铺，但反切结果不是周期图案：一条带上只有零星几颗齿，
    # 铺到墙上就出现整段无齿的平顶（用户截图）。改为按实测齿距 32（=1 格）程序化绘制：
    # 齿身收灰压暗、齿顶留亮棱，齿缝透出浅灰马道 —— 与城台垛口的明暗关系一致。
    dm = uv - (band0 + H_WALK)
    slot = (xx % MER_PERIOD) < MER_W
    merm = (dm > 0) & (dm <= H_MER) & slot
    st3 = tiled(stone, xx, uv)
    sh_m = 0.46 + 0.26 * np.clip(dm / H_MER, 0, 1)
    sh_m = np.where(dm >= H_MER - 2, 0.92, sh_m)                     # 齿顶亮棱
    sh_m = np.where((xx % MER_PERIOD) == MER_W - 1, sh_m * 0.72, sh_m)  # 齿右侧暗棱
    cm3 = mono(st3[..., :3], 0.72, 1.0) * sh_m[..., None]
    img[merm] = np.dstack([np.clip(cm3, 0, 255), st3[..., 3:4]])[merm]

    img[uv > band0 + H_WALK + H_MER] = 0

    res = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    soft = np.array(res.filter(ImageFilter.GaussianBlur(0.5))).astype(np.float64)
    al = img[..., 3:4] / 255.0
    out = soft[..., :3] * al + img[..., :3] * (1 - al)
    merged = np.dstack([out, img[..., 3]])
    # 裁回名义画布：左右各留的 PAD 已把高斯模糊的边界效应挡在段缝之外
    return merged[:, PAD:PAD + W].astype(np.uint8)


def main():
    os.makedirs(DST, exist_ok=True)
    stone = sample_stone()
    Image.fromarray(np.clip(stone, 0, 255).astype(np.uint8)).save(ROOT + '/tools/_wall_stone_patch.png')

    cop = sample_coping()
    u6 = paint_u6(stone, cop)
    Hh, Ww = u6.shape[:2]
    Image.fromarray(u6).save(f'{DST}/city_wall_u6.png')
    print(f'city_wall_u6.png {Ww}×{Hh}  (H_BODY={H_BODY} H_COP={H_COP} H_WALK={H_WALK} H_MER={H_MER})')

    v6 = np.array(Image.fromarray(u6).transpose(Image.FLIP_LEFT_RIGHT))
    Image.fromarray(v6).save(f'{DST}/city_wall_v6.png')

    # u2 = u6 右侧 128px（前端 64px 墙面 + 64px 端面），南角落在 x=64
    for name, arr in (('u2', u6[:, 128:256]), ('v2', v6[:, 0:128])):
        Image.fromarray(arr).save(f'{DST}/city_wall_{name}.png')
        print(f'city_wall_{name}.png {arr.shape[1]}×{arr.shape[0]}')

    # 对照图：u6 两段拼接 + 城台
    gk = Image.open(f'{SRC}/gate_keep.png').convert('RGBA')
    seg = Image.open(f'{DST}/city_wall_u6.png').convert('RGBA')
    W, H = 1600, 900
    cv = Image.new('RGBA', (W, H), (46, 54, 66, 255))
    BX, BY = 980, 760
    cv.alpha_composite(gk, (BX - 320 - 536, BY - 32 - 656))
    cv.alpha_composite(seg, (BX - 192, BY - (Hh - 1)))
    cv.alpha_composite(seg, (BX, BY + 96 - (Hh - 1)))
    cv.convert('RGB').save(ROOT + '/tools/_wall_cmp_v4.png')
    print('对照图 → tools/_wall_cmp_v4.png')


if __name__ == '__main__':
    main()
