---
title: "How to internationalize a web app: catalogs, plurals, lazy locales and SSR"
description: "Translate a web app properly: message catalogs, plurals for languages with more than two forms, interpolation, rich text, loading a locale on demand, and SSR."
date: 2026-12-31
slug: internationalize-a-web-app
tags: [i18n, javascript, typescript, webdev]
cover: /blog/covers/internationalize-a-web-app.png
---

To internationalize a web app, move every user-facing string into a message catalog keyed by an id, translate whole sentences with placeholders instead of gluing fragments together, select plural forms with the language's own plural rules (not `count === 1`), load the catalogs for languages other than the default on demand, and on the server create one translation instance per request. This post walks through each step with `@pyreon/i18n`, including the order that avoids a flash of the wrong language when switching, and the mistakes that only show up once a second language ships. The rules apply whichever i18n library you use.

## What goes in a message catalog?

Whole messages, one per key, written by the person who knows the language:

```ts
// i18n.ts
import { createI18n } from '@pyreon/i18n'

export const en = {
  cart: {
    title: 'Your cart',
    items_zero: 'Your cart is empty',
    items_one: '{{count}} item',
    items_other: '{{count}} items',
    terms: 'By ordering you accept our <terms>terms of sale</terms>.',
  },
  lang: { label: 'Language' },
} as const

export function makeI18n(locale: string) {
  return createI18n<typeof en>({
    locale,
    fallbackLocale: 'en',
    messages: { en }, // bundled: the default language never waits for the network
    loader: async (loc, ns) => {
      if (ns !== 'common') return undefined
      const mod = await import(`./locales/${loc}.json`)
      return mod.default
    },
  })
}
```

And `locales/cs.json`, loaded only when someone picks Czech:

```json
{
  "cart": {
    "title": "Váš košík",
    "items_zero": "Košík je prázdný",
    "items_one": "{{count}} položka",
    "items_few": "{{count}} položky",
    "items_many": "{{count}} položky",
    "items_other": "{{count}} položek",
    "terms": "Objednáním přijímáte <terms>obchodní podmínky</terms>."
  },
  "lang": { "label": "Jazyk" }
}
```

Three rules are already in it:

- **The whole sentence is one message.** `'You have ' + n + ' items'` cannot be translated: other languages move the number, change the noun's case, or put the verb last. Placeholders (`{{count}}`) let the translator place the value.
- **Markup stays inside the message.** The link in "accept our terms of sale" sits in a different position in Czech. Tags like `<terms>…</terms>` let the translator move it; your code decides what the tag renders.
- **The type of `en` is the source of truth.** `createI18n<typeof en>` makes `t('cart.titel')` a compile error and autocompletes keys. Plural suffixes collapse, so you call `t('cart.items', { count })`.

## How do plurals work beyond "one" and "other"?

English has two forms. Czech has four (one, few, many for fractions, other), Polish has four, Arabic six. A check like `count === 1 ? 'item' : 'items'` produces wrong Czech for 2, 3 and 4 ("2 položek" instead of "2 položky"), and no test written by an English speaker notices.

Pass `count` and the library picks the CLDR category for the active language with `Intl.PluralRules`, then looks up `key_<category>`:

| Czech `count` | Category | Message |
| --- | --- | --- |
| 1 | `one` | 1 položka |
| 2, 3, 4 | `few` | 3 položky |
| 1.5 | `many` | 1.5 položky |
| 5, 12, 100 | `other` | 5 položek |
| 0 | `_zero` is tried first | Košík je prázdný |

Two details worth knowing. `_zero` is tried first when `count` is 0, even in English, whose CLDR category for 0 is `other`; that is how "Your cart is empty" works. And a category the translator has not filled in yet falls back to `_other`, never to the singular, so a missing Czech `few` shows "3 položek" (grammatically off) rather than "3 položka" (wrong number).

`{{count}}` prints the number as given. Write `{{count, number}}` and it is formatted with `Intl.NumberFormat` for the active locale (`1,5` in Czech). Locale-aware numbers and dates in general are covered in [`@pyreon/format`](https://pyreon.dev/docs/format).

## How do you render translations in components?

```tsx
import { For } from '@pyreon/core'
import { I18nProvider, Trans, useI18n } from '@pyreon/i18n'
import type { I18nInstance } from '@pyreon/i18n'

const LOCALES = ['en', 'cs']

export function Cart(props: { count: number }) {
  const i18n = useI18n()

  // Load first, then switch: the page never shows a half-translated state.
  const switchTo = async (next: string) => {
    const namespaces = [...i18n.loadedNamespaces()]
    await Promise.all(namespaces.map((ns) => i18n.loadNamespace(ns, next)))
    i18n.locale.set(next)
  }

  return (
    <section>
      <h2>{i18n.t('cart.title')}</h2>
      <p>{i18n.t('cart.items', { count: props.count })}</p>
      <p>
        <Trans
          i18nKey="cart.terms"
          components={{ terms: (children) => <a href="/terms">{children}</a> }}
        />
      </p>
      <label for="lang">{i18n.t('lang.label')}</label>
      <select
        id="lang"
        value={i18n.locale()}
        disabled={i18n.isLoading()}
        onChange={(e) => switchTo(e.currentTarget.value)}
      >
        <For each={LOCALES} by={(l) => l}>
          {(l) => <option value={l}>{l.toUpperCase()}</option>}
        </For>
      </select>
    </section>
  )
}

export function App(props: { i18n: I18nInstance; count: number }) {
  return (
    <I18nProvider value={props.i18n}>
      <Cart count={props.count} />
    </I18nProvider>
  )
}
```

`i18n.locale` is a signal, and `t()` reads it, so every `{i18n.t(…)}` in JSX updates in place when the locale changes. `<Trans>` does too. It also escapes angle brackets in interpolated values before parsing tags, so a user-supplied value such as a product name containing `</terms><b>` stays text.

## Why load the locale before switching to it?

`loadNamespace(ns, locale)` fetches a catalog without changing the active language. If you set the locale first and load afterwards, every message is looked up in the new language, misses (not loaded yet), and falls back: to the `fallbackLocale`, or to the raw key if there is none. Users see English or `cart.title` for the length of the request, then the page changes again. Loading first and switching once the catalog is in memory gives a single, complete change. Concurrent requests for the same catalog are deduplicated, and a catalog that is already loaded is not fetched again, so it is safe to call from several places.

Keep the default language bundled (`messages: { en }`) and lazy-load the rest. The default is what users see while anything else loads, and what fills gaps in partly translated catalogs.

## What changes under SSR?

Three things.

**One instance per request.** A module-level `const i18n = createI18n(…)` on a server is shared by every request in the process. Request A sets `de`, request B sets `en` while A is still awaiting a loader, and A's page renders in English. Create the instance inside the request:

```tsx
import { renderWithHead } from '@pyreon/head/ssr'
import { App } from './app'
import { makeI18n } from './i18n'

export async function render(locale: string, count: number) {
  const i18n = makeI18n(locale)          // this request's own instance
  await i18n.loadNamespace('common')     // t() is synchronous during render
  return renderWithHead(<App i18n={i18n} count={count} />)
}
```

**Load before rendering.** The server renders once, reading `t()` synchronously, and nothing re-renders afterwards, so a catalog that arrives after the render starts never makes it into the HTML.

**The client must start where the server finished.** If the server rendered Czech and the browser boots in English, the page switches language after it loads. Put the locale somewhere both sides can read (the URL, `/cs/cart`, is the most reliable), and on the client load that locale's catalog before the app mounts. Set `<html lang>` and `dir` from the active locale too; `i18n.dir()` returns `'rtl'` or `'ltr'` and works with `useHead` from `@pyreon/head`.

## Common mistakes and their symptoms

| Mistake | Symptom |
| --- | --- |
| `const title = i18n.t('cart.title')` in the component body, then `{title}` in JSX | After switching language, that one label stays in the old language. Call `t()` where you render it. |
| Concatenating fragments | Word order is wrong in German, Japanese, Czech; translators cannot fix it. |
| `count === 1` plurals | Czech and Polish show the wrong noun form for 2–4. |
| Splitting a sentence around a link | The link lands in the wrong place in other languages. Use tags inside the message. |
| Switching locale before loading | A flash of English or raw keys, then the right language. |
| One i18n instance on the server | Users occasionally get someone else's language. |
| No `fallbackLocale` | Untranslated keys show as `cart.title`. |
| Keys typed as plain strings | A renamed key fails silently at runtime. Use `createI18n<typeof en>`. |

In development, a missing key logs `[Pyreon] i18n: missing translation …` once per locale and key, and suggests `t("ns.key")` when you wrote `t("ns:key")` against the default namespace. In production, pass `onMissingKey` to report misses to your error tracker.

## Checklist

- [ ] Every user-facing string is a catalog entry; no string building with `+`.
- [ ] Plurals use `count` with `_one` / `_other` (and `_few`, `_many`, `_zero` where the language needs them).
- [ ] Links and emphasis inside sentences are tags rendered by `<Trans>`.
- [ ] Keys are typed from the default catalog.
- [ ] The default language is bundled; others load on demand, before the switch.
- [ ] `t()` is called where the text renders, not stored at setup.
- [ ] On the server: one instance per request, catalogs loaded before render.
- [ ] The client boots in the server's locale; `<html lang>` and `dir` follow it.

Namespaces, context variants (gender), key nesting and the full instance API are on the [i18n docs page](https://pyreon.dev/docs/i18n). Start a project and add it: `npm create @pyreon/zero@latest`.
