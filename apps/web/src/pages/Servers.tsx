import { Camera, CheckCircle2, CircleDashed, FileUp, Plus, Power, QrCode, Radar, RefreshCw, ScanLine, Smartphone, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, F, FocusWrap, Spinner, Zone } from '../components/ui';
import { directory } from '../lib/directory';
import { addM3uFile, addServer, discover, refresh, removeServer, rescan, syncAdminNow, toggleServer } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { isTV } from '../lib/platform';
import { toast, useStore } from '../lib/store';

const KIND_LABEL: Record<string, string> = {
  h5ai: 'FTP', autoindex: 'FTP', emby: 'Emby', jellyfin: 'Jellyfin', livetv: 'Live TV', m3u: 'IPTV', cms: 'Movie site', flixhub: 'Stream site', softin: 'ISP FTP', portal: 'Portal',
};

export function AddServerBox({ compact = false }: { compact?: boolean }) {
  useLang();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'none' | 'qr' | 'pair'>('none');

  const submit = async (value = url) => {
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      const { added } = await addServer(value);
      toast(`✓ ${added.map((s) => s.name).join(', ')} ${t('added')}`);
      setUrl('');
      setMode('none');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`rounded-3xl border border-white/10 bg-gradient-to-br from-white/[.07] to-white/[.02] ${compact ? 'p-4' : 'p-5 md:p-7'}`}>
      {!compact && <h2 className="mb-1 text-xl font-bold">{t('addServer')}</h2>}
      {!compact && <p className="mb-4 text-sm text-white/55">{t('addServerHint')}</p>}
      <Zone className="flex flex-col gap-3 sm:flex-row">
        <FocusWrap className="min-w-0 flex-1 rounded-2xl">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder="http://172.16.50.4"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          className="w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3.5 text-lg outline-none placeholder:text-white/30 focus:border-white/50"
        />
        </FocusWrap>
        <Button onPress={() => submit()} disabled={busy} icon={busy ? <Spinner className="h-5 w-5 text-black" /> : <Plus className="h-5 w-5" />} className="py-3.5">
          {busy ? t('checking') : t('add')}
        </Button>
      </Zone>
      <Zone className="mt-3 flex flex-wrap gap-2">
        {!isTV() && (
          <Button variant="ghost" className="text-sm" icon={<ScanLine className="h-4 w-4" />} onPress={() => setMode('qr')}>
            {t('scanQr')}
          </Button>
        )}
        <Button variant="ghost" className="text-sm" icon={<Smartphone className="h-4 w-4" />} onPress={() => setMode('pair')}>
          {t('usePhone')}
        </Button>
        <Button
          variant="ghost"
          className="text-sm"
          icon={<FileUp className="h-4 w-4" />}
          onPress={() => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = '.m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain';
            inp.onchange = async () => {
              const f = inp.files?.[0];
              if (!f) return;
              try {
                const txt = await f.text();
                const cnt = await addM3uFile(f.name, txt);
                toast(`✓ ${f.name} (${cnt} ${t('m3uAddedCount')})`);
              } catch (err) {
                toast(err instanceof Error ? err.message : t('m3uReadError'), 'err');
              }
            };
            inp.click();
          }}
        >
          {t('uploadM3u')}
        </Button>
      </Zone>
      {mode === 'qr' && <QrScan onClose={() => setMode('none')} onResult={(v) => submit(v)} />}
      {mode === 'pair' && <Pair onClose={() => setMode('none')} onResult={(v) => submit(v)} />}
    </div>
  );
}

function QrScan({ onResult, onClose }: { onResult: (v: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  // live camera needs https (or localhost); on http://192.168.x.x we take a photo instead
  const [photo, setPhoto] = useState(() => !window.isSecureContext || !navigator.mediaDevices?.getUserMedia);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (photo) return;
    let scanner: { start(): Promise<void>; destroy(): void } | null = null;
    let alive = true;
    import('qr-scanner').then(({ default: QrScanner }) => {
      if (!video.current || !alive) return;
      scanner = new QrScanner(video.current, (r: { data: string }) => {
        scanner?.destroy();
        onResult(r.data);
      }, { highlightScanRegion: true, returnDetailedScanResult: true }) as any;
      scanner!.start().catch(() => alive && setPhoto(true));
    });
    return () => {
      alive = false;
      scanner?.destroy();
    };
  }, [onResult, photo]);

  const takePhoto = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.setAttribute('capture', 'environment');
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      setBusy(true);
      try {
        const { default: QrScanner } = await import('qr-scanner');
        const r = await QrScanner.scanImage(f, { returnDetailedScanResult: true });
        onResult(r.data);
      } catch {
        toast(t('qrNotFound'), 'err');
      } finally {
        setBusy(false);
      }
    };
    inp.click();
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-6">
      <div className="w-full max-w-sm text-center">
        {photo ? (
          <div className="rounded-3xl bg-white/5 p-8">
            <Camera className="mx-auto h-14 w-14 text-white/70" />
            <p className="mt-4 text-white/70">{t('qrPhotoHint')}</p>
            <Button autoFocus className="mt-6 w-full py-4 text-lg" icon={busy ? <Spinner className="h-5 w-5 text-black" /> : <Camera className="h-5 w-5" />} onPress={takePhoto}>
              {t('qrTakePhoto')}
            </Button>
          </div>
        ) : (
          <video ref={video} className="aspect-square w-full rounded-3xl object-cover" />
        )}
        <Button variant="glass" icon={<X className="h-5 w-5" />} className="mt-4 w-full" onPress={onClose}>
          {t('back')}
        </Button>
      </div>
    </div>
  );
}

/** Progress of the automatic BDIX server search. */
export function DiscoveryBar() {
  useLang();
  const d = useStore((s) => s.discovery);
  const pct = d && d.total ? Math.round((d.done / d.total) * 100) : 0;
  return (
    <div className="rounded-2xl bg-bd-green/10 px-4 py-3 text-sm text-bd-green">
      <div className="flex items-center gap-3">
        <Radar className="h-5 w-5 animate-pulse" />
        <span className="flex-1">
          {t('discovering')}
          {d ? ` · ${d.done}/${d.total}` : '…'}
        </span>
        {d && <span className="font-semibold">{d.found} {t('foundSoFar')}</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-bd-green transition-all duration-500" style={{ width: pct + '%' }} />
      </div>
    </div>
  );
}

/** TV shows a QR + code; the phone opens it and pastes the link; the TV adds it. */
function Pair({ onResult, onClose }: { onResult: (v: string) => void; onClose: () => void }) {
  const [code, setCode] = useState<string>();
  const [img, setImg] = useState<string>();
  const onResultRef = useRef(onResult);
  const onCloseRef = useRef(onClose);
  onResultRef.current = onResult;
  onCloseRef.current = onClose;
  useEffect(() => {
    let alive = true;
    let timer: number;
    directory.newPair().then(async (p) => {
      if (!alive) return;
      if (!p?.code || !/^[A-Z0-9]{4,8}$/i.test(p.code)) {
        toast(t('pairFailed'), 'err');
        return onCloseRef.current();
      }
      setCode(p.code);
      const QRCode = await import('qrcode');
      setImg(await QRCode.toDataURL(directory.pairUrl(p.code), { margin: 1, width: 320 }));
      const poll = async () => {
        const r = await directory.pollPair(p.code);
        if (!alive) return;
        if (r?.url) {
          onResultRef.current(r.url);
          onCloseRef.current();
        } else {
          timer = window.setTimeout(poll, 3000);
        }
      };
      poll();
    }).catch(() => {
      // no internet / directory unreachable: say so instead of an empty white box
      if (!alive) return;
      toast(t('pairFailed'), 'err');
      onCloseRef.current();
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return (
    <div className="mt-5 flex flex-col items-center gap-4 rounded-2xl bg-white p-6 text-center text-black sm:flex-row sm:text-left">
      {img ? <img src={img} alt="QR" className="h-44 w-44" /> : <div className="grid h-44 w-44 place-items-center"><Spinner className="h-8 w-8 text-black" /></div>}
      <div>
        <QrCode className="mb-2 h-6 w-6" />
        <p className="font-semibold">{t('usePhoneHint')}</p>
        {code && <p className="mt-3 text-3xl font-black tracking-[.3em]">{code}</p>}
        <button onClick={onClose} className="mt-3 text-sm underline opacity-60">
          {t('back')}
        </button>
      </div>
    </div>
  );
}

export function Servers() {
  useLang();
  const allServers = useStore((s) => s.servers);
  const servers = allServers.filter((x) => x.enabled !== false || x.admin);
  const catalog = useStore((s) => s.catalog);
  const channels = useStore((s) => s.channels);
  const scan = useStore((s) => s.scan);
  const isp = useStore((s) => s.isp);
  const disc = useStore((s) => s.discovery);

  useEffect(() => {
    void syncAdminNow();
  }, []);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const tt of catalog) for (const src of tt.sources) m.set(src.serverId, (m.get(src.serverId) ?? 0) + 1);
    for (const c of channels) m.set(c.serverId, (m.get(c.serverId) ?? 0) + 1);
    return m;
  }, [catalog, channels]);
  const sorted = [...servers].sort(
    (a, b) =>
      Number(b.enabled !== false && !!b.reachable) - Number(a.enabled !== false && !!a.reachable) ||
      Number(b.enabled !== false) - Number(a.enabled !== false) ||
      (a.latencyMs ?? 9e9) - (b.latencyMs ?? 9e9),
  );
  const online = servers.filter((s) => s.enabled !== false && s.reachable).length;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-6 md:px-8 md:pt-10">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black md:text-4xl">{t('servers')}</h1>
          <p className="mt-1 text-white/55">
            {isp ? isp + ' · ' : ''}
            {online} {t('serversOnline')}
          </p>
        </div>
        <Button variant="glass" icon={<RefreshCw className={`h-4 w-4 ${scan.active ? 'animate-spin' : ''}`} />} onPress={() => refresh(true)} className="shrink-0 text-sm">
          <span className="hidden sm:inline">{t('rescan')}</span>
        </Button>
      </div>
      <AddServerBox />
      <div className="mt-4">
        {disc?.active ? (
          <DiscoveryBar />
        ) : (
          <Button variant="ghost" className="text-sm" icon={<Radar className="h-4 w-4" />} onPress={() => discover(true)}>
            {t('findAgain')}
          </Button>
        )}
      </div>
      {scan.active && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-bd-green/10 px-4 py-3 text-sm text-bd-green">
          <Spinner className="h-4 w-4 text-bd-green" /> {t('scanning')}: {scan.server} · {scan.items}
        </div>
      )}
      <Zone className="mt-6 space-y-2">
        {sorted.map((s) => {
          const isOff = s.enabled === false;
          let hostStr = s.url;
          try {
            hostStr = new URL(s.url).host;
          } catch {}
          return (
            <div key={s.id} className={`flex items-center gap-3 rounded-2xl bg-white/5 p-3 pl-4 ${isOff || s.reachable === false ? 'opacity-45' : ''}`}>
              {isOff ? <CircleDashed className="h-5 w-5 shrink-0 text-white/40" /> : s.reachable === undefined ? <Spinner className="h-5 w-5" /> : s.reachable ? <CheckCircle2 className="h-5 w-5 shrink-0 text-bd-green" /> : <CircleDashed className="h-5 w-5 shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold">{s.name}</span>
                  <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-white/70">{KIND_LABEL[s.kind] ?? s.kind}</span>
                  {s.admin && <span className="shrink-0 rounded-md bg-bd-green/20 px-1.5 py-0.5 text-[0.625rem] font-semibold text-bd-green">{t('defaultTag')}</span>}
                </div>
                <div className="truncate text-xs text-white/45">
                  {hostStr}
                  {isOff ? ` · ${t('disabledStatus')}` : s.reachable ? ` · ${s.latencyMs ?? 1} ms · ${counts.get(s.id) ?? 0} ${t('items')}` : s.reachable === false ? ` · ${t('notReachable')}` : ''}
                </div>
              </div>
              {s.admin ? (
                <F
                  onPress={() => toggleServer(s.id, isOff)}
                  title={isOff ? t('enableTag') : t('disableTag')}
                  className={`flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold ${isOff ? 'bg-white/10 text-white/70' : 'bg-bd-green/20 text-bd-green'} hover:bg-white/20 [&.is-focused]:bg-white [&.is-focused]:text-black`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {isOff ? t('enableTag') : t('enabledTag')}
                </F>
              ) : (
                <>
                  <F onPress={() => rescan(s.id)} title={t('rescan')} className="grid h-10 w-10 place-items-center rounded-xl text-white/60 hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black">
                    <RefreshCw className="h-4 w-4" />
                  </F>
                  <F onPress={() => removeServer(s.id)} title={t('remove')} className="grid h-10 w-10 place-items-center rounded-xl text-white/60 hover:bg-red-500/20 hover:text-red-300 [&.is-focused]:bg-red-500 [&.is-focused]:text-white">
                    <Trash2 className="h-4 w-4" />
                  </F>
                </>
              )}
            </div>
          );
        })}
      </Zone>
    </div>
  );
}
