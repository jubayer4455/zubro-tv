# Deploying the community directory (free, ~10 minutes)

The directory is a tiny Cloudflare Worker + D1 (SQLite) database. The free plan is more than enough.

```bash
cd directory
npx wrangler login
npx wrangler d1 create janala            # copy the database_id into wrangler.toml
npm run db:init                            # creates the tables
npx wrangler secret put TMDB_KEY           # free key: themoviedb.org → Settings → API
npx wrangler secret put SALT               # any long random text
npx wrangler secret put ADMIN_TOKEN        # long random text (≥ 24 chars) for moderation
npm run deploy                             # → https://janala-directory.<you>.workers.dev
```

Then build the app with your URL:

```bash
VITE_DIRECTORY_URL=https://janala-directory.<you>.workers.dev npm run build -w apps/web
```

(or add `VITE_DIRECTORY_URL` as a GitHub Actions variable). Users can also change it in **Settings**.

## API

| Method | Path | What |
|---|---|---|
| GET | `/v1/servers` | public server list + per-ISP reach stats (cached 5 min) |
| POST | `/v1/servers` | `{url, kind, name, roots}`, submit a server (30/day/IP) |
| POST | `/v1/reach` | `{results:[{id, ok, kind}]}`, anonymous "works on my ISP" reports |
| POST | `/v1/report` | `{id, reason}`, report a broken/abusive server |
| GET | `/v1/meta?q=&y=&t=` | poster, backdrop, overview, rating (TMDB, cached at the edge) |
| GET | `/v1/trending` | TMDB trending this week |
| POST / GET | `/v1/pair`, `/v1/pair/:code` | TV ⇄ phone pairing |
| GET | `/v1/admin/servers?status=pending` | moderation (Bearer ADMIN_TOKEN) |
| GET / POST | `/v1/reviews` | approved website reviews / send one (moderated, contact kept private, one per contact) |
| POST | `/v1/hello` | `{dev}` random id once a day → daily active devices |
| GET / POST | `/v1/admin/reviews[/<id>]`, `/v1/admin/stats` | review moderation + daily devices (Bearer ADMIN_TOKEN); UI at the site's `/admin.html` |
| POST | `/v1/admin/servers/:id` | `{status: "verified" \| "blocked"}` |

## Moderation in one line

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://…/v1/admin/servers?status=pending
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"status":"blocked"}' https://…/v1/admin/servers/<id>
```
