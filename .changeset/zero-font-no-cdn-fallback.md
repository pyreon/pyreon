---
'@pyreon/zero': minor
---

`fontPlugin` (`zero({ font: { google } })`) no longer falls back to the Google Fonts CDN by default when a production build cannot download the fonts (#4993). `font.onFetchError` now defaults to `'error'`. A build that cannot self-host after its retries fails with a `[Pyreon]` error that names the fixes: build again with network access (successful downloads are cached in `node_modules/.cache/zero-fonts` and reused offline), vendor the font files as `font: { local: [...] }` or `?font` imports, or opt in to the CDN. Until now the build passed with a warning and its HTML linked `fonts.googleapis.com`. That sent every visitor's IP address to Google, which a 2022 German court ruling held to breach the GDPR without consent. It was also blocked by any CSP that does not list Google's hosts, and the font swap shifted layout.

**Breaking for builds that relied on the fallback** (offline, air-gapped or flaky build machines): they now fail instead of shipping CDN fonts.

Upgrade: manual — to keep the old behaviour set `font: { onFetchError: 'fallback' }` (warn and link the Google CDN when the download fails), or `selfHost: false` to always link the CDN.

`zero dev` is unchanged: it never downloads and links the Google CDN. A self-hosted build's HTML has no stylesheet, preconnect or dns-prefetch to a Google host (now locked by a test). The docs site keeps `'fallback'` for local builds only.
