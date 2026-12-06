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
H_WALK = 32           # 马道进深：足迹 2 格 × 16px 屏幕深度 = 32px（v8 画满，v7 只有 14px）
H_MER = 24            # 垛口齿高（女墙之上，178+8+32+24 = 垛口顶 242）
MER_PERIOD = 48       # 齿距：宽齿窄缝（参考图 1.6:1），48 整除 192/256
MER_W = 30            # 齿宽（齿缝 18）
H_TOP = H_BODY + H_COP + H_WALK + H_MER

# 砖缝 / 栏杆
BRICK_H = 8           # 横缝间距
BRICK_W = 24          # 竖缝间距（隔行错半块）
PLINTH = 6            # 勒脚高
RAIL_PERIOD = 20      # 栏杆柱距
RAIL_W = 2            # 栏杆柱宽
VERMILION = np.array([156, 62, 48], dtype=np.float64)
VERMILION_HI = np.array([184, 88, 68], dtype=np.float64)
VERMILION_DK = np.array([104, 34, 26], dtype=np.float64)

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

    # —— 墙身石砌面（v7：加砖缝 + 勒脚）——
    face = (uv >= 0) & (uv <= H_BODY)
    st = tiled(stone, xx, uv)
    shade = 1.0 - 0.13 * np.clip((12 - uv) / 12.0, 0, 1)          # 墙根 AO
    row = np.floor_divide(uv, BRICK_H)
    mortar = ((uv % BRICK_H) == 0) | (((xx + (row % 2) * (BRICK_W // 2)) % BRICK_W) == 0)
    brick_sh = np.where(mortar, 0.84, 1.0)
    plinth = uv < PLINTH
    brick_sh = np.where(plinth, brick_sh * 0.86, brick_sh)
    brick_sh = np.where(uv == 0, brick_sh * 0.78, brick_sh)
    fcol = np.clip(st[..., :3] * shade[..., None] * brick_sh[..., None], 0, 255)
    img[face] = np.dstack([fcol, st[..., 3:4]])[face]

    # —— 压顶亮带（城台像素）——
    dc = uv - H_BODY
    cm = (dc > 0) & (dc <= H_COP)
    crow = np.clip(H_COP - dc, 0, H_COP - 1)
    img[cm] = cop[crow[cm], ui[cm]]

    # —— 马道面（v8：按 2 格足迹画满 32px 进深，铺石板 + 远沿亮棱收边）——
    band0 = H_BODY + H_COP
    dw = uv - band0
    walkm = (dw > 0) & (dw <= H_WALK)
    st2 = tiled(stone, xx, uv)
    # 近沿稍亮、远沿稍暗；石板缝：横向每 16px（深度方向）、纵向每 24px 隔行错缝
    wbase = 0.82 - 0.04 * np.clip(dw / H_WALK, 0, 1)
    prow = np.floor_divide(np.clip(dw - 1, 0, None), 16)
    joint = ((dw % 16) == 0) | (((xx + (prow % 2) * 12) % 24) == 0)
    wbase = np.where(joint, wbase * 0.88, wbase)
    # 远沿（外侧）亮棱 + 一道暗缝：墙顶厚度在此收边，不再直接切进天空
    wbase = np.where(dw >= H_WALK - 2, 1.10, wbase)
    wbase = np.where(dw == H_WALK - 3, wbase * 0.74, wbase)
    cw = mono(st2[..., :3], 0.55, 1.0) * wbase[..., None]

    # 屏幕空间基准线：马道近沿（栏杆落脚）/ 远沿（垛口根）
    y_near = base - band0          # 压顶亮带的上沿 = 马道近沿
    y_far = base - (band0 + H_WALK)  # 马道远沿 = 垛口根

    # —— 垛口齿（v7：宽齿窄缝；齿顶水平、齿身竖直，齿根沉进马道后由马道盖住）——
    mer_x = xx % MER_PERIOD
    slot = mer_x < MER_W
    x_left = xx - mer_x
    # 每颗齿的顶面取该齿中心的马道远沿再抬 H_MER → 齿顶水平，逐齿下台阶（参考图做法）
    y_top = (H_TOP + 0.5 * (x_left + MER_W / 2)) - (band0 + H_WALK) - H_MER + (yy * 0)
    merm = slot & (yy <= y_far + 3) & (yy > y_top)
    st3 = tiled(stone, xx, yy)          # 屏幕坐标取样：齿面不拉丝
    sh_m = np.full(yy.shape, 0.92)
    sh_m = np.where(yy <= y_top + 3, 1.14, sh_m)                       # 齿顶受光面
    sh_m = np.where(yy == y_top + 4, 0.80, sh_m)                       # 顶面下暗棱
    sh_m = np.where(mer_x == 0, sh_m * 1.06, sh_m)                     # 左棱受光
    sh_m = np.where(mer_x == MER_W - 1, sh_m * 0.74, sh_m)             # 右棱暗
    cm3 = mono(st3[..., :3], 0.35, 1.0) * sh_m[..., None]
    img[merm] = np.dstack([np.clip(cm3, 0, 255), st3[..., 3:4]])[merm]

    # 马道盖住齿根（连同齿根影）
    img[walkm] = np.dstack([cw, st2[..., 3:4]])[walkm]
    # 垛口投到马道上的斜影（v8：走面加宽后影子同步拉长到 20px）
    gap_shadow = (mer_x >= MER_W) & (mer_x < MER_W + 20) & walkm
    sel = img[gap_shadow]
    img[gap_shadow] = np.hstack([sel[:, :3] * 0.72, sel[:, 3:4]])

    # —— 朱红栏杆（v7 新增）：柱子落在马道近沿，双横杆 ——
    rh = 12
    rail_post = ((xx % RAIL_PERIOD) < RAIL_W) & (yy <= y_near - 1) & (yy > y_near - rh)
    rail_top = (yy <= y_near - rh + 2) & (yy > y_near - rh)
    rail_mid = (yy <= y_near - 6) & (yy > y_near - 7)
    rail = (rail_post | rail_top | rail_mid) & (yy <= y_near) & (yy > y_far)
    rcol = np.broadcast_to(VERMILION, rail.shape + (3,)).copy()
    rcol = np.where((rail_post & ((xx % RAIL_PERIOD) == 0))[..., None], VERMILION_HI, rcol)
    rcol = np.where((rail_post & ((xx % RAIL_PERIOD) == RAIL_W - 1))[..., None], VERMILION_DK, rcol)
    rcol = np.where((rail_top & (yy == y_near - rh))[..., None], VERMILION_HI, rcol)
    ra = np.dstack([rcol, np.full(rail.shape, 255.0)])
    img[rail] = ra[rail]

    img[yy < y_top] = 0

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
