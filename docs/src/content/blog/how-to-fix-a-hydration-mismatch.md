---
title: "How to find and fix a hydration mismatch"
description: "What a hydration mismatch is, how to read the warning, and the five usual causes (browser-only reads, dates, random ids, bad nesting, data) with a fix each."
date: 2026-12-13
slug: how-to-fix-a-hydration-mismatch
tags: [javascript, ssr, debugging, webdev]
cover: /blog/covers/how-to-fix-a-hydration-mismatch.png
---

A hydration mismatch means the HTML your server sent and the first render in the browser disagree. The fix is always the same rule: **the first client render must produce exactly what the server rendered.** Anything that can differ between the two (the clock, the locale, `window`, `localStorage`, a random number) has to wait until after hydration, or be computed once on the server and handed to the client.

This guide works in any server-rendering framework. It covers how to read the warning, the five usual causes, the fix for each, and how to catch them before a user does. The Pyreon specifics come at each step.

## What does "hydration mismatch" mean?

Server rendering sends finished HTML so the page shows before the JavaScript arrives. When the script loads, the framework walks that HTML and attaches itself to it: event handlers, reactive bindings, component state. That walk is hydration, and it assumes the DOM it finds is the DOM it would have built. (How Pyreon adopts the server's nodes instead of rebuilding them is its own story: [Type before the page hydrates](https://pyreon.dev/blog/hydration-that-adopts-the-server-dom). This guide is about what to do when the two do not match.)

When the two differ, frameworks handle it differently. React reports a recoverable error and renders the affected part again on the client; Vue warns and patches the DOM. In Pyreon, a warning goes to the console in development, and a text difference is corrected in place, and an element the server rendered with a different tag is replaced by a fresh client mount of that subtree. The page ends up correct, but the user saw the server's version first, and anything bound to the replaced nodes is new. A mismatch is a bug, even when the screen looks fine.

## How do I read the warning?

In development, Pyreon prints one line per mismatch:

```text
[Pyreon] Hydration mismatch (text): expected Welcome back, Ada, got Sign in at root > header > p > text
```

Read it in four parts:

- **The type in brackets.** `text` means the same element holds different text. `tag` means a different element sits where the client expected another.
- **`expected`** is what the client rendered.
- **`got`** is what the server's HTML contains.
- **The path** after `at` is where in the tree it happened, from the hydration root down. The last step says which kind of node it was: `> reactive` for a bound value such as `{name()}`, `> text` for text that is computed once.

The path names elements, not source lines, so search your components for the shape it describes: a `<p>` inside a `<header>` that renders either "Sign in" or a greeting. If you run `@pyreon/zero` in `vite dev`, the same report opens as an overlay over the page with the route it happened on.

## The usual causes, and the fix for each

### 1. Reading something only the browser knows

`window`, `localStorage`, `matchMedia`, `navigator.language`, a cookie read through `document.cookie`: the server has none of them, so it renders a fallback and the browser renders the real value. This is the warning above:

```tsx
import { isClient } from '@pyreon/core'

// Mismatch: the server renders "Sign in", the browser renders the greeting.
export function Greeting() {
  const name = isClient ? localStorage.getItem('name') : null
  return <p>{name ? `Welcome back, ${name}` : 'Sign in'}</p>
}
```

The fix is to render the server's value first and switch after hydration. In Pyreon, `onMount` runs only in the browser, after the component is in the DOM, so a signal set there updates only that text node:

```tsx
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function Greeting() {
  const name = signal<string | null>(null) // the same value on the server and the client
  onMount(() => {
    name.set(localStorage.getItem('name'))
  })
  return <p>{name() ? `Welcome back, ${name()}` : 'Sign in'}</p>
}
```

If the value matters for the first paint (a signed-in user's name in the header), read it on the server instead: a cookie read in a server loader (`serverLoader` in the route's `.server.ts` sibling), passed down as data. A plain route `loader` also runs in the browser on client navigations, where there is no request to read a cookie from. Then both sides render the same thing from the start.

The common wrong fix is to silence the warning or render the whole component only on the client. Both hide the symptom: the first keeps a flash of wrong content, the second removes the content from the server HTML, so crawlers and users on a slow connection see nothing there.

### 2. Dates, times and locales

`new Date().toLocaleString()` in a component formats with the server's time zone and locale, then with the visitor's. A UTC server and a visitor in Prague disagree on the hour, and often on the date. The same goes for `toLocaleString()` on numbers with no locale argument.

Fixes, in order of preference: pass an explicit locale and time zone to `Intl` so both sides agree; render a neutral value (an ISO date) on the server and format it in `onMount`; or decide the locale on the server from the URL or a cookie. Do not choose the locale from the browser's list during the render: Pyreon's i18n docs call out exactly this, because the server has no browser list and renders the default.

### 3. Random values and ids

`Math.random()`, `crypto.randomUUID()` and a module-level counter produce different values on each side. Ids are the painful case, because a `<label for>` or `aria-describedby` built from them points at nothing after hydration.

In Pyreon, use `createUniqueId()` from `@pyreon/core`. The server counts per request and the client counts from the start of the page, so as long as components render in the same order on both sides, they produce the same id, and each island gets its own namespace:

```tsx
import { createUniqueId } from '@pyreon/core'

export function EmailField() {
  const id = createUniqueId()
  return (
    <div>
      <label for={id}>Email</label>
      <input id={id} type="email" />
    </div>
  )
}
```

### 4. HTML the browser rewrites

The server sends a string, and the browser's HTML parser does not always build the tree that string describes. A `<div>` inside a `<p>` closes the paragraph early; a link inside a link closes the outer one. The client then expects a structure the DOM does not have, and you get a `tag` mismatch with a path that looks impossible. Fix the markup: no block elements inside `<p>`, no interactive elements inside `<a>` or `<button>`.

### 5. Different data on each side

The server rendered with one response and the client fetched again and got another, or rendered before its data arrived. Load the data once on the server and hand it over with the HTML. In `@pyreon/zero`, a route `loader` does that: its result is serialized into the page, and `useLoaderData()` returns it on the first client render without a second fetch.

## How do I find mismatches before users do?

**Read the console in development.** Warnings are on whenever `NODE_ENV` is not `production`. You can force them on in another build with `enableHydrationWarnings()` from `@pyreon/runtime-dom`.

**Report them from production.** `onHydrationMismatch` receives every mismatch the runtime reports, in development and production, independent of the console toggle:

```ts
import { onHydrationMismatch } from '@pyreon/runtime-dom'

const stop = onHydrationMismatch((ctx) => {
  reportToMonitoring('hydration-mismatch', {
    type: ctx.type,
    expected: String(ctx.expected),
    actual: String(ctx.actual),
    path: ctx.path,
    page: location.pathname,
  })
})
```

`reportToMonitoring` stands for your own error-reporting call, and `stop()` unregisters the handler. Register it before hydration starts. One limit to know: mismatches inside compiled JSX templates are reported in development only, so production telemetry sees the rest.

**Lint for the causes.** `@pyreon/lint` has an isomorphic category aimed at exactly this list: `pyreon/no-locale-dependent-format`, `pyreon/no-timezone-dependent-date`, `pyreon/no-unstable-render-id`, `pyreon/no-env-branch-in-render` and `pyreon/require-stable-iteration-order`, plus `pyreon/no-mismatch-risk` for `Date.now()`, `Math.random()` and `crypto.randomUUID()` inside JSX.

**Test hydration in a real browser.** A DOM emulator in Node is neither the browser's HTML parser nor its event loop, so a hydration test there can pass while a real page load mismatches. Render on the server, load the HTML in a real browser, hydrate, and assert that `onHydrationMismatch` stayed silent.

## Checklist

| Symptom in the warning | Likely cause | Fix |
| --- | --- | --- |
| `text`, a user-specific value vs a fallback | browser-only read during render | render the fallback, set a signal in `onMount`, or read it in a server loader |
| `text`, dates or numbers differ | time zone or locale | explicit locale and time zone, or format after mount |
| `id`-based links broken after load | random or counter ids | `createUniqueId()` |
| `tag`, a path that "cannot exist" | invalid nesting rewritten by the parser | fix the markup |
| `text`, stale vs fresh data | data fetched twice | load once on the server (`loader`) and hydrate it |

## Read more

- [Runtime DOM: hydration mismatch handling and `onHydrationMismatch`](https://pyreon.dev/docs/runtime-dom)
- [SSR-safe hooks: browser-only work in `onMount`](https://pyreon.dev/docs/patterns/ssr-safe-hooks)
- [Loaders and SSR](https://pyreon.dev/docs/ssr) and [the isomorphic lint rules](https://pyreon.dev/docs/lint)
- Which routes need server rendering at all: [SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa)

Try it on a fresh app: `npm create @pyreon/zero@latest`, then add the first `Greeting` above and watch the overlay name the path.
