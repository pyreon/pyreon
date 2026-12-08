---
title: "Islands architecture explained, with a working example"
description: "What islands architecture is, how it differs from full hydration, when it pays off, and a working example with hydration strategies and the traps to avoid."
date: 2026-12-15
slug: islands-architecture-explained
tags: [ssr, webdev, javascript, architecture]
cover: /blog/covers/islands-architecture-explained.png
---

Islands architecture means the server sends the whole page as plain HTML, and only the interactive widgets on it (the "islands") load JavaScript and hydrate, each one on its own and each on its own schedule. Everything else stays static HTML with no client code at all. It fits pages that are mostly content with a few interactive parts: blog posts, docs, marketing pages, product pages. It is the wrong tool for an app where nearly everything on screen is interactive.

This guide explains how islands work, how they compare with full hydration and server components, when to use them, and then builds a working example with Pyreon.

## What is islands architecture?

A classic server-rendered app sends HTML and then hydrates the **entire** page: the browser downloads the code for every component, runs it, and attaches event handlers, including for the header, the footer and every paragraph that will never respond to anything.

Islands flip the default. The page is static. You mark the parts that need to be interactive, and each of those becomes an independent mini-app:

- it is rendered to HTML on the server like everything else, so the content is there on first paint;
- its props are serialized into the HTML next to it;
- in the browser, only its own code is loaded, only when its trigger fires (on load, when idle, when scrolled into view, on first interaction);
- it hydrates as its own root, with no app around it.

## Islands vs full hydration vs server components

| Approach | What ships to the browser | Where the boundary is declared |
| --- | --- | --- |
| Full hydration (classic SSR) | code for the whole component tree | nowhere: everything hydrates |
| Islands | code for the marked widgets only | at each interactive widget |
| React Server Components | code for client components only | at `'use client'` module boundaries |

The family resemblance is real: all of these try to stop shipping code for parts of the page that never change. The differences are in the details. Astro marks islands at the use site with directives such as `client:load`, `client:idle`, `client:visible` and `client:media`. Deno's Fresh treats components in an `islands/` folder as islands. React Server Components keep a server component tree and stream it to the client, which hydrates only the client components inside it.

## When should I use islands?

Use islands when **most of the page is content** and the interactive parts are isolated: a like button, a search box, a comment thread, a sign-up form, an image carousel.

Avoid them when:

- **most of the UI is interactive** (a dashboard, an editor): every widget becomes an island with its own wrapper, and you gain nothing over hydrating the app;
- **a widget needs live state from its parent**: island props cross the network as serialized data, so functions, children and live objects do not survive the trip;
- **the widget never changes**: then it needs no island at all, only HTML.

## A working example with Pyreon

Pyreon's islands live in `@pyreon/server`. You declare one with `island()`, imported from the client-safe `@pyreon/server/client` entry (a `@pyreon/zero` app can also import the same function from `@pyreon/zero`). Never import it from the `@pyreon/server` barrel in client code: that barrel also carries the server handler and its `node:` imports.

First, the interactive component. It is an ordinary component:

```tsx
// src/islands/LikeButton.tsx
import { signal } from '@pyreon/reactivity'

export default function LikeButton(props: { initial: number }) {
  const likes = signal(props.initial)

  return (
    <button type="button" onClick={() => likes.update((n) => n + 1)}>
      ♥ {likes()}
    </button>
  )
}
```

Then a blog post page in a `@pyreon/zero` app that renders two islands inside static content:

```tsx
// src/routes/blog/[slug].tsx
import { island } from '@pyreon/server/client'
import { useLoaderData, type LoaderContext } from '@pyreon/router'
import { getPost, type Post } from '../../lib/posts'

const LikeButton = island(() => import('../../islands/LikeButton'), {
  name: 'LikeButton',
  hydrate: 'visible', // load and hydrate when it scrolls near the viewport
  prefetch: 'idle', // fetch the chunk early, while the browser is idle
})

const Comments = island(() => import('../../islands/Comments'), {
  name: 'Comments',
  hydrate: 'interaction', // first focus, click, pointerenter, touchstart or submit
})

// This page is static HTML plus its islands: no router, no page code in the browser.
export const hydrate = 'islands'

export async function loader(ctx: LoaderContext) {
  return getPost(ctx.params.slug)
}

export default function PostPage() {
  const post = useLoaderData<Post>()

  return (
    <article>
      <h1>{post().title}</h1>
      <p>{post().body}</p>
      <LikeButton initial={post().likes} />
      <Comments postId={post().id} />
    </article>
  )
}
```

`getPost` and the `Post` type are your own data layer. The `<h1>` and the article body arrive as HTML and stay that way. `LikeButton` and `Comments` render on the server too, so their first paint is in the HTML, and each one hydrates when its strategy says so.

The `export const hydrate = 'islands'` line is what makes this an islands-only page. Without it, a zero page is a regular app page that still hydrates, and the islands on it hydrate themselves on mount with no extra wiring. With it, the browser starts nothing but the islands. To keep the app's code off those pages entirely, the client entry loads the routes lazily:

```ts
// src/entry-client.ts
import { startClientLazy } from '@pyreon/zero/client-lazy'
import * as islands from 'virtual:pyreon/islands-registry'

startClientLazy({ routes: () => import('virtual:zero/routes'), islands })
```

The islands registry is generated by `@pyreon/vite-plugin` from your `island()` calls, so there is no hand-written map of names to loaders to keep in sync. To mark a whole section instead of one file, put `export const hydrate = 'islands'` on its `_layout`, or use `routeRules: { '/blog/**': { hydrate: 'islands' } }` in `zero()`.

### Which hydration strategy should I pick?

| Strategy | Hydrates | Use it for |
| --- | --- | --- |
| `'load'` (default) | on page load | above-the-fold controls people use straight away |
| `'idle'` | when the browser is idle | visible but not urgent: share buttons, a typeahead |
| `'visible'` | as it scrolls into view | below the fold: comments, related posts |
| `'interaction'` | on first focus, click, pointerenter, touchstart or submit | things nobody uses until they reach for them: menus, dialogs |
| `'media(...)'` | when a media query matches | a mobile-only menu |
| `'never'` | never: rendered on the server, no client code | server-side content that never changes in the browser |

A click or a form submit that arrives before an `'interaction'` island has hydrated is captured and replayed on the live element once it is ready, so the first click is not lost. It still has to wait for the chunk, which is why `'interaction'` does not suit a button people press the moment the page appears.

## What goes wrong with islands?

**Passing things that cannot be serialized.** Props are encoded into the HTML. Strings, numbers, booleans, arrays and plain objects survive, and Pyreon's codec also restores `Date`, `Map`, `Set`, `RegExp` and `BigInt`. Functions are dropped, `children` are dropped with a dev warning, and a class instance cannot be encoded: the island gets empty props, with a console error naming the class in development. Pass an id and let the island fetch the rest.

**Context that is not there.** On an islands-only page, an island is its own root, so a theme or UI-system provider from the page does not reach it. Pass a provider root that renders only its children: `islandRoot: () => import('./IslandRoot')` in `startClientLazy`, or the `root` option of `hydrateIslandsAuto`.

**Handlers outside an island.** On an islands-only page, a click handler on a plain element never runs, and every link is a full page load because no router is running.

**Islands inside islands.** When the outer island hydrates it replaces its subtree before the inner one loads, so the inner one never hydrates. Flatten them.

**How to recognise these in the browser.** Inspect the `<pyreon-island>` element. A hydrated island carries no `data-island-error`; a broken one says why: `nested`, `no-loader` (the registry has no entry with that name), `invalid-props` or `hydration-failed` (the component threw). An island still waiting for its first interaction shows `data-island-state="awaiting-interaction"`.

`pyreon doctor --only islands-audit` finds duplicate names, nested islands, `'never'` islands in a client registry and islands nothing imports, and `vite dev` runs the same checks once at startup.

## Checklist: is this page a good islands page?

- [ ] Most of the page is content that never changes in the browser.
- [ ] Each interactive part works on its own, with serializable props.
- [ ] Each island has a strategy: `load` above the fold, `visible` plus `prefetch: 'idle'` below it, `interaction` for things people open.
- [ ] Providers an island needs come from an island root.
- [ ] Nothing interactive lives outside an island.
- [ ] No island renders another island.

Islands decide how much of a page hydrates; the render mode decides when its HTML is made. [SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa) covers that choice, and islands-only pages work with all three server modes.

Every strategy, the prop codec and the audit are documented in [Island Architecture](https://pyreon.dev/docs/island-architecture), with the zero integration under [Islands-only pages](https://pyreon.dev/docs/zero#islands-only-pages-export-const-hydrate-islands). Start a project and add your first island: `npm create @pyreon/zero@latest`.
