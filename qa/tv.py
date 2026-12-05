import asyncio
from playwright.async_api import async_playwright

BASE = 'http://localhost:7777/'
results = []
def check(name, ok, detail=''):
    results.append(ok)
    print(('PASS ' if ok else 'FAIL ') + name + (('  -- ' + str(detail)[:300]) if not ok else ''), flush=True)

FOCUSED = "(() => { const e = document.querySelector('.is-focused'); return e ? (e.getAttribute('aria-label') || e.innerText || '').replace(/\\s+/g,' ').trim().slice(0,40) : null })()"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        # ── TV remote: keys only ─────────────────────────────────────
        pg = await b.new_page(viewport={'width': 1920, 'height': 1080})
        await pg.goto(BASE + '?tv')
        await pg.evaluate("localStorage.setItem('janala:settings', JSON.stringify({directoryUrl:'http://127.0.0.1:18087', onboarded:true, lang:'bn'})); localStorage.setItem('janala:dev','1')")
        await pg.reload(); await pg.wait_for_timeout(7000)
        f0 = await pg.evaluate(FOCUSED)
        check('T1 something is focused on start (hero Play)', f0 is not None and 'দেখুন' in f0, f0)
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(500)
        f1 = await pg.evaluate(FOCUSED)
        check('T2 ↓ moves into first row', f1 and f1 != f0, f1)
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(500)
        f2 = await pg.evaluate(FOCUSED)
        check('T3 → moves along the row', f2 and f2 != f1, (f1, f2))
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(1200)
        f3 = await pg.evaluate(FOCUSED)
        check('T4 ↓ jumps to next row', f3 and f3 != f2, f3)
        scroll = await pg.evaluate('window.scrollY')
        check('T5 page scrolls to keep focus visible', scroll > 100, scroll)
        inview = await pg.evaluate("(() => { const r = document.querySelector('.is-focused').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 2 && r.left >= 0 && r.right <= innerWidth + 2 })()")
        rect = await pg.evaluate("JSON.stringify(document.querySelector('.is-focused').getBoundingClientRect())")
        check('T6 focused card fully on screen', inview, rect)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(2500)
        check('T7 OK opens title page', '#/title/' in pg.url, pg.url)
        ft = await pg.evaluate(FOCUSED)
        check('T8 Play button auto-focused on title page', ft and ('দেখুন' in ft or 'চালিয়ে' in ft or 'S1' in ft), ft)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(1500)
        check('T9 Back key returns home', pg.url.rstrip('/').endswith('#') or pg.url.endswith('#/') or pg.url.endswith('?tv'), pg.url)
        # Samsung RETURN (10009) and LG BACK (461) key codes
        await pg.goto(BASE + '?tv#/live'); await pg.wait_for_timeout(1500)
        await pg.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {keyCode: 10009, bubbles: true}))"); await pg.wait_for_timeout(1000)
        check('T10 Samsung RETURN key goes back', '#/live' not in pg.url, pg.url)
        # reach side nav with ←
        await pg.goto(BASE + '?tv#/'); await pg.wait_for_timeout(2500)
        for _ in range(4):
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(250)
        fn = await pg.evaluate("(() => { const e = document.querySelector('.is-focused'); return e ? !!e.closest('nav') : false })()")
        check('T11 ← reaches the side menu', fn)
        for _ in range(6):
            await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
        check('T12 menu item opens Search with keys only', '#/search' in pg.url, pg.url)
        # play with remote
        await pg.goto(BASE + '?tv#/search'); await pg.wait_for_timeout(800)
        await pg.fill('input', 'jawan'); await pg.wait_for_timeout(600)
        await pg.locator('main button.shadow-card').first.focus()
        await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(300)
        await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(4000)
        check('T13 OK on Play starts the player', '#/play' in pg.url and await pg.evaluate("!!document.querySelector('video') && document.querySelector('video').currentTime > 0.5"), pg.url)
        t0 = await pg.evaluate("document.querySelector('video').currentTime")
        await pg.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {keyCode: 417, bubbles: true}))"); await pg.wait_for_timeout(500)
        t1 = await pg.evaluate("document.querySelector('video').currentTime")
        check('T14 remote FAST-FORWARD key seeks', t1 - t0 >= 8, (t0, t1))
        await pg.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {keyCode: 19, bubbles: true}))"); await pg.wait_for_timeout(300)
        check('T15 remote PAUSE key pauses', await pg.evaluate("document.querySelector('video').paused"))
        await pg.close()

        # ── every page × every size: no sideways scrolling, nothing cut off ─
        sizes = [(360, 740), (390, 844), (768, 1024), (1024, 768), (1366, 768), (1920, 1080), (2560, 1440), (3840, 2160)]
        pages = ['#/', '#/browse/movies', '#/browse/series', '#/live', '#/search', '#/servers', '#/settings']
        for w, h in sizes:
            pg = await b.new_page(viewport={'width': w, 'height': h})
            await pg.goto(BASE); await pg.evaluate("localStorage.setItem('janala:settings', JSON.stringify({directoryUrl:'http://127.0.0.1:18087', onboarded:true})); localStorage.setItem('janala:dev','1')")
            await pg.reload(); await pg.wait_for_timeout(5000)
            bad = []
            for route in pages:
                await pg.goto(BASE + route); await pg.wait_for_timeout(900)
                ov = await pg.evaluate("document.documentElement.scrollWidth - innerWidth")
                clipped = await pg.evaluate("[...document.querySelectorAll('main h1, main h2, main button, main input')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1) && !e.closest('.overflow-x-auto') }).length")
                if ov > 1 or clipped: bad.append((route, ov, clipped))
            # a title page too
            await pg.goto(BASE + '#/search'); await pg.fill('input', 'jawan'); await pg.wait_for_timeout(500)
            await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2000)
            ov = await pg.evaluate("document.documentElement.scrollWidth - innerWidth")
            if ov > 1: bad.append(('title', ov, 0))
            fs = await pg.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
            check(f'R {w}x{h}: no sideways overflow on 8 pages', not bad, bad)
            if w >= 1920:
                check(f'R {w}x{h}: UI scaled up for big screen (rem={fs}px)', fs >= 16 * (w / 1600) * 0.95, fs)
            await pg.close()
        await b.close()
    print(f'\n{sum(results)}/{len(results)} passed')

asyncio.run(main())
