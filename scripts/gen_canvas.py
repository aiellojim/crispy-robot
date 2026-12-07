"""全站背景底圖產生器（Acid Graphics × Y2K 色帶）。

用法（repo 根目錄）：
    python3 scripts/gen_canvas.py            # 重新產生 public/canvas/ 三個檔
    python3 scripts/gen_canvas.py light 7    # 只出淺色，seed=7（預覽用，輸出 PNG 到 /tmp）

需求：numpy、opencv-python、Pillow。不在 build 流程內——底圖是「產好、提交進 repo」的靜態資產，
前端只引用 /canvas/*.webp、/canvas/canvas-grain.png（見 src/theme.js 的 --canvas-art／--canvas-grain）。

設計規格：兩到三組寬色帶沿放大的不規則地形輪廓斜向交疊、部分裁出畫框；亮青藍沿外緣暈進藍紫與珊瑚紅，
暗橄欖沉在色帶之間；柔焦邊界、色彩滲開；無文字／Logo／細線條。淺色與深色是各自調色，不是反相。
調整原則：改 LIGHT／DARK 色票或 BANDS 後，要重跑 harness 的文字對比檢查（淺色卡片字落在半透明玻璃上，
橄欖色太暗會拉低對比）。顆粒（canvas-grain.png）是 400px 可平鋪的黑白細點，alpha 很低，疊在最上層。
"""
import numpy as np, cv2, sys, os
from PIL import Image

W, H = 2560, 1600
X, Y = np.meshgrid(np.linspace(0, W/H, W, dtype=np.float32), np.linspace(0, 1, H, dtype=np.float32))

def noise(seed, cells, octaves=4, gain=0.5, lac=2.0):
    """smooth fbm in about [-1,1]; `cells` = grid cells across the image height at octave 0"""
    rng = np.random.default_rng(seed)
    out = np.zeros((H, W), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        c = max(2, int(round(cells * (lac ** o))))
        g = rng.standard_normal((c + 3, int(c * W / H) + 3)).astype(np.float32)
        out += amp * cv2.resize(g, (W, H), interpolation=cv2.INTER_CUBIC)
        tot += amp; amp *= gain
    out /= tot
    return out / (np.abs(out).max() + 1e-6) * 1.6   # roughly [-1,1]

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

def hexrgb(h):
    h = h.lstrip('#'); return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], np.float32) / 255

def render(P, seed=7):
    base_lo, base_hi = hexrgb(P['olive_deep']), hexrgb(P['olive'])
    n_base = noise(seed + 100, 2.2, 3)
    img = base_lo + (base_hi - base_lo) * (0.5 + 0.5 * n_base)[..., None]
    layers = []
    sink_total = np.zeros((H, W), np.float32)
    for i, b in enumerate(P['bands']):
        a = np.deg2rad(b['angle'])
        T = noise(seed + 10 * i + 1, b.get('terrain_cells', 1.5), 3, 0.45)       # enlarged irregular "terrain"
        s = X * np.cos(a) + Y * np.sin(a) + b['warp'] * T
        u = -X * np.sin(a) + Y * np.cos(a)                                        # along-band coordinate
        wv = 1 + b.get('width_var', 0.30) * noise(seed + 10 * i + 2, 1.3, 2)
        t = (s - b['center']) / (b['half'] * wv)
        edge = np.abs(t)
        alpha = smooth(1.0 + b['soft'], 1.0 - b['soft'], edge)
        # hue drift along the band: violet -> coral (slope sets direction), low-frequency noise breaks the ramp
        n_mix = noise(seed + 10 * i + 3, 1.2, 2)
        m = np.clip(0.5 + b['mix_slope'] * (u - b['mix_u0']) + b['mix_noise'] * n_mix + b['mix_side'] * t, 0, 1)
        m = smooth(0.0, 1.0, m)
        inner = hexrgb(P['violet'])[None, None] * (1 - m[..., None]) + hexrgb(P['coral'])[None, None] * m[..., None]
        # broad cyan-blue rim (wide soft gradient, not a line), a bit stronger on one side
        side = 0.5 + 0.5 * np.clip(b['cyan_side'] * t, -1, 1)
        rim = smooth(b['rim_start'], 1.15, edge) ** 1.7 * (0.45 + 0.55 * side) * b.get('rim_gain', 1.0)
        rim = np.clip(rim, 0, 1)
        col = inner * (1 - rim[..., None]) + hexrgb(P['cyan'])[None, None] * rim[..., None]
        col = col * (1 + b.get('hi', 0.08) * noise(seed + 10 * i + 4, 3, 2)[..., None])
        echo = 0.5 + 0.5 * np.cos(2 * np.pi * (s - b['center']) / (b['half'] * 0.9))
        col = col * (1 + P.get('echo', 0.07) * (echo - 0.5)[..., None])
        # soft cyan halo blooming outwards from the edge (replaces any thin outline)
        halo = np.exp(-(np.maximum(edge - 1.0, 0) / b.get('halo_w', 0.55)) ** 1.6) * (1 - alpha) * b.get('halo', 0.55)
        sink = np.exp(-(np.maximum(edge - 1.0, 0) / b.get('sink_w', 0.9)) ** 2) * (1 - alpha)
        sink_total = np.maximum(sink_total, sink)
        layers.append((alpha.astype(np.float32), col.astype(np.float32), halo.astype(np.float32), b.get('opacity', 1.0)))
    img = img * (1 - P['sink'] * sink_total[..., None])
    cyan = hexrgb(P['cyan'])[None, None]
    acc = np.zeros((H, W), np.float32)
    bloom = np.zeros((H, W, 3), np.float32)
    for alpha, col, halo, op in layers:
        img = img * (1 - halo[..., None]) + cyan * halo[..., None]
        a = alpha * op
        overlap = np.clip(acc * a, 0, 1)[..., None]
        img = img * (1 - a[..., None]) + col * a[..., None]
        img = img + overlap * P['overlap_lift'] * col
        acc = np.maximum(acc, a)
        bloom += col * a[..., None]
    bl = cv2.GaussianBlur(bloom, (0, 0), P['bleed_sigma'])
    img = img + P['bleed'] * bl * (1 - acc[..., None])
    img = cv2.GaussianBlur(img, (0, 0), P['focus_sigma'])
    img = img * (1 - P['diffuse']) + cv2.GaussianBlur(img, (0, 0), 34) * P['diffuse']
    return np.clip(img * P['gain'], 0, 1)

BANDS = [
  dict(angle=56, center=0.95, half=0.150, warp=0.085, soft=0.38, rim_start=0.12, rim_gain=0.95, halo=0.20, halo_w=0.50, mix_slope=-2.6, mix_u0=0.62, mix_noise=0.22, mix_side=0.10, cyan_side=-0.8, terrain_cells=1.3, width_var=0.22),
  dict(angle=24, center=0.78, half=0.125, warp=0.095, soft=0.40, rim_start=0.12, rim_gain=0.95, halo=0.20, halo_w=0.50, mix_slope=2.2, mix_u0=0.62, mix_noise=0.22, mix_side=-0.10, cyan_side=0.8, terrain_cells=1.5, width_var=0.22),
  dict(angle=-47, center=0.40, half=0.105, warp=0.075, soft=0.42, rim_start=0.10, rim_gain=0.9, halo=0.18, halo_w=0.50, mix_slope=-1.3, mix_u0=0.65, mix_noise=0.25, mix_side=0.15, cyan_side=0.6, terrain_cells=1.7, width_var=0.22),
]
LIGHT = dict(
    olive_deep='#80854A', olive='#B3B872', olive_sink='#5A5F28', sink=0.50,
    cyan='#2FD6F6', violet='#7C6CF5', coral='#FF7A66',
    overlap_lift=0.10, bleed=0.55, bleed_sigma=70, focus_sigma=11, diffuse=0.36, gain=1.0,
    bands=BANDS)
DARK = dict(
    olive_deep='#14170A', olive='#2B3010', olive_sink='#060702', sink=0.45,
    cyan='#12C6F4', violet='#4A2FD8', coral='#F2503F',
    overlap_lift=0.10, bleed=0.60, bleed_sigma=70, focus_sigma=11, diffuse=0.36, gain=0.88,
    bands=BANDS)

def make_grain(size=400, seed=11):
    """黑白細點，alpha 為半高斯（平均約 5/255、最大 28）；每個像素獨立，天生可平鋪。"""
    rng = np.random.default_rng(seed)
    v = np.where(rng.random((size, size)) < 0.5, 0, 255).astype(np.uint8)
    a = np.clip(np.abs(rng.standard_normal((size, size))) * 7, 0, 28).astype(np.uint8)
    return Image.fromarray(np.dstack([v, v, v, a]), 'RGBA')

def save_webp(img, path):
    Image.fromarray((img * 255).astype(np.uint8)).save(path, 'WEBP', quality=84, method=6)

if __name__ == '__main__':
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    out = os.path.join(root, 'public', 'canvas')
    if len(sys.argv) > 1:   # 預覽模式：只出一張 PNG 到 /tmp
        which = sys.argv[1]; seed = int(sys.argv[2]) if len(sys.argv) > 2 else 7
        Image.fromarray((render(LIGHT if which == 'light' else DARK, seed) * 255).astype(np.uint8)).save(f'/tmp/canvas-{which}-{seed}.png')
        print('preview ->', f'/tmp/canvas-{which}-{seed}.png')
    else:
        os.makedirs(out, exist_ok=True)
        save_webp(render(LIGHT, 7), os.path.join(out, 'canvas-light.webp'))
        save_webp(render(DARK, 7), os.path.join(out, 'canvas-dark.webp'))
        make_grain().save(os.path.join(out, 'canvas-grain.png'), optimize=True)
        print('ok ->', out)
