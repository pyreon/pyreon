# @pyreon/head

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Reactive `<head>` tag management — `useHead()` + `HeadProvider` + SSR `renderWithHead()`.

Register `<title>` / `<meta>` / `<link>` / `<script>` / `<style>` / `<noscript>` / `<base>` / JSON-LD / Speculation Rules entries from ANY component (static or signal-driven via a thunk). `<HeadProvider>` collects them on the client and syncs to the live `document.head`. `renderWithHead()` (subpath `/ssr`) collects them server-side and returns a serialized `head` string plus `htmlAttrs` / `bodyAttrs`. Innermost component wins per key; the inheritance contract makes `<HeadProvider>` mounted inside `renderWithHead()` compose without manual context plumbing.

## Install

```bash
bun add @pyreon/head
```

`@pyreon/runtime-server`, which `@pyreon/head/ssr` renders with, installs with it.

## Quick start

```tsx
import { HeadProvider, useHead } from '@pyreon/head'
import { renderWithHead } from '@pyreon/head/ssr'
import { mount } from '@pyreon/runtime-dom'

function ProfilePage() {
  useHead({
    title: 'My Profile',
    meta: [
      { name: 'description', content: 'User profile page' },
      { property: 'og:title', content: 'My Profile' },
      { property: 'og:image', content: 'https://example.com/og.jpg' },
    ],
    link: [{ rel: 'canonical', href: 'https://example.com/profile' }],
  })
  return <div>profile body</div>
}

// CSR (below a `RouterProvider` the `HeadProvider` is not needed)
mount(
  <HeadProvider>
    <ProfilePage />
  </HeadProvider>,
  document.getElementById('app')!,
)

// SSR — note the /ssr subpath
const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<ProfilePage />)
```

## Reactive head — thunk form

Pass a function so signal reads re-register on change:

```tsx
function ReactiveTitle({ username }: { username: () => string }) {
  useHead(() => ({
    title: `${username()} — Profile`,
    meta: [{ property: 'og:title', content: username() }],
  }))
  return null
}
```

Static-object form registers ONCE; thunk form runs an effect that re-registers whenever a tracked signal changes.

## All supported tags

```ts
useHead({
  title: 'Page',
  titleTemplate: '%s | My App',                    // or: (title) => `${title} | My App`
  meta: [{ name: 'description', content: '...' }],
  link: [{ rel: 'stylesheet', href: '/app.css' }],
  script: [{ src: '/analytics.js', defer: 'true' }],
  style: [{ children: 'body { font-family: sans-serif }' }],
  noscript: [{ children: 'Please enable JavaScript' }],
  base: { href: 'https://example.com/' },
  jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: 'Hi' },
  speculationRules: { prefetch: [{ urls: ['/next-page'], eagerness: 'moderate' }] },
  htmlAttrs: { lang: 'en' },
  bodyAttrs: { class: 'dark' },
})
```

`jsonLd: {...}` is shorthand for a `<script type="application/ld+json">` tag with `JSON.stringify` applied. `speculationRules: {...}` is shorthand for `<script type="speculationrules">` — supported browsers prefetch/prerender at their own discretion; inert in non-supporting browsers.

## Title templates

```ts
useHead({ titleTemplate: '%s | My App' })
// Elsewhere:
useHead({ title: 'About' }) // → <title>About | My App</title>

// Function form for full control:
useHead({ titleTemplate: (t) => (t === 'Home' ? 'My App' : `${t} | My App`) })
```

`%s` is the placeholder. Mismatched: `${...}` does NOT interpolate (the `pyreon/lint` rule `i18n-prefer-trans-for-rich-jsx` is a different concern).

## Deduplication

Tags with the same `key` replace each other — innermost component wins.

| Tag                  | Key generation                                   |
| -------------------- | ------------------------------------------------ |
| `title`              | always `'title'`                                 |
| `meta`               | `key` → `meta:` + `name` / `property` / `http-equiv` / `itemprop` (+ `media`) → index |
| `link`               | `key` → `rel + href + hreflang + type + media + sizes` → `rel` → index; `canonical` → `rel` |
| `script`             | `key` → `script:` + `src` → index                |
| `style` / `noscript` | `key` → index                                    |

Two links are one tag only when `rel`, `href` and every set `hreflang` / `type` / `media` / `sizes` are equal, so `en-US` and `x-default` alternates on one URL, RSS and Atom feeds on one href, and icons in two sizes are all kept. `canonical` is one per page: a page's replaces its layout's whatever the href.

An index key is per `useHead` call: two components' first inline scripts are both `script-0`, so the later one replaces the earlier. Give each its own `key` to keep both (`script: [{ key: 'consent', children: '…' }]`). The key is scoped to its tag kind and never written out as an attribute. Derived keys name their kind too, so a meta named `title` never replaces `<title>`. `jsonLd` is one block per page; for several, use keyed `script` entries with `type: 'application/ld+json'`.

## HeadProvider — context resolution

`HeadProvider` resolves its context in this order, first non-null wins:

1. **`props.context`** — explicit context (for isolation / custom SSR pipelines)
2. **An outer `HeadContext` already in scope** — inherited transparently
3. **A fresh `HeadContext`** — root-level fallback (pure CSR). Below a router it is the head of the whole app: a `useHead()` outside of the provider finds it too

This means `renderWithHead(<HeadProvider><App /></HeadProvider>)` composes correctly without manual plumbing — the outer ctx that `renderWithHead` pushed is inherited by the inner provider. A nested `<HeadProvider>` (e.g. inside another `<HeadProvider>`, or inside a meta-framework's `App` that mounts one unconditionally) **inherits, not isolates**. Pass `context={createHeadContext()}` explicitly when you genuinely want isolation (iframe / micro-frontend boundary).

```tsx
// Default: nested HeadProvider inherits
<HeadProvider>
  <HeadProvider>  {/* same ctx as parent */}
    <App />
  </HeadProvider>
</HeadProvider>

// Opt-out: explicit isolated context
<HeadProvider>
  <HeadProvider context={createHeadContext()}>  {/* isolated ctx */}
    <IsolatedSubApp />
  </HeadProvider>
</HeadProvider>
```

The document shows all heads together. If two of them set the same tag, title or attribute, the value of the later one is written, and the value of the older `useHead()` is back when that head goes. What something else changes on the page, such as a class name on `<html>`, stays until `useHead()` has another value for it. Class names on `<html>` and `<body>` add up. The later head is the one whose first `useHead()` ran later.

## SSR

```ts
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'

const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)

const page = applyDocumentAttrs(template, htmlAttrs, bodyAttrs) // <html> / <body> of YOUR template
  .replace('<!--head-->', () => head)
  .replace('<!--app-->', () => html)
```

`renderWithHead` (subpath `@pyreon/head/ssr`) creates its own `HeadContext`, runs `renderToString` from `@pyreon/runtime-server`, then serializes the resolved tags. `htmlAttrs` / `bodyAttrs` are `Record<string, string>` objects. `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)` writes them into the template's real `<html>` and `<body>` start tags (skipping comments, `<script>`, `<style>`, `<textarea>`, `<title>` and `<template>` contents; names are lower-cased): the page's value wins per attribute, `class` is merged with the template's, `null` / `undefined` / `false` are skipped and `true` is a bare attribute, values are escaped, event-handler or malformed names are dropped, and the ownership markers the client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`) are written so hydration removes exactly what the server's head added. Under ISR the attributes are cached with the page: do not derive them from per-request data. Apply it before inserting the rendered head and app. A server that serves one template many times can locate the tags once with `prepareDocumentAttrs(template)` and render only the two start tags per request. `@pyreon/server`'s handler and `@pyreon/zero`'s SSG / dev SSR already do this. The client applies the same rule and removes only the class tokens it added.

**XSS hardening**: inline script/style/noscript bodies are not HTML-escaped (would break the content), but they cannot break out of the wrapping tag. A JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) has every `<` written as `\u003C` (via `escapeJsonForScript` from `@pyreon/core`), so it still `JSON.parse`s; script code, CSS and noscript get `</script>` / `</style>` / `</noscript>` and `<!--` rewritten (`<\/script>`, `<\!--`). A `%s` title template inserts the title literally — `$&`, `$'` and the like in a title are not replacement patterns.

## Subpath exports

```ts
import { useHead } from '@pyreon/head/use-head'         // tree-shake fine-grained
import { HeadProvider } from '@pyreon/head/provider'    // tree-shake fine-grained
import { renderWithHead } from '@pyreon/head/ssr'       // SSR-only
import { HeadContext, createHeadContext } from '@pyreon/head/context'  // sub-bundle-stable
```

The main entry re-exports everything from `/use-head` + `/provider` for ergonomics. The `/ssr` entry is intentionally separate so client bundles don't pull in `renderToString` from `@pyreon/runtime-server`.

**`@pyreon/head/context` is the canonical address for `HeadContext`** across every sub-bundle. The build pipeline runs rolldown once per sub-entry (no cross-entry shared chunks), so without externalizing `HeadContext` each sub-bundle minted its own `Symbol` ID and `useContext` lookups silently missed `provide` calls from sibling bundles. Externalizing `/context` gives `HeadContext` a stable runtime address every sub-bundle resolves to. Consumers should rarely need to import directly — but if you wire a custom SSR pipeline that crosses sub-bundles (rare), use `@pyreon/head/context` for the symbol.

## Caveats

- In the browser `useHead()` needs a `RouterProvider` or a `HeadProvider` above it; on the server `createHandler()` and `renderWithHead()` collect the tags. Anywhere else (an island on a static page, for example) it is a **silent no-op** (does not throw).
- An island on a static page that brings a `HeadProvider` of its own adds and removes only the tags it sets itself; the rest of the page's head stays.
- Streaming SSR (`@pyreon/server` `mode: 'stream'`): `useHead()` registered before the render's first flush point (its first await outside Suspense, its first 4 KB, or the end of the shell) is written into `<head>`. Anything registered later is applied on the client by an inline script carrying only what changed, which crawlers that do not run scripts never see. Register a page's title and SEO meta before its first await and outside Suspense. `htmlAttrs` / `bodyAttrs` registered by the first flush point are written into the shell's `<html>` / `<body>` tags.
- Speculation Rules are a declarative HINT. Supported browsers prefetch/prerender at their discretion; non-supporting browsers ignore the tag. It is NOT a replacement for `Link prefetch`, which loads a route's code for navigation inside the app.

## Documentation

Full docs: [pyreon.dev/docs/head](https://pyreon.dev/docs/head) (or `docs/src/content/docs/head.md` in this repo).

## License

MIT
