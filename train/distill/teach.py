"""Label every harvested and synthetic glyph with the teachers' soft readings.

Teachers: native Tesseract (psm 10, same image as the page), PaddleOCR PP-OCRv4 (same image, 48 px tall)
and the page's original neural reader. Writes teach.npz with the student's input (32 x 40 density),
the intended letter, each teacher's probability vector (62 letters and digits + 'not a letter'),
and flags for held-out fonts and example kind.

    python3 teach.py --paddle /path/rec.onnx --keys /path/ppocr_keys_v1.txt
"""
import sys, time
from multiprocessing import Pool
import numpy as np
from common import NC, GARB, MLP, page_features, density32

_reader = None


def _tess_init():
    global _reader
    import tess_api
    _reader = tess_api.Reader()


def _tess(g):
    return _reader.read(g)


def load():
    G, y, val, kind = [], [], [], []
    h = np.load('harvest.npz')
    for k in h.files:
        if not k.startswith('X'):
            continue
        Wd = int(k[1:])
        X = np.unpackbits(h[k], axis=-1, count=Wd)
        G += list(X); y += list(h['y%d' % Wd]); val += list(h['val%d' % Wd]); kind += [10 + int(t) for t in h['stage%d' % Wd]]
    # in-context views (the pair reader): a letter with its neighbours' ink, as the page's word check sees it
    rng = np.random.default_rng(4)
    idx64 = [i for i, g in enumerate(G) if g.shape == (80, 64) and kind[i] >= 12]
    for _ in range(18000):
        i, l, r = (idx64[j] for j in rng.integers(0, len(idx64), 3))
        X0 = G[i]; xs = np.where(X0.any(0))[0]
        if not len(xs):
            continue
        S = 4.2 * rng.uniform(0.55, 1.15)
        out = X0.copy(); lo, hi = int(np.floor(xs[0] - 0.5 * S)), int(np.ceil(xs[-1] + 0.5 * S))
        for nb, side in ((G[l], -1), (G[r], 1)):
            if side < 0 and rng.random() < 0.15: continue
            if side > 0 and rng.random() < 0.15: continue
            nx = np.where(nb.any(0))[0]
            if not len(nx): continue
            gap = rng.uniform(0.35, 1.6) * S
            shift = (xs[0] - gap - 1 - nx[-1]) if side < 0 else (xs[-1] + gap + 1 - nx[0])
            yy, xx = np.nonzero(nb); xx = np.round(xx + shift).astype(int)
            k = (xx >= max(lo, 0)) & (xx <= min(hi, 63))
            out[yy[k], xx[k]] = 1
        G.append(out); y.append(y[i]); val.append(val[i]); kind.append(20)
    s = np.load('synth.npz')
    X = np.unpackbits(s['X'], axis=-1, count=64)
    sv = np.random.default_rng(9).random(len(X)) < 0.12
    G += list(X); y += list(s['y']); val += list(sv); kind += list(s['kind'])
    return G, np.array(y), np.array(val), np.array(kind)


if __name__ == '__main__':
    a = sys.argv
    model, keys = a[a.index('--paddle') + 1], a[a.index('--keys') + 1]
    G, y, val, kind = load()
    print('glyphs', len(G), 'held out', int(val.sum()), flush=True)
    D = np.stack([density32(g) for g in G]).astype(np.float16)
    F = np.stack([page_features(g) for g in G]).astype(np.float32)
    mlp = MLP().probs(F)
    t = time.time()
    import os
    import paddle_api
    cached = np.load('paddle_cache.npy') if os.path.exists('paddle_cache.npy') else None
    pr = paddle_api.Reader(model, keys)
    pad = []
    for i in (range(0) if cached is not None and len(cached) == len(G) else range(0, len(G), 64)):
        groups = {}
        for j in range(i, min(len(G), i + 64)):
            groups.setdefault(G[j].shape, []).append(j)
        out = np.zeros((min(len(G), i + 64) - i, NC + 1), np.float32)
        for shape, idx in groups.items():
            out[np.array(idx) - i] = pr.read_batch([G[j] for j in idx])
        pad.append(out)
        if i % 6400 == 0:
            print('paddle', i, round(time.time() - t), 's', flush=True)
    pad = cached if cached is not None and len(cached) == len(G) else np.concatenate(pad)
    np.save('paddle_cache.npy', pad)
    t = time.time()
    with Pool(2, initializer=_tess_init) as pool:
        tess = []
        for i, p in enumerate(pool.imap(_tess, G, chunksize=64)):
            tess.append(p)
            if i % 5000 == 0:
                print('tesseract', i, round(time.time() - t), 's', flush=True)
    tess = np.stack(tess)
    np.savez_compressed('teach.npz', D=D, F=F.astype(np.float16), y=y, val=val, kind=kind, tess=tess, paddle=pad, mlp=mlp.astype(np.float32))
    print('saved', D.shape)
