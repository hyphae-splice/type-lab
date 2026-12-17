"""PaddleOCR PP-OCRv4 recogniser (ONNX) as a teacher: a probability vector over the 62 letters and digits."""
import numpy as np, onnxruntime as ort
from PIL import Image
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
class Reader:
    def __init__(self, model, keys):
        k = [l.rstrip('\n') for l in open(keys, encoding='utf-8')]
        vocab = ['<blank>'] + k + [' ']
        self.allowed = np.array([vocab.index(c) for c in CHARS])
        so = ort.SessionOptions(); so.intra_op_num_threads = 1
        self.s = ort.InferenceSession(model, so, providers=['CPUExecutionProvider']); self.inp = self.s.get_inputs()[0].name
    def image(self, grid):
        h, w = grid.shape
        a = ((1 - grid) * 255).astype(np.uint8)
        sc = 120 / h
        im = Image.fromarray(a).resize((max(8, round(w * sc)), 120), Image.LANCZOS)
        pad = Image.new('L', (im.width + 36, im.height + 36), 255); pad.paste(im, (18, 18))
        nw = max(48, int(round(pad.width * 48 / pad.height)))
        x = np.asarray(pad.resize((nw, 48), Image.BILINEAR), dtype=np.float32) / 255
        x = (x - 0.5) / 0.5
        return np.repeat(x[None], 3, 0)
    def read_batch(self, grids):
        xs = [self.image(g) for g in grids]
        wmax = max(x.shape[2] for x in xs)
        b = np.ones((len(xs), 3, 48, wmax), np.float32)
        for i, x in enumerate(xs): b[i, :, :, :x.shape[2]] = x
        out = self.s.run(None, {self.inp: b})[0]          # N x T x C, softmax
        sub = out[:, :, self.allowed].max(axis=1)         # best frame per class
        p = np.zeros((len(xs), len(CHARS) + 1), np.float32)
        s = sub.sum(1, keepdims=True)
        p[:, :-1] = np.where(s > 1, sub / s, sub)
        p[:, -1] = np.clip(1 - p[:, :-1].sum(1), 0, 1)
        return p
