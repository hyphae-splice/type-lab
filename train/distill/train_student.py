"""Train the custom reader: a small CNN distilled from Tesseract and PaddleOCR.

Input: ink density on a 32 x 40 grid. Two heads:
  - reading: 63 classes (62 letters and digits + 'not a letter'), trained on a blend of the intended
    letter and both OCR teachers' soft readings (knowledge distillation);
  - score: for each of the 62 characters, the margin by which the two teachers together would read the
    glyph as that character (the whole legibility score in one forward pass).

    python3 train_student.py        # reads teach.npz, writes student.pt and student.json
"""
import base64, json, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as Fn
from common import NC, GARB, GROUP, grouped_margin

torch.set_num_threads(2)
torch.manual_seed(0)


class Student(nn.Module):
    def __init__(s):
        super().__init__()
        s.c1 = nn.Conv2d(1, 8, 3, padding=1); s.c2 = nn.Conv2d(8, 16, 3, padding=1); s.c3 = nn.Conv2d(16, 32, 3, padding=1)
        s.fc = nn.Linear(32 * 5 * 4, 96); s.cls = nn.Linear(96, NC + 1); s.score = nn.Linear(96, NC)
    def forward(s, x):
        x = Fn.max_pool2d(Fn.relu(s.c1(x)), 2)
        x = Fn.max_pool2d(Fn.relu(s.c2(x)), 2)
        x = Fn.max_pool2d(Fn.relu(s.c3(x)), 2)
        h = Fn.relu(s.fc(x.flatten(1)))
        return s.cls(h), torch.tanh(s.score(h))


def targets(d):
    y, kind, tess, pad = d['y'], d['kind'], d['tess'], d['paddle']
    n = len(y)
    rng = np.random.default_rng(1)
    onehot = np.zeros((n, NC + 1), np.float32)
    true = np.where((kind == 0) | (kind == 1) | (kind == 2) | (kind == 3) | (kind == 4), GARB, y)   # synthetic: the teachers decide
    onehot[np.arange(n), true] = 1
    w_true = np.where(kind == 0, 0.5, np.where(kind == 20, 0.15, np.where(kind >= 10, 0.25, 0.2))).astype(np.float32)[:, None]
    cls = w_true * onehot + (1 - w_true) * 0.5 * (tess + pad)
    tgt = np.where(y == GARB, rng.integers(0, NC, n), y)          # junk is scored against a random letter
    score = 0.5 * (grouped_margin(tess, tgt) + grouped_margin(pad, tgt))
    return cls.astype(np.float32), tgt, score.astype(np.float32)


def evaluate(model, X, d, idx, cls, tgt, score):
    model.eval()
    with torch.no_grad():
        lo, sc = [], []
        for i in range(0, len(idx), 2048):
            a, b = model(torch.from_numpy(X[idx[i:i + 2048]]))
            lo.append(a.numpy()); sc.append(b.numpy())
    lo = np.concatenate(lo); sc = np.concatenate(sc)
    p = np.exp(lo - lo.max(1, keepdims=True)); p /= p.sum(1, keepdims=True)
    ens = 0.5 * (d['tess'][idx] + d['paddle'][idx])
    g = lambda q: GROUP[q.argmax(1)]
    agree = (g(p) == g(ens)).mean()
    pred = sc[np.arange(len(idx)), tgt[idx]]
    corr = np.corrcoef(pred, score[idx])[0, 1]
    mae = np.abs(pred - score[idx]).mean()
    return agree, corr, mae, p, pred


if __name__ == '__main__':
    d = dict(np.load('teach.npz'))
    X = d['D'].astype(np.float32)[:, None]
    cls, tgt, score = targets(d)
    tr = np.where(~d['val'])[0]; va = np.where(d['val'])[0]
    print('train', len(tr), 'held out', len(va), flush=True)
    model = Student()
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    E = 22
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=E * (len(tr) // 256 + 1))
    Xt, Ct, Tt, St = torch.from_numpy(X), torch.from_numpy(cls), torch.from_numpy(tgt), torch.from_numpy(score)
    for ep in range(E):
        model.train(); perm = np.random.permutation(tr); t0 = time.time(); tot = 0
        for i in range(0, len(perm), 256):
            b = torch.from_numpy(perm[i:i + 256])
            x = Xt[b]
            sh = np.random.randint(-1, 2, 2)                      # small shifts
            x = torch.roll(x, shifts=(int(sh[0]), int(sh[1])), dims=(2, 3))
            lo, sc = model(x)
            loss = Fn.kl_div(Fn.log_softmax(lo, 1), Ct[b], reduction='batchmean') + 2 * Fn.mse_loss(sc[torch.arange(len(b)), Tt[b]], St[b])
            opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot += loss.item() * len(b)
        if ep % 3 == 2 or ep == E - 1:
            ag, co, mae, _, _ = evaluate(model, X, d, va, cls, tgt, score)
            print(f'epoch {ep + 1}: loss {tot / len(tr):.3f}  held-out: agrees with OCR consensus {ag:.1%}, score r={co:.3f}, MAE {mae:.3f}  ({time.time() - t0:.0f}s/epoch)', flush=True)
    torch.save(model.state_dict(), 'student.pt')

    # int8 export: one scale per output channel / row; biases float32
    blobs, meta = [], []
    for name in ['c1', 'c2', 'c3', 'fc', 'cls', 'score']:
        L = getattr(model, name); w = L.weight.detach().numpy().astype(np.float32); b = L.bias.detach().numpy().astype(np.float32)
        flat = w.reshape(w.shape[0], -1)
        sc = np.maximum(np.abs(flat).max(1), 1e-8) / 127
        q = np.clip(np.round(flat / sc[:, None]), -127, 127).astype(np.int8)
        blobs += [q.tobytes(), sc.astype(np.float32).tobytes(), b.tobytes()]
        meta.append([name, list(w.shape)])
    raw = b''.join(blobs)
    json.dump({'meta': meta, 'b64': base64.b64encode(raw).decode()}, open('student.json', 'w'))
    print('exported', len(raw) // 1024, 'KB of weights')
