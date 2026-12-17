"""新版背景：品牌橘細線等高線（2026-12-17，Jim 定案「細線等高線、品牌橘、比示意圖密、要適當留白」）。

第二版（Jim 看過 preview：線不要突然斷掉，留白留在完整等高線外圍）：
  1. 地形 h = 一群「山丘」（高斯起伏，只往上長），山丘之間是平地。山丘中心避開畫面中央的卡片區。
  2. 只畫 h 高於 BASE 的等高線 → 每條線都是繞著山丘的完整線（碰到畫面邊緣才會被裁切），
     平地沒有線，就是留白。不再用遮罩把線段切掉，也不分段淡出，所以不會有斷在半路的線。
  3. 太短的小圈（< MIN_LEN px）整條拿掉；線段接成折線、座標取整數，輸出 SVG；
     stroke 用 vector-effect="non-scaling-stroke"，背景 cover 放大時線寬維持 1px。

只用 numpy。用法（repo 根目錄）：
    python3 scripts/gen_contour.py      # 重新產生 public/canvas/contour-light.svg、contour-dark.svg

可調的數字都在最上面：LEVEL_STEP 越小線越密；BASE 越大山丘外圍的留白越多；HILLS 是山丘數；
OPACITY 是淺色／深色的線條濃度。不在 build 流程內——產好的 SVG 直接提交進 repo，
前端只引用 /canvas/contour-*.svg（見 src/home/uiVersion.js）。
"""
import os
import numpy as np

W, H = 1600, 1000          # viewBox
CELL = 5                   # marching squares 格距（px）
LEVEL_STEP = 0.034         # 等高線間距（相對於最高點 = 1）
BASE = 0.10                # 低於這個高度不畫線（山丘外圍的平地 = 留白）
HILLS = 11                 # 山丘數
MIN_LEN = 60               # 比這短的小圈整條拿掉
OPACITY = {"light": 0.32, "dark": 0.28}
COLOR = "#E8621A"          # = theme.js --accent
SEED = 20261217

rng = np.random.default_rng(SEED)
nx, ny = W // CELL + 1, H // CELL + 1
xs = np.linspace(0, W, nx)
ys = np.linspace(0, H, ny)
X, Y = np.meshgrid(xs, ys)


def waves(n, kmin, kmax, seed):
    r = np.random.default_rng(seed)
    f = np.zeros_like(X)
    for _ in range(n):
        k = r.uniform(kmin, kmax)
        a = r.uniform(0, np.pi)
        ph = r.uniform(0, 2 * np.pi)
        f += np.sin((X * np.cos(a) + Y * np.sin(a)) * k + ph) / n
    return f


def hills(n, seed):
    """山丘中心避開中央卡片區（橢圓內的候選點丟掉重抽）。"""
    r = np.random.default_rng(seed)
    f = np.ones_like(X)   # 1 - Π(1 - g)：山丘重疊時不會疊加成一座超高的山，各山丘密度接近
    placed = 0
    while placed < n:
        cx, cy = r.uniform(-0.08, 1.08) * W, r.uniform(-0.08, 1.08) * H
        if ((cx - W * 0.5) / (W * 0.30)) ** 2 + ((cy - H * 0.52) / (H * 0.34)) ** 2 < 1:
            continue
        sx = r.uniform(80, 210)
        sy = sx * r.uniform(0.6, 1.4)
        th = r.uniform(0, np.pi)
        dx, dy = X - cx, Y - cy
        u = dx * np.cos(th) + dy * np.sin(th)
        v = -dx * np.sin(th) + dy * np.cos(th)
        f *= 1 - r.uniform(0.75, 0.98) * np.exp(-(u * u) / (2 * sx * sx) - (v * v) / (2 * sy * sy))
        placed += 1
    return 1 - f


h = hills(HILLS, SEED)
h = h * (1 + 0.18 * waves(5, 0.006, 0.016, SEED + 1))   # 讓輪廓不要太圓；平地乘上去還是平地
h = np.clip(h, 0, None)
h = h / h.max()


def march(f, level):
    """回傳線段 [(p, q, 0)]。"""
    a = f[:-1, :-1] > level
    b = f[:-1, 1:] > level
    c = f[1:, 1:] > level
    d = f[1:, :-1] > level
    idx = a * 8 + b * 4 + c * 2 + d
    segs = []
    js, iis = np.nonzero((idx != 0) & (idx != 15))
    for j, i in zip(js, iis):
        v = [f[j, i], f[j, i + 1], f[j + 1, i + 1], f[j + 1, i]]
        x0, y0 = xs[i], ys[j]
        def lerp(p, q, vp, vq):
            t = (level - vp) / (vq - vp) if vq != vp else 0.5
            return p + (q - p) * t
        top = (lerp(x0, x0 + CELL, v[0], v[1]), y0)
        right = (x0 + CELL, lerp(y0, y0 + CELL, v[1], v[2]))
        bottom = (lerp(x0, x0 + CELL, v[3], v[2]), y0 + CELL)
        left = (x0, lerp(y0, y0 + CELL, v[0], v[3]))
        k = idx[j, i]
        table = {
            1: [(left, bottom)], 2: [(bottom, right)], 3: [(left, right)], 4: [(top, right)],
            5: [(left, top), (bottom, right)], 6: [(top, bottom)], 7: [(left, top)], 8: [(left, top)],
            9: [(top, bottom)], 10: [(left, bottom), (top, right)], 11: [(top, right)], 12: [(left, right)],
            13: [(bottom, right)], 14: [(left, bottom)],
        }
        for p, q in table[k]:
            segs.append((p, q, 0))
    return segs


def chain(segs):
    """把線段接成折線（以四捨五入後的端點配對）。"""
    key = lambda p: (round(p[0], 1), round(p[1], 1))
    adj = {}
    for n, (p, q, _) in enumerate(segs):
        adj.setdefault(key(p), []).append(n)
        adj.setdefault(key(q), []).append(n)
    used = [False] * len(segs)
    lines = []
    for n in range(len(segs)):
        if used[n]:
            continue
        used[n] = True
        p, q, _ = segs[n]
        line = [p, q]
        for end in (1, 0):
            while True:
                tip = line[-1] if end == 1 else line[0]
                nxt = None
                for c in adj.get(key(tip), []):
                    if not used[c]:
                        nxt = c
                        break
                if nxt is None:
                    break
                used[nxt] = True
                a, b, _ = segs[nxt]
                other = b if key(a) == key(tip) else a
                if end == 1:
                    line.append(other)
                else:
                    line.insert(0, other)
        lines.append(line)
    return lines


def simplify(line):
    out = []
    for p in line:
        q = (int(round(p[0])), int(round(p[1])))
        if not out or out[-1] != q:
            out.append(q)
    return out


def length(pts):
    return sum(abs(x2 - x1) + abs(y2 - y1) for (x1, y1), (x2, y2) in zip(pts, pts[1:]))


parts = []
level = BASE
while level < 1:
    for line in chain(march(h, level)):
        pts = simplify(line)
        if len(pts) < 2 or length(pts) < MIN_LEN:
            continue
        parts.append("M" + " ".join(f"{x} {y}" for x, y in pts))
    level += LEVEL_STEP
d_all = "".join(parts)

root = os.path.join(os.path.dirname(__file__), "..", "public", "canvas")
for theme, op in OPACITY.items():
    body = f'<path stroke-opacity="{op:.3f}" d="{d_all}"/>'
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">'
        f'<g fill="none" stroke="{COLOR}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round" '
        f'vector-effect="non-scaling-stroke">{body}</g></svg>'
    )
    out = os.path.join(root, f"contour-{theme}.svg")
    with open(out, "w") as fh:
        fh.write(svg)
    print(out, len(svg) // 1024, "KB")
