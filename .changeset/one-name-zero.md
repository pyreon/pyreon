---
'@pyreon/zero': minor
'@pyreon/zero-content': minor
'@pyreon/create-zero': minor
---

One name per concept in Zero: the colour mode, rate limits, image paths

- The colour mode is called that everywhere: `colorMode`, `setColorMode`, `toggleColorMode`, `resolvedColorMode`, `initColorMode`, `ColorModeToggle`, `colorModeScript` and `setSSRColorModeDefault`, from `@pyreon/zero/color-mode` (it was `@pyreon/zero/theme`), and `zero({ colorMode: true })`. The stored key and the `data-theme` attribute are the same, so a visitor keeps the choice and your CSS keeps working.
- `rateLimitMiddleware({ windowMs, key })`: the window is in **milliseconds** (it was `window`, in seconds), and `keyFn` is `key`. The middleware throws when it is created with one of the former names, or with a `max` or `windowMs` that is not a number in range, and warns in development about a `windowMs` below 1000.
- `ogImagePath(name, { locale, outDir, format })` and `loadSearchIndex(url, { fetch })` take one options object, and `fetchFn` of `useSearch` is `fetch`.

The codemod multiplies a number that is written in `window`. A window from a variable, and every place that reads or sets one, stays as it is and is listed with the factor.

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

Upgrade: codemod one-name-per-concept
