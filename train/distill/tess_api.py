"""Native Tesseract through its C API (libtesseract), for fast teacher labelling."""
import ctypes, ctypes.util, os, numpy as np
from PIL import Image
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
_lib = ctypes.CDLL(ctypes.util.find_library('tesseract') or 'libtesseract.so.5')
V, P, I, F, S = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int, ctypes.c_float, ctypes.c_char_p
def _sig(name, res, *args):
    f = getattr(_lib, name); f.restype = res; f.argtypes = list(args); return f
Create = _sig('TessBaseAPICreate', V)
Init3 = _sig('TessBaseAPIInit3', I, V, P, P)
SetPSM = _sig('TessBaseAPISetPageSegMode', None, V, I)
SetVar = _sig('TessBaseAPISetVariable', I, V, P, P)
SetImage = _sig('TessBaseAPISetImage', None, V, ctypes.c_void_p, I, I, I, I)
Recognize = _sig('TessBaseAPIRecognize', I, V, V)
GetIter = _sig('TessBaseAPIGetIterator', V, V)
ResNext = _sig('TessResultIteratorNext', I, V, I)
ResText = _sig('TessResultIteratorGetUTF8Text', ctypes.POINTER(ctypes.c_char), V, I)
ResConf = _sig('TessResultIteratorConfidence', F, V, I)
ChoiceIt = _sig('TessResultIteratorGetChoiceIterator', V, V)
ChNext = _sig('TessChoiceIteratorNext', I, V)
ChText = _sig('TessChoiceIteratorGetUTF8Text', P, V)
ChConf = _sig('TessChoiceIteratorConfidence', F, V)
ChDel = _sig('TessChoiceIteratorDelete', None, V)
ResDel = _sig('TessResultIteratorDelete', None, V)
DelText = _sig('TessDeleteText', None, ctypes.POINTER(ctypes.c_char))
Clear = _sig('TessBaseAPIClear', None, V)
RIL_SYMBOL = 4

class Reader:
    def __init__(self, psm=10):
        self.api = Create()
        dp = os.environ.get('TESSDATA_PREFIX')
        if Init3(self.api, dp.encode() if dp else None, b'eng') != 0:
            raise RuntimeError('Tesseract init failed')
        SetPSM(self.api, psm)
        SetVar(self.api, b'tessedit_char_whitelist', CHARS.encode())
        SetVar(self.api, b'lstm_choice_mode', b'2')
    def image(self, grid):
        """grid: HxW uint8 (1 = ink). Drawn like the page: 120 px tall, 18 px margin, smooth scaling."""
        h, w = grid.shape
        a = ((1 - grid) * 255).astype(np.uint8)
        im = Image.fromarray(a)
        sc = 120 / h
        im = im.resize((max(8, round(w * sc)), 120), Image.LANCZOS)
        pad = Image.new('L', (im.width + 36, im.height + 36), 255); pad.paste(im, (18, 18))
        return np.ascontiguousarray(np.asarray(pad, dtype=np.uint8))
    def read(self, grid):
        """Returns a probability vector over CHARS (+1 'nothing' slot) from Tesseract's ranked choices."""
        img = self.image(grid)
        SetImage(self.api, img.ctypes.data, img.shape[1], img.shape[0], 1, img.shape[1])
        p = np.zeros(len(CHARS) + 1, np.float32)
        if Recognize(self.api, None) != 0:
            p[-1] = 1; return p
        it = GetIter(self.api)
        if it:
            # asking for alternatives where nothing was recognised trips an assertion in libtesseract
            txt = ResText(it, RIL_SYMBOL)
            ci = None
            if txt:
                DelText(txt)
                ci = ChoiceIt(it)
            if ci:
                while True:
                    t = ChText(ci)
                    if t:
                        c = t.decode('utf-8', 'ignore')[:1]
                        if c in CHARS:
                            p[CHARS.index(c)] = max(p[CHARS.index(c)], max(0.0, ChConf(ci)) / 100)
                    if not ChNext(ci): break
                ChDel(ci)
            ResDel(it)
        Clear(self.api)
        s = p[:-1].sum()
        if s > 1: p[:-1] /= s
        p[-1] = max(0.0, 1 - p[:-1].sum())
        return p
