---
'@pyreon/zero': minor
---

Google Fonts self-hosting now retries a failed download (3 attempts with backoff) inside its existing 60-second deadline; each failed attempt aborts its own requests. A new `font.onFetchError` option decides what happens when the download still fails: `'fallback'` (default, unchanged) warns and links the fonts.googleapis.com CDN, `'error'` fails the build with a `[Pyreon]` error. Use `onFetchError: process.env.CI ? 'error' : 'fallback'` for a build that CI measures or deploys, so a network blip on the runner cannot ship a CDN-font site whose font swap shifts layout. The docs site does this.

Upgrade: none
