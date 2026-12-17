"""Shared pieces for distillation: the page's features, the original neural reader, letter groups."""
import base64, json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
NC = len(CHARS)
GARB = NC
GROUPS = ['Il1', 'O0o', 'Cc', 'Ss', 'Vv', 'Ww', 'Xx', 'Zz', 'Uu', 'Kk', 'Pp']
GROUP = np.arange(NC + 1)
for g in GROUPS:
    ids = [CHARS.index(c) for c in g]
    GROUP[ids] = ids[0]


def page_features(g):
    """Exactly the page's features(): PF x PF sums to 16 x 20, [1 2 1] blur both ways, mean removed, unit length."""
    H, W = g.shape
    pf = W // 16
    p = g.reshape(20, pf, 16, pf).sum(axis=(1, 3)).astype(np.float32)
    t = 2 * p; t[:, 1:] += p[:, :-1]; t[:, :-1] += p[:, 1:]
    o = 2 * t; o[1:, :] += t[:-1, :]; o[:-1, :] += t[1:, :]
    o = o - o.mean()
    n = np.sqrt((o * o).sum()) or 1.0
    return (o / n).ravel()


def density32(g):
    """The custom reader's input: ink density on a 32 x 40 grid (block means), any page grid size."""
    H, W = g.shape
    k = W // 32
    return g.reshape(40, k, 32, k).mean(axis=(1, 3)).astype(np.float32)


def density32_batch(G):
    N, H, W = G.shape
    k = W // 32
    return G.reshape(N, 40, k, 32, k).mean(axis=(2, 4)).astype(np.float32)


class MLP:
    """The page's original neural reader (int8 weights from train/model.json)."""
    def __init__(self, path=ROOT / 'train/model.json'):
        m = json.loads(Path(path).read_text())
        u = np.frombuffer(base64.b64decode(m['b64']), np.uint8)
        self.scale = m['scale']; self.layers = []; off = 0
        for nin, nout in m['meta']:
            w = np.frombuffer(u[off:off + nin * nout].tobytes(), np.int8).reshape(nout, nin).astype(np.float32); off += nin * nout
            sc = np.frombuffer(u[off:off + 4 * nout].tobytes(), np.float32); off += 4 * nout
            b = np.frombuffer(u[off:off + 4 * nout].tobytes(), np.float32); off += 4 * nout
            self.layers.append((w, sc, b))
    def probs(self, F):
        x = F * self.scale
        for i, (w, sc, b) in enumerate(self.layers):
            x = (x @ w.T) * sc + b
            if i < len(self.layers) - 1:
                x = np.maximum(x, 0)
        x = x - x.max(1, keepdims=True)
        e = np.exp(x)
        return e / e.sum(1, keepdims=True)


def grouped_margin(p, target):
    """Margin of the target's lookalike group over the best other group (p has NC+1 entries, last = not a letter)."""
    gs = np.zeros(p.shape[:-1] + (NC + 1,), np.float32)
    for c in range(NC + 1):
        gs[..., GROUP[c]] += p[..., c]
    tg = GROUP[target]
    mine = np.take_along_axis(gs, np.asarray(tg).reshape(-1, 1), -1)[..., 0] if gs.ndim > 1 else gs[tg]
    if gs.ndim > 1:
        other = gs.copy(); np.put_along_axis(other, np.asarray(tg).reshape(-1, 1), -1, axis=-1)
        return mine - other.max(-1)
    o = gs.copy(); o[tg] = -1
    return mine - o.max()
