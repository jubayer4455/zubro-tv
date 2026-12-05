"""Dual-audio switching in the PC app window (Chromium with AudioVideoTracks, as the hub launches it)."""
import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:7777/'; DIR='http://127.0.0.1:18087'
res=[]
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ')+n+(('  -- '+str(d)) if d and not ok else ''), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--no-sandbox','--enable-blink-features=AudioVideoTracks','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1366,'height':820}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(BASE)
        await pg.evaluate(f"localStorage.clear(); indexedDB.deleteDatabase('janala'); localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1')")
        await pg.reload(); await pg.wait_for_timeout(9000)
        await pg.goto(BASE+'#/search'); await pg.wait_for_timeout(400); await pg.fill('input','interstellar'); await pg.wait_for_timeout(800)
        await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(2500)
        await pg.locator('button', has_text='দেখুন').first.click(); await pg.wait_for_timeout(4000)
        await pg.mouse.move(600,300); await pg.mouse.move(620,320); await pg.wait_for_timeout(200)
        await pg.locator('button:has(svg.lucide-captions)').click(); await pg.wait_for_timeout(400)
        body=await pg.inner_text('body')
        check('audio column shows Hindi and English', 'অডিও' in body and 'हिन्दी' in body and 'English' in body, body[-400:])
        await pg.locator('button', has_text='English').last.click(); await pg.wait_for_timeout(400)
        st=await pg.locator('video').evaluate("v=>[...Array(v.audioTracks.length).keys()].map(i=>v.audioTracks[i].language+':'+v.audioTracks[i].enabled).join(',')")
        check('switched to English audio', 'eng:true' in st and 'hin:false' in st, st)
        check('video still playing', await pg.locator('video').evaluate('v=>!v.paused'))
        check('no JS errors', not errs, errs)
        await b.close()
    print(f'\n{sum(res)}/{len(res)} passed')
asyncio.run(main())
