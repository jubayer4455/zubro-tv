# Browser QA (end-to-end)

Real-browser tests that use the app exactly like a person with a phone, laptop or TV remote would.

```bash
pip install playwright && playwright install chromium
ffmpeg -f lavfi -i testsrc=size=640x360:rate=24 -f lavfi -i sine -t 90 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest /tmp/sample.mp4
MOCK_VIDEO=/tmp/sample.mp4 npm run mock &          # fake BDIX servers + playable video
npm run build -w apps/web && npm run build -w apps/hub
BDIX_DEV=1 NO_OPEN=1 node apps/hub/dist/hub.cjs &  # the app on http://localhost:7777
python3 qa/e2e.py   # 50 checks: onboarding, rows, filters, play, resume, series, live TV, search (BN/EN/HI), servers, settings
python3 qa/tv.py    # 26 checks: remote-only navigation, Samsung/LG keys, 8 screen sizes from 360px phone to 4K TV
```
