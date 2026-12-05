"""
西岐外城墙重绘 v4（2026-12-05）——「整条垛口直接取城台像素」版。

背景（用户四轮反馈）：
  ① 外城那道墙有缺口、不像外城墙 → 修了铺墙 bug，换成城墙制式；
  ② 画风要和城台匹配 → v2 改为程序化大块方石；
  ③ 「画风不统一、没有对齐」→ v3 改为反切城台石纹（成功）；
  ④ 「垭口还是不一致」→ v3 的垛口仍是**程序化重画**的，与城台差在三点：
       a. 齿高：v3 26px，城台实测 44px；
       b. 齿缝透出的走面：v3 画成深色 (104,98,81)，城台是**浅色**平台地面，
          深齿 + 深走面 → 糊成一条连续暗带，垛口失去「一块一块」的分离感；
       c. 齿顶面太薄（5px）、侧面色偏浅，缺少城台那种「亮顶 + 近黑侧面」的方块读感。

v4 做法：**垛口不再重画，整条垛口带（含走面、压顶）也从城台反切搬过来。**
  1) 石面：同 v3——城台西南受光面反切出 96×120 正视贴图，u 向镜像周期 192 = 一段墙宽；
  2) 垛口：同一套反切坐标，取城台垛口带 44 行 × 192 列（自走面/齿顶 → 齿根），
     压顶亮带另取 8 行；水平按实测周期 25px 周期重采样到 24px（192 整除 → 段缝连续），
     直接 1:1 铺到墙顶。齿高、齿宽、齿缝、亮顶、射孔、投影全部来自城台本身，不可能再错。
  3) 高度：石面 178 → 压顶 8 → 垛口带 31（总 217），与城台垛口顶严格齐平
     （217 = 城台反切实测：地面 row230 − 齿顶 row13）。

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
H_COP = 8             # 压顶亮带（垛口根部的浅色出檐，实测 8 行）
H_PAR = 31            # 垛口带高（齿顶 → 齿根，实测 31 行；齿缝内透出的走面也在这 31 行里）
H_TOP = H_BODY + H_COP + H_PAR

# —— 城台反切取样参数（西南受光长面）——
# 沿 +u 时屏幕 y 每像素 +0.5；基准点取垛口根线上的一点
GK_STONE = dict(X0=175, Y0=345, U=96, V=120)      # 石面贴图
GK_PAR = dict(X0=240, Y0=350, U=192, V=64, off=62)  # 垛口带（off = 基准行偏移）
R_PAR = (13, 44)       # 垛口带行区间：13 = 齿顶（含齿缝里透出的走面），43 = 齿根
R_COP = (44, 52)       # 压顶亮带行区间
P_SRC = 25.0           # 城台垛口实测周期（自相关峰值 25）
P_TGT = 24.0           # 目标周期：192 整除，段缝连续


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


def resample_u(strip, phase=0.0):
    """把源周期 P_SRC 的垛口带按周期重采样到 P_TGT，返回 192 宽的整数周期贴图。
    逐格取「一格源像素 → 一格目标像素」，格间严格对齐，平铺无接缝、无漂移。"""
    H, W = strip.shape[:2]
    n = int(round(W / P_TGT))
    xs = np.zeros(W)
    for i in range(W):
        c = i % P_TGT                       # 格内偏移
        xs[i] = (phase + (i // P_TGT) * P_SRC + c * (P_SRC / P_TGT)) % W
    ys = np.arange(H, dtype=np.float64)[:, None] * np.ones((1, W))
    return bilinear(strip, xs[None, :] * np.ones((H, 1)), ys)


def sample_parapet():
    """垛口带 + 压顶亮带，全部取自城台原像素。"""
    band = unshear(**GK_PAR)
    par = band[R_PAR[0]:R_PAR[1]]
    cop = band[R_COP[0]:R_COP[1]]
    return resample_u(par), resample_u(cop)


def tiled(patch, x, y):
    """石面：以 96 为半周期、镜像平铺（周期 192 = u6 一段墙宽）"""
    U = patch.shape[1]; V = patch.shape[0]
    u = np.floor(x) % (2 * U); u = np.where(u < U, u, 2 * U - 1 - u)
    v = np.floor(y) % (2 * V); v = np.where(v < V, v, 2 * V - 1 - v)
    return patch[v.astype(int), u.astype(int)]


def paint_u6(stone, par, cop):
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

    # —— 垛口带（走面 + 垛口，城台像素）——
    dd = uv - (H_BODY + H_COP)
    pm = (dd > 0) & (dd <= H_PAR)
    prow = np.clip(H_PAR - dd, 0, H_PAR - 1)
    img[pm] = par[prow[pm], ui[pm]]

    # 垛口带以上不再补走面：墙厚仅 2 格（前后沿只差 32px），垛口 31px 已几乎挡住整个马道，
    # 齿缝里透出的那几行走面已经在垛口带像素里了。多铺一层浅色「顶板」反而像屋顶。
    img[uv > H_BODY + H_COP + H_PAR] = 0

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

    par, cop = sample_parapet()
    Image.fromarray(np.clip(par, 0, 255).astype(np.uint8)).save(ROOT + '/tools/_wall_parapet_patch.png')

    u6 = paint_u6(stone, par, cop)
    Hh, Ww = u6.shape[:2]
    Image.fromarray(u6).save(f'{DST}/city_wall_u6.png')
    print(f'city_wall_u6.png {Ww}×{Hh}  (H_BODY={H_BODY} H_COP={H_COP} H_PAR={H_PAR})')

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
