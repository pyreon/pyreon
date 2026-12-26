---
title: "SSR vs SSG vs ISR vs SPA: how to choose a render mode for each route"
description: "Static, server-rendered, incrementally regenerated or client-only? A per-route decision table, the caching traps, and hybrid rendering code you can copy."
date: 2026-12-11
slug: ssr-vs-ssg-vs-isr-vs-spa
tags: [ssr, webdev, javascript, architecture]
cover: /blog/covers/ssr-vs-ssg-vs-isr-vs-spa.png
---

Pick the render mode per route, not per app, and decide it with one question: **is the HTML for this URL the same for every visitor, and how stale may it get?** Same for everyone and changes when you deploy: SSG. Same for everyone but changes between deploys: ISR. Different per visitor or per request: SSR. Behind a login with no search traffic: SPA is fine. Most real apps need two or three of these at once, which is why every modern meta-framework lets a route choose.

This guide explains what each mode costs, the questions that pick one, the traps that bite when you mix them, and how to declare a mode per route in a Pyreon app.

## What do SSR, SSG, ISR and SPA mean?

All four answer the same question: **when is the HTML produced, and where?**

| Mode | HTML is produced | Same HTML for everyone? | Needs a server at request time? |
| --- | --- | --- | --- |
| SSG (static site generation) | once, at build time | yes | no, any static host or CDN |
| ISR (incremental static regeneration) | on a request, then cached and refreshed in the background | yes, per cache key | yes |
| SSR (server-side rendering) | on every request | no, it can read cookies, headers, the session | yes |
| SPA (single-page application) | in the browser, from an empty shell | the shell is | no |

The first three send real HTML, so the page is readable before JavaScript runs, link previews and crawlers see content, and the browser then hydrates it. An SPA sends a shell and renders everything on the client: simple to host, but nothing meaningful arrives until the JavaScript has loaded and run.

## How do I choose a render mode for a page?

Ask these in order. The first "yes" wins.

1. **Does the page show something that depends on who is asking?** The signed-in user's name, their cart, a cookie, an `Accept-Language` header. Then it needs **SSR** (or SPA, if it does not need to be indexed).
2. **Is the page behind a login and irrelevant to search engines?** An admin panel, a dashboard. **SPA** keeps it simple and costs nothing on the server.
3. **Does the content change between deploys?** Product pages fed by a CMS, a price list, a public profile. **ISR**: serve the cached page and refresh it in the background.
4. **Otherwise: SSG.** Marketing pages, docs, blog posts, legal pages. Build once, serve from anywhere.

A typical product ends up hybrid: `/` and `/pricing` static, `/blog/**` regenerated, `/account/**` server-rendered, `/admin/**` client-only.

## How do other frameworks do per-route rendering?

The idea is the same everywhere; only the spelling differs.

- **Next.js** (App Router) decides per route segment from exports such as `revalidate`, `dynamic` and `generateStaticParams`.
- **Nuxt** uses `routeRules` in `nuxt.config`, mapping path patterns to `prerender`, `isr`, `swr` or `ssr: false`.
- **SvelteKit** uses page options exported from a route: `prerender`, `ssr` and `csr`.
- **Astro** prerenders by default in static output and lets a page opt out with `export const prerender = false`.

Two shapes, then: a declaration next to the route's code, or a central table of path patterns. Pyreon's `@pyreon/zero` supports both, with a fixed precedence.

## How do I set the render mode per route in Pyreon?

The app-wide `mode` in `zero()` is the default. Any route file can override it with a `renderMode` export, and a `_layout` export cascades to every route under it that does not declare its own:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssr' })],
}
```

```tsx
// src/routes/pricing.tsx: prerendered at build inside an SSR app
export const renderMode = 'ssg'

export default function Pricing() {
  return <h1>Pricing</h1>
}
```

```tsx
// src/routes/admin/_layout.tsx: every page under /admin ships the client shell
import { RouterView } from '@pyreon/router'

export const renderMode = 'spa'

export function layout() {
  return <RouterView />
}
```

Inside a server app, an `'ssg'` route is prerendered to a file and served static-first (a missing file falls back to SSR, never a 404). A `'spa'` route gets the client shell, and the client runs its loaders. An `'isr'` route goes through the stale-while-revalidate cache.

### Central rules instead of touching route files

When you would rather keep the policy in one place, `routeRules` maps path globs to modes. `*` matches one segment, `**` any depth, and the most specific key wins:

```ts
zero({
  mode: 'ssr',
  routeRules: {
    '/blog/**': { renderMode: 'isr' },
    '/docs/**': { renderMode: 'ssg' },
    '/admin/**': { renderMode: 'spa' },
  },
  isr: { revalidate: 300 },
})
```

The precedence is always the same: **a route file's own `renderMode` export (or its `_layout`'s) beats `routeRules`, and `routeRules` beats the app `mode`.** One resolver drives both the build and the server, so the build cannot prerender a page the server then renders differently. Every production build prints a per-route table (`○ ssg`, `λ ssr`, `⟳ isr`, `⚡ spa`), so you can read the result instead of guessing it.

### Letting the framework infer it

`zero({ mode: 'auto' })` is **experimental**. It infers each undeclared route's mode from what the file exports: a `revalidate` export means ISR, `getStaticPaths` means SSG, a `loader`, `guard`, `middleware` or `.server.ts` sibling means SSR, and anything else is SSG. Declarations and rules still win. It is a good way to see what your routes imply; for a production app, declaring modes keeps the decision in review.

## What goes wrong when you mix render modes?

### Personalized HTML in a cache

The most expensive mistake: an ISR or CDN-cached route whose HTML depends on a cookie. The cache is keyed by URL, so the first visitor's page is served to the next one. **The symptom:** a support ticket saying "I saw someone else's name in the header", which you cannot reproduce locally because your dev server does not cache.

Pyreon's runtime ISR cache keys by path plus query string (on a route with a `search`, only by what that `search` reads), and it is fail-safe twice over. A page whose render reads the visitor (a loader reading `ctx.request`, `currentRequest()`, `useCookie`, the session) is marked per-visitor and never stored, whatever the cache key. And a request that carries a `Cookie` or `Authorization` header is not cached under the default key. The build also warns about an ISR route that reads those headers.

So per-user pages are not cached at all: make them plain SSR, or keep the page the same for everyone and decide visitor-dependent redirects in route middleware, which runs in front of the cache for every request, HITs included.

The rule to keep in any stack: **if the HTML varies by request, it must not be stored under a key that does not vary the same way**, so the route should be plain SSR. The same class of leak exists in server memory too: anything a server module creates at its top level is shared by every visitor the process serves.

### A server mode on a static host

A static deploy has nowhere to run SSR. In Pyreon, declaring `'ssr'` or `'isr'` on a route inside a `mode: 'ssg'` app fails the build with a `[Pyreon] zero({ mode: 'ssg' }) builds a static deploy with no server` error that lists each offending route; raise the app mode to `'ssr'` and keep the other routes static with their own declarations.

### Dynamic routes with no list of pages

`/posts/[id]` cannot be prerendered until something enumerates the ids. Export `getStaticPaths` (or list them in `ssg.paths`); otherwise the build prints a warning that starts `[Pyreon] SSG: dynamic route` and ends `no page will be emitted for it` and emits no page for that route. **The symptom in production:** every post URL returns your 404 page while the index page lists them fine.

```ts
// src/routes/posts/[id].tsx
export const getStaticPaths = () => [{ params: { id: 'hello' } }, { params: { id: 'world' } }]
```

### A `revalidate` that has no effect

`revalidate` says how many seconds a cached page may be old. `zero({ isr: { revalidate } })` sets it for the app and `export const revalidate = 3600` for one route, which wins; `0` means never cached, and `false` means kept until you revalidate it yourself. The route's value must be written out as a number or `false`, because the build reads it from the source: `export const revalidate = ONE_HOUR` stops the build and names the route.

It works on pages that go through the cache. A prerendered page is a file, so the time does nothing there. **The symptom:** a page of an `'ssg'` route says `revalidate = 3600` and shows last week's price until the next deploy. Declare `renderMode = 'isr'` on it. The build prints a note for each such page.

*Updated for Pyreon 0.60. Before 0.57, the route's `revalidate` did not reach the runtime cache.*

## Checklist: choosing a render mode

Copy this into your route review:

- [ ] Does the HTML differ per visitor? → SSR, or SPA if it is never indexed.
- [ ] Does it change between deploys but stay the same for everyone? → ISR.
- [ ] Neither? → SSG.
- [ ] Any cached route (ISR, CDN) reading cookies or auth headers in its render? → it is SSR, or the check moves to route middleware.
- [ ] Dynamic static routes enumerate their params.
- [ ] Modes are declared per route or in one `routeRules` table, and the build's mode table matches what you expect.
- [ ] Inference (`mode: 'auto'`) treated as experimental.

Hydration is the other half of a server-rendered page: [Hydration that adopts the server DOM](https://pyreon.dev/blog/hydration-that-adopts-the-server-dom) explains what happens in the browser once the HTML arrives.

The full reference is in the [SSR, SSG and ISR guide](https://pyreon.dev/docs/guides/ssr-ssg-isr) and the [Zero docs](https://pyreon.dev/docs/zero#per-route-render-modes-hybrid-rendering). To try a hybrid app from a working starter: `npm create @pyreon/zero@latest`.
