# Real BDIX server research (Dec 2026)

Inspected live from a Bangladeshi ISP connection. Every connector in `packages/core`
was written against these real response shapes.

| Server | Software | How content is listed | How a video is played | Connector |
|---|---|---|---|---|
| DhakaFlix portal `172.16.50.4` | Static portal page linking to `172.16.50.7/8/10/12/14` | Portal links → h5ai roots | Direct `.mkv/.mp4` file | `portal` → `h5ai` |
| DhakaFlix file servers `172.16.50.x/DHAKA-FLIX-x/...` | **h5ai v0.29.0** | `POST ?` JSON API `{"action":"get","items":{"href":path,"what":1}}` → `items[{href,time,size}]` | Direct file URL | `h5ai` |
| Discovery `cdn1..5.discoveryftp.net` | **h5ai** (custom AdminLTE theme) | Same h5ai API | Direct file URL | `h5ai` |
| Discovery `movies.discoveryftp.net` (DFLIX) | Custom front-end over the CDS servers above | – (we index the CDS directly) | – | `portal` |
| ICC `10.16.100.244` | "Softin Technology" FTP CMS | `dashboard.php?session=…&category=N` cards → `player.php?session=…&play=ID` | Player page contains a direct `http://10.16.100.213/....mp4` | `softin` |
| CinePlex `cineplexbd.net` | Custom PHP CMS (Tailwind) | `load_more_movies.php?offset=N`, `search_ajax.php?q=` (JSON), `category.php?category=` | `player.php?id=` → `vod.cineplexbd.net:8081/<file>.mp4/index.vtt` (nginx-vod → `index.m3u8`) | `cms` |
| BAS PLAY `10.20.30.40` | Custom PHP CMS (same family as CinePlex) | `category.php`, `tv.php`, `view.php?id=` ; `hub.php` lists partner servers | `player.php?id=` (hls.js / dash.js) | `cms` + `portal` |
| FlixHub `flixhub.net` | Laravel streaming site | `/movies?category=…`, `/tv-shows`, cards `/watch/movie/<slug>` (TMDB posters) | `/stream/movie/<slug>` (Matroska) | `flixhub` |
| LiveTV `10.99.99.99`, REDFORCE `172.20.5.50` | Flussonic + LiveTV web panel | `GET /api/channels` → `[{id,name,logo,category,url}]` (99–100 channels) | HLS `:8282/<ID>/index.m3u8?session=…` (session is short-lived → re-fetch at play time) | `livetv` |

Observations that shaped the design:

* **No server sends CORS headers** for its listings, and most are `http://` on private IPs.
  A normal hosted HTTPS website can never read them → the app must run natively
  (Android/TV/desktop) or through the local Hub.
* Most video is **x265/HEVC in MKV with AC3/EAC3 audio** → a native player (ExoPlayer,
  TV's built-in player, VLC/MX fallback) is required; a browser `<video>` alone is not enough.
* h5ai returns **modification time** for every folder → reliable "Just added" ordering
  without any central index.
* DhakaFlix stores a poster `a_AL_.jpg` inside each title folder; Discovery uses `poster.jpg`.
* Portals (DhakaFlix, BAS PLAY `hub.php`) link to *other* servers → automatic discovery.
* Session tokens (ICC, Flussonic) are **personal** and must never be shared to the
  community directory.
