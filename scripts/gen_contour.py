"""新版背景：品牌橘細線等高線（2026-12-17，Jim 定案「細線等高線、品牌橘、比示意圖密、要適當留白」）。

只用 numpy（不需要 scipy / Pillow）：
  1. 地形 h = 幾個大範圍高斯起伏 + 低頻正弦雜訊，畫等高線（marching squares）。
  2. 留白遮罩 m = 另一組低頻起伏 + 中央內容區壓低：m 低的地方不畫線，邊界用三段透明度淡出，
     所以畫面中央（卡片區）和幾塊隨機區域是乾淨的，線集中在四周。
  3. 線段接成折線、座標取整數，輸出 SVG；stroke 用 vector-effect="non-scaling-stroke"，
     背景用 cover 放大時線寬維持 1px。

用法（repo 根目錄）：
    python3 scripts/gen_contour.py      # 重新產生 public/canvas/contour-light.svg、contour-dark.svg

可調的數字都在最上面：LEVEL_STEP 越小線越密；KEEP 越大留白越多；OPACITY 是淺色／深色的線條濃度。
不在 build 流程內——產好的 SVG 直接提交進 repo，前端只引用 /canvas/contour-*.svg（見 src/home/uiVersion.js）。
"""
import os
import numpy as np

W, H = 1600, 1000          # viewBox
CELL = 5                   # marching squares 格距（px）
LEVEL_STEP = 0.021         # 等高線間距（示意圖約 0.05，Jim 要更密）
KEEP = 0.36                # 遮罩門檻：m 低於這個值不畫線（越大留白越多）
FADE = (0.36, 0.44, 0.54)  # 三段淡出的門檻
FADE_ALPHA = (0.35, 0.65, 1.0)
OPACITY = {"light": 0.34, "dark": 0.30}
COLOR = "#E8621A"          # = theme.js --accent
SEED = 20261217

rng = np.random.default_rng(SEED)
nx, ny = W // CELL + 1, H // CELL + 1
xs = np.linspace(0, W, nx)
ys = np.linspace(0, H, ny)
X, Y = np.meshgrid(xs, ys)


def bumps(n, smin, smax, seed):
    r = np.random.default_rng(seed)
    f = np.zeros_like(X)
    for _ in range(n):
        cx, cy = r.uniform(-0.1, 1.1) * W, r.uniform(-0.1, 1.1) * H
        s = r.uniform(smin, smax)
        f += r.choice([-1, 1]) * r.uniform(0.5, 1.0) * np.exp(-((X - cx) ** 2 + (Y - cy) ** 2) / (2 * s * s))
    return f


def waves(n, kmin, kmax, seed):
    r = np.random.default_rng(seed)
    f = np.zeros_like(X)
    for _ in range(n):
        k = r.uniform(kmin, kmax)
        a = r.uniform(0, np.pi)
        ph = r.uniform(0, 2 * np.pi)
        f += np.sin((X * np.cos(a) + Y * np.sin(a)) * k + ph) / n
    return f


h = bumps(14, 120, 420, SEED) + 0.35 * waves(6, 0.004, 0.011, SEED + 1)
h = (h - h.min()) / (h.max() - h.min())

m = bumps(9, 220, 520, SEED + 7)
m = (m - m.min()) / (m.max() - m.min())
# 中央內容區（卡片所在）壓低，讓線集中在四周
cx, cy = W * 0.5, H * 0.52
ell = ((X - cx) / (W * 0.36)) ** 2 + ((Y - cy) / (H * 0.42)) ** 2
m = m * 0.75 + np.clip(ell - 0.45, 0, 1.0) * 0.35


def march(f, level):
    """回傳線段 [(x1,y1,x2,y2,mid_mask)]。"""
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
        mm = m[j, i]
        for p, q in table[k]:
            segs.append((p, q, mm))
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


bins = {0: [], 1: [], 2: []}
level = LEVEL_STEP / 2
while level < 1:
    segs = march(h, level)
    for p, q, mm in segs:
        if mm < KEEP:
            continue
        b = 0 if mm < FADE[1] else 1 if mm < FADE[2] else 2
        bins[b].append((p, q, mm))
    level += LEVEL_STEP


def path_d(segs):
    parts = []
    for line in chain(segs):
        pts = simplify(line)
        if len(pts) < 2:
            continue
        parts.append("M" + " ".join(f"{x} {y}" for x, y in pts))
    return "".join(parts)


paths = {b: path_d(s) for b, s in bins.items()}

root = os.path.join(os.path.dirname(__file__), "..", "public", "canvas")
for theme, op in OPACITY.items():
    body = "".join(
        f'<path stroke-opacity="{op * FADE_ALPHA[b]:.3f}" d="{paths[b]}"/>' for b in (0, 1, 2) if paths[b]
    )
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">'
        f'<g fill="none" stroke="{COLOR}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round" '
        f'vector-effect="non-scaling-stroke">{body}</g></svg>'
    )
    out = os.path.join(root, f"contour-{theme}.svg")
    with open(out, "w") as fh:
        fh.write(svg)
    print(out, len(svg) // 1024, "KB")
