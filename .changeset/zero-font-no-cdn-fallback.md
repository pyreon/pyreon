---
'@pyreon/zero': minor
'@pyreon/create-zero': patch
---

`fontPlugin` (`zero({ font: { google } })`) no longer falls back to the Google Fonts CDN by default when a production build cannot download the fonts (#4993). `font.onFetchError` now defaults to `'error'`. A build that cannot self-host fails with a `[Pyreon]` error that names the fixes: build again with network access, vendor the font files (`.woff2` in `public/fonts/`, declared as `font: { local: [...] }`, or `?font` imports), or opt in to the CDN. Until now the build passed with a warning and its HTML linked `fonts.googleapis.com`. That sent every visitor's IP address to Google, which a 2022 German court ruling held to breach the GDPR without consent. It was also blocked by any CSP that does not list Google's hosts, and the font swap shifted layout.

The download is sturdier and stricter:

- It makes up to 4 attempts (3 retries), waiting 1 s, 3 s and 9 s between them, inside the 60 s deadline.
- A 200 that is not a usable stylesheet counts as a failure and is never cached: an empty body, a proxy's HTML block page, or CSS with no `@font-face` or font file. A poisoned cache entry from an earlier build is dropped. Before, an empty 200 linked the Google CDN even under `'error'`.
- Google URLs reach the HTML only by choice: in dev, with `selfHost: false`, or through the explicit fallback.
- The download cache defaults to `node_modules/.cache/zero-fonts`, which a fresh install, a new CI runner or a new Docker layer does not keep. `PYREON_FONT_CACHE_DIR` moves it to a directory CI can cache or an image can carry.
- `PYREON_FONT_FETCH_ERROR=fallback|error` sets `onFetchError` from the environment, for CI or air-gapped builders. An explicit option wins over it.

**Breaking for builds that relied on the fallback**: offline, air-gapped or flaky build machines now fail instead of shipping CDN fonts.

Upgrade: manual — to keep the old behaviour set `font: { onFetchError: 'fallback' }` (or PYREON_FONT_FETCH_ERROR=fallback in the build environment), or `selfHost: false` to always link the CDN; in CI, cache a directory and point PYREON_FONT_CACHE_DIR at it so a provider blip does not fail the build.

`zero dev` is unchanged: it never downloads and links the Google CDN. A self-hosted build's HTML has no stylesheet, preconnect or dns-prefetch to a Google host. New `create-zero` apps keep their Google fonts. Their config now says that the production build downloads the fonts once and what to do offline.
