"""Training data for the Automata Type Lab neural reader.

Mirrors the page: glyphs rendered at 30px em on a 32x40 cell grid (baseline row 30),
thinned to skeletons, then grown by life-like rules, Lenia and Gray-Scott inside a
distance band, as the page does. Features are the page's blurred 16x20 map.
"""
import json, sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
from skimage.morphology import skeletonize
from scipy import ndimage as ndi
from multiprocessing import Pool

W, H, BASE, SS = 32, 40, 30, 4
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
NC = len(CHARS)
GARBAGE = NC  # extra class

def raster(path, ch):
    try:
        f = ImageFont.truetype(path, 30 * SS)
    except Exception:
        return None
    x0, y0, x1, y1 = f.getbbox(ch, anchor='ls')
    if x1 <= x0:
        return None
    pad = 40
    tw = int(x1 - x0) + 2 * pad
    im = Image.new('L', (tw, H * SS), 0)
    ImageDraw.Draw(im).text((pad - x0, BASE * SS), ch, font=f, fill=255, anchor='ls')
    ink = im.crop((pad, 0, pad + int(x1 - x0), H * SS))
    maxw = (W - 4) * SS
    if ink.width > maxw:
        ink = ink.resize((maxw, H * SS), Image.BILINEAR)
    canvas = Image.new('L', (W * SS, H * SS), 0)
    canvas.paste(ink, ((W * SS - ink.width) // 2, 0))
    a = np.asarray(canvas, dtype=np.float32).reshape(H, SS, W, SS).mean(axis=(1, 3))
    g = (a > 110).astype(np.uint8)
    g[0, :] = g[-1, :] = 0
    g[:, 0] = g[:, -1] = 0
    return g

def thicken(sk, w):
    if w <= 1:
        return sk.copy()
    g = sk.copy()
    if w == 2:
        g[:, 1:] |= sk[:, :-1]; g[1:, :] |= sk[:-1, :]; g[1:, 1:] |= sk[:-1, :-1]
    else:
        g[:, 1:] |= sk[:, :-1]; g[:, :-1] |= sk[:, 1:]; g[1:, :] |= sk[:-1, :]; g[:-1, :] |= sk[1:, :]
    g[0, :] = g[-1, :] = 0; g[:, 0] = g[:, -1] = 0
    return g

def render_font(path):
    out = []
    for ci, ch in enumerate(CHARS):
        g = raster(path, ch)
        if g is None or g.sum() < 6:
            out.append(None); continue
        out.append(g)
    return path, out

# ---------------- features (must match the page exactly) ----------------
def features(g):
    g = g.astype(np.float32)
    p = g[0::2, 0::2] + g[0::2, 1::2] + g[1::2, 0::2] + g[1::2, 1::2]  # 20x16
    t = 2 * p
    t[:, 1:] += p[:, :-1]; t[:, :-1] += p[:, 1:]
    o = 2 * t
    o[1:, :] += t[:-1, :]; o[:-1, :] += t[1:, :]
    o = o - o.mean()
    n = np.sqrt((o * o).sum()) or 1.0
    return (o / n).ravel()

# ---------------- growth models (batched) ----------------
PRESETS = {
    'Maze': ([3], [1, 2, 3, 4, 5]), 'Mazectric': ([3], [1, 2, 3, 4]), 'Conway': ([3], [2, 3]),
    'Coral': ([3], [4, 5, 6, 7, 8]), 'LwoD': ([3], list(range(9))), 'Crystal': ([1], list(range(9))),
    'Lace': ([2, 5], [0, 1, 2, 3, 4, 5]), 'Amoeba': ([3, 5, 6, 7, 8], [5, 6, 7, 8]),
    'Diamoeba': ([3, 5, 6, 7, 8], [5, 6, 7, 8]), 'Anneal': ([4, 6, 7, 8], [3, 5, 6, 7, 8]),
    'DayNight': ([3, 6, 7, 8], [3, 4, 6, 7, 8]), 'Seeds2': ([2, 3], [1, 2, 3, 4, 5, 6]),
}

def dist_from(mask):
    """Euclidean distance (cells) from the nearest seed cell, batched."""
    return np.stack([ndi.distance_transform_edt(1 - m) for m in mask])

def band_weight(d, B, soft=0.7):
    return 1.0 / (1.0 + np.exp((d - B) / soft))

def grow_life(seed, rng):
    n = len(seed)
    B, S = PRESETS[rng.choice(list(PRESETS))]
    Bv = np.zeros(9, bool); Bv[B] = True
    Sv = np.zeros(9, bool); Sv[S] = True
    pb = rng.uniform(0.25, 1.0); pd = rng.uniform(0.3, 1.0); chaos = rng.uniform(0, 0.08) * (rng.random() < 0.5)
    band = rng.uniform(1.5, 5.0); grain = rng.uniform(-0.5, 0.5) * (rng.random() < 0.4)
    gens = rng.integers(1, 22)
    d = dist_from(seed)
    bw = band_weight(d, band)
    cur = seed.copy()
    wh, wv = 1 + grain, 1 - grain
    for _ in range(gens):
        c = cur.astype(np.float32)
        nb = np.zeros_like(c)
        nb[:, 1:, 1:] += c[:, :-1, :-1]; nb[:, 1:, :-1] += c[:, :-1, 1:]
        nb[:, :-1, 1:] += c[:, 1:, :-1]; nb[:, :-1, :-1] += c[:, 1:, 1:]
        nb[:, :, 1:] += wh * c[:, :, :-1]; nb[:, :, :-1] += wh * c[:, :, 1:]
        nb[:, 1:, :] += wv * c[:, :-1, :]; nb[:, :-1, :] += wv * c[:, 1:, :]
        k = np.clip(np.rint(nb), 0, 8).astype(int)
        r = rng.random(cur.shape)
        born = (cur == 0) & Bv[k] & (r < pb * bw)
        born |= (cur == 0) & (~Bv[k]) & (k > 0) & (r < chaos * 0.12 * bw)
        die = (cur == 1) & (~Sv[k]) & (r < pd)
        die |= (cur == 1) & Sv[k] & (r < chaos * 0.04)
        die &= seed == 0
        cur = np.where(born, 1, np.where(die, 0, cur)).astype(np.uint8)
        cur[:, 0, :] = cur[:, -1, :] = 0; cur[:, :, 0] = cur[:, :, -1] = 0
    return cur

def up2(a):
    return np.repeat(np.repeat(a, 2, axis=1), 2, axis=2)

def down2(f):
    n = f.shape[0]
    return f.reshape(n, H, 2, W, 2).mean(axis=(2, 4))

def ring_kernel(R, sx=1.0, sy=1.0):
    ext = int(np.ceil(R * 1.4))
    yy, xx = np.mgrid[-ext:ext + 1, -ext:ext + 1]
    r = np.hypot(xx / sx, yy / sy) / R
    k = np.where((r > 0) & (r < 1), np.exp(4 - 1 / np.clip(r * (1 - r), 1e-9, None)), 0)
    return k / k.sum()

def conv_same(f, k):
    from scipy.signal import fftconvolve
    return fftconvolve(f, k[None], mode='same', axes=(1, 2))

def grow_lenia(seed, rng):
    R = rng.uniform(3.0, 9.0); mu = rng.uniform(0.12, 0.32); sig = rng.uniform(0.025, 0.07)
    dt = rng.uniform(0.1, 0.35); band = rng.uniform(1.5, 5.0); gens = rng.integers(2, 26)
    thr = rng.uniform(0.35, 0.6); chaos = rng.uniform(0, 0.15) * (rng.random() < 0.5)
    grain = rng.uniform(-0.5, 0.5) * (rng.random() < 0.4)
    K = ring_kernel(R, 1 + 0.6 * grain, 1 - 0.6 * grain)
    fs = up2(seed).astype(np.float32)
    bw = up2(band_weight(dist_from(seed), band)).astype(np.float32)
    f = fs.copy()
    for _ in range(gens):
        u = conv_same(f, K)
        g = 2 * np.exp(-(u - mu) ** 2 / (2 * sig * sig)) - 1
        if chaos:
            g += chaos * (rng.random(f.shape) - 0.5) * (u > 0.01)
        f = np.clip(f + dt * g, 0, 1) * bw
        f = np.maximum(f, fs)
    out = (down2(f) >= thr).astype(np.uint8)
    out[:, 0, :] = out[:, -1, :] = 0; out[:, :, 0] = out[:, :, -1] = 0
    return out | seed

RD_PRESETS = [(0.0545, 0.062), (0.0367, 0.0649), (0.029, 0.057), (0.035, 0.065), (0.078, 0.061), (0.042, 0.059)]

def lap(a):
    l = -a.copy()
    l[:, 1:, :] += 0.2 * a[:, :-1, :]; l[:, :-1, :] += 0.2 * a[:, 1:, :]
    l[:, :, 1:] += 0.2 * a[:, :, :-1]; l[:, :, :-1] += 0.2 * a[:, :, 1:]
    l[:, 1:, 1:] += 0.05 * a[:, :-1, :-1]; l[:, 1:, :-1] += 0.05 * a[:, :-1, 1:]
    l[:, :-1, 1:] += 0.05 * a[:, 1:, :-1]; l[:, :-1, :-1] += 0.05 * a[:, 1:, 1:]
    return l

def grow_rd(seed, rng):
    F, Kk = RD_PRESETS[rng.integers(len(RD_PRESETS))]
    F += rng.uniform(-0.004, 0.004); Kk += rng.uniform(-0.002, 0.002)
    band = rng.uniform(1.5, 5.0); gens = rng.integers(2, 22); sub = 12; thr = rng.uniform(0.12, 0.3)
    fs = up2(seed).astype(np.float32)
    bw = up2(band_weight(dist_from(seed), band)).astype(np.float32)
    A = np.ones_like(fs); Bc = fs * 0.8 + 0.1 * rng.random(fs.shape).astype(np.float32) * fs
    for _ in range(gens * sub):
        ab2 = A * Bc * Bc
        A = A + (1.0 * lap(A) - ab2 + F * (1 - A))
        Bc = Bc + (0.5 * lap(Bc) + ab2 - (Kk + F) * Bc)
        Bc = np.clip(Bc, 0, 1) * bw
        Bc = np.maximum(Bc, fs * 0.6)
    out = (down2(Bc) >= thr).astype(np.uint8)
    out[:, 0, :] = out[:, -1, :] = 0; out[:, :, 0] = out[:, :, -1] = 0
    return out | seed

def degrade(g, rng):
    n = len(g)
    out = g.copy()
    for i in range(n):
        x = out[i]
        r = rng.random()
        if r < 0.25:
            x = ndi.binary_dilation(x, iterations=int(rng.integers(1, 3))).astype(np.uint8)
        elif r < 0.35:
            e = ndi.binary_erosion(x).astype(np.uint8)
            if e.sum() > 0.4 * x.sum():
                x = e
        if rng.random() < 0.35:
            p = rng.uniform(0.01, 0.08)
            flip = rng.random(x.shape) < p
            near = ndi.binary_dilation(x, iterations=2)
            x = np.where(flip & near, 1 - x, x).astype(np.uint8)
        dy, dx = rng.integers(-2, 3), rng.integers(-2, 3)
        x = np.roll(np.roll(x, dy, 0), dx, 1)
        x[0, :] = x[-1, :] = 0; x[:, 0] = x[:, -1] = 0
        out[i] = x
    return out

def garbage(n, rng, letters):
    out = np.zeros((n, H, W), np.uint8)
    for i in range(n):
        t = rng.random()
        if t < 0.4:  # union of two different letters
            a, b = letters[rng.integers(len(letters))], letters[rng.integers(len(letters))]
            dx = rng.integers(-6, 7)
            out[i] = a | np.roll(b, dx, 1)
        elif t < 0.75:  # random CA-like blob
            m = np.zeros((H, W), np.uint8)
            cy, cx = rng.integers(10, 32), rng.integers(8, 24)
            ry, rx = rng.integers(4, 14), rng.integers(3, 12)
            yy, xx = np.mgrid[0:H, 0:W]
            ell = ((yy - cy) / ry) ** 2 + ((xx - cx) / rx) ** 2 < 1
            m[ell & (rng.random((H, W)) < rng.uniform(0.2, 0.7))] = 1
            out[i] = m
        else:  # random strokes
            m = np.zeros((H, W), np.uint8)
            for _ in range(rng.integers(2, 6)):
                y0, x0, y1, x1 = rng.integers(4, 36), rng.integers(3, 29), rng.integers(4, 36), rng.integers(3, 29)
                for s in np.linspace(0, 1, 40):
                    m[int(y0 + (y1 - y0) * s), int(x0 + (x1 - x0) * s)] = 1
            out[i] = ndi.binary_dilation(m, iterations=int(rng.integers(0, 2))).astype(np.uint8) if rng.random() < .5 else m
        out[i, 0, :] = out[i, -1, :] = 0; out[i, :, 0] = out[i, :, -1] = 0
    return out

def build(seed_all, labels, fonts_idx, rng, reps):
    """seed_all: list of (raster, label). Returns X, y."""
    rasters = np.stack([r for r, _ in seed_all])
    y0 = np.array(labels)
    sk = np.stack([skeletonize(r.astype(bool)).astype(np.uint8) for r in rasters])
    X, Y = [], []
    def add(gs, ys):
        X.append(np.stack([features(g) for g in gs])); Y.append(ys)
    for rep in range(reps):
        w = rng.integers(1, 4)
        seeds = np.stack([thicken(s, w) for s in sk])
        idx = rng.permutation(len(seeds))
        q = len(idx) // 8
        parts = np.array_split(idx, 8)
        # 1: pristine raster, 2: thickened skeleton, 3-5: life, 6-7: lenia, 8: rd
        add(degrade(rasters[parts[0]], rng), y0[parts[0]])
        add(degrade(seeds[parts[1]], rng), y0[parts[1]])
        for p in parts[2:5]:
            for ch in np.array_split(p, max(1, len(p) // 256)):
                add(degrade(grow_life(seeds[ch], rng), rng), y0[ch])
        for p in parts[5:7]:
            for ch in np.array_split(p, max(1, len(p) // 256)):
                add(degrade(grow_lenia(seeds[ch], rng), rng), y0[ch])
        for ch in np.array_split(parts[7], max(1, len(parts[7]) // 256)):
            add(degrade(grow_rd(seeds[ch], rng), rng), y0[ch])
        print('rep', rep, flush=True)
    ng = int(0.07 * sum(len(y) for y in Y))
    add(garbage(ng, rng, list(rasters)), np.full(ng, GARBAGE))
    return np.concatenate(X).astype(np.float32), np.concatenate(Y)

if __name__ == '__main__':
    fonts = [f for f in json.load(open('fonts.json')) if 'chorus' not in f and 'sample' not in f and '_jp' not in f]
    with Pool(2) as pool:
        res = pool.map(render_font, fonts)
    rng = np.random.default_rng(7)
    order = rng.permutation(len(res))
    nval = len(res) // 7
    split = {'val': order[:nval], 'train': order[nval:]}
    for name, ids in split.items():
        pairs, labs = [], []
        for i in ids:
            for ci, g in enumerate(res[i][1]):
                if g is not None:
                    pairs.append((g, ci)); labs.append(ci)
        X, Y = build(pairs, labs, ids, np.random.default_rng(11 if name == 'train' else 12), reps=8 if name == 'train' else 3)
        np.savez_compressed(f'{name}.npz', X=X, Y=Y)
        print(name, X.shape, np.bincount(Y).min(), flush=True)
    json.dump([res[i][0] for i in split['val']], open('val_fonts.json', 'w'))
