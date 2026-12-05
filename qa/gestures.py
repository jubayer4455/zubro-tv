"""Phone gestures in the player: swipe to seek, double-tap ±10 s, volume/brightness swipes, speed."""
import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:7777/'; DIR='http://127.0.0.1:18087'
res=[]
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ')+n+(('  -- '+str(d)) if d and not ok else ''), flush=True)
async def touch(cdp, typ, pts):
    await cdp.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': [{'x': x, 'y': y, 'id': 1} for x, y in pts]})
async def drag(cdp, x1, y1, x2, y2, steps=12):
    await touch(cdp, 'touchStart', [(x1, y1)])
    for i in range(1, steps+1):
        await touch(cdp, 'touchMove', [(x1+(x2-x1)*i/steps, y1+(y2-y1)*i/steps)]); await asyncio.sleep(0.02)
    await touch(cdp, 'touchEnd', [])
async def tap(cdp, x, y):
    await touch(cdp, 'touchStart', [(x, y)]); await touch(cdp, 'touchEnd', [])
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':844,'height':390}, has_touch=True, is_mobile=True)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(BASE)
        await pg.evaluate(f"localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1')")
        await pg.reload(); await pg.wait_for_timeout(9000)
        await pg.goto(BASE+'#/search'); await pg.wait_for_timeout(400); await pg.fill('input','interstellar'); await pg.wait_for_timeout(800)
        await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
        await pg.locator('button:has(svg.lucide-play)').first.click(); await pg.wait_for_timeout(3000)
        cdp=await ctx.new_cdp_session(pg)
        v=pg.locator('video')
        t0=await v.evaluate('v=>v.currentTime')
        await drag(cdp, 300, 200, 620, 200); await pg.wait_for_timeout(500)
        t1=await v.evaluate('v=>v.currentTime')
        check('swipe right seeks forward', t1 - t0 > 40, (t0, t1))
        await drag(cdp, 620, 200, 400, 200); await pg.wait_for_timeout(500)
        t2=await v.evaluate('v=>v.currentTime')
        check('swipe left seeks back', t2 < t1 - 20, (t1, t2))
        await tap(cdp, 780, 200); await asyncio.sleep(0.12); await tap(cdp, 780, 200); await pg.wait_for_timeout(400)
        t3=await v.evaluate('v=>v.currentTime')
        check('double-tap right = +10 s', 8 < t3 - t2 < 14, (t2, t3))
        body=await pg.inner_text('body')
        check('skip bubble shows seconds', '10 সে' in body)
        await tap(cdp, 60, 200); await asyncio.sleep(0.12); await tap(cdp, 60, 200); await pg.wait_for_timeout(400)
        t4=await v.evaluate('v=>v.currentTime')
        check('double-tap left = −10 s', 6 < t3 - t4 < 14, (t3, t4))
        await v.evaluate('v=>v.volume=0.5')
        await pg.wait_for_timeout(3800); await drag(cdp, 700, 260, 700, 90); await pg.wait_for_timeout(300)
        vol=await v.evaluate('v=>v.volume')
        check('swipe up on right raises volume', vol > 0.8, vol)
        await drag(cdp, 120, 120, 120, 330); await pg.wait_for_timeout(300)
        f=await v.evaluate('v=>getComputedStyle(v).filter')
        check('swipe down on left dims brightness', 'brightness(0.' in f, f)
        playing=await v.evaluate('v=>!v.paused')
        check('gestures never paused the video', playing)
        await tap(cdp, 420, 200); await pg.wait_for_timeout(500)
        await pg.locator('button', has_text='1×').click(); await pg.wait_for_timeout(300)
        await pg.locator('button', has_text='1.5×').click(); await pg.wait_for_timeout(300)
        check('speed 1.5×', await v.evaluate('v=>v.playbackRate') == 1.5)
        check('no JS errors', not errs, errs)
        await b.close()
    print(f'\n{sum(res)}/{len(res)} passed')
asyncio.run(main())
