# Contributing

Thanks for helping! 💚

1. `npm install`, then `npm test`. Everything runs offline against `scripts/mock-servers.mjs`.
2. **New server type?** Save a sample of its HTML/JSON (remove personal tokens), add a mock route,
   write a connector in `packages/core/src/connectors/`, register it in `packages/core/src/index.ts`, add a test.
3. **UI change?** Check it on phone (390px), laptop (1440px) and TV (`?tv` at 1920×1080). Every button must work with arrow keys + Enter.
4. Keep the app **simple for non-technical users**: one obvious action per screen, Bangla first.

Bangla translations live in `apps/web/src/lib/i18n.ts`.

By contributing you agree that your contribution is licensed under the AGPL-3.0 (see [LICENSE](LICENSE)).
