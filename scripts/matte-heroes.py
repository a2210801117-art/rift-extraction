"""
大厅立绘抠图：把「假透明」的棋盘格 / 白底 PNG 转成真 alpha 通道。

思路（不是简单的按亮度抠，而是空间分析）：
1. 采样四角与边缘像素，判定背景类型：棋盘格(灰白交替) 还是 纯白。
2. 生成背景掩膜：对每个像素算「它与背景色的接近度」。
3. 连通域：只把**从图像边缘连通过来**的背景区域判为透明 ——
   人物身上的白色高光（被深色轮廓围住）不会被误抠。
4. 边缘羽化：对 alpha 做一次半径 1.2px 的模糊，避免锯齿。
5. 去棋盘格残留：对被判为背景但亮度落在格子灰区间的像素，强制 alpha=0。

用法：
  python scripts/matte-heroes.py            # 处理全部
  python scripts/matte-heroes.py ezreal     # 只处理某个
"""
import os
import sys
from collections import deque

from PIL import Image, ImageFilter

SRC_DIR = os.path.join('public', 'assets', 'hero-lobby')
OUT_DIR = os.path.join('public', 'assets', 'hero-lobby')
IDS = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke']


def sample_corners(px, w, h, n=14):
    pts = []
    for y in range(0, n):
        for x in range(0, n):
            pts.append(px[x, y])
            pts.append(px[w - 1 - x, y])
            pts.append(px[x, h - 1 - y])
            pts.append(px[w - 1 - x, h - 1 - y])
    return pts


def classify_bg(px, w, h):
    """返回 ('checker', lows, highs) 或 ('white', lo, hi)。

    实测本批生图背景是**深灰棋盘格**（亮度约 26 / 41 两档），
    所以不能按"亮"判定，只能按"两簇灰 + 低饱和"判定。
    """
    cols = sample_corners(px, w, h)
    lum = sorted((lum_of(p) for p in cols))
    lo = lum[int(len(lum) * 0.06)]
    hi = lum[int(len(lum) * 0.94)]
    spread = hi - lo
    sat = max(max(p) - min(p) for p in cols)
    # 先判棋盘格：两簇灰且低饱和。注意有的图棋盘格是浅灰（209/233），
    # 若先判 "lo>200 就是白底" 会把它误判成纯白，导致整图抠不出来。
    if spread > 5 and sat <= 22:
        return 'checker', lo, hi
    if lo > 200:
        return 'white', lo, hi
    return 'checker', lo, max(hi, lo + 8)


def lum_of(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def matte_one(name):
    src = os.path.join(SRC_DIR, name + '.png')
    img = Image.open(src).convert('RGB')
    w, h = img.size
    px = img.load()
    kind, lo, hi = classify_bg(px, w, h)
    # 背景判定的亮度窗口（含容差）
    tol = 10
    if kind == 'white':
        bg_lo, bg_hi = 232, 255
    else:
        bg_lo, bg_hi = lo - tol, hi + tol

    def is_bg(p):
        l = lum_of(p)
        if not (bg_lo <= l <= bg_hi):
            return False
        # 背景必须是低饱和的（棋盘格/白底都是灰阶）。人物有色部分不判背景。
        mx, mn = max(p), min(p)
        return (mx - mn) <= 20

    # ---- 从四边做 BFS，只吃「连得通」的背景 ----
    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not visited[y * w + x] and is_bg(px[x, y]):
                visited[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y * w + x] and is_bg(px[x, y]):
                visited[y * w + x] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                i = ny * w + nx
                if not visited[i] and is_bg(px[nx, ny]):
                    visited[i] = 1
                    q.append((nx, ny))

    # ---- 生成 alpha ----
    alpha = Image.new('L', (w, h), 255)
    ap = alpha.load()
    cleared = 0
    for y in range(h):
        row = y * w
        for x in range(w):
            if visited[row + x]:
                ap[x, y] = 0
                cleared += 1

    # 边缘羽化：先轻微腐蚀再模糊，避免残留一圈背景色
    alpha = alpha.filter(ImageFilter.MinFilter(3))
    alpha = alpha.filter(ImageFilter.GaussianBlur(1.1))

    out = img.convert('RGBA')
    out.putalpha(alpha)
    dst = os.path.join(OUT_DIR, name + '.png')
    out.save(dst, optimize=True)
    ratio = cleared / (w * h) * 100
    print(f'{name:8s} {kind:8s} bg_lum[{lo:.0f},{hi:.0f}]  cleared {ratio:5.1f}%  -> {dst}')


if __name__ == '__main__':
    targets = sys.argv[1:] or IDS
    os.makedirs(OUT_DIR, exist_ok=True)
    for t in targets:
        matte_one(t)
