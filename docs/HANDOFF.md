# Janala — where things stand (2 Dec 2026)

Read this first in a new Claude chat.

## Live
- Site + downloads + auto-update: https://janala.janala-bd.workers.dev (web 0.2.41, Android APK level 5 = 0.5.0, Windows exe, Mac zip)
- Directory + online Stremio addon: https://janala-directory.janala-bd.workers.dev/stremio/manifest.json (v1.3.0)
- D1 database `janala` (69e52423-7ce9-4bfc-a6f6-6e3650cb24f5): servers, reach, addon_titles/addon_streams (~370 Taltola titles), addon_channels (empty yet)
- Addon submitted to stremio-addons.net (pending review). Official Stremio publish (stremio.github.io/stremio-publish-addon) said "too many addons published" — retry.

## Done today
- Android: VLC-engine player (JanalaVlcActivity, libvlc-all 3.6.0, ARM only), ExoPlayer fallback; permanent signing key; APK served in 20 MiB parts by site/src/worker.js
- Phones + PCs share catalog and live TV channels with the online addon (apps/web/src/lib/shelf.ts, apps/hub/src/shelf.ts)
- Addon: IMDb (tt) stream lookup, live TV catalog (shown only once channels exist), video-only filter
- Home: pin rows in Settings ("Home-এ সবার ওপরে"), learned row order
- Stricter IMDb matching; site guides for Stremio, Mac, iPhone, Samsung/LG

## Next
1. Live TV on the home ISP — fixed in code, needs a real test on the home PC/phone:
   - The panel (10.99.99.99) is fine: /api/channels works, streams are normal HLS (H.264/AAC, CORS *), session lasts ~3 h and is required (403 without it).
   - Cause: Live page listed channels from every saved server, also ones unreachable on this network (other ISP), and "first server wins" picked them → off air. Now only enabled + reachable servers, fastest first; on error: fresh session once → same channel on next server → off air.
   - Autoplay blocked by TV/phone browsers → starts muted with a "tap for sound" button. Bangla-only channel names no longer collapse into one.
   - Channel sharing no longer sends session links to the directory (core `hasPersonalToken`).
   - Stremio live TV still open: the online addon can't use session links. Idea: Hub endpoint /live/<server>/<channel> that 302s to a fresh session URL, used by the local (this PC) addon.
2. Samsung TV app — installed and working on the user's TV (UA43RU7100, 2019, Tizen 5.0 ≈ Chrome 63, 2 GB RAM):
   - Install: TV Developer Mode (Apps → 12345, Host PC IP) + Apps2Samsung (github.com/Apps2Samsung, win-x64.msi) → "Install a file…" → build/tizen zipped as Janala.wgt. USB (userwidget) works only for Samsung-store packages.
   - CI now ships `Janala-Samsung.wgt` (contents at the top level, version = APP_VERSION) and `Janala-LG.ipk` (scripts/package-tv.mjs); the site offers both. A user-made .wgt from the old zip (nested tizen/ folder) opened to a blank screen. Apps2Samsung signs with the user's Samsung-account certificate on first install (that's how newer TVs accept it). config.xml required_version 4.0 → 2018+ TVs.
   - Old-engine fixes (apps/web/postcss.config.js + styles.css `html.lite`): rgb()/inset/min()/max()/:where()/gap fallbacks, aspect-ratio padding fallback, button grid → flex, AbortController polyfill (main.tsx), XHR client on Tizen/webOS (lib/http.ts), Tizen media keys registered.
   - Lite mode (isOldEngine): no background trailers/blur/animations, 6 parallel server checks, scan 1 server at a time, newest 2000 titles per server.
   - TV UX: menu opens pages on focus (not Live/Search), text boxes reachable (FocusWrap), player ← → move between buttons when the bar is shown, seek bar with hold-to-jump-faster, subtitle/audio menu (active = red ✓, cursor = white).
   - Live TV on TV: always full screen, ← → change channel, ↑ ↓ OK show a bottom bar (big categories + compact channel row), RETURN hides it, remembers last channel/category.
   - Voice: 2019 Samsung gives apps no remote mic (VoiceInteraction API is 2021+). Only the Samsung keyboard's own mic (hold 🎤) works; the search page says so. User wants better Bangla/Hindi voice — Android TV stick is the real fix; phone-mic relay was declined (mom has no phone).
   - Open: covers missing on TV (suspect old TLS roots; https→http fallback added + Settings → Connection check — get the user's result). TV app has no auto-update yet (reinstall .wgt each time).
3. Retry official Stremio publish; watch stremio-addons.net review.
