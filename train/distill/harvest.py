"""Harvest grown glyphs from the page itself, so training data matches what the readers see.

Each training font is loaded into the page as an uploaded skeleton and grown with a random automaton
and random settings, at the page's real grid sizes. Every letter is kept at its five growth stages
(skeleton to fully grown), which gives clean, half-grown and overgrown examples.

    python3 harvest.py [--fonts N] [--out harvest.npz]

Needs Chrome (CHROME=/path) and the page built at ../../index.html. Writes grids grouped by grid width.
"""
import asyncio, base64, json, os, random, subprocess, sys, time
from pathlib import Path
import numpy as np
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
PORT = 8790
MODELS = {'lenia': 'Lenia', 'life': 'Life-like', 'conway': "Conway's Life", 'rd': 'Reaction–diffusion', 'bulbs': 'Bulbs'}


def settings(rng):
    model = rng.choices(list(MODELS), weights=[35, 22, 12, 16, 15])[0]
    grid = rng.choices(['64', '32', '96'], weights=[70, 15, 15])[0]
    if model == 'rd' and grid == '96':
        grid = '64'
    v = {'gridSel': grid, 'seedType': rng.choices(['Centreline', 'Outline', 'Stripes', 'Points', 'Solid'], weights=[50, 20, 10, 10, 10])[0],
         'floor': str(rng.choice([10, 20, 30, 45, 60])), 'rescue': '0', 'variants': '1', 'chaos': str(rng.choice([0, 10, 25, 40])),
         'contrast': str(rng.choice([0, 0, 30, 60])), 'stress': str(rng.randint(0, 180)), 'seed': str(rng.randint(1, 99999)),
         'weight': str(rng.choice([1, 1, 2, 3]))}
    if model == 'lenia':
        v.update(lR=str(rng.randint(3, 7)), lMu=str(rng.randint(12, 30)), lSig=str(rng.randint(2, 6)), band=str(rng.randint(3, 12)), gens=str(rng.randint(12, 36)))
    elif model == 'rd':
        f, k = rng.choice([(55, 62), (37, 65), (29, 57), (35, 65), (78, 61), (42, 59)])
        v.update(rF=str(f), rK=str(k), band=str(rng.randint(8, 16)), gens=str(rng.randint(12, 24)))
    elif model == 'bulbs':
        v.update(bSize=str(rng.choice([15, 20, 25, 30])), bVar=str(rng.randint(0, 40)), bGap=str(rng.randint(0, 20)), band=str(rng.randint(2, 6)), gens=str(rng.randint(3, 8)))
    else:
        v.update(birth=str(rng.randint(30, 100)), decay=str(rng.randint(0, 40)), band=str(rng.randint(3, 10)), gens=str(rng.randint(6, 24)))
    return model, v


SET_JS = """([model,v,label])=>{const b=[...document.querySelectorAll('#model button')].find(x=>x.textContent===label);if(b)b.click();
  for(const [id,val] of Object.entries(v)){const e=document.getElementById(id);if(!e)continue;e.value=val;}
  if(model==='life'){const p=[...document.querySelectorAll('#presets button')];if(p.length)p[Math.floor(Math.random()*p.length)].click();}
  document.getElementById('gridSel').dispatchEvent(new Event('input',{bubbles:true}));}"""
GET_JS = """(chars)=>{const s=AutomataType.state();const out=[];
  s.G.forEach((g,ci)=>{if(!chars.includes(g.ch))return;const fr=AutomataType.frames(ci);if(!fr)return;
    const pack=a=>{const u=new Uint8Array((a.length+7)>>3);a.forEach((v,i)=>{if(v)u[i>>3]|=1<<(i&7)});let s='';for(const c of u)s+=String.fromCharCode(c);return btoa(s)};
    out.push([g.ch,fr.map(pack)]);});return {W:s.W,H:s.H,glyphs:out};}"""


async def main(nfonts, outp):
    fonts = [f for f in json.load(open(ROOT / 'train/fonts.json')) if 'chorus' not in f and '_jp' not in f]
    val = set(json.load(open(ROOT / 'train/val_fonts.json')))
    rng = random.Random(5)
    rng.shuffle(fonts)
    fonts = fonts[:nfonts]
    data = {}
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
            b = await p.chromium.launch(args=['--no-sandbox'], **kw)
            page = await (await b.new_context()).new_page()
            await page.goto(f'http://127.0.0.1:{PORT}/index.html')
            await page.evaluate("const s=document.getElementById('speed');s.value=31;s.dispatchEvent(new Event('input'))")
            await page.wait_for_function('AutomataType.state().finished', timeout=300000)
            t0 = time.time()
            for i, path in enumerate(fonts):
                model, v = settings(rng)
                try:
                    buf = base64.b64encode(open(path, 'rb').read()).decode()
                    await page.evaluate("async b=>{const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0));await AutomataType.loadUpload(u.buffer,'train')}", buf)
                    await page.evaluate(SET_JS, [model, v, MODELS[model]])
                    await page.wait_for_timeout(500)
                    await page.wait_for_function('AutomataType.state().finished', timeout=240000)
                    r = await page.evaluate(GET_JS, CHARS)
                except Exception as e:
                    print('skip', path, str(e)[:80], flush=True)
                    await page.reload(); await page.wait_for_function('AutomataType.state().finished', timeout=300000)
                    continue
                Wd, Hd = r['W'], r['H']
                d = data.setdefault(Wd, {'X': [], 'y': [], 'stage': [], 'font': [], 'model': []})
                nb = Wd * Hd
                for ch, frames in r['glyphs']:
                    for j, fb in enumerate(frames):
                        bits = np.unpackbits(np.frombuffer(base64.b64decode(fb), np.uint8), bitorder='little')[:nb]
                        d['X'].append(bits.reshape(Hd, Wd)); d['y'].append(CHARS.index(ch)); d['stage'].append(j)
                        d['font'].append(path); d['model'].append(model)
                if i % 5 == 0:
                    print(f'{i + 1}/{len(fonts)} {model} W{Wd} {len(r["glyphs"])} glyphs, {time.time() - t0:.0f}s', flush=True)
            await b.close()
    finally:
        srv.terminate()
    out = {}
    for Wd, d in data.items():
        out[f'X{Wd}'] = np.packbits(np.stack(d['X']).astype(np.uint8), axis=-1)
        out[f'y{Wd}'] = np.array(d['y']); out[f'stage{Wd}'] = np.array(d['stage'])
        out[f'val{Wd}'] = np.array([f in val for f in d['font']]); out[f'model{Wd}'] = np.array(d['model'])
    np.savez_compressed(outp, **out)
    print('saved', outp, {k: v.shape for k, v in out.items() if k.startswith('X')})


if __name__ == '__main__':
    a = sys.argv
    n = int(a[a.index('--fonts') + 1]) if '--fonts' in a else 10000
    o = a[a.index('--out') + 1] if '--out' in a else 'harvest.npz'
    asyncio.run(main(n, o))
