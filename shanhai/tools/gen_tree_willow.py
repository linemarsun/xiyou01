"""
西岐城「洛阳风」垂柳：程序化生成 iso/xiqi/tree_willow.png。

参考大话2 洛阳城水岸柳树：饱满伞冠 + 密集下垂柳条 + 细干，平涂 + 深色轮廓。
画布 200×210（与 tree_leaf/pine 同量级），3× 超采样后缩小。
复跑：python tools/gen_tree_willow.py
"""
import os
import math
import random
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = ROOT + '/public/assets/art/iso/xiqi/tree_willow.png'

W, H, S = 200, 210, 3
OUTLINE = (30, 54, 30, 255)
DARK = (44, 78, 42, 255)
MID = (62, 100, 50, 255)
LIGHT = (92, 132, 62, 255)
HILITE = (132, 164, 88, 255)
TRUNK = (92, 64, 40, 255)
TRUNK_HI = (126, 92, 60, 255)
TRUNK_DK = (58, 40, 24, 255)

CX, CY = 100, 88
RX, RY = 78, 40


def bez(p0, p1, p2, t):
    return ((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
            (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1])


def main():
    rnd = random.Random(20261206)
    img = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def P(x, y):
        return (x * S, y * S)

    def blob(cx, cy, r, col, squash=0.72):
        d.ellipse([P(cx - r, cy - r * squash), P(cx + r, cy + r * squash)], fill=col)

    # —— 主干 ——
    d.polygon([P(94.5, 208), P(105.5, 208), P(103.5, 126), P(96.5, 126)], fill=OUTLINE)
    d.polygon([P(95.5, 208), P(104.5, 208), P(102.8, 128), P(97.2, 128)], fill=TRUNK)
    d.line([P(97.8, 206), P(98.8, 130)], fill=TRUNK_HI, width=int(1.8 * S))
    d.line([P(102.4, 206), P(101.6, 130)], fill=TRUNK_DK, width=int(1.6 * S))
    for dx in (-24, -12, 12, 24):
        d.line([P(100, 138), P(100 + dx, 126 - abs(dx) * 0.22)], fill=TRUNK_DK, width=int(2.8 * S))

    # —— 冠底实体（带轮廓），避免柳条间透空 ——
    d.ellipse([P(CX - RX, CY - RY - 2), P(CX + RX, CY + RY)], fill=OUTLINE)
    d.ellipse([P(CX - RX + 2.5, CY - RY + 0.5), P(CX + RX - 2.5, CY + RY - 2.5)], fill=DARK)

    def strands(n, color, len_min, len_max, width, y_off=0.0, spread=0.86):
        for _ in range(n):
            a = rnd.uniform(math.pi * 1.03, math.pi * 1.97)
            sx = CX + RX * math.cos(a) * rnd.uniform(0.60, spread)
            sy = CY + RY * math.sin(a) * rnd.uniform(0.35, 0.95) + y_off
            length = rnd.uniform(len_min, len_max)
            ex = sx + (sx - CX) * rnd.uniform(0.04, 0.26) + rnd.uniform(-4, 4)
            ey = sy + length
            cx = (sx + ex) / 2 + (sx - CX) * 0.16
            cy = sy + length * 0.40
            pts = [bez((sx, sy), (cx, cy), (ex, ey), t / 12) for t in range(13)]
            d.line([P(px, py) for px, py in pts], fill=color, width=max(1, int(width * S)), joint='curve')
            for k in range(2, 13, 2):
                px, py = pts[k]
                blob(px, py, rnd.uniform(2.0, 3.2), color, 0.8)

    # 后层（深）
    strands(110, DARK, 72, 112, 4.2)
    # 冠体亮暗过渡
    for _ in range(30):
        a = rnd.uniform(0, math.pi * 2)
        r = rnd.uniform(0.15, 0.9)
        blob(CX + math.cos(a) * RX * r, CY - 4 + math.sin(a) * RY * r * 0.85, rnd.uniform(8, 14), DARK)
    # 中层
    strands(76, MID, 62, 96, 3.6, y_off=-4)
    for _ in range(26):
        a = rnd.uniform(0, math.pi * 2)
        r = rnd.uniform(0.1, 0.82)
        blob(CX + math.cos(a) * RX * r * 0.9, CY - 10 + math.sin(a) * RY * r * 0.7, rnd.uniform(6, 10), MID)
    # 前层（亮）
    strands(40, LIGHT, 52, 82, 3.0, y_off=-8)
    for _ in range(16):
        a = rnd.uniform(0, math.pi * 2)
        r = rnd.uniform(0.05, 0.7)
        blob(CX + math.cos(a) * RX * r * 0.8, CY - 14 + math.sin(a) * RY * r * 0.6, rnd.uniform(4, 7), LIGHT)
    # 高光
    for _ in range(14):
        a = rnd.uniform(-2.6, -0.5)
        r = rnd.uniform(0.2, 0.8)
        blob(CX + math.cos(a) * RX * r, CY - 16 + math.sin(a) * RY * r * 0.7, rnd.uniform(2.2, 4.0), HILITE)

    img.resize((W, H), Image.LANCZOS).save(DST)
    print('tree_willow.png', W, '×', H)


if __name__ == '__main__':
    main()
