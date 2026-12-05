"""IMDb details + automatic online subtitles (against mock Cinemeta / OpenSubtitles)."""
import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:7777/'; DIR='http://127.0.0.1:18087'
res=[]
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ')+n+(('  -- '+str(d)) if d and not ok else ''), flush=True)

async def open_and_play(pg):
    await pg.goto(BASE+'#/search'); await pg.wait_for_timeout(400)
    await pg.fill('input','interstellar'); await pg.wait_for_timeout(800)
    await pg.locator('main button.shadow-card').first.click(); await pg.wait_for_timeout(3500)

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':1366,'height':820}); pg=await ctx.new_page()
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(BASE)
        await pg.evaluate(f"localStorage.clear(); indexedDB.deleteDatabase('janala'); localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1'); localStorage.setItem('janala:cinemeta','{DIR}'); localStorage.setItem('janala:os','{DIR}')")
        await pg.reload(); await pg.wait_for_timeout(9000)
        await open_and_play(pg)
        body=await pg.inner_text('main')
        check('IMDb rating shown', 'IMDb' in body and '8.7' in body, body[:300])
        check('story shown', 'wormhole' in body)
        check('director + cast shown', 'Christopher Nolan' in body and 'Anne Hathaway' in body)
        check('runtime shown', '169 min' in body)
        await pg.locator('button', has_text='দেখুন').first.click(); await pg.wait_for_timeout(5000)
        v=pg.locator('video')
        labels=await v.evaluate("v=>[...v.textTracks].map(t=>t.label+'|'+t.mode)")
        check('online English + Bangla subtitles added', any('English · Online' in l for l in labels) and any('বাংলা · Online' in l for l in labels), labels)
        check('French (not wanted) skipped', not any('fre' in l.lower() for l in labels), labels)
        check('English switched on automatically', any(l.startswith('English') and l.endswith('showing') for l in labels), labels)
        check('only ONE subtitle visible', sum(l.endswith('showing') for l in labels) == 1, labels)
        cue=await v.evaluate("v=>{const t=[...v.textTracks].find(t=>t.mode==='showing'); return t&&t.cues&&t.cues.length? t.cues[0].text:''}")
        check('subtitle text loaded', 'Online subtitle eng' in cue or 'Hello from Janala' in cue, cue)
        # choose Off → remembered next time
        await pg.mouse.move(600,300); await pg.mouse.move(620,320); await pg.wait_for_timeout(300); await pg.locator('button:has(svg.lucide-captions)').click(timeout=5000); await pg.wait_for_timeout(300)
        await pg.locator('button', has_text='বাংলা · Online').click(); await pg.wait_for_timeout(500)
        modes=await pg.locator('video').evaluate("v=>[...v.textTracks].map(t=>t.label+'|'+t.mode)")
        check('picking Bangla leaves only Bangla visible', sum(m.endswith('showing') for m in modes)==1 and any(m.startswith('বাংলা · Online|showing') for m in modes), modes)
        await pg.get_by_role('button', name='বন্ধ', exact=True).click(timeout=5000); await pg.wait_for_timeout(300)
        await pg.go_back(); await pg.wait_for_timeout(1500)
        await pg.locator('button:has(svg.lucide-play)').first.click(); await pg.wait_for_timeout(5000)
        showing=await pg.locator('video').evaluate("v=>[...v.textTracks].some(t=>t.mode==='showing')")
        check('"Off" is remembered', not showing)
        check('no JS errors', not errs, errs)
        await b.close()
    print(f'\n{sum(res)}/{len(res)} passed')
asyncio.run(main())
