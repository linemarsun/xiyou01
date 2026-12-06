"""
v4（2026-12-05）「整条垛口直接取城台像素」→ v5（2026-12-06）「可平铺直段 + 程序化垛口」。
v7（2026-12-06）按大话西游2 洛阳/长安城墙样式重做：
  a. 垛口改「宽齿窄缝」：齿距 48 / 齿宽 30 / 齿高 24（洛阳参考实测约 1.6:1）；
     齿身同墙面石色、齿顶留受光亮面，齿右侧 4px 投到马道上的斜影；
  b. 墙身加砖缝：横缝每 8 行、竖缝每 24 列隔行错缝，勒脚 6px 压暗；
  c. 马道压成中灰（原来偏亮），并在近沿加一道朱红木栏杆（柱距 16 / 双横杆），
     栏杆腿落在马道上、被垛口遮住上半段，和参考图一致；
  d. 石色改用 gate_keep 换色后的青灰石（gen_xiqi_style.py 先跑）。
v8（2026-12-06）城墙加厚：足迹本来就是 2 格深（屏幕 2×16 = 32px），v7 的马道只画了
  14px，顶面几乎看不见，整段墙读起来像一层薄板。改为：
  a. H_WALK 14 → 32，马道按满进深绘制，垛口后退到远沿（外侧），栏杆留在近沿（内侧），
     中间露出完整走面；
  b. 走面铺石板缝（横向 16px / 纵向 24px 隔行错缝），远沿压一道亮棱 + 暗缝收边，
     墙顶厚度有明确的「切边」，不再直接切进天空；
  c. 垛口投影加长到 20px，落在走面上，进一步强化进深。
v9（2026-12-06）32px 顶面仍不够「厚」→ 按城台同量级加深到 4 格（64px）：
  a. H_WALK 32 → 64（屏幕 4×16px），走面压成中灰、铺石板；
  b. 墙面高度不变（178 + 压顶 8），马道按 4 格深绘制；
  c. 垛口投影拉长到 28px，远沿亮棱保留。
v10（2026-12-06）按用户反馈「和城门楼保持一个视角」修正图层关系：
  a. 垛口从远沿挪回近沿（直接立在墙身顶），走面退到垛口后方 —— 与城台门楼的
     「垛口在近沿、顶面在后」一致；
  b. 朱红栏杆挪到走面远沿（内侧），双横杆压在走面与天空的交界上；
  c. 走面 4 格深保留，墙顶厚度仍在。
v11（2026-12-06）按洛阳/长安参考图推倒重做：
  a. 墙身改「大块石砌」（96×36 隔行错缝 + 分块色差），不再是小砖细缝；
  b. 垛口加宽到 34（齿距 48 / 齿高 26），仍立在近沿，垛口在走面上投一道浅影；
  c. 走面改 32×48 大石板，压到中灰；远沿立 12px 内侧女墙（女墙下带影），
     朱红栏杆整体去掉 —— 与参考图的灰石城墙一致。

几何：严格 2:1 等距（6×2 足迹 → 256×128 菱形 + 高度）。画布高 = 96（左端抬高）+ 总高 + 1，
南角（足迹前底顶点）落在画布底边 x=192 → `ISO_ANCHOR_OFFSET` 的 ay = 0。
v6 = u6 水平镜像；u2 = u6 右半（末 2 格墙身 + 2 格延伸）；v2 = v6 左半。
贴图为「可平铺直段」：右端不画独立端面，按前沿基线一路延伸，相邻段重叠区像素一致。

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
H_WALK = 64           # 马道进深：4 格 × 16px = 64px 屏幕深度（贴图为可平铺直段，不占碰撞）
H_MER = 26            # 垛口齿高（女墙之上，178+8+26 = 垛口顶 212）
MER_PERIOD = 48       # 齿距：宽齿窄缝（参考图约 2.4:1），48 整除 192/256
MER_W = 34            # 齿宽（齿缝 14）
H_TOP = H_BODY + H_COP + H_WALK + H_MER

# 大块石砌（参考长安/洛阳城墙：64×20 条石，隔行错缝）
BLOCK_W = 64
BLOCK_H = 20
PLINTH = 6
# 壁柱：每 96px 一道、宽 12px
PIL_PERIOD = 96
PIL_W = 12
# 内侧女墙（走面远端低矮护墙）
H_PAR = 12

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
    # v7：城台换色后带苔斑，墙身要更「砌体」——向中值收 32%，避免大面积脏斑
    patch = patch * 0.68 + med * 0.32
    return np.dstack([patch, np.clip(al, 0, 255)])


def sample_coping():
    """压顶亮带：取城台原像素（44..52 行），去绿调后与灰石墙身统一。"""
    band = unshear(**GK_PAR)
    band = band[R_COP[0]:R_COP[1]]
    rgb = mono(band[..., :3], 0.65, 0.97)
    return np.dstack([rgb, band[..., 3:4]])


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

    # —— 墙身：大块石砌（96×36 隔行错缝，细缝 + 分块色差 + 墙根 AO）——
    face = (uv >= 0) & (uv <= H_BODY)
    st = tiled(stone, xx, uv)
    row = np.floor_divide(uv, BLOCK_H).astype(np.int64)
    off = (row % 2) * (BLOCK_W // 2)
    col = np.floor_divide(xx + off, BLOCK_W).astype(np.int64)
    hv = ((col * 73856093) ^ (row * 19349663)) & 0xffff
    tone = 0.94 + (hv % 8) * 0.014                                 # 每块石料 ±5% 色差
    joint = ((uv % BLOCK_H) == 0) | (((xx + off) % BLOCK_W) == 0)
    sh = tone * np.where(joint, 0.84, 1.0)
    # 壁柱：每 96px 一道、宽 12px（参考图墙身的竖向壁柱），左棱受光、右棱投影
    bx = xx % PIL_PERIOD
    pil = bx < PIL_W
    pil_sh = np.where(bx == 0, 1.10, 1.0)
    pil_sh = np.where(bx == PIL_W - 2, 0.90, pil_sh)
    pil_sh = np.where(bx == PIL_W - 1, 0.70, pil_sh)
    sh = np.where(pil, sh * pil_sh * 1.04, sh * 0.97)
    # 勒脚：墙脚 6px 压暗
    sh = np.where(uv < PLINTH, sh * 0.86, sh)
    sh = sh * (1.0 - 0.16 * np.clip((16 - uv) / 16.0, 0, 1))        # 墙根 AO
    fcol = np.clip(mono(st[..., :3], 0.72, 1.0) * (sh * 0.94)[..., None], 0, 255)
    img[face] = np.dstack([fcol, st[..., 3:4]])[face]

    # —— 压顶亮带（城台像素）——
    dc = uv - H_BODY
    cm = (dc > 0) & (dc <= H_COP)
    crow = np.clip(H_COP - dc, 0, H_COP - 1)
    img[cm] = cop[crow[cm], ui[cm]]

    # —— 走面：32×48 大石板，压到中灰；远端被内侧女墙压暗 ——
    band0 = H_BODY + H_COP
    dw = uv - band0
    walkm = (dw > 0) & (dw <= H_WALK)
    st2 = tiled(stone, xx, uv)
    wrow = np.floor_divide(np.clip(dw - 1, 0, None), 32).astype(np.int64)
    woff = (wrow % 2) * 24
    wcol = np.floor_divide(xx + woff, 48).astype(np.int64)
    wh = ((wcol * 83492791) ^ (wrow * 2654435761)) & 0xffff
    wtone = 0.74 + (wh % 6) * 0.012                                # 走面比垛口略暗，读出水平进深
    wj = ((dw % 32) == 0) | (((xx + woff) % 48) == 0)
    wtone = np.where(wj, wtone * 0.88, wtone)
    wtone = np.where(dw >= H_WALK - 6, wtone * 0.90, wtone)        # 内侧女墙投在走面上的影
    cw = mono(st2[..., :3], 0.72, 1.0) * wtone[..., None]
    img[walkm] = np.dstack([cw, st2[..., 3:4]])[walkm]

    # 屏幕空间基准线：墙身顶 = 垛口根线（近沿）/ 走面远沿 = 内侧女墙根线
    y_near = base - band0
    y_far = base - (band0 + H_WALK)

    # —— 垛口齿：立在近沿（与城台同视角），宽齿窄缝、齿顶水平逐齿下台阶 ——
    mer_x = xx % MER_PERIOD
    slot = mer_x < MER_W
    x_left = xx - mer_x
    y_top = (H_TOP + 0.5 * (x_left + MER_W / 2)) - band0 - H_MER
    merm = slot & (yy <= y_near + 2) & (yy > y_top)

    # 垛口在走面上的浅影：齿顶向后 12px + 齿右侧 8px
    ms = walkm & ((slot & (yy <= y_top) & (yy > y_top - 12))
                  | ((mer_x >= MER_W) & (mer_x < MER_W + 8)))
    sel = img[ms]
    img[ms] = np.hstack([sel[:, :3] * 0.90, sel[:, 3:4]])

    st3 = tiled(stone, xx, yy)          # 屏幕坐标取样：齿面不拉丝
    sh_m = np.full(yy.shape, 0.96)
    sh_m = np.where(yy <= y_top + 3, 1.12, sh_m)                    # 齿顶受光面
    sh_m = np.where(yy == y_top + 4, 0.82, sh_m)                    # 顶下暗棱
    sh_m = np.where(mer_x == 0, sh_m * 1.05, sh_m)                  # 左棱受光
    sh_m = np.where(mer_x == MER_W - 1, sh_m * 0.78, sh_m)          # 右棱暗
    cm3 = mono(st3[..., :3], 0.72, 1.0) * sh_m[..., None]
    img[merm] = np.dstack([np.clip(cm3, 0, 255), st3[..., 3:4]])[merm]

    # —— 内侧女墙：走面远沿 12px 低墙（上亮下暗），墙根在走面上带影 ——
    par = (yy > y_far - H_PAR) & (yy <= y_far)
    stp = tiled(stone, xx, yy)
    pt = np.clip((yy - (y_far - H_PAR)) / H_PAR, 0, 1)
    ptone = 0.94 - 0.08 * pt
    pcol = mono(stp[..., :3], 0.72, 1.0) * ptone[..., None]
    pcol = np.where((yy <= y_far - H_PAR + 2)[..., None], pcol * 1.12, pcol)   # 压顶亮棱
    pcol = np.where((yy == y_far - H_PAR + 3)[..., None], pcol * 0.85, pcol)
    img[par] = np.dstack([np.clip(pcol, 0, 255), stp[..., 3:4]])[par]

    img[yy <= y_far - H_PAR] = 0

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
    cv.convert('RGB').save(ROOT + '/tools/_wall_cmp.png')
    print('对照图 → tools/_wall_cmp.png')


if __name__ == '__main__':
    main()
