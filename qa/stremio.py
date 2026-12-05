"""Stremio addon on the PC app: manifest, catalogs, search, genre, meta+episodes, streams; Settings card."""
import asyncio, json, urllib.parse, urllib.request
from playwright.async_api import async_playwright
B='http://localhost:7777/stremio'
res=[]
def check(n, ok, d=''):
    res.append(ok); print(('PASS ' if ok else 'FAIL ')+n+(('  -- '+str(d)) if d and not ok else ''), flush=True)
def get(p):
    with urllib.request.urlopen(B+p, timeout=30) as r: return json.loads(r.read()), r.headers
enc=lambda s: urllib.parse.quote(s, safe='')
m,h=get('/manifest.json')
check('manifest', m['id']=='net.janala.local' and 'catalog' in m['resources'])
check('CORS header for Stremio', h.get('Access-Control-Allow-Origin')=='*')
movies=get('/catalog/movie/janala-new.json')[0]['metas']
check('new movies catalog', len(movies)>=20, len(movies))
check('newest first', movies[0]['name']=='Gunmaaster G9', movies[0]['name'])
s=get('/catalog/movie/janala-new/search=interstellar.json')[0]['metas']
check('search', s and s[0]['name']=='Interstellar', s[:1])
check('Bangla genre', len(get('/catalog/movie/janala-new/genre=Bangla.json')[0]['metas'])>0)
st=get('/stream/movie/'+enc(s[0]['id'])+'.json')[0]['streams']
check('movie streams with server + quality', st and 'DhakaFlix' in st[0]['title'] and st[0]['url'].startswith('http'), st[:1])
check('subtitle passed to Stremio', st and st[0].get('subtitles') and st[0]['subtitles'][0]['lang']=='eng', st[:1])
ser=get('/catalog/series/janala-new.json')[0]['metas']
meta=get('/meta/series/'+enc(ser[0]['id'])+'.json')[0]['meta']
check('series episodes', len(meta.get('videos') or [])>0 and meta['videos'][0]['title'].startswith('Episode'), meta.get('videos',[])[:1])
est=get('/stream/series/'+enc(meta['videos'][0]['id'])+'.json')[0]['streams']
check('episode streams', len(est)>0)
check('unknown id is empty, not an error', get('/stream/movie/'+enc('janala:nope')+'.json')[0]=={'streams':[]})
async def ui():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--no-sandbox']); pg=await b.new_page()
        await pg.goto('http://localhost:7777/'); await pg.evaluate("localStorage.setItem('janala:settings', JSON.stringify({directoryUrl:'http://127.0.0.1:18087', onboarded:true})); localStorage.setItem('janala:dev','1')")
        await pg.goto('http://localhost:7777/#/settings'); await pg.reload(); await pg.wait_for_timeout(3000)
        body=await pg.inner_text('main')
        check('Settings shows both Stremio options', 'Stremio-তে যোগ করুন' in body and '127.0.0.1:7777/stremio/manifest.json' in body and 'janala-directory' in body, body[-500:])
        await b.close()
asyncio.run(ui())
print(f'\n{sum(res)}/{len(res)} passed')
