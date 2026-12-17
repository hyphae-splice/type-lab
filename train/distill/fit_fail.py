"""Fit the seed-failure predictor (logistic regression) and choose its cut-off.

Rescue abandons an attempt three generations in when the predicted chance of failure is above 0.85.
This reports how many failing attempts that catches, how many good ones it would wrongly drop, and the
share of growth steps saved.      python3 fit_fail.py     # reads fail.npz, writes ../fail_model.json
"""
import json
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

d = np.load('fail.npz'); F, Y, Gn = d['F'], d['Y'], d['G']
rng = np.random.default_rng(0); idx = rng.permutation(len(Y)); cut = int(0.8 * len(Y))
tr, te = idx[:cut], idx[cut:]
m = LogisticRegression(C=1.0, max_iter=2000).fit(F[tr], Y[tr])
p = m.predict_proba(F[te])[:, 1]
print('attempts', len(Y), 'fail rate %.1f%%' % (100 * Y.mean()), 'held-out AUC %.3f' % roc_auc_score(Y[te], p))
for th in (0.7, 0.8, 0.85, 0.9, 0.95):
    drop = p > th
    caught = (drop & (Y[te] == 1)).sum() / max(1, (Y[te] == 1).sum())
    wrong = (drop & (Y[te] == 0)).sum() / max(1, (Y[te] == 0).sum())
    steps = Gn[te].astype(float); saved = ((steps - 3).clip(0) * drop).sum() / max(1, steps.sum())
    print(f'cut-off {th}: abandons {caught:.0%} of failing attempts, wrongly drops {wrong:.1%} of good ones, saves {saved:.0%} of steps')
m = LogisticRegression(C=1.0, max_iter=2000).fit(F, Y)
json.dump({'w': [round(float(v), 5) for v in m.coef_[0]], 'b': round(float(m.intercept_[0]), 5)}, open('../fail_model.json', 'w'))
print('saved ../fail_model.json')
