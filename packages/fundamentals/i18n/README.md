# @pyreon/i18n

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Reactive internationalization — interpolation, CLDR pluralization, async namespace loading, rich JSX text.

`@pyreon/i18n` ships a `createI18n({ locale, messages, loader, fallbackLocale, pluralRules, onMissingKey })` factory that returns a signal-aware `I18nInstance` — `t(key, values)` reads the `locale` signal reactively so calls inside effects / computeds re-evaluate on locale change. Namespace lazy loading with promise deduplication, `addMessages` for runtime additions, and a `<Trans>` component for JSX-aware interpolation where simple string interpolation would lose markup. Two entry points: full (`@pyreon/i18n`, includes `<Trans>` + provider + hook) and framework-agnostic (`@pyreon/i18n/core` — only `createI18n` / `interpolate` / `resolvePluralCategory`, no `@pyreon/core` dep, safe for backend / edge workers / non-JSX consumers).

## Install

```bash
bun add @pyreon/i18n @pyreon/core @pyreon/reactivity
```

## Two entry points

| Entry              | Use when                                             | Includes                                                                |
| ------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `@pyreon/i18n`     | Pyreon UI app — you want the JSX components          | `createI18n`, `Trans`, `I18nProvider`, `useI18n`, `parseRichText`, `preferredLocales`, `matchLocale`, types |
| `@pyreon/i18n/core` | Backend / edge / non-JSX runtime                     | `createI18n`, `interpolate`, `resolvePluralCategory`, `preferredLocales`, `matchLocale`, types only |

The `/core` entry transitively depends ONLY on `@pyreon/reactivity` — zero JSX, zero `@pyreon/core`. Use it for backend translation pipelines, edge workers, non-Pyreon frontends, or any context where you don't need the `<Trans>` JSX component. Both entries return identical `I18nInstance` objects, so switching later is non-breaking.

```ts
// @check
import { createI18n } from '@pyreon/i18n/core'

const i18n = createI18n({ locale: 'en', messages: { en: { hello: 'Hi' } } })
i18n.t('hello') // 'Hi'
```

## Quick start

```ts
import { createI18n } from '@pyreon/i18n'

const i18n = createI18n({
  locale: 'en',
  fallbackLocale: 'en',
  messages: {
    en: {
      greeting: 'Hello, {{name}}!',
      items_one: '{{count}} item',
      items_other: '{{count}} items',
    },
    de: {
      greeting: 'Hallo, {{name}}!',
    },
  },
})

i18n.t('greeting', { name: 'Alice' }) // 'Hello, Alice!'
i18n.t('items', { count: 3 }) // '3 items'

i18n.locale.set('de')
i18n.t('greeting', { name: 'Alice' }) // 'Hallo, Alice!'
i18n.t('items', { count: 1 }) // '1 item' (fallback to en)
```

## `createI18n(options)`

| Option              | Type                                                      | Description                                              |
| ------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| `locale`            | `string \| Signal<string>`                                | A tag the instance owns (per request on a server), or a signal it follows |
| `fallbackLocale`    | `string`                                                  | Locale to try when key is missing in active locale (after the BCP 47 step-down: `en-US` → `en` → fallback) |
| `messages`          | `Record<string, TranslationDictionary>`                   | Static messages, keyed by locale                          |
| `loader`            | `(locale, namespace) => Promise<TranslationDictionary?>`  | Async namespace loader                                    |
| `defaultNamespace`  | `string`                                                  | Default namespace for `t()` (default: `'common'`)        |
| `pluralRules`       | `Record<string, (count: number) => string>`               | Custom plural rules; defaults to `Intl.PluralRules`      |
| `onMissingKey`      | `(locale, key, namespace?) => string \| undefined`        | Missing-key handler — log, report, or supply a fallback   |
| `numberFormats` / `dateFormats` / `relativeTimeFormats` / `listFormats` | `Record<locale, Record<name, Intl.*FormatOptions>>` | Named formats for `n` / `d` / `rt` / `l` and inline `{{x, name}}` |

Returns `I18nInstance`:

| Property                              | Type                                              | Description                          |
| ------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `t(key, values?)`                     | `(string, InterpolationValues?) => string`        | Translate; reads locale reactively   |
| `n` / `d` / `rt`                      | `Intl` number / date / relative-time formatters   | Reactive, memoized per (locale, options) |
| `l(values, options?)`                 | `(Iterable<string>, Intl.ListFormatOptions \| string?) => string` | Locale list join: "a, b, and c" / "a or b" |
| `dir(locale?)`                        | `(string?) => 'ltr' \| 'rtl'`                      | Text direction; no argument = current locale, reactive |
| `locale`                              | `Signal<string>`                                  | Current locale, writable             |
| `loadNamespace(ns, locale?)`          | `(string, string?) => Promise<void>`              | Load a namespace; deduped per-request |
| `pending`                           | `Computed<boolean>`                               | True while any namespace is loading  |
| `error`                               | `() => unknown`                                   | Why a namespace of the current locale (or its fallback) could not be loaded; `undefined` when nothing is missing |
| `loadedNamespaces`                    | `() => Set<string>`                               | Namespaces loaded for current locale |
| `exists(key, values?)`                | `(string, InterpolationValues?) => boolean`       | Whether `t()` finds a text; reactive |
| `addMessages(locale, messages, ns?)`  | `Function`                                        | Add messages at runtime (deep-merge) |
| `availableLocales`                    | `Computed<string[]>`                              | Locales with any registered messages |

## One locale for every package

`<I18nProvider>` provides the app's one locale source (`provideLocaleSource` from `@pyreon/core`): the instance's locale. `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` read it through `@pyreon/ambient`, so `i18n.locale.set('de')` moves translations, numbers, dates and calendars together with no bridge code. Without those packages nothing extra is loaded; without `<I18nProvider>` they keep their own defaults.

An instance can also follow a signal instead of owning its locale: `createI18n({ locale: lang, messages })`, where `lang` is a `Signal<string>` (zero's `routeLocale`, or your own). `i18n.locale` is that signal, so reads follow it and `i18n.locale.set(tag)` writes it.

On a server, a module-level instance is safe: an instance created with a tag keeps its locale per request, so `i18n.locale.set()` during one request never changes another's. A locale passed to `loader` may contain only letters, digits, `-` and `_`; anything else rejects with a `[Pyreon]` error before the loader runs. Match a locale from a URL, cookie or header against your supported locales (`matchLocale`) before you set it.

## Pick the starting locale

`matchLocale(requested, supported, defaultLocale)` picks the best of the app's locales for a list of the user's preferences. Where that list comes from depends on where the first render happens.

**Server-rendered (SSR, SSG):** the server picks from the REQUEST, and the client starts from the server's choice. `@pyreon/zero`'s `zero({ i18n })` negotiates the locale cookie and `Accept-Language` with this same `matchLocale` and carries the locale in the URL. Bind the instance to zero's routed locale, `routeLocale`: every read while a page renders is the URL's locale, so the server render, a prerendered page and the hydrating client agree, a client navigation to `/de/about` switches it, and a module-level instance is safe on the server:

```tsx
// @check
import type { VNodeChild } from '@pyreon/core'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import { routeLocale } from '@pyreon/zero'

const messages = { en: { hello: 'Hello' }, de: { hello: 'Hallo' } }

// Not preferredLocales(): it is [] on the server, so the server would render the default
// while the client picked the user's own, a hydration mismatch.
export const i18n = createI18n({ locale: routeLocale, messages, fallbackLocale: 'en' })

export function RootLayout(props: { children?: VNodeChild }) {
  return <I18nProvider value={i18n}>{props.children}</I18nProvider>
}
```

`i18n.locale.set('de')` then calls zero's `switchLocale`, which navigates to the same page under `/de` and then writes the locale cookie. A route loader runs before its page: load messages there with the locale of its path, `await i18n.loadNamespace('shop', extractLocaleFromPath(path).locale)`, and end it with `return null`.

**Client-only (SPA, Web Worker) and native (iOS, Android):** read the device's list with `preferredLocales()`, which returns the user's preferred locales, most preferred first, as BCP 47 tags (`['cs-CZ', 'en-US']`). Both functions are synchronous, so the locale is chosen before the first render, with no flash of the default:

```ts
// @check
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'

// Client-only or native: never in a server-rendered app's first render.

const i18n = createI18n({
  locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR', 'zh-Hant'], 'en'),
  messages: { en: { hello: 'Hello' }, cs: { hello: 'Ahoj' } },
  fallbackLocale: 'en',
})
```

- **Sources**: web `navigator.languages`; iOS `Locale.preferredLanguages` (a per-app language chosen in Settings comes first); Android `LocaleList.getDefault()` (a per-app locale, API 33 or AppCompat, comes first). Tags come back with conventional casing, `_` read as `-`, Unicode extensions such as Android 14's `-u-mu-celsius` dropped, repeats removed.
- **Matching** follows the Unicode CLDR data behind ICU's `LocaleMatcher`. The user's order comes first: each preference, in order, takes its closest supported locale, and a later one is consulted only when an earlier one has nothing in its language. For one preference, closest is: the exact tag; the same language, script and region, written or likely (a bare `en` is `en-US`, `pt` is `pt-BR`); a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`); the region-less language (`es` for `es-MX`); a sibling under the same parent (`en-GB` for `en-AU`); the likely region (`en-US` for `en-CA`), then any other region; ties keep your list's order. Scripts are compared after adding the likely script (`zh-TW` is Traditional, `sr` is Cyrillic, `sr-ME` is Latin), and another script of the same language is used only when no preference matches in its own. CLDR language aliases apply on both sides (`iw`/`he`, `in`/`id`, `tl`/`fil`, `mo`/`ro`, `sh` → `sr-Latn`, `cmn` → `zh`), and `nb` and `no` match each other. Otherwise `defaultLocale`. The result is your `supported` entry exactly as written, typed as their union.

  | User | You ship | Gets |
  | --- | --- | --- |
  | `es-MX` | `en`, `es-ES`, `es-419` | `es-419` |
  | `es-419` | `es-ES`, `es-MX` | `es-MX` |
  | `pt-AO` | `pt-BR`, `pt-PT` | `pt-PT` |
  | `pt` | `pt-PT`, `pt-BR` | `pt-BR` |
  | `en-AU` | `en-US`, `en-GB` | `en-GB` |
  | `en-CA` | `en-GB`, `en-US` | `en-US` |
  | `zh-HK` | `zh-Hans`, `zh-Hant` | `zh-Hant` |
  | `zh-Hant-TW`, `en` | `en`, `zh-Hans` | `en` |
  | `nb-NO` | `en`, `no` | `no` |
  | `tl` | `en`, `fil` | `fil` |

- **A snapshot, not a signal**: read it once at start and let the app own `i18n.locale` (a user's in-app choice must not be overwritten). A system language change relaunches the app on iOS and recreates the activity on Android, so the next start reads the new list.
- **Web Workers** read the worker's own `navigator.languages`, the same list as the page.
- **SSR**: on the server there is no user: `preferredLocales()` returns `[]` (and warns once in development, naming the hydration mismatch and the server-side recipe above), even though Node, Bun and Deno define a `navigator` (its list is the server's own locale). A locale chosen from it renders the default on the server while the client picks the user's own. Use the server-rendered recipe above.
- **Typed locales**: on the web, `matchLocale` returns the union its `supported` list is typed as (`type Lang = 'en' | 'cs'`, `const LANGS: Lang[]`).
- **Native (iOS, Android): the result is a string.** `matchLocale` lowers to `PyreonLocales.match`, which takes and returns strings, exactly as on the web. A string union is an enum natively, so a `Lang[]` list or a `Lang` default is passed as its member strings (`'pt-BR'`, never the case name). Use the result as a string: render it, interpolate it, concatenate it, set it on `i18n.locale` or on a `signal<string>`. Writing it into a signal typed as the union (`signal<Lang>`, then `lang.set(matchLocale(…))`) works too: the compiler converts the string into the enum by its raw value. A string that is no member of the union (a default outside it, cast with `as Lang`) becomes the union's first member natively, while the web keeps the string.
- **Identifiers that are no BCP 47 tag** (`x-pirate`, `pt-br.v2`) match themselves exactly (ASCII case-insensitive) and take no part in fallback matching.

## Namespaces + lazy loading

Split translations by feature and load on route entry. Concurrent loads for the same locale:namespace dedupe — calling `loadNamespace('auth')` twice returns the same promise.

```ts
const i18n = createI18n({
  locale: 'en',
  loader: async (locale, namespace) => {
    const mod = await import(`./locales/${locale}/${namespace}.json`)
    return mod.default
  },
})

await i18n.loadNamespace('auth')
i18n.t('auth:errors.invalid') // 'namespace:key.path' syntax
```

## Pluralization

Use CLDR-style `_zero` / `_one` / `_two` / `_few` / `_many` / `_other` suffixes with a `count` value. Resolution is via `Intl.PluralRules` by default; override per-locale with `pluralRules`.

```ts
// messages: { items_one: '{{count}} item', items_other: '{{count}} items' }
i18n.t('items', { count: 1 }) // '1 item'
i18n.t('items', { count: 5 }) // '5 items'
```

## Interpolation

```ts
import { interpolate } from '@pyreon/i18n'
interpolate('Hello, {{ name }}!', { name: 'World' }) // 'Hello, World!'
```

Supports whitespace inside braces. Unmatched placeholders are left as-is.

## Lists and text direction

```ts
i18n.l(['Ann', 'Bob', 'Cy'])                      // "Ann, Bob, and Cy"   (de: "Ann, Bob und Cy")
i18n.l(['tea', 'coffee'], { type: 'disjunction' }) // "tea or coffee"

// Inline in a message — items are coerced with String, nullish entries dropped:
// "Invited: {{names, list}}" · "Pick {{opts, list, disjunction}}" · "{{parts, list, unit, narrow}}"
i18n.t('invited', { names: ['Ann', 'Bob'] })       // "Invited: Ann and Bob"

i18n.dir('ar')    // "rtl" — Arabic, Hebrew, Persian, Urdu, … and explicit RTL scripts (`az-Arab`)
i18n.dir()        // the current locale's direction, reactive
```

`<html lang={() => i18n.locale()} dir={() => i18n.dir()}>` keeps the document direction in step with locale switches. Like `n` / `d` / `rt`, `l` and `dir` are web-only: the native lowering covers `t()` and the locale.

## `I18nProvider` / `useI18n()`

```tsx
import { createI18n, I18nProvider, useI18n } from '@pyreon/i18n'

const i18n = createI18n({ locale: 'en', messages: { en: { greeting: 'Hello {{name}}' } } })

;<I18nProvider value={i18n}>
  <App />
</I18nProvider>

function Greeting() {
  const { t, locale } = useI18n()
  return () => <h1>{t('greeting', { name: 'World' })}</h1>
}
```

`provideI18n(i18n)` does the same from the body of a component.

`I18nProvider` is marked `nativeCompat` so it works correctly under `@pyreon/{react,preact,vue,solid}-compat` apps. `useI18n` throws `[@pyreon/i18n] useI18n() must be used within an <I18nProvider>.` at dev time if no provider is mounted above.

`I18nContext` is also exported for advanced usage with `useContext` directly.

## `<Trans>` — rich JSX interpolation

When a translated string sits next to JSX elements (`<a>`, `<strong>`, etc.), plain `{t('cta')}` can't carry the markup. `<Trans>` resolves `{{values}}` first, then maps `<tag>content</tag>` patterns to component functions.

```tsx
// Translation: 'Read our <terms>terms</terms> and <privacy>policy</privacy>'
<Trans
  t={t}
  i18nKey="legal"
  components={{
    terms: (children) => <a href="/terms">{children}</a>,
    privacy: (children) => <a href="/privacy">{children}</a>,
  }}
/>
```

Caught by the opt-in lint rule `pyreon/i18n-prefer-trans-for-rich-jsx` when interleaving `{t('…')}` with element siblings.

## `parseRichText(text)`

Internal utility used by `<Trans>` — parses a string into `(string | { tag, children })[]`. Useful for custom rich-text renderers.

```ts
parseRichText('Hello <bold>world</bold>!')
// ['Hello ', { tag: 'bold', children: 'world' }, '!']
```

## Runtime message addition

Deep-merge new messages without async loading (e.g. server-rendered translation strings):

```ts
i18n.addMessages('en', { newFeature: 'Try our new feature!' })
i18n.addMessages('en', { errors: { timeout: 'Request timed out' } }, 'api')
```

## Devtools

```ts
import { getActiveI18nInstances, getI18nSnapshot, onI18nChange } from '@pyreon/i18n/devtools'

// Live i18n instances self-register (dev-only, tree-shakeable). Inspect them:
const stop = onI18nChange(() => {
  for (const name of getActiveI18nInstances()) console.log(name, getI18nSnapshot(name))
})
```

## Types

| Type                    | Description                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `I18nInstance`          | Public API returned by `createI18n()`                                                |
| `I18nOptions`           | Options for `createI18n()`                                                           |
| `TranslationDictionary` | `{ [key: string]: string \| TranslationDictionary }`                                 |
| `TranslationMessages`   | `Record<string, TranslationDictionary>`                                              |
| `NamespaceLoader`       | `(locale: string, namespace: string) => Promise<TranslationDictionary \| undefined>` |
| `InterpolationValues`   | `Record<string, string \| number>`                                                   |
| `PluralRules`           | `Record<string, (count: number) => string>`                                          |
| `I18nProviderProps`     | Props for `I18nProvider`: `{ value: I18nInstance; children?: VNodeChild }`        |
| `TransProps`            | Props for `Trans` component                                                          |

## Typed translation keys (opt-in)

`MessageKeys<M>` derives the dot-path key union of a messages object (plural suffixes `_one`/`_other`/… collapse to the base key; recursion depth-capped at 6 levels), and `createI18n<typeof en>()` plugs it into the instance so typos become compile errors — purely additive, untyped usage is unchanged:

```ts
const en = {
  greeting: 'Hello {{name}}',
  nav: { home: 'Home', about: 'About' },
  items_one: '{{count}} item',
  items_other: '{{count}} items',
} as const

const i18n = createI18n<typeof en>({ locale: 'en', messages: { en } })
i18n.t('nav.home')            // ✓ autocompleted + checked
i18n.t('items', { count: 2 }) // ✓ plural suffixes collapse to the base key
i18n.t('auth:errors.invalid') // ✓ namespaced keys stay unchecked (runtime-loaded)
// i18n.t('nav.hoem')         // ✗ compile error

// Per-message param extraction (needs `as const` — literal values carry the {{param}} names):
import type { MessageKeys, TranslationParams } from '@pyreon/i18n'
type Keys = MessageKeys<typeof en> // 'greeting' | 'nav.home' | 'nav.about' | 'items'
type P = TranslationParams<typeof en, 'greeting'> // { name: InterpolationValue }
```

Over a messages object typed as `TranslationDictionary` (index signature) the helpers degrade gracefully to `string` / `InterpolationValues`. `useI18n()` returns the untyped view (context erases the key type) — keep a module-level typed instance for typed `t`.

## Gotchas

- **`t()` reads `locale` reactively** — call it inside effects / computeds / JSX accessors so re-evaluation happens on locale change. Reading once at setup captures the initial value.
- **Concurrent `loadNamespace` calls dedupe** — calling `loadNamespace('auth')` twice in parallel returns the same in-flight promise.
- **Missing keys return the key string itself** as a visual fallback (`'auth:missing.key'`), and in development warn once per (locale, key) — with a "did you mean `shop.title`?" hint when a `ns:key` names a namespace that is not registered but the default namespace has the dotted key. A namespace a `loader` has not loaded yet does not warn. Override via `onMissingKey` (which also silences the warning).
- **Default namespace is `'common'`** — keys without a `namespace:` prefix look up in `common`.
- **`addMessages` deep-merges** — it does not replace the entire namespace.
- **`/core` entry only depends on `@pyreon/reactivity`** — picking the right entry per consumer keeps backend bundles JSX-free.

## Native (iOS / Android)

`createI18n({ locale, messages })` (from `@pyreon/i18n/core`) lowers to the `PyreonI18n` container on SwiftUI and Compose, and `i18n.t(key, { count })` to the runtime's dictionary overload. The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`. `--no-plugins` builds treat the package like any unclaimed library.

- **Plurals** resolve the full CLDR cardinal category set (`zero` / `one` / `two` / `few` / `many` / `other`) for the ACTIVE locale, in the web's order: `key_zero` (count 0 only), `key_<category>`, then the bare `key` and `key_other` — the bare key is the singular form, so it comes first for `one` and last for every other category. Fractional counts follow CLDR (`cs` `1.5` → `many`). Neither platform offers a public "category for a number" API usable from an app message table, so both runtimes carry the CLDR 48 rules as one shared data table, checked against `Intl.PluralRules` in this package's tests. Covered: en, de, nl, sv, fi, et, it, ca, es, fr, pt, pt-PT, tr, hu, el, nb, no, bg, da, hi, cs, sk, pl, ru, uk, hr, sr, bs, sl, lt, lv, ro, he, ar, ja, zh, ko, th, vi, id, ms. A regional tag steps down (`cs-CZ` → `cs`); any other language uses the English-shaped one/other rule.
- **Locale switching**: `i18n.locale.set('pl')` lowers to a write of the runtime's observable `locale`, so every `t()` read re-renders; `i18n.locale()` reads it.
- **One instance for the app** (since 0.64): `createI18n` at the top level of a `.tsx` file makes one object that every component reads, whether a file imports `i18n`, a part of it (`export const { t, locale } = createI18n(…)`) or the default export. Inside a component it makes one for each component.
- **Messages** are read when the app is built: written in the call, as a constant, or imported from a `.json`, `.ts` or `.tsx` file. Messages that are only known when the app runs and the web-only members (`n`, `d`, `rt`, `l`, `dir`, `addMessages`, …) stop the build with a message that names them. A `loader` is left out with a warning, and stops the build where there are no `messages`.
- **Starting locale**: `preferredLocales()` and `matchLocale(…)` lower to the co-located `PyreonLocales` runtime (`native/{swift,kotlin}`), a line-for-line port of the web matcher: its CLDR tables are generated from `src/locale-data.ts` and all three run one shared case table. `createI18n({ locale: matchLocale(preferredLocales(), [...], 'en') })` seeds `PyreonI18n` with the device's best match. iOS seeds it in a stored-property initializer, which cannot see the component, so every `matchLocale` argument must be readable at compile time: a literal, or a `const` (module-level or in the component) holding one; the requested list may be `preferredLocales()`. A prop, a signal or a call there is named, and a read of the container then stops the build, as with any other non-literal `locale`. The emit is typechecked against stubs and (Swift) the real iOS SDK; it is not yet asserted on a device.

## Documentation

Full docs: [pyreon.dev/docs/i18n](https://pyreon.dev/docs/i18n) (or `docs/src/content/docs/i18n.md` in this repo).

## License

MIT
