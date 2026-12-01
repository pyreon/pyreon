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
- useHead(&#123; script &#125;) — external scripts default to defer for non-blocking load; ScriptTag carries the full attribute surface (integrity / nomodule / fetchpriority / …)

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
// htmlAttrs / bodyAttrs are Record<string, string> — serialize to attribute strings:
const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)
const attrs = (r: Record<string, string>) =>
  Object.entries(r).map(([k, v]) => ` ${k}="${v}"`).join('')
const page = `<!doctype html><html${attrs(htmlAttrs)}><head>${head}</head><body${attrs(bodyAttrs)}>${html}</body></html>`
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useHead`](#usehead-hook) | hook | Register head tags from any component in the tree. |
| [`HeadProvider`](#headprovider-component) | component | Context provider that collects every `useHead()` call from descendants. |
| [`renderWithHead`](#renderwithhead-function) | function | SSR companion to `HeadProvider`, exported from the `@pyreon/head/ssr` subpath (kept out of the client entry). |
| [`createHeadCollector`](#createheadcollector-function) | function | Collect `useHead()` from a render you drive yourself (`@pyreon/head/ssr`) — `renderToStream`, or any pipeline that is… |
| [`headUpdateScript`](#headupdatescript-function) | function | An inline `<script data-pyreon-head-stream>` (`@pyreon/head/ssr`) that brings the client's live `<head>` and `<html>` /… |
| [`createHeadContext`](#createheadcontext-function) | function | Manual factory for a `HeadContextValue` — only needed when wiring up a custom SSR pipeline that bypasses… |
| [`ScriptTag`](#scripttag-type) | type | Standard `<script>` tag attributes passed to `useHead({ script: [...] })`. |

## API

### `useHead` `hook`

```ts
useHead(input: UseHeadInput | (() => UseHeadInput)): void
```

Register head tags from any component in the tree. Pass a static `UseHeadInput` object for one-shot registration, or a `() => UseHeadInput` thunk for reactive re-registration when signal reads inside the thunk change. Calling `useHead()` outside a `HeadProvider` ancestor (CSR) or `renderWithHead()` invocation (SSR) is a silent no-op — it does not throw.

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
- Calling `useHead()` outside any `HeadProvider` / `renderWithHead()` boundary — silent no-op, the entries simply go nowhere
- Wrapping the input in `computed()` instead of a thunk — pass a plain `() => ({...})` arrow; `useHead` registers its own effect
- Expecting `</script>` inside an inline script body to render verbatim — the SSR escaper rewrites it as `<\/script>` to prevent breaking out of the inline tag
- Treating `speculationRules` as a guaranteed perf win — it is a declarative HINT (like `<link rel=prefetch>`); supported browsers prefetch/prerender at their own discretion, unsupported ones ignore it. It is opt-in and zero-runtime-JS; it does not replace `RouterLink prefetch` (which warms loader data for client-side nav)

**See also:** `HeadProvider` · `renderWithHead`

---

### `HeadProvider` `component`

```ts
(props: HeadProviderProps) => VNodeChild
```

Context provider that collects every `useHead()` call from descendants. Resolves its context as `props.context ?? outer HeadContext in scope ?? a fresh one`, so a `HeadProvider` mounted INSIDE `renderWithHead()` (or inside another `HeadProvider`) transparently inherits the outer registry instead of shadowing it with a write-only one. On the client it also syncs the resolved tags into the live `document.head`. Mount once near the application root for the canonical CSR shape; the inheritance step makes nested mounts and the SSR-wrapped shape work without manual context plumbing.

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

- Mounting two `HeadProvider` instances at SIBLING roots — each owns an independent context, so a `useHead()` deeper in tree A is invisible to tree B (use a shared `context` prop or merge under a common parent provider)
- Forgetting to mount `HeadProvider` (or `renderWithHead`) and expecting `useHead()` to still update `document.head` — silent no-op outside any provider
- Assuming a NESTED `HeadProvider` isolates its subtree by default — it does the opposite, inheriting the outer context. Pass `context={createHeadContext()}` explicitly when you genuinely want isolation

**See also:** `useHead` · `renderWithHead` · `createHeadContext`

---

### `renderWithHead` `function`

```ts
renderWithHead(app: VNode): Promise<{ html: string; head: string; htmlAttrs: Record<string, string>; bodyAttrs: Record<string, string> }>
```

SSR companion to `HeadProvider`, exported from the `@pyreon/head/ssr` subpath (kept out of the client entry). Renders the app to HTML via `renderToString` while collecting every `useHead()` call from the tree, then serializes the resolved tags into a single `head` string. `htmlAttrs` / `bodyAttrs` are returned as `Record<string, string>` objects (e.g. `{ lang: "en" }`) — serialize them into attribute strings yourself. Async components that call `useHead()` in their body work — the renderer awaits suspended subtrees before serialization.

**Example**

```tsx
import { renderWithHead } from '@pyreon/head/ssr'

const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)
// htmlAttrs / bodyAttrs are Record<string, string> — serialize to attribute strings:
const attrs = (r: Record<string, string>) =>
  Object.entries(r).map(([k, v]) => ` ${k}="${v}"`).join('')
const doc = `<!doctype html><html${attrs(htmlAttrs)}><head>${head}</head><body${attrs(bodyAttrs)}>${html}</body></html>`
```

**Common mistakes**

- Importing `renderWithHead` from `@pyreon/head` — it lives in the `@pyreon/head/ssr` subpath so the base entry stays client-safe
- Awaiting `renderWithHead` and then NOT splicing `head` into the `<head>` element — every `useHead()` call quietly disappears
- Interpolating `htmlAttrs` / `bodyAttrs` directly (`<html${htmlAttrs}>`) — they are `Record<string, string>` objects, not strings; interpolating them renders `[object Object]`. Serialize the entries first

**See also:** `useHead` · `HeadProvider`

---

### `createHeadCollector` `function`

```ts
createHeadCollector(options?: { nonce?: string }): { context: HeadContextValue; wrap(app: VNode): VNode; render(): { head: string; htmlAttrs: Record<string, string>; bodyAttrs: Record<string, string> }; version(): number }
```

Collect `useHead()` from a render you drive yourself (`@pyreon/head/ssr`) — `renderToStream`, or any pipeline that is not `renderToString`. Render `wrap(app)`, or `provide(HeadContext, collector.context)` at request scope before the render; then call `render()` whenever you need the serialized head (for a stream: inside `renderToStream`'s `shellPrefix`). `version()` changes on every registration, so a stream can tell whether a resolved Suspense boundary changed the head after the shell left. `renderWithHead` is this plus `renderToString`; `@pyreon/server`'s stream mode uses it.

**Example**

```tsx
import { createHeadCollector } from '@pyreon/head/ssr'
import { renderToStream } from '@pyreon/runtime-server'

const collector = createHeadCollector({ nonce })
const stream = renderToStream(collector.wrap(<App />), {
  shellPrefix: () => shellStart + collector.render().head + shellRest,
})
```

**Common mistakes**

- Rendering `app` instead of `collector.wrap(app)` (and not providing `collector.context`) — every `useHead()` registers nowhere and `render()` returns an empty head
- Reading `render()` before the render reached the components — with a stream, read it in `shellPrefix`, which runs once the shell has rendered

**See also:** `renderWithHead` · `headUpdateScript`

---

### `headUpdateScript` `function`

```ts
headUpdateScript(collected: { head: string; htmlAttrs: Record<string, string>; bodyAttrs: Record<string, string> }, nonce?: string): string
```

An inline `<script data-pyreon-head-stream>` (`@pyreon/head/ssr`) that brings the client's live `<head>` and `<html>` / `<body>` attributes to a collected head: sets the title, replaces or appends each keyed tag (re-creating `<script>` tags so they run), removes keyed tags the head no longer has, and writes the attribute ownership marker — the same keys and markers `syncDom` uses, so hydration adopts what it wrote instead of duplicating it. It removes itself after running. Attribute names go through the head guard (no event handlers). `@pyreon/server` emits it in stream mode after a Suspense boundary that changed the head after the shell left. The nonce, when given, is stamped on the tag. Crawlers that do not run scripts never see its effect.

**Example**

```tsx
import { headUpdateScript } from '@pyreon/head/ssr'

push(boundaryChunk)
if (collector.version() !== sentVersion) push(headUpdateScript(collector.render(), nonce))
```

**See also:** `createHeadCollector`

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
interface ScriptTag { src?: string; type?: string; async?: string; defer?: string; crossorigin?: string; integrity?: string; nomodule?: string; referrerpolicy?: string; fetchpriority?: string; children?: string }
```

Standard `<script>` tag attributes passed to `useHead({ script: [...] })`. External scripts (with `src`) default to `defer=''` unless the author explicitly sets `type` (e.g. `module`), `async`, or `defer`. This prevents render-blocking—aligns with Lighthouse / Core Web Vitals best practice. Inline scripts (no `src`) are never touched; `type="module"` and `type="importmap"` skip the defer default per HTML spec (modules defer by spec; importmap executes synchronously).

**Example**

```tsx
// External script auto-gets defer unless author overrides
useHead({
  script: [
    { src: '/app.js' },  // becomes: <script src="/app.js" defer></script>
    { src: '/async.js', async: '' },  // author intent: <script src="/async.js" async></script>
    { src: '/module.js', type: 'module' },  // module defers by spec: <script src="/module.js" type="module"></script>
    { children: 'console.log(1)' },  // inline: <script>console.log(1)</script> (no defer added)
  ]
})
```

**Common mistakes**

- Wrapping external scripts in `defer: 'true'` (boolean string) — use `defer: ''` (empty string) or omit it and let the default apply
- Assuming inline scripts get deferred — they don't; defer only applies to external src + no explicit load strategy
- Setting `type="module"` expecting defer to be added — modules are deferred by spec; adding defer is a no-op (and the code skips it)
- Passing `type="text/javascript"` or `type="application/javascript"` then expecting defer — the `type` field blocks the default; use no `type` attr to get the default
- Expecting JSON-LD via `jsonLd` convenience property to be affected by defer logic — `jsonLd` auto-wraps as `type="application/ld+json"`, so defer is never added (type blocks it)

**See also:** `UseHeadInput` · `useHead`

---

## Package-level notes

> **Key deduplication:** Tags with the same key replace each other (innermost wins). Meta keys: `name` → `property` → index. Link keys: `href + rel` → `rel` → index. Script keys: `src` → index. Style and noscript are unkeyed and always accumulated.

> **Inline script escaping:** Script / style / noscript bodies are not HTML-escaped, but the SSR serializer neutralises them so they cannot break out of the wrapping tag: a JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) has every `<` written as `\u003C`, which still `JSON.parse`s; script code, CSS and noscript get `</script>` / `</style>` / `</noscript>` and `<!--` rewritten. Inline JSON-LD via `jsonLd: {...}` auto-wraps in `<script type="application/ld+json">` and stringifies the value.
