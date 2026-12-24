---
'@pyreon/zero': patch
---

Images, favicons, local fonts, OG images, canonical URLs and the sitemap are right when the app has a base path, such as `base: '/app/'`, or loads its files from a CDN.

- **`?optimize` images.** The `src` and every `srcset` entry start with the base. Before, they pointed to `/assets/img/…` at the root of the host, so each optimized image was a 404. A `./` base and Vite's `experimental.renderBuiltUrl` work too, and a space in the file name no longer breaks the `srcset`.
- **Favicons.** The icon and manifest links that zero adds to the page start with the base, and the icons in `site.webmanifest` are found under every base and locale.
- **Local fonts.** A `src` such as `/fonts/brand.woff2` in `font.local` gets the base, as other files in `public/` do. A `src` that already starts with the base stays as it is.
- **`<Meta>`.** The canonical URL that comes from `origin`, `og:url`, the `hreflang` links of `i18n`, the image of `ogTemplate` and the links of `favicon` have the app's base path. If your `origin` ends with the base, nothing changes for the URLs of pages. If you added the base yourself through `ogImageDir`, remove it there.
- **`hreflang` links** name only pages of your app: `<Meta>` leaves them out when the canonical URL is on another site.
- **Sitemap, RSS feed and `llms.txt`.** `zero({ seo, ai })`, `seoPlugin()` and `aiPlugin()` add the base to `origin`, so the sitemap has the same URLs as `<Meta>`. If your `origin` ends with the base, or a path in `additionalPaths` or the feed starts with it, it is not added again. A full URL there stays exactly as you write it, also one on another site, and `exclude` finds a path that you write with the base in both forms, with the base and without it. The start page is `https://example.com/app/`, with the slash of its canonical URL. In development, `llms.txt` is also found under the base.
- **`ogImagePath()` and `faviconLinks()`** return paths with the base when you call them in a component. If you put the base in front of them yourself, remove it.
- **Dark favicons.** `<Meta favicon>` has a link for the light and the dark icon when the config has a `darkSource`, so the icon follows the theme, also when the visitor changes it. If you pass `faviconLinks()` to `useHead()` yourself, pass a function, `useHead(() => ({ link: faviconLinks(locale, config) }))`, and it does the same. For a locale with an icon of its own, `faviconLinks()` no longer names dark icons that were never made.
- **Dev server.** With a base path, optimized images and the images of `ogImagePlugin` load in development as well.
