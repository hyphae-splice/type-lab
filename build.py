"""Assemble index.html from src/ and the trained data in train/.

    python3 build.py            # writes index.html next to this file

The page is one self-contained HTML file: styles, markup, the bundled skeleton fonts
(train/seed_fonts.json), the neural reader's int8 weights (train/model.json) and the script.
Tesseract is loaded on demand from vendor/tesseract/ (or a CDN when that folder is absent).
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC, TRAIN = ROOT / 'src', ROOT / 'train'


def build(out=ROOT / 'index.html'):
    model = json.loads((TRAIN / 'model.json').read_text())
    seeds = json.loads((TRAIN / 'seed_fonts.json').read_text())
    css = (SRC / 'base.css').read_text() + (SRC / 'extra.css').read_text()
    body = (SRC / 'body.html').read_text()
    js = (SRC / 'app.js').read_text()
    head = '''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Automata Type Lab</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Martian+Mono:wght@400;600;700&display=swap" rel="stylesheet">
<style>''' + css + '''</style>
</head>
<body>
'''
    seed_js = 'const SEED_FONTS=' + json.dumps({k: {'b64': v['b64'], 'source': v['source'], 'licence': v['licence']} for k, v in seeds.items()}) + ';\n'
    cr = TRAIN / 'custom_reader.json'
    if cr.exists():
        c = json.loads(cr.read_text())
        seed_js += 'const CR_META=' + json.dumps(c['meta']) + ',CR_B64="' + c['b64'] + '";\n'
    nca = TRAIN / 'nca.json'
    if nca.exists():
        c = json.loads(nca.read_text())
        seed_js += 'const NCA_C=%d,NCA_HID=%d,NCA_B64="%s";\n' % (c['C'], c['HID'], c['b64'])
    fm = TRAIN / 'fail_model.json'
    if fm.exists():
        c = json.loads(fm.read_text())
        seed_js += 'const FAIL_W=' + json.dumps(c['w']) + ',FAIL_B=' + json.dumps(c['b']) + ';\n'
    model_js = seed_js + 'const NN_META=' + json.dumps(model['meta']) + ',NN_SCALE=' + str(model['scale']) + ',NN_B64="' + model['b64'] + '";\n'
    out.write_text(head + body + '<script>\n' + model_js + js + '</script>\n</body>\n</html>\n')
    return out


if __name__ == '__main__':
    p = build()
    print('wrote', p, p.stat().st_size, 'bytes')
