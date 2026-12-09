import { Copy, Github, Heart, Power, Tv } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PINNABLE_ROWS } from '@janala/core';
import { Button, Chip, F, FocusWrap, Zone } from '../components/ui';
import { t, useLang } from '../lib/i18n';
import { isAndroid, platform } from '../lib/platform';
import { httpClient } from '../lib/http';
import { openUrl } from '../lib/native';
import { toast } from '../lib/store';
import { APP_VERSION } from '../lib/version';
import { settings } from '../lib/settings';

function Toggle({ on, onPress, label, sub }: { on: boolean; onPress: () => void; label: string; sub?: string }) {
  return (
    <F onPress={onPress} className="flex w-full items-center gap-4 rounded-2xl bg-white/5 p-4 text-left hover:bg-white/10 [&.is-focused]:ring-2 [&.is-focused]:ring-white">
      <div className="flex-1">
        <div className="font-semibold">{label}</div>
        {sub && <div className="mt-0.5 text-sm text-white/50">{sub}</div>}
      </div>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-bd-green' : 'bg-white/20'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-1'}`} />
      </span>
    </F>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <section className="space-y-3">{children}</section>;
}

const ONLINE_ADDON = 'https://zubrotv.vercel.app/stremio/manifest.json';

/** "Add Janala to Stremio" — the PC's own addon (full library) and the online one (per ISP). */
function StremioCard() {
  useLang();
  const local = platform() === 'hub' ? `http://127.0.0.1:${location.port || '7777'}/stremio/manifest.json` : null;
  const copy = async (u: string) => {
    try {
      await navigator.clipboard.writeText(u);
      toast(t('copied'));
    } catch {
      prompt('', u);
    }
  };
  const Line = ({ title, sub, url }: { title: string; sub: string; url: string }) => (
    <div className="rounded-2xl bg-white/5 p-4">
      <div className="font-semibold">{title}</div>
      <p className="mt-1 text-sm text-white/55">{sub}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="text-sm" onPress={() => openUrl(url.replace(/^https?:\/\//, 'stremio://'))}>
          {t('addToStremio')}
        </Button>
        <Button variant="glass" className="text-sm" onPress={() => copy(url)}>
          {t('copyLink')}
        </Button>
      </div>
      <code className="mt-2 block break-all text-xs text-white/35">{url}</code>
    </div>
  );
  return (
    <Card>
      <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">Stremio</h3>
      {local && <Line title={t('stremioLocal')} sub={t('stremioLocalSub')} url={local} />}
      <Line title={t('stremioOnline')} sub={t('stremioOnlineSub')} url={ONLINE_ADDON} />
    </Card>
  );
}

/** Settings → "সংযোগ পরীক্ষা": which internet services this device can reach (covers, movie info, phone pairing). */
const ALL_CHECKS: { name: string; url: string; img?: boolean }[] = [
  { name: 'Movie info (https)', url: 'https://v3-cinemeta.strem.io/manifest.json' },
  { name: 'Movie info (http)', url: 'http://v3-cinemeta.strem.io/manifest.json' },
  { name: 'Covers (https)', url: 'https://image.tmdb.org/t/p/w92/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', img: true },
  { name: 'Covers (http)', url: 'http://image.tmdb.org/t/p/w92/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', img: true },
  { name: 'ZUBRO TV directory (https)', url: 'https://zubrotv.vercel.app/v1/whoami' },
  { name: 'ZUBRO TV directory (http)', url: 'http://zubrotv.vercel.app/v1/whoami' },
];
const CHECKS = typeof location !== 'undefined' && location.protocol === 'https:' ? ALL_CHECKS.filter((c) => c.url.startsWith('https://')) : ALL_CHECKS;
async function checkOne(c: { url: string; img?: boolean }): Promise<boolean> {
  if (c.img) {
    return new Promise((ok) => {
      const done = (v: boolean) => (clearTimeout(timer), ok(v));
      const timer = setTimeout(() => ok(false), 8000);
      const im = new Image();
      im.onload = () => done(true);
      im.onerror = () => done(false);
      im.src = c.url + '?t=' + Date.now();
    });
  }
  try {
    const r = await httpClient()({ url: c.url, timeoutMs: 8000 });
    return r.status >= 200 && r.status < 400;
  } catch {
    try {
      const r = await fetch(c.url, { cache: 'no-store' });
      return r.ok;
    } catch {
      return false;
    }
  }
}
function ConnectionCheck() {
  const [res, setRes] = useState<Record<string, boolean | null>>({});
  const run = () => {
    setRes(Object.fromEntries(CHECKS.map((c) => [c.name, null])));
    for (const c of CHECKS) checkOne(c).then((v) => setRes((r) => ({ ...r, [c.name]: v })));
  };
  return (
    <div className="rounded-2xl bg-white/5 p-4">
      <p className="font-semibold">{settings.get().lang === 'bn' ? 'সংযোগ পরীক্ষা' : 'Connection check'}</p>
      <p className="mb-3 text-sm text-white/55">
        {settings.get().lang === 'bn' ? 'কভার, মুভির তথ্য আর ফোন-সংযোগের জন্য ইন্টারনেটের কোন অংশ এই ডিভাইসে খোলে, দেখুন।' : 'See which internet services this device can reach (covers, movie info, phone pairing).'}
      </p>
      <Button variant="glass" className="text-sm" onPress={run}>
        {settings.get().lang === 'bn' ? 'পরীক্ষা করুন' : 'Run check'}
      </Button>
      <div className="mt-3 space-y-1 text-sm">
        {CHECKS.filter((c) => c.name in res).map((c) => (
          <div key={c.name} className="flex justify-between gap-4">
            <span className="text-white/70">{c.name}</span>
            <span className={res[c.name] === null ? 'text-white/40' : res[c.name] ? 'text-bd-green' : 'text-red-400'}>{res[c.name] === null ? '…' : res[c.name] ? '✓ OK' : '✗'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HubTvCard() {
  const lang = useLang();
  const [info, setInfo] = useState<{ lan: string[]; port: number; keepBg?: boolean } | null>(null);
  const [qr, setQr] = useState<string>('');

  useEffect(() => {
    if (platform() !== 'hub') return;
    fetch('/hub-info')
      .then((r) => r.json())
      .then(async (j) => {
        setInfo(j);
        const primary = j.lan?.[0] ? `http://${j.lan[0]}:${j.port}` : '';
        if (primary) {
          const QRCode = await import('qrcode');
          setQr(await QRCode.toDataURL(primary, { margin: 1, width: 220 }));
        }
      })
      .catch(() => {});
  }, []);

  if (platform() !== 'hub' || !info) return null;
  const urls = (info.lan ?? []).map((ip) => `http://${ip}:${info.port}`);

  const toggleKeepBg = async () => {
    const next = !info.keepBg;
    setInfo({ ...info, keepBg: next });
    await fetch('/hub-prefs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keepBg: next }) }).catch(() => {});
  };

  const quitHub = async () => {
    await fetch('/hub-quit', { method: 'POST' }).catch(() => {});
    toast(lang === 'bn' ? 'ZUBRO TV Hub বন্ধ হচ্ছে…' : 'Closing ZUBRO TV Hub…');
    setTimeout(() => window.close(), 200);
  };

  return (
    <Card>
      <h3 className="text-sm font-semibold uppercase tracking-widest text-bd-green">
        {lang === 'bn' ? 'টিভি ও ফোনে দেখুন (একই Wi-Fi)' : 'Watch on TV & Phone (Same Wi-Fi)'}
      </h3>
      <div className="rounded-2xl border border-bd-green/30 bg-bd-green/5 p-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          {qr && <img src={qr} alt="Wi-Fi QR" className="h-36 w-36 shrink-0 rounded-xl bg-white p-1.5" />}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2 font-bold text-white">
              <Tv className="h-5 w-5 text-bd-green" />
              {lang === 'bn' ? 'Sony / Smart TV বা ফোনের ব্রাউজারে এই লিংক খুলুন:' : 'Open this link in your Smart TV or phone browser:'}
            </div>
            {urls.length ? (
              urls.map((u) => (
                <div key={u} className="flex flex-wrap items-center gap-2">
                  <code className="rounded-xl bg-black/50 px-3 py-2 font-mono text-base font-bold text-bd-green">{u}</code>
                  <Button
                    variant="glass"
                    className="text-xs"
                    icon={<Copy className="h-3.5 w-3.5" />}
                    onPress={async () => {
                      await navigator.clipboard?.writeText(u).catch(() => {});
                      toast(t('copied'));
                    }}
                  >
                    {t('copyLink')}
                  </Button>
                </div>
              ))
            ) : (
              <p className="text-sm text-white/60">http://localhost:{info.port}</p>
            )}
            <p className="text-xs text-white/55">
              {lang === 'bn'
                ? 'কোনো কালো টার্মিনাল উইন্ডো ছাড়াই ZUBRO TV ডাইরেক্ট অ্যাপ হিসেবে চলছে।'
                : 'ZUBRO TV is running directly as a desktop app without any terminal window.'}
            </p>
          </div>
        </div>
        <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <Toggle
            on={!!info.keepBg}
            onPress={toggleKeepBg}
            label={lang === 'bn' ? 'পিসি উইন্ডো বন্ধ করলেও টিভির জন্য চালু রাখুন' : 'Keep running in background for TV when window closes'}
            sub={lang === 'bn' ? 'অন থাকলে পিসির অ্যাপ বন্ধ করলেও Sony/Smart TV-তে খেলা বা মুভি চলতে থাকবে।' : 'Keep serving TVs on Wi-Fi even after closing this PC window.'}
          />
          <Button variant="glass" className="text-sm text-red-300" icon={<Power className="h-4 w-4" />} onPress={quitHub}>
            {lang === 'bn' ? 'ZUBRO TV Hub পুরোপুরি বন্ধ করুন' : 'Quit ZUBRO TV Hub completely'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const lang = useLang();
  const s = useSyncExternalStore(settings.subscribe, settings.get);
  const [hub, setHub] = useState(s.hubUrl);
  return (
    <Zone className="mx-auto max-w-2xl space-y-8 px-4 pb-16 pt-6 md:pt-10">
      <h1 className="text-3xl font-black md:text-4xl">{t('settings')}</h1>
      <HubTvCard />
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-bd-green">
          {lang === 'bn' ? '⚡ পারফরম্যান্স ও স্পিড' : '⚡ Performance & Speed'}
        </h3>
        <Toggle
          on={!!s.turboMode}
          onPress={() => settings.set({ turboMode: !s.turboMode })}
          label={lang === 'bn' ? 'টার্বো স্মুথ মোড (ল্যাগ ও হ্যাং মুক্ত)' : 'Turbo Smooth Mode (Zero-Lag)'}
          sub={
            lang === 'bn'
              ? 'ভারী ব্লার, শ্যাডো ও ব্যাকগ্রাউন্ড অ্যানিমেশন বন্ধ রেখে টিভি, কম র‍্যামের ফোন ও পিসিতে রকেটের মতো ফাস্ট চালায়।'
              : 'Disables heavy blurs, shadows & background motion for ultra-fast 60fps navigation on TVs, phones, and PCs.'
          }
        />
      </Card>
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">{t('language')}</h3>
        <div className="flex gap-2">
          <Chip active={s.lang === 'en'} onPress={() => settings.set({ lang: 'en' })}>
            English
          </Chip>
          <Chip active={s.lang === 'bn'} onPress={() => settings.set({ lang: 'bn' })}>
            বাংলা
          </Chip>
        </div>
      </Card>
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">{t('subtitleSetting')}</h3>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['eng', 'English'],
              ['ben', 'বাংলা'],
              ['hin', 'हिन्दी'],
              ['off', t('off')],
            ] as const
          ).map(([v, label]) => (
            <Chip key={v} active={(s.subLang === 'auto' ? 'eng' : s.subLang) === v} onPress={() => settings.set({ subLang: v })}>
              {label}
            </Chip>
          ))}
        </div>
        <p className="text-sm text-white/50">{t('subtitleSettingSub')}</p>
      </Card>
      <StremioCard />
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">{t('appVersion')}</h3>
        <p className="text-white/70">
          {APP_VERSION} · {t('autoUpdates')}
        </p>
      </Card>
      <Card>
        <ConnectionCheck />
        <Toggle on={s.shareServers} onPress={() => settings.set({ shareServers: !s.shareServers })} label={t('share')} sub={t('shareSub')} />
        <div className="rounded-2xl bg-white/5 p-4">
          <p className="font-semibold">{lang === 'bn' ? 'Home-এ সবার ওপরে' : 'Keep on top of Home'}</p>
          <p className="mb-3 text-sm text-white/55">{lang === 'bn' ? 'যে ধরনগুলো বেশি দেখেন, বেছে নিন — Home-এ সবার আগে থাকবে। (যা বেশি দেখেন, ZUBRO TV নিজেও সেগুলো ওপরে আনে।)' : 'Pick the kinds you watch most — they stay at the top of Home. (ZUBRO TV also moves up what you watch most.)'}</p>
          <div className="flex flex-wrap gap-2">
            {PINNABLE_ROWS.filter((r) => !['wrestling', 'shows', '4k'].includes(r.id)).map((r) => {
              const on = (s.pinRows ?? []).includes(r.id);
              return (
                <Button
                  key={r.id}
                  variant={on ? 'primary' : 'glass'}
                  className="text-sm"
                  onPress={() => settings.set({ pinRows: on ? s.pinRows.filter((x) => x !== r.id) : [...(s.pinRows ?? []), r.id] })}
                >
                  {on ? '✓ ' : ''}
                  {lang === 'bn' ? r.bn : r.en}
                </Button>
              );
            })}
          </div>
        </div>
        <Toggle on={s.bgTrailer} onPress={() => settings.set({ bgTrailer: !s.bgTrailer })} label={t('bgTrailer')} sub={t('bgTrailerSub')} />
        <Toggle on={s.introSound} onPress={() => settings.set({ introSound: !s.introSound })} label={t('introSound')} sub={t('introSoundSub')} />
        {isAndroid() && <Toggle on={s.nativePlayer} onPress={() => settings.set({ nativePlayer: !s.nativePlayer })} label={t('nativePlayer')} sub="VLC · MKV · HEVC · AC3" />}
        {isAndroid() && s.nativePlayer && (
          <div className="flex flex-wrap gap-2 pl-1">
            {(['vlc', 'exo'] as const).map((e) => (
              <Button key={e} variant={s.playerEngine === e ? 'primary' : 'glass'} className="text-sm" onPress={() => settings.set({ playerEngine: e })}>
                {e === 'vlc' ? (lang === 'bn' ? 'VLC — সব ফাইল চলে' : 'VLC — plays every file') : lang === 'bn' ? 'ExoPlayer — হালকা' : 'ExoPlayer — lighter'}
              </Button>
            ))}
          </div>
        )}
        <Toggle on={s.externalPlayer} onPress={() => settings.set({ externalPlayer: !s.externalPlayer })} label={t('extPlayer')} sub="VLC · MX Player · TV player" />
      </Card>
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">{t('hub')}</h3>
        <div className="flex gap-2">
          <FocusWrap className="min-w-0 flex-1 rounded-2xl">
          <input
            value={hub}
            onChange={(e) => setHub(e.target.value)}
            placeholder="http://192.168.0.10:7777"
            className="w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 outline-none focus:border-white/50"
          />
          </FocusWrap>
          <Button variant="glass" onPress={() => settings.set({ hubUrl: hub.trim() })}>
            OK
          </Button>
        </div>
      </Card>
      <Card>
        <h3 className="text-sm font-semibold uppercase tracking-widest text-white/50">{t('about')}</h3>
        <div className="rounded-2xl bg-white/5 p-5 text-sm leading-relaxed text-white/70">
          <p>
            <b className="text-white">ZUBRO TV</b> · free &amp; open source (AGPL-3.0).
          </p>
          <p className="mt-2">{t('disclaimer')}</p>
          <a href="https://github.com/jubayer4455/zubro-tv" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 font-semibold text-black">
            <Github className="h-4 w-4" /> Star on GitHub <Heart className="h-4 w-4 fill-brand text-brand" />
          </a>
        </div>
      </Card>
    </Zone>
  );
}
