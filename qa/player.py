"""Player checks: tap/click anywhere, double-click fullscreen, subtitles next to the file, tracks menu."""
import asyncio
from playwright.async_api import async_playwright

BASE = 'http://localhost:7777/'
DIR = 'http://127.0.0.1:18087'
res = []
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ') + n + (('  -- ' + str(d)) if d and not ok else ''), flush=True)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        for label, vp, touch in [('desktop', {'width': 1366, 'height': 820}, False), ('phone', {'width': 390, 'height': 844}, True)]:
            ctx = await b.new_context(viewport=vp, has_touch=touch, is_mobile=touch)
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto(BASE)
            await pg.evaluate(f"localStorage.clear(); indexedDB.deleteDatabase('janala'); localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1')")
            await pg.reload(); await pg.wait_for_timeout(9000)
            await pg.goto(BASE + '#/search'); await pg.wait_for_timeout(400)
            await pg.fill('input', 'interstellar'); await pg.wait_for_timeout(800)
            await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
            await pg.locator('button:has(svg.lucide-play)').first.click(); await pg.wait_for_timeout(3500)
            v = pg.locator('video')
            check(f'{label}: video plays', await v.evaluate('v => !v.paused && v.currentTime > 0'))
            box = await v.bounding_box()
            cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] * 0.45
            if touch:
                await pg.wait_for_timeout(4000)  # controls auto-hide
                await pg.touchscreen.tap(cx, cy); await pg.wait_for_timeout(500)
                check(f'{label}: first tap shows controls, keeps playing', await v.evaluate('v => !v.paused'))
                await pg.touchscreen.tap(cx, cy); await pg.wait_for_timeout(600)
                check(f'{label}: second tap pauses', await v.evaluate('v => v.paused'))
                await pg.touchscreen.tap(cx, cy); await pg.wait_for_timeout(600)
                check(f'{label}: tap again plays', await v.evaluate('v => !v.paused'))
            else:
                await pg.mouse.click(cx, cy); await pg.wait_for_timeout(600)
                check(f'{label}: click anywhere pauses', await v.evaluate('v => v.paused'))
                await pg.mouse.click(cx, cy); await pg.wait_for_timeout(600)
                check(f'{label}: click again plays', await v.evaluate('v => !v.paused'))
                await pg.mouse.dblclick(cx, cy); await pg.wait_for_timeout(800)
                check(f'{label}: double-click → fullscreen', await pg.evaluate('!!document.fullscreenElement'))
                check(f'{label}: double-click did not pause', await v.evaluate('v => !v.paused'))
                await pg.keyboard.press('f'); await pg.wait_for_timeout(500)
                check(f'{label}: F leaves fullscreen', await pg.evaluate('!document.fullscreenElement'))
            n = await v.evaluate('v => v.textTracks.length')
            check(f'{label}: .srt next to the file loaded as subtitle', n >= 1, n)
            await pg.mouse.move(cx, cy + 5); await pg.wait_for_timeout(200)
            await pg.locator('button:has(svg.lucide-captions)').click(); await pg.wait_for_timeout(500)
            body = await pg.inner_text('body')
            check(f'{label}: menu lists English subtitle', 'English' in body, body[-300:])
            await pg.get_by_role('button', name='বন্ধ', exact=True).click(); await pg.wait_for_timeout(300)
            showing = await v.evaluate("v => [...v.textTracks].some(t => t.mode === 'showing')")
            check(f'{label}: subtitle can be turned off', not showing)
            await pg.locator('button', has_text='English').click(); await pg.wait_for_timeout(500)
            check(f'{label}: subtitle can be turned on', await v.evaluate("v => [...v.textTracks].some(t => t.mode === 'showing' && t.cues && t.cues.length > 0)"))
            check(f'{label}: no JS errors', not errs, errs)
            await ctx.close()
        await b.close()
    print(f'\n{sum(res)}/{len(res)} passed')

asyncio.run(main())
