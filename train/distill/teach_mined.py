"""Label the hard negatives from mine.py with the teachers and append them to teach.npz as kind 4.

mine.py hill-climbs stroke shapes until the student reads them as a letter. The teachers decide what
they really are (often 'not a letter'), so retraining on them teaches the student its own blind spots.
One in five is held out to measure how often the student is still fooled.

    python3 teach_mined.py --paddle ../../vendor/paddleocr/rec.onnx --keys ../../vendor/paddleocr/keys.txt
"""
import sys, glob
from multiprocessing import Pool
import numpy as np
from common import MLP, page_features, density32
from teach import _tess_init, _tess

if __name__ == '__main__':
    a = sys.argv
    model, keys = a[a.index('--paddle') + 1], a[a.index('--keys') + 1]
    G, y = [], []
    for f in sorted(glob.glob('mined*.npz')):
        d = np.load(f); G += list(np.unpackbits(d['X'], axis=-1, count=64)); y += list(d['y'])
    y = np.array(y); val = np.random.default_rng(11).random(len(G)) < 0.2
    D = np.stack([density32(g) for g in G]).astype(np.float16)
    F = np.stack([page_features(g) for g in G]).astype(np.float32)
    mlp = MLP().probs(F)
    import paddle_api
    pr = paddle_api.Reader(model, keys)
    pad = np.concatenate([pr.read_batch(G[i:i + 64]) for i in range(0, len(G), 64)])
    with Pool(2, initializer=_tess_init) as pool:
        tess = np.stack(list(pool.imap(_tess, G, chunksize=32)))
    t = dict(np.load('teach.npz'))
    t = {k: v for k, v in t.items()}
    keep = t['kind'] != 4
    new = dict(D=D, F=F.astype(np.float16), y=y, val=val, kind=np.full(len(G), 4), tess=tess, paddle=pad, mlp=mlp.astype(np.float32))
    out = {k: np.concatenate([t[k][keep], new[k].astype(t[k].dtype)]) for k in t}
    np.savez_compressed('teach.npz', **out)
    agree = (tess.argmax(1) == y) | (pad.argmax(1) == y)
    print('mined', len(G), 'teachers agree with the student on', int(agree.sum()), '; saved', out['D'].shape)
