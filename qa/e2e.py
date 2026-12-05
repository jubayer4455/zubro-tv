import asyncio, json, re, sys, time
from playwright.async_api import async_playwright

BASE = 'http://localhost:7777/'
DIR = 'http://127.0.0.1:18087'
results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (('  -- ' + str(detail)) if detail and not ok else ''), flush=True)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 1366, 'height': 820})
        pg = await ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append('PAGEERR ' + str(e)[:200]))
        pg.on('console', lambda m: errors.append('CONSOLE ' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)

        # ── A. onboarding ─────────────────────────────────────────────
        await pg.goto(BASE)
        await pg.evaluate(f"localStorage.clear(); indexedDB.deleteDatabase('janala'); localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}'}})); localStorage.setItem('janala:dev','1')")
        await pg.reload(); await pg.wait_for_timeout(800)
        check('A1 onboarding shows language choice', await pg.get_by_text('বাংলা', exact=True).count() > 0)
        await pg.get_by_text('বাংলা', exact=True).first.click()
        await pg.wait_for_timeout(4000)
        txt = await pg.inner_text('body')
        check('A2 ISP name shown', 'Demo ISP' in txt, txt[:200])
        check('A3 reachable servers found', '3 টি সার্ভার চালু' in txt, re.findall(r'শুরু করুন[^\n]*', txt))
        await pg.locator('button', has_text='শুরু করুন').click()
        await pg.wait_for_timeout(6000)
        rows = await pg.locator('section.row-section h2').all_inner_texts()
        check('A4 home rows built', len(rows) >= 4, rows)
        check('A5 "Just added" row present', 'নতুন এসেছে' in rows, rows)
        check('A6 language rows (Hindi/Bangla)', 'হিন্দি' in rows and 'বাংলা' in rows, rows)
        check('A7 Live/Software not in movie rows', not any('setup' in r.lower() for r in rows))

        # ── B. browse + filters ──────────────────────────────────────
        await pg.goto(BASE + '#/browse/movies'); await pg.wait_for_timeout(1500)
        total = int(re.search(r'(\d+) titles', await pg.inner_text('body')).group(1))
        await pg.locator('button', has_text='হিন্দি').first.click(); await pg.wait_for_timeout(600)
        hindi = int(re.search(r'(\d+) titles', await pg.inner_text('body')).group(1))
        check('B1 movies page lists titles', total >= 30, total)
        check('B2 Hindi filter narrows list', 0 < hindi < total, (hindi, total))
        await pg.goto(BASE + '#/browse/series'); await pg.wait_for_timeout(1000)  # filter must reset
        series_txt = await pg.inner_text('main')
        check('B3 series page has series', 'Panchayat' in series_txt and 'Stranger Things' in series_txt, series_txt[:300])
        check('B4 no movies on series page', 'Jawan' not in series_txt)

        # ── C. title page + play + progress ──────────────────────────
        await pg.goto(BASE + '#/search'); await pg.wait_for_timeout(500)
        await pg.fill('input', 'jailer'); await pg.wait_for_timeout(600)
        await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
        body = await pg.inner_text('body')
        check('C1 title page opens', 'Jailer 2' in body)
        check('C2 server option listed', 'DhakaFlix' in body, body[:400])
        check('C3 file listed (size or stream)', 'GB' in body or 'stream' in body.lower())
        await pg.locator('button', has_text='দেখুন').first.click(); await pg.wait_for_timeout(5000)
        st = await pg.evaluate("(() => { const v=document.querySelector('video'); return v ? {t:v.currentTime, p:v.paused, rs:v.readyState, err:v.error && v.error.code, src:v.currentSrc} : null })()")
        check('C4 player opened with video', st is not None, st)
        check('C5 video is actually playing', st and st['t'] > 1 and st['rs'] >= 2, st)
        # keyboard seek like a TV remote
        t0 = st['t'] if st else 0
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(600)
        t1 = await pg.evaluate("document.querySelector('video').currentTime")
        check('C6 → key seeks +10s', t1 - t0 >= 8, (t0, t1))
        await pg.keyboard.press(' '); await pg.wait_for_timeout(400)
        check('C7 space pauses', await pg.evaluate("document.querySelector('video').paused"))
        await pg.evaluate("document.querySelector('video').currentTime = 66"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('video').play()"); await pg.wait_for_timeout(5500)
        await pg.go_back(); await pg.wait_for_timeout(2500)
        await pg.goto(BASE + '#/'); await pg.wait_for_timeout(3500)
        rows = await pg.locator('section.row-section h2').all_inner_texts()
        check('C8 "Continue watching" row appears', 'আবার দেখুন' in rows, rows)
        await pg.goto(BASE + '#/search'); await pg.fill('input', 'jailer'); await pg.wait_for_timeout(500)
        await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
        check('C9 title shows Resume', 'চালিয়ে যান' in await pg.inner_text('body'))
        await pg.locator('button', has_text='চালিয়ে যান').first.click(); await pg.wait_for_timeout(4000)
        t = await pg.evaluate("document.querySelector('video').currentTime")
        check('C10 resumes near saved position', t > 60, t)
        await pg.go_back(); await pg.wait_for_timeout(1000)

        # ── D. series episodes ───────────────────────────────────────
        await pg.goto(BASE + '#/search'); await pg.fill('input', 'panchayat'); await pg.wait_for_timeout(500)
        cards = pg.locator('main button.shadow-card')
        n = await cards.count()
        check('D0 panchayat found', n >= 1, n)
        # open the DhakaFlix one (series)
        for i in range(n):
            await cards.nth(i).click(); await pg.wait_for_timeout(2500)
            if 'DhakaFlix' in await pg.inner_text('body'): break
            await pg.go_back(); await pg.wait_for_timeout(500)
        body = await pg.inner_text('body')
        check('D1 episodes section shown', 'পর্ব' in body, body[:500])
        check('D2 two episodes listed with numbers', 'পর্ব 1' in body and 'পর্ব 2' in body, body[-300:])
        check('D3 play S1 E1 button', 'S1 E1' in body)

        # ── E. live TV ───────────────────────────────────────────────
        await pg.goto(BASE + '#/live'); await pg.wait_for_timeout(2500)
        body = await pg.inner_text('body')
        check('E1 channels listed', 'JAMUNA TV' in body and 'T-SPORTS-HD' in body)
        check('E2 categories chips', 'Bangla' in body and 'Sports' in body)
        await pg.locator('button', has_text='T-SPORTS-HD').click(); await pg.wait_for_timeout(1200)
        check('E3 switching channel updates LIVE label', 'LIVE · T-SPORTS-HD' in await pg.inner_text('body'))
        await pg.wait_for_timeout(4000)
        check('E3b dead stream shows off-air (no retry loop)', 'বন্ধ আছে' in await pg.inner_text('body'))
        await pg.get_by_role('button', name='Sports', exact=True).click(); await pg.wait_for_timeout(400)
        grid = await pg.inner_text('main')
        check('E4 category filter works', 'JAMUNA TV' not in grid.split('Sports')[-1])

        # ── F. search languages ──────────────────────────────────────
        await pg.goto(BASE + '#/search'); await pg.wait_for_timeout(400)
        async def first(q):
            await pg.fill('input', q); await pg.wait_for_timeout(500)
            c = pg.locator('main button.shadow-card')
            return (await c.first.get_attribute('aria-label')) if await c.count() else None, await c.count()
        for q, want in [('jawan', 'Jawan'), ('জাওয়ান', 'Jawan'), ('पठान', 'Pathaan'), ('inter stellar', 'Interstellar'), ('kgf', 'KGF')]:
            await pg.fill('input', q); await pg.wait_for_timeout(500)
            txt = await pg.inner_text('main')
            first_title = (await pg.locator('main button.shadow-card img, main button.shadow-card div.line-clamp-3').first.get_attribute('alt')) if await pg.locator('main button.shadow-card img').count() else txt
            check(f'F search "{q}" finds {want}', want.lower() in (txt + str(first_title)).lower(), txt[:200])
        await pg.fill('input', 'zzqxwv'); await pg.wait_for_timeout(500)
        check('F6 no-result message', 'কিছু পাওয়া যায়নি' in await pg.inner_text('main'))
        await pg.fill('input', 'jamuna'); await pg.wait_for_timeout(500)
        check('F7 channel search chip', 'JAMUNA TV' in await pg.inner_text('main'))
        check('F8 voice language picker present', 'हिन्दी' in await pg.inner_text('main'))

        # ── G. servers: add / portal / invalid / remove ──────────────
        await pg.goto(BASE + '#/servers'); await pg.wait_for_timeout(1500)
        inp = pg.locator('input[inputmode=url]')
        await inp.fill('http://127.0.0.1:18081/'); await pg.get_by_role('button', name='যোগ করুন', exact=True).click()
        await pg.wait_for_timeout(4000)
        body = await pg.inner_text('body')
        check('G1 add autoindex server → toast + listed', '127.0.0.1:18081' in body, body[:300])
        await inp.fill('http://127.0.0.1:18085/'); await pg.get_by_role('button', name='যোগ করুন', exact=True).click(); await pg.wait_for_timeout(5000)
        body = await pg.inner_text('body')
        check('G2 add ISP (softin) server with auto session', '127.0.0.1:18085' in body, body[:300])
        await inp.fill('not a server !!'); await pg.get_by_role('button', name='যোগ করুন', exact=True).click(); await pg.wait_for_timeout(2500)
        check('G3 invalid input shows error, no crash', len([e for e in errors if 'PAGEERR' in e]) == 0)
        await inp.fill('http://169.254.169.254/'); await pg.get_by_role('button', name='যোগ করুন', exact=True).click(); await pg.wait_for_timeout(2500)
        check('G4 metadata IP rejected', '169.254' not in await pg.locator('main').inner_text())
        await pg.goto(BASE + '#/search'); await pg.fill('input', 'blind game'); await pg.wait_for_timeout(800)
        check('G5 new server titles searchable', 'Blind Game'.lower() in (await pg.inner_text('main')).lower())
        await pg.fill('input', 'bride'); await pg.wait_for_timeout(800)
        check('G6 ISP CMS titles searchable', 'bride' in (await pg.inner_text('main')).lower())
        await pg.goto(BASE + '#/servers'); await pg.wait_for_timeout(1000)
        before = await pg.locator('main div.rounded-2xl.bg-white\\/5').count()
        row = pg.locator('main div.rounded-2xl.bg-white\\/5', has_text='127.0.0.1:18081')
        await row.locator('button[title="মুছুন"]').click(); await pg.wait_for_timeout(1200)
        after = await pg.locator('main div.rounded-2xl.bg-white\\/5').count()
        check('G7 remove server', after == before - 1, (before, after))
        await pg.goto(BASE + '#/search'); await pg.fill('input', 'blind game'); await pg.wait_for_timeout(800)
        check('G8 removed server titles gone', 'blind game' not in (await pg.inner_text('main')).lower())

        # ── H. settings + persistence ────────────────────────────────
        await pg.goto(BASE + '#/settings'); await pg.wait_for_timeout(600)
        await pg.locator('button', has_text='English').first.click(); await pg.wait_for_timeout(600)
        nav = await pg.locator('nav').first.inner_text()
        await pg.goto(BASE + '#/'); await pg.wait_for_timeout(800)
        rows_en = await pg.locator('section.row-section h2').all_inner_texts()
        check('H1 switch to English', 'Just added' in rows_en, rows_en)
        await pg.reload(); await pg.wait_for_timeout(4000)
        rows_en2 = await pg.locator('section.row-section h2').all_inner_texts()
        check('H2 language + library persist after reload', 'Just added' in rows_en2 and len(rows_en2) >= 4, rows_en2)
        await pg.goto(BASE + '#/servers'); await pg.wait_for_timeout(800)
        check('H3 servers persist after reload', '127.0.0.1:18085' in await pg.inner_text('main'))

        # ── I. errors ────────────────────────────────────────────────
        real = [e for e in errors if 'PAGEERR' in e or ('CONSOLE' in e and 'CORS' not in e and 'ERR_' not in e)]
        check('I1 no JavaScript errors during whole session', not real, real[:5])
        await b.close()

    fails = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(fails)}/{len(results)} passed')
    json.dump(results, open('/tmp/qa/e2e.json', 'w'))

asyncio.run(main())
