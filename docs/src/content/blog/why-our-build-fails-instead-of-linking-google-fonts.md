---
title: "Why our build now fails instead of linking Google Fonts"
description: "A self-hosted font setup has one quiet failure mode: the download fails, the build passes with a warning, and every visitor's browser starts calling a third-party CDN. Why that matters for privacy, how to check your own site in any framework, and why Pyreon 0.56 turns that warning into a build error with three clear ways out."
date: 2027-01-02
slug: why-our-build-fails-instead-of-linking-google-fonts
tags: [webdev, privacy, fonts, javascript]
cover: /blog/covers/why-our-build-fails-instead-of-linking-google-fonts.png
---

You self-host your web fonts. You checked once: the HTML has no request to a font CDN, and the files come from your own domain. Then one day the build machine cannot reach the font provider. What does your build do?

In a lot of setups, including Pyreon's until 0.55, the answer was: print a warning, link the CDN instead, and pass. The site looks the same. The CI run is green. And from that deploy on, every visitor's browser asks a third party for the fonts.

In Pyreon 0.56 that build fails. This post explains why, and how to check your own site whatever it is built with.

## What a font request gives away

A stylesheet link to a font CDN looks harmless:

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700">
```

But the browser has to fetch it, and a fetch carries the visitor's IP address, user agent and the page that asked (through the `Referer`, depending on your referrer policy) to a server you do not run. The visitor did not choose that. Often your privacy notice does not mention it either.

That is not only a theoretical concern. In January 2022 a German regional court, the Landgericht München I, held that a website which passed a visitor's IP address to Google through Google Fonts without consent had violated the visitor's rights, and ordered it to stop and pay damages ([judgment of 20 January 2022, 3 O 17493/20](https://www.gesetze-bayern.de/Content/Document/Y-300-Z-BECKRS-B-2022-N-612)). One court, one case, one country; we are not lawyers. The engineering lesson does not depend on the law anyway: if your site promises "no third-party requests", a build that silently adds one breaks the promise.

There are two practical costs too. A Content-Security-Policy that does not list the font hosts blocks the stylesheet, so the page falls back to system fonts. And the late swap from fallback to web font shifts layout.

## The failure mode: "success" that is not

Self-hosting means the build downloads the font files and serves them from your origin. The download is a network call at build time, so it can fail: an air-gapped builder, a flaky CI runner, a proxy that answers with an HTML block page.

What should happen then? There are three possible answers:

1. **Fail the build.** Nothing ships that you did not intend.
2. **Ship without the fonts.** The page uses fallback fonts; ugly, but private.
3. **Link the CDN.** The page looks right; visitors call a third party.

Option 3 is the one that keeps everyone's dashboards green, which is why it is a common default. It is also the one that changes your site's privacy behaviour without anyone deciding to. A warning in a CI log is not a decision: nobody reads the logs of a green build.

## Check your own site, whatever builds it

This takes five minutes and works for any stack:

1. **Look at the production HTML, not the dev server.** Search the built output for font hosts: `grep -rE "fonts\.(googleapis|gstatic)\.com" dist/` (adjust the folder). Dev servers often link the CDN for a fast start; what matters is what you deploy.
2. **Build with the network cut off.** Run your production build with outbound access blocked, or point the font host at nothing in `/etc/hosts`, and see what happens. A green build that now contains a CDN link is the failure mode above.
3. **Check the CSS too.** A self-hosted setup that rewrites `@font-face` URLs can leave one behind; search the built CSS for the same hosts.
4. **Watch the network panel on the live site.** Filter by domain. Every request to a host you do not run should be one you chose.
5. **Read your Content-Security-Policy.** If it lists font CDN hosts that the production HTML never needs, someone expected the fallback to happen.

## What Pyreon 0.56 does

`zero({ font: { google } })` self-hosts Google Fonts at build time: it downloads the files, writes them under your assets, inlines the `@font-face` CSS and preloads the primary subset. When self-hosting succeeds, the HTML has no stylesheet, preconnect or dns-prefetch to a Google host.

What changed in 0.56 ([#4996](https://github.com/pyreon/pyreon/pull/4996), issue [#4993](https://github.com/pyreon/pyreon/issues/4993)) is the failure path:

- **The download is retried.** Four attempts, waiting 1 s, 3 s and 9 s, inside a 60-second deadline that covers the stylesheet and every font file.
- **A 200 is not automatically a success.** An empty body, a proxy's HTML block page, or CSS with no `@font-face` counts as a failure and is never cached. A cache entry poisoned by an earlier build is dropped and downloaded again.
- **When it still fails, the build fails.** `onFetchError` now defaults to `'error'` (it was `'fallback'` up to 0.55), and the `[Pyreon]` error lists the ways forward.
- **Google URLs reach the HTML only by choice**: in dev, with `selfHost: false`, or through the explicit fallback.

One thing stays as it was, and we say so in the docs: `zero dev` never downloads: it links the Google CDN for a fast start, so your own browser does contact Google during development.

## The three ways out

When the build stops, you pick one of these, on purpose.

**1. Let the build reach the network, and keep what it downloaded.** Completed downloads are cached in `node_modules/.cache/zero-fonts`, which a fresh install, a new CI runner or a new Docker layer does not keep. Point `PYREON_FONT_CACHE_DIR` at a directory your CI caches, and a provider blip no longer fails the build.

```yaml
# GitHub Actions, for example
env:
  PYREON_FONT_CACHE_DIR: ${{ runner.temp }}/pyreon-fonts
steps:
  - uses: actions/cache@v4
    with:
      path: ${{ runner.temp }}/pyreon-fonts
      key: pyreon-fonts-${{ hashFiles('vite.config.ts') }}
```

**2. Vendor the files.** Put the `.woff2` files in `public/fonts/` and declare them as local fonts. No network at build time at all:

```ts
zero({
  font: {
    local: [{ family: 'Inter', src: '/fonts/inter-400.woff2', weight: 400 }],
  },
})
```

**3. Choose the CDN explicitly.** If linking Google is acceptable for your site, say so, and it is a decision in your config rather than an accident in your logs:

```ts
zero({ font: { google: ['Inter:wght@400;700'], onFetchError: 'fallback' } })
```

`selfHost: false` always links the CDN. For a builder where you do not want to encode the choice in the config, `PYREON_FONT_FETCH_ERROR=fallback` (or `error`) sets it from the environment, and an explicit `onFetchError` wins over it.

## The rule we took from it

A fallback that changes what your users' browsers do is not a fallback; it is a different product. When a build cannot do what the config asked, it should stop and say why, and the alternatives should be one line each. That is the same rule we try to apply everywhere in Pyreon: the safe behaviour is the default, and the other behaviour is one you can see in your code.

Start a project that self-hosts its fonts from the first build: `npm create @pyreon/zero@latest`. The full option list is on the [images and fonts docs page](https://pyreon.dev/docs/images-and-fonts).
