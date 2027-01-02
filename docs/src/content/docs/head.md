---
title: '@pyreon/head'
description: Declarative document head management for title, meta tags, scripts, styles, and more.
---

`@pyreon/head` provides declarative document `<head>` management for Pyreon applications. Set the page title, meta tags, link tags, scripts, styles, JSON-LD structured data, Speculation Rules (native prefetch/prerender), and HTML/body attributes from any component. Tags are deduplicated by key -- the innermost component wins. Works seamlessly with both client-side rendering (CSR) and server-side rendering (SSR). Supports reactive updates via signal-based getters.

<PackageBadge name="@pyreon/head" href="/docs/head" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/head
```

```bash [bun]
bun add @pyreon/head
```

```bash [pnpm]
pnpm add @pyreon/head
```

```bash [yarn]
yarn add @pyreon/head
```

:::

## Quick Start

### Client-Side Rendering

Below a `RouterProvider`, call `useHead` in any component. Nothing else is needed, and Zero and `startClient()` bring the `RouterProvider`. An app without a router wraps its root in a `HeadProvider`:

```tsx
import { HeadProvider, useHead } from '@pyreon/head'
import { mount } from '@pyreon/runtime-dom'

function App() {
  useHead({
    title: 'My App',
    meta: [{ name: 'description', content: 'A Pyreon application' }],
    htmlAttrs: { lang: 'en' },
  })

  return <div>Hello World</div>
}

mount(
  <HeadProvider>
    <App />
  </HeadProvider>,
  document.getElementById('app')!,
)
```

`HeadProvider` auto-creates an internal head context here -- pass `context={createHeadContext()}` explicitly only when you need to share the registry with code outside the provider's subtree (e.g. a custom SSR pipeline that bypasses `renderWithHead`).

### Server-Side Rendering

For SSR, use `renderWithHead` which automatically creates and injects a head context:

```tsx
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'

const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)

const template = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <!--head-->
  </head>
  <body>
    <div id="app"><!--app--></div>
  </body>
</html>`

// htmlAttrs / bodyAttrs go into the template's own <html> / <body> tags first.
const page = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
  .replace('<!--head-->', () => head)
  .replace('<!--app-->', () => html)
```

`@pyreon/server` and `@pyreon/zero` do this for you: SSR (string mode), SSG, ISR (a cache hit serves what was rendered), islands-only pages, the 404 page and `vite dev` all write the page's `htmlAttrs` / `bodyAttrs` into the template's tags. Streaming mode (`ssr: { mode: 'stream' }`) writes the attributes registered by the shell's first flush point into the shell's tags the same way; later changes are applied by an inline script (see [Streaming SSR](#streaming-ssr)).

## useHead

Register head tags for the current component. Accepts a static object or a reactive getter function.

### Static Input

When you pass a plain object, the tags are registered once on mount and removed on unmount:

```tsx
function AboutPage() {
  useHead({
    title: 'About Us',
    meta: [
      { name: 'description', content: 'Learn more about our company' },
      { property: 'og:title', content: 'About Us' },
      { property: 'og:description', content: 'Learn more about our company' },
    ],
    link: [{ rel: 'canonical', href: 'https://example.com/about' }],
  })

  return <h1>About Us</h1>
}
```

### Reactive Input

Pass a function to make head tags reactive -- they update whenever signals inside the function change:

```tsx
import { signal } from '@pyreon/reactivity'

function ProductPage() {
  const product = signal({ name: 'Widget', price: 9.99 })

  useHead(() => ({
    title: `${product().name} - $${product().price}`,
    meta: [{ name: 'description', content: `Buy ${product().name} for $${product().price}` }],
  }))

  return <h1>{product().name}</h1>
}
```

On the client, the reactive getter is wrapped in an `effect()` that re-evaluates and re-syncs the DOM whenever dependencies change. On the server, it evaluates once synchronously.

<Example file="./examples/head/live-title-and-meta-preview" title="Reactive title + meta — live" />

This example calls `useHead()` for real: when you type a title, the title of this browser tab changes. Reload the page to get the old one back.

### Signature

```ts
function useHead(input: UseHeadInput | (() => UseHeadInput)): void
```

In the browser `useHead` needs a `RouterProvider` or a `HeadProvider` above it. On the server `createHandler()` and `renderWithHead()` collect the tags. Anywhere else, for example in an island on a static page, the call does nothing. It does not throw.

### Islands on a Static Page

An island that sets tags on a page without an app brings a `HeadProvider` of its own:

```tsx
function Newsletter() {
  return (
    <HeadProvider>
      <NewsletterForm /> {/* calls useHead() */}
    </HeadProvider>
  )
}
```

Since 0.62 the island adds, changes and removes only the tags, the attributes of `<html>` and `<body>`, and the class names that it sets itself. Everything else the server wrote for the page stays, also when the island goes. A tag that the page and the island both set belongs to the island: its value shows, and the tag goes with it. If two islands set it, the value of the one that stays is back when the other goes.

### Streaming SSR

With `mode: 'stream'` in `@pyreon/server` (zero: `ssr: { mode: 'stream' }`), a page is sent in parts. `<head>` is in the first part, and the server cannot change it after that. So one rule matters:

**Register the title and the SEO tags before the first `await` and outside `<Suspense>`.** They are then in `<head>`, as in string mode. Crawlers and link previews that run no scripts see only this first part.

**When the first part goes out.** At the first wait of the shell, after its first 4 KB, or at its end, whichever comes first. The shell is everything outside `<Suspense>`. A wait is an async component (also one whose data is already there), a `lazy()` component whose code is still loading, or a promise as a child. The stylesheets and preloads of your template are in this part too.

**An async component before the page,** for example a navigation in the layout, sends `<head>` before the page has set its title. Put that component in `<Suspense>`, or load its data in a loader. Loaders finish before the first part goes out.

**What registers later** arrives in small inline scripts: after the shell, after each `<Suspense>` that is ready, and at the end. A script changes only what is different, and hydration takes its tags over, so no tag appears twice. If you set a CSP nonce, the scripts carry it.

**Two components set the same tag,** such as the title: the later one in the tree wins, as in string mode and in the browser. It does not matter which `<Suspense>` is ready first.

**Fallbacks.** Do not set the title in a `<Suspense>` fallback. What a fallback registers is removed when its content arrives, and it never replaces a tag of the shell. If the content fails or takes too long, the fallback stays, and what the content registered is removed.

**Inline scripts.** Give every inline script in the head a `key`:

```ts
useHead({
  script: [{ key: 'consent', children: 'window.consentDefaults = { ads: false }' }],
})
```

Scripts with different keys are all kept. Without a `key`, the first inline script of every component counts as the same tag, and only the one of the later component in the tree is kept. The other one is then missing, or, if it was already in the first part, both run. A script whose content changes runs once more. A script with a `src` uses the `src` as its key.

**`htmlAttrs` and `bodyAttrs`** that are registered in time are in the `<html>` and `<body>` tags of the first part. Later changes arrive with the inline script, which removes only the class names that `useHead` added.

**Trusted Types.** With `require-trusted-types-for 'script'`, the browser blocks a `<script>` tag that arrives late. Keep inline head scripts in the shell.

## UseHeadInput

The full input interface for `useHead`:

```ts
interface UseHeadInput {
  title?: string
  titleTemplate?: string | ((title: string) => string)
  meta?: MetaTag[] // name, property, content, media, … and key?
  link?: LinkTag[] // rel, href, as, … and key?
  script?: ScriptTag[] // src, type, async, defer, children, … and key?
  style?: StyleTag[] // children, media, nonce, … and key?
  noscript?: NoscriptTag[] // children and key?
  jsonLd?: Record<string, unknown> | Record<string, unknown>[]
  speculationRules?: SpeculationRules
  base?: Record<string, string>
  htmlAttrs?: Record<string, string>
  bodyAttrs?: Record<string, string>
}
```

Each `meta`, `link`, `script` and `style` entry also takes `id` and `data-*`. A `link`, `script` or `style` entry takes `nonce` and `blocking` as well.

## Title

Set the document title:

```tsx
useHead({ title: 'My Page Title' })
```

The title is rendered as a `<title>` tag and also updates `document.title` on the client. Titles are deduplicated by the key `"title"` -- if multiple components set a title, the innermost (last-registered) wins.

When a page with a title leaves and the next one sets none, the tab keeps the last title. Only [`resetScope('user')`](/docs/guides/signing-out) empties it then, because it may name the user who signed out. Set a title in the root layout and every page has one.

### Title Templates

Use `titleTemplate` to apply a consistent suffix or prefix to all page titles. Set it in a layout or root component:

```tsx
// Root layout -- sets the template
function Layout(props) {
  useHead({ titleTemplate: '%s | My App' })
  return <div>{props.children}</div>
}

// Page component -- sets just the title
function AboutPage() {
  useHead({ title: 'About' })
  // Rendered title: "About | My App"
  return <h1>About</h1>
}
```

The `%s` placeholder is replaced with the page title. The `meta.title` of a route is such a title too (since 0.64): `export const meta = { title: 'About' }` gives "About | My App". See [the title of a route](/docs/router#route-metadata).

A page whose title stands alone sets a template of its own:

```tsx
useHead({ title: 'Welcome to My App', titleTemplate: '%s' })
```

### Title Template as a Function

For more control, use a function that receives the raw title and returns the final title:

```tsx
useHead({
  titleTemplate: (title) => {
    if (!title) return 'My App' // no page title set
    return `${title} — My App`
  },
})
```

This is useful for handling edge cases like empty titles or special pages:

```tsx
useHead({
  titleTemplate: (title) => {
    if (title === 'Home') return 'My App' // Home page gets just the app name
    return title ? `${title} | My App` : 'My App'
  },
})
```

The `titleTemplate` uses deduplication -- the innermost component that sets `titleTemplate` wins.

## Meta Tags

Set `<meta>` tags using the `meta` array. Each entry is a record of attribute name to value:

```tsx
useHead({
  meta: [
    { charset: 'UTF-8' },
    { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    { name: 'description', content: 'A detailed page description for SEO' },
    { name: 'author', content: 'Jane Doe' },
    { name: 'robots', content: 'index, follow' },
  ],
})
```

### Open Graph Tags

```tsx
useHead({
  meta: [
    { property: 'og:type', content: 'website' },
    { property: 'og:title', content: 'My Page Title' },
    { property: 'og:description', content: 'A description of the page' },
    { property: 'og:image', content: 'https://example.com/image.jpg' },
    { property: 'og:url', content: 'https://example.com/page' },
    { property: 'og:site_name', content: 'My Site' },
    { property: 'og:locale', content: 'en_US' },
  ],
})
```

### Twitter Card Tags

```tsx
useHead({
  meta: [
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:site', content: '@mysite' },
    { name: 'twitter:creator', content: '@author' },
    { name: 'twitter:title', content: 'My Page Title' },
    { name: 'twitter:description', content: 'A description of the page' },
    { name: 'twitter:image', content: 'https://example.com/image.jpg' },
  ],
})
```

### Meta Tag Deduplication

Meta tags are deduplicated by their `name` or `property` attribute. If multiple components set the same meta tag, the innermost component wins:

```tsx
// Layout (outer)
useHead({
  meta: [{ name: 'description', content: 'Default description' }],
})

// Page (inner -- wins)
useHead({
  meta: [{ name: 'description', content: 'Page-specific description' }],
})
// Result: only "Page-specific description" is rendered
```

## Link Tags

Set `<link>` tags using the `link` array:

```tsx
useHead({
  link: [
    { rel: 'canonical', href: 'https://example.com/page' },
    { rel: 'icon', type: 'image/png', href: '/favicon.png' },
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
  ],
})
```

### Stylesheets

```tsx
useHead({
  link: [
    { rel: 'stylesheet', href: '/styles/main.css' },
    { rel: 'stylesheet', href: '/styles/theme.css' },
  ],
})
```

Multiple stylesheets with different `href` values are kept (they have different deduplication keys):

```tsx
useHead({
  link: [
    { rel: 'stylesheet', href: '/a.css' },
    { rel: 'stylesheet', href: '/b.css' },
  ],
})
// Both <link> tags are rendered
```

### Preconnect and Preload

```tsx
useHead({
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
    { rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/Inter.woff2', crossorigin: '' },
    { rel: 'preload', as: 'image', href: '/hero.webp' },
    { rel: 'dns-prefetch', href: 'https://analytics.example.com' },
  ],
})
```

### Canonical URL

```tsx
useHead({
  link: [{ rel: 'canonical', href: 'https://example.com/page' }],
})
```

### Link Tag Deduplication

Link tags are deduplicated by a combination of `rel` and `href`. Tags with the same `rel` but different `href` values are kept as separate elements.

## Script Tags

Inject `<script>` tags using the `script` array:

### External Scripts

```tsx
useHead({
  script: [
    { src: 'https://cdn.example.com/analytics.js', async: 'true' },
    { src: 'https://cdn.example.com/widget.js', defer: 'true' },
  ],
})
```

Script tags with a `src` attribute are deduplicated by `src` -- if multiple components inject the same script, only one `<script>` element is created.

### Inline Scripts

```tsx
useHead({
  script: [
    { children: "console.log('Hello from inline script')" },
    {
      children: `
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag('js', new Date());
        gtag('config', 'GA_MEASUREMENT_ID');
      `,
    },
  ],
})
```

Script content is not HTML-escaped in SSR output (since it is raw JavaScript). However, closing `</script>` tags within content are escaped to prevent injection.

### Script with Attributes

```tsx
useHead({
  script: [
    {
      src: 'https://cdn.example.com/sdk.js',
      async: 'true',
      crossorigin: 'anonymous',
      'data-api-key': 'abc123',
    },
  ],
})
```

`data-*` attributes go next to the others. A misspelled attribute is a type error. For a tag in a constant of its own, `WithDataAttributes<ScriptTag>` is the type that takes `data-*` as well.

## Style Tags

Inject inline `<style>` tags:

```tsx
useHead({
  style: [
    { children: 'body { margin: 0; font-family: system-ui, sans-serif; }' },
    { children: '.dark { background: #1a1a1a; color: #fff; }' },
  ],
})
```

### Style with Media Query

```tsx
useHead({
  style: [
    {
      children: '@media print { .no-print { display: none; } }',
      media: 'print',
    },
  ],
})
```

## Noscript Tags

Inject `<noscript>` content for users with JavaScript disabled:

```tsx
useHead({
  noscript: [
    { children: '<p>This application requires JavaScript to run.</p>' },
    { children: '<link rel="stylesheet" href="/noscript.css" />' },
  ],
})
```

## JSON-LD Structured Data

The `jsonLd` property provides a convenience for emitting `<script type="application/ld+json">` tags. The value is automatically `JSON.stringify`'d:

```tsx
useHead({
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: 'Widget Pro',
    description: 'The finest widget available',
    image: 'https://example.com/widget.jpg',
    offers: {
      '@type': 'Offer',
      price: '29.99',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  },
})
```

### Organization Schema

```tsx
useHead({
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'My Company',
    url: 'https://example.com',
    logo: 'https://example.com/logo.png',
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: '+1-555-0100',
      contactType: 'customer service',
    },
  },
})
```

### Article Schema

```tsx
function ArticlePage(props) {
  // A getter, so the schema follows `props.article` when it changes.
  useHead(() => ({
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: props.article.title,
      author: {
        '@type': 'Person',
        name: props.article.author,
      },
      datePublished: props.article.publishedAt,
      dateModified: props.article.updatedAt,
      image: props.article.coverImage,
    },
  }))

  return <article>{/* ... */}</article>
}
```

### Breadcrumb Schema

```tsx
useHead({
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.com' },
      { '@type': 'ListItem', position: 2, name: 'Products', item: 'https://example.com/products' },
      { '@type': 'ListItem', position: 3, name: 'Widget Pro' },
    ],
  },
})
```

`jsonLd` is one block per page: it is deduplicated by the key `"jsonld"`, so if several components set it, the innermost wins (pass an array to put several objects in that one block). For separate blocks from different components, use a keyed `script` with the JSON-LD type; each key is its own block, and the JSON is escaped the same way:

```tsx
function OrganizationSchema() {
  useHead({
    script: [
      {
        key: 'ld-organization',
        type: 'application/ld+json',
        children: JSON.stringify({ '@type': 'Organization' /* ... */ }),
      },
    ],
  })
  return null
}

function PageSchema() {
  useHead({
    script: [
      {
        key: 'ld-webpage',
        type: 'application/ld+json',
        children: JSON.stringify({ '@type': 'WebPage' /* ... */ }),
      },
    ],
  })
  return null
}
```

`speculationRules` is likewise one block per page (key `"speculationrules"`).

## Speculation Rules

`speculationRules` is a convenience for the [Speculation Rules API](https://developer.mozilla.org/docs/Web/API/Speculation_Rules_API) — it auto-wraps the object as a `<script type="speculationrules">` tag. Supported browsers **prefetch or fully prerender** the next document(s) in the background, so a real navigation is near-instant. It is opt-in, ships **zero runtime JS**, and is inert (silently ignored) in browsers without support — no polyfill needed.

```tsx
useHead({
  speculationRules: {
    // Fully render these pages in the background, on a moderate trigger.
    prerender: [{ source: 'list', urls: ['/about', '/pricing'], eagerness: 'moderate' }],
    // Or let the browser pick links from the current document by selector.
    prefetch: [
      { source: 'document', where: { selector_matches: 'a[data-prefetch]' }, eagerness: 'conservative' },
    ],
  },
})
```

`eagerness` controls when the browser acts: `'immediate'` / `'eager'` / `'moderate'` (≈ on hover/pointer-down) / `'conservative'` (≈ on pointer-down). `source: 'list'` takes explicit same-origin `urls`; `source: 'document'` takes a `where` predicate (e.g. `{ selector_matches }`, `{ href_matches }`).

> **It is a hint, not a guarantee.** Like `<link rel="prefetch">`, the browser prefetches/prerenders at its own discretion (network conditions, Save-Data, memory). This is **complementary to** `Link`'s `prefetch` prop — that warms a route's _code_ (and the loaders of routes that opted in with `prefetchLoader: true`) for in-app client-side navigation; Speculation Rules warm the _document_ at the platform level for full navigations. A speculatively fetched document is a credentialed request: a server-rendered page runs its middleware, guards and loaders for it. List only URLs that are safe to fetch for a visitor who may never open them (static pages, pages without side effects), never a blanket rule over server routes. Like JSON-LD, the tag is deduplicated by a single key (`"speculationrules"`) — the innermost component wins; emit one rule set per page.

The script body is JSON and is automatically escaped against `</script>` breakout, so user-derived URLs are safe to include.

## Base Tag

Set the `<base>` tag for relative URL resolution:

```tsx
useHead({
  base: { href: 'https://example.com/' },
})
```

The base tag is deduplicated by the key `"base"`.

## HTML and Body Attributes

Set attributes on the `<html>` and `<body>` elements:

```tsx
useHead({
  htmlAttrs: { lang: 'en', dir: 'ltr' },
  bodyAttrs: { class: 'dark-mode' },
})
```

### Dynamic HTML Attributes

Combine with reactive input for dynamic attributes:

```tsx
import { signal } from '@pyreon/reactivity'

function App() {
  const theme = signal<'light' | 'dark'>('light')

  useHead(() => ({
    htmlAttrs: { lang: 'en' },
    bodyAttrs: {
      class: theme() === 'dark' ? 'dark-mode' : 'light-mode',
      'data-theme': theme(),
    },
  }))

  return (
    <button onClick={() => theme.update((t) => (t === 'light' ? 'dark' : 'light'))}>
      Toggle Theme
    </button>
  )
}
```

### RTL Support

```tsx
useHead(() => ({
  htmlAttrs: {
    lang: locale(),
    dir: ['ar', 'he', 'fa'].includes(locale()) ? 'rtl' : 'ltr',
  },
}))
```

### Attribute Merging

When multiple components set `htmlAttrs` or `bodyAttrs`, the attributes are merged. Later entries override earlier ones for the same attribute name:

```tsx
// Layout
useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })

// Page (overrides dir but keeps lang)
useHead({ htmlAttrs: { dir: 'rtl' } })
// Result: <html lang="en" dir="rtl">
```

On the client, attributes managed by Pyreon are tracked with a `data-pyreon-head-attrs` attribute. When a component unmounts and removes its attributes, previously managed attributes that are no longer needed are cleaned up. A client navigation between routes in different languages therefore updates `<html lang>`.

**Against the document template**, the page's value wins per attribute, and `class` is merged: the template's classes stay and the page's are added. A theme class on `<html>` survives `htmlAttrs: { class }`. The server and the client apply the same rule. Pyreon removes only the class tokens it added (the server records them in `data-pyreon-head-class` and the names it set in `data-pyreon-head-attrs`, and the client continues from there), so a class token head did not add (one in the template, or one your app toggles on `<html>` at runtime before head asks for it) is never removed by head. A token head added first is head's: if your app also toggles that same token, head removes it when the page that asked for it goes away. A template class and an overriding head class are both kept: template `class="light"` with `htmlAttrs: { class: 'dark' }` gives `class="light dark"`. Remove the class from the template if the page should decide it. Up to 0.55 the client replaced the whole `class` instead, and the server did not write the attributes at all: see [Upgrading from 0.55 to 0.56](/docs/upgrading-to-v1#usehead-attributes-reach-the-served-html-class-merges).

Values follow the element renderer's rule: `null`, `undefined` and `false` mean no attribute, `true` is a bare attribute, anything else is converted with `String()`. Values are escaped, and names go through the same guard as head tags, so an event-handler attribute or a malformed name is dropped. Only the document's real `<html>` / `<body>` start tags are rewritten; a tag inside a comment, `<script>`, `<style>`, `<textarea>`, `<title>` or `<template>` is skipped. Attribute names are case-insensitive: `Class` and `LANG` are `class` and `lang`, on the server and the client.

**Under ISR**, the attributes are part of the cached HTML: every visitor gets the attributes of the render that filled the cache. Do not derive them from per-request data (`lang` from `Accept-Language`, a theme from a cookie) on an ISR route; give each locale its own URL instead.

## Tag Deduplication and Priority

Tags are deduplicated by their `key`. When multiple components register a tag with the same key, the innermost (last-added) component wins.

### Key Generation Rules

| Tag Type   | Key (without an explicit `key`)                                      | Example                            |
| ---------- | -------------------------------------------------------------------- | ---------------------------------- |
| `title`    | `"title"`                                                            | Always `"title"`                   |
| `meta`     | `name`, `property`, `http-equiv` or `itemprop` (plus `media`), else its position in the call | `"meta:description"`, `"meta:og:title"`, `"meta:refresh"` |
| `link`     | `rel` + `href` + `hreflang` + `type` + `media` + `sizes`; `canonical` by `rel` alone; without `href`, `rel`, else its position | `"link\|alternate\|https://example.com/\|x-default\|\|\|"`, `"link-canonical"` |
| `script`   | `src`, else its position                                             | `"script:https://cdn.example.com/sdk.js"`, `"script-0"` |
| `style`    | its position                                                         | `"style-0"`, `"style-1"`           |
| `noscript` | its position                                                         | `"noscript-0"`                     |
| `jsonLd`   | `"jsonld"`                                                           | Always `"jsonld"`                  |
| `speculationRules` | `"speculationrules"`                                         | Always `"speculationrules"`        |
| `base`     | `"base"`                                                             | Always `"base"`                    |

Two links are one tag only when every attribute that gives them a distinct meaning is equal: `rel`, `href`, and `hreflang`, `type`, `media` and `sizes` when set. So the `en-US` and `x-default` alternates of a multilingual page keep both tags when they share a URL, as do an RSS and an Atom feed on one href, or an icon in two sizes. A page still replaces its layout's link when they are the same link (a different `title` or `crossorigin` does not make a new one). `canonical` is one per page whatever its `href`: a page's canonical replaces its layout's. Before 0.58, links were keyed by `rel` + `href` only (the `en-US` alternate was lost when `x-default` had the same URL) and a layout's and a page's canonicals with different hrefs were both written.

A meta without `name` or `property` is keyed by the header or item it declares (`http-equiv`, `itemprop`). Before 0.58 it was keyed by its position, so a layout's `charset` and a page's first `http-equiv` were one tag. A `charset` meta is still keyed by its position.

Every derived key names its tag kind, so a meta named `title` or `base` never replaces the `<title>` or `<base>` tag.

A position key is per `useHead` call, so the first inline script of two different components is `script-0` in both, and the later one in the tree replaces the earlier. To keep both, give each its own `key`. `meta`, `link`, `script`, `style` and `noscript` entries accept `key?: string`; it replaces the derived key, is scoped to its tag kind (a script and a style may share one), and is never written out as an attribute:

```tsx
function ConsentDefaults() {
  useHead({ script: [{ key: 'consent-defaults', children: 'window.consent = { ads: false }' }] })
  return null
}

function Analytics() {
  // Kept alongside the consent script: different key.
  useHead({ script: [{ key: 'analytics', children: 'window.dataLayer = []' }] })
  return null
}
```

When a later entry replaces a script under the same key, the two renderers differ. In a streamed response the update builds a new `<script>`, so the browser runs the new code. On the client (`HeadProvider`, a navigation, a reactive `useHead`), the existing element's text is updated in place, and a browser never re-runs a script whose text changes. So give a script that must run again a new key, or put the work in the app rather than in head.

### Deduplication Example

```tsx
// Parent layout
function Layout(props) {
  useHead({
    title: 'My App',
    meta: [{ name: 'description', content: 'Default description' }],
  })
  return <div>{props.children}</div>
}

// Child page (innermost wins)
function ProductPage() {
  useHead({
    title: 'Widget Pro',
    meta: [{ name: 'description', content: 'Buy Widget Pro' }],
  })
  return <h1>Widget Pro</h1>
}

// Result:
// <title>Widget Pro</title>
// <meta name="description" content="Buy Widget Pro" />
```

Tags without keys (auto-generated indices) are not deduplicated and are always appended.

## Reactive Head Updates

When using the reactive getter form of `useHead`, the DOM is updated automatically whenever signal dependencies change:

```tsx
import { signal } from '@pyreon/reactivity'

function NotificationBadge() {
  const unreadCount = signal(0)

  useHead(() => ({
    title: unreadCount() > 0 ? `(${unreadCount()}) My App` : 'My App',
  }))

  return (
    <div>
      <span>Unread: {unreadCount()}</span>
      <button onClick={() => unreadCount.update((n) => n + 1)}>New Message</button>
    </div>
  )
}
```

The DOM sync is incremental -- existing elements are matched by key, attributes are patched in place, new elements are added, and stale ones are removed:

```tsx
const description = signal('initial description')

function Page() {
  useHead(() => ({
    meta: [{ name: 'description', content: description() }],
  }))
  return <div />
}

// After mount: <meta name="description" content="initial description" />
description.set('updated description')
// Same DOM element is reused, only content attribute is patched
```

## HeadProvider

The `HeadProvider` component provides a head context to all descendant components. An app without a router needs it: `useHead()` does nothing there otherwise. Below a `RouterProvider` it is optional.

```tsx
import { HeadProvider } from '@pyreon/head'

function Root() {
  return (
    <HeadProvider>
      <App />
    </HeadProvider>
  )
}
```

`provideHead(context?)` does the same from the body of a component and returns the context it uses.

### HeadProviderProps

```ts
interface HeadProviderProps {
  context?: HeadContextValue
  children?: VNodeChild
}
```

`HeadProvider` pushes the context frame synchronously during its setup phase, so all descendants -- even those that mount synchronously -- can read the `HeadContext`.

### Context resolution

`HeadProvider` resolves its context in this order, first non-null wins:

1. **`props.context`** -- explicit context. Use this when you need an isolated registry (iframe / micro-frontend boundary) or when manually wiring a custom SSR pipeline.
2. **An outer `HeadContext` already in scope** -- inherited transparently. This is what makes a `HeadProvider` mounted INSIDE `renderWithHead()` (or inside another `HeadProvider`) compose without manual context plumbing. The framework-level [`@pyreon/zero`](/docs/zero) SSG/SSR pipeline relies on this -- its `createApp` mounts `<HeadProvider>` unconditionally, and the outer ctx that `renderWithHead` pushes is inherited. So is the head that a `useHead()` call above the provider has made.
3. **A freshly-created context** -- root-level fallback for pure CSR. Below a router it is the head of the whole app: a `useHead()` outside of the provider finds it too.

```tsx
// CSR root — auto-creates a fresh context:
<HeadProvider>
  <App />
</HeadProvider>

// SSR — composes with renderWithHead out of the box:
const { html, head } = await renderWithHead(
  <HeadProvider><App /></HeadProvider>
)

// Explicit isolation (e.g. micro-frontend) — opt out of inheritance:
<HeadProvider context={createHeadContext()}>
  <App />
</HeadProvider>
```

:::warning{title="Nested providers inherit, not isolate"}
A `HeadProvider` nested inside another one (or inside `renderWithHead`) **inherits** the outer context by default -- both providers write into the same registry. If you genuinely want isolation, pass `context={createHeadContext()}` explicitly.
:::

### Several Heads in One Document

A provider with a context of its own has a head of its own, and so has a second app on the page. The document shows all heads together:

- A tag stays as long as the head that sets it.
- If two heads set the same tag, title or attribute, the value of the later head is written. The later head is the one whose first `useHead()` ran later, so a dialog wins over the page that opened it. It keeps its place when one page of its app replaces another. When two apps on one page both set a title, the one that started later has the tab, also when the other one goes to another page.
- When a head goes, its tags go with it, and the value of the older `useHead()` is back. A value that only `index.html` had is not.
- Class names on `<html>` and `<body>` add up.

On the server the result has only the tags of the context that `renderWithHead()` or the handler made. Tags in a context of its own appear in the browser.

Since 0.63 the value of the older `useHead()` is back. Before, a tag that both heads had set was gone with the later head, and the title of the later head stayed.

Something else can change the page as well: a theme switcher swaps a class name on `<html>`, a browser translates the page. Since 0.63 such a change stays until `useHead()` has another value for it, also when another head opens or closes.

## createHeadContext

Create a head context that stores and deduplicates all registered head tags:

```ts
import { createHeadContext } from '@pyreon/head'

const ctx = createHeadContext()
```

### HeadContextValue API

The context object exposes methods for managing head entries:

```ts
interface HeadContextValue {
  /** Add or update an entry identified by a unique symbol */
  add(id: symbol, entry: HeadEntry): void
  /** Remove an entry by its symbol */
  remove(id: symbol): void
  /** Resolve all deduplicated tags (last-added per key wins) */
  resolve(): HeadTag[]
  /** Get the merged titleTemplate */
  resolveTitleTemplate(): string | ((title: string) => string) | undefined
  /** Get merged htmlAttrs */
  resolveHtmlAttrs(): Record<string, string>
  /** Get merged bodyAttrs */
  resolveBodyAttrs(): Record<string, string>
}
```

You typically do not interact with `HeadContextValue` directly -- it is used internally by `useHead`, `HeadProvider`, and `renderWithHead`.

### HeadEntry

```ts
interface HeadEntry {
  tags: HeadTag[]
  titleTemplate?: string | ((title: string) => string)
  htmlAttrs?: Record<string, string>
  bodyAttrs?: Record<string, string>
}
```

### HeadTag

```ts
interface HeadTag {
  tag: 'title' | 'meta' | 'link' | 'script' | 'style' | 'base' | 'noscript'
  key?: string
  props?: Record<string, string>
  children?: string
}
```

## SSR: renderWithHead

`renderWithHead` renders a Pyreon app to HTML and extracts all head tags into a serialized string. It lives on the `@pyreon/head/ssr` subpath (the main entry stays client-safe):

```tsx
import { renderWithHead } from '@pyreon/head/ssr'

const result = await renderWithHead(<App />)
```

`renderWithHead(app, options?)` accepts one option, `nonce`: a per-request CSP nonce stamped onto every inline `<script>`/`<style>` tag the head emits (a tag that already carries its own `nonce` keeps it). Omit it for SSG or when no CSP is in use.

```tsx
const { html, head } = await renderWithHead(<App />, { nonce })
```

`serializeHead(tags, titleTemplate?, nonce?)` (also on `@pyreon/head/ssr`) is the string-producing half on its own, for pipelines that resolve the head separately from the app render:

```ts
import { createHeadContext } from '@pyreon/head'
import { serializeHead } from '@pyreon/head/ssr'

const ctx = createHeadContext()
// ...render with ctx provided...
const head = serializeHead(ctx.resolve(), ctx.resolveTitleTemplate())
```

### RenderWithHeadResult

```ts
interface RenderWithHeadResult {
  /** The rendered HTML body content */
  html: string
  /** Serialized head tags (ready to inject into <head>) */
  head: string
  /** Attributes to set on the <html> element */
  htmlAttrs: Record<string, string>
  /** Attributes to set on the <body> element */
  bodyAttrs: Record<string, string>
}
```

### SSR Template Example

`applyDocumentAttrs` writes the collected attributes into the `<html>` and `<body>` tags of your template and merges them with the ones already there:

```tsx
import type { ComponentFn } from '@pyreon/core'
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'

const template = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <!--head-->
  </head>
  <body>
    <div id="app"><!--app--></div>
    <script type="module" src="/client.js"></script>
  </body>
</html>`

export async function renderPage(App: ComponentFn): Promise<string> {
  const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)

  return applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
    .replace('<!--head-->', () => head)
    .replace('<!--app-->', () => html)
}
```

### SSR Behavior

On the server:

- `useHead` with a static object registers tags synchronously during render
- `useHead` with a reactive getter evaluates the getter once, while the page renders
- `renderWithHead` works with async components -- it awaits `renderToString` before resolving tags
- The `head` string contains properly serialized HTML with escaped entities
- Script and style content is not HTML-escaped (it is raw), but closing tags like `</script>` within content are escaped to prevent injection
- Void tags (`meta`, `link`, `base`) are self-closing (`<meta ... />`)
- The `titleTemplate` is applied to the resolved title in the serialized output

### HTML Escaping in SSR

Title text and meta content are HTML-escaped (`&`, `<`, `>`, `"`):

```tsx
useHead({ title: 'A & B <script>' })
// SSR output: <title>A &amp; B &lt;script&gt;</title>
```

Script and style content is NOT escaped (it is raw JavaScript/CSS), but closing tags are escaped:

```tsx
useHead({ script: [{ children: 'var x = 1 < 2 && 3 > 1' }] })
// SSR output: <script>var x = 1 < 2 && 3 > 1</script>
```

## DOM Synchronization

In CSR mode, `useHead` automatically syncs changes to the real DOM `<head>`. The sync is incremental:

1. Existing elements are matched by their `data-pyreon-head` attribute (which stores the tag key)
2. Matched elements have their attributes patched in place (added, removed, or updated)
3. Matched elements have their text content updated if changed
4. New elements are created and appended to `<head>`
5. Stale elements (no longer in the resolved tag set) are removed

All Pyreon-managed head elements carry a `data-pyreon-head` attribute. This ensures that Pyreon never interferes with elements it did not create.

The SSR serializer (`renderWithHead` / `serializeHead`) writes the same attribute on every keyed tag it renders (`<meta name="description" content="…" data-pyreon-head="description" />`). On hydration the client finds those tags by their key and patches them in place, so a server-rendered page keeps exactly one copy of each tag instead of gaining a client-side duplicate.

**A part whose code still loads** keeps its tags (since 0.62). While the code of a `lazy()` component or an async component is on its way, its HTML from the server stays on the page, and so do its stylesheets and its other tags, and what it set on `<html>` and `<body>`. A tag that nobody asks for is removed when no part of the page waits any more: they are all there, have failed or have left the page. If the page around the part sets the same tag, such as the title, the value of the page shows until the part is there.

When a component unmounts, its registered tags are removed from the context and the DOM is re-synced, cleaning up any elements that are no longer needed.

## Integration with Router

Combine `@pyreon/head` with `@pyreon/router` for per-page meta tags:

```tsx
import { useHead } from '@pyreon/head'
import { useRoute } from '@pyreon/router'

function BlogPost() {
  const route = useRoute()

  useHead(() => {
    const slug = route().params.slug
    const post = getPostBySlug(slug)

    return {
      title: post?.title ?? 'Loading...',
      meta: [
        { name: 'description', content: post?.excerpt ?? '' },
        { property: 'og:title', content: post?.title ?? '' },
        { property: 'og:description', content: post?.excerpt ?? '' },
        { property: 'og:image', content: post?.coverImage ?? '' },
        { property: 'og:type', content: 'article' },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
      link: [{ rel: 'canonical', href: `https://example.com/blog/${slug}` }],
    }
  })

  return <article>{/* ... */}</article>
}
```

## Full Application Example

### A Layout with Shared Tags

The layout sets the tags that every page has. Each page adds its own, and its `title` goes into the `titleTemplate` of the layout:

```tsx title="src/main.tsx"
import type { VNodeChild } from '@pyreon/core'
import { HeadProvider, useHead } from '@pyreon/head'
import { mount } from '@pyreon/runtime-dom'

function RootLayout(props: { children: VNodeChild }) {
  useHead({
    titleTemplate: '%s | Acme',
    meta: [
      { charset: 'UTF-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#4f46e5' },
      { property: 'og:site_name', content: 'Acme' },
    ],
    link: [
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    ],
    htmlAttrs: { lang: 'en' },
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Acme',
      url: 'https://app.example.com',
    },
  })

  return <div class="layout">{props.children}</div>
}

function PricingPage() {
  const description = 'Simple, clear prices for teams of every size.'

  useHead({
    title: 'Pricing', // shown as "Pricing | Acme"
    meta: [
      { name: 'description', content: description },
      { property: 'og:title', content: 'Pricing' },
      { property: 'og:description', content: description },
    ],
    link: [{ rel: 'canonical', href: 'https://app.example.com/pricing' }],
  })

  return (
    <main>
      <h1>Pricing</h1>
    </main>
  )
}

mount(
  <HeadProvider>
    <RootLayout>
      <PricingPage />
    </RootLayout>
  </HeadProvider>,
  document.getElementById('app')!,
)
```

### A Title That Follows a Signal

Pass a function to `useHead`, and the tags follow the signals that it reads:

```tsx
import { onMount } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'

export function Dashboard() {
  const unread = signal(0)

  useHead(() => ({
    title: unread() > 0 ? `(${unread()}) Dashboard` : 'Dashboard',
  }))

  onMount(() => {
    const messages = new EventSource('/api/messages')
    messages.onmessage = () => unread.update((n) => n + 1)
    return () => messages.close()
  })

  return (
    <main>
      <h1>Dashboard</h1>
      <p>Unread messages: {unread()}</p>
    </main>
  )
}
```

## Exports Summary

| Export              | Type      | Description                                  |
| ------------------- | --------- | -------------------------------------------- |
| `useHead`           | Function  | Register head tags from a component          |
| `HeadProvider`      | Component | Provide head context to component tree (CSR) |
| `provideHead`       | Function  | The same from a component's body            |
| `createHeadContext` | Function  | Create a head context store                  |
| `HeadContext`       | Context   | The Pyreon context object (for advanced use) |
| `renderWithHead`    | Function  | SSR: render app with head extraction (`@pyreon/head/ssr`) |
| `serializeHead`     | Function  | SSR: serialize resolved tags to a `<head>` fragment (`@pyreon/head/ssr`) |

## Type Exports

| Type                   | Description                             |
| ---------------------- | --------------------------------------- |
| `UseHeadInput`         | Input object for `useHead`              |
| `HeadTag`              | A single head tag definition            |
| `HeadEntry`            | An entry containing tags and attributes |
| `HeadContextValue`     | The context value interface             |
| `HeadProviderProps`    | Props for `HeadProvider`                |
| `RenderWithHeadResult` | Return type of `renderWithHead` (`@pyreon/head/ssr`) |
| `RenderWithHeadOptions` | Options for `renderWithHead` (`{ nonce? }`) (`@pyreon/head/ssr`) |
| `MetaTag` / `LinkTag` / `ScriptTag` / `StyleTag` / `BaseTag` | Tag shapes accepted by `useHead` |
| `WithDataAttributes<Tag>` | One of these shapes that also takes `data-*`, for a tag in a constant of its own |
| `SpeculationRules` / `SpeculationRule` / `SpeculationEagerness` | Speculation Rules input types |

## Script Tags & Defer Default

Pyreon's `useHead()` automatically optimizes `<script>` tags for non-blocking page load. External scripts (those with a `src` attribute) default to `defer` unless you explicitly choose a different load strategy.

### Defer by Default: Modern Web Performance

By default, any external script without an explicit load strategy gets `defer`:

```tsx
useHead({
  script: [
    { src: 'https://cdn.example.com/app.js' },
  ],
})
// Renders: <script src="https://cdn.example.com/app.js" defer></script>
```

This aligns with [Lighthouse "Eliminate render-blocking resources"](https://developers.google.com/web/tools/lighthouse) and [Core Web Vitals](https://web.dev/vitals/) — render-blocking scripts harm page load performance and SEO. By deferring by default, Pyreon follows modern best practice: the script fetches in parallel with HTML parsing and executes after the document is ready.

### When the Default is Applied

The defer default is added **only when ALL of these are true:**

1. The script has a `src` attribute (external)
2. No `type` is set (or would default to empty, not a special type)
3. No `async` is set
4. No `defer` is already set

```tsx
useHead({
  script: [
    { src: '/app.js' },  // ✓ Defer applied: <script src="/app.js" defer></script>
    { src: '/app.js', async: '' },  // ✗ Defer NOT applied; author chose async
    { src: '/app.js', defer: '' },  // ✗ Defer NOT applied; already set
    { src: '/app.js', type: 'module' },  // ✗ Defer NOT applied; modules defer by spec
    { src: '/app.js', type: 'importmap' },  // ✗ Defer NOT applied; importmap must run synchronously
  ],
})
```

### Inline Scripts (No `src`)

Inline scripts are **never** modified — they are explicitly synchronous by design:

```tsx
useHead({
  script: [
    { children: 'console.log("runs immediately")' },
  ],
})
// Renders: <script>console.log("runs immediately")</script>  (no defer added)
```

Inline scripts execute synchronously during parsing. If you need async behavior with inline content, use the `async: ''` attribute on an external script file or restructure your code.

### Module Scripts (`type="module"`)

Module scripts are **never** given an explicit `defer` attribute because modules defer by the HTML spec:

```tsx
useHead({
  script: [
    { src: '/app.mjs', type: 'module' },
  ],
})
// Renders: <script src="/app.mjs" type="module"></script>
// (defer is implicit per spec, no need to add it)
```

Module scripts also:
- Parse and execute in document order
- Support `import` / `export` syntax
- Are exempt from `<script>` tag injection and inline `eval()` restrictions under strict CSP

### Import Maps

Import maps **must** execute synchronously and are never deferred, even when they have a `src`:

```tsx
useHead({
  script: [
    { src: '/import-map.json', type: 'importmap' },
  ],
})
// Renders: <script src="/import-map.json" type="importmap"></script>
// (No defer; importmap must run before any module executes)
```

### Async Scripts

Set `async: ''` to load and execute the script as soon as it downloads (parallel to parsing, non-blocking):

```tsx
useHead({
  script: [
    { src: 'https://cdn.example.com/analytics.js', async: '' },
  ],
})
// Renders: <script src="https://cdn.example.com/analytics.js" async></script>
```

The `async` attribute is suitable for independent scripts (analytics, ads) that don't depend on the DOM or other scripts.

### Opting Out: Explicit Author Intent

If you need a render-blocking script (e.g., a critical polyfill), explicitly set `type` or `async` to override the default:

```tsx
// Override by setting type
useHead({
  script: [
    { src: '/critical-polyfill.js', type: '' },  // Explicit empty type disables defer default
  ],
})
// Renders: <script src="/critical-polyfill.js"></script>
// (Blocks parsing; use sparingly and only for critical content)
```

Or use a custom wrapper if you need this pattern frequently:

```tsx
function criticalScript(src: string) {
  return { src, type: '' }  // type: '' blocks the defer default
}

useHead({
  script: [criticalScript('/critical.js')],
})
```

### JSON-LD Structured Data

The `jsonLd` convenience property is unaffected by the defer default — it emits `type="application/ld+json"`, which is not executable JavaScript:

```tsx
useHead({
  jsonLd: {
    '@type': 'Article',
    headline: 'My Post',
  },
})
// Renders: <script type="application/ld+json">{"@type":"Article",...}</script>
// (No defer, because type is set)
```

### Recap: Script Attributes for `useHead`

| Attribute | Type | Purpose |
| --- | --- | --- |
| `src` | string | External script URL |
| `type` | string | MIME type or module type (e.g. `"module"`, `"importmap"`, `"application/ld+json"`) |
| `async` | string | Load asynchronously (blocks on download, not parsing) |
| `defer` | string | Defer execution until document is parsed |
| `crossorigin` | string | CORS mode (`"anonymous"`, `"use-credentials"`) |
| `integrity` | string | Subresource Integrity (SRI) hash |
| `nomodule` | string | Exclude from module-supporting browsers |
| `referrerpolicy` | string | Referrer policy for the fetch |
| `fetchpriority` | string | Fetch priority hint (`"high"`, `"low"`, `"auto"`) |
| `children` | string | Inline script content (mutually exclusive with `src`) |

### Real-World Example

```tsx
function App() {
  useHead({
    script: [
      // Defer applied automatically — analytics can wait
      { src: 'https://cdn.example.com/analytics.js' },
      
      // Async — ad server, independent of page
      { src: 'https://ads.example.com/ads.js', async: '' },
      
      // Module — modern browser feature detection, defers by spec
      { src: '/feature-detect.mjs', type: 'module' },
      
      // Inline — critical config (if truly needed, keep small)
      { children: 'window.config = { apiUrl: "/api" };' },
    ],
  })

  return <div>My App</div>
}
```