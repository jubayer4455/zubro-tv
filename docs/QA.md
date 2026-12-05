# QA report — v0.1.0 (1 Dec 2026)

| Area | Result |
|---|---|
| Unit + connector tests (`npm test`) | **26 / 26** |
| Type checks (core, app, directory) | ✅ |
| End-to-end in a real browser (`qa/e2e.py`) | **50 / 50** |
| TV remote + responsive (`qa/tv.py`) | **26 / 26** |
| Directory API & security (local Worker + D1) | ✅ |
| Hub SSRF / LAN-only checks | ✅ |

## Bugs found by QA and fixed

| # | Bug | Impact | Fix |
|---|---|---|---|
| 1 | Back handler + app start re-registered on **every page change** | Back on the remote jumped several pages / quit the app; servers were re-scanned on every navigation (slow, wasted data) | handler & init now run once |
| 2 | Watch position saved only at second 0 | "Resume" restarted from the beginning; *Continue watching* never appeared | save every 5 s, on pause and when leaving the player |
| 3 | *Continue watching* needed ≥ 3 titles | Row hidden with 1–2 half-watched titles | row shows from 1 title |
| 4 | A dead live channel was retried endlessly | Battery/data drain, server hammering | one fresh-session retry, then "off air" |
| 5 | Filter chosen on Movies stuck on Series | Series page showed 1 title instead of all | filter resets per page |
| 6 | Episodes listed only as the series name | "Panchayat, Panchayat…" | shows "Episode 1 · title" |
| 7 | Up/Down on the TV side-menu escaped into the page | Remote users got lost | menu traps ↑/↓ |
| 8 | Focused card at the bottom partly off-screen on TV | Hard to see what's selected | focused row is centred |
| 9 | Long file names caused sideways scroll at 768 px | Tablet layout broke on title page | `min-w-0` on content column |
| 10 | Directory: some errors leaked stack traces as HTTP 500 | Ugly errors, info leak | every handler awaited → clean JSON errors |
| 11 | Directory needed a manual DB setup step | Easy to deploy wrong | tables auto-created |
| 12 | Hub `.exe` build used a wrong `pkg` flag and didn't embed the app | Windows release failed in CI | build from `package.json` config |
| 13 | Phone pairing crashed on a bad server reply | Spinner forever | clear error message |

## Known limitations (not bugs)

* Old smart TVs (Tizen ≤ 5.5, webOS ≤ 5, Chromium < 84) don't support CSS flex `gap`: spacing between cards is tighter there; everything still works.
* HEVC/AC3 files may not play in a plain browser; the app offers **Open in VLC / MX Player** (native Android player planned).
* Live channels and some CMS servers can't be verified from outside a BDIX network; they were tested against recorded copies of the real responses (`docs/server-research.md`).
