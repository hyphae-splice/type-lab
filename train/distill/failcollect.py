"""Collect growth attempts for the seed-failure predictor: each attempt's state three generations in,
and whether it ended misread, below the floor or held early.

    python3 failcollect.py [--runs N]      # writes fail.npz
"""
import asyncio, base64, json, os, random, subprocess, sys, time
from pathlib import Path
import numpy as np
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).parent))
from harvest import settings, SET_JS, MODELS

ROOT = Path(__file__).resolve().parents[2]
PORT = 8791


async def main(runs):
    fonts = [f for f in json.load(open(ROOT / 'train/fonts.json')) if 'chorus' not in f and '_jp' not in f]
    rng = random.Random(17); rng.shuffle(fonts)
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1); rows = []
    try:
        async with async_playwright() as p:
            kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
            b = await p.chromium.launch(args=['--no-sandbox'], **kw)
            page = await (await b.new_context()).new_page()
            await page.add_init_script('window.__ATL_LOG=[]')
            await page.goto(f'http://127.0.0.1:{PORT}/index.html')
            await page.evaluate("const s=document.getElementById('speed');s.value=31;s.dispatchEvent(new Event('input'))")
            await page.wait_for_function('AutomataType.state().finished', timeout=300000)
            t0 = time.time()
            for i in range(runs):
                model, v = settings(rng)
                v.update(floor=str(rng.choice([40, 50, 60, 70])), rescue=str(rng.choice([2, 3, 4])), gridSel=rng.choice(['32', '64', '64']))
                try:
                    if rng.random() < 0.6:
                        buf = base64.b64encode(open(fonts[i % len(fonts)], 'rb').read()).decode()
                        await page.evaluate("async b=>{const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0));await AutomataType.loadUpload(u.buffer,'t')}", buf)
                    await page.evaluate('window.__ATL_LOG.length=0')
                    await page.evaluate(SET_JS, [model, v, MODELS[model]])
                    await page.wait_for_timeout(500)
                    await page.wait_for_function('AutomataType.state().finished', timeout=300000)
                    rows += await page.evaluate('window.__ATL_LOG.splice(0)')
                except Exception as e:
                    print('skip', str(e)[:80], flush=True)
                    await page.reload(); await page.wait_for_function('AutomataType.state().finished', timeout=300000)
                if i % 5 == 0:
                    print(f'{i + 1}/{runs} {model} rows {len(rows)} {time.time() - t0:.0f}s', flush=True)
            await b.close()
    finally:
        srv.terminate()
    F = np.array([r[0] for r in rows], np.float32); Y = np.array([r[1] for r in rows]); Gn = np.array([r[2] for r in rows])
    np.savez('fail.npz', F=F, Y=Y, G=Gn)
    print('saved', F.shape, 'fail rate', Y.mean())

if __name__ == '__main__':
    a = sys.argv
    asyncio.run(main(int(a[a.index('--runs') + 1]) if '--runs' in a else 50))
