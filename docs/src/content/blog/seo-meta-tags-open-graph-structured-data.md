---
title: "SEO meta tags, Open Graph and JSON-LD in a server-rendered app"
description: "Which head tags search engines and link previews read, why they must be in the server HTML, and how to set title, canonical, Open Graph and JSON-LD per page."
date: 2026-12-25
slug: seo-meta-tags-open-graph-structured-data
tags: [seo, ssr, javascript, webdev]
cover: /blog/covers/seo-meta-tags-open-graph-structured-data.png
---

Every public page needs five things in the HTML the server sends: a unique `<title>`, a `<meta name="description">`, a `<link rel="canonical">`, Open Graph tags for link previews, and, where it applies, a JSON-LD block describing what the page is. They must be in the **server-rendered HTML**, not added later by JavaScript, because most link-preview bots read only the first response and never run your scripts.

This guide lists what each tag does, the mistakes that make them wrong or missing, and how to set them per page in a component framework. The examples use Pyreon's `useHead`; the rules apply to any framework with a head manager.

## Which tags do search engines and link previews read?

| Tag | Read by | What it does |
| --- | --- | --- |
| `<title>` | search results, browser tabs | the clickable headline in results |
| `<meta name="description">` | search results | the snippet under the title, when the engine uses it |
| `<link rel="canonical">` | search engines | the one URL that should rank for this content |
| `<meta name="robots">` | search engines | `noindex` keeps a page out of the index |
| `og:title`, `og:description`, `og:image`, `og:url`, `og:type` | Facebook, LinkedIn, Slack, Mastodon and most previewers | the card shown when someone shares the link |
| `twitter:card` | X | the card layout; X falls back to the `og:` tags for the rest |
| `<script type="application/ld+json">` | search engines | structured data: article, product, breadcrumb, organization |
| `<html lang>` | search engines, screen readers | the page's language |

Two rules hold across all of them. `og:image` and `og:url` should be absolute URLs, with scheme and host, because the previewer fetches them from its own servers. And the description, Open Graph text and JSON-LD should describe what is visible on the page: structured data that says something the page does not show is a reason for a search engine to ignore it.

## Why must meta tags be in the server HTML?

A single-page app that sets its title in JavaScript works in the browser tab and fails everywhere else. Google renders JavaScript, but in a second pass, later. Most link-preview bots do not render it at all: they download the HTML, read the `<head>`, and build the card from that. If the tags arrive with your bundle, the card shows your app's default title on every shared link.

So the head has to be computed during server rendering, from the same data the page renders. That is what SSR, SSG and ISR give you, and why the choice of render mode matters for public pages ([SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa)).

## How do I set the title and meta tags per page?

A head manager lets any component register tags, and resolves conflicts so the most specific page wins. In Pyreon that is `useHead` from `@pyreon/head`. `@pyreon/zero` wraps every app in the provider it needs, so a route component can call it directly.

Start with site-wide defaults in the root layout:

```tsx
// src/routes/_layout.tsx
import { useHead } from '@pyreon/head'
import { RouterView } from '@pyreon/router'

export function layout() {
  useHead({
    titleTemplate: '%s | Example Shop',
    meta: [
      { name: 'description', content: 'Hand-made ceramics, shipped worldwide.' },
      { property: 'og:site_name', content: 'Example Shop' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  })
  return (
    <div class="app">
      <RouterView />
    </div>
  )
}
```

Then let each page override what is specific to it. `useHead` accepts a function as well as an object, and the function form re-runs when the signals it reads change, so the head follows the page's data:

```tsx
// src/routes/blog/[slug].tsx
import { useHead } from '@pyreon/head'
import { useLoaderData } from '@pyreon/router'
import type { LoaderContext } from '@pyreon/zero'

interface PostData {
  post: { slug: string; title: string; excerpt: string; cover: string; author: string; publishedAt: string }
}

const SITE = 'https://example.com'

export const loader = async ({ params, signal }: LoaderContext): Promise<PostData> => {
  const res = await fetch(`https://api.example.com/posts/${encodeURIComponent(params.slug ?? '')}`, { signal })
  return { post: await res.json() }
}

export default function PostPage() {
  const data = useLoaderData<PostData>()

  useHead(() => {
    const post = data().post
    const url = `${SITE}/blog/${post.slug}`
    return {
      title: post.title,
      meta: [
        { name: 'description', content: post.excerpt },
        { property: 'og:type', content: 'article' },
        { property: 'og:title', content: post.title },
        { property: 'og:description', content: post.excerpt },
        { property: 'og:url', content: url },
        { property: 'og:image', content: `${SITE}${post.cover}` },
      ],
      link: [{ rel: 'canonical', href: url }],
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: post.title,
        image: [`${SITE}${post.cover}`],
        datePublished: post.publishedAt,
        author: { '@type': 'Person', name: post.author },
      },
    }
  })

  return (
    <article>
      <h1>{data().post.title}</h1>
      <p>{data().post.excerpt}</p>
    </article>
  )
}
```

The loader runs on the server before rendering, so the head is complete in the first response. A post titled "How we fire porcelain" gets the document title "How we fire porcelain | Example Shop", and the page's `description` and `og:type` replace the layout's.

## How does deduplication work?

This is where most head bugs live, in every framework. Pyreon keys each tag and lets the innermost component win per key:

- **Title** has one key, so the page's title replaces the layout's.
- **Meta** is keyed by `name` or `property`, so a page's `description` replaces the layout's. A `media` attribute is part of the key, so two `theme-color` tags for light and dark both stay, and a property Open Graph allows several times (`article:tag`) can repeat in one call.
- **Link** is keyed by `rel` and `href` together. That means a canonical in the layout and a different canonical in the page are two tags, not one. Set the canonical in exactly one place: the page.
- **JSON-LD** has one key. A page's `jsonLd` replaces the layout's. To keep an `Organization` block next to an `Article`, pass both as an array in one `jsonLd`.

On the client, tags carry a `data-pyreon-head` attribute holding their key, so hydration patches the server's tags in place instead of adding a second copy.

## Is JSON-LD safe to build from user data?

It can be, if the head manager serializes it. A JSON-LD block is a `<script>`, and a string containing `</script>` or `<!--` can break out of it or make it unparseable. Never build one by concatenating strings. `useHead`'s `jsonLd` runs `JSON.stringify` and escapes every `<` as `\u003C`, which keeps the block valid JSON and inert as HTML. Validate the result with Google's Rich Results Test or the Schema.org validator before you rely on it.

## What about streaming SSR?

A streamed response sends `<head>` before the whole page has rendered, so tags registered late cannot be in it. From 0.56, Pyreon's streaming mode writes every `useHead` registered by the render's first flush point into the first chunk, and sends later changes as a small inline script. Crawlers that do not run scripts see only the first chunk, so register a page's title and SEO meta before its first `await` and outside any Suspense boundary. A string-mode SSR or prerendered page has its full head in the HTML regardless.

The same release writes `htmlAttrs` (such as `useHead({ htmlAttrs: { lang: 'cs' } })`) into the served `<html>` tag for SSR, SSG and ISR pages, so each locale ships its own `lang`.

## Checklist

- [ ] Every indexable page has its own `title` and `description`.
- [ ] One `canonical` per page, absolute, set by the page and not the layout.
- [ ] `og:title`, `og:description`, `og:url`, `og:type` and an absolute `og:image`.
- [ ] `twitter:card` set once in the layout.
- [ ] JSON-LD matches what the page shows; validated.
- [ ] Private and duplicate pages carry `{ name: 'robots', content: 'noindex' }`.
- [ ] View the page source (not the inspector): every tag above is there before any script runs.
- [ ] A `sitemap.xml` and `robots.txt`: `zero({ seo: { sitemap, robots } })` generates both at build time.

## Read more

- [`@pyreon/head`: useHead, deduplication keys, JSON-LD, streaming](https://pyreon.dev/docs/head)
- [`@pyreon/zero`: the SEO plugin and the `<Meta>` component](https://pyreon.dev/docs/zero)
- [Loaders and server rendering](https://pyreon.dev/docs/ssr)
- When a page's head depends on the browser, read [How to find and fix a hydration mismatch](https://pyreon.dev/blog/how-to-fix-a-hydration-mismatch) first.

Start a project with all of this wired in: `npm create @pyreon/zero@latest`.
