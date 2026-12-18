"""Compare the readers on held-out fonts: original neural reader, Tesseract, PaddleOCR and the custom reader.

Tests:
  - letters both OCR teachers read (clearly legible growth): how many each reader reads correctly
  - letters at every growth stage: how often each reader agrees with the intended letter
  - junk and reader-fooling shapes: how often each reader is fooled into reading the target letter
  - in-context views (a letter with neighbours' ink): agreement with the teachers' consensus

    python3 evaluate.py        # needs teach.npz and student.pt
"""
import numpy as np, torch
from common import GROUP, NC, GARB
from train_student import Student

d = dict(np.load('teach.npz'))
va = d['val']; y = d['y']; kind = d['kind']
m = Student(); m.load_state_dict(torch.load('student.pt')); m.eval()
X = torch.from_numpy(d['D'][va].astype(np.float32)[:, None])
with torch.no_grad():
    lo = np.concatenate([m(X[i:i + 4096])[0].numpy() for i in range(0, len(X), 4096)])
cust = np.exp(lo - lo.max(1, keepdims=True)); cust /= cust.sum(1, keepdims=True)
R = {'original neural': d['mlp'][va], 'Tesseract': d['tess'][va], 'PaddleOCR': d['paddle'][va], 'custom': cust}
yv, kv = y[va], kind[va]
top = {k: GROUP[v.argmax(1)] for k, v in R.items()}
right = {k: t == GROUP[np.minimum(yv, NC)] for k, t in top.items()}
both = right['Tesseract'] & right['PaddleOCR']
cons = GROUP[(0.5 * (R['Tesseract'] + R['PaddleOCR'])).argmax(1)]
sets = {
    'legible growth (both OCR read it)': (kv >= 10) & (kv < 20) & both,
    'all growth stages': (kv >= 10) & (kv < 20),
    'random scribbles': kv == 1,
    'fooling shapes (pixels)': kv == 2,
    'fooling shapes (strokes)': kv == 3,
    'mined hard negatives': kv == 4,
}
print(f"{'':38s}" + ''.join(f'{k:>17s}' for k in R))
for name, s in sets.items():
    if name.startswith('fooling') or name.startswith('random') or name.startswith('mined'):
        row = [f'{(right[k][s]).mean():16.1%}' for k in R]
        print(f'{name + " — read as target":38s}' + ' '.join(row) + f'   (n={s.sum()})')
    else:
        print(f'{name:38s}' + ' '.join(f'{right[k][s].mean():16.1%}' for k in R) + f'   (n={s.sum()})')
s = kv == 20
print(f'{"in context — agrees with OCR consensus":38s}' + ' '.join(f'{(top[k][s] == cons[s]).mean():16.1%}' for k in R) + f'   (n={s.sum()})')
s = kv >= 10
print(f'{"growth — agrees with OCR consensus":38s}' + ' '.join(f'{(top[k][s] == cons[s]).mean():16.1%}' for k in R) + f'   (n={s.sum()})')
f = (kv == 2) | (kv == 3)
print('\nfooling shapes the teachers reject (neither reads the target):', (~right['Tesseract'][f] & ~right['PaddleOCR'][f]).mean().round(3))
print('  of those, read as the target by: original %.1f%%, custom %.1f%%' % tuple(100 * right[k][f & ~right['Tesseract'] & ~right['PaddleOCR']].mean() for k in ['original neural', 'custom']))
m4 = (kv == 4) & ~right['Tesseract'] & ~right['PaddleOCR']
print('mined hard negatives the teachers reject, still read as the target by custom: %.1f%% (n=%d)' % (100 * right['custom'][m4].mean(), m4.sum()))
