"""Train the neural growth automaton (a neural cellular automaton distilled from the growth loop).

Every cell holds 10 numbers; channel 0 is ink. Each step a cell looks at itself, its neighbours (Sobel
gradients) and the skeleton seed, and a tiny network decides how to change. It is trained to grow, from
the seed, the overall shape Lenia grew for that letter (shape loss on blurred ink), with crisp ink
(a penalty on grey), while the frozen custom reader must read the result as the intended letter. So
it learns to grow legibly with no accept/reject loop.

    python3 nca.py      # reads harvest.npz and student.pt, writes nca.json
"""
import base64, json, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as Fn
from train_student import Student

torch.set_num_threads(2); torch.manual_seed(0)
C, HID = 10, 24


def ink_of(x):
    """Visible ink: a steep sigmoid of channel 0, so 0.5 is the ink threshold."""
    return torch.sigmoid(6 * (x[:, :1] - 0.5))


class NCA(nn.Module):
    def __init__(s):
        super().__init__()
        s.w1 = nn.Conv2d((C + 1) * 3, HID, 1); s.w2 = nn.Conv2d(HID, C, 1)
        nn.init.zeros_(s.w2.weight); nn.init.zeros_(s.w2.bias)
        sx = torch.tensor([[-1., 0, 1], [-2, 0, 2], [-1, 0, 1]]) / 8
        k = torch.stack([torch.tensor([[0., 0, 0], [0, 1, 0], [0, 0, 0]]), sx, sx.T])          # identity, d/dx, d/dy
        s.register_buffer('k', k.repeat(C + 1, 1, 1)[:, None])
    def step(s, x, seed, fire=0.5):
        inp = torch.cat([x, seed], 1)
        p = Fn.conv2d(inp, s.k, padding=1, groups=C + 1)
        dx = s.w2(Fn.relu(s.w1(p)))
        if fire < 1:
            dx = dx * (torch.rand_like(x[:, :1]) < fire).float()
        # only cells next to ink (or the seed) may change, so growth spreads from the skeleton outwards
        alive = (Fn.max_pool2d(torch.maximum(ink_of(x), seed), 3, 1, 1) > 0.1).float()
        x = x + dx * alive
        # ink state is left free (a clamp at 0 and 1 would block gradients at exactly the values cells start with)
        x = torch.clamp(x, -3, 3)
        return x
    def grow(s, seed, steps, fire=0.5):
        x = torch.zeros(seed.shape[0], C, seed.shape[2], seed.shape[3]); x[:, :1] = seed
        for _ in range(steps):
            x = s.step(x, seed, fire)
        return x


if __name__ == '__main__':
    h = np.load('harvest.npz')
    X = np.unpackbits(h['X64'], axis=-1, count=64); y = h['y64']; st = h['stage64']; md = h['model64']
    sel = np.where((md == 'lenia') & (st == 4))[0]
    seeds = X[sel - 4].astype(np.float32); targets = X[sel].astype(np.float32); labels = y[sel]
    print('pairs', len(sel), flush=True)
    stu = Student(); stu.load_state_dict(torch.load('student.pt')); stu.eval()
    for q in stu.parameters(): q.requires_grad_(False)
    nca = NCA(); opt = torch.optim.Adam(nca.parameters(), 2e-3)
    S = torch.from_numpy(seeds)[:, None]; T = torch.from_numpy(targets)[:, None]; L = torch.from_numpy(labels).long()
    t0 = time.time(); ITER = 2200
    for it in range(ITER):
        b = torch.randint(0, len(sel), (4,))
        steps = int(np.random.randint(22, 34))
        x = nca.grow(S[b], steps)
        ink = ink_of(x)
        shape = Fn.mse_loss(Fn.avg_pool2d(ink, 4), Fn.avg_pool2d(T[b], 4)) * 10 + Fn.mse_loss(Fn.avg_pool2d(ink, 2), Fn.avg_pool2d(T[b], 2)) * 10
        amount = ((ink.mean((1, 2, 3)) - T[b].mean((1, 2, 3))) ** 2).mean() * 200
        crisp = (ink * (1 - ink)).mean()
        lo, sc = stu(Fn.avg_pool2d(ink, 2))
        read = Fn.cross_entropy(lo, L[b]) * 0.08 + (1 - sc[torch.arange(4), L[b]]).mean() * 0.15
        loss = shape + amount + 0.3 * crisp + read
        opt.zero_grad(); loss.backward()
        for q in nca.parameters(): q.grad = q.grad / (q.grad.norm() + 1e-8)
        opt.step()
        if it == 1500:
            for g in opt.param_groups: g['lr'] = 5e-4
        if it % 100 == 0 or it == ITER - 1:
            with torch.no_grad():
                acc = (lo.argmax(1) == L[b]).float().mean().item()
            print(f'iter {it}: ink {ink.mean().item():.3f} vs target {T[b].mean().item():.3f}  shape {shape.item():.4f} crisp {crisp.item():.3f} read {read.item():.3f} reads {acc:.0%}  {time.time() - t0:.0f}s', flush=True)
    torch.save(nca.state_dict(), 'nca.pt')
    w1 = nca.w1.weight.detach().numpy().reshape(HID, -1).astype(np.float32); b1 = nca.w1.bias.detach().numpy().astype(np.float32)
    w2 = nca.w2.weight.detach().numpy().reshape(C, -1).astype(np.float32); b2 = nca.w2.bias.detach().numpy().astype(np.float32)
    raw = w1.tobytes() + b1.tobytes() + w2.tobytes() + b2.tobytes()
    json.dump({'C': C, 'HID': HID, 'b64': base64.b64encode(raw).decode()}, open('nca.json', 'w'))
    print('exported', len(raw), 'bytes')
