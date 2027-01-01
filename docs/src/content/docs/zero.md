---
title: Zero
description: Full-stack meta-framework for Pyreon applications.
---

<ProductPitch id="zero" />

<LiveDemo id="zero" />

`@pyreon/zero` is a batteries-included meta-framework for Pyreon, similar to Next.js for React or Nuxt for Vue. It provides file-system routing, SSR/SSG/ISR/SPA rendering modes, optimized components, a theme system, SEO utilities, font/image optimization, and production deployment adapters — everything you need to ship a full-stack Pyreon application.

<PackageBadge name="@pyreon/zero" href="/docs/zero" />

:::tip{title="Static Site Generation"}
This page is a quick-start + feature overview. SSG has its own dedicated reference with the full `getStaticPaths`, redirects, i18n, ISR, and adapter story — see **[SSG](/docs/ssg)**.
:::

## Installation

:::code-group

```bash [npm]
npm install @pyreon/zero
npm install -D vite
```

```bash [bun]
bun add @pyreon/zero
bun add -D vite
```

```bash [pnpm]
pnpm add @pyreon/zero
pnpm add -D vite
```

```bash [yarn]
yarn add @pyreon/zero
yarn add -D vite
```

:::

Raise `@pyreon/zero` and your other `@pyreon/*` packages together, to [one version](/docs/upgrading-to-v1#one-version-for-every-package).

`vite` is a peer dependency, and your app's `devDependencies` is the place for it. Zero builds with your app's Vite, so there is exactly one copy (a second copy under `node_modules/@pyreon/zero/node_modules/vite` is what made older versions fail with `Cannot redefine property: filter`). Nothing Zero loads at runtime imports Vite, so a deployed server installed with `--production` (as the scaffolded Dockerfiles do) runs without it.

## Quick Start

Scaffold a new project with the `create` command:

```bash
bun create @pyreon/zero my-app
cd my-app
bun install
bun run dev
```

This gives you a working application with file-system routing, SSR, and hot module replacement out of the box. The dev server defaults to port `3000`; override with `--port` or `zero({ port })`.

## Client-Safe vs Server-Only Entry Points

`@pyreon/zero` is split into a small client-safe main entry and a larger server-only entry. **This is the single most important thing to get right when importing from Zero.**

| Entry                  | Contains                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@pyreon/zero`         | Browser-safe only: `Image`, `Link`, `Script`, `Icon`, `Meta`, theme system, i18n hooks, plus types                                                          |
| `@pyreon/zero/server`  | Everything that touches `node:fs`/`node:path`: `createServer`, `createApp`, `defineConfig`, `resolveConfig`, adapters, `seoPlugin`, `aiPlugin`, fs-router helpers, `revalidateHandler` |

The server APIs (`createServer`, `defineConfig`, `seoPlugin`, `faviconPlugin`, `validateEnv`, `ogImagePlugin`, `aiPlugin`) are **not exported from `@pyreon/zero` at all** — import each from its subpath (`@pyreon/zero/server`, `/config`, `/seo`, `/favicon`, `/env`, `/og-image`, `/ai`). Importing one from the main entry is a **structural compile error** (`TS2305: '@pyreon/zero' has no exported member 'createServer'`), and no server-only code reaches the client bundle:

```ts
// ✅ client-safe
import { Image, Link, Icon, colorMode } from '@pyreon/zero'

// ✅ server-only — from the subpath
import { createServer, defineConfig } from '@pyreon/zero/server'

// ❌ compile error: TS2305 — '@pyreon/zero' has no exported member 'createServer'
import { createServer } from '@pyreon/zero'
```

A handful of features live on their own focused subpaths (so a client bundle that imports `corsMiddleware` doesn't pull in unrelated server code) — see [Subpath Exports](#subpath-exports).

## Single-instance contract

Pyreon's `@pyreon/*` packages MUST resolve to exactly one copy per heap. Multiple instances of the same package (Vite resolver divergence, sub-dep version mismatch, workspace+npm mix) break the framework's contracts silently — `runWithHooks` sets `_current` on instance A, `onMount` reads `_current` from instance B, warning storms ensue. Pyreon ships **two layers** to enforce this:

1. **Bundler prevention (default-on).** `@pyreon/vite-plugin` injects `resolve.dedupe: <all @pyreon/* + transitive>` automatically — walks `node_modules/@pyreon` for the full set (direct AND transitive deps a direct dep pulled in). Zero config; works for every Vite-driven app. Since 0.64 a server also takes every installed library that is built on Pyreon through Vite, so that Node does not load a second copy for it. Override with `PYREON_DISABLE_DEDUPE=1` only if you have a specific need to allow duplicate resolution (rare).
2. **Runtime detection (default-on).** Every `@pyreon/*` package with module-level state calls `registerSingleton(...)` at module load. If two distinct module instances of the same package register, the second registration throws an actionable `Error` naming both file paths + three concrete fixes. Demote to a warning with `PYREON_SINGLE_INSTANCE=warn`; disable entirely with `PYREON_SINGLE_INSTANCE=silent` (browser extensions, micro-frontends, nested SSR test harnesses).

One process runs one Pyreon server. A second copy of `@pyreon/runtime-server` does not load on a server, whatever `PYREON_SINGLE_INSTANCE` says, and in production also when both servers are in one file. Start each server in a process of its own, or give them one copy of the package, in the bundle or in `node_modules`. `NODE_ENV=development` and `NODE_ENV=test` allow the module to load again.

For non-Vite bundlers, you need the equivalent configuration manually:

- **Webpack / Next.js**: `resolve.alias` every `@pyreon/<name>` to a single absolute path, OR use `module.rules.resolve.symlinks: false` if your bundler resolves through a unified workspace.
- **Rollup**: `@rollup/plugin-node-resolve` + `dedupe: ['@pyreon/<name>', ...]`.
- **esbuild**: no native dedupe; use a plugin or symlinks.

`pyreon doctor --only check-dedup` audits any consumer's lockfile (`bun.lock` / `package-lock.json` / `pnpm-lock.yaml`) for `@pyreon/*` packages with more than one resolved version — surfaces duplicates BEFORE runtime detection fires.

## Configuration

Zero is configured as a set of Vite plugins in your `vite.config.ts`. The default export of `@pyreon/zero/server` is the Zero Vite plugin:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { fontPlugin } from '@pyreon/zero/font'
import { seoPlugin } from '@pyreon/zero/seo'

export default {
  plugins: [
    pyreon(),
    zero({ mode: 'ssr' }),
    fontPlugin({ google: ['Inter:wght@400;500;700'] }),
    seoPlugin({ sitemap: { origin: 'https://example.com' } }),
  ],
}
```

`zeroPlugin()` returns `Plugin[]` — the main plugin plus mode companions (the SSG plugin for `ssg` and hybrid server modes, the SSR plugin for `ssr`/`isr`) and the build-summary plugin. Vite's plugins array natively accepts nested arrays, so `plugins: [pyreon(), zero()]` works unchanged in all modes.

The options are type-checked where you write them: `zero()`'s parameter is typed, so a typo such as `mdoe` is a compile error in `vite.config.ts` — as long as `vite.config.ts` is in your `tsconfig` `include` (scaffolded apps include it). There is no separate `zero.config.ts`; nothing reads one. To build the config somewhere else, `defineConfig` is a typed identity helper:

```ts title="vite.config.ts"
import zero, { defineConfig } from '@pyreon/zero/server'

const config = defineConfig({ mode: 'ssr', adapter: 'node', port: 3000 })

export default {
  plugins: [pyreon(), zero(config)],
}
```

### ZeroConfig Options

| Option       | Type                                                                          | Default | Description                                                  |
| ------------ | ----------------------------------------------------------------------------- | ------- | ------------------------------------------------------------ |
| `mode`       | `"ssr" \| "ssg" \| "spa" \| "isr"`                                            | `"ssr"` | Global rendering mode. `zero()`'s own parameter also widens this to accept `"auto"` (EXPERIMENTAL — per-route inference, see [Per-route render modes](#per-route-render-modes-hybrid-rendering)); `ZeroConfig.mode` itself never carries `"auto"` |
| `ssr.mode`   | `"stream" \| "string"`                                                        | `"string"` | SSR output mode. `"stream"` flushes the shell first and streams Suspense boundaries — opt in with `ssr: { mode: 'stream' }`. ISR routes always render buffered (the cache stores complete responses) regardless of this setting |
| `ssg`        | `{ paths?, format?, modulePreload?, speculationRules?, viewTransitions?, cssMode?, earlyHints?, emit404?, emitRedirects?, redirectsAsHtml?, onPathError?, errorArtifact?, concurrency?, workers?, onProgress?, splitChunks?, withoutMiddleware? }` | `{}` | SSG options — see **[SSG](/docs/ssg)** |
| `isr`        | `ISRConfig` (`{ revalidate?, maxEntries?, revalidateTimeoutMs?, cacheKey?, expireOnTimeout?, store?, revalidateRequest?, tagsForRequest? }`) | —       | The page cache of `mode: "isr"` and of single routes with `renderMode = 'isr'`            |
| `routeRules` | `Record<string, { renderMode?: RenderMode; hydrate?: 'islands' \| 'app'; frame?: FramePolicy }>`  | —       | Central glob-keyed per-path overrides (`'*'` = one segment, `'**'` = any depth) of the render mode and of [islands-only hydration](#islands-only-pages-export-const-hydrate-islands). Each applies only to routes without their own export (a `_layout` export counts) — precedence is route-file export > `routeRules` > app `mode`. See [Per-route render modes](#per-route-render-modes-hybrid-rendering) |
| `security`   | `false \| { frame?, csp?, hsts?, headers? }`                                  | on      | Security headers of every answer and static file — see **[Security Headers](#security-headers)** |
| `compression`| `false \| { threshold?, encodings? }`                                         | on      | Compression of the server's answers and, on node and bun, of static files — see **[Compression](#compression)** |
| `serverIslands` | `boolean` | auto | Whether the [islands-only](#islands-only-pages-export-const-hydrate-islands) client ships server-island support. Unset, zero keeps it when the app's source or a dependency that depends on `@pyreon/server`/`@pyreon/zero` imports `serverIsland`, and compiles it out otherwise; a server island the scan cannot see (reached through a dynamic import) fails its page's render with a `[Pyreon]` error naming this option. `true` always keeps it |
| `users` | `boolean` | auto | Whether the build carries what [signing a user out](/docs/guides/signing-out) needs. Unset, the build keeps it when the app's source or a package it depends on uses `resetScope`, `<UserScope>` or `perUser`, zero's sessions or a sign-in of `@pyreon/auth` (`createAuth`, `useOidc`), when a module federation shares a `@pyreon/*` package, and whenever it [cannot tell](/docs/guides/signing-out#when-the-build-cannot-tell), and then the build log names the file; otherwise it compiles it out. If `resetScope` or `<UserScope>` ends up in the finished files all the same (from generated code, a file outside the project, or a dependency that does not list the `@pyreon/*` package it uses), or a file loads a `@pyreon/*` package from outside the build, the build fails with a `[Pyreon]` error naming this option. `true` always keeps it. `false` (since 0.62) says that nobody signs out: it is compiled out, and the build fails only when one of the two is in the finished files |
| `adapter`    | `"node" \| "bun" \| "deno" \| "static" \| "vercel" \| "cloudflare" \| "netlify" \| Adapter` | auto     | Deployment adapter (name or constructed instance, e.g. `adapter: vercelAdapter()`). When unset, the build platform is auto-detected from its env (`VERCEL` / `NETLIFY` / `CF_PAGES`) and that adapter is used — local/self-hosted builds default to `"node"` |
| `base`       | `string`                                                                      | `"/"`   | Base URL path — single source of truth (see [Base Path](#base-path)) |
| `i18n`       | `I18nRoutingConfig`                                                           | —       | Locale-prefixed route duplication at build (see **[SSG → i18n](/docs/ssg#i18n-localized-routes)**) AND request-time locale negotiation at the site root, in dev and production alike (`detectLocale`, `cookieName`) — see **[i18n](#i18n)** |
| `middleware` | `Middleware[]`                                                                | `[]`    | For `createServer({ config })`. In `zero({ ... })` it does not run: put it in `config.middleware` of `src/entry-server.ts`. The build stops when the entry does not have it (see [SSR → where configuration lives](/docs/ssr#where-configuration-lives)) |
| `port`       | `number`                                                                      | `3000`  | Dev/preview server port                                     |
| `typedRoutes`| `boolean`                                                                     | `false` | Generate `src/pyreon-routes.d.ts` so `<Link to>` autocompletes your routes — see **[Typed routes](#typed-routes)** |
| `entryClient`| `string \| false`                                                             | `'/src/entry-client.ts'` | Client entry module, auto-injected as a `<script type="module">` before `<!--pyreon-scripts-->` in `index.html`. `false` disables auto-injection (you add the `<script>` tag yourself) |
| `image`      | `ImagePluginConfig \| false`                                                  | `{}`    | Auto-wires `imagePlugin` (build-time WebP, plus AVIF when `formats` lists it, with blur/color placeholder generation for `?optimize` imports). Default `{}` means `formats: ['webp']` (no AVIF), blur placeholder, quality 80 (`imagePlugin`'s own defaults) — see **[Image Processing](#image-processing)**. `false` skips the auto-wire entirely |
| `font`       | `FontConfig \| false`                                                        | `{}`    | Auto-wires `fontPlugin` (self-hosts Google/local fonts at build time, injects preload + `font-display: swap`). Default `{}` is harmless (no fonts declared) until you pass `google`/`local` — see **[Font Optimization](#font-optimization)** |
| `seo`        | `SeoPluginConfig`                                                             | —       | Auto-wires `seoPlugin` (sitemap.xml, robots.txt, RSS) — same shape as the plugin config, no manual import. See **[SEO](#seo)** |
| `favicon`    | `FaviconPluginConfig \| false`                                                | auto    | Explicit config wires `faviconPlugin`; **omitted → file-convention auto-detect** (`src/favicon.svg` → full set, zero config); `false` disables — see **[Favicons](#favicons)** |
| `colorMode`      | `boolean`                                                                     | `false` | `true` auto-injects the pre-paint `colorModeScript` into every page `<head>` (no manual script tag) — see **[Theme System](#theme-system)** |
| `og`         | `OgImagePluginConfig`                                                         | —       | Auto-wires `ogImagePlugin` (templates + text layers → per-locale social-share images) |
| `pwa`        | `PwaConfig`                                                                   | —       | Web app manifest + generated precaching service worker (network-first HTML, cache-first hashed assets) |
| `routeOg`    | `RouteOgConfig`                                                               | —       | Per-route `export const og` images: size (default 1200×630) + `siteUrl` for absolute build-time `og:image` |
| `ai`         | `AiPluginConfig`                                                              | —       | Auto-wires `aiPlugin` (llms.txt, llms-full.txt, /.well-known/ai-plugin.json, OpenAPI spec as `openapi.json` and `openapi.yaml`; dev serves exactly the files the build emits) |
| `env`        | `Record<string, SchemaEntry>`                                                | —       | Declares the PUBLIC (`ZERO_PUBLIC_*`) env schema — a missing/invalid declared var **fails the build** (warns in dev). See **[Fail the build on a missing public var](#fail-the-build-on-a-missing-public-var-zero-env)** |
| `perfAdvisor`| `boolean \| { jsBudget?: number }`                                            | off     | Opt-in build-time per-route perf advisor — flags routes over a JS-size budget (default 150 KB) and `content-visibility: auto` without `contain-intrinsic-size`; writes `dist/_pyreon-perf-advisor.json`. Advisory only, never fails the build |
| `buildSummary`| `boolean`                                                                    | `true`  | End-of-build branded summary (client assets, server bundle, prerendered page count). `false` for minimal logs — see [Build Output](#build-output) |

`resolveConfig(userConfig?)` merges user config with the defaults above (`mode: 'ssr'`, `base: '/'`, `port: 3000`, `adapter: 'node'`). `ssr.mode` defaults to `'string'` (buffered). Streaming is opt-in: `ssr: { mode: 'stream' }`. ISR routes always render buffered, because the cache stores complete responses.

**Options are validated.** An unknown key (`adaptor`) or a bad value (`mode: 'ssgg'`) fails at startup with one `[Pyreon] Invalid zero() config` error listing every problem, with a did-you-mean suggestion. `zero()` also requires `pyreon()` (the JSX plugin) before it — a missing one is a single clear error rather than a JSX parse error per route.

### Your Vite config on the server

For `ssr`, `isr` and `ssg`, `zero build` runs Vite twice: once for the browser, once for the server. Since 0.64 both runs use everything you write in `vite.config.ts`, as the dev server does: `resolve.alias`, `define`, `css`, `json`, `assetsInclude`, `ssr`, your plugins and the rest. You write each setting once.

A value for one side only goes under `environments`:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssr' })],
  define: { __VERSION__: JSON.stringify('1.4.0') },
  environments: {
    client: { define: { __SIDE__: JSON.stringify('browser') } },
    ssr: { define: { __SIDE__: JSON.stringify('server') } },
  },
}
```

A `define` for the browser alone, such as `global: 'window'`, belongs under `environments.client` too. An alias counts on both sides. Where the browser needs another file than the server, write a small plugin with `resolveId` and `applyToEnvironment: (environment) => environment.name === 'client'`.

Two settings are often written for the browser only, and the server takes them with care:

- **`define` of the whole `process.env`** (`'process.env': {}`) stays out of a built server, which would lose `PORT` and every other variable of its host. A single name, such as `'process.env.API_URL'`, counts on both sides.
- **`experimental.renderBuiltUrl`** can answer with code, as in `{ runtime: 'window.toCdn("a.png")' }`. Code that is the same for both sides is for the browser, and the page from the server has Vite's default address there. To give the server another one, look at `ssr` in the second argument.

Two groups of settings stay with the browser and the dev server:

- **`build` and `input`** describe the files of the browser, and do not count under `environments.ssr` either. The server build takes only `assetsInlineLimit`, `assetsDir`, `cssTarget` and `cssMinify` from `build`. With them both sides write the same address for a file, as long as it has Vite's own file name: the server does not know a name from `build.rolldownOptions.output.assetFileNames`. A package that the server should load from `node_modules` belongs in `ssr.external`, not in `build.rolldownOptions.external`.
- **`server`, `preview` and `optimizeDeps`** are for the dev server and the preview.

Zero decides four things itself, because they depend on the [adapter](#deployment-adapters):

- `ssr.target` follows the adapter.
- The export conditions of its runtime are added to your `ssr.resolve.conditions`.
- A bundle for a host without `node_modules` (an edge runtime, Vercel) holds every package, also one that you name in `ssr.external`. The build tells you when that happens.
- `process.env.NODE_ENV` is `'production'`.

## Build Output

Every production build ends with a summary of what it produced, printed after the SSG prerender, SSR bundle and deploy-adapter staging have all finished. A real `zero build` of `examples/fixtures/cpa/blog` (with `NO_COLOR`), from the route-mode table to the last line:

```text
Route modes · app: ssg · 4 ssg ○
  ○ ssg  /
  ○ ssg  /about
  ○ ssg  /blog
  ○ ssg  /blog/:slug

  zero build · ssg · adapter: node

  asset                                                                                         size     gzip
  assets/index-CYPOMx4X.js                                                        entry     114.2 kB  38.3 kB
  assets/posts-C_z9lkxs.js                                                        entry       6.1 kB   2.6 kB
  assets/index-Gt2BXkg9.css                                                       entry       3.9 kB   1.2 kB
  assets/routes-CrmxT0Tt.js                                                       entry       1.0 kB    594 B
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7W0Q5n-wU.woff2                 other      85.3 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2                   other      48.4 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2JL7W0Q5n-wU.woff2                 other      25.8 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTOlOVk6OThhvA.woff2     other      21.2 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1pL7W0Q5n-wU.woff2                 other      19.0 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU.woff2                 other      18.7 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2ZL7W0Q5n-wU.woff2                 other      11.3 kB        —
  assets/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2pL7W0Q5n-wU.woff2                 other      10.3 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTNFOVk6OThhvAWV8.woff2  other       7.4 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTPlOVk6OThhvAWV8.woff2  other       5.3 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTOVOVk6OThhvAWV8.woff2  other       4.3 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTNVOVk6OThhvAWV8.woff2  other       3.9 kB        —
  assets/fonts/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxTN1OVk6OThhvAWV8.woff2  other       1.2 kB        —
  assets/_slug_-BjR9wZ5l.js                                                       js          1.2 kB    657 B
  assets/blog-DeIUpAaF.js                                                         js           876 B    498 B
  assets/about-BUwaruKX.js                                                        js           657 B    429 B
  total js                                                                        6 files   124.0 kB  43.1 kB
  total css                                                                       1 file      3.9 kB   1.2 kB
  total other                                                                     13 files  262.2 kB

  ✓ built in 555 ms · 20 assets · 8 prerendered pages (159.1 kB html)
```

- The header names what ran, with the render mode and the deploy adapter. The last line is the verdict: `✓ built` (or `✗ built with N failed pages`), elapsed time, asset count, prerendered pages and, for SSR/ISR, the server bundle size.
- **entry** marks the scripts/styles the built `index.html` loads directly (the initial payload); lazy chunks follow, sorted by gzip cost, with long tails collapsed to `+ N more`. Paths are printed whole, never truncated.
- The per-route mode table (`○ ssg · λ ssr · ⟳ isr · ⚡ spa`) prints above the summary.
- The look is the shared Pyreon CLI theme from `@pyreon/ansi` (the same as `pyreon doctor` and `pyreon-lint`): truecolor when `COLORTERM=truecolor`, 16 colours otherwise, plain when `NO_COLOR` is set, `TERM=dumb`, or output is not a TTY (`FORCE_COLOR=1` opts back in for CI log viewers, `FORCE_COLOR=3` forces truecolor). `PYREON_CLI_THEME=light` (or a light `COLORFGBG`) switches to the light-background palette.
- The summary is informational only — it can never fail a build — and prints exactly once per top-level build (zero's recursive inner sub-builds stay silent).

Opt out for minimal logs (log scrapers, size-diff tooling):

```ts
zero({ buildSummary: false })
```

### SPA apps ship without hydration code

When every page is client-rendered (`mode: 'spa'`, no `routeRules` or route file declaring another `renderMode`), a production build compiles hydration out of the client bundle: no page ever arrives with server HTML to adopt. On `examples/kanban` that is 6.6 KB gzipped (10.6%) of the initial JavaScript. Any route that can be server-rendered keeps hydration, and dev is unchanged.

The same goes for stored pages. A page that `isr` or `ssg` keeps is sent for more addresses than the one it was rendered for, and the browser hydrates it as it was rendered before it goes to its own address. An app without such a page (by `mode`, `renderMode`, `routeRules` or `createISRHandler` in `src/`) does not ship that code. If you put a page cache around the built server later, its pages stay right: one of another query is rendered again in the browser.

### Router loaders are compiled out when unused

A production build scans `src/routes`. When no route exports a `loader` and there is no `.server.ts` sibling, zero defines `globalThis.__PYREON_ROUTER_LOADERS__` as `false`, which removes the router's loader engine and loader rendering from the client bundle (0.9–1 KB gz off the initial load, measured on two example apps). Apps with loaders get `true`, which costs nothing. `zero dev` never sets it, so adding a loader never needs a restart.

A route passed to `startClient` / `createApp` by hand is not part of the scan. If one of those has a loader, the app refuses to start with a `[Pyreon]` error instead of rendering without its data. Set the value yourself and zero will not override it:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  define: { 'globalThis.__PYREON_ROUTER_LOADERS__': 'true' },
  plugins: [pyreon(), zero()],
})
```

## File-System Routing

Routes live in `src/routes/`. The file path maps directly to the URL:

| File                            | URL          |
| ------------------------------- | ------------ |
| `src/routes/index.tsx`          | `/`          |
| `src/routes/about.tsx`          | `/about`     |
| `src/routes/café.tsx`           | `/café`      |
| `src/routes/users/[id].tsx`     | `/users/:id` |
| `src/routes/blog/[...slug].tsx` | `/blog/*`    |

Parameter names may contain letters, digits, `_` and `-`: `[post-id].tsx` reads as `params['post-id']`.

### Special Files

| File           | Purpose                                                                |
| -------------- | ---------------------------------------------------------------------- |
| `_layout.tsx`  | Wraps all routes in the same directory and subdirectories              |
| `_error.tsx`   | Error boundary for the route segment                                   |
| `_loading.tsx` | Shown while the code of a page of the segment loads. While a `loader` runs, [the page before stays](/docs/router#pending-components) |
| `_404.tsx`     | Not-found page (also `_not-found.tsx`) — drives runtime + SSG 404s      |

A directory has each of them once, whatever the extension. `_layout.ts` beside `_layout.tsx`, or `_404.tsx` beside `_not-found.tsx`, stops the build and shows as an error in `zero dev`; the message names both files. Keep one of them.

A `_layout.tsx` is a frame, not a page. The address of its folder is a page when the folder has an `index.tsx`; an empty one is enough. Without it the address is not found, as any other without a file, and in development the console names the missing file. Before 0.63 it showed the empty layout. The `index.tsx` can stand in a route group of the folder as well.

:::warning{title="Don't double-mount the layout"}
fs-router emits `_layout.tsx` as a **parent route**. Do **not** also pass it via `createApp({ layout })` / `startClient({ layout })` — that mounts the layout twice. `createApp` detects this collision and ignores the explicit `layout` with a dev warning, but the correct shape is to never pass it.
:::

`startClient({ routes, trailingSlash })` (and `createApp`) forward `trailingSlash: 'strip' | 'add' | 'ignore'` to the client router (default `'strip'`). An app that is deployed as SSG directories (`<route>/index.html`, the default `ssg.format`) to a plain static host can pass `'add'`, so the URL the router writes is the one the host serves without a redirect.

`startClient({ routes, onError })` (and `startClientLazy`, `createApp`) forward `onError` to the router: it hears of a loader that throws, a route whose code did not load, and a Back/Forward step that threw. Without one, zero wires a default that logs every one of them as `[Pyreon] Navigation to "<path>" failed:` with the error, through `console.error`, in development and production alike (in development the router also prints its own, more detailed message for route code that did not load and for a Back/Forward step that threw). Pass your own to send them to an error tracker; return `false` from it to cancel the navigation of a throwing loader.

### Route Groups

Wrap a directory name in parentheses to group routes without affecting the URL:

```
src/routes/
  (auth)/
    login.tsx    → /login
    register.tsx → /register
  (marketing)/
    pricing.tsx  → /pricing
```

Groups are URL-invisible but they are **real route-tree boundaries** — a group can
carry its own `_layout.tsx` / `_error.tsx` / `_loading.tsx` that scope to exactly
the group's routes, nested under the root layout:

```
src/routes/
  _layout.tsx          → wraps everything
  index.tsx            → /          (root layout only)
  (app)/
    _layout.tsx        → wraps only the group's routes
    dashboard.tsx      → /dashboard (root layout → app layout → page)
  (marketing)/
    pricing.tsx        → /pricing   (root layout only — no group layout here)
```

This is the canonical "different chrome per section, same URL space" shape: an
authenticated `(app)` shell and a public `(marketing)` shell without `/app/` or
`/marketing/` URL prefixes. Sibling groups are fully isolated — each group's
specials apply only to its own subtree.

An address without a page belongs to no group. So when a group has a `_404.tsx`, that page shows for every such address, in the layout of the group. What a loader does not find belongs to its page: since 0.63 its `notFound()` shows the nearest `_404.tsx` of the layouts that the page stands in, and never that of a layout that the page does not stand in. When the guard of the group refuses the visitor, [the `_404.tsx` above it shows](/docs/router#the-_404tsx-convention-no-route-matched) (since 0.63).

### Virtual Modules

The plugin generates three virtual modules you import in your entry files:

```ts
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
```

Add their types to `env.d.ts`:

```ts title="env.d.ts"
declare module 'virtual:zero/route-middleware' {
  import type { RouteMiddlewareEntry } from '@pyreon/zero'
  export const routeMiddleware: RouteMiddlewareEntry[]
}
```

### Typed routes

Turn `typedRoutes` on and `<Link to>` (and any `RouteHref`-typed API) autocompletes
your real route paths and rejects typos at compile time — the TanStack-Router / SvelteKit
/ Next-typed-routes bar, built on the standard module-augmentation pattern.

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ typedRoutes: true })],
}
```

The plugin scans your **page** routes (layouts, `_error`, `_loading`, `_404` are skipped —
they have no navigable path) and writes `src/pyreon-routes.d.ts`, regenerated on route
add/remove. Your `tsconfig` `include: ["src"]` picks it up automatically:

```ts
// src/pyreon-routes.d.ts — auto-generated, do not edit
declare module '@pyreon/zero' {
  interface RegisteredRoutes {
    '/': Record<string, never>
    '/about': Record<string, never>
    '/posts/:id': { id: string }
  }
}
export {}
```

```tsx
<Link to="/posts/42" />           // ✓ concrete path matches the `/posts/:id` pattern
<Link to="/postz/42" />           // ✗ type error — unknown route (did you mean /posts/:id?)
<Link to={dynamicPath} />         // ✓ dynamic string, no cast
<Link to="https://elsewhere.com" />{/* ✓ external URL — auto target="_blank" rel="noopener noreferrer" */}
```

`href` is validated by `CheckHref` (a strict superset of `string`): registered routes
(including concrete paths matching a `:param` pattern via `InterpolateRoute`) and external
URLs are accepted, a mistyped internal path is a compile error, and any runtime `string`
still flows through with no cast. External links are also auto-handled at runtime — see
**[`<Link>` external links](#link-external-links)**.

Add the generated file to `.gitignore` — it's build output. `RouteParams<'/posts/:id'>` is
typed as `{ id: string }`. Off by default (no surprise file writes); until codegen runs,
`href` stays `string`, so existing code never breaks.

```text title=".gitignore"
src/pyreon-routes.d.ts
```

## Route Module Exports

Each route file can export any combination of:

```tsx
// src/routes/users/[id].tsx

// Required: the page component. Read loader data with useLoaderData(), a
// reactive accessor — call data() where the value is used. The component
// receives { params, query, meta }, never the data itself.
// Keep `props` whole: destructuring it captures the values once.
import { useLoaderData } from '@pyreon/router'

export default function UserPage(props) {
  const data = useLoaderData()
  return (
    <div>
      User {props.params.id}: {data().name}
    </div>
  )
}

// Optional: server-side data loading
export async function loader({ params, query, request, signal }) {
  const user = await db.users.findById(params.id)
  return { name: user.name }
}

// Optional: per-route middleware (@pyreon/server signature). Server only: the
// browser's copy of this file does not have it (see below).
export const middleware = (ctx) => {
  if (!ctx.req.headers.get('authorization')) return new Response('Unauthorized', { status: 401 })
}

// Optional: navigation guard. It runs on the server too, for the page render
// AND for every client navigation's /_pyreon/data request: `false` there
// answers 403 (the server loader is unreachable), a thrown `notFound()` 404,
// any other throw 500. A guard
// that reads browser-only state must PASS on the server (`isServer || …`);
// protect the data in the server loader or `middleware`. It does NOT run for
// actions, API routes or server-island fragments: only `middleware` gates those.
export function guard({ params }) {
  return params.id ? true : '/404'
}

// Optional: head/meta tags
export const meta = { title: 'User Profile', description: 'View user profile details' }

// Optional: per-route error boundary component — overrides the nearest
// `_error.tsx` for THIS route only. Receives { params, query, meta, error }.
export function error(props) {
  return <p>Couldn't load user {props.params.id}: {props.error.message}</p>
}

// Optional: per-route rendering mode override
export const renderMode = 'ssr' // "ssr" | "ssg" | "spa" | "isr"

// Optional: static HTML plus its islands, without starting the app
// (see "Islands-only pages" below)
export const hydrate = 'islands' // "islands" | "app"

// SSG-only: enumerate concrete params for a dynamic route
export const getStaticPaths = () => [{ params: { id: 'a' } }, { params: { id: 'b' } }]

// ISR: for how many seconds the cached page is fresh (0: never cached, false: until you revalidate it)
export const revalidate = 60

// Loader cache controls
export const loaderKey = ({ params }) => `user-${params.id}`
export const gcTime = 0 // disable loader caching for auth-gated routes

// Let the prefetch of a `<Link>` run this route's `loader` (default: it loads
// code only). Must be the literal `true`/`false`. Set it only when the loader
// is safe for a visitor who may never open the page or whom its guard
// refuses: idempotent, no side effects, access checked at the data source.
// A `.server.ts` loader is never prefetched.
export const prefetchLoader = true

// What the query may hold: any synchronous Standard Schema, or a function, in
// `defineSearch` of @pyreon/router. The loader gets it as `ctx.search`, the
// component from `useSearch()` or, to write it, from `useUrlState(search)`.
// A `_layout`'s holds for its pages.
export const search = defineSearch(s.object({ tab: s.enum(['posts', 'about']).default('about') }))
```

### What the browser gets of a route file

A route file runs on both sides: the server renders it, the browser hydrates it. Three exports are for the server alone, `middleware`, `getStaticPaths` and `og`, and the browser's copy of the file does not have them. Zero takes them out together with the imports and declarations of the file that only they used, in `zero dev` and in a build alike. So a gate may import server code:

```tsx title="src/routes/members/_layout.tsx"
import { RouterView } from '@pyreon/router'
import { requireUser } from '@pyreon/zero/session'

export const middleware = requireUser({ redirectTo: '/login' })

export function layout() {
  return <RouterView />
}
```

- Every other export runs or is read in the browser too, `loader` and `guard` included. Put a loader that needs a database or a secret into the page's `.server.ts` file ([Server Loaders](#server-loaders)). An `action` keeps its reference for `<Form>`; its handler is taken out.
- What the component or the loader uses as well stays, and so does an import without names (`import './members.css'`). A top-level declaration that nothing refers to stays too, with what it uses, because it runs: `const stats = init(env.KEY)`. A `const` or a helper that an action's handler uses stays as well: put it into a server-only file.
- Give the gate's imports names of their own. Zero compares names, not scopes: when the gate imports `db` and the component has a prop or a variable called `db`, the import stays in the browser's copy.
- Keep the gate in a file of its own, and name what you re-export: `export { middleware } from './gate'` is taken out. `export * from './gate'` is loaded as it is, and `export { layout, middleware } from './shared'` still loads all of `./shared` for the `layout`, with the imports of the gate.
- A file without a page component (a default export, or `layout`) is a helper and stays whole.

**Which `middleware` runs where.** The `middleware` export of a route file runs on the server only. A `guard`, and `middleware` on a route record that you write by hand, run on the server and again in the browser for the first page: write them so that a second run changes nothing. See [the first page of a server-rendered app](/docs/router#the-first-page-of-a-server-rendered-app).

`getStaticPaths`, `revalidate`, `loaderKey`, `gcTime` and `prefetchLoader` are documented in depth in the **[SSG reference](/docs/ssg)** (the first two) and **[router docs](/docs/router)** (the last three; `prefetchLoader` under [Prefetch Strategies](/docs/router#prefetch-strategies)).

**`search`: one rule for the loader, the page and the address bar.** The router reads the address with it before middleware, guards, the loader and the component ([how it works](/docs/router#search)). The loader is cached under what it gives, a page of [ISR](#isr-incremental-static-regeneration-runtime) is stored under it, and a prerendered page is the one of the empty query. An address without a required key is answered like a path without a page: by the nearest `[...slug].tsx`, else by your 404 page. In development the console and the 404 page name the key. The name `search` is common, so only what `defineSearch` made counts. A plain function fails the route scan, a plain schema makes its page not found at every address, and both texts name `defineSearch`; any other export of that name, a signal for example, is ignored, with a warning in development. When `search` refuses the empty query, an `ssg` route has no page: the build reports the same text and writes no file.

A lazy page's `search` stays in the page's own chunk: the generated route record carries a function that imports it, and the router loads it in one preparation step every pipeline runs before route middleware, guards and loaders (a click, and a deep link on the server and the hydrating client), and before the page renders. A chunk that fails to load fails the navigation and commits nothing of the route (a stale chunk after a deploy loads the page as a document instead). The app entry gains only that resolver, and the page module runs once, as written. `search` must be a named export: inside the default export (`definePage({ search })`) it is a build error that tells you what to write.

**Route files are checked when the routes module loads.** A `_layout` that exports only `default` (layouts are read from the named `layout` export), a `loader` whose value is not a function, or a second [special file](#special-files) of the same kind in one directory fails with a `[Pyreon] Invalid route file(s)` error naming the file; a route file with no default export (often a colocated helper) logs a warning naming it. A page's own `export function error()` is its error component with or without a `_error.tsx` in the directory (the directory file is the fallback).

### Loader Context

The `loader` receives a `LoaderContext` (re-exported from `@pyreon/router`):

| Property  | Type                     | Description                                                       |
| --------- | ------------------------ | ----------------------------------------------------------------- |
| `path`    | `string`                 | The routed path of the page the loader runs for, without the base and the query (the path guards see). Take the page's locale from it: see [The routed locale](#the-routed-locale-is-the-apps-locale) |
| `params`  | `Record<string, string>` | Dynamic route parameters                                          |
| `query`   | `Record<string, string>` | URL search parameters. A route with a [`search`](/docs/router#search) gets `search`, the checked values, instead                                             |
| `request` | `Request \| undefined`   | The incoming HTTP request — populated only on the server with a request (SSR, ISR, the data endpoint); `undefined` in the browser and in an SSG build. Reading it makes the page per-visitor (see below) |
| `signal`  | `AbortSignal`            | Abort signal for cancellation                                     |

Throw `redirect(url, status?)` from `@pyreon/router` inside a loader to redirect before the layout renders — handled at SSR, CSR, **and SSG** (see [SSG → Loader redirects](/docs/ssg#loader-redirects)).

**A loader that reads `request` makes its page per-visitor.** Reading `ctx.request` (destructuring `{ request }` or spreading the context included) counts as reading `currentRequest()`: the loader's data can depend on what this visitor sent, so the response gets `Cache-Control: private` and `x-pyreon-per-visitor: locals`, and ISR neither stores the page nor serves it from the cache, whatever the `cacheKey`. Even a read of `request.url` counts; read `path`, `params` and `query` instead. A loader that never reads `request` leaves the page cacheable. To keep an ISR page cached while gating it on the visitor, decide in route middleware (`requireUser`, a redirect): it runs in front of the cache for every request, HITs included, and makes the page per-visitor only when it puts visitor data in `ctx.locals`. A signed session (`sessionMiddleware`) with data in it is such visitor data, so that visitor gets a fresh page.

## Rendering Modes

### `index.html`

Every page is written into the project's `index.html`. Three comments say where its parts go:

```html title="index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <!--pyreon-head-->
  </head>
  <body>
    <div id="app"><!--pyreon-app--></div>
    <!--pyreon-scripts-->
  </body>
</html>
```

Since 0.62 dev, the static build and the built server follow one rule for a comment that is missing: the head tags go before `</head>`, the page inside the element with `id="app"` (in place of what it holds), the scripts before `</body>`. When a part has no place, for example with neither `<!--pyreon-app-->` nor an element with `id="app"`, the build stops, and dev answers, with an error that names the comment to add. `mode: 'spa'` needs none of the comments; an `index.html` without `<!--pyreon-scripts-->` holds the script tag of the client entry itself, in every mode.

### The stylesheets of a page

A layout, a page or a component imports a stylesheet, and the HTML of every page that uses it links the file:

```tsx title="src/routes/members/index.tsx"
import './members.css'

export default function Members() {
  return <main class="members">…</main>
}
```

Since 0.62 a built page links what its layouts and the page itself import, with everything that those import, and the stylesheets of the islands that it shows, so it has its styles from the first paint and without JavaScript. That holds for prerendered pages, for server-rendered ones (string, streaming, ISR), for error pages and the not-found page. The stylesheets of other pages are not among them.

- **Order.** The client entry, the layouts, the page, its islands. What a file imports comes before its own rules. A click in the app adds the stylesheets of the next page in the same order. When every page is islands-only and a page imports the same stylesheet as one of its islands, those rules come again with the island, after the page's own: import the stylesheet in the page only, or give the page's rule more weight (`main .card`).
- **Once.** The app in the browser finds the links of the HTML: it asks for no file twice, and the links stay when the page changes.
- **Layouts.** The layouts, the error pages and the not-found page load with the list of routes, so their styles are one file, on every page.
- **Islands.** A page links the stylesheets of the islands that are in its HTML, also of one with `hydrate: 'never'`, and of no others that its code only imports. In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded.
- **`lazy()` components.** A stylesheet that only a `lazy()` component imports comes with the script of that component. Where the script may never load, the HTML links it as well: anywhere on a page with `hydrate = 'islands'`, in its layouts too, and in an island that waits for an interaction or a media query, or never starts.
- **Loaders.** Write the import into the call, `lazy(() => import('./Map'))` and `island(() => import('./Counter'))`. The build does not follow a loader that a variable holds.
- **Hints.** `ssg: { earlyHints: true }` names the stylesheets of a page as well.
- **Your own server entry.** `createServer` links the stylesheets. A `src/entry-server.ts` that answers without it gives [`clientStyles`](/docs/server#stylesheets-of-the-built-client) to its own `createHandler`. When every page is islands-only, no script brings the stylesheets either, and the build says so.

A page with `renderMode = 'spa'` links the stylesheet of the client entry, and gets its own with its script. In dev all stylesheets come with the scripts.

### SSR (Server-Side Rendering)

The default mode. Pages are rendered on the server for every request and hydrated on the client. SSR auto-bundles the server handler to `dist/server/entry-server.js` at build time and dispatches to platform adapters (vercel / cloudflare / netlify / node / bun). See the dedicated **[SSR & ISR reference](/docs/ssr)** for the build pipeline, loaders, streaming, runtime caching, the synthetic-vs-user-entry contract, and per-platform deployment.

```ts
defineConfig({
  mode: 'ssr',
  ssr: { mode: 'stream' }, // buffered ('string') is the default for a zero() app; opt IN to streaming
})
```

### SSG (Static Site Generation)

Pages are prerendered to static HTML at build time. Ideal for content that rarely changes. SSG has a substantial feature surface — see the dedicated **[SSG reference](/docs/ssg)**.

```ts
defineConfig({
  mode: 'ssg',
  ssg: { paths: ['/', '/about', '/blog/hello-world'] },
})
```

### SPA (Single-Page Application)

Client-only rendering. The server sends a minimal HTML shell and all rendering happens in the browser.

```ts
defineConfig({ mode: 'spa' })
```

### ISR (Incremental Static Regeneration — runtime)

`mode: 'isr'` combines SSR with stale-while-revalidate **in-memory** caching at request time. Pages are served from cache and regenerated in the background after the revalidation window.

```ts
defineConfig({
  mode: 'isr',
  isr: {
    revalidate: 60, // seconds before a cached entry is considered stale
    // sharedCache: { staleWhileRevalidate: 0 }, // OPT-IN: let a CDN keep pages (read "CDN caching" below first)
    maxEntries: 1000, // LRU cap on the in-memory cache (default 1000)
    // A route with a `search` is stored per path and what the `search` reads.
    // Any other route: `url.pathname + url.search`, query strings vary the cache.
    // Cookies are NOT included by default; a credentialed request is fail-safe
    // (not cached). A page that reads the visitor is never cached, under any key.
  },
})
```

:::warning{title="ISR cache key — the fail-safe default"}
A route that declares a `search` is stored under its path and what that `search` reads of the query. Any other route is stored under `url.pathname + url.search`. Cookies and Authorization headers are NOT in the key.

**Auth-gated content is fail-safe by default.** When no `cacheKey` is configured, a request that arrives with a `Cookie` or `Authorization` header is **not cached** (a `Cache-Control: public` from middleware does not change that). So a page rendered for a signed-in visitor is never stored under the URL alone, even if nothing marked it per-visitor. This closes the case where a plain `200 text/html` personalized render (no `Set-Cookie`, no `Vary`) was previously stored under the URL alone. The build additionally warns at compile time for an ISR-mode route whose loader/middleware/guard source reads those headers without a custom `cacheKey` **function**, and the runtime fires a one-per-handler warning — in dev **and production** — the first time it refuses a credentialed request, so the misconfiguration is visible where a CMS/webhook runs.

**A page that reads the visitor is never cached, under any key.** A render that read the request (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session) or received visitor data through `ctx.locals` is per-visitor: ISR never stores it, so it is never served from the cache. A `cacheKey` function does not change that: the framework cannot know the key covers everything the render read, and `cacheKey: (req) => new URL(req.url).pathname` (a key for an app that ignores queries) would otherwise store one visitor's page for everyone. Per-user ISR entries are not supported. A personalised page is rendered for each request: serve it with `mode: 'ssr'`, or keep the page the same for everyone (gate in route middleware, which runs in front of the cache) and personalise a [server island](#server-islands).

**A page behind a route guard is rendered for every request.** That holds for a `guard` export on the page or on a layout above it, and for `beforeEnter` or `middleware` on a route record, under any `cacheKey` and whatever `revalidate` says. No shared cache stores the page: a `public`, `s-maxage` or CDN cache header your middleware sets on it is replaced with `private`, and the response carries `x-pyreon-per-visitor: locals`, like a page that read the visitor. To keep it cached, check access in the `middleware` export of the page or layout, which runs in front of the cache. A prerendered page (`ssg`) is a file: its guard runs at build time and in the browser.

A `cacheKey` function takes ownership of keying, and the request-credential refusal is skipped for it: a credentialed request to a page that has no guard and reads nothing of the visitor is cached too.

Credentialed visitors of a page that is the same for everyone still get the cached copy on a HIT; only their own renders are not stored. A `public` header lifts the refusal only for a handler you wrap yourself with no cache front (its headers are the page's): under `createServer` the page has no header API of its own, and a header from middleware never counts.

**Queries and the number of pages.** On a route with a `search`, parameters it does not read (`utm_*`, `fbclid`), defaults written out and other spellings of a value make no page of their own, and an address it refuses is not stored. On any other route every distinct query is one entry, so give a page that reads its query a `search`; for an app that ignores queries altogether there is `cacheKey: 'path-only'`. Pages of addresses with a query take at most a fifth of `maxEntries` (200 by default; the least used goes first), so made-up queries never push out the pages of your paths. Each process counts the pages it stores and serves: in a `store` that several servers share, or that outlives a deployment, give the entries a lifetime (`EX` in Redis). A query over 512 characters or with more than 32 parameters is rendered and not stored.

**A page is rendered from exactly what its key says.** Parameters that the key does not tell apart, under a `cacheKey` of your own as well, are not in the address while the page renders. (A visitor with credentials, whose page is not stored, gets the page of the address they opened.) In the browser the page hydrates as it was rendered and then goes to the visitor's own address: what the page shows of `?utm_source=…` is in place at once, and a prerendered list opened at `?page=3` loads page 3.

**A function in front of the handler that writes a value of the visitor into the URL** (a language, a tenant, the value of a header): return that value as part of the `cacheKey`, so every value has pages of its own. [How to write such a key](/docs/ssr#cache-key-two-trade-offs).

A one-time dev-mode warning also fires at handler init when no `cacheKey` is configured — it names the fixes inline. Both dev-only warnings tree-shake to zero bytes in production via the standard `process.env.NODE_ENV !== 'production'` gate; the credential-refusal warning above is deliberately **not** gated (it reports a live misconfiguration).
:::

**Every page leaves the server as `private, no-cache` by default**, an ISR page included: the in-process cache stores and serves it (MISS, HIT, STALE), and no shared cache (a CDN, a reverse proxy) is given permission to keep it. The label is applied on the way out, after the cache decided to store, so it never turns the in-process cache off. When the request had a cookie, the page also says `Vary: Cookie`, added to a `Vary` it already has: a browser going back then asks the server again if the cookies have changed. A `Cache-Control` the page or your middleware sets wins, and nothing is added to its `Vary`.

**CDN caching is opt-in: `isr: { sharedCache: { staleWhileRevalidate?: number } }`.** A CDN copy is served WITHOUT running app or route middleware. Zero refuses the permission whenever it can see a gate decided the response: route middleware ran for the request, the request carried `Cookie` / `Authorization`, it is per-visitor, the response sets a cookie or varies on `Cookie` / `Authorization` / `*`, the app set its own `Cache-Control` / `CDN-Cache-Control` / `Surrogate-Control`, or a `cacheKey` function keys the page (a CDN keys by URL and cannot keep apart what your function keeps apart). It CANNOT see app-wide middleware that gates or personalises by anything else: an IP allow-list, an API-key header, a geo or proxy header, an A/B or geo redirect. **Never turn `sharedCache` on for such an app** unless those paths set their own `Cache-Control`; zero warns at build and at server start when `sharedCache` is on and app-wide middleware other than its own header-only `securityHeaders()` / `varyEncoding()` is configured. When granted, a page is `public, max-age=0, s-maxage=<time left of its window>` (+ `stale-while-revalidate`): the window is the route's own `export const revalidate` or `isr.revalidate`, a STALE answer gets none, and a page that signs server islands stops before half their lifetime. So a CDN copy is at most `revalidate + staleWhileRevalidate` seconds old. **On-demand invalidation does not reach a CDN**: `revalidateTag` / `revalidateNow` / `revalidateAll` purge the in-process cache only; purge your CDN too.

**`revalidate` has one meaning at both levels, in every topology** (`isr.revalidate` for the app, `export const revalidate` for a route, which wins; without either it is 60 s): `N` seconds (older pages are served STALE while they re-render), `0` = never cached (rendered every request, `x-isr-cache: BYPASS`), `false` = cached until explicitly revalidated (`revalidateNow` / `revalidateTag`), never stale. For "always serve stale, regenerate in the background" use a small positive value. A route's value must be a number literal (`60`, `86_400`, `3_600 as const`) or `false`, declared `const` in the route file (anything else is a build error naming the route and saying what to write). It has no effect on a prerendered page, which is a file: see [SSG → Keeping prerendered pages fresh](/docs/ssg#keeping-prerendered-pages-fresh). With `sharedCache`, a `false` page is shared for a fixed window from each answer (the app's positive `revalidate`, else 60 s). Invalid ISR config (`sharedCache: null`, a negative, NaN or infinite window) is a `[Pyreon]` error at startup.
**A credentialed request is never cached under the default key.** A `Cache-Control: public` set by middleware does not change that (a generic middleware cannot know what the page rendered from the visitor's cookie), and under `createServer` a page has no header API of its own. A `cacheKey` function lifts this refusal for pages that read nothing of the visitor; a page that read the visitor is never stored under any key (see above). A `responseFilter` decides which renders to store, and still cannot store a credentialed render under the default key.

To revalidate a page from a webhook, see [SSG → `revalidateHandler`](/docs/ssg#revalidatehandler).

### Per-route render modes (hybrid rendering)

`mode` is the **default** for routes that don't declare their own. Any route file (or layout — declarations cascade to descendants) can override it:

```ts
// src/routes/about.tsx — prerendered at build inside an SSR app
export const renderMode = 'ssg'

// src/routes/dashboard.tsx — opt OUT of SSR: the server responds with the
// CSR shell, the client mounts fresh and runs loaders on the cold-start path
export const renderMode = 'spa'

// src/routes/pricing.tsx — per-route stale-while-revalidate caching
export const renderMode = 'isr'

// src/routes/blog/_layout.tsx — cascades 'ssg' to every /blog/** route
// that doesn't declare its own renderMode
export const renderMode = 'ssg'
```

Resolution is leaf-first along the matched chain: a page's own declaration beats its layout's, and a layout's beats the app default. One implementation (`resolveRenderModeForPath`) drives **both** the build and the runtime, so they can never disagree.

**What each declaration does inside a server app (`mode: 'ssr' | 'isr'`):**

| renderMode | Build | Runtime |
| --- | --- | --- |
| `'ssg'` | Prerendered to `dist/<path>/index.html` (loaders run at build; `getStaticPaths` expands dynamic routes) + listed in `_pyreon-ssg-paths.json` beside the server | Sent from its file, on every host with an adapter: its loader does not run again. A missing file falls back to SSR — never a 404 |
| `'spa'` | Nothing emitted | The server responds with the CSR shell (built template, placeholders blanked, GET-only); the client mounts + runs loaders |
| `'isr'` | — | Routed through the shared SWR cache handler (`config.isr`, default `revalidate: 60`) |
| `'ssr'` | — | Under an `'isr'` app mode this is the per-route **cache bypass** |

**The file is for GET and HEAD.** What a form posts to a prerendered page goes to the server. Since 0.63 Vercel, Netlify's edge functions and Deno send the file too, and so do the Node and Bun servers with `ssg.format: 'file'`. A path that `getStaticPaths` did not return has no file: the server renders it. A slash at the end makes no difference, in the request and in `ssg.paths`. An address with an encoded slash (`/a%2Fb`) or an empty part (`//`) is for the server.

**Reserved route names.** In a server app the build and the deploy adapter write their own output next to the prerendered pages. A prerendered route may not land under one of those names, because the server build or the adapter's staging would drop its HTML. These names are `server`, `server-edge`, `.zero-ssg-server` and `.vite`, plus the adapter's own:

- `client`, `index.js` and `package.json` for node;
- `client` and `index.ts` for bun;
- `client` and `main.js` for deno;
- `publish`, `netlify` and `netlify.toml` for netlify;
- `_server`, `_worker.js` and `_routes.json` for cloudflare.

The build fails with an error naming each such route. Rename the route, or render it with `renderMode: 'ssr'`. Under `ssg.format: 'file'`, `/server` writes `server.html`, which does not collide. Vercel stages outside `dist/` and reserves nothing.

**Inside a static app (`mode: 'ssg'`):** `'spa'` routes emit the CSR shell instead of prerendered HTML; declaring `'ssr'` or `'isr'` is a **build error** (a static deploy has no server — the error names each offending route and the fix). For subpath (`base`) deploys on Cloudflare the `_routes.json` excludes are root-relative — verify them when combining `base` with hybrid.

When no route declares a divergent mode, the pipeline is byte-identical to the app-level mode — existing apps are unaffected.

**`mode: 'auto'` (EXPERIMENTAL) — let zero decide.** Inference follows the conservative "static unless the code says otherwise" model, per route, reading the page together with every `_layout` above it. The first match wins: a `revalidate` export on the page → `isr`; a `guard` or `middleware` on the page or a layout → `ssr` (they run per request); a `getStaticPaths` export → `ssg` (an enumerator is a static-intent signal, even alongside a loader — SSG runs loaders at build); a `loader` on the page or a layout, or a `.server.ts` sibling → `ssr` (work inference can't prove build-safe); otherwise → `ssg`. Explicit `renderMode` exports and `routeRules` always win — inference only fills the undeclared gaps. The app-level pipeline is derived from the result, announced at startup, and the build mode table shows every inferred decision — inference is never invisible. The app gets a server when a page needs one. Since 0.62 it also gets one when all pages are static but `src/` has something that only a server answers: an API route, a server action or a server island. The announcement names the file. With `adapter: 'static'` only the pages decide, because nothing can answer the rest. Since 0.62 the routes are read below Vite's `root`, so `vite build apps/web` in a monorepo and `vite build` inside `apps/web` give the same result. Escape hatch per route: declare `export const renderMode = 'ssg'` on a loader route you know is build-safe.

**Middleware, guards and prerendered pages.** A prerendered page is served as a file, the same for every visitor. Middleware runs per request, so it does not run when the page is served as a file: neither the `middleware` of the route or a layout, nor the app-wide `middleware` of `src/entry-server.ts`.

Since 0.63 the build stops at a prerendered page with a `middleware` in its own file or in a `_layout` above it, on every host, and names the page and the files. Say which one it is:

- **The middleware has to run:** `export const renderMode = 'ssr'` in the page, or `'isr'` (it runs in front of the ISR cache). A `mode: 'ssg'` app has no server, so there it is `mode: 'ssr'` for the app.
- **The page is for everybody and needs none:** name it in `ssg.withoutMiddleware`, by its path or its folder.

```ts
zero({ mode: 'auto', ssg: { withoutMiddleware: ['/help', '/docs/**'] } })
```

A pattern is made like a key of `routeRules`: names, `*` for one segment and `**` for any depth. With `i18n`, `/help` names the page in every language. A pattern for every page, such as `'/**'`, is refused, so the build asks again for a page that you add later. A page whose file is an empty shell (`'spa'` in a static app) does not stop the build: the file holds nothing of the page. An address in `ssg.paths` that has a `_layout` with middleware and no page (`/team` with only `team/[id].tsx`) stops it too: add `team/index.tsx`, or take the address out.

A prerendered page gets its headers from the host too: the build gives it the [security headers](#security-headers), with every adapter. The policy of `cspMiddleware()` is not on it, so write the policy of prerendered pages in `security.csp`. A `guard` runs during the build too, without a visitor. When it lets the page through, the page is written with its loader data, for everybody. When it returns `false` or a path, that answer is written for nobody. With a server there is no file, and the server asks the guard for each request. In a static app the file holds the app without the page: the guard runs in the browser, which then shows the page or goes where the guard sends it. Such a file is marked `noindex` and is not in the sitemap, and the build output names it. An islands-only page starts no app that could ask its guard, so it gets no file. For a redirect that is the same for everybody, throw `redirect()` in the loader. A mode you declare always wins, also over a layout with middleware or a guard, so after prerendering the build prints one warning that lists the pages it wrote and the guards that do not decide about them. The warning names app-wide middleware too, for the pages that `ssg.withoutMiddleware` does not name. It is seen when `src/entry-server.ts` spells out the options of its `createServer` call, there or in a `const` of the file; for options that are imported, spread or computed, the build prints one line that it cannot tell. zero's own middleware that lets every request for a page through (`securityHeaders()`, `sessionMiddleware()`, …) does not count, and `cspMiddleware()` gets a line of its own. For a page that needs its guard at each request, declare `'ssr'`.

**Name every route export.** Zero reads the exports of a route file by name. `export * from './auth'` does not say what it exports, so a `middleware`, `guard` or `loader` behind it has no effect in any mode; the build and `zero dev` print the line to write instead, such as `export { middleware } from './auth'`.

**Central overrides — `routeRules`.** When you'd rather declare a mode policy in ONE place than touch route files (retrofits, monorepo conventions), `zero({ routeRules })` maps path globs to modes — `*` matches one segment, `**` any depth, most-specific key wins. Since 0.63 this is the order: an exact key wins over a pattern. Between patterns, the one with more segments that are named or `*` wins; `**` does not count. With `'/'` and `'/**'`, the home page has the rule of `'/'`, and with `'/*'` and `'/*/**'`, the page `/about` has the rule of `'/*'`. To be sure about a page, write its exact address, which always wins:

```ts
zero({
  mode: 'ssr',
  routeRules: {
    '/blog/**': { renderMode: 'isr' },
    '/admin/**': { renderMode: 'spa' },
  },
})
```

Two patterns can share pages while each has some of its own: `'/embed/*'` and `'/**/admin/**'` are both for `/embed/admin`. Since 0.63, when two such keys have a different `frame`, the build and `zero dev` stop and name the key to add for the pages they share. For `renderMode` and `hydrate` they print a warning that names the key that decides. The same goes for two keys for the same pages, as `'/docs'` and `'/docs/'`: keep one of them. Nothing is printed where that key has a name in every place in which the other one has a name, as `'/embed/admin/**'` beside `'/embed/*'`. A server that gets `routeRules` in the `config` of `createServer` checks `frame` when it starts, without the warnings.

A key is made of names, `*` and `**`. Write a name as you read it, `'/café'` or `'/a b'`: a browser sends it encoded, and zero compares both in one form. Since 0.63, a key with a route parameter, `'/shop/:id'` or `'/shop/[id]'`, or with a `*` inside a name, `'/docs-*'`, stops the build and `zero dev`. They name the key to write, `'/shop/*'`. The key for `routes/(admin)/users.tsx` is its address, `'/users'`. One with the folder `(admin)` in it stops the build and `zero dev` when it sets `frame`, and otherwise there is a warning. Both name the keys to write.

Precedence is always: route-file `export const renderMode` (closest to the code) > `routeRules` > app `mode`. Rule-sourced modes appear in the build mode table and count as declarations for the impossible-combo build errors (the error names the offending rule).

**You can always SEE the resolved modes.** Every production build prints a per-route mode table — `○ ssg`, `λ ssr`, `⟳ isr`, `⚡ spa`, with `(declared)` marking per-route overrides — and `zero dev`'s banner shows the app mode plus any hybrid overrides (`Mode  ssr (hybrid: 2 ssg, 1 isr)`); `zero dev --routes` lists each route with its true resolved mode. Apps above 40 routes collapse the build table to the counts line.

**No silent missing pages.** Under SSG, a dynamic route (`[id].tsx`) with no `getStaticPaths` cannot be enumerated — the build now warns loudly, naming the file and the three fixes (add `getStaticPaths`, hand-list `ssg.paths`, or declare `renderMode = 'spa'` if a client-rendered shell is intended). Routes that declare a non-static mode and API routes are exempt.

### Islands-only pages (`export const hydrate = 'islands'`)

A content page whose only interactive parts are `island()`s does not need the app. Declare it on the route, or on a `_layout` to cover every page under it (the page's own declaration wins, like `renderMode`; `'app'` opts a page back in):

```tsx
// src/routes/(marketing)/_layout.tsx
export const hydrate = 'islands'
```

The page is then static HTML plus its islands:

- **Server (SSG, SSR string and streaming, ISR, dev).** The loader runs as usual and its output is rendered into the HTML, but the page carries no `window.__PYREON_LOADER_DATA__` blob and no `<link rel="modulepreload">` for the route's code. It is marked with `<meta name="pyreon-hydrate" content="islands">`. Shared `@pyreon/store` state is still shipped, for islands that share a store.
- **Browser.** The client hydrates the page's `<pyreon-island>` elements and starts nothing else: no router, no page tree, no route code. A page with no islands loads nothing beyond the entry. Anything interactive must be an island; a handler outside one never runs.
- **Links.** An islands-only page has no router, so every link on it, `<Link>` included, is a full page load. A client-side navigation from an app page to an islands-only route is a full page load too, so the page always arrives as its server HTML.
- **Head.** Head tags are rendered on the server. `@pyreon/head` does not run in the browser on these pages.

**The not-found page.** Since 0.63 the `hydrate` and `meta` of a `_404.tsx` count as those of a page: its own export, or that of a layout above it. A `routeRules` entry names addresses and does not reach it. Two things follow for a static app whose `_404.tsx` is islands-only:

- `dist/404.html` starts no app. An address of a dynamic route that was not prerendered shows the not-found page there.
- In an app with a dynamic `'spa'` route, the host answers the addresses of that route with `dist/404.html` too. Zero then leaves the mark out of the file, and the app starts on it.

The client entry passes the islands registry and, to keep the app off these pages entirely, loads the routes lazily with `startClientLazy`:

```ts
// src/entry-client.ts
/// <reference types="@pyreon/zero/islands-registry" />
import { startClientLazy } from '@pyreon/zero/client-lazy'
import * as islands from 'virtual:pyreon/islands-registry'

startClientLazy({
  routes: () => import('virtual:zero/routes'),
  islands,
  // Optional: providers for islands that read context (a theme). Render only
  // the children; it loads with the first island that hydrates.
  islandRoot: () => import('./IslandRoot'),
})
```

`startClient({ routes, islands })` honours islands-only pages too, but its static `routes` import keeps the router and the layouts in the entry, so they still download there. Every page preloads what its client starts from, so the lazy entry costs no extra round trip: app pages preload the app chunks and islands-only pages with an island preload the islands runtime, whether the page was prerendered (SSG), rendered per request (SSR, string or streaming) or served from the ISR cache (each cache entry keeps the set of its own page kind).

To declare it centrally instead of in route files, use `routeRules`, with the same precedence `renderMode` has (a page's or a `_layout`'s own `hydrate` export wins over the rule; the most specific rule wins among rules):

```ts
zero({
  mode: 'ssg',
  routeRules: {
    '/docs/**': { hydrate: 'islands' },
    '/docs/playground': { hydrate: 'app' },
  },
})
```

`hydrate` must be a string literal (`'islands'` or `'app'`, in a rule too), and a page that renders `'spa'` (by its own `renderMode`, a layout, `routeRules` or the app mode; the not-found page has the app mode) cannot be islands-only: it has no server HTML to keep. Both fail when the routes module loads, naming the file or the rule. A build whose route files and rules never declare `hydrate` compiles this support out of `startClient`.

**When every page is islands-only** (a content site: `export const hydrate = 'islands'` on the root `_layout`, or a `'/**'` rule), no page ever starts the app, and the production client build carries none of it: the client routes module is empty, and `startClientLazy`'s app path, with the router, compiles out. The islands runtime is one chunk. Keep the same entry; nothing changes in the code. The images, fonts and stylesheets that the pages use are in the build output. Import an image in the page itself: one that only a `.server.ts` loader imports, or that the page names with `new URL('./photo.jpg', import.meta.url)`, is not there. Keep what only the server uses in a file of its own: a file from which a page imports counts as a whole.

**Dev.** Islands-only pages render through dev SSR like any page. The browser never loads their route code, so there is nothing to hot-swap when the route, its layout or a component the server rendered changes: the page reloads instead, to get the new server HTML. App pages are unaffected.

### Streaming is opt-in (`ssr: { mode: 'stream' }`)

`ssr.mode` defaults to `'string'` (buffered — `renderToString`, one complete response) for a `zero()` app, same as `createHandler`'s own default. Opt into streaming explicitly:

```ts
zero({ mode: 'ssr', ssr: { mode: 'stream' } })
```

With `mode: 'stream'`, the first chunk goes out at the render's first flush point (its first await outside Suspense, its first 4 KB, or the end of the shell) with the page's `useHead()` title and meta registered by then in `<head>`, and Suspense boundaries resolve out-of-order (the styles of each one go into the `<head>` before its content shows, so streamed content arrives styled). A `useHead()` registered later is applied on the client by an inline script carrying only what changed, so register a page's title and SEO meta before its first await and outside Suspense for crawlers. ISR apps stay buffered regardless of this setting — the SWR cache stores complete response bodies, and a per-route `renderMode = 'isr'` declaration inside a streaming app automatically uses a buffered render for the cached routes. An ISR page is stored only when it was rendered to its end: not when a boundary showed its fallback, or a `<Suspense>` part was not ready within its timeout. The render is for everyone who asks for the page, so it goes on when the visitor who asked first leaves.

With streaming and a `public` `Cache-Control`, a CDN has the headers before the last part is ready, so it can keep a page whose part timed out.

A narrow exception exists at the framework level, worth knowing if you hand-build your own `entry-server.ts` calling `createServer({ config })` OUTSIDE the `zero()` Vite plugin entirely (so `__ZERO_SERVER_CONFIG__` is never injected): in that specific case, an omitted `ssr.mode` falls back to `'stream'` when the app `mode` is `'ssr'`. This fallback never fires for a normal `zero()`-plugin app — `resolveConfig` always fills in `ssr.mode: 'string'` before the runtime ever sees the config, so the default you get in practice is buffered.

## Server Islands

The inverse of client islands: a **cacheable page with per-request server-rendered holes**. `island()` defers client hydration of an interactive component; `serverIsland()` defers SERVER rendering of a fragment whose content depends on the request (session, cookies, A/B bucket, live data) — so the page around it can be prerendered, ISR-cached, or CDN-cached while the hole stays personalized.

```tsx
import { serverIsland } from '@pyreon/zero'

const CartBadge = serverIsland(() => import('../islands/CartBadge'), {
  name: 'CartBadge',
  fallback: <span class="badge">Cart</span>, // shown until the fragment arrives (and for no-JS)
})

// In any route/layout — the page emits ONLY a marker here:
<CartBadge label="Cart" />
```

How it works: every render emits only a `<pyreon-server-island>` marker (name + codec-encoded props — the same lossless codec client islands use). On the client the marker **self-activates on mount** and fetches `GET /_pyreon/fragment/<name>?props=…` — an endpoint `createServer` auto-mounts — then swaps the returned HTML in. The fragment renders per request with full request context (`useRequestLocals()` works inside it, exactly like a page).

**Personalise the island, keep the shell shared: `ctx.islandLocals`.** Anything middleware puts in `ctx.locals` reaches the page, so a visitor with data there gets a per-visitor (uncached, `private`) page — the shell too. Data only an island needs goes in `ctx.islandLocals` instead. It never reaches the page render (no API reads it there; `useIslandLocals()` returns `{}` and warns in dev), so it does not make the page per-visitor: the shell is cached and shared as for an anonymous visitor. The island reads it with `useIslandLocals()` while its fragment renders. A fragment that receives a value there, or whose island calls `useIslandLocals()` at all (even for a visitor with none), is answered `private, no-store` whatever the island's `cache` says: the anonymous render and a signed-in visitor's fetch share one URL, so a browser or CDN must not keep the first for the second.

```ts
// middleware: only for a visitor who has a cart; the shell stays cacheable
const cartMiddleware: Middleware = async (ctx) => {
  const cartId = cartIdFrom(ctx.req) // your cookie lookup
  if (cartId) ctx.islandLocals.cartCount = await countCart(cartId)
}

// islands/CartBadge.tsx — rendered only in its fragment
export default () => <span class="badge">Cart ({String(useIslandLocals().cartCount ?? 0)})</span>
```

Type the keys by augmenting `IslandLocals` (`declare module '@pyreon/server' { interface IslandLocals { cartCount?: number } }`). zero's session is page data: when it holds data the page can read it (`useSession()`, `getSession({ request })` in a loader), so a signed-in visitor's page is per-visitor whatever the islands do. To keep shells shared for signed-in visitors, do not run `sessionMiddleware` for page requests: run it only for the fragment endpoint and your API routes (for example, with `const session = sessionMiddleware({ secret })`: `(ctx) => (ctx.url.pathname.startsWith('/_pyreon/fragment/') || ctx.url.pathname.startsWith('/api/') ? session(ctx) : undefined)`), and in the island read the session with `useSession()` (the fragment is then `private`) or copy what it needs into `ctx.islandLocals`.

Contracts worth knowing:

- **Always deferred** — even on a fully-SSR page the island arrives via the fragment fetch. That's what makes the surrounding page's cacheability unconditional.
- **Allowlisted endpoint** — only registered island names render; unknown names 404. Hostile `props` return 400, never a 500.
- **Fragments are signed and gated as their page.** When the server renders a marker it signs it — HMAC-SHA256 over the island name, the page's pathname, the encoded props and an expiry — and stamps `data-page` + `data-sig` on it; the client sends both back unchanged. The endpoint verifies the signature before it decodes the props or renders anything (missing, tampered or expired → `403`), and the page's route middleware runs for the fragment, so an island on an auth-gated page is gated too. A fragment that route middleware let through, or a request carrying `Cookie`/`Authorization`, is answered `private, no-store` whatever the island's `cache` says.
- **Set `PYREON_ISLAND_SECRET`** (≥ 32 characters, e.g. `openssl rand -base64 32`; comma-separated to rotate — the first signs, all verify), or pass `createServer({ serverIslands: { secret } })`. Without one, each server process signs with its own random secret, so a fragment only verifies on the process that rendered its page — fine for one instance, broken behind a load balancer. Prerendered (SSG) pages are signed at build time and only with this shared secret (set it at build time and on the server); without it their markers stay unsigned, the build warns, and their fragments are refused.
- **Signature lifetime**: SSR and ISR signatures last `serverIslands.maxAge` seconds (default one day). The ISR cache never serves a page past half that lifetime — it re-renders it — so a visitor always has at least half of it to fetch the fragments. A CDN that caches page HTML must not keep it longer than that either. Prerendered pages are signed without expiry (rotate the secret to revoke).
- **Client-rendered markers** (an SPA navigation renders the page in the browser, where nothing can sign) get a `403` first; the client then fetches the current page's server HTML once — through the same middleware — takes the signed marker with the same name and props from it, and retries. That costs one extra page request per navigation that renders server islands; a marker whose props only the client could compute finds no match and keeps its fallback.
- **Never trust a prop for authorization.** A signature proves the server rendered those props on that page, not for this visitor: authorize from the request (`useRequestLocals()`, `useIslandLocals()`, the session).
- **Fragments default to `Cache-Control: no-store`**. The `cache` option sets a custom value for deferred-but-public fragments — never cache a fragment that varies on cookies (the same auth caveat as ISR's `cacheKey`).
- **Failure degrades to the fallback** — a failed fragment fetch leaves the fallback content in place and flags the marker (`data-island-error="fragment-failed"`); the page never breaks.
- **Cold starts work**: the endpoint warms lazy route modules once on a registry miss, so a fragment request hitting a freshly-restarted server (pages served from CDN cache) still resolves.
- Pages without a full Pyreon mount (static-islands apps) call `activateServerIslands()` from `@pyreon/server/client` once after load.
- Composing a client `island()` INSIDE a server island is not supported in v1.

### Delivery polish (SSG toggles)

Four opt-in `ssg` options, each verified on real builds:

```ts
zero({
  mode: 'ssg',
  ssg: {
    speculationRules: 'prefetch', // or 'prerender' — Chrome Speculation Rules; near-instant MPA navs
    viewTransitions: true,        // cross-document View Transitions (@view-transition CSS, zero JS)
    cssMode: 'asset',             // styler CSS as content-hashed shared files instead of inlined per page
    earlyHints: true,             // per-path Link: preload entries in _headers → HTTP 103 on CF/Netlify
  },
})
```

- `speculationRules` injects a list rule (moderate eagerness) into every prerendered page naming its links to other prerendered pages only, so speculation never reaches a server-rendered route; unsupported browsers ignore it.
- `viewTransitions` opts prerendered pages into cross-document View Transitions — MPA navigations animate with zero JS in supporting browsers.
- `cssMode: 'asset'` extracts the styler's per-page inline `<style>` into a content-hashed `assets/pyreon-ssg.<hash>.css` that the page links — one file per distinct rule set, so pages whose render used the same styles share one browser-cached file. With `init({ cssVariables: true })` the variables of the theme are in a second file in front of it. (Each page's CSS is exactly the rules its own render used plus module-level `keyframes`/`createGlobalStyle`; it no longer depends on which pages were prerendered first.) No-op for projects without `@pyreon/styler`.
- `earlyHints` appends per-path `Link` entries to `_headers`, `rel=modulepreload` for the scripts of a page and `rel=preload; as=style` for [its stylesheets](#the-stylesheets-of-a-page) (existing user `_headers` content is preserved); Cloudflare Pages and Netlify turn those into HTTP 103 Early Hints.

### ISR: tag-based invalidation + filesystem store

```ts
// src/entry-server.ts, with `mode: 'isr'` in vite.config.ts or `renderMode = 'isr'` in a page
import { createFsStore, createServer } from '@pyreon/zero/server'

export const server = createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    isr: {
      store: createFsStore('./.isr-cache'), // survives restarts (single-box node/bun)
      tagsForRequest: (req) => {
        const p = new URL(req.url).pathname
        return p.startsWith('/posts/') ? ['posts', `post:${p.split('/')[2]}`] : []
      },
    },
  },
})
export default server

// in a webhook, for example src/routes/api/posts-changed.ts, which imports `server`:
await server.revalidateTag('posts') // drops every page that rendered posts
```

`tagsForRequest` records tags at cache-set time; `revalidateTag(tag)` drops every entry carrying the tag — the webhook-ergonomic unit (no path enumeration). Both shipped stores (`createMemoryStore`, `createFsStore`) implement the tag index; custom stores add `setTags`/`keysByTag`. `createFsStore(dir, { maxEntries })` persists entries (and their tags) as JSON files so a restart doesn't cold-start the cache, and keeps at most `maxEntries` of them on disk (default `1000`, least recently used evicted first, also across restarts) — multi-instance deploys still want a shared external store (Redis/KV).

## Server Loaders

Route loaders are **isomorphic** by default — they run on the server during SSR and **in the browser** on client-side navigations, so they can't touch a database, a secret, or a server-only SDK. A **server loader** can: put it in a `.server.ts` sibling next to the route file.

```ts
// src/routes/dashboard.server.ts — NEVER ships to the client
import { db } from '../lib/db'

export async function serverLoader(ctx: { request?: Request }) {
  const session = ctx.request?.headers.get('cookie') // cookies flow on SSR AND navigations
  return db.dashboardFor(session) // reading the request makes this page per-visitor (never ISR-cached)
}
```

```tsx
// src/routes/dashboard.tsx — reads it like any loader
const data = useLoaderData<Dashboard>() // read data() in JSX / effects
```

How it works:

- **On the first page load** the server loader runs before the server renders the page. It gets the same context as a `loader`, with the visitor's `request`. For a prerendered page it runs during the build, and `request` is `undefined`. A [server island](#server-islands) does not run it: load the data in the island's own component.
- **On a client navigation** the router asks the server for the data of the new page, in one request to `/_pyreon/data`. `createServer` answers it, and the visitor's cookies are sent along.
- **The code never reaches the browser.** The client build does not import `.server.ts`, `.server.tsx`, `.server.js` or `.server.jsx` files.

What to know:

- A route has a `loader` or a `.server.ts` file, not both. With both, the build stops and says how to fix it.
- A layout has no server loader: `_layout.server.ts` is not read. Load the data in the server loader of the page. Or set it in middleware as `ctx.locals`, and read it with `useRequestLocals()` while the server renders. In the browser `useRequestLocals()` is empty: [how to keep the value for the browser](/docs/server#middleware-scope-vs-page-scope).
- `staleWhileRevalidate` has no effect on a server loader.

A plain `loader` is still the right choice for a public API that the browser can call itself.

### Who may read the data

The data request runs the same checks as the page: `middleware` first, then the `guard`, then the server loader. When one of them says no, no data is sent:

| On the server | What the visitor sees on a client navigation |
| --- | --- |
| A guard returns a path, or a guard or the server loader calls `redirect()` | The page at that path |
| A guard returns `false` | The page they were on: the navigation is cancelled |
| A middleware answers, for example with a `401` | That answer: the browser loads the page anew |
| A guard or the server loader calls `notFound()` | The not-found page |
| A guard or the server loader throws an error | The page they were on. On the server the error goes to `onError` of `createServer`. In the browser a clicked link reports to `onError` of the router, and `router.push()` rejects |
| A middleware throws an error | The error page of the server (`500`): the browser loads the page anew. The error goes to `onError` of `createServer` |

- **Check access on the server,** in `middleware` or in the server loader. A guard that can decide only in the browser has to return `true` on the server, so it does not protect the data.
- **`from` in a guard** is the page the visitor comes from. The browser sends it, so use it for navigation, never to decide who may see something.
- **A `guard` does not run** for server actions, API routes and server islands. `middleware` does.
- **`notFound()` in a guard** shows the `_404` page of a layout above the one with the guard, with the status `404`. When there is none, a page load answers `404` without a page, and a client navigation is cancelled.
- Guards and server loaders see what the [`search`](/docs/router#search) of the page reads.

After `router.revalidate()`, data that the visitor may no longer see leaves the screen. When the server loader or a middleware throws an error, the old data stays. The exact answers of the data endpoint are listed under [createServer](#createserver).

## Components

All four components are client-safe. `Image`, `Script` and `Icon` follow the same three-layer extensibility pattern: a **`useX` composable** (full control), a **`createX` HOC** (wrap any component with the behavior), and a **default component**.

### Link

`Link` and `useLink` are the router's, re-exported: there is one navigation link. The full reference is **[Link](/docs/router#link)** in the router docs.

```tsx
import { Link } from '@pyreon/zero'

;<Link to="/about">About</Link>
<Link to="/feed" prefetch="viewport">Feed</Link>
<Link to="/report.pdf" external>PDF</Link>
```

`to` renders with the router base (`<Link to="/about">` → `<a href="/blog/about">` under `base: '/blog/'`) and rejects a mistyped route once `typedRoutes` is on. A prefetch loads the route's code; it runs a route's loader only when the route file says `export const prefetchLoader = true`, and it never requests the page.

#### `<Link>` external links

External URLs, `mailto:`/`tel:` and `#hash` are left to the browser, and external links get `target="_blank" rel="noopener noreferrer"`. Configure it for the app with `createApp({ links: { sameOriginAbsolute, externalNewTab, externalRel } })`, or per link with `external`, `target` and `rel`. See **[External links](/docs/router#external-links)**.

### Image

Optimized image with lazy loading, responsive `srcset`, multi-format `<picture>`, and blur-up placeholders.

```tsx
import { Image } from '@pyreon/zero'

;<Image
  src="/photos/hero.jpg"
  alt="Hero image"
  width={1200}
  height={600}
  priority // skip lazy loading for above-the-fold images
  placeholder="data:image/svg+xml;base64,..." // low-quality placeholder URL/data URI
  sizes="(max-width: 768px) 100vw, 50vw"
/>
```

`useImage(props)` returns the resolved `src`/`srcset`/`sizes`, the container ref, load state, and style accessors; `createImage(Component)` wraps any component with `ImageRenderProps` (pre-rendered `<img>` + placeholder + ref/styles). The default `<Image>` is built via `createImage`.

Build-time optimization (responsive variants, modern formats, generated placeholders) is handled by [`imagePlugin`](#image-processing).

### Script

Optimized third-party script loading.

```tsx
import { Script } from '@pyreon/zero'

export function Scripts() {
  return (
    <>
      <Script src="https://cdn.example.com/critical.js" strategy="beforeHydration" />
      <Script src="https://cdn.example.com/analytics.js" strategy="afterHydration" />
      <Script src="https://cdn.example.com/widget.js" strategy="onIdle" />
      <Script src="https://cdn.example.com/chat.js" strategy="onInteraction" />
      <Script src="https://cdn.example.com/video.js" strategy="onViewport" />
    </>
  )
}
```

| Strategy          | Description                                                                     |
| ----------------- | ------------------------------------------------------------------------------- |
| `beforeHydration` | Loads synchronously before the app hydrates. Use sparingly.                     |
| `afterHydration`  | Loads asynchronously after hydration completes.                                 |
| `onIdle`          | Loads during `requestIdleCallback`. Good for non-critical scripts.              |
| `onInteraction`   | Loads on first user interaction (click, scroll, keydown).                       |
| `onViewport`      | Loads when the script's container enters the viewport via IntersectionObserver. |

Same three-layer shape: `useScript(props)` / `createScript(Component)` / `Script`.

### Icon

A minimal inline-SVG leaf — renders an SVG you loaded, container-sizable and theme-aware (`fill="currentColor"` by default, so CSS `color` themes it). Two ways to supply the SVG:

```tsx
import { Icon, createIcon } from '@pyreon/zero'

// Component form (recommended) — import the SVG as a component
import Check from './check.svg?component'
;<span style="width:2rem"><Icon as={Check} /></span>

// Raw-markup form — import the SVG as a string
import check from './check.svg?raw'
;<span style="width:2rem"><Icon svg={check} /></span>

// Factory: one reusable component per glyph
export const CheckIcon = createIcon(check) // or createIcon(Check)
;<span style="width:48px"><CheckIcon class="text-green-600" /></span>
```

There is intentionally **no `useIcon`** — an icon has no composable behavior. For a folder of icons, [`iconsPlugin`](#other-build-time-plugins) scans a directory and generates a strictly-typed icon set. In inline mode the generated `icons.gen.tsx` exports **two shapes**:

```tsx
// PREFERRED — per-icon components. Tree-shakeable: import only what you use
// and every unused icon (plus the runtime registry) is dropped from the
// bundle by standard ESM dead-code elimination.
import { CheckCircle } from './icons.gen'
;<span style="width:2rem"><CheckCircle /></span>

// Escape hatch — <Icon name="..."> for DYNAMIC / data-driven names. A runtime
// registry[name] lookup, so it necessarily keeps the WHOLE set in the bundle.
import { Icon } from './icons.gen'
;<Icon name={iconKey()} />
```

Use the per-icon bindings for a bounded, statically-named set (they tree-shake); reserve `<Icon name={…}>` for names you only know at runtime. Image-mode sets stay registry-only (`createIcon` renders raw `?raw` markup, not an `<img>`).

### Meta

Per-page head tags, including Open Graph + SEO.

```tsx
import { Meta } from '@pyreon/zero'

;<Meta
  title="My Page"
  description="Page description"
  image="/og.png"
  imageWidth={1200}
  imageHeight={630}
  imageAlt="Product screenshot"
  video="/video.mp4"
  audio="/audio.mp3"
  noIndex
/>
```

`image` sets `og:image` and `twitter:image`. Instead of a fixed image, `ogTemplate="default"` points both at the locale's image generated by `ogImagePlugin` (an explicit `image` wins). `favicon` takes the favicon plugin's config object (`{ source: '/favicon.svg' }`), not a path, and emits the locale's favicon links.

`buildMetaTags(props)` returns the tag list directly if you need to compose head output yourself.

**Auto-canonical.** Give `<Meta>` an `origin` and it derives the canonical URL (and therefore `og:url`) from the **current route path** — every page carries `<link rel="canonical">` with zero per-route boilerplate (missing canonicals are the classic duplicate-content SEO footgun):

```tsx
<Meta title="Post" origin="https://example.com" />
// on /blog/my-post → <link rel="canonical" href="https://example.com/blog/my-post">
//                  + <meta property="og:url" content="https://example.com/blog/my-post">
```

An explicit `canonical` prop always wins; pass `autoCanonical={false}` to suppress derivation. A trailing slash on `origin` is ignored. With a [`base`](#base-path), the canonical URL and the `hreflang` links have it too: `https://example.com/app/blog/my-post`. An `origin` that ends with the base already (`https://example.com/app`) gives the same URLs.

**Hreflang.** With `zero({ i18n })`, `<Meta origin>` also writes the hreflang alternates of the page in every configured locale, without an `i18n` prop. It writes none when the canonical is on another site, such as the blog that published a post first, when `autoCanonical={false}` leaves the page's URL unknown, or when you pass your own `alternateLocales`. `hreflang` is written as the locale is spelled in `locales`, so use `pt-BR` there, not `pt_BR`.

## Theme System

Built-in dark/light theme with FOUC prevention. All theme APIs are client-safe.

```tsx
import {
  colorMode,
  resolvedColorMode,
  toggleColorMode,
  setColorMode,
  initColorMode,
  ColorModeToggle,
  colorModeScript,
  setSSRColorModeDefault,
} from '@pyreon/zero'

function Header() {
  return (
    <header>
      <p>Theme: {colorMode()}</p>
      <p>Resolved (system-aware): {resolvedColorMode()}</p>
      <button onClick={toggleColorMode}>Toggle</button>
      <button onClick={() => setColorMode('system')}>System</button>
      <ColorModeToggle />
    </header>
  )
}
```

| Export               | Type                                         | Description                                              |
| -------------------- | -------------------------------------------- | -------------------------------------------------------- |
| `colorMode`              | `() => "light" \| "dark" \| "system"`        | Current theme preference (reactive)                      |
| `resolvedColorMode`      | `() => "light" \| "dark"`                    | Resolved theme — reactive to OS color-scheme changes     |
| `toggleColorMode`        | `() => void`                                 | Toggle between light and dark                            |
| `setColorMode`           | `(t) => void`                                | Set theme explicitly                                     |
| `initColorMode`          | `() => void`                                 | Read the saved choice, keep `<html data-theme>` in step  |
| `ColorModeToggle`        | Component                                    | Pre-built toggle button                                  |
| `colorModeScript`        | `string`                                     | Inline `<script>` to apply theme before first paint      |
| `setSSRColorModeDefault` | `(t) => void`                                | Set the theme the server renders for `'system'`          |

**Per request on the server.** `colorMode`, `setColorMode` and `setSSRColorModeDefault` keep one value per server request: called at startup (outside any request) they set the default every request starts from; called during a request, for example in a layout that reads a theme cookie, they change that request only. No request ever changes the theme another request renders through `colorMode()`, `resolvedColorMode()` or `useLocale()`. A value you derive at MODULE level (`const isDark = computed(() => resolvedColorMode() === 'dark')` at the top of a file) is one value for the process: on the server it keeps the first value it computed, whichever request that was. Derive per-request values inside components, or read `resolvedColorMode()` directly. Middleware runs in its own scope, so set the theme during the render (or pass it in `ctx.locals`), not in middleware.

**The first render in the browser agrees with the server.** While the page hydrates, `resolvedColorMode()` and `useColorMode()` give the theme the server used for the request, and the visitor's own one before the next paint. A page that was not rendered light says so in its `<head>` (`<meta name="pyreon-color-mode" content="dark">`), so no script is needed for it. `resolvedColorMode()` follows the visitor's system also in an app that does not call `initColorMode()`. Set the theme in a layout, above everything that reads it. `useColorMode()` on the server follows the same theme. A page in the theme of one visitor must not be stored for others: ISR does not store a page that reads the request while it renders, and a CDN in front of your server has to follow its `Cache-Control` too. Since 0.63.

The same holds for the i18n fallback locale: a server-side `localeSignal.set()` changes that request's `useLocale()` fallback only. A page that reads a cookie on the server is per-visitor and never ISR-cached.

**Auto-injection.** Set `zero({ colorMode: true })` and the pre-paint script is injected into every page's `<head>` (prepended, so it runs before stylesheets paint) — no manual `<script>{colorModeScript}</script>` step. Just call `initColorMode()` on startup (or render a `<ColorModeToggle>`, which does it for you). The injected content is byte-identical to `colorModeScript`, so `colorModeScriptCspHash` covers it under a strict CSP unchanged.

Manual alternative: add `colorModeScript` to your HTML `<head>` yourself and call `initColorMode()` on startup.

**Strict CSP.** The pre-paint script is inline, which a strict `script-src` (no `'unsafe-inline'`) would block — silently reintroducing FOUC. Allow it by **hash**, which works for SSR *and* static SSG HTML (where per-request nonces are impossible):

```ts
import { colorModeScriptCspHash } from '@pyreon/zero'
import { cspMiddleware } from '@pyreon/zero/csp'

cspMiddleware({ directives: { scriptSrc: ["'self'", colorModeScriptCspHash] } })
```

The constant is drift-locked by a test (any edit to `colorModeScript` fails CI until the hash is regenerated). For **parametrized** inline scripts — e.g. `@pyreon/ui-core`'s `cssVariablesPrePaintScript(opts)`, whose content varies with options — compute the hash with `cspHashForInlineScript(script)` from `@pyreon/zero/csp` (Web Crypto, works in Node/Bun/edge).

## Security Headers

Every answer of a Zero app carries security headers, without configuration: pages, streamed pages, API routes, redirects, error pages, `/_pyreon/data`, static files, and the same in `zero dev` and `vite preview`.

| Header | Default |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(self), microphone=(self), geolocation=(self)` |
| `X-Frame-Options` | `DENY` |
| `Content-Security-Policy` | `object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'` |
| `Strict-Transport-Security` | `max-age=31536000`, on production answers to https requests only |

The default policy restricts no script and no style, so it needs no nonce. A header your app sets itself, on the answer or through `ctx.headers`, always wins. `X-XSS-Protection` is not sent: browsers removed the filter it controlled.

Change it in one place:

```ts title="vite.config.ts"
zero({
  security: {
    frame: 'same-origin',
    csp: { directives: { formAction: ["'self'", 'https://checkout.example'] } },
    hsts: { maxAge: 63072000, includeSubDomains: true },
    headers: { 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Referrer-Policy': 'no-referrer' },
  },
  routeRules: {
    // These pages may be framed by a partner; every other page stays denied.
    '/embed/**': { frame: ["'self'", 'https://partner.example'] },
  },
})
```

- **`frame`** decides who may show a page in a frame: `'deny'`, `'same-origin'`, a list of origins, or `false` for everybody. It writes `X-Frame-Options` and CSP `frame-ancestors` together, so the two never disagree. `X-Frame-Options` cannot name an origin, so a list sends `frame-ancestors` only. `routeRules[glob].frame` overrides it for matching paths, [the most specific key](#per-route-render-modes-hybrid-rendering) first: an exact key such as `'/docs'` wins over `'/docs/**'`. An answer that sets its own `X-Frame-Options` or `frame-ancestors` decides framing alone. So does one that gets it from `server.headers` or `preview.headers` of your Vite config, in dev and preview.
- **`csp`** is `'baseline'` (the default), `false`, or `{ directives, reportOnly? }`. Directives merge over the baseline one by one; `false` removes one. A nonce is refused here, because this policy also goes on prerendered files, where a nonce would be the same for every visitor: use [`cspMiddleware`](#csp-nonce) on server-rendered pages. Its policy then replaces this one on those pages, and `frame` still applies.
- **`hsts`** pins the host to https for a year. It is sent only by a production server, only for an https request, and never for `localhost`, an IP address, `*.local` or `*.test`. Behind a proxy that ends TLS the server sees http: set `ORIGIN=https://example.com` (or `TRUST_PROXY=1` behind a proxy that sets `X-Forwarded-Proto`). Static files served by a host without the server do not get it.
- **`headers`** overrides (a string, the whole value) or removes (`false`) one of the other headers. `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy` and `Cross-Origin-Resource-Policy` are not sent by default; set them here.
- **`security: false`** turns everything off.

**`Cross-Origin-Opener-Policy` is yours to switch on.** Set it when no page of another origin has to reach your app through `window.opener`:

- `'same-origin-allow-popups'` cuts the link between your page and a page of another origin that opened it. Popups that your page opens keep their link to it while they show pages that do not send the header.
- `'same-origin'`, together with `Cross-Origin-Embedder-Policy: require-corp`, isolates the page, which `SharedArrayBuffer` needs. It cuts the link to every popup of another origin as well.

With either value on every page, a sign-in or payment popup breaks without an error: it leaves for the provider, returns to a page of yours such as `/callback`, and that page sends the header too, so `window.opener` is `null` there and the page that opened the popup never hears from it. With `'same-origin-allow-popups'`, let that one page answer with `Cross-Origin-Opener-Policy: unsafe-none`: a header an answer sets itself wins. With `'same-origin'`, sign in with a redirect, not a popup.

`createServer({ config: { security } })` in `src/entry-server.ts` changes the server's own answers, key by key over `zero({ security })`. The files a host serves without the server follow `zero({ security })` only, so set it there unless the app has no static host.

**Static files get the headers from your host.** The build writes them into the host's own configuration:

| Host | Where |
| --- | --- |
| `node`, `bun`, `deno` | the generated server sends them |
| `cloudflare`, `netlify`, `static` | a marked section at the top of `_headers` |
| `vercel` | `routes` in `.vercel/output/config.json`; a `mode: 'spa'` build prints the `vercel.json` block to add |
| nginx, Caddy, S3 and other hosts that read no `_headers` | not automatic: the `static` build prints the nginx and Caddy lines |

Your own file wins, path by path: where your `_headers`, `netlify.toml` or `vercel.json` sets a header, that value is sent, and your other paths get the one from `security`. A policy of yours without `frame-ancestors` leaves framing to `frame`. One case is different: a `mode: 'spa'` build is one page for every path, so on a host other than Cloudflare Pages and Vercel zero cannot fill in a header your file sets for some paths only, and the build warns.

A list of origins in `frame` can only be sent as `frame-ancestors`. If your file sets its own `Content-Security-Policy`, the list has to stand in that policy, so the build stops and prints the lines to add. It passes only when the list is on every page. For a policy with a condition (`has`, `missing`, a host name) or an expression in its path, zero cannot see which pages it is for: write `frame-ancestors` in that policy yourself, as the message says. If your file sets `X-Frame-Options`, the build stops as well: remove it there and use `frame`. Say who may frame a page in one place, your file or `frame`: when your file has the list of a key for a page and a more specific key has `frame: false` for it, the last line of your file decides.

Vercel applies `vercel.json` when it builds the app. Whether it applies that file's headers to an output you built yourself (`vercel deploy --prebuilt`) is not documented, so set them with `zero({ security })` there.

What can break in an existing app, and the setting for it:

- The app is shown in a frame, including the preview pane of a web IDE, or shows its own pages or files in one (a PDF in an `<iframe>`): `frame`.
- A form posts to another origin, or posts to your server and is redirected to another origin (sign-in with an external provider without JavaScript; Chrome applies `form-action` to redirects): add the origin to `formAction`.
- A page shows a PDF or plugin with `<object>` or `<embed>`: `csp: { directives: { objectSrc: ["'self'"] } }`.
- A page embeds a page of another origin that uses the camera, the microphone or the location (a map, a video call): name that origin, beside the `allow` attribute of the `<iframe>`: `headers: { 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self "https://maps.example")' }`. Your own pages may use all three (`useGeolocation`, `useAudioRecorder`).
- A page has a `<base href>` with another origin: `csp: { directives: { baseUri: ['https://cdn.example'] } }`.

`securityHeaders(config?)` from `@pyreon/zero/cache` is the same set as a middleware, for a server that is not Zero's (a plain `createHandler`). In the `middleware` list of `createServer` it is an error in development, because the config already does it.

## Compression

A Zero server compresses its answers, without configuration: string and streamed SSR (the compressor flushes whenever the render pauses, so a streamed shell still arrives before its Suspense boundaries), server-sent events (flushed per event), API routes, ISR hits and misses (the cache stores the identity body; each requester gets its own coding), error pages. It picks the coding by the client's `Accept-Encoding` q-values (ties go to your `encodings` order, default `['br', 'zstd', 'gzip']`; `br` and `zstd` need `node:zlib`, which Node 22+ and Bun 1.3+ have), merges `Vary: Accept-Encoding`, drops `Content-Length` and weakens a strong `ETag`. It leaves alone `HEAD` (which only gets the `Vary`), 204/304/redirects, responses that already have a `Content-Encoding`, `Cache-Control: no-transform`, `Range` requests and 206 partial content, non-text types (images, fonts, archives) and bodies under `threshold` (default 1024 bytes, ignored when the client sends `identity;q=0`). Output is pull-based: a slow client slows the render instead of buffering it, and a disconnect cancels the render. On a runtime without a working `node:zlib` (an edge bundle) it falls back to `CompressionStream` for gzip only and compresses only bodies whose length is known, since that API cannot flush a stream.

```ts title="vite.config.ts"
zero({ compression: { threshold: 2048, encodings: ['br', 'gzip'] } }) // or `false`
```

`filter: (request, response) => boolean` skips responses. It is code, so it goes in the server entry:

```ts title="src/entry-server.ts"
createServer({
  routes,
  config: { compression: { filter: (req) => !new URL(req.url).pathname.startsWith('/account') } },
})
```

Use it for:

- **BREACH.** A compressed response that reflects a secret (a CSRF token, a session-bound value) next to attacker-controlled input (a query parameter echoed into the page) lets an attacker who can observe response sizes recover the secret byte by byte. Skip those routes, or mask the secret per response.
- **Server-sent events behind a buffering proxy.** Events are flushed one by one here, but a proxy that buffers compressed bodies would hold them: `filter: (_req, res) => !res.headers.get('content-type')?.startsWith('text/event-stream')`.

Where it runs depends on the adapter:

| Adapter | Dynamic responses | Static files |
| --- | --- | --- |
| `node`, `bun` | compressed by the server | the build writes `.br` / `.gz` siblings of text files (not source maps) and the server sends the best one the client accepts. The client output grows on disk (about +50% to +100%) and the build takes longer (brotli at maximum quality); `nodeAdapter({ precompress: false })` turns only this off |
| `vercel`, `netlify`, `cloudflare`, `deno` | the platform compresses; Zero stands down (compressing twice would double-encode on Cloudflare) | the platform's CDN / `Deno.serve` |
| your own host around `createServer` | compressed by the server | your static server's job |

`compression: false` turns off both. Use it when a proxy in front of the server compresses. `compressionMiddleware(config?)` from `@pyreon/zero/compression` is the same as a middleware, for a server that is not Zero's; in the `middleware` list of `createServer` it is an error in development.

## Middleware

Built-in server middleware. Wire them into `createServer({ middleware: [...] })`. [Security headers](#security-headers) and [compression](#compression) are settings there, not middleware.

Your own middleware, app-wide or exported from a route file, answers with a `Response` and continues by returning nothing. To redirect, return `new Response(null, { status: 302, headers: { Location: '/login' } })`, with your `base` in the path if you set one. Any other value, such as `false`, a path or the value of `(ctx) => (ctx.locals.lang = …)`, refuses the request with a 500 and a line in the server log. The full rule: [What a middleware returns](/docs/server#what-a-middleware-returns). An API route handler follows it too. When `onLimit` of `rateLimitMiddleware` returns no `Response`, the request gets the default 429.

| Middleware                | Import path                  | Purpose                                            |
| ------------------------- | ---------------------------- | -------------------------------------------------- |
| `cacheMiddleware`         | `@pyreon/zero/cache`         | Per-path `Cache-Control` overrides (`rules`)       |
| `securityHeaders`         | `@pyreon/zero/cache`         | [Security headers](#security-headers) for a plain `createHandler` (on by default in `createServer`) |
| `varyEncoding`            | `@pyreon/zero/cache`         | `Vary: Accept-Encoding` when a proxy compresses, with `compression: false` |
| `corsMiddleware`          | `@pyreon/zero/cors`          | CORS on every answer, API routes included          |
| `rateLimitMiddleware`     | `@pyreon/zero/rate-limit`    | A number of requests per client and time window    |
| `compressionMiddleware`   | `@pyreon/zero/compression`   | [Compression](#compression) for a plain `createHandler` (on by default in `createServer`) |
| `cspMiddleware`           | `@pyreon/zero/csp`           | Content-Security-Policy with per-request nonce     |
| `loggerMiddleware`        | `@pyreon/zero/logger`        | Structured request logging                         |

```ts
import { cacheMiddleware } from '@pyreon/zero/cache'
import { corsMiddleware } from '@pyreon/zero/cors'
import { rateLimitMiddleware } from '@pyreon/zero/rate-limit'

cacheMiddleware({ rules: [{ match: '/docs/*', control: 'public, max-age=0, s-maxage=300' }] })
corsMiddleware({ origin: ['https://app.com'], credentials: true, maxAge: 86400 })
rateLimitMiddleware({ max: 20, windowMs: 60_000, include: ['/api/*'] })
```

**A page's `Cache-Control` is decided by zero, once, on the final HTML response; not by middleware.** By default every page is `private, no-cache` (the in-process ISR cache still stores and serves ISR pages); shared caches get a page only with the opt-in `isr.sharedCache`, under the conditions listed under **CDN caching** in the ISR section above. Non-HTML answers (a feed, an event stream, JSON, a redirect) keep what they had. A `Cache-Control` your middleware or loader sets wins. Static assets never reach the server: the adapters serve `<base><assetsDir>/` immutable. `cacheMiddleware` therefore only sets the explicit per-path overrides you list in `rules`; a rule that sends `private`, `no-store` or `no-cache` to an ISR page also stops the ISR cache from storing it, and a `public` rule does not let it store a credentialed visitor's page. Its former `pages`, `immutable`, `static` and `staleWhileRevalidate` options are gone (passing one warns): their page default was `no-cache`, which the ISR cache refuses, so an app scaffolded with `--mode isr` never served a page from its cache.

**Header middleware reaches every answer, not only pages.** `corsMiddleware`, `varyEncoding` and `rateLimitMiddleware` (and the default [security headers](#security-headers)) put their headers on the final response of the request, whoever built it: a rendered page, zero's own endpoints, and an API route's own `Response` (its 2xx, 4xx, redirects, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler), in `zero dev` as in production and on every adapter. A header the answer sets itself wins, and an answer that sets its own `Access-Control-Allow-Origin` gets none of `corsMiddleware`'s headers. `Vary` is merged. `cacheMiddleware` rules and `cspMiddleware` still apply to pages only: an API route sets its own `Cache-Control` (without one it is private when the [session](#signed-cookie-sessions-pyreonzerosession) was read), and a CSP governs documents. The headers go on a copy of the answer, never on the `Response` object the route returned, so a module-level `Response` shared by every visitor stays clean; a protocol switch (`101`, a WebSocket answer) and `Response.error()` pass through untouched. An answer that grants shared caching itself (`public`, `s-maxage`, a CDN header) gets no rate-limit headers. API answers get the framing headers too: allow one with `routeRules[glob].frame`, or set `X-Frame-Options` (or `Content-Security-Policy: frame-ancestors`) on its `Response`. `corsMiddleware({ credentials: true })` needs `origin` as a list or a predicate: with `'*'` (the default) it throws when created, because any site could then make requests with the visitor's cookies (and browsers refuse `*` with credentials). Every answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin`, allowed origin or not. Some CDNs ignore `Vary: Origin` and would hand one origin's answer to another: do not let a CDN store such an answer (keep it `private`), or make the origin part of the CDN's cache key.

**`loggerMiddleware` logs each request once its final response exists**, in production (`createServer`, every adapter), in `zero dev` and under a plain `@pyreon/server` `createHandler`: method, path, status and duration, as `  GET     /about 200 12ms` (`format` receives the same `LogEntry`, with `status`, `ip`, `error` and `reportedError`). Put it first in `middleware` so the duration covers the rest of the chain. The duration ends when the response is produced, which is time to the response headers: a streamed page's body may still be sending, and the logger never holds or reads it. A request that failed (a throwing middleware, API route or render, answered with an error status) is logged with the error through `console.error`. An error reported through `ctx.reportError` on a request that was still answered (a failed server action) is logged with the status sent, marked `(error reported)`, through `console.warn`. An error raised while a streamed body is already sending is not on the line (it was written when the response started): `onError` receives it with phase `'stream'`. Requests the server builds for itself (ISR background revalidations) are not logged, and a middleware called by hand outside these entries logs nothing.

`ip` is the client's SOCKET address, supplied by the node and bun adapters. Behind a reverse proxy or load balancer that is the proxy's address, and on the Vercel, Netlify, Cloudflare and Deno adapters it is `undefined`. `X-Forwarded-For` is not read by default, because the client can write it; pass `trustProxy` (the number of proxies in front of the server, as for `rateLimitMiddleware`) to log the address your proxy recorded.

**`rateLimitMiddleware` does not read `X-Forwarded-For` unless you tell it a proxy is there.** That header is part of the request, so its first entry is whatever the caller claimed — keying on it lets a rotating header bypass the limit entirely, and lets a prepended victim address spend the victim's bucket. Declare the chain with `trustProxy`, or key on something you control:

```ts
// Exactly one reverse proxy in front (nginx, a cloud load balancer):
rateLimitMiddleware({ max: 20, windowMs: 60_000, trustProxy: true })

// Two trusted hops → the client is the 2nd entry from the right:
rateLimitMiddleware({ max: 20, windowMs: 60_000, trustProxy: 2 })

// Or ignore the network entirely and key on a session:
rateLimitMiddleware({ max: 20, windowMs: 60_000, key: (ctx) => userIdFrom(ctx) ?? 'anon' })
```

`windowMs` is in milliseconds. The middleware throws when it is created with a `max` or `windowMs` that is not a number in range, and with an option it no longer has: `window` (seconds) is `windowMs`, so multiply by 1000, and `keyFn` is `key`. A `windowMs` below 1000 warns in development.

With no `trustProxy` and no `key`, the limiter uses the socket address a host adapter published on the request (`remoteAddress(ctx.req)` from `@pyreon/server`), and otherwise puts every caller in ONE shared bucket — warning once so the misconfiguration is visible rather than silent. `ctx.locals.remoteAddress` is no longer set (it would make every page per-visitor): a custom `key` that still reads it gets `undefined`, so dev warns once with a `[Pyreon]` message.

### Composing them — `@pyreon/zero/middleware`

Each built-in ships from its own subpath. `@pyreon/zero/middleware` carries the two helpers for combining them.

**`compose(...middlewares)`** runs middleware in order and **short-circuits on the first `Response`**. If every one returns `void`, the composed middleware returns `void` and rendering continues.

```ts
import { compose } from '@pyreon/zero/middleware'
import { corsMiddleware } from '@pyreon/zero/cors'
import { rateLimitMiddleware } from '@pyreon/zero/rate-limit'
import { cacheMiddleware } from '@pyreon/zero/cache'

const combined = compose(
  corsMiddleware({ origin: '*' }),
  rateLimitMiddleware({ max: 100 }),
  cacheMiddleware({ rules: [{ match: '/docs/*', control: 'public, s-maxage=300' }] }),
)
```

Order is the contract: a rate limiter placed after a cache never sees a cached hit.

**`getContext(ctx)`** is a bag for middleware to pass data *to each other* without coupling to one another's names. It is kept outside `ctx.locals` (keyed by the request), so the page never receives it and it never makes a page per-visitor.

```ts
import { getContext } from '@pyreon/zero/middleware'

const auth: Middleware = (ctx) => {
  getContext(ctx).userId = 'user_123'
}

const logging: Middleware = (ctx) => {
  console.log('user:', getContext(ctx).userId)
}
```

It creates the bag on first call, so neither middleware has to know which ran first. Use `ctx.locals` for data the **page** should read (it makes the page per-visitor when it holds a value), `ctx.islandLocals` for data only a server island reads, and `getContext` for data only middleware cares about.

### CSP Nonce

```tsx
import { cspMiddleware, useNonce } from '@pyreon/zero/csp'

// in createServer({ middleware: [...] }), src/entry-server.ts
cspMiddleware({ directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'nonce'"] } })

function InlineScript() {
  return <script nonce={useNonce()}>console.log('safe')</script>
}
```

Directive names are camelCase. A name `cspMiddleware` does not know, such as `'script-src'`, throws when the middleware is created. On the pages it covers, this policy replaces the default one of [`security.csp`](#security-headers).

### Dev runs the production request pipeline

`vite dev` runs the same middleware chain `createServer` builds in production — the server entry's own `middleware` (`src/entry-server.ts`), then the locale negotiation of `zero({ i18n })` (see [i18n](#i18n)), route middleware, API routes, server-island fragments, `/_pyreon/data` and `/_zero/actions/*` — before rendering the page, and a non-GET request to a page gets the same 405 as production. The middleware and the page render are one request in dev as in production (one handler scope, kept open across the render): an error handler a middleware registers with `registerErrorHandler` hears the page render's errors, and a per-visitor mark the render sets reaches the page response. Security headers, auth gates and middleware `locals` therefore behave the same in dev as in production, including the per-visitor rule: a page whose locals carry visitor data gets `Cache-Control: private` (every shared-cache header removed) and `x-pyreon-per-visitor: locals`. Dev decides that from the same presence rule production applies, because its page render runs in Vite's SSR copy of the runtime; dev has no ISR cache, so the cache half of the rule (never served from or stored in ISR) is production-only. As in production, functions in `zero({ ... })` do not run: pass them to `createServer` in `src/entry-server.ts`.

## API Routes

API routes are `.ts` files in `src/routes/api/` that export HTTP method handlers and return `Response` objects.

```ts title="src/routes/api/posts.ts"
import type { ApiContext } from '@pyreon/zero/api-routes'

export function GET(ctx: ApiContext) {
  return Response.json([{ id: 1, title: 'Hello World' }])
}

export async function POST(ctx: ApiContext) {
  const body = await ctx.request.json()
  return Response.json({ id: 2, ...body }, { status: 201 })
}
```

| File                            | URL                  |
| ------------------------------- | -------------------- |
| `src/routes/api/posts.ts`       | `/api/posts`         |
| `src/routes/api/posts/[id].ts`  | `/api/posts/:id`     |
| `src/routes/api/[...path].ts`   | `/api/*` (catch-all) |

An API route has one address, the text that middleware reads in `ctx.url.pathname`. For a name with an accent or a space it is the escaped one (since 0.63): `src/routes/api/café.ts` answers `/api/caf%C3%A9`.

Wire them via the virtual module. They run before SSR and dispatch by URL + HTTP method; unsupported methods return `405` with an `Allow` header. API routes also work in dev (the plugin dispatches them in the dev server).

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'

export default createServer({ routes, apiRoutes })
```

### Using a backend proxy in dev

Vite's [`server.proxy`](https://vite.dev/config/server-options#server-proxy) works in `zero dev` — zero's dev middlewares yield any URL owned by a proxy context to Vite's proxy middleware instead of handling it themselves:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssr' })],
  server: {
    proxy: {
      // Prefix contexts and ^-RegExp contexts both work (Vite semantics).
      '/api/backend': 'http://localhost:8080',
      '/graphql': 'http://localhost:8080',
    },
  },
}
```

When a proxy is configured, the dev server logs `[Pyreon] zero dev: honoring vite server.proxy for: <contexts>` on boot.

**Dev request precedence**: fs API routes (`src/routes/api/*`) > `server.proxy` > SSR / 404 handling. A file-system API route always wins over a proxy context covering the same path — matching production, where `server.proxy` doesn't exist. Unmatched `/api/*` requests also fall through zero's SSR/404 handling entirely (proxy or not), so user-registered dev middleware is never shadowed.

An answer that comes through a proxy keeps the headers of its server: zero adds no [security headers](#security-headers) to it, in dev and in `vite preview`.

**Production note**: `server.proxy` is dev-only by Vite's design. In production, put a real reverse proxy (nginx, Caddy, your platform's rewrites) in front of the app, or expose the backend through [API routes](#api-routes).

## Server Actions

A server action is a function that runs on the server and is called from the page. Put it next to the page that uses it, as the route's `action` export, and submit it with `<Form>`:

```tsx title="src/routes/posts/new.tsx"
import { redirect } from '@pyreon/router'
import { defineAction, fail, Form, useSubmission } from '@pyreon/zero/actions'
import { db } from '../../server/db'

export const action = defineAction(async ({ formData }) => {
  const title = String(formData?.get('title') ?? '').trim()
  if (!title) return fail(422, { error: 'Title is required', title })
  const id = await db.posts.create({ title })
  throw redirect(`/posts/${id}`)
})

export default function NewPost() {
  const submission = useSubmission(action)
  return (
    <Form action={action}>
      <input name="title" />
      <button disabled={submission.pending()}>Create</button>
      <p>{() => submission.result()?.error ?? ''}</p>
    </Form>
  )
}
```

This form works **without JavaScript**. `<Form>` renders a real `<form method="post" action="?_action=…">`, and a query-only action URL posts to the page itself, base path and locale prefix included. The server runs the action, then:

- a `redirect()` (thrown or returned) answers `303 See Other`, so the browser follows with a GET (POST/Redirect/GET, and a refresh does not resubmit). So does every other redirect after a form post, whatever status it asks for: one a loader, a guard or a component makes while the page renders again, and `requireUser`'s. A `Response` your middleware builds itself keeps its status;
- anything else re-renders the page with the result available to `useSubmission(action).result()`, under the result's status: `200` for plain data, the given status for `fail(status, data)`, `500` for an unexpected error (whose message is shown only outside production).

When JavaScript runs, `<Form>` intercepts the submit and sends the same request with `fetch`; the server answers JSON instead of HTML. Nothing navigates: `useSubmission` shows `pending()` and the optimistic `input()` (the `FormData` being sent) while it runs, then `result()`, `status()` and `error()`. On success the current route's loaders re-run in place (`router.revalidate()`) and the form's fields reset; a `redirect()` navigates client-side.

A plain `<form method="post">` without `<Form>` also reaches the route's `action` export, since a POST to a page that exports `action` runs it.

### Submissions

`useSubmission(action)` returns the same state wherever it is called for the same action, so a spinner in the header and the form agree. Its `submit(data, options?)` sends a submission programmatically. Refreshing after success is controlled by `revalidate`, on `<Form>` or in `submit`'s options:

| `revalidate` | After a successful submission |
| --- | --- |
| `true` (default) | the current route's loaders re-run in place |
| `false` | nothing is refreshed |
| `['posts', 'stats']` | only those loader cache keys (`loaderKey` values) are invalidated; they re-run on the next navigation that needs them |

`<Form>` also takes `resetOnSuccess` (default `true`) and `onSuccess(data)`. Other attributes pass through to the `<form>` element; add `enctype="multipart/form-data"` for file inputs.

### Validating the input — `defineAction(schema, handler)`

Pass a [Standard Schema](https://standardschema.dev) (zod, valibot, arktype, `@pyreon/validate`'s `s`) before the handler and the input is validated before the handler runs. The handler receives the schema's parsed output, typed:

```tsx title="src/routes/posts/new.tsx"
import { z } from 'zod'
import { defineAction, Form, useSubmission } from '@pyreon/zero/actions'

export const action = defineAction(
  z.object({ title: z.string().min(1, 'Title is required'), views: z.coerce.number().int() }),
  async (input, ctx) => db.posts.insert(input), // input: { title: string; views: number }
)

export default function NewPost() {
  const sub = useSubmission(action)
  // result() is the handler's return value OR an ActionInputError; narrow on `issues`.
  const titleError = () => {
    const r = sub.result()
    return r && 'issues' in r ? (r.issues.find((i) => i.path === 'title')?.message ?? '') : ''
  }
  return (
    <Form action={action}>
      <input name="title" />
      <p>{titleError}</p>
      <input name="views" />
      <button>Create</button>
    </Form>
  )
}
```

An invalid input never reaches the handler: the action returns `fail(422, { error: 'Invalid input', issues })`, where `issues` are `@pyreon/validation` `FieldIssue`s: a dotted `path` (`title`, `items.0.qty`, `''` for the root), the schema's `message`, its `code` and i18n `key`, and only the `params` the schema declared itself (`min`, `max`, `length`, `expected`, …). Everything in an issue is visible to the client, so `actual`, `received` and anything else computed from the submitted value stay on the server; a custom `@pyreon/validate` check sends its params only when marked `publicParams: true`. With `@pyreon/form`, `setIssues(form, issues)` from `@pyreon/form/issues` puts them on the fields, and a form created with `issues: fieldIssues()` whose `onSubmit` returns the direct call (`onSubmit: (values) => createPost(values)`) does it for you. The input is the JSON body for a direct call, or the form fields as an object for a form post. A repeated name becomes an array, and values stay strings or `File`s, so use coercing schemas (`z.coerce.number()`) for numbers and booleans in forms. Called on the server, the action validates too and returns the failure instead of running the handler.

### Keeping what was typed after a failed post

Without JavaScript, a failed post re-renders the page, and a plain `<input name="title" />` comes back empty. Pass the submission to `formEcho` from `@pyreon/form/echo` and bind every field of the form through it:

```tsx
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'

export const action = defineAction(signUp)

// In the page:
const sub = useSubmission(action)
const form = useForm({ initialValues: { email: '', bio: '', password: '' }, onSubmit: () => {} })
const echoed = formEcho(form, sub)

<Form action={action}>
  <input {...echoed('email')} />
  <textarea {...echoed('bio')} />
  <input type="password" {...echoed('password')} />
</Form>
```

The binder writes each field's `name` and fills in its posted value. A password, a checkbox and a file get their name only, and come back as the form starts them. A field bound with `form.register` has no `name` here, so it is not posted. Always write `method="post"` (`<Form>` does it for you): in a `<form>` without it the browser puts every named field, the password too, into the address.

Echo is safe by default:

- Only a field bound through the `formEcho` binder takes its posted value back. Nothing is echoed without it.
- A password never comes back, whatever the field is called. What was typed into an `<input type="password">`, or a web component with that type, is taken out of the finished page, and so is a field with `autocomplete="new-password"`, `current-password`, `one-time-code`, `cc-number` or `cc-csc`. The value of a field that reads like a secret, or is declared as one, is dropped before the page even renders (see below). A stored value your app itself shows in a password field stays.
- Files are never echoed. The posted text fields kept for echo are capped at 64 KiB in total; a field past the cap is not kept.
- The posted values stay on the server, in the state of that one request. Only the values an echo field read reach the page, escaped, in the field and in the hydration template at the end of the document, so the browser hydrates the same values. The template gets a value only when an input, textarea or select with that name is on the page: a value you read for anything else (a line of text) is missing in the browser, and the development server says so. It does not matter where the field is: after the form with a `form` attribute, in a second form on the same action, or in a plain `<form method="post">`.
- The answer is `Cache-Control: private, no-store`, so it never lands in a shared cache.
- Echo applies only to a failed answer (status 400 or above) of a post made without JavaScript. With JavaScript, the fields keep what was typed anyway.

`useSubmission(action).echo(name)` reads one posted value directly, for a field you bind by hand. For a secret it is always `undefined`. Do not use an echoed value in a query key: the key travels with the data of the query.

**The errors of a failed post.** Put the issues on the form in the component, once. It works without JavaScript, after hydration and with JavaScript:

```tsx
import { effect } from '@pyreon/reactivity'
import { formMessage, setIssues } from '@pyreon/form/issues'

effect(() => {
  const result = sub.result()
  if (result && 'issues' in result) return setIssues(form, result.issues)
  // fail(409, { error: 'This name is taken' }), or a handler that threw
  const message = result && 'error' in result ? result.error : sub.error() && 'Could not sign up. Please try again.'
  setIssues(form, message ? [{ path: '', message }] : [])
})

<p {...form.errorProps('email')}>{() => form.fields.email.error()}</p>
<p role="alert">{() => formMessage(form, 'Could not sign up. Please try again.')}</p>
```

**One action in several rows.** Every form that uses the action sees the same submission. Post the row's id, let the handler return it with the message (`fail(422, { id, error })`), and give the submission only to its row:

```tsx
function Row(props: { id: string; title: string }) {
  const sub = useSubmission(rename)
  const form = useForm({ initialValues: { title: props.title }, onSubmit: () => {} })
  const echoed = formEcho(form, sub.echo('id') === props.id ? sub : undefined)
  return (
    <Form action={rename}>
      <input type="hidden" name="id" value={props.id} />
      <input {...echoed('title')} />
      <p>{() => (sub.result()?.id === props.id ? sub.result()?.error : '')}</p>
    </Form>
  )
}
```

#### Secrets

A field is a secret, without you doing anything, when

- the page writes it as an `<input type="password">`, or you bind it with `echoed(name, { type: 'password' })`, or
- its name says so, in any case and with words around it: `password`, `newPassword`, `password_confirm`, `pass`, `pwd`, `passcode`, `secret`, `token`, `apiKey`, `otp`, `mfa`, `recoveryCode`, `pin`, `cvc`, `cardNumber`, and `passwort`, `kennwort`, `heslo`, `hasło`, `contraseña`, `senha`, `wachtwoord`, `mot_de_passe`.

Name the ones nobody can guess on the action itself, with `secrets`. An IBAN or a social security number is one of them: it is kept by default, because visitors want to check what they typed.

```ts
export const signUp = defineAction(handler, { secrets: ['maiden_name'] })
export const pay = defineAction(paymentSchema, handler, { secrets: ['iban', 'ssn'] })
```

A harmless field whose name reads like a secret comes back empty too. In development the server then says that the field isn't kept because of its name: rename it, or declare it if it is a secret.

- The handler receives the values as usual. After a failed post without JavaScript, the server drops a secret by name before the page renders, so no form, component or render order can bring it back.
- Write the name the field is posted under. It does not have to be in the schema: declare `confirmPassword` too when the form posts it.
- A name covers everything nested under it, in both spellings: `card` covers `card.cvc` and `card[cvc]`. Positions in a list do not count: `members.password` covers `members[0][password]` and `members.1.password`. A text that cannot be a field name (`'account.'`, `' password'`, `'members.*.password'`) throws when the action is defined.
- **A check must not put the typed value into its message.** Write a fixed sentence ("At least 12 characters"). As a safety net for library messages that do quote it, or a cut piece of it: in the `issues` of every `fail()`, from the action's schema or from your handler, an issue keeps its message ("At least 12 characters", "Passwords must match") unless the message contains a secret, declared or named like one, or four or more characters of it in a row (about a third of a secret of 18 characters or more); letter case and JSON or HTML escaping do not matter. A declared secret of up to three characters counts when the whole of it appears in an issue about its own field; one known only by its name is not compared then. So declare a card's CVC (`secrets: ['card.cvc']`), although its name is recognised: it has three digits. A second comparison looks at letters and digits only, so six of them in a row (more of a long secret) count even when they are grouped or accented differently (`123 456` typed, `123456` in the message). A declared file counts when its whole name appears. Such a message becomes `Invalid value`, with and without JavaScript, and the issue keeps its `code` and `key`. This can also happen by chance: a visitor who types `password1` gets `Invalid value` instead of "Password is too weak". It is a safety net, not a guarantee, so keep the typed value out of your messages. Secrets of more than 16,384 characters in total, more than 20 declared files, and messages of more than 4,096 characters are not compared: the message is replaced.
- An issue is sent with its `path`, `message`, `code`, `key` and `params` only, also when your handler returns the issues of a schema library as they are. The `path` stays as you gave it, a text or a list (valibot's list keeps the `key` of each part). The safety net covers the message and the `params`. An issue's `path`, `code` and `key` are sent as the schema sets them and are not compared: never build them from input. In development, the message of an error **thrown** inside a schema or a handler also reaches the page; in production the page says `Internal server error` and only the server log has the message.
- A field that is a secret only because it is an `<input type="password">` is not known when the messages are written. Declare it when a message could quote it.
- Bind a secret through `formEcho` like the others: it gets its name and stays empty. `useSubmission(action).echo()` returns `undefined` for it, on the server and in the browser.
- At most 1,000 issues are sent, and at most 2,000 characters of a message: the browser reads no more.
- A secret, declared or named like one, is also left out of the data your handler returns with `fail()`, so `fail(422, { values })` with the whole post in it is safe. It is found by its value: under any key, at any depth, in lists and in class instances. A longer text that holds the whole value (`{ error: '"hunter2" is weak' }`) becomes `Invalid value`. Any posted text under a key that reads like a secret is left out too. The development server names the place. A message under the same key (`errors: { iban: 'Not valid' }`) stays, and so does a value you made from the secret, such as a hash. The rule goes by value, so a harmless field that happens to hold the same text as the secret is left out as well; a declared secret of up to three characters only counts under its own key. When something is left out, an object of a class in the data is copied with its public fields and methods, so a getter that reads a private `#field` throws on the copy: return plain data. The fields of a form and the top level of a JSON body are read before your handler runs, a nested value after it: when the handler writes over one (`ctx.json.user.password = hash`), the old value is no longer known as a secret, so do not return it. Not read: the contents of a `Map` or a `Set`, which JSON does not send either. A successful result is shown as is.
- When a message quotes a field named like a secret, the development server logs a `[Pyreon]` warning. It is only a hint: it needs a value of at least four letters or digits with a digit among them, because a typed word can be part of a fixed sentence.
- **Logs keep what you throw.** An error with the typed value in its text (``throw new Error(`cannot store ${password}`)``) is written to the server's log and passed to `onError` as it is.

### Calling an action directly

A `defineAction` result is also a plain async function: `await createPost({ title })` POSTs JSON to `<base>/_zero/actions/<id>` (the active router's base, or with no router the `base` zero's plugin built the app with). On the server it calls the handler directly. Either way the call ends the way the action's type says:

```ts
import { isActionFailure } from '@pyreon/zero/actions'

const result = await createPost({ title })
if (isActionFailure(result)) {
  // A fail(status, data) the action returned, its schema's 422 included:
  // result.status === 422, result.data.issues — [{ path: 'title', message: '…' }]
} else {
  // the handler's return value
}
```

- The handler's return value resolves the call. A handler that returns nothing resolves it with `undefined`, in the browser too.
- A `fail(status, data)` the handler returned, including a schema's `422`, resolves the call with that failure: `isActionFailure(result)` is true and `status` and `data` are intact, whatever the status.
- A thrown `redirect()` to a path in the app starts the router navigation, then rejects the call with the redirect error, as the same call throws on the server (where it propagates, so the loader or render that made the call redirects). Tell it apart with `isRedirectError(err)` from `@pyreon/zero/actions`; a `finally` runs. A call nobody awaits (`onClick={() => save()}`) is not reported as an unhandled rejection for the redirect (a real failure still is). If the navigation the redirect starts fails, the router reports it once (`onError`, else the console), as for a `<Form>` redirect or a `<Link>` click, and the call still rejects with the redirect error. Code that awaits the call and shows its error must let the redirect pass:

  ```ts
  import { isRedirectError } from '@pyreon/zero/actions'

  async function onSave() {
    try {
      await save(input)
    } catch (e) {
      if (isRedirectError(e)) return // the router is already navigating
      show((e as Error).message)
    }
  }
  ```
 A `redirect()` to an `http(s)` URL loads that page, and the call stays pending while the page goes away. A target that is not navigable (`javascript:`, `//host`) is never followed: the call rejects.
- A thrown error rejects the call. In the browser its message is the server's (`Internal server error` in production).
- An answer the action did not produce rejects the call with `[Pyreon] Action failed: HTTP <status>` (a development build adds which case it was; `pyreon doctor diagnose` explains the short form): a refusal from middleware in front of it (a `401`, an origin `403`, a `413`), an unknown action (the message says to reload the page: it was built before the latest deploy), a proxy's error page, a network failure, and a `2xx` that did not come from the action endpoint (a static host or SPA fallback answering `/_zero/actions/*` with a page).
- When middleware in front of the action redirects (a sign-in gate), the browser loads the page it redirected to, on this origin or another (Auth0, Okta): the server turns the redirect into an answer `fetch` can read, and a `next=` that named the action request names the page the visitor was on. A `307`/`308` back to the same action request is followed with its body, and the action's own answer comes back.
- An argument holding a `File`, `Blob` or `FormData` is refused before sending (JSON would send `{}`): submit files with `<Form>` or `useSubmission(action).submit(formData)`.
- A handler that returns or throws a `Response` is an error: answer with data, `fail()` or `redirect()`, and use an [API route](#api-routes) for a hand-built response.

During a rolling deploy, `<Form>` and `useSubmission` on a new page still read the answer of a zero server from before the answer header: only its exact envelope, at the status it was sent with, and not one reached through a redirect. The direct call cannot (the old endpoint answered it with plain JSON): it rejects until the server is updated.

`<Form>` and `useSubmission` read the answer and follow redirects the same way: `result()` and `status()` hold a `fail()`'s data and status, and `error()` and `status()` hold a refusal's message and status (`500` for a network failure). `onSuccess` and the form reset run only when that submission succeeded, never after a redirect. Two forms of one action (one per product) each get their own answer; the shared `useSubmission` state is the newest submission's.

The `ActionContext` exposes `request`, `json` (for JSON bodies), `formData` (for form and multipart bodies), `headers` and [`invalidate`](#refreshing-queries-after-an-action).

### Refreshing queries after an action

An action knows what it changed, so it names the [queries](/docs/query) that are out of date now. The browser that called it fetches the ones on screen again and marks the others stale:

```ts
import { defineAction } from '@pyreon/zero/actions'

export const createPost = defineAction(PostInput, async (input, ctx) => {
  const post = await db.posts.insert(input)
  ctx.invalidate(['posts'], ['stats', post.authorId])

  return post
})
```

- One array per key. A key matches every query that starts with it, as `invalidateQueries({ queryKey })` does; `[]` matches all of them. Share the key with the component (`postsQuery.queryKey`) so the two cannot drift.
- It works for `<Form>`, `useSubmission` and a direct call alike, on every client under a mounted `<QueryClientProvider>`, with nothing to wire up. The queries are invalidated before a `redirect()` is followed or the route's loaders run again.
- The browser is told however the action ends: with a value, a `fail()`, a `redirect()` or an error, because what was written before a failure is still written. Call it after the write.
- **The keys travel to the browser**, so put nothing private in one: no session id, no address of another user.
- JSON values only. A key with a `Date`, a `BigInt`, a class instance or an array item that is `undefined` would reach the browser as another key, so it is skipped and logged on the server; the action and its other keys go on. An object field that is `undefined` counts as absent, as it does in the query's own key.
- Without JavaScript a form post loads a new page, which fetches its own data. A direct call on the server, an API client that calls the endpoint itself, and an app without `@pyreon/query` have no query client to tell: it does nothing there. Other visitors and other tabs are not told either.

### Security

`createServer` mounts actions for you, after your app middleware and the route middleware of the page that **declares** the action (its layouts' and its own), so an auth gate on the page also gates its action. That holds for route middleware and for app-wide middleware that decides by path: the gates run for the action's own URL and for the declaring page (see [the path middleware sees](#the-path-middleware-sees)). It holds whichever URL the action is called on: `/_zero/actions/<id>`, or a form posted to another page with `?_action=<id>` (that page's middleware runs too). An action defined outside a page module (a shared `src/actions.ts`) has no declaring page: app-wide middleware sees its endpoint URL, and in an app with route middleware it is refused with `403` rather than run without a gate. So define each action in the page (or the page's `.server.ts` sibling) whose middleware should guard it.

**The action checks what it acts on.** The middleware of the page `/teams/[id]` decides who may use that page; the team an action changes is in the action's input, which the caller writes. Check in the action that this visitor may change that team.

- **Origin check.** A cross-origin POST is rejected with `403` on both `/_zero/actions/*` and page form posts. The browser's `Sec-Fetch-Site` decides; without it, `Origin` (else `Referer`) must be the app's own. Allow specific origins with `createServer({ actions: { corsOrigins: ['https://admin.example.com'] } })`. Still set `SameSite=Lax` (or `Strict`) on auth cookies.
- **A form post that names no origin** (none of those three headers) is rejected with `403` too. Current browsers always send one, so this concerns other clients: a script or a webhook that posts a form. Let it send `Origin` with the app's own origin, or JSON, which is accepted without. `actions: { allowMissingOrigin: true }` accepts such form posts from anyone, for every action.
- **Calling actions from another origin** (`useSubmission(action).submit(data, { url })` or a direct call from a page on another origin) also needs the browser's CORS: the request sends `X-Zero-Action`, and the caller reads the answer only under `X-Zero-Action-Answer`. With `corsMiddleware`, allow the one and expose the other: `corsMiddleware({ origin: ['https://admin.example.com'], allowedHeaders: ['Content-Type', 'Authorization', 'X-Zero-Action'], exposedHeaders: ['X-Zero-Action-Answer'] })`. Without the exposed header every answer reads as `Action failed: HTTP <status>` (it did not come from the action endpoint). Middleware sees such a call as one for the route pattern of the page that declares the action (`/teams/:id`).
- **Body limit.** Action requests over 1 MiB are rejected with `413` before the handler runs, checked on `Content-Length` and again while reading, so a missing header does not bypass it. Raise it for uploads with `actions: { bodyLimit: 10 * 1024 * 1024 }`.
- **Every action is reachable from a fresh server.** At build time zero scans `src/` for `defineAction` calls and gives the server a manifest of every action id and the module that defines it, so an action request loads that module on demand. Navigating client-side straight to a page and submitting its form works before any server render has loaded the page. Under `vite dev` the manifest updates when a file that defines actions is added, edited or removed.
- **Handlers stay on the server.** Each action's id is derived at build time by zero's Vite plugin from the defining module's path and the name the action is assigned to, so the client and server bundles agree on it. The plugin removes the handler from the client bundle, along with imports that only the handler used. `defineAction` therefore requires `zero()` in your Vite config: without it, a call in the browser throws in production and warns in development.

A route whose `action` export is not a `defineAction()` result answers `500` and logs how to fix it, since only `defineAction` keeps the handler out of the client bundle.

The form's action keeps the page's own query (`?page=2&_action=…`), so loaders see it on the POST and its re-render. App and route middleware run once per submission: the re-render reuses their `locals` and response headers instead of running them again.

Actions run the same way under `vite dev`: form posts, enhanced submissions and `/_zero/actions/*` all go through the same request pipeline as production, and a no-JS re-render reuses the POST's middleware results there too.

Each action's id is derived at build time by zero's Vite plugin from the defining module's path and the name the action is assigned to, so the client bundle and the server bundle agree on it and it stays the same across rebuilds and HMR. The plugin also removes the handler from the client bundle, along with imports that only the handler used, so server-only code such as a database client does not ship to the browser. `defineAction` therefore requires `zero()` in your Vite config: without it, a call in the browser throws in production and warns in development.

## SEO

Zero auto-generates `sitemap.xml` and `robots.txt` at build time. Declare it directly on `zero()` — no separate plugin import:

```ts title="vite.config.ts"
export default {
  plugins: [
    pyreon(),
    zero({
      seo: {
        sitemap: { origin: 'https://example.com', changefreq: 'weekly', priority: 0.8 },
        robots: { rules: [{ userAgent: '*', allow: ['/'] }], sitemap: 'https://example.com/sitemap.xml' },
      },
    }),
  ],
}
```

The standalone form (`import { seoPlugin } from '@pyreon/zero/seo'` + a separate `seoPlugin({...})` plugin entry) keeps working — `zero({ seo })` is the same config object, auto-wired.

**`lastmod`.** Set `sitemap: { lastmod: 'build-time' }` to stamp every entry with the build date (`YYYY-MM-DD`), or pass an explicit ISO date. Per-entry `additionalPaths[].lastmod` always wins. `'build-time'` is the honest automated choice — file mtimes are unreliable in CI (a git checkout stamps checkout time on every file), so "when did this deploy happen" is the strongest truthful freshness signal.

**`exclude`.** A string entry drops that path and everything under it on a segment boundary (`'/blog'` drops `/blog` and `/blog/post`, not `/blogroll`). To drop one page but keep its children, pass a RegExp: `exclude: [/^\/why$/]` drops `/why` and keeps `/why/<id>`. Both forms apply to file-scanned routes and to `additionalPaths`. When the app has a base, name a page without it: `'/drafts'`, not `'/app/drafts'`. An `additionalPaths` entry that you write with the base is also found the way you wrote it. With `zero({ i18n })` a page has one name in all languages: `'/admin'` drops `/de/admin` too, and `'/de/admin'` drops the German page only. A page whose address has no language prefix (the default language, unless the strategy is `'prefix'`) can only be dropped in all languages.

**`origin` and a base.** Keep `origin: 'https://example.com'` when the app has a [`base`](#base-path): `zero({ seo, ai })` adds it to the addresses in the sitemap, the feed and `llms.txt`, so they are the same as the canonical URLs of `<Meta>`. An `origin` that ends with the base already gives the same files. A full URL in `additionalPaths` or the feed stays exactly as you write it, also when it is on another site. When you call `generateSitemap` or `generateRssFeed` yourself, include the base in `origin`.

`generateSitemap(paths, config)`, `generateRobots(config)`, and `jsonLd(data)` are also exported for manual use. In SSG mode, the sitemap can be driven by the actual prerendered path set including dynamic and per-locale variants — see [SSG → Sitemap](/docs/ssg#sitemap-from-resolved-paths).

**Per request.** `seoMiddleware(config)` takes the same config and answers `/sitemap.xml`, `/robots.txt` and `/rss.xml` when they are asked for, in development and on the built server. The sitemap lists the app's routes without a param, in every language of `zero({ i18n })`; `additionalPaths` adds the others. It lists the pages behind a sign-in too, unless `exclude` names them. (The `sitemap.xml` of an SSG build with `useSsgPaths` leaves those out by itself.) When the build has a `robots.txt` or `sitemap.xml` of its own, from `public/` or `seoPlugin`, a host serves that file and does not ask the server. `hreflang: true` links the languages of a page:

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { createServer, seoMiddleware } from '@pyreon/zero/server'

export default createServer({
  routes,
  middleware: [seoMiddleware({ sitemap: { origin: 'https://example.com' } })],
})
```

When the app has a [`base`](#base-path), the sitemap and the feed are below it (`/app/sitemap.xml`), and so are the addresses in them. `/robots.txt` stays at the root of the site, the only place where crawlers ask for it.

## Font Optimization

`fontPlugin` (`@pyreon/zero/font`) downloads Google Fonts at build time and self-hosts them; in dev it falls back to the CDN.

```ts title="vite.config.ts"
import { fontPlugin } from '@pyreon/zero/font'

export default {
  plugins: [
    fontPlugin({
      google: [
        'Inter:wght@400;500;700',
        { family: 'Fira Code', weights: [400, 700] },
        { family: 'Roboto Flex', weightRange: [100, 900], variable: true },
      ],
      local: [{ family: 'Custom Font', src: './fonts/custom.woff2', weight: 400 }],
      display: 'swap',
      preload: true,
      selfHost: true,
      fallbacks: { Inter: { fallback: 'Arial', sizeAdjust: 1.07, ascentOverride: 0.9 } },
    }),
  ],
}
```

`fontVariables({ Inter: "'Inter', sans-serif" })` generates CSS custom properties.

Self-hosted files are emitted under `assets/fonts/`; the inlined `@font-face` CSS and the preload hints carry the build's base (see [Base Path](#base-path)), so a subpath deploy loads them from `<base>assets/fonts/`.

### `usePreloadFont` — per-route runtime preload

For fonts that **aren't** in the global `fontPlugin` declaration — a route-specific display face, a conditionally-loaded variable font, a CDN-hosted brand font — use `usePreloadFont` to emit a `<link rel="preload" as="font">` into `<head>` at render time:

```ts
import { usePreloadFont } from '@pyreon/zero'

export default function HeroRoute() {
  usePreloadFont('/fonts/display-bold.woff2')
  return <h1 style="font-family: 'Display Bold'">…</h1>
}
```

Emitted tag (SSR-visible to the preload scanner):

```html
<link rel="preload" as="font" href="/fonts/display-bold.woff2" type="font/woff2" crossorigin="anonymous">
```

Subtleties handled automatically:

- **`crossorigin="anonymous"` is required** for every font preload — even same-origin. Without it, the CSS Fonts CORS rule forces a double-fetch (preload, then refetch under CORS). The helper sets it by default.
- **`type` is required** — preload-scanner ignores `as=font` without a matching MIME. Auto-inferred from the extension: `.woff2`/`.woff`/`.ttf`/`.otf`/`.eot`. Pass `type` to override.
- **Dedup** — two `usePreloadFont(href)` calls with the same href emit ONE preload (via `@pyreon/head`'s LinkTag href-keying).

Use `usePreloadFont` per-route; for fonts declared globally via `zero({ font: { google, local } })`, `fontPlugin` already emits the preload at build time.

## Image Processing

`imagePlugin` (`@pyreon/zero/image-plugin`) provides build-time image optimization via [sharp](https://sharp.pixelplumbing.com/) (copies as-is with a warning if sharp isn't installed). Import an image with `?optimize` to get a `ProcessedImage` (`{ src, srcset, width, height, placeholder, formats }`):

```ts title="vite.config.ts"
import { imagePlugin } from '@pyreon/zero/image-plugin'

export default {
  plugins: [
    imagePlugin({
      widths: [640, 1024, 1920], // default
      formats: ['avif', 'webp'], // default ['webp']
      quality: { avif: 55, webp: 75 }, // number OR per-format object — default 80
      placeholder: 'color', // 'blur' | 'color' | 'none' (default 'blur')
      placeholderSize: 16, // only used by the 'blur' strategy
    }),
  ],
}
```

```tsx
import hero from './images/hero.jpg?optimize'
import { Image, OptimizedImage } from '@pyreon/zero'

// Recommended — one prop, every field forwarded (nothing dropped)
;<OptimizedImage source={hero} alt="Hero" priority />

// Equivalent spread form
;<Image {...hero} alt="Hero" priority />
```

:::warning{title="Don't pull just `.src` onto a raw `<img>`"}
`<img src={hero.src} />` discards `width` / `height` / `srcset` / `placeholder` / `formats` — the #1 real-world cause of Cumulative Layout Shift. Render the whole descriptor via `<OptimizedImage source={hero} />` or `<Image {...hero} />`. The opt-in lint rule `pyreon/no-discarded-optimize-fields` (enable via the `best-practices` preset) flags the discard shape automatically in `@pyreon/zero` projects.
:::

**Typing the `?optimize` import.** `?optimize` (and `?component` / `?raw` for SVG) are custom Vite import queries — TypeScript doesn't know their shape by default. Zero ships the ambient declarations; add **one line** to any tsconfig-covered `.d.ts` (e.g. `src/env.d.ts`):

```ts
/// <reference types="@pyreon/zero/image-types" />
```

This makes `import hero from './x.jpg?optimize'` resolve to `ProcessedImage` (and `'./logo.svg?component'` to a component, `'./logo.svg?raw'` to a string) with zero hand-authored `declare module` blocks — the ambient reuses the plugin's own `ProcessedImage`, so it never drifts.

**Placeholder strategies:**

| Strategy           | Output                                                                       |
| ------------------ | ---------------------------------------------------------------------------- |
| `'blur'` (default) | Base64 blur data URI (size controlled by `placeholderSize`)                   |
| `'color'`          | The image's dominant color as a ~200-byte flat SVG data URI                   |
| `'none'`           | No placeholder (`placeholder: ''`) — skips all placeholder work               |

`quality` accepts a single number applied to all lossy formats, or a per-format object (`{ avif, webp, jpeg }`) — AVIF achieves comparable perceived quality at a much lower number than WebP/JPEG. Optional [CDN delivery](/docs/images-and-fonts#image) providers (`cloudinary`, `imgix`, `vercel`, `bunny`) are also available.

## Favicons

Zero generates the full favicon set from a **single source** (SVG or PNG) and injects every `<head>` tag automatically — no manual `<link>`/`<meta>` wiring. Like `imagePlugin`, it uses [sharp](https://sharp.pixelplumbing.com/) for image generation.

**Zero-config (file convention).** Drop `src/favicon.svg` (or `src/favicon.png`) in your project (since 0.62: below Vite's `root`, wherever the command was started) and the full set is generated with defaults — nothing to configure, like Next's `app/icon.png`. Because you never explicitly asked, a missing `sharp` only warns (it never fails the build); `zero({ favicon: false })` disables detection. `public/favicon.svg` is deliberately **not** detected — Vite copies `public/` verbatim and the generated `favicon.svg` would collide with it.

**Explicit config** (dark variants, locales, theme colors) — declare it on `zero()`; with an explicit `source`, a missing `sharp` is a **hard build error** (you clearly wanted favicons):

```ts title="vite.config.ts"
export default {
  plugins: [
    pyreon(),
    zero({
      favicon: {
        source: './src/assets/icon.svg', // required
        darkSource: './src/assets/icon-dark.svg', // optional — light/dark variants
        themeColor: '#6d28d9',
        name: 'My App', // web-manifest app name
        locales: { de: { source: './icon-de.svg' } }, // optional per-locale sets
      },
    }),
  ],
}
```

(The standalone `import { faviconPlugin } from '@pyreon/zero/favicon'` form keeps working — same config shape.) All PNG sizes and per-locale sets are generated **in parallel** at build time.

Generated at build time and emitted into `dist/`: `favicon.ico` (16+32), `favicon.svg`, `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `site.webmanifest`. The plugin injects the matching `<link rel="icon">` (SVG + PNG), `apple-touch-icon`, `manifest`, and `<meta name="theme-color">` into every page's `<head>`, plus media-conditioned light/dark links and a no-flash blocking script when `darkSource` is set. In dev the assets are served on the fly.

**Cache-busting.** Browsers cache favicons extremely aggressively (often per-session / effectively forever), so a stable URL means a changed icon is never re-fetched by returning visitors. Every injected `<link>` href carries a `?v=<hash>` derived from the **source file content** — same bytes produce the identical query (no needless cache churn), changed bytes produce a new query so the browser re-downloads. This is orthogonal to theme-reactive favicons (the light/dark swap toggles the `media` attribute, not `href`). Two URLs intentionally stay stable and rely on host cache headers instead: the bare `/favicon.ico` (browsers request it by convention with no `<link>` tag) and the `site.webmanifest`'s internal `icons[]` entries (re-resolved on PWA (re)install). Set a long `Cache-Control` on `/favicon.ico` at your host if you change it.

**`sharp` is required.** It is an optional peer install — add it explicitly:

```bash
bun add -D sharp   # or: npm i -D sharp
```

In **dev**, a missing `sharp` is a one-time console warning (favicons just don't appear locally — iteration isn't blocked). In a **production `vite build`**, a configured `source` with `sharp` missing is a **hard, actionable build error** — the build fails rather than silently shipping a site with zero favicons. To intentionally build without favicons, remove `faviconPlugin()` from your Vite plugins.

**Cache-busting.** Browsers cache favicons extremely aggressively (often per-session / effectively forever), so a stable URL means a changed icon is never re-fetched by returning visitors. The injected `<link>` hrefs therefore carry a `?v=<hash>` query derived from the **source file content** (FNV-1a): identical bytes → identical query (no needless cache churn), changed bytes → new query → the browser re-downloads. This is orthogonal to light/dark switching (the theme swap toggles each link's `media` attribute, not its `href`). **Caveat:** only `<link>`/manifest-referenced assets are versioned. The bare `/favicon.ico` convention request (browsers fetch it with no link tag) and the `site.webmanifest`'s internal icon entries keep stable URLs — those rely on your host's cache headers / are re-resolved on PWA (re)install.

In dev, editing a source icon **invalidates the on-the-fly cache automatically** — the next request re-renders from the new bytes (no dev-server restart).

## Social-Share Images (og:image)

Zero generates social-share preview images at build time from **templates** — a background (image file or solid color) plus positioned text layers, per locale. Declare on `zero()`:

```ts title="vite.config.ts"
zero({
  og: {
    locales: ['en', 'de'], // optional — one image per template × locale
    templates: [
      {
        name: 'default', // → /og/default.png (+ /og/default-de.png)
        background: './src/og-bg.jpg', // or { color: '#111827', width: 1200, height: 630 }
        layers: [
          {
            text: { en: 'Build faster', de: 'Schneller bauen' }, // string | per-locale record | (locale) => string
            x: '50%', y: '45%', textAnchor: 'middle',
            fontSize: 64, fontWeight: 700, color: '#ffffff',
            maxWidth: 900, // word-wrap boundary (default 80% of image width)
          },
        ],
      },
    ],
  },
})
```

Defaults: 1200×630 (the OG-standard size), `png` (set `format: 'jpeg'` + `quality` for photos). All template × locale variants render **in parallel** at build; in dev they're generated on demand at `/og/<template>[-<locale>].<ext>` and the cache invalidates when a background file changes.

Wire the generated image into a page with `<Meta>`'s `ogTemplate` prop (resolves the locale-correct path for you) or the `ogImagePath()` helper (`ogImagePath('default', { locale: 'de' })` → `/og/default-de.png`). Call it in a component: it adds the `base` of the running app.

```tsx
import { Meta } from '@pyreon/zero'

<Meta title="Docs" description="…" origin="https://example.com" ogTemplate="default" />
```

**Font note:** text layers render via SVG → sharp, which resolves `fontFamily` against fonts installed on the **build machine** (no webfont loading). Stick to widely-available families or install your brand font into the CI image.

### Per-route OG images from JSX

A page route can render its **own** card from its params and loader data by exporting `og` — a component returning **SVG JSX**:

```tsx
// src/routes/posts/[slug].tsx
import type { OgImage } from '@pyreon/zero/server' // type-only — erased from the client

export const getStaticPaths = () => [{ params: { slug: 'hello' } }]
export const loader = async ({ params }) => getPost(params.slug)

export const og: OgImage<{ title: string }, { slug: string }> = ({ data, params }) => (
  <svg width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="#0b1020" />
    <text x="80" y="330" font-size="72" fill="#fff">{data?.title ?? params.slug}</text>
  </svg>
)
```

- **SSG paths** — rendered at **build** time to a content-hashed PNG (`dist/assets/og/<path>.<hash>.png`), and that page's `<head>` gets `og:image` + `og:image:width/height` + `twitter:card`. The loader data is the value the page itself rendered with (loaders run once per path).
- **SSR / ISR routes** — served at request time from `/_zero/og/<path>.png` (auto-mounted by `createServer`), and the rendered page carries the matching **absolute** `og:image` (from `routeOg.siteUrl` when set, otherwise the request origin — injected per response, outside the ISR cache, so one request's `Host` never reaches another visitor). The endpoint answers `Cache-Control: public, max-age=0, s-maxage=3600, stale-while-revalidate=3600`, so a CDN caches and revalidates it (ISR at the edge; the in-process ISR cache deliberately never stores `/_zero/*` endpoints). The page's route middleware gates the image, and when the page has route middleware or the request carried a `Cookie`/`Authorization` header the image is `private, no-store` instead: a CDN would otherwise replay what one admitted request saw to everyone. When 100 requests wait for their card already, or one has waited for ten seconds, the answer is 503 with `Retry-After`.
- An explicit `og:image` (from `useHead`/`<Meta>`) always wins — nothing is injected over it.
- The `og` export is referenced **only** from the server graph (the SSG sub-build and the SSR bundle), via a lazy import — it never reaches the client bundle.

Tune with `zero({ routeOg: { width, height, siteUrl } })` (defaults 1200×630). Set `siteUrl` (for SSG builds it is required for an absolute URL, and for SSR/ISR it pins the origin instead of trusting the request's `Host`): most crawlers (Facebook, LinkedIn, Slack) require an **absolute** `og:image` URL, and without it the build-time tag is root-relative.

Constraints, stated plainly: the rasterizer is **sharp** (optional peer — a route with `og` fails the build with a `[Pyreon]` install hint when it is missing). Install it with `bun add sharp`, not as a dev dependency: the image of an SSR or ISR route is drawn on the running server, and an install for production leaves dev dependencies out. sharp renders SVG through librsvg, so the card must have an `<svg>` root; HTML elements and `<foreignObject>` are not laid out, and text wrapping is manual (`<tspan>`). A text may hold any character; one text is cut at 500 characters, all texts of a card together at 2,000, and a card has at most 30 emoji. Fonts resolve on the build/server machine, as above. Not served by `vite dev` — preview it with a build.

## Progressive Web App

`zero({ pwa })` makes the build installable and offline-capable:

```ts
// vite.config.ts
zero({
  mode: 'ssg',
  pwa: {
    manifest: {
      name: 'My App',
      short_name: 'App',
      theme_color: '#0b1020',
      background_color: '#ffffff',
      icons: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    },
    // skipWaiting: true, // opt-in: activate new versions immediately
  },
})
```

```ts
// src/entry-client.ts
import { registerServiceWorker } from '@pyreon/zero'

registerServiceWorker({
  onUpdate: (activate) => {
    if (confirm('A new version is available. Reload?')) activate()
  },
})
```

- **Manifest** — `manifest.webmanifest` is emitted (defaults: `start_url`/`scope` = the app `base`, `display: 'standalone'`) and linked, with `theme-color`, into every page.
- **Precache** — `sw.js` is generated **after** the output is final and before the deploy adapter stages it, listing exactly what shipped: every content-hashed file under `<base><assetsDir>/` (minus source maps and route OG images) plus, under `mode: 'ssg'`, every prerendered page. In an app whose every page is islands-only, the list has the stylesheets of the prerendered pages, and no other files of single pages: the browser keeps those when it visits the page (next point). Any change to the listed files changes the worker bytes, which is what triggers an update.
- **Runtime strategy** — navigations are **network-first** (fresh HTML online; an explicitly public last-seen page or a precached SSG page offline); same-origin requests under the hashed-asset prefix are **cache-first**; everything else is left to the browser.
- **Private pages** — navigation responses are retained only with `Cache-Control: public`, no `private`/`no-store`/`no-cache`, and no user-dependent `Vary`. Session and preview responses stay online-only. Updating the worker deletes the older runtime cache that did not enforce this policy.
- **Updates** — safe by default: a new worker **waits** until the old version's tabs close, so a running page never has its asset set swapped underneath it. `onUpdate(activate)` lets you ask the user; `activate()` activates the waiting worker and reloads once it takes control. `pwa.skipWaiting: true` opts into immediate activation.
- **Caching of the worker itself** — never immutable: the node/bun/deno adapters serve `sw.js` and `*.webmanifest` with `max-age=0, must-revalidate`, the platform adapters only mark `<base><assetsDir>/*` immutable, and registration uses `updateViaCache: 'none'`.
- **Offline navigation** — a visited public page wins, then a precached prerendered page (`mode: 'ssg'`). Beyond that it depends on the mode: **SPA** precaches the app shell and answers every failed navigation with it (any route loads, the client router takes over); **SSG** can set `pwa.offlineFallback: '/'` (a prerendered page used as the shell for routes never prerendered or visited; the router then renders the route matching the address); **SSR/ISR** HTML is per-request, so an unvisited route shows the browser's offline error.
- **Install and update UI** — `useInstallPrompt()` and `useServiceWorkerUpdate()` (from `@pyreon/zero/client`) turn the install prompt and the "new version" banner into a few lines; `unregisterServiceWorkers()` clears a stale worker left on a dev origin. See [Offline and installable apps](/docs/patterns/offline-and-installable-apps) for the recipes and the limits.
- `registerServiceWorker()` resolves `null` and registers nothing during SSR, outside production builds (a caching worker in dev fights HMR), and where service workers are unsupported.

## Environment Variables

### Env files — `process.env` in server code

Put the values your server code needs on your machine into an env file. Loaders, API routes, actions, middleware and prerendered pages read them from `process.env`:

```bash
# .env.local
DATABASE_URL=postgres://localhost/app
```

```ts
// src/routes/api/health.ts
export const GET = () => Response.json({ database: process.env.DATABASE_URL !== undefined })
```

The files are the ones Vite knows: `.env`, `.env.local`, `.env.[mode]` and `.env.[mode].local`, where a later one wins, in the root of the app or in Vite's `envDir`. A variable that is set in your shell wins over all of them. When you change a file, the dev server restarts by itself, and server code has the new values.

| What runs | Which files it reads |
| --- | --- |
| `zero dev` or `vite` | those of `development` |
| `zero build` or `vite build` | those of `production`, or of its `--mode`: a prerendered page can need them |
| `zero preview` | those of `production` |
| the built server | none: set the variables on your host, or start it with `node --env-file=.env.production dist/index.js` |
| a test (Vitest) | none: a test sets what it needs |

A value without a public prefix does not get into the files of a build, unless your code puts it there: what a loader returns is part of the page. `vite.config.ts` runs before the files are read, so call Vite's `loadEnv` when the config itself needs one of the values.

Since 0.62. In 0.61 write `Object.assign(process.env, loadEnv('development', process.cwd(), ''))` at the top of `vite.config.ts` for the dev server, and start it again after a change.

### Server env — `validateEnv`

Server-only (reads live `process.env`). Types are inferred from defaults; explicit validators cover the rest.

```ts
import { validateEnv, schema } from '@pyreon/zero/env'

const env = validateEnv({
  PORT: 3000, // number with default
  DEBUG: false, // boolean with default
  API_KEY: String, // required string
  ALLOWED_ORIGINS: schema((v) => v.split(',')), // custom parser
})
```

### Public env — `publicEnv()` (works in the browser)

Prefix a variable with **`ZERO_PUBLIC_`** to expose it to client code. `publicEnv()` is **isomorphic** — it works in server *and* browser code:

```ts
// .env
//   ZERO_PUBLIC_API_URL=https://api.example.com
//   DATABASE_URL=postgres://…            ← NOT public, never reaches the client

import { publicEnv } from '@pyreon/zero/env'

const pub = publicEnv() // → { API_URL: "https://api.example.com" }  (DATABASE_URL absent)
```

Under the hood, `@pyreon/zero`'s vite-plugin reads `ZERO_PUBLIC_*` from your `.env*` files at build time and **inlines them into both the client and SSR bundles** — so a value rendered during SSR matches after hydration (no mismatch), and it's available in the browser (where there is no `process.env`).

**Security:** only `ZERO_PUBLIC_`-prefixed vars are ever inlined. A secret without the prefix (`DATABASE_URL`, `STRIPE_SECRET_KEY`) is structurally unable to reach the client bundle — but note the prefix is the *only* guard, so **never name a secret `ZERO_PUBLIC_*`**.

**Build-time constraint:** public values are baked into the bundle at build. Changing one requires a **rebuild**, not just a redeploy. If you need runtime-configurable client env, fetch it (e.g. a `/config.json`) instead.

### Validating env with any schema (zod / valibot / `@pyreon/validate`)

Both `validateEnv` and `publicEnv` accept any **[Standard Schema](https://standardschema.dev)** directly — no schema library is a dependency of `@pyreon/zero`; you bring your own:

```ts
import { z } from 'zod'
import { s } from '@pyreon/validate'
import { publicEnv, validateEnv } from '@pyreon/zero/env'

const env = validateEnv({
  PORT: z.coerce.number().int().min(0), // raw env string → coerced number
  NODE_ENV: z.enum(['dev', 'prod']),
})

const pub = publicEnv({
  API_URL: z.string().url(),
  ANALYTICS: s.stringbool(), // @pyreon/validate: "true"/"1"/"on" → boolean
})
```

The raw env **string** is handed to the schema, so use a *coercing* schema for non-string values (`z.coerce.number()`, `s.coerce.number()`, `s.stringbool()`). Async schemas are rejected — env resolves synchronously.

### Fail the build on a missing public var — `zero({ env })`

Declare your public env schema in the plugin config and the **build fails** if a declared `ZERO_PUBLIC_*` var is missing or invalid — so you catch it before it ships to the browser as `undefined` (in dev it warns instead, so an incomplete local `.env` doesn't block you):

```ts
// vite.config.ts
import { url } from '@pyreon/zero/env'
import zero from '@pyreon/zero/server'

export default {
  plugins: [
    zero({
      env: {
        API_URL: url(), // build FAILS if ZERO_PUBLIC_API_URL is unset/invalid
        ANALYTICS_ID: String,
      },
    }),
  ],
}
```

Keys are un-prefixed (matching `publicEnv()`); values are any env schema entry (a default, `String`/`Number`/`Boolean`, `url()`/`oneOf()`, or a Standard Schema). This is the safety net for the **"works in dev, `undefined` in prod"** trap.

## App Assembly APIs

These come from `@pyreon/zero/server` (`createApp`, `createServer`) and `@pyreon/zero/client` (`startClient`).

### createApp

Assembles router + head provider + root layout. Returns `{ App, router }`.

```tsx
import { createApp } from '@pyreon/zero/server'

const { App, router } = createApp({
  routes, // from virtual:zero/routes
  routerMode: 'history', // "history" (default) | "hash"
  url: '/', // initial URL (SSR/SSG)
  base: '/blog/', // optional — see Base Path
  errorComponent: GlobalError, // optional global error boundary
})
```

### createServer

Production SSR request handler.

```ts
import { createServer } from '@pyreon/zero/server'

export default createServer({
  routes,
  apiRoutes, // optional — run before SSR
  routeMiddleware, // optional — per-route middleware from the virtual module
  middleware: [loggerMiddleware()], // optional
  config: { mode: 'ssr' },
  template: indexHtml, // optional HTML template override
  clientEntry: '/src/main.tsx', // optional
  onError: (error, { phase, request }) => Sentry.captureException(error, { tags: { phase } }), // optional
})
```

**Error reporting.** `onError` receives every unexpected server error with its phase: a throwing middleware or API route (`'middleware'`), a failed render (`'render'` / `'stream'`), a server action handler that threw (`'action'`), anything a middleware reports with `ctx.reportError`, and an error in a promise that nothing waited for (`'unhandled'`, below). It runs after the console line and never changes the response. It is a function, so it goes here, not in `zero({...})`. See [`@pyreon/server` error handling](/docs/server#reporting-errors-onerror).

**An error that nothing waits for.** A `void save()` or a forgotten `await` can fail after the request it belongs to was answered. Since 0.64 the server that a build writes for Node, Bun and Deno reports such an error and goes on, and every request gets its answer. `zero dev` does the same and writes the error to the terminal.

- The error goes to the log with its stack, and to `onError` with the phase `'unhandled'` and no `request`. It is reported after a second, or before the process ends (on Deno not when a stop signal ends it), and not at all if some code has waited for the promise by then.
- Each error is reported once, also when several promises fail with it (`promise.finally(…)` beside `await promise`). When a request has failed with it, the log has it for that request.
- A connection that is started with `void connect()` in `src/entry-server.ts` fails after the server listens: the error is reported and the server goes on without it. Write `await connect()` if it cannot work without it, then the failure ends the process with code 1. Until the server of a build listens, a few milliseconds after that file has run, any of these errors does.
- `onError` hears at most 100 of them a minute; the log has them all.
- A listener of your own comes first: with `process.on('unhandledRejection', …)`, also one that a monitoring library adds, zero does nothing. Without one, a listener for `uncaughtException` gets the error, as from Node itself.
- An uncaught exception still ends the process.
- On Vercel, Netlify and Cloudflare the platform decides what happens. A server that you start yourself around `createServer` or `createHandler` keeps the rules of its runtime.

**Your `zero({...})` settings reach this server automatically.** A production build injects the data part of the config (`mode`, `base`, `ssr`, `isr`, `routeRules`, `i18n`, `security`, `compression`), and a `config` you pass here wins key by key. Settings that are code, such as `middleware` or a custom ISR `store` / `cacheKey` function, belong here, because `vite.config.ts` is not part of the server. The build stops when `zero({...})` holds a `middleware` or an ISR function that this call does not have, and shows the lines to add; when it cannot tell, the built server does not start without it. Middleware the app is no less protected without (`loggerMiddleware()`, `corsMiddleware()`, …) gives a warning.

**Request order.** Each request runs, in this order:

1. `middleware` from `zero({...})` and from this call (app-wide: auth, rate limits, CORS);
2. the matched route's own `middleware` export and its layouts' (for a server action, those of the page that declares it);
3. the framework endpoints: API routes, island fragments, the server-loader data endpoint (`/_pyreon/data`) and server actions (`/_zero/actions/*`);
4. the page render.

So an auth check in middleware protects pages, API routes, actions and loader data alike, also when it decides by the path of the page. A request that acts for a page runs the middleware of that page:

| Request | Whose route middleware runs |
| --- | --- |
| `/_pyreon/data?path=/admin`, the data of a client navigation | `/admin` |
| `/_pyreon/fragment/<name>`, a server island | The page that contains the island |
| A server action | The page that declares it |
| `/_zero/og/admin.png`, a generated image | `/admin` |
| `/admin/nope`, a path without a page | `admin/_layout`, because the not-found page is shown inside that layout |

For a data request the path is read once, and middleware, guards and loaders all get that one URL. If it is not a plain path of your site, the answer is a `400`. What `ctx.path` holds: [the path middleware sees](#the-path-middleware-sees).

The middleware of a route file runs when the router serves that file, and also when its pattern matches the path: `admin/[...rest].tsx` guards `admin/users.tsx` too. An `action` runs only when the router serves its file. A file in a folder that is also a locale, such as `it/admin.tsx`, keeps its own middleware.

With `mode: 'isr'`, only HTML page renders are cached. API routes and the framework endpoints always run live, and responses keep their own content type. The cache sits **after** the middleware: app-wide and route middleware run for every request, including a cache HIT, so a page rendered for a request your middleware admitted is never served to one it would refuse. Middleware runs once per request (not again inside the render), and the headers it sets apply to cached responses too.

**Server-island fragments are gated as their page.** `/_pyreon/fragment/<name>` carries the signed pathname of the page that rendered its marker, so that page's route middleware runs for it, and the endpoint refuses (`403`) any name, page or props the server did not sign. See [Server Islands](#server-islands).

**A click runs route middleware too.** When a route file or a `_layout` above it has `middleware`, the router asks the server before it shows the page, as a page load does. That is one request to `/_pyreon/data` for each navigation, the same one that brings the data of a server loader. A `loader` of the browser runs after the answer.

- **Filters in the address cost no request.** The page on screen does not ask again when only the query or the fragment changes; `revalidate()` asks. So middleware that decides by the query runs on a page load and for every data request, but not when only the query changes on a page without a server loader.
- **App-wide middleware** sees these requests, but does not cause them. Put a rule that must hold for a click on a page without a server loader into the `middleware` of its route file or layout.
- **It can run twice for the first page,** once for the document and once for this check, when the page arrives without server markup. Middleware that uses something up, such as a one-time link, belongs in an API route.
- **An app without a server** (`ssg`, `spa`, a host that only serves files) asks nobody, because no middleware runs there.

**A client navigation looks like a request for the page.** Middleware, guards and server loaders need no second version for it:

- `ctx.url` and `ctx.path` are those of the page. A rule such as `ctx.url.pathname.startsWith('/admin')`, the `next=` of `requireUser` and a redirect to another locale work as on a full page load.
- `request` in a server loader, and `currentRequest()`, carry the page's URL and the visitor's method, cookies and headers. `getSession({ request })`, `isPreview({ request })`, `remoteAddress(request)` and Cloudflare's `request.cf` work. A cookie that is set on the way goes out with the data.
- Data is always sent with `Cache-Control: private, no-store`, without the CDN headers and the `ETag` that a middleware sets for pages.
- A few headers come from the browser and differ: `Accept` is `application/json`, `Sec-Fetch-Mode` is `cors`, `Sec-Fetch-Dest` is `empty`, and `Referer` is the page on screen.

To tell the two apart, use `dataRequestOf(ctx)` from `@pyreon/zero/server`: it returns `{ endpointUrl, page }` for a data request, else `null`. `requestUrl(ctx)` is the URL the request was sent to. The built-in middleware uses them: `rateLimitMiddleware` compares `include` and `exclude` with both addresses, so `include: ['/_pyreon/*']` limits data requests, and `loggerMiddleware` logs the address of the data request.

**When middleware answers a data request,** the router in the browser acts on it:

- **A redirect** inside your app becomes a client navigation. A target on another origin or outside `base` is loaded as a document, and only `http` and `https` are followed.
- **Any other answer** (`401`, `403`, `429`, a maintenance page) keeps its status, and the browser loads the page as a document. The visitor sees the same answer as on a full page load. If that page is already on screen, it is not loaded in a loop: the route's error boundary shows the reason, and a `revalidate()` reloads the page once.

Other headers of the middleware, `Set-Cookie` included, stay on the answer. A full page load gets the middleware's own `302` or `401`.

So a client navigation's data request can be refused in these ways, and each has one meaning:

| Who refuses | The data endpoint answers | The client router |
| --- | --- | --- |
| a page's `guard` (or router route middleware) returns `false` | `403 { "error": "navigation denied" }` | cancels the navigation (`push()` resolves `'cancelled'`), as a client guard returning `false` does |
| a page's `guard` throws `notFound()` | `404`, with the not-found page when a layout above the guard has one | shows that page in place, or cancels when there is none |
| a page's `guard` returns or throws a redirect | `{ redirect }` (200) | a client redirect |
| app-wide or `middleware` (a `_layout` gate) redirects | `{ redirect }` (200) | a client redirect (a target outside the app loads as a document) |
| app-wide or `middleware` answers its own page (401, 403, 429…) | `{ document: true }`, its status kept | loads the page as a document |
| a `guard`, router route middleware or the chunk of the route's lazy `search` fails | `500 { "error": "… failed" }` | the navigation rejects and the route never commits (with or without `onError`) |

The client reads `document` before the status, so a middleware's 403 page is never mistaken for a guard's cancel. There are no `unauthorized()` / `forbidden()` loader helpers yet: answer `401`/`403` from middleware, and a server loader that must refuse can throw `redirect()` or `notFound()`.

### The path middleware sees

Middleware and the router read the same path. The path is made canonical before the first middleware runs, and for a request that acts for a page, middleware runs for that page. A rule on either URL holds: the first `Response` answers.

| Request | `ctx.url` / `ctx.path`, in order |
| --- | --- |
| A page, an API route | its own URL |
| A client navigation's data (`/_pyreon/data?path=<page>`) | the page |
| An OG image (`/_zero/og/<page>.png`) | its own URL, then the page |
| A server-island fragment | its own URL, then the page that rendered its marker |
| An action (`/_zero/actions/<id>`) | its own URL, then the page that declares it: as the visitor has it open (the path the call sends, or the same-origin `Referer`), else its route pattern, with the params it shares with the page the visitor is on (`/en/contact`, `/users/:id`) |
| A form posted to a page with `?_action=<id>` | when another page declares the action, that page; then the page posted to |
| An action no page declares | its own URL |

**What runs for a second URL.** Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it. `requestUrl(ctx)` from `@pyreon/zero/server` is the URL the request was sent to, in canonical form; in a run for a second form of that URL (without `base`, a param with an escape) it is that form. `loggerMiddleware`, `rateLimitMiddleware`, `sessionMiddleware` and `compressionMiddleware` do their work once per request.

**Middleware that must run once.** Wrap middleware that uses something up (a one-time token, a refresh token) in `oncePerRequest`. It runs for the first URL, and what it puts in `ctx.locals` is there for the others:

```ts
// src/routes/verify/[token].tsx
import { oncePerRequest } from '@pyreon/zero/middleware'

// `/verify/YWJj%3D%3D` runs middleware for that path and for `/verify/YWJj==`.
export const middleware = oncePerRequest(async (ctx) => {
  const token = decodeURIComponent(ctx.url.pathname.split('/').pop() ?? '')
  if (!(await redeem(token))) return new Response('This link was already used', { status: 410 })
})
```

Do not wrap a rule that admits or refuses by path: it has to see every URL. The same goes for middleware that copies such a decision to another key of `ctx.locals`.

**`ctx.locals` belong to the URL the middleware saw.** For each URL they start as the middleware before the first path reader left them, so a flag such as `locals.isPublic` set for one URL does not count for the next. What the last run left reaches the page, its server loaders and its fragments, together with the keys that only the run for the URL as sent had set. An action and an OG image do not get `ctx.locals`. Two things do not start over: an object an earlier middleware put in `ctx.locals` is the same object in every run, so do not keep a decision about the path inside it; and `ctx.headers.append` in middleware that reads the path adds its value once per URL, so use `ctx.headers.set`.

An action always runs the gates of the page that declares it, but which params that page shows is the caller's claim, and a param the caller's page lacks shows as the pattern writes it (`/orgs/:id`): a rule on one value (`/teams/7`) does not decide who may act on team 7. Check that in the action, on its input.

`rateLimitMiddleware` applies an `include` rule that matches either URL, and counts the request once. `exclude` on a page exempts that page and its data, not its actions, images or fragments. A rule can have a name as you read it or encoded, `'/@acme'` or `'/%40acme'`. Since 0.63, one that does not decode, as `'/50%'`, exempts nothing: write `'/50%25'`. A form posted to a page (`?_action=<id>`) is counted by a rule on that page or on the page that declares the action, not by one on `/_zero/actions/*`. A redirect that a gate answers to a fragment request becomes a `403`, because the `fetch` behind the island would follow it.

Middleware that answers a page's HTML itself (its own page cache) is also asked for that page's OG image and fragments. Let it answer only when `requestUrl(ctx).pathname === ctx.url.pathname`.

The `308` to the canonical path is answered before any middleware, so a logger or a rate limiter does not see that one response. It carries the [security headers](#security-headers). A proxy in front of the app must pass the path on as it came: one that rewrites the path of every request (adds a slash, encodes `~`) makes the browser redirect again and again.

How each way to write a path is read:

| Path | Router | Middleware |
| --- | --- | --- |
| `//about`, `/docs//intro` | runs of `/` are one | never sees it: a `GET`/`HEAD` of a page is redirected (`308`) to the canonical path, any other request has `ctx.url` rewritten (an API route handler's `url` and `path` too; its `request.url` is as sent) |
| `/%61bout` (an encoded letter, digit, `-`, `.`, `_` or `~`) | the decoded character | the same |
| `/./about`, `/x/../about`, `/\about` | resolved when the URL is parsed | the resolved path |
| `/users/%40me`, `users/[id].tsx` | `id` is `@me` | runs twice: `/users/%40me`, then `/users/@me`. The same for `! $ & ' ( ) * + , : ; = [ ]` and the vertical bar, which a URL may carry encoded or not. Write a path rule with the character itself: a visitor can always send that form, and a rule in the escaped form alone does not cover it |
| `/docs/a%2Fb`, `docs/[...slug].tsx` | `slug` is `a/b` | runs twice: `/docs/a%2Fb`, then `/docs/a/b`. In any other segment `%2F` is data and is not split |
| `/caf%C3%A9`, `/a%20b` (a character a URL has to encode) | the decoded character | encoded, with upper-case digits |
| `/about/` | the same page as `/about` | as sent, so middleware can add or remove the slash: compare a prefix, or both forms. `rateLimitMiddleware` rules cover both |
| `/About` | another path: matching is case-sensitive | as sent |
| `/about` in an app with `base: '/app'` | the page `/app/about` | runs twice: `/about`, then `/app/about`. An action sent that way runs it three times: the endpoint in both forms, then the page |

"Runs twice" follows the rule above: from the first middleware that reads the path. The path of a route itself can be written either way since 0.63: `/u/~x` and `/u/%7Ex` name the same page.

To compare without `base` and the locale prefix, use `routingPathname(ctx.url, config)` from `@pyreon/zero/pipeline`.

### startClient

Client-side hydration / mount.

```ts
import { startClient } from '@pyreon/zero/client'

startClient({ routes })
```

`startClient` auto-detects whether to hydrate (SSR-rendered HTML present) or mount fresh (SPA). A page that came without its loader data keeps the server's HTML on screen until the browser has loaded the data, and hydrates then. It also reads the Vite-injected `__ZERO_BASE__` so the router prefix matches the SSR/build output. With fs-router, never pass `layout` to `startClient`. For apps with [islands-only pages](#islands-only-pages-export-const-hydrate-islands), `startClientLazy` from `@pyreon/zero/client-lazy` takes `routes` as a loader so the app never downloads on those pages.

### `zero preview`

For a static build (`mode: 'ssg'`) `zero preview` answers like the static host that will serve `dist/`: the page written for the path, with or without a slash at the end; a redirect that the build recorded; and for every other path the nearest `404.html` with status 404, or an empty 404 without one. It reads `dist/` for each request, so an open preview shows the next build too. A plugin of yours that answers requests in `configurePreviewServer` is asked first, and if you set Vite's `appType` yourself, the preview does what Vite does for that type. For `mode: 'spa'` every path without a file gets `index.html`. For an `ssr` / `isr` build with the `node` or `bun` adapter it runs the emitted production server (`dist/index.js` / `dist/index.ts`) on the preview port, so SSR pages and API routes work. A server build for a hosting platform (vercel / netlify / cloudflare) has no local runner: preview warns and serves only the static client — use the platform's CLI to run it locally.

## Base Path

Set the base once, either as `zero({ base: '/blog/' })` or the Vite way (`vite build --base /blog/`, `base` in `vite.config.ts`, or `build({ base })` from code). zero then works with two bases:

- The **route base** is where pages live. It is always a root-relative path: `zero({ base })` when set, else Vite's base when that is a path, else `/`. It reaches `createRouter({ base })` (so `<Link>` renders `<a href="/blog/about">` and incoming URLs are `stripBase`d), `__ZERO_BASE__` (read by `startClient` and the SSG render, so hydration matches), the dev server, redirect canonicals, i18n prefixes, the PWA manifest scope and the production server's routing (`__ZERO_SERVER_CONFIG__`).
- The **asset base** is Vite's resolved base: where built files live. It is usually the same path, but may be a full URL for assets on a CDN (`base: 'https://cdn.example.com/app/'`, with the pages still at `/`). Chunks, SSG route modulepreloads, `ssg.cssMode: 'asset'` stylesheets, per-route OG images, self-hosted and local fonts, `?optimize` images and the favicon links use it.

An explicit `zero({ base })` is both bases (it wins over a Vite base), and must be a root-relative path (`/blog/`; a missing trailing slash is added; no `//host`, `/`, query, fragment, whitespace or `..` segment; leave it `undefined` to unset it) — a CDN URL or `./` there stops the build and belongs in `vite.config.base`. With a CDN `vite.config.base`, `vite` (dev) serves under the URL's path (`/app/about` for `https://cdn.example.com/app/`), which is Vite's dev behaviour, while the build routes the pages at `/`. A **relative** Vite base (`./`) is only supported with `mode: 'spa'`: prerendered and server-rendered pages live at every depth (`about/index.html`), where `./assets/…` would resolve under the page, so other modes stop the build with an error that names the fix. `zero({ pwa })` needs a path base (a service worker cannot precache another origin's files).

The on-disk `dist/` layout stays **unprefixed** (`dist/about/index.html`) — the host serves `dist/` mounted at `/blog/`.

## Deployment Adapters

Adapters tailor build output per platform. Resolve from config (string name or constructed instance) or call directly. All adapter functions come from `@pyreon/zero/server`.

```ts
import { resolveAdapter, nodeAdapter, vercelAdapter } from '@pyreon/zero/server'

defineConfig({ adapter: 'vercel' }) // or adapter: vercelAdapter()
```

| Adapter      | SSR build                                  | SSG build                                              |
| ------------ | ------------------------------------------ | ------------------------------------------------------ |
| `node`       | Node HTTP server output                    | `_headers`                                             |
| `bun`        | Bun HTTP server output                     | `_headers`                                             |
| `static`     | Fails when a page is not prerendered       | `_headers`; prints the nginx / Caddy lines             |
| `vercel`     | `.vercel/output` (Build Output API v3)     | `.vercel/output/config.json` (static variant)          |
| `cloudflare` | Cloudflare Pages + Workers                 | `_routes.json` static config, `_headers`               |
| `netlify`    | Netlify Functions (streaming)              | `netlify.toml` / static config, `_headers`             |
| `deno`       | `Deno.serve()` runner (`dist/main.js`) over the edge bundle | `_headers`                          |

#### Running the `node`, `bun` and `deno` builds

```bash
node dist/index.js
bun dist/index.ts
deno run --allow-net --allow-env --allow-read=dist/client dist/main.js
```

`dist/client` is the only folder the Deno runner reads. Add a folder to `--allow-read` only when your own server code reads files from it.

The three runners serve static files by the same rules:

- A path is percent-decoded once and must name a file inside the client folder (`dist/client`). Names that need encoding (`/my%20file.pdf`) and names without an extension (`/.well-known/apple-app-site-association`) work.
- A symlink is served when it leads to a public file inside the client folder. One that leads out of it is not: copy the file into `public/` instead.
- Files and folders whose name starts with a dot are not served, except `/.well-known/`. Neither are, at the top of the folder, the build's own records (`_pyreon-*.json`) and platform configuration (`_headers`, `_redirects`, `_redirects.json`, `_routes.json`, `_worker.js`).
- Files under `assets/` (`build.assetsDir`) are cached for good, HTML, `sw.js` and `*.webmanifest` are checked on every use, and other files are cached for an hour. The case of an extension does not matter (`/logo.PNG`).
- `HEAD` gets the headers of `GET`.
- Every path that names no file goes to your app, which answers with a page, a redirect or a 404: also one with a slash at the end, and one with a malformed escape (`/caf%E9`, a link from an old site). A file wins over a route with the same path.

A `TRACE` request gets a `501`, because the web `Request` does not allow the method. `CONNECT` gets no page either: Node closes the connection, Bun and Deno answer with an error. A handler that fails gets a `500` for that request, and so does a response with a header value HTTP cannot carry on Node and Deno; Bun sends such a value as it is. The server keeps running in every case.

`vercel`/`cloudflare`/`netlify` also implement `Adapter.revalidate(path)`, which asks the host to serve a page fresh. See [SSG → Adapter `revalidate(path)`](/docs/ssg#adapter-revalidatepath). `static`/`node`/`bun`/`deno` have nothing to ask.

The adapter's `build()` receives a discriminated `AdapterBuildOptions`: `{ kind: 'ssr', serverEntry, clientOutDir, outDir, config }` or `{ kind: 'ssg', outDir, config }`. **Auto-invoked by mode**: SSG mode (`ssgPlugin`) calls `adapter.build({ kind: 'ssg', … })` after every path renders; SSR/ISR modes (`ssrPlugin`) bundle the SSR handler to `dist/server/entry-server.js` and call `adapter.build({ kind: 'ssr', … })`. SPA mode ships only a client bundle (no adapter.build call).

### SSR/ISR build

When `mode: 'ssr'` or `mode: 'isr'` is set, the build pipeline also produces a server bundle at `dist/server/entry-server.js`:

- If you have a `src/entry-server.ts` (the standard hand-written entry — useful when you ship middleware, custom `ssr.mode` overrides or `actions: { corsOrigins }` config), the plugin uses **that file** as the bundle entry.
- Otherwise the plugin synthesizes the canonical entry `import { routes } from "virtual:zero/routes"; … export default createServer({ routes, routeMiddleware, apiRoutes })` automatically — no setup required.

After the bundle lands the configured adapter's `build({ kind: 'ssr', … })` is invoked so platform adapters (vercel/cloudflare/netlify) can wrap it into a deployable serverless function. The recursive SSR sub-build uses `PYREON_ZERO_SSR_INNER_BUILD` as its env-flag gate (distinct from SSG's `PYREON_ZERO_SSG_INNER_BUILD`) so the two modes can never collide.

### An answer before the request body has arrived (Node)

When the Node server answers while the request body is still arriving (a refusal, a `413`, a `202`), the client gets the answer at once. A body your handler still reads is left to it, however long that takes. One nobody has read for a second is received and dropped, so the next request on the connection is answered; a client that then goes on sending for 2 more seconds is cut off. An answer with status 400 or higher does not wait that second: a body nobody is reading then is dropped at once. A body passed on with `clone()`, `new Request(request)` or `fetch` counts as read. Work that goes on after the answer should start reading the body before it answers.

### Edge runtimes and per-route `runtime`

A route (page or API) can ask to run on an edge runtime:

```ts
// src/routes/geo.tsx
export const runtime = 'edge' // or 'nodejs' (the default)
```

The build reads the declaration without executing the file (it must be a plain string literal) and splits routes into the right function per platform:

| Adapter | Default | `runtime = 'edge'` routes | Whole app on the edge |
| --- | --- | --- | --- |
| `vercel` | Node function `functions/ssr.func` | `functions/ssr-edge.func` (`.vc-config.json` `runtime: "edge"`), routed before the catch-all | `vercelAdapter({ runtime: 'edge' })` — then `runtime = 'nodejs'` routes split out to `ssr-node.func` (`nodeRuntime`, default `nodejs22.x`) |
| `netlify` | Node function `ssr` | edge function `netlify/edge-functions/ssr-edge/` with `config.pattern` per route | `netlifyAdapter({ edge: true })` — `runtime = 'nodejs'` routes go to `excludedPattern` and fall through to the Node function |
| `deno` | — | — | always (`denoAdapter()`); a `runtime = 'nodejs'` route fails the build |
| `cloudflare` | workerd | honoured as-is (everything already runs on workerd) | — |
| `node` / `bun` / `static` | — | **build fails**, naming the files | — |

When an edge function is needed the SSR plugin builds a second server bundle at `dist/server-edge/` for a web-worker runtime: every dependency is bundled, `@pyreon/zero/server` resolves to the tooling-free `@pyreon/zero/edge`, and every Node builtin becomes a stub that throws `[Pyreon] node:X is not available on the edge runtime` when *called* — the bundle contains no `node:*` import at all. The platform wrapper imports only `node:async_hooks` (for request context) and inlines the built HTML template, since edge runtimes have no filesystem. A `src/entry-server.ts` works on the edge as long as it imports only what `@pyreon/zero/edge` exports (`createServer`, `createApp`, `createISRHandler`, `createMemoryStore`, `compose`, `getContext`, `render404Page`).

Hashed assets are always excluded from edge functions. On Netlify, edge functions run before static files, so the build excludes the prerendered pages too, and writes a second edge function, `ssr-edge-post`, for what is posted to them. It does not exclude the pages of an app with a `base`: the publish folder has no file at their address.

Files in `public/` (and anything a plugin writes beside them) are enumerated at build time and served as files on every platform: Netlify Edge excludes each one from the edge function by exact path, Vercel routes each one to `static/` ahead of the SSR catch-all, and Cloudflare excludes them in `_routes.json` (up to its 100-rule limit) with the worker handing any it still receives to `env.ASSETS`. HTML files are not in that list: a [prerendered page](#per-route-render-modes-hybrid-rendering) has a rule of its own, and the server renders the rest.

These artifacts are run in their real runtimes by the `edge-runtimes` e2e suite (`bun run test:e2e:edge-runtimes`): Deno for `denoAdapter` and Netlify Edge, Vercel's Edge Runtime for `vercelAdapter({ runtime: 'edge' })`, and `wrangler pages dev` (workerd) for Cloudflare.

### Scheduled API routes

An API route can declare a cron schedule; the platform calls it with `GET` on that schedule (UTC):

```ts
// src/routes/api/cleanup.ts
export const schedule = '0 3 * * *' // 03:00 UTC daily

export async function GET() {
  await purgeExpiredSessions()
  return Response.json({ ok: true })
}
```

The schedule is validated at build time against the grammar every platform accepts — five numeric fields, `*`, `a-b`, `*/n`, `a-b/n` and comma lists; no `MON`/`JAN` names and no `@hourly` macros. It must be on a static (non-dynamic) API route that exports `GET`.

| Adapter | Maps to |
| --- | --- |
| `vercel` | Build Output API `config.json` `crons` |
| `netlify` | a scheduled function `netlify/functions/cron-<path>.mjs` (`config.schedule`) that calls the handler in-process |
| `deno` | `Deno.cron` (native on Deno Deploy; locally needs `--unstable-cron` — the runner logs an error rather than skipping silently) |
| `node` / `bun` | opt-in in-process scheduler: `nodeAdapter({ scheduler: true })`. Opt-in because N instances would each run every job. Without it a `schedule` export fails the build |
| `cloudflare` | **build fails** — Pages has no cron triggers (they exist only on Workers); trigger the route from a separate Worker with a `[triggers] crons` entry |

## ISR Handler (runtime)

`createServer` has a page cache of its own, for `mode: 'isr'` and for every page with `renderMode = 'isr'`: set it with `config.isr` and purge it with the methods of the server (see [Imperative invalidation](/docs/ssr#imperative-invalidation)). For a handler that is not `createServer`'s, use `createISRHandler` (`@pyreon/zero/server`):

```ts
import { createHandler } from '@pyreon/server'
import { createISRHandler } from '@pyreon/zero/server'

const handler = createISRHandler(createHandler({ App, routes, template }), {
  revalidate: 60,
  maxEntries: 1000,
  cacheKey: (req) => new URL(req.url).pathname,
})
```

Around a `createHandler` of `@pyreon/server`, it runs the handler's middleware in front of the cache (see [Request Locals](#request-locals)); around `createServer` it is an error, because a server has one page cache; around any other function, the function's own logic decides what is cacheable. When that function calls a handler with middleware, no page the middleware ran for is stored: give it to `wrapServer`, as [Request Locals](#request-locals) shows. Such a function gets a request whose URL has the query of the stored page and which asks for no compression (compress in front of the cache). It may queue its requests, and hand on the `Request` it gets or a copy with all its headers: a page is stored only when the handler answered for that request. When the function goes around a server that is already built, the client does not have the code that hydrates a stored page at another query, and renders that page again: write `createISRHandler` in `src/`, where the build sees it. In-memory LRU cache with stale-while-revalidate. Cached responses carry `x-isr-cache: HIT|STALE|MISS|BYPASS` and `x-isr-age` headers (`BYPASS` = the render was judged non-cacheable and passed through with its original status/headers).

**Fail-safe default (no `cacheKey`).** A request that arrives with a `Cookie` or `Authorization` header is not cached (a `public` set by middleware does not count; only a handler wrapped without a cache front can mark its own responses public) — so a loader that reads those headers and renders per-user HTML never has its output stored under the URL alone and replayed to another visitor. This also closes the background-revalidation amplifier: a stale public entry re-validated by a credentialed request is not overwritten with that user's personalized render. A `cacheKey` function skips the credential refusal (you take ownership of keying), so a credentialed request to a page that reads nothing of the visitor is cached; a page whose render read the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session, `ctx.locals`) is never stored under any key, so per-user ISR entries are not supported. Mark truly-shared pages `Cache-Control: public` behind a handler you wrap yourself. A public request (no credentials) caches normally. A one-per-handler warning fires — in dev **and production** — the first time a credentialed request is refused.

Two more hardening knobs worth knowing:

- **`cacheKey: 'path-only'`** — shorthand that keys by pathname alone, stripping every query param: for an app that ignores queries altogether. (To ignore only `utm_*`, `fbclid` and the like, give the route a `search`.) It deliberately does **not** count as a custom key for the auth-safety checks — responses with `Vary: Cookie`/`Authorization`, and requests carrying credentials, are still refused (a cacheKey *function* skips those refusals, but never stores a render that read the visitor).
- **`expireOnTimeout: true`** — when a background revalidation times out, drop the stale entry so the next request renders fresh (a cache miss) instead of serving the stale copy forever. Default `false` (keep serving stale) is safest under load; enable when eventual freshness beats guaranteed availability for hung renders.

Note on the `revalidate` name: `isr.revalidate` is the app's RUNTIME stale-while-revalidate window; a route file's `export const revalidate` overrides it for that route at runtime with the same meaning (`0` = never cached, `false` = cached until explicitly revalidated). Both mean "how old may this page get". A page that exports it can also be revalidated on demand, see [SSG → `revalidateHandler`](/docs/ssg#revalidatehandler).

## Other Build-Time Plugins

| Plugin / API     | Import path                | Purpose                                               |
| ---------------- | -------------------------- | ----------------------------------------------------- |
| `faviconPlugin`  | `@pyreon/zero/favicon`     | Per-locale favicon generation; `faviconLinks` helper  |
| `ogImagePlugin`  | `@pyreon/zero/og-image`    | Build-time Open Graph image generation                |
| `aiPlugin`       | `@pyreon/zero/ai`          | Generates `llms.txt`, JSON-LD inference, AI manifest  |
| `iconsPlugin`    | `@pyreon/zero/server`      | Scan an icon dir → typed `<Icon name>` set            |
| `https`          | `@pyreon/zero/server`      | TLS for the dev server; see below                     |

```ts
import { faviconPlugin } from '@pyreon/zero/favicon'
import { ogImagePlugin } from '@pyreon/zero/og-image'

faviconPlugin({ source: './icon.svg', locales: { de: { source: './icon-de.svg' } } })
ogImagePlugin({
  templates: [
    {
      name: 'default',
      background: './og-background.jpg',
      layers: [{ text: { en: 'My app', de: 'Meine App' }, x: '50%', y: '50%' }],
    },
  ],
  locales: ['en', 'de'],
})
```

`aiPlugin` writes `llms.txt` in the [llmstxt.org](https://llmstxt.org/) shape for every app: `# name`, a `> description` summary, the dynamic routes and API endpoints as plain lists (they are not fetchable URLs, and the format's `##` sections are link lists), a `## Pages` list of `- [path](url): description` links, then an `## Optional` link to the `llms-full.txt` it also writes. That last link means the file always holds at least one Markdown link, so it passes Lighthouse's **Agentic Browsing** `llms-txt` audit (an H1 and a link) even for an app with no static page. `llmsExtra` is appended as written: keep it to `##` sections of links to stay in the shape. Both files are served as `text/plain; charset=utf-8`, the type llms.txt readers expect.

## HTTPS in Development

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero, { https } from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon(),
    zero(),
    https({ lan: true }),
  ],
})
```

### Why you would want it

**Not for localhost.** `http://localhost` is already a *secure context*, so the
browser APIs that require one work there without any of this.

It exists for **real devices**. A phone reaches your dev server at
`http://192.168.1.24:3000`, and that is *not* a secure context — so every hook
the browser gates behind one is unavailable:

`useGeolocation` · `useDeviceMotion` · `useAudioRecorder` · `useBluetooth` ·
`useClipboard` · `useNotifications` · `useShare` · `useWakeLock` — plus service
workers and `crypto.subtle`.

Not every sensor hook is gated, and the distinction matters: `useCamera` uses an
`<input type="file" capture>` picker that works over plain HTTP, `useSpeech`
uses `speechSynthesis` (only SpeechRecognition is gated), and `usePush` is
host-driven — the app owns the PushManager flow. Those three work without TLS.

Those are exactly the hooks that can only be tested on a phone: a laptop has no
accelerometer, and its webcam is not the camera you care about. So without
HTTPS, the hooks that most need device testing are the ones that cannot be
device-tested.

They also fail *silently*. On an insecure origin the browser does not throw —
it simply does not define the API, so the hook reports "unsupported" with
nothing to diagnose. Pyreon dev builds detect this and tell you:

```text
[Pyreon] useGeolocation needs a secure context, and http://192.168.1.24:3000 is not one.
  Serve the dev server over HTTPS:
      import { https } from '@pyreon/zero/server'
      plugins: [zero(), https({ lan: true })]
```

### Options

| Option       | Effect                                                                    |
| ------------ | ------------------------------------------------------------------------- |
| `lan`        | Certify this machine's network address **and bind to it**, for devices     |
| `hosts`      | Extra names to certify, e.g. `['app.localhost']`                           |
| `cert` / `key` | Bring your own certificate (both required together)                     |
| `selfSigned` | Skip mkcert detection; always self-sign                                    |
| `quiet`      | Suppress the banner (the certificate still applies)                        |

`lan: true` does both halves deliberately. Certifying a LAN address while the
server stays bound to loopback would produce a certificate for an address
nothing can reach.

:::warning[`lan: true` exposes your dev server]
Binding to your network interfaces makes the dev server — and everything it
serves, including source and any env values exposed to the client — reachable
by **anyone else on that network**. This is the same exposure as Vite's
`--host`, and it is the point of the option; just be deliberate about it on a
network you do not control (a café, a conference, a shared office).
:::

### Where the certificate comes from

Three tiers, in order:

1. **Yours** — `{ cert, key }`, used verbatim.
2. **mkcert** — if `mkcert` is installed *and* `mkcert -install` has been run,
   the certificate is issued by your local CA and there is **no browser
   warning**. Nothing is installed by Pyreon; it just uses what is already
   trusted.
3. **Self-signed** — generated with zero dependencies. Works immediately; the
   browser shows a one-time interstitial you click through.

**Pyreon never installs a certificate authority.** A local CA private key can
mint a valid certificate for *any* domain, so whoever can read that file can
intercept traffic to any site — not just localhost. Trusting one is a real,
lasting change to your machine's security posture, and that is your decision to
make deliberately (`mkcert -install`), not a side effect of adding a plugin.

### Custom domains

Prefer a `*.localhost` name — it resolves to loopback natively, with no
hosts-file entry:

```ts
https({ hosts: ['app.localhost', 'api.localhost'] })
```

Anything else (`.test`, a real domain) needs a hosts-file line. The plugin
**prints** the exact lines and never writes them — editing `/etc/hosts` needs
root, is global to the machine, and a stale entry left behind by a tool you
have since removed is genuinely unpleasant to debug.

### Limits

- **HTTP/1.1 only.** Vite's dev server has not served HTTP/2 since v3, so this
  gives you TLS, not h2.
- **Dev and preview only.** The plugin is inert during `build` — production TLS
  is your host's or reverse proxy's job.
- The certificate is cached under `node_modules/.pyreon-https` and reissued
  automatically when the host list changes or expiry approaches.

## Development Error Overlay

When something fails during `vite dev`, zero shows what failed, where, and, when it knows one, how to fix it. Nothing to configure, and nothing of it reaches a build.

| What failed | How it shows | Chip and phase |
| --- | --- | --- |
| A component throws while the server renders the page | the server answers 500 with the overlay page | `Server render failed` · `SSR` |
| A route `loader` / `serverLoader` throws | the server answers 500 with the overlay page | `Loader threw` · `loader` |
| A request middleware throws | the server answers 500 with the overlay page | `Middleware threw` · `middleware` |
| Hydration reports a mismatch | the page loads and the overlay opens over it | `Hydration mismatch` · `client` |

Each overlay carries the route that matched, the error message, the first stack frame in your own code as a link (it and **Open in editor** call Vite's `/__open-in-editor`), that file's lines around the error with the failing line marked, and the stack with framework and dependency frames dimmed. **How to fix it** comes from the same diagnose catalog as the MCP `diagnose` tool and appears only when an entry matches the message; otherwise the box is left out. **Copy for your AI assistant** copies all of it as plain text. **Reload** reloads; **Esc** dismisses.

A hydration mismatch shows the runtime's own warning, what the server HTML had against what the client rendered, and the DOM path. It has no file link or code frame: the runtime knows where in the tree the two renders diverged, not which source line produced them.

The overlay is self-contained HTML and CSS (system fonts, no app styles), so it shows even when the app cannot render. It follows the stored `zero-theme` preference, else the OS colour scheme, and respects reduced motion.

Positions come from Vite's source maps, which both compiler backends emit. Hydration mismatches open the overlay when the runtime reports them, and in development it reports all of them: element and `h()` content mismatches, and a text difference inside compiled JSX. In production compiled templates correct text without a report, so a production `onHydrationMismatch` handler sees fewer mismatches than the overlay.

## i18n

One config, `zero({ i18n: { locales, defaultLocale, strategy, detectLocale, cookieName } })`, drives both layers:

- **Build-time route duplication** fans every route into per-locale variants (`/about`, `/de/about`). Documented in **[SSG → i18n](/docs/ssg#i18n-localized-routes)**.
- **Request-time locale negotiation** sends a visitor who lands on the site root (`/`, under `base` too) to the locale they asked for: the locale cookie (`cookieName`, default `locale`, which `switchLocale` writes) wins over `Accept-Language`, and a cookie naming no configured locale is ignored. Under `prefix-except-default` the default locale is served at `/` itself, so a visitor who prefers it (or chose it in the switcher) is not redirected and nothing can loop; under `prefix` the root always redirects, to the default locale when nothing else matches. It is a step of the request pipeline that `createServer` and `zero dev` both run, so dev and production answer the same (up to 0.56 it was a dev-only middleware of the since-removed `i18nRouting()` plugin, and production served everyone the default page, #5086). `detectLocale: false` turns it off.

What it never does: redirect anything but a GET/HEAD document request for the root (deep links, assets, `/_pyreon/*` data requests, even one whose target page is `/`, API routes and form posts pass through), or treat crawlers specially. A prefetch of the root (zero's `<Link>` prefetches documents) IS redirected: the browser follows it with the same cookie and `Accept-Language`, and an un-redirected prefetch would be reused by the navigation. A crawler sends no cookie and usually no `Accept-Language`, so it gets the default locale (under `prefix-except-default`, the root page itself); every locale stays crawlable at its prefixed URL, which `seoPlugin`'s hreflang links point to.

Caching: the answer for the root depends on the visitor, so no shared cache may store it under the URL alone. The redirect is a `302` with `Cache-Control: private, no-store` and `Vary: Accept-Language, Cookie`; the root page served without a redirect leaves the server with no shared-cache permission (`private`, `x-pyreon-per-visitor: locale`) and the same `Vary`. The in-process ISR cache sits after the negotiation, so it still keeps the root page for the visitors who stay there and never answers a visitor who must be redirected. Locale-prefixed pages are ordinary pages with the policy of their render mode.

Static hosting (`mode: 'ssg'`, the `static` adapter, or a prerendered root) has no server to negotiate: `/` serves the default-locale page to everyone. No redirect rules are emitted for static hosts, because their rule languages cannot express "the cookie's value wins over `Accept-Language`" (Netlify's `Language` / `Cookie` conditions match a header's language or a cookie's presence, not its value), and a rule that ignored the cookie would send a visitor who chose the default locale back to their browser's language. Use a server mode if you need the redirect, or let visitors switch with `switchLocale`.

A client-side navigation to `/` is never redirected (only a document request reaches the server), which is how a "switch to the default locale" link works.

### The routed locale is the app's locale

With `zero({ i18n })`, zero wraps every page in a provider of the routed locale, `routeLocale`: the URL's locale prefix as the app's one locale source (`provideLocaleSource` from `@pyreon/core`). `routeLocale` is a `Signal<string>`: reading it is `useLocale()`, writing it is `switchLocale(tag)`. Every package that shows a locale follows it with no wiring:

- `<html lang dir>` is written from it, on the server and on the client (`dir` is `rtl` for Arabic, Hebrew, Persian and the other right-to-left locales). Only a configured locale reaches it: a URL whose prefix is not one of `locales` is the default locale. A `useHead({ htmlAttrs: { lang } })` of your own still wins.
- `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` format in it.
- An i18n instance bound to it translates in it. Create it once, at module level; on the server every read while a page renders is that request's URL, so concurrent requests never share a locale:

```ts
// src/lib/i18n.ts
import { createI18n } from '@pyreon/i18n'
import { routeLocale } from '@pyreon/zero'

export const i18n = createI18n({ locale: routeLocale, messages: { en, de }, fallbackLocale: 'en' })
```

`switchLocale(tag)` changes the locale: it navigates to the same page under the new locale, keeping the query and hash, and once that page is there it stores the choice in the locale cookie (which the root negotiation reads first). `i18n.locale.set(tag)` on a bound instance does the same (its `locale` IS `routeLocale`).

zero provides the locale, not a time zone. Without a provided zone the server formats dates in its own zone and the browser in the visitor's, so a `<DateTime>` can differ between the two: provide one with `provideTimeZone` (`@pyreon/ambient`), or pass `timeZone`.

**In a loader, take the locale from `ctx.path`.** A loader runs before its page is on screen and outside every component: `useLocale()`, `routeLocale`, a bound `t()` and `formatNumber()` are not the target page's locale there (in the browser they still answer for the page being left, on the server for the default locale). `extractLocaleFromPath(path)` turns the routed path into the configured locale:

```ts
import { extractLocaleFromPath, type LoaderContext } from '@pyreon/zero'
import { i18n } from '../lib/i18n'

export const loader = async ({ path }: LoaderContext) => {
  const { locale } = extractLocaleFromPath(path)
  await i18n.loadNamespace('shop', locale)

  return null
}
```

In development, a loader that reads the ambient locale (also through `formatNumber()` or `locale()`) warns with its place in the code: everywhere on a server, and up to its first `await` in a browser.

The path is part of the ISR cache key, so reading it keeps the page cacheable. A page the server rendered hydrates from the loader's RETURN VALUE and does not run the loader again in the browser. When such a page translates from a namespace the browser has not loaded, return the messages and add them where they are used:

```tsx
export const loader = async ({ path }: LoaderContext) => {
  const { locale } = extractLocaleFromPath(path)
  return { locale, shop: await loadShopMessages(locale) }
}

export default function Shop() {
  const data = useLoaderData<{ locale: string; shop: TranslationDictionary }>()
  i18n.addMessages(data().locale, data().shop, 'shop')
  return <h1>{i18n.t('shop:title')}</h1>
}
```

**A server entry of your own.** The provider and `<html lang dir>` come from zero's `createApp`, which the generated entries (and the create-zero templates) use. A server entry that renders the app without `createApp` gets neither: render the app under a root component that provides the source and writes the attributes itself:

```tsx
import type { VNodeChild } from '@pyreon/core'
import { provideLocaleSource } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { localeDirection } from '@pyreon/i18n'
import { routeLocale } from '@pyreon/zero'

export function LocaleRoot(props: { children?: VNodeChild }) {
  // The accessor answers the canonical tag (`pt_BR` in `locales` is `pt-BR`), which `lang` needs.
  const { locale } = provideLocaleSource({ locale: routeLocale })
  useHead(() => ({ htmlAttrs: { lang: locale?.() ?? 'en', dir: localeDirection(locale?.() ?? 'en') } }))
  return () => props.children
}
```

An app without zero (`@pyreon/server` and `<I18nProvider>`) does the same with the i18n instance: `useHead(() => ({ htmlAttrs: { lang: i18n.locale(), dir: i18n.dir() } }))` in the root component.

**Islands-only pages** ([`hydrate = 'islands'`](#islands-only-pages-export-const-hydrate-islands)) start no router, so zero wraps every island there in the same locale, read from the URL: an island formats and translates in the locale the server rendered it in. Your own `islandRoot` runs inside it. `switchLocale` on such a page loads the localized page as a document. A **server island** is the exception: it renders from its own request, whose URL has no locale prefix, so pass it the locale as a prop.

```tsx
import { switchLocale, useLocale } from '@pyreon/zero'

function LocaleSwitcher() {
  const locale = useLocale()
  return <button onClick={() => switchLocale('de')}>{locale} → Deutsch</button>
}
```

`switchLocale` accepts only a configured locale (case-insensitive), so a value from a form field or a URL never reaches the cookie or the navigation. The promise it returns rejects with a `[Pyreon]` error for any other tag, and without `zero({ i18n })`; the call itself never throws. A navigation that a guard refuses, or that fails, resolves, and then nothing has changed: the page and the stored choice stay as they were. When a newer navigation replaces it, the page that arrives decides: one in the new locale stores the choice, any other does not. It keeps a trailing slash the current URL has, in every locale (`/de/about/` → `/cs/about/`). The cookie is `SameSite=Lax`, and `Secure` on https. On the server it does nothing: the URL decides a request's locale, so redirect to the localized path (`buildLocalePath`) instead.

`I18nRoutingConfig`: `{ locales, defaultLocale, detectLocale?, cookieName?, strategy? }` (`detectLocale` defaults to `true`, `cookieName` to `locale`). `useLocale()` reads the locale from the URL's prefix, the same answer in dev, production SSR, SSG and the hydrating client. Strategy is `'prefix'` (every locale prefixed, including default) or `'prefix-except-default'` (default — default locale keeps clean URLs).

The locale detected from `Accept-Language` (`detectLocaleFromHeader`, used by the negotiation) is chosen by `@pyreon/i18n`'s `matchLocale`, the same CLDR-based matcher a client uses with `preferredLocales()`, so the server and the device agree. Entries are read in quality order (equal qualities keep the header's order); `q=0` means not acceptable and `*` is ignored. Scripts and CLDR parent locales count: a `zh-TW` reader gets `zh-Hant` rather than the first `zh-*` in `locales`, `es-MX` gets `es-419`, `en-AU` gets `en-GB`, `nb` gets `no`. See [i18n → Pick the starting locale](/docs/i18n#pick-the-starting-locale) for the full ranking.

## Request Locals

Bridge middleware locals into the component tree. It is the one channel from middleware to the page: middleware, API routes and server actions run in their own request scope, so a store or query client they fill never reaches the page (see [Middleware scope vs page scope](/docs/server#middleware-scope-vs-page-scope)).

```tsx
import { useRequestLocals } from '@pyreon/server/client'

// middleware: if (user) ctx.locals.user = user   (unset for anonymous visitors)
function Dashboard() {
  const user = useRequestLocals().user as User
  return <h1>Welcome, {user.name}</h1>
}
```

A request whose locals hold a key set to a value is **per-visitor**: its responses get `Cache-Control: private` with every shared-cache header removed, and ISR neither serves it a cached page nor stores its render. Leave keys unset for anonymous visitors so their pages stay cached. zero's own keys (`cspNonce`, routing flags, an empty session) do not count; `getContext(ctx)` is middleware-only and never reaches the page. In `mode: 'isr'` (and per-route ISR), zero's middleware runs IN FRONT of the cache, so ISR stores a page without the headers this request's middleware set and applies each request's own on top of a cached page, and a request whose locals carry visitor data is never served the shared entry. Background revalidation runs outside the triggering visitor's async context.

**`createISRHandler(createHandler(...))`**, a page cache around the handler of `@pyreon/server`, gives the same guarantees: the handler shows its middleware, and `createISRHandler` runs it in front of the cache in the request's handler scope, exactly as `mode: 'isr'` does. Middleware runs once per request (a HIT too), a middleware answer is never cached, a request whose locals carry visitor data is never served the shared entry, a HIT carries only its own request's middleware headers, and the response hooks middleware registers run on every response.

A page is stored only when the cache can run the app's middleware again for the next visitor. A plain function of yours around a server hides that middleware: `createISRHandler` then stores none of the pages it ran for, and `zero dev` does not run it. Both print a `[Pyreon]` message, the cache in production too. Give the function to `wrapServer` from `@pyreon/server`, and call the server with the same `Request` you received:

```ts
import { wrapServer } from '@pyreon/server'
import { createISRHandler, createServer } from '@pyreon/zero/server'

const server = createServer({ routes, routeMiddleware, apiRoutes })
export default wrapServer(server, (req) => tracker.wrapRequest(req, () => server(req)))
```

Inside `createISRHandler` your function runs when a page is rendered, not for a stored page. `zero({ compression })` leaves the pages of a server alone that such a function calls, because the cache stores them as they are. A check of your own, such as `(req) => isAllowed(req) ? handler(req) : refuse()`, belongs in middleware, which runs for every visitor. What the function writes into the finished HTML itself is stored for everyone. An answer that comes from another process must carry its own `Cache-Control: private` when it is for one visitor.

## Testing Utilities

From `@pyreon/zero/testing`:

```ts
import { testMiddleware, createTestApiServer } from '@pyreon/zero/testing'

const { headers } = await testMiddleware(corsMiddleware({ origin: '*' }), '/api/posts')

const server = createTestApiServer([{ pattern: '/api/posts', module: { GET: () => Response.json([]) } }])
const res = await server.request('/api/posts')
```

## Sessions, Preview Mode & Web Vitals

### Signed cookie sessions (`@pyreon/zero/session`)

```ts title="src/entry-server.ts"
import { createServer } from '@pyreon/zero/server'
import { sessionMiddleware } from '@pyreon/zero/session'

export default createServer({
  routes,
  middleware: [sessionMiddleware({ secret: [process.env.SESSION_SECRET!, process.env.OLD_SESSION_SECRET!] })],
})
```

```tsx title="src/routes/members/_layout.tsx"
import { RouterView } from '@pyreon/router'
import { requireUser } from '@pyreon/zero/session'

// 302 (303 after a form post) to /login?next=<page>; without `redirectTo` → 401.
// A client navigation into the layout gets the same: a client redirect to
// /login?next=<page>, or (401) a document load of the page.
export const middleware = requireUser({ redirectTo: '/login' })

export function layout() {
  return <RouterView />
}
```

```ts title="src/routes/members/index.server.ts"
import { getSession } from '@pyreon/zero/session'

// A server loader gets the request. Reading the session makes this page per-visitor.
export const serverLoader = async ({ request }) => {
  const session = getSession<{ userId?: string }>({ request })
  return { userId: session.get('userId') ?? null }
}
```

```ts title="src/routes/api/login.ts"
import { getSession } from '@pyreon/zero/session'

export async function POST(ctx) {
  const user = await checkPassword(await ctx.request.json())
  await getSession(ctx).set('userId', user.id)

  return new Response(null, { status: 204 })
}
```

```ts
// The sign-in action goes back to `next`. Anybody can write that value, so take only a path of this site:
export const signIn = defineAction(async ({ request, formData }) => {
  // … check the password, then:
  await getSession(request).set('userId', user.id)
  const next = classifyRedirectTarget(String(formData?.get('next') ?? '/')) // from '@pyreon/router'
  redirect(next.kind === 'internal' ? next.url : '/')
})
```

- **Under a `base`** write `redirectTo` without it: `/login` leads to `/app/login`. `next` holds the whole path (`/app/dashboard`), and `redirect(next)` in an action or a server loader leads there. `createServer` tells `requireUser` the base; with a `createHandler` of your own, write it into `redirectTo`. It is found by the context, so a middleware that calls `requireUser` itself passes on the `ctx` it was given: a copy (`{ ...ctx }`) has no base.
- **A sign-in page outside the app**, for example `/login` of the site around an app under `/admin`: write the middleware yourself. This form works on localhost, on staging and in production. (`redirectTo` takes a full address, `https://…`, as written, for a sign-in page on another host.)

  ```ts
  export const middleware: Middleware = (ctx) => {
    if (getSession(ctx).has('userId')) return
    const next = encodeURIComponent(ctx.url.pathname + ctx.url.search) // if the sign-in page reads it

    // The whole path, on the host the visitor sees.
    return new Response(null, { status: 302, headers: { Location: `/login?next=${next}` } })
  }
  ```

- The whole session lives in one HMAC-SHA256-signed cookie (Web Crypto — Node, Bun, Deno and Cloudflare workerd). Each secret must be ≥ 32 characters; `secret[0]` signs and every entry verifies, so you rotate by prepending the new one.
- Defaults: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` (dropped only for `http://localhost`), 7-day `maxAge` enforced both as `Max-Age` AND as a signed expiry. A tampered, expired or malformed cookie reads as an **empty** session. A write that would exceed 4096 bytes throws.
- Reads are sync (`get`/`has`/`all`); writes are async (`set`/`update`/`unset`/`destroy`) because they re-sign.
- **Privacy is automatic:** every answer whose handling READ or WROTE the session gets `Cache-Control: private, no-store` and `Vary: Cookie`: a page, its data, an API route, a middleware that answers itself, a redirect, an error. `createISRHandler` never stores such an answer, whatever its `cacheKey`. Requests that never touch the session stay cacheable.
- **The own `Cache-Control` of an API answer wins.** An answer that sets one, or a CDN header such as `CDN-Cache-Control`, goes out as you wrote it; so does one a middleware answers itself. So answer with `public`, `s-maxage` or a bare `max-age` only what is the same for everyone: a CDN may keep it and give it to the next visitor. A middleware that reads the session for every request makes every API answer without a `Cache-Control` private, so set one on those that a cache may keep.
- **A public header that a middleware sets for pages** applies to a page only while the visitor's session is empty. Once the session holds data, the page is private and carries no CDN header, whatever the order of the middleware. If your gate decides by something other than the session, set public headers only on the open paths.
- **Signing out clears the browser too.** After `await getSession(ctx).destroy()` the page runs `resetScope('user')` (from `@pyreon/reactivity`) before it follows the redirect or shows the answer: stores, queries, storage, requests in flight, in every open tab. It works from an action, a loader, middleware, an API route the app calls itself, and a form without JavaScript; a short-lived readable cookie, `pyreon_signed_out` (`__Host-pyreon_signed_out` where the session cookie is `Secure`), tells the page. A request that leaves another `userId` in the session than it came with does the same; name another key with `userKey`. When something could not be cleared, the page loads the next one as a document. See [Signing out](/docs/guides/signing-out).
- `useSession()` works in components during SSR and returns `null` on the client (the cookie is `HttpOnly`); pass session-derived data through a server loader.
- A session that is first touched when the headers have left comes too late, for the headers and for a cookie. With `mode: 'stream'` they leave with the shell, so touch it in middleware or a loader, not inside a late Suspense boundary. An API route that answers with a stream touches it before it returns the `Response`. A route that calls the server again with a `new Request` makes a request of its own: what that one reads marks its own answer, not yours.

### Preview / draft mode (`@pyreon/zero/preview`)

```ts
import { createPreviewHandler, previewMiddleware } from '@pyreon/zero/preview'
import { createServer } from '@pyreon/zero/server'

const secret = process.env.PREVIEW_SECRET!
createServer({
  routes,
  middleware: [
    // CMS preview URL: /api/preview?token=…&redirect=/blog/draft · exit: /api/preview/exit
    createPreviewHandler({ secret, token: process.env.PREVIEW_TOKEN! }),
    previewMiddleware({ secret }),
  ],
})

export const loader = (ctx) => getCollection('blog', ctx) // drafts included in preview; the page stays cached
```

- The enable endpoint compares the token in constant time, sets a signed `HttpOnly` cookie (1 hour by default) and redirects to a same-origin path only.
- Under a `base` the `redirect` gets it in front (`/blog/draft` leads to `/app/blog/draft`). The endpoint itself is at its whole path: `path: '/app/api/preview'`.
- `createISRHandler` skips its cache entirely for a request carrying the preview cookie — no HIT, and the draft render is never stored. `previewMiddleware` additionally marks verified preview responses `private, no-store`, with `Vary: Cookie`.
- `isPreview(ctx)` (a loader context, a `Request`, a middleware context or `{ request }`) is true only for a verified cookie. `@pyreon/zero-content`'s `getCollection(name, ctx)` includes `draft: true` entries for such requests (an explicit `includeDrafts` still wins).
- **Pass the loader's context itself**, as above. Preview is then checked without reading `ctx.request`, so the page stays ISR-cached for public visitors: a preview answer can never be stored, because ISR skips its cache for every request that carries the preview cookie (verified or not). The destructured form, `({ request }) => getCollection('blog', { request })`, gives the same answer but reads the request, which makes the page per-visitor (never cached); change it to `(ctx) => getCollection('blog', ctx)`.
- Preview affects server-rendered responses only (SSR/ISR routes, and everything under `zero dev`). An SSG page is a static file — no server code runs for it.

### Web Vitals (`@pyreon/zero/web-vitals`)

```ts
// src/entry-client.ts
import { reportWebVitals, sendToBeacon } from '@pyreon/zero/web-vitals'

reportWebVitals(sendToBeacon('/api/vitals')) // after startClient
```

```ts
// src/entry-server.ts
import { createServer } from '@pyreon/zero/server'
import { webVitalsEndpoint } from '@pyreon/zero/web-vitals'

export default createServer({
  routes,
  middleware: [webVitalsEndpoint('/api/vitals', (metric) => console.log(metric))],
})
```

Reports LCP, CLS, INP, FCP and TTFB with `web-vitals`-library semantics (activation-relative timings, session-window CLS, p98 INP with `durationThreshold: 40`, LCP finalized on first input or hide). Each metric carries `value`, `delta`, `rating`, `id`, `path` and `navigationType`. **Deviation:** on a client-side route change (the active router's `afterEach`, or the `router` option) CLS and INP are reported and reset per route (`navigationType: 'soft-navigation'`); LCP, FCP and TTFB are reported for the initial hard load only. No attribution build, no bfcache re-reporting, no first-input fallback for browsers without `interactionId`.

`webVitalsEndpoint` answers `204` for a metric, `400` for a malformed body, and `413` as soon as a body passes 4 KiB; it does not read the rest.

## Subpath Exports

| Import Path                | Exports                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `@pyreon/zero`             | Client-safe: `Image`, `Link`, `Script`, `Icon`, `Meta`, `island`, `serverIsland`, `activateServerIslands`, theme, i18n hooks, types |
| `@pyreon/zero/server`      | `createServer`, `createApp`, `defineConfig`, `resolveConfig`, adapters, `seoPlugin`, `aiPlugin`, `ogImagePlugin`, `iconsPlugin`, `revalidateHandler`, fs-router helpers, `createISRHandler`, `createFsStore`, `createMemoryStore`, default = `zeroPlugin` |
| `@pyreon/zero/client`      | `startClient`                                                                        |
| `@pyreon/zero/config`      | `defineConfig`, `resolveConfig`                                                       |
| `@pyreon/zero/edge`        | Request-time runtime without build tooling: `createServer`, `createApp`, `createISRHandler`, `createMemoryStore`, `compose`, `getContext`, `render404Page`. The edge sub-build resolves `@pyreon/zero/server` to this module |
| `@pyreon/zero/app`         | `createApp`                                                                          |
| `@pyreon/zero/pipeline`    | The request pipeline shared by `createServer` and the dev server: `createRequestPipeline`, `runRequestPipeline`, `DATA_ENDPOINT` |
| `@pyreon/zero/middleware`  | `compose`, `getContext`                                                              |
| `@pyreon/zero/image`       | `Image`, `useImage`, `createImage`                                                   |
| `@pyreon/zero/no-optimize` | `NoOptimize`, `useNoOptimize` — subtree opt-out of image optimization                 |
| `@pyreon/zero/use-resource-hints` | `usePreconnect`, `useDnsPrefetch`, `usePreload`                              |
| `@pyreon/zero/link`        | `Link`, `useLink` (re-exported from `@pyreon/router`)                                |
| `@pyreon/zero/script`      | `Script`, `useScript`, `createScript`                                                |
| `@pyreon/zero/meta`        | `Meta`, `buildMetaTags`                                                              |
| `@pyreon/zero/color-mode`       | Theme signals + `ColorModeToggle`                                                         |
| `@pyreon/zero/font`        | `fontPlugin`, `fontVariables`                                                         |
| `@pyreon/zero/image-plugin`| `imagePlugin`                                                                        |
| `@pyreon/zero/image-types` | Ambient types for `?optimize` / `?component` / `?raw` image imports (`/// <reference types="@pyreon/zero/image-types" />`) |
| `@pyreon/zero/font-import-plugin` | `fontImportPlugin` (`?font` imports → `FontDescriptor` + generated `@font-face`)   |
| `@pyreon/zero/font-types`  | Ambient types for `?font` imports                                                    |
| `@pyreon/zero/cache`       | `cacheMiddleware`, `securityHeaders`, `varyEncoding`                                  |
| `@pyreon/zero/seo`         | `seoPlugin`, `seoMiddleware`, `generateSitemap`, `generateRobots`, `jsonLd`           |
| `@pyreon/zero/actions`     | `defineAction`, `fail`, `Form`, `useSubmission`, `createActionMiddleware`             |
| `@pyreon/zero/api-routes`  | API route utilities, `createApiMiddleware`                                            |
| `@pyreon/zero/cors`        | `corsMiddleware`                                                                     |
| `@pyreon/zero/rate-limit`  | `rateLimitMiddleware`                                                                 |
| `@pyreon/zero/compression` | `compressionMiddleware`                                                              |
| `@pyreon/zero/csp`         | `cspMiddleware`, `useNonce`, `buildCspHeader`, `cspHashForInlineScript`               |
| `@pyreon/zero/env`         | `validateEnv`, `schema`, `publicEnv`                                                  |
| `@pyreon/zero/logger`      | `loggerMiddleware`                                                                   |
| `@pyreon/zero/favicon`     | `faviconPlugin`, `faviconLinks`                                                       |
| `@pyreon/zero/og-image`    | `ogImagePlugin`, `ogImagePath`                                                        |
| `@pyreon/zero/ai`          | `aiPlugin`, `inferJsonLd`, `generateLlmsTxt`, `generateLlmsFullTxt`                   |
| `@pyreon/zero/i18n-routing`| `useLocale`, `switchLocale`, `routeLocale`, `buildLocalePath`, `extractLocaleFromPath` |
| `@pyreon/zero/session`    | `sessionMiddleware`, `getSession`, `useSession`, `requireUser`                        |
| `@pyreon/zero/preview`    | `createPreviewHandler`, `previewMiddleware`, `isPreview`, `PREVIEW_COOKIE` (client-safe) |
| `@pyreon/zero/web-vitals` | `reportWebVitals`, `sendToBeacon`, `webVitalsEndpoint`                                |
| `@pyreon/zero/testing`     | Test helpers for middleware + API routes                                             |

:::info
There are no `@pyreon/zero/adapter-*` or `@pyreon/zero/isr` subpaths. Adapters and `createISRHandler` are exported from `@pyreon/zero/server`.
:::

## Next Steps

- **[SSG reference](/docs/ssg)** — static generation, dynamic routes, redirects, i18n, keeping pages fresh, adapters, error handling.
- **[Router](/docs/router)** — the routing primitives Zero is built on.
- **[Create Zero](/docs/create-zero)** — project scaffolding.

<BenchCallout id="zero" />

<ComingFrom id="zero" />

<InlineSell id="content" />

<CrossSell id="zero" />
