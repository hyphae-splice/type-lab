"""Hard-negative mining for the custom reader: pen-stroke shapes hill-climbed against the current custom reader
(as wild skeleton search does), labelled afterwards by Tesseract and PaddleOCR in teach_mined.py.

    python3 mine.py --n 1500 --part 0 --out mined0.npz
"""
import sys, numpy as np, torch
from synth import W, H, box, render_strokes, rand_stroke, rng as _r
from common import CHARS, NC, density32
from train_student import Student

a = sys.argv
n = int(a[a.index('--n') + 1]); part = int(a[a.index('--part') + 1]); out = a[a.index('--out') + 1]
rng = np.random.default_rng(100 + part)
torch.set_num_threads(1)
stu = Student(); stu.load_state_dict(torch.load('student.pt')); stu.eval()


def score(g, t):
    with torch.no_grad():
        lo, sc = stu(torch.from_numpy(density32(g))[None, None])
    p = torch.softmax(lo, 1)[0].numpy()
    ok = p.argmax() == t
    return (1 + float(sc[0, t])) if ok else 0.5 * float(sc[0, t]) + 0.5 * np.log(p[t] + 1e-6) / 14


X, y = [], []
for i in range(n):
    t = int(rng.integers(NC)); ch = CHARS[t]; x0, x1, ty, by = box(ch)
    S = [[(rng.uniform(x0, x1), rng.uniform(ty, by)) for _ in range(3)] + [int(rng.integers(1, 4))] for _ in range(int(rng.integers(2, 4)))]
    cur = render_strokes(S); best = score(cur, t)
    for it in range(120):
        C = [list(s) for s in S]; m = rng.random()
        if m < 0.7:
            s = C[rng.integers(len(C))]; k = rng.integers(3)
            s[k] = (float(np.clip(s[k][0] + rng.normal(0, 4), x0, x1)), float(np.clip(s[k][1] + rng.normal(0, 4), ty, by)))
        elif m < 0.85 and len(C) < 5:
            C.append([(rng.uniform(x0, x1), rng.uniform(ty, by)) for _ in range(3)] + [int(rng.integers(1, 4))])
        elif len(C) > 1:
            C.pop(rng.integers(len(C)))
        g = render_strokes(C); sc = score(g, t)
        if sc >= best:
            S, best, cur = C, sc, g
    X.append(cur); y.append(t)
    if i % 250 == 0:
        print(part, i, flush=True)
np.savez_compressed(out, X=np.packbits(np.stack(X), axis=-1), y=np.array(y))
print('saved', out)
