"""End-to-end checks for index.html in headless Chrome.

    pip install playwright fonttools && python3 -m playwright install chromium
    python3 build.py && python3 tests/test_page.py

Set CHROME=/path/to/chrome to use an installed browser instead of Playwright's Chromium.
The page is served over a local HTTP server, because Tesseract's web workers do not run from file:// URLs.
"""
import asyncio, base64, io, json, os, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ.get('PORT', '8765'))
URL = f'http://127.0.0.1:{PORT}/index.html'
B64 = "(u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)})"
failures = []


def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f' ({detail})' if detail else ''))
    if not ok:
        failures.append(name)


async def new_page(browser):
    page = await (await browser.new_context(viewport={'width': 1280, 'height': 1000})).new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    await page.goto(URL)
    await page.evaluate("const s=document.getElementById('speed');s.value=31;s.dispatchEvent(new Event('input'))")
    return page


async def main():
    async with async_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        browser = await p.chromium.launch(args=['--no-sandbox'], **kw)
        page = await new_page(browser)

        t = time.time()
        await page.wait_for_function('AutomataType.state().finished && AutomataType.state().altReady', timeout=300000)
        read = await page.evaluate("document.getElementById('tRead').textContent")
        check('default alphabet grows and every letter reads', read.strip() == '62 / 62', f'{read}, {time.time() - t:.1f} s')

        n = await page.evaluate("AutomataType.buildFont({variable:false,kern:true,licence:'ofl',family:'Test'}).length")
        check('static font builds', n > 10000, f'{n // 1024} KB')
        loaded = await page.evaluate("""async()=>{const b=AutomataType.buildFont({variable:true,alts:false,kern:true,licence:'ofl',family:'TestV',axes:{grow:true,size:true,round:false,width:true,slant:true}});
            const f=new FontFace('TV',b.buffer);await f.load();return b.length}""")
        check('variable font builds and the browser accepts it', loaded > 10000, f'{loaded // 1024} KB')

        await page.evaluate("AutomataType.setPar({pFacet:70,pRound:40})")
        fv = await page.evaluate(B64 + "(AutomataType.buildFont({variable:true,alts:false,kern:true,licence:'ofl',family:'TestF',axes:{width:true,slant:true}}))")
        try:
            from fontTools.ttLib import TTFont
            from fontTools.varLib import instancer
            f = TTFont(io.BytesIO(base64.b64decode(fv)))
            axes = [a.axisTag for a in f['fvar'].axes]
            instancer.instantiateVariableFont(f, {'ROND': 100, 'wdth': 80})
            check('faceted variable font has Round corners, Width and Slant axes', axes == ['ROND', 'wdth', 'slnt'], ','.join(axes))
        except ImportError:
            print('skip faceted variable font check (pip install fonttools)')
        await page.evaluate("AutomataType.setPar({pFacet:0,pRound:0})")

        family = await page.evaluate("AutomataType.buildFamily().then(z=>z.count)")
        check('family zip builds', family >= 6, f'{family} fonts')

        proj = await page.evaluate("JSON.stringify(AutomataType.projectData(true,true))")
        sig = "AutomataType.state().G.map(s=>s.cur.reduce((a,v,i)=>a+(v?i:0),0)).join(',')"
        before = await page.evaluate(sig)
        page2 = await new_page(browser)
        await page2.wait_for_function('AutomataType.state().finished', timeout=300000)
        await page2.evaluate(f"AutomataType.loadProject(JSON.parse({json.dumps(proj)}))")
        await page2.wait_for_function('AutomataType.state().finished && AutomataType.state().altReady', timeout=300000)
        check('a saved project reopens with the same letters', await page2.evaluate(sig) == before)

        ok = await page.evaluate('AutomataType.ensureTess()')
        st = await page.evaluate('AutomataType.tessState()')
        check('Tesseract starts from the bundled copy', ok and st['source'] == 'bundled', json.dumps(st))
        if ok:
            r = await page.evaluate("""(async()=>{const s=AutomataType.state(),C='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
                const gs=s.G.filter(g=>C.includes(g.ch));const out=await Promise.all(gs.map(g=>AutomataType.readTess(g.cur,g.ci)));return [out.filter(o=>o.correct).length,gs.length]})()""")
            check('Tesseract reads most grown letters', r[0] >= 0.75 * r[1], f'{r[0]} / {r[1]}')

        st = await page.evaluate('AutomataType.paddleState()')
        ok = await page.evaluate('AutomataType.ensurePaddle()')
        st = await page.evaluate('AutomataType.paddleState()')
        check('PaddleOCR starts from the bundled copy', ok and st['source'] == 'bundled', json.dumps(st))
        if ok:
            r = await page.evaluate("""(async()=>{const s=AutomataType.state(),C='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
                const gs=s.G.filter(g=>C.includes(g.ch));let n=0;for(const g of gs)if((await AutomataType.readPaddle(g.cur,g.ci)).correct)n++;return [n,gs.length]})()""")
            check('PaddleOCR reads most grown letters', r[0] >= 0.7 * r[1], f'{r[0]} / {r[1]}')

        cr = await page.evaluate("(()=>{const s=AutomataType.state(),r=AutomataType.customReader(s.G[0].cur);return r&&r.probs.indexOf(Math.max(...r.probs))})()")
        check('custom reader is built in and reads A', cr == 0)
        detail = await page.evaluate("AutomataType.state().G[0].res.detail")
        check('custom reader judges growth', 'custom' in detail, detail)

        for mode in ('wild', 'mutate'):
            await page.evaluate(f"const e=document.getElementById('skelSource');e.value='{mode}';document.getElementById('wEffort').value=150;e.dispatchEvent(new Event('input',{{bubbles:true}}))")
            await page.evaluate("AutomataType.runWildSearch(['k','o'])")
            n = await page.evaluate("Object.values(AutomataType.wild.cands).reduce((a,c)=>a+c.list.length,0)")
            picker = await page.evaluate("!document.getElementById('picker').hidden")
            check(f'{mode} skeleton search finds candidates and opens the picker', n >= 2 and picker, f'{n} candidates')
            await page.click('#pickUse')
            await page.wait_for_timeout(500)
            await page.wait_for_function('AutomataType.state().finished', timeout=300000)
            used = await page.evaluate("Object.keys(AutomataType.wild.chosen).length")
            check(f'{mode} skeletons are used for growth', used >= 1, f'{used} letters')
        await page.evaluate("document.getElementById('wildReset').click()")
        await page.wait_for_timeout(500)
        await page.wait_for_function('AutomataType.state().finished && AutomataType.state().altReady', timeout=300000)

        await page.evaluate('AutomataType.pairCheck()')
        msg = await page.evaluate("document.getElementById('pairMsg').textContent")
        check('pair check reads every letter pair', '3,844' in msg, msg[:90])

        has = await page.evaluate("typeof FAIL_W!=='undefined'||document.documentElement.innerHTML.includes('FAIL_W=')")
        check('seed-failure predictor is built in', has)
        models = await page.evaluate("[...document.querySelectorAll('#model button')].map(b=>b.textContent)")
        if 'Neural growth' in models:
            await page.evaluate("[...document.querySelectorAll('#model button')].find(b=>b.textContent==='Neural growth').click()")
            await page.wait_for_timeout(500)
            await page.wait_for_function('AutomataType.state().finished', timeout=300000)
            read = await page.evaluate("document.getElementById('tRead').textContent")
            check('neural growth grows a readable alphabet', int(read.split('/')[0]) >= 55, read)

        check('no script errors', not page.errors and not page2.errors, '; '.join(page.errors + page2.errors)[:300])
        await browser.close()


if __name__ == '__main__':
    server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1)
        asyncio.run(main())
    finally:
        server.terminate()
    print('\n' + ('all checks passed' if not failures else f'{len(failures)} failed: ' + ', '.join(failures)))
    sys.exit(1 if failures else 0)
