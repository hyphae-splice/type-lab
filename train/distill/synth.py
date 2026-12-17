"""Synthetic examples that teach the custom reader what is *not* a letter, and what wild strokes can be.

- junk: random blobs, stipple and broken strokes
- scribbles: 1 to 5 random quadratic pen strokes in the letter box (as wild skeletons start)
- fooling: shapes hill-climbed until the original neural reader reads them as a target letter
  (most are not letters to a person; the OCR teachers mostly say so, and the student learns it)
- strokes: pen strokes hill-climbed against the original reader (wild-skeleton search)

All on the page's default 64 x 80 grid.     python3 synth.py
"""
import numpy as np
from common import CHARS, NC, GARB, MLP, page_features, grouped_margin

W, H, BASE = 64, 80, 60
rng = np.random.default_rng(3)
mlp = MLP()


def box(ch):
    low = ch.islower()
    top = int(BASE * (0.47 if low and ch not in 'bdfhklt' else 0.25))
    bot = int(H * 0.97) if ch in 'gjpqy' else BASE
    return int(W * 0.18), int(W * 0.82), top, bot


def disc(g, cx, cy, r, v=1):
    y0, y1, x0, x1 = max(1, cy - r), min(H - 2, cy + r), max(1, cx - r), min(W - 2, cx + r)
    if y1 < y0 or x1 < x0:
        return
    yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
    m = (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r
    g[y0:y1 + 1, x0:x1 + 1][m] = v


def stroke(g, A, B, C, w):
    for t in np.linspace(0, 1, 60):
        x = (1 - t) ** 2 * A[0] + 2 * (1 - t) * t * B[0] + t * t * C[0]
        y = (1 - t) ** 2 * A[1] + 2 * (1 - t) * t * B[1] + t * t * C[1]
        disc(g, int(round(x)), int(round(y)), w)


def render_strokes(S):
    g = np.zeros((H, W), np.uint8)
    for A, B, C, w in S:
        stroke(g, A, B, C, w)
    return g


def rand_stroke(ch):
    x0, x1, t, b = box(ch)
    P = lambda: (rng.uniform(x0, x1), rng.uniform(t, b))
    return [P(), P(), P(), int(rng.integers(1, 4))]


def junk(n):
    out = []
    for _ in range(n):
        g = np.zeros((H, W), np.uint8); k = rng.random()
        if k < 0.35:
            for _ in range(rng.integers(3, 30)):
                disc(g, int(rng.integers(8, W - 8)), int(rng.integers(10, H - 6)), int(rng.integers(1, 6)))
        elif k < 0.7:
            cy, cx, ry, rx = rng.integers(20, 64), rng.integers(16, 48), rng.integers(8, 28), rng.integers(6, 24)
            yy, xx = np.mgrid[0:H, 0:W]
            g[(((yy - cy) / ry) ** 2 + ((xx - cx) / rx) ** 2 < 1) & (rng.random((H, W)) < rng.uniform(0.15, 0.7))] = 1
        else:
            ch = CHARS[rng.integers(NC)]
            for _ in range(rng.integers(4, 9)):
                stroke(g, *rand_stroke(ch))
        out.append(g)
    return out


def hill(target_ci, iters, mode):
    """Hill-climb a glyph until the original reader reads it as CHARS[target_ci]."""
    ch = CHARS[target_ci]; x0, x1, t, b = box(ch)
    if mode == 'pixels':
        g = np.zeros((H, W), np.uint8)
        for _ in range(14):
            disc(g, int(rng.integers(x0, x1)), int(rng.integers(t, b)), int(rng.integers(1, 4)))
        state = g
        render = lambda s: s
    else:
        state = [rand_stroke(ch) for _ in range(3)]
        render = render_strokes
    best = grouped_margin(mlp.probs(page_features(render(state))[None])[0], target_ci)
    for _ in range(iters):
        if mode == 'pixels':
            c = state.copy()
            if rng.random() < 0.5:
                A = (rng.uniform(x0, x1), rng.uniform(t, b)); ang = rng.uniform(0, 6.283); L = rng.uniform(4, 22)
                stroke(c, A, A, (A[0] + np.cos(ang) * L, A[1] + np.sin(ang) * L), int(rng.integers(1, 3)))
            else:
                disc(c, int(rng.integers(x0, x1)), int(rng.integers(t, b)), int(rng.integers(1, 5)), int(rng.random() < 0.5))
        else:
            c = [list(s) for s in state]; m = rng.random()
            if m < 0.7:
                s = c[rng.integers(len(c))]; k = rng.integers(3)
                s[k] = (float(np.clip(s[k][0] + rng.normal(0, 4), x0, x1)), float(np.clip(s[k][1] + rng.normal(0, 4), t, b)))
            elif m < 0.85 and len(c) < 5:
                c.append(rand_stroke(ch))
            elif len(c) > 1:
                c.pop(rng.integers(len(c)))
        sc = grouped_margin(mlp.probs(page_features(render(c))[None])[0], target_ci)
        if sc >= best:
            state, best = c, sc
    return render(state)


if __name__ == '__main__':
    X, y, kind = [], [], []
    for g in junk(5000):
        X.append(g); y.append(GARB); kind.append(0)
    for i in range(4000):
        ci = int(rng.integers(NC)); X.append(render_strokes([rand_stroke(CHARS[ci]) for _ in range(rng.integers(1, 6))])); y.append(ci); kind.append(1)
    for i in range(1200):
        ci = int(rng.integers(NC)); X.append(hill(ci, 200, 'pixels')); y.append(ci); kind.append(2)
        if i % 300 == 0: print('fooling', i, flush=True)
    for i in range(1500):
        ci = int(rng.integers(NC)); X.append(hill(ci, 200, 'strokes')); y.append(ci); kind.append(3)
        if i % 300 == 0: print('strokes', i, flush=True)
    np.savez_compressed('synth.npz', X=np.packbits(np.stack(X), axis=-1), y=np.array(y), kind=np.array(kind))
    print('saved', len(X))
