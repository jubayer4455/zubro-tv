"""Shared library on the PC: what one browser adds, another browser (TV/phone/Edge) sees."""
import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:7777/'; DIR='http://127.0.0.1:18087'
res=[]
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ')+n+(('  -- '+str(d)) if d and not ok else ''), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--no-sandbox'])
        a=await (await b.new_context()).new_page()
        await a.goto(BASE)
        await a.evaluate(f"localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1')")
        await a.reload(); await a.wait_for_timeout(10000)
        n1=await a.evaluate("fetch('/store/servers').then(r=>r.json()).then(x=>x.length)")
        check('browser A: servers saved on the PC', n1>=3, n1)
        # browser B: brand-new profile (like Edge / a TV) — no local data at all
        b2=await (await b.new_context(viewport={'width':1280,'height':720})).new_page()
        await b2.goto(BASE)
        await b2.evaluate(f"localStorage.setItem('janala:settings', JSON.stringify({{directoryUrl:'{DIR}', onboarded:true}})); localStorage.setItem('janala:dev','1')")
        await b2.reload(); await b2.wait_for_timeout(2500)
        body=await b2.inner_text('main')
        check('browser B: library appears immediately', 'Interstellar' in body or 'নতুন' in body, body[:200])
        await b.close()
    print(f'\n{sum(res)}/{len(res)} passed')
asyncio.run(main())
