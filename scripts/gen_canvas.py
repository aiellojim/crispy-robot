"""全站背景底圖產生器（Acid Graphics × Y2K 色帶，只出現在畫面四角）。

底稿是 gen.py（numpy + scipy + Pillow）：同樣的地形雜訊 h、三條斜向色帶（角度／位置／寬度／種子不變）、
青 → 藍紫 → 珊瑚 → 藍紫 → 青 的色階、橄欖色沉在色帶之間、σ=10 柔焦、細顆粒（顆粒直接燒進圖裡、只出現在有色帶的地方，中央沒有）。
和 gen.py 的差別只有「四角遮罩」：色帶與橄欖色的強度乘上遮罩，畫面中央完全是底色（= theme.js 的 --bg），
所以內容區乾淨好讀，深灰／白色底色仍佔整體大宗。

用法（repo 根目錄）：
    python3 scripts/gen_canvas.py          # 重新產生 public/canvas/ 兩個檔
    python3 scripts/gen_canvas.py preview  # 同樣的圖輸出成 /tmp/canvas-{light,dark}.png 方便肉眼看

不在 build 流程內——底圖是「產好、提交進 repo」的靜態資產，前端只引用 /canvas/*（見 theme.js 的
--canvas-art）。改底色時 LIGHT_BG／DARK_BG 必須和 theme.js 的 --bg 一致，否則中央會有色差。
"""
import os, sys
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

W, H = 1400, 800
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
LIGHT_BG = (245, 245, 245)   # = --bg #F5F5F5
DARK_BG = (23, 23, 30)       # = --bg #17171E

def noise(sig, seed):
    r = np.random.default_rng(seed).standard_normal((H, W)).astype(np.float32)
    g = gaussian_filter(r, sig, mode="wrap"); g /= g.std()
    return g

def smoothlerp(stops, s):
    out = np.zeros(s.shape + (3,), np.float32)
    ps = [p for p, _ in stops]; cs = np.array([c for _, c in stops], np.float32)
    for ch in range(3):
        out[..., ch] = np.interp(s, ps, cs[:, ch])
    return out

h = 0.65 * noise(150, 1) + 0.35 * noise(70, 2)
h /= np.abs(h).max()

CY, VI, CO = (20, 205, 238), (96, 66, 222), (255, 94, 80)
RAMP = [(-1.6, CY), (-0.9, CY), (-0.35, VI), (0.25, CO), (0.8, VI), (1.6, CY)]
# (角度, 中心, 寬度, 擾動幅度, 種子)——角度／寬度／種子沿用 gen.py；gen.py 的三條色帶橫跨整張圖，
# 這裡每個角各留一條，中心位置依該角落在斜向座標 f 上的位置挑（f：左上 0 → 右下 1）。
SPECS = [
    (52, 0.10, 0.26, 0.15, 3),   # 左上
    (40, 0.30, 0.22, 0.14, 4),   # 左下
    (40, 0.68, 0.22, 0.14, 6),   # 右上
    (60, 0.88, 0.16, 0.12, 5),   # 右下
]

# 四角遮罩：每個角是一個橢圓（寬 RX、高 RY，單位為畫面寬／高的比例），邊界用地形 h 擾動成不規則形狀。
RX, RY = 0.34, 0.34
FADE0, FADE1 = 0.50, 1.00
def corner_mask():
    u = xx / W; v = yy / H
    uc = np.minimum(u, 1 - u); vc = np.minimum(v, 1 - v)
    d = np.sqrt((uc / RX) ** 2 + (vc / RY) ** 2) + 0.16 * h
    t = np.clip((d - FADE0) / (FADE1 - FADE0), 0, 1)
    return 1 - t * t * (3 - 2 * t)

def bands():
    layers, amax = [], np.zeros((H, W), np.float32)
    for ang, c, w, amp, seed in SPECS:
        t = np.deg2rad(ang)
        u = xx * np.cos(t) + yy * np.sin(t)
        u = (u - u.min()) / (u.max() - u.min())
        f = u + 0.11 * h + amp * noise(110, seed) * 0.10
        s = (f - c) / (w * 0.5)
        a = np.exp(-(s ** 2) * 1.25).astype(np.float32)
        layers.append((a, smoothlerp(RAMP, s) / 255.0))
        amax = np.maximum(amax, a)
    return layers, amax

def render(mode):
    m = corner_mask()
    layers, amax = bands()
    bg = np.array(DARK_BG if mode == 'dark' else LIGHT_BG, np.float32) / 255
    olive_n = np.clip(0.50 + 0.50 * noise(200, 9), 0, 1)
    olw = np.clip(1 - amax * 1.3, 0, 1) * olive_n * m
    if mode == 'dark':
        olive = np.array((54, 60, 26), np.float32) / 255
        img = np.ones((H, W, 3), np.float32)
        base = bg[None, None] * (1 - olw[..., None] * 0.80) + olive * olw[..., None] * 0.80
        acc = np.ones((H, W, 3), np.float32)
        for a, col in layers:
            acc *= 1 - col * (a * m * 0.62)[..., None]       # gen.py 的 screen 疊法
        img = np.clip(base + (1 - acc) * (1 - base * 0.15), 0, 1)
    else:
        olive = np.array((178, 184, 112), np.float32) / 255
        img = bg[None, None] * (1 - olw[..., None] * 0.45) + olive * olw[..., None] * 0.45
        for a, col in layers:                                 # 白底上用一般 alpha 疊法
            la = (a * m * 0.74)[..., None]
            img = img * (1 - la) + col * la
        img = np.clip(img, 0, 1)
    for ch in range(3):
        img[..., ch] = gaussian_filter(img[..., ch], 10)      # 柔焦
    rng = np.random.default_rng(2612)                         # 顆粒只加在有圖的地方，中央保持乾淨
    g = rng.standard_normal((H, W)).astype(np.float32) * 0.028
    gc = rng.standard_normal((H, W, 3)).astype(np.float32) * 0.008
    wgt = gaussian_filter(m, 10)[..., None]
    img = np.clip(img + (g[..., None] + gc) * wgt, 0, 1)
    return img

if __name__ == '__main__':
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    if len(sys.argv) > 1 and sys.argv[1] == 'preview':
        for mode in ('light', 'dark'):
            Image.fromarray((render(mode) * 255).astype(np.uint8)).save(f'/tmp/canvas-{mode}.png')
        print('preview -> /tmp/canvas-{light,dark}.png')
    else:
        out = os.path.join(root, 'public', 'canvas'); os.makedirs(out, exist_ok=True)
        for mode in ('light', 'dark'):
            Image.fromarray((render(mode) * 255).astype(np.uint8)).save(os.path.join(out, f'canvas-{mode}.webp'), 'WEBP', quality=84, method=6)
        print('ok ->', out)
