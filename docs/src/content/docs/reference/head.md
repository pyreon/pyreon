---
title: "@pyreon/head — API Reference"
description: "Reactive `<head>` tag management — useHead(), HeadProvider, renderWithHead() for SSR"
---

> **Generated** from `head`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [head](/docs/head).

Reactive head tag management for Pyreon — `useHead()` collects title, meta, link, script, style, noscript, base, jsonLd entries from any component in the tree (static or signal-driven). `HeadProvider` collects them on the client and syncs to the live `<head>` element; `renderWithHead()` collects them on the server and returns the serialized HTML alongside the rendered app. External `<script>` tags (those with `src`) default to `defer` for non-blocking page load — module scripts, import maps, and inline scripts are left untouched; the `ScriptTag` type carries the full attribute surface (`integrity` / `nomodule` / `referrerpolicy` / `fetchpriority` / …).

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

document `<head>` management — a native app has no document, so there is nothing to describe: `useHead(...)` compiles to nothing and `<HeadProvider>` is transparent (so shared source builds); the head context and SSR helpers have no native equivalent

**What crosses natively:** `useHead(...)` (dropped) and `<HeadProvider>` (transparent) — by design, no native `<head>`

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- useHead(input | () =&gt; input) — register head tags from any component
- Reactive: pass a function to re-register on signal change
- Title templates with %s placeholder or function form
- HeadProvider for client-side DOM sync
- renderWithHead() for SSR — returns html + head string
- Keyed deduplication — innermost component wins per key
- JSON-LD shorthand: `jsonLd: {...}` auto-wraps as `<script type="application/ld+json">`
- Speculation Rules shorthand: `speculationRules: {...}` auto-wraps as `<script type="speculationrules">` — native browser prefetch/prerender, opt-in
- useHead(&#123; script &#125;) — external scripts default to defer for non-blocking load; ScriptTag carries the full attribute surface (integrity / nomodule / fetchpriority / nonce / data-* / …)

## Complete example

A full, end-to-end usage of the package:

```tsx
import { useHead, HeadProvider } from '@pyreon/head'
import { renderWithHead } from '@pyreon/head/ssr'
import { mount } from '@pyreon/runtime-dom'

// Static head tags from any component
function ProfilePage() {
  useHead({
    title: 'My Profile',
    meta: [{ name: 'description', content: 'User profile page' }],
    link: [{ rel: 'canonical', href: 'https://example.com/profile' }],
  })
  return <div>profile body</div>
}

// Reactive head — pass a function so signal reads re-register on change
function ReactiveTitle() {
  useHead(() => ({
    title: `${username()} — Profile`,
    meta: [{ property: 'og:title', content: username() }],
  }))
  return null
}

// Client setup
mount(
  <HeadProvider>
    <App />
  </HeadProvider>,
  document.getElementById('app')!,
)

// Server setup — collects every useHead() call and serializes the head.
// htmlAttrs / bodyAttrs go into YOUR template's <html> / <body> tags:
const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)
const page = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
  .replace('<!--head-->', () => head)
  .replace('<!--app-->', () => html)
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useHead`](#usehead-hook) | hook | Register head tags from any component in the tree. |
| [`HeadProvider`](#headprovider-component) | component | Context provider that collects every `useHead()` call from descendants. |
| [`provideHead`](#providehead-function) | function | The function form of `<HeadProvider>`: called in the body of a component, it collects every `useHead()` below and… |
| [`renderWithHead`](#renderwithhead-function) | function | SSR companion to `HeadProvider`, exported from the `@pyreon/head/ssr` subpath (kept out of the client entry). |
| [`applyDocumentAttrs`](#applydocumentattrs-function) | function | Writes `renderWithHead()`'s `htmlAttrs` / `bodyAttrs` into the real `<html …>` / `<body …>` start tags of a document… |
| [`prepareDocumentAttrs`](#preparedocumentattrs-function) | function | The precompiled form of `applyDocumentAttrs` for a server that serves one template many times (`@pyreon/head/ssr`): it… |
| [`createHeadContext`](#createheadcontext-function) | function | Manual factory for a `HeadContextValue` — only needed when wiring up a custom SSR pipeline that bypasses… |
| [`ScriptTag`](#scripttag-type) | type | Standard `<script>` tag attributes passed to `useHead({ script: [...] })`. |

## API

### `useHead` `hook`

```ts
useHead(input: UseHeadInput | (() => UseHeadInput)): void
```

Register head tags from any component in the tree. Pass a static `UseHeadInput` object for one-shot registration, or a `() => UseHeadInput` thunk for reactive re-registration when signal reads inside the thunk change. In the browser it needs a `RouterProvider` or a `HeadProvider` above it; on the server `createHandler()` and `renderWithHead()` collect the tags. Anywhere else the call does nothing and does not throw. The entries go with the component; the tab keeps the last title until another one is set, except that `resetScope('user')` empties a title whose page is gone. The `meta.title` of a route counts as the first `useHead({ title })` of its component, so a `titleTemplate` applies to it, and a title that the page says itself counts more.

**Example**

```tsx
// Static:
useHead({ title: "My Page", meta: [{ name: "description", content: "..." }] })

// Reactive (updates when signals change):
useHead(() => ({
  title: `${username()} — Profile`,
  meta: [{ property: "og:title", content: username() }]
}))
```

**Common mistakes**

- Using `${...}` in a `titleTemplate` string — the placeholder is `%s` (or pass a function form `(title) => …`)
- Calling `useHead()` with neither a `RouterProvider` nor a `HeadProvider` above it, e.g. in an island on a static page — silent no-op, the entries go nowhere
- Wrapping the input in `computed()` instead of a thunk — pass a plain `() => ({...})` arrow; `useHead` registers its own effect
- Expecting `</script>` inside an inline script body to render verbatim — the SSR escaper rewrites it as `<\/script>` to prevent breaking out of the inline tag
- Treating `speculationRules` as a guaranteed perf win — it is a declarative HINT (like `<link rel=prefetch>`); supported browsers prefetch/prerender at their own discretion, unsupported ones ignore it. It is opt-in and zero-runtime-JS; it does not replace `Link prefetch`, which loads a route's code for client-side navigation

**See also:** `HeadProvider` · `renderWithHead`

---

### `HeadProvider` `component`

```ts
(props: HeadProviderProps) => VNodeChild
```

Context provider that collects every `useHead()` call from descendants. Resolves its context as `props.context ?? outer HeadContext in scope ?? a fresh one`, so a `HeadProvider` mounted INSIDE `renderWithHead()` (or inside another `HeadProvider`) transparently inherits the outer registry instead of shadowing it with a write-only one. On the client it also syncs the resolved tags into the live `document.head`. Several providers with a context of their own (nested, side by side, two apps) add up there: of a tag, title or attribute that two set, the later one is written, and the value of the older `useHead()` is back when that provider goes. In an island on a static page it adds and removes only the tags of that island, and the rest of the page's head stays. Mount once near the application root for the canonical CSR shape; the inheritance step makes nested mounts and the SSR-wrapped shape work without manual context plumbing.

**Example**

```tsx
<HeadProvider>{children}</HeadProvider>

// CSR root — auto-creates a fresh context:
mount(
  <HeadProvider>
    <App />
  </HeadProvider>,
  document.getElementById("app")!
)

// SSR — composes with renderWithHead out of the box (no context prop needed):
const { html, head } = await renderWithHead(
  <HeadProvider><App /></HeadProvider>
)

// Explicit isolation (iframe / micro-frontend boundary):
<HeadProvider context={createHeadContext()}><App /></HeadProvider>
```

**Common mistakes**

- Expecting the tags of a provider with `context={createHeadContext()}` in the HTML of the server — `renderWithHead()` returns only the tags of its own context; the others appear in the browser
- Forgetting `HeadProvider` in an app without a router and expecting `useHead()` to update `document.head` — silent no-op there. Below a `RouterProvider` it is not needed
- Assuming a NESTED `HeadProvider` isolates its subtree by default — it does the opposite, inheriting the outer context. Pass `context={createHeadContext()}` explicitly when you genuinely want isolation

**See also:** `provideHead` · `useHead` · `renderWithHead` · `createHeadContext`

---

### `provideHead` `function`

```ts
(context?: HeadContextValue) => HeadContextValue
```

The function form of `<HeadProvider>`: called in the body of a component, it collects every `useHead()` below and returns the context it uses, which is the given one, else the one already in scope, else a new one.

**Example**

```tsx
function App() {
  provideHead()

  return <Page />
}
```

**See also:** `HeadProvider` · `useHead` · `createHeadContext`

---

### `renderWithHead` `function`

```ts
renderWithHead(app: VNode): Promise<{ html: string; head: string; htmlAttrs: Record<string, string>; bodyAttrs: Record<string, string> }>
```

SSR companion to `HeadProvider`, exported from the `@pyreon/head/ssr` subpath (kept out of the client entry). Renders the app to HTML via `renderToString` while collecting every `useHead()` call from the tree, then serializes the resolved tags into a single `head` string. `htmlAttrs` / `bodyAttrs` are returned as `Record<string, string>` objects (e.g. `{ lang: "en" }`) — write them into your template with `applyDocumentAttrs` (`@pyreon/server` and `@pyreon/zero` do it for you). Async components that call `useHead()` in their body work — the renderer awaits suspended subtrees before serialization.

**Example**

```tsx
import { renderWithHead } from '@pyreon/head/ssr'

const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)
const doc = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
  .replace('<!--pyreon-head-->', () => head)
  .replace('<!--pyreon-app-->', () => html)
```

**Common mistakes**

- Importing `renderWithHead` from `@pyreon/head` — it lives in the `@pyreon/head/ssr` subpath so the base entry stays client-safe
- Awaiting `renderWithHead` and then NOT splicing `head` into the `<head>` element — every `useHead()` call quietly disappears
- Interpolating `htmlAttrs` / `bodyAttrs` directly (`<html${htmlAttrs}>`) — they are `Record<string, string>` objects, not strings; interpolating them renders `[object Object]`. Use `applyDocumentAttrs`
- Dropping `htmlAttrs` / `bodyAttrs` — `head` holds only the tags, so `<html lang>` stays the template's until hydration (crawlers, link previews and screen readers see the wrong language)

**See also:** `useHead` · `HeadProvider` · `applyDocumentAttrs`

---

### `applyDocumentAttrs` `function`

```ts
applyDocumentAttrs(html: string, htmlAttrs: Record<string, unknown> | undefined, bodyAttrs: Record<string, unknown> | undefined): string
```

Writes `renderWithHead()`'s `htmlAttrs` / `bodyAttrs` into the real `<html …>` / `<body …>` start tags of a document template (`@pyreon/head/ssr`); tags inside comments, `<script>`, `<style>`, `<textarea>`, `<title>` and `<template>` are skipped, and attribute names are lower-cased (`Class` is `class`). The page's value wins per attribute; `class` is merged (the template's tokens stay, the page's are appended once), the same rule the client applies on hydration and navigation, and the tag gets the ownership markers the client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`) so hydration removes only what the server's head added. `null` / `undefined` / `false` values are skipped, `true` is a bare attribute, anything else is `String()`-ed. Values are escaped; event-handler and malformed names are dropped by the same guard as head tags. Attributes the page does not set keep their source text, and with nothing to apply the input comes back unchanged. `@pyreon/server` (`createHandler`, `processTemplate`, `processCompiledTemplate`) and `@pyreon/zero` (SSG, dev SSR) call it for you.

**Example**

```tsx
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'

const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)
// template: '<html class="dark"><head><!--head--></head><body><!--app--></body></html>'
const doc = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
  .replace('<!--head-->', () => head)
  .replace('<!--app-->', () => html)
// useHead({ htmlAttrs: { lang: 'cs', class: 'docs' } }) → <html class="dark docs" lang="cs">
```

**Common mistakes**

- Applying it to the FINISHED page instead of the template — rendered content that contains an `<html>` or `<body>` string could then be mistaken for the document's tags. Apply it first, then insert head and app

**See also:** `renderWithHead` · `useHead` · `prepareDocumentAttrs`

---

### `prepareDocumentAttrs` `function`

```ts
prepareDocumentAttrs(template: string): PreparedDocumentAttrs
```

The precompiled form of `applyDocumentAttrs` for a server that serves one template many times (`@pyreon/head/ssr`): it locates the template's real `<html>` / `<body>` start tags ONCE and returns `{ html, body }`, each `null` or a site `{ start, end, render(attrs) }`. Per request, `render(attrs)` returns the rewritten start tag (same rule and markers as `applyDocumentAttrs`) or `null` when nothing applies; splice it in at `start` / `end`. Tokenizing a large template per request cost ~140 µs at 200 KB; this keeps the per-request cost independent of the template size. `@pyreon/server`'s `compileTemplate` uses it.

**Example**

```tsx
import { prepareDocumentAttrs } from '@pyreon/head/ssr'

const doc = prepareDocumentAttrs(template) // once, at startup
// per request:
const tag = doc.html?.render(htmlAttrs)
const page = doc.html && tag != null
  ? template.slice(0, doc.html.start) + tag + template.slice(doc.html.end)
  : template
```

**Common mistakes**

- Splicing the earlier tag first when writing both — the later tag's `start` / `end` then point at the wrong place. Splice the one with the larger `start` first (normally `body`)

**See also:** `applyDocumentAttrs`

---

### `createHeadContext` `function`

```ts
() => HeadContextValue
```

Manual factory for a `HeadContextValue` — only needed when wiring up a custom SSR pipeline that bypasses `renderWithHead`, or when running multiple isolated head contexts in the same process. The value exposes `add` / `remove` / `resolve` / `resolveTitleTemplate` / `resolveHtmlAttrs` / `resolveBodyAttrs` for full programmatic control.

**Example**

```tsx
import { createHeadContext, HeadContext } from '@pyreon/head'

const ctx = createHeadContext()
provide(HeadContext, ctx)
// ... render tree that calls useHead() ...
const tags = ctx.resolve()                 // HeadTag[]
const htmlAttrs = ctx.resolveHtmlAttrs()   // Record<string, string>
const bodyAttrs = ctx.resolveBodyAttrs()   // Record<string, string>
```

**See also:** `HeadProvider` · `renderWithHead`

---

### `ScriptTag` `type`

```ts
interface ScriptTag { src?: string; type?: string; async?: string; defer?: string; crossorigin?: string; integrity?: string; nomodule?: string; referrerpolicy?: string; fetchpriority?: string; nonce?: string; blocking?: string; id?: string; children?: string; key?: string }
```

Standard `<script>` tag attributes passed to `useHead({ script: [...] })`. External scripts (with `src`) default to `defer=''` unless the author explicitly sets `type` (e.g. `module`), `async`, or `defer`. This prevents render-blocking—aligns with Lighthouse / Core Web Vitals best practice. Inline scripts (no `src`) are never touched; `type="module"` and `type="importmap"` skip the defer default per HTML spec (modules defer by spec; importmap executes synchronously). An entry in `useHead()` also takes `data-*` attributes; a constant of its own takes them as `WithDataAttributes<ScriptTag>`.

**Example**

```tsx
// External script auto-gets defer unless author overrides
useHead({
  script: [
    { src: '/app.js' },  // becomes: <script src="/app.js" defer></script>
    { src: '/async.js', async: '' },  // author intent: <script src="/async.js" async></script>
    { src: '/module.js', type: 'module' },  // module defers by spec: <script src="/module.js" type="module"></script>
    { children: 'console.log(1)' },  // inline: <script>console.log(1)</script> (no defer added)
    { key: 'consent', children: 'window.consent = {}' },  // dedupe identity only: no key attribute
  ]
})
```

**Common mistakes**

- Wrapping external scripts in `defer: 'true'` (boolean string) — use `defer: ''` (empty string) or omit it and let the default apply
- Assuming inline scripts get deferred — they don't; defer only applies to external src + no explicit load strategy
- Setting `type="module"` expecting defer to be added — modules are deferred by spec; adding defer is a no-op (and the code skips it)
- Passing `type="text/javascript"` or `type="application/javascript"` then expecting defer — the `type` field blocks the default; use no `type` attr to get the default
- Leaving inline scripts from two components without a `key` — both are keyed `script-0` and the later replaces the earlier; give each its own `key`
- Expecting JSON-LD via `jsonLd` convenience property to be affected by defer logic — `jsonLd` auto-wraps as `type="application/ld+json"`, so defer is never added (type blocks it)

**See also:** `UseHeadInput` · `useHead`

---

## Package-level notes

> **Key deduplication:** Tags with the same key replace each other (innermost wins). An entry's own `key` (on `meta`, `link`, `script`, `style`, `noscript`) wins over the derived one; it is scoped to its tag kind and never written out as an attribute. Derived keys name their tag kind, so a meta named `title` never replaces `<title>`: meta `meta:<name|property|http-equiv|itemprop>` (+ `media`) → index; link `rel + href + hreflang + type + media + sizes` (so `en-US` and `x-default` alternates on one URL, RSS and Atom on one href, and icons in two sizes are all kept) → `rel` → index, and `canonical` by `rel` alone (one per page: a page's replaces its layout's); script `script:<src>` → index; style and noscript index; `jsonLd` and `speculationRules` are one block each per page (for several JSON-LD blocks use keyed `script` entries with `type: 'application/ld+json'`). On the client a same-key script replacement updates the text in place, which a browser does not re-run; a streamed update builds a new element, which runs. An index key is per `useHead` call, so two components' first inline scripts share `script-0` and the later replaces the earlier: give each its own `key` to keep both.

> **Inline script escaping:** Script / style / noscript bodies are not HTML-escaped, but the SSR serializer neutralises them so they cannot break out of the wrapping tag: a JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) has every `<` written as `\u003C`, which still `JSON.parse`s; script code, CSS and noscript get `</script>` / `</style>` / `</noscript>` and `<!--` rewritten. Inline JSON-LD via `jsonLd: {...}` auto-wraps in `<script type="application/ld+json">` and stringifies the value.
