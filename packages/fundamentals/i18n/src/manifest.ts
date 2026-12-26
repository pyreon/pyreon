import { defineManifest } from '@pyreon/manifest'

export default defineManifest({
  name: '@pyreon/i18n',
  title: 'Internationalization',
  tagline:
    'Reactive i18n with Intl number/date/relative-time formatting, plurals, interpolation, async namespaces',
  description:
    'Signal-based internationalization for Pyreon. `createI18n` returns a reactive `t(key, values?)` plus locale-reactive `Intl` formatters `n()` (number/currency/percent), `d()` (date/time), `rt()` (relative time) and `l()` (lists) — formatters are memoized per (locale, options) — plus `dir()` for the text direction of a locale. Translations support `{{name}}` interpolation, inline format specifiers (`{{amount, currency}}`, `{{when, date}}`, `{{n, relativetime, day}}`, `{{items, list}}`), `_one`/`_other`/`_zero` plural suffixes, `context` (gender/variant), `defaultValue`, and `$t(key)` nesting. Namespace lazy loading deduplicates concurrent requests. `preferredLocales()` reads the user\'s ordered locale preferences (web `navigator.languages`, iOS `Locale.preferredLanguages`, Android `LocaleList.getDefault()`) and `matchLocale()` picks the best supported locale from them, so an app chooses its starting locale before the first render. Two entry points: `@pyreon/i18n` (full — includes JSX `Trans` component, `I18nProvider`, `useI18n`) and `@pyreon/i18n/core` (framework-agnostic — only `createI18n`, `interpolate`, `resolvePluralCategory`, `preferredLocales`, `matchLocale`, types). The `/core` entry transitively depends only on `@pyreon/reactivity` with zero JSX, making it suitable for backend translation pipelines, edge workers, and non-Pyreon frontends.',
  category: 'universal',
  multiplatform: {
    tier: 'service-backend',
    rationale:
      'createI18n core (t(), interpolation, CLDR plural categories, and switching language via i18n.locale() / i18n.locale.set()) lowers to PyreonI18n; translation and locale switching asserted on device on both platforms. preferredLocales() / matchLocale() lower to PyreonLocales (iOS Locale.preferredLanguages, Android LocaleList.getDefault()) and can seed createI18n({ locale }); compiled on both targets, not yet device-asserted',
  },
  longExample: `import { createI18n, I18nProvider, useI18n, Trans } from '@pyreon/i18n'

// Create an i18n instance with initial messages:
const i18n = createI18n({
  locale: 'en',
  fallbackLocale: 'en',
  messages: {
    en: {
      greeting: 'Hello, {{name}}!',
      items_one: '{{count}} item',
      items_other: '{{count}} items',
    },
    fr: {
      greeting: 'Bonjour, {{name}} !',
      items_one: '{{count}} article',
      items_other: '{{count}} articles',
    },
  },
  // Async namespace loading — deduplicates concurrent requests:
  loader: async (locale, ns) => (await import(\`./locales/\${locale}/\${ns}.json\`)).default,
})

// Use the t() function — reactive, re-evaluates on locale change:
i18n.t('greeting', { name: 'World' })  // "Hello, World!"
i18n.t('items', { count: 3 })          // "3 items" (pluralized)

// Intl formatters (reactive to locale, memoized per options):
i18n.n(1234.5)                                 // "1,234.5"
i18n.n(9.99, { style: 'currency', currency: 'USD' })  // "$9.99"
i18n.d(new Date(2024, 0, 15), { dateStyle: 'medium' }) // "Jan 15, 2024"
i18n.rt(-3, 'day')                             // "3 days ago"
i18n.l(['Ann', 'Bob', 'Cy'])                   // "Ann, Bob, and Cy"
i18n.dir('ar')                                 // "rtl" — for <html dir>

// Inline format specifiers + context/defaultValue inside t():
// messages.en.total = "Total: {{amount, currency}}"  → "Total: $9.99"
i18n.t('total', { amount: 9.99 })
i18n.t('friend', { context: 'female' })        // tries "friend_female"
i18n.t('missing', { defaultValue: 'Fallback' })// "Fallback"

// Switch locale reactively:
i18n.locale.set('fr')
i18n.t('greeting', { name: 'Monde' })  // "Bonjour, Monde !"

// Add messages at runtime:
i18n.addMessages('en', { farewell: 'Goodbye!' })

// Context pattern — provide to component tree:
const App = () => (
  <I18nProvider value={i18n}>
    <Page />
  </I18nProvider>
)

// Consume in child components:
const Page = () => {
  const { t, locale } = useI18n()
  return (
    <div>
      {t('greeting', { name: 'User' })}
      {/* message "rich": "This has <bold>rich text</bold> inside." */}
      {/* t is read from <I18nProvider> automatically — no t={t} needed */}
      <Trans i18nKey="rich" components={{ bold: (c) => <strong>{c}</strong> }} />
    </div>
  )
}

// Backend / non-JSX entry — @pyreon/i18n/core
// Zero JSX, zero @pyreon/core — only @pyreon/reactivity
import { createI18n as createCoreI18n, interpolate } from '@pyreon/i18n/core'
const backend = createCoreI18n({ locale: 'en', messages: { en: { hello: 'Hi' } } })
backend.t('hello')  // 'Hi'
interpolate('Hello, {{name}}!', { name: 'Server' })  // 'Hello, Server!'`,
  features: [
    'createI18n with reactive t(key, values?) — re-evaluates on locale change',
    'Locale-reactive Intl formatters: n() number/currency/percent, d() date/time, rt() relative time, l() lists (memoized per locale)',
    'dir(locale?) text direction (ltr / rtl) for <html dir>',
    'Inline format specifiers: {{amount, currency}}, {{when, date}}, {{n, relativetime, day}} + custom named formats',
    '{{name}} interpolation, _one/_other/_zero plural suffixes, context (gender/variant), defaultValue, $t(key) nesting',
    'Async namespace loading with request deduplication',
    'I18nProvider / useI18n context pattern (Trans auto-reads t from context)',
    'Trans component for rich JSX interpolation',
    'preferredLocales() + matchLocale() — pick the starting locale from the user\'s ordered preferences (script- and region-aware), on web, iOS and Android',
    'Two entry points: full (JSX) and /core (framework-agnostic)',
    'Devtools subpath export with WeakRef-based registry',
  ],
  api: [
    {
      name: 'createI18n',
      kind: 'function',
      signature: '(options: I18nOptions) => I18nInstance',
      summary:
        'Create a reactive i18n instance. Returns `{ t, n, d, rt, l, dir, locale, addMessages, loadNamespace, ... }`. The `t(key, values?)` function resolves translations reactively — changing `locale` via `.set()` re-evaluates all `t()`/`n()`/`d()`/`rt()`/`l()`/`dir()` reads in reactive scopes. Supports `{{name}}` interpolation, inline format specifiers (`{{amount, currency}}`), `_one`/`_other`/`_zero` plural suffixes, `context` (gender/variant), `defaultValue`, `$t(key)` nesting, namespace lazy loading with deduplication (`pending()` while one loads, `error()` when one that the current locale shows could not be loaded, `undefined` otherwise), fallback locale, and custom plural rules. Configure named Intl formats via `numberFormats` / `dateFormats` / `relativeTimeFormats` / `listFormats` and custom inline formatters via `formats`. Available from both `@pyreon/i18n` and `@pyreon/i18n/core`. `locale` is a tag the instance owns, or a signal it follows (`locale: routeLocale` from `@pyreon/zero`, or your own): `i18n.locale` IS that signal, so a write switches its owner. A tag is per request on a server (`requestScopedSignal` from `@pyreon/reactivity/request-scope`; a browser bundle gets a plain signal), so a module-level instance is safe there: a `set` during a request changes that request only. A `loader` only ever receives a locale of letters, digits, `-` and `_`; anything else rejects with a `[Pyreon]` error before the loader runs.',
      example: `const i18n = createI18n({
  locale: 'en',
  messages: { en: { greeting: 'Hello, {{name}}!' } },
  loader: async (locale, ns) => (await import(\`./locales/\${locale}/\${ns}.json\`)).default,
  fallbackLocale: 'en',
})

i18n.t('greeting', { name: 'World' })  // "Hello, World!"
i18n.locale.set('fr')  // switch reactively`,
      mistakes: [
        'Reading `t(key)` outside a reactive scope and expecting updates on locale change — `t()` is a reactive signal read, wrap in JSX thunk or `effect()`',
        'Using `@pyreon/i18n` on the backend — use `@pyreon/i18n/core` instead, it has zero JSX/core dependencies',
        'Forgetting `fallbackLocale` — missing keys in the current locale return the key string instead of falling back to another language',
        'Writing `t("shop:title")` for a key registered in the default namespace (`messages: { en: { shop: { title } } }` is `shop.title`) — `ns:key` reads namespace `ns`, which needs `addMessages(locale, messages, "shop")` or a loader. A missing key renders the key itself and, in development, warns once with a did-you-mean hint',
        'Calling the plural suffix directly — `t("items_one")` bypasses selection. Call the BASE key with a `count`: `t("items", { count: 3 })`; the `_one`/`_other`/… suffix is chosen by the CLDR plural CATEGORY of `count` for the current locale.',
        'Defining only `_one`/`_other` for every language — the plural category is locale-specific (`Intl.PluralRules`), not `count === 1`. Slavic locales need `_few`/`_many`, Arabic needs `_zero`/`_two`; a locale missing its required category falls through to `_other`. Provide the per-locale keys (or a custom `pluralRules`).',
        '`count` is the RESERVED key that drives pluralization — passing the number under any other name (`n`, `num`, `value`) interpolates it but does NOT pluralize. Use `{ count }`.',
        'Copying a routed locale into the instance with an effect (`effect(() => i18n.locale.set(useLocale()))`) — bind it instead: `createI18n({ locale: routeLocale, … })` follows the routed locale on every read, on the server per request',
        'Setting `i18n.locale` straight from a URL, cookie or header value — match it against your supported locales first (`matchLocale(requested, supported, fallback)`); a loader refuses a locale with path syntax, but an unsupported tag still renders fallback text',
      ],
      seeAlso: ['I18nProvider', 'useI18n', 'Trans', 'interpolate', 'n', 'd', 'rt', 'l', 'dir', 'resolvePluralCategory'],
    },
    {
      name: 'n',
      kind: 'function',
      signature: '(value: number | bigint, options?: Intl.NumberFormatOptions | string) => string',
      summary:
        'Format a number for the current locale via `Intl.NumberFormat`. Reactive — re-runs on locale change. `options` is an `Intl.NumberFormatOptions` object OR the name of a configured `numberFormats` entry. The underlying formatter is memoized per (locale, options), so repeated calls in a list reuse one `Intl.NumberFormat`.',
      example: `i18n.n(1234.5)                                   // "1,234.5"
i18n.n(9.99, { style: 'currency', currency: 'USD' }) // "$9.99"
i18n.n(0.42, { style: 'percent' })               // "42%"
// named format from createI18n({ numberFormats: { en: { price: {...} } } })
i18n.n(9.99, 'price')`,
      mistakes: [
        'Calling `n()` outside a reactive scope and expecting it to re-format on locale change — like `t()`, it reads the locale signal, so read it inside JSX / effect / computed',
        'Re-creating an options object every render thinking it allocates a formatter each time — formatters are memoized by a stringified options key, so inline option objects are fine',
      ],
      seeAlso: ['createI18n', 'd', 'rt'],
    },
    {
      name: 'd',
      kind: 'function',
      signature: '(value: Date | number | string, options?: Intl.DateTimeFormatOptions | string) => string',
      summary:
        'Format a date for the current locale via `Intl.DateTimeFormat`. Accepts a `Date`, epoch-ms number, or parseable string. Reactive + memoized. `options` is an `Intl.DateTimeFormatOptions` object or a configured `dateFormats` name. The bare inline specs `date` / `time` / `datetime` map to sensible default styles.',
      example: `i18n.d(new Date(2024, 0, 15), { dateStyle: 'medium' })  // "Jan 15, 2024"
i18n.d(post.publishedAt, 'short')            // named dateFormats entry
i18n.d('2024-01-15T12:00:00Z', { timeZone: 'UTC', dateStyle: 'long' })`,
      mistakes: [
        'Passing a value that `new Date()` cannot parse — guard upstream; an invalid date formats as "Invalid Date"',
        'Expecting a fixed timezone — without `timeZone` in options, formatting uses the runtime timezone (pass `timeZone: "UTC"` for deterministic SSR/test output)',
      ],
      seeAlso: ['createI18n', 'n', 'rt'],
    },
    {
      name: 'rt',
      kind: 'function',
      signature:
        '(value: number, unit: Intl.RelativeTimeFormatUnit, options?: Intl.RelativeTimeFormatOptions | string) => string',
      summary:
        'Format a relative time for the current locale via `Intl.RelativeTimeFormat`. Reactive + memoized. Negative values are past, positive are future. Pass `{ numeric: "auto" }` for "yesterday"/"tomorrow" phrasing.',
      example: `i18n.rt(-3, 'day')                     // "3 days ago"
i18n.rt(2, 'hour')                     // "in 2 hours"
i18n.rt(-1, 'day', { numeric: 'auto' })// "yesterday"`,
      mistakes: [
        'Forgetting the unit argument — `rt` needs an explicit `Intl.RelativeTimeFormatUnit` (e.g. "day", "hour")',
        'Computing the delta in the wrong sign — negative is past ("ago"), positive is future ("in …")',
      ],
      seeAlso: ['createI18n', 'n', 'd'],
    },
    {
      name: 'l',
      kind: 'function',
      signature: '(values: Iterable<string>, options?: Intl.ListFormatOptions | string) => string',
      summary:
        'Join a list for the current locale via `Intl.ListFormat` ("a, b, and c" / "a, b und c"). Reactive + memoized per (locale, options). `options` is an `Intl.ListFormatOptions` object (`type: "conjunction" | "disjunction" | "unit"`, `style: "long" | "short" | "narrow"`) or a configured `listFormats` name. Inline in a message: `{{items, list}}`, `{{items, list, disjunction}}`, `{{items, list, unit, narrow}}`, or `{{items, <listFormats name>}}`; inline items are coerced with `String` and nullish entries dropped.',
      example: `i18n.l(['Ann', 'Bob', 'Cy'])                      // "Ann, Bob, and Cy"
i18n.l(['tea', 'coffee'], { type: 'disjunction' }) // "tea or coffee"
// message: "Invited: {{names, list}}"
i18n.t('invited', { names: ['Ann', 'Bob'] })       // "Invited: Ann and Bob"`,
      mistakes: [
        'Joining with `items.join(", ")` — the separator and the final "and" differ per locale (`de` has no serial comma, `ja` uses "、")',
        'Passing numbers to `l()` — `Intl.ListFormat` throws on non-string items; map them through `n()` first (the inline `{{x, list}}` form coerces with `String`)',
      ],
      seeAlso: ['createI18n', 'n', 'dir'],
    },
    {
      name: 'dir',
      kind: 'function',
      signature: "(locale?: string) => 'ltr' | 'rtl'",
      summary:
        'Text direction of a locale — `"rtl"` for Arabic, Hebrew, Persian, Urdu and other right-to-left scripts, otherwise `"ltr"`. An explicit script subtag wins (`az-Arab` → rtl). Uses `Intl.Locale#getTextInfo()` where the runtime has it, then the likely script from `maximize()`, then a fixed language list. Without an argument it reads the current locale reactively.',
      example: `i18n.dir('ar')    // "rtl"
i18n.dir('en-US') // "ltr"
const direction = i18n.dir() // current locale; reactive inside JSX / effects
// e.g. useHead(() => ({ htmlAttrs: { lang: i18n.locale(), dir: i18n.dir() } }))`,
      mistakes: [
        'Reading `dir()` once at setup — like `t()`, the no-argument form reads the locale signal, so read it inside JSX / effect to follow locale switches',
      ],
      seeAlso: ['createI18n', 'l', 'localeDirection'],
    },
    {
      name: 'localeDirection',
      kind: 'function',
      signature: "(locale: string) => 'ltr' | 'rtl'",
      since: '0.60.0',
      summary:
        'The writing direction of a locale tag, without an instance: the function behind `i18n.dir(tag)`. `"rtl"` for Arabic, Hebrew, Persian, Urdu and the other right-to-left scripts, otherwise `"ltr"`; an explicit script subtag wins (`az-Arab` → rtl, `ku-Latn` → ltr), and a malformed tag is judged by its first subtag. Pure, never throws, no reactivity. Available from both `@pyreon/i18n` and `@pyreon/i18n/core`. `@pyreon/zero` uses it for `<html dir>`.',
      example: `localeDirection('ar-EG') // "rtl"
localeDirection('en')    // "ltr"
useHead(() => ({ htmlAttrs: { dir: localeDirection(locale()) } }))`,
      mistakes: [
        'Building your own list of RTL languages — it misses scripts (`az-Arab`, `pa-Arab`) and languages whose script decides (`ku` is ltr in Latin, rtl in Arabic); this reads the CLDR likely script',
      ],
      seeAlso: ['dir'],
    },
    {
      name: 'I18nProvider',
      kind: 'component',
      signature: '(props: I18nProviderProps) => VNodeChild',
      summary:
        'Context provider that makes an i18n instance available to descendant components via `useI18n()`, and provides the app\'s one locale source (`provideLocaleSource` from `@pyreon/core`) with the instance\'s locale (an outer source\'s time zone is kept), so `@pyreon/format`, `@pyreon/time`, `@pyreon/calendar` and any other reader below follow `i18n.locale` with no bridge code. Only available from the full `@pyreon/i18n` entry, not from `/core`.',
      example: `<I18nProvider value={i18n}>
  <App />
</I18nProvider>`,
      mistakes: [
        'The prop is `value` — `<I18nProvider value={i18n}>`, NOT `i18n={…}` / `instance={…}`. A wrong prop name leaves the context null and every `useI18n()` below throws.',
        'Importing it from `@pyreon/i18n/core` — the provider (and `useI18n` / `Trans`) is JSX and lives ONLY in the full `@pyreon/i18n` entry; `/core` is framework-agnostic.',
        'Adding `provideLocale(() => i18n.locale())` next to it — the provider already provides the locale source every formatter reads',
      ],
      seeAlso: ['provideI18n', 'useI18n', 'createI18n'],
    },
    {
      name: 'provideI18n',
      kind: 'function',
      signature: '(i18n: I18nInstance) => void',
      summary:
        'The function form of `<I18nProvider>`: called in the body of a component, it makes `i18n` the instance `useI18n()` and `<Trans>` use below. From the full `@pyreon/i18n` entry, like the component. In source that is also compiled for iOS and Android use the component.',
      example: `function Layout(props: { children?: VNodeChild }) {
  provideI18n(i18n)

  return <main>{props.children}</main>
}`,
      seeAlso: ['I18nProvider', 'useI18n', 'createI18n'],
    },
    {
      name: 'useI18n',
      kind: 'hook',
      signature: '() => I18nInstance',
      summary:
        'Consume the nearest `I18nProvider` value. Returns the same `I18nInstance` with `t`, `locale`, `addMessages`, etc. Only available from the full `@pyreon/i18n` entry.',
      example: `const { t, locale } = useI18n()
return <div>{t('greeting', { name: 'User' })}</div>`,
      mistakes: [
        'Calling it with no `<I18nProvider>` ancestor — it THROWS (`useI18n() must be used within an <I18nProvider>`); the context default is null. Wrap the tree in a provider.',
        'Destructuring `{ locale }` and reading it as a value — `locale` is a SIGNAL; call `locale()` to read (and track) the current locale, and `locale.set("fr")` to change it. Destructuring the instance itself is fine — `t`/`n`/`d`/`rt` are stable bound functions (this is NOT the reactive-props destructure trap).',
        'Reaching for the raw `I18nContext` (`useContext(I18nContext)`) instead of `useI18n()` — `I18nContext` is exported so `<I18nProvider>` and advanced consumers (a custom provider wrapper, a compat-layer bridge) can read/write it directly, but it returns `I18nInstance | null` (no throw-on-missing) where `useI18n()` throws a clear error; prefer `useI18n()` in ordinary components',
      ],
      seeAlso: ['I18nProvider', 'createI18n', 'I18nContext'],
    },
    {
      name: 'Trans',
      kind: 'component',
      signature: '(props: TransProps) => VNodeChild',
      summary:
        'Rich text interpolation component. Translates `i18nKey` (with `values`) then maps `<tag>…</tag>` segments in the result to the `components` map, whose values are `(children) => VNode` functions. `t` is optional — when omitted, `<Trans>` reads the instance from the nearest `<I18nProvider>` via `useI18n()`. Use for translations that contain markup (bold, links, etc.) that cannot be expressed as plain string interpolation.',
      example: `// Message "action": "Please <link>click here</link> to continue"
// t is read from <I18nProvider> automatically:
<Trans i18nKey="action" components={{ link: (c) => <a href="/next">{c}</a> }} />`,
      mistakes: [
        'Using `key` instead of `i18nKey` — `key` is reserved by JSX for reconciliation and will not reach Trans',
        'Passing a VNode as a components value (`{ link: <a/> }`) — values must be functions `(children) => VNode`',
        'Rendering `<Trans>` outside an `<I18nProvider>` without a `t` prop — it throws; either wrap in a provider or pass `t`',
      ],
      seeAlso: ['createI18n', 'useI18n'],
    },
    {
      name: 'interpolate',
      kind: 'function',
      signature:
        '(template: string, values?: InterpolationValues, options?: { format?: (value: unknown, spec: string) => string }) => string',
      summary:
        'Pure string interpolation — replaces `{{name}}` placeholders with values from the map (ReDoS-safe single-pass regex). Available from both entries. Use directly when you need interpolation without the full i18n instance (e.g. server-side email templates). The optional `options.format` resolver handles inline `{{val, spec}}` specs — the i18n instance supplies one bound to its locale + formatters; a bare call has none.',
      example: `interpolate('Hello, {{name}}!', { name: 'World' })  // 'Hello, World!'`,
      mistakes: [
        'Expecting a missing value to blank the placeholder — an `undefined`/absent value leaves the LITERAL `{{key}}` in the output (not an empty string). Make the `values` keys match the placeholders.',
        'Expecting bare `interpolate()` to FORMAT inline specs — without `options.format`, `interpolate("{{amount, currency}}", { amount: 9.99 })` returns `"9.99"` (unformatted); the spec is ignored. Use `i18n.t()` (which binds the locale-aware formatter) for `{{amount, currency}}`-style output.',
        'Expecting arbitrary placeholder text — only a single `{{word}}` token (`\\w+`) is a placeholder; `{{not a key}}` (spaces/punctuation) is left literal by design. Object values are `JSON.stringify`d; a non-serializable value renders the raw placeholder + a dev warning.',
      ],
      seeAlso: ['createI18n', 'resolvePluralCategory', 'parseRichText'],
    },
    {
      name: 'resolvePluralCategory',
      kind: 'function',
      signature: '(locale: string, count: number, customRules?: PluralRules) => string',
      summary:
        'Resolve the CLDR plural category for a `count` in a `locale` — returns one of `"zero"` / `"one"` / `"two"` / `"few"` / `"many"` / `"other"`. Uses `customRules[locale](count)` if provided, else a per-locale-memoized `Intl.PluralRules` (construction is the dominant cost; `.select()` is cheap), falling back to `count === 1 ? "one" : "other"` only when `Intl.PluralRules` is unavailable. Exported from both `@pyreon/i18n` and `@pyreon/i18n/core`; it is the primitive `t()` uses internally to pick a `_one`/`_other`/… suffix.',
      example: `resolvePluralCategory('en', 1)   // "one"
resolvePluralCategory('en', 5)   // "other"
resolvePluralCategory('ru', 2)   // "few"  (Russian)
resolvePluralCategory('ar', 0)   // "zero" (Arabic)`,
      mistakes: [
        'Treating the return as a count-based boolean — it is a locale-specific CLDR CATEGORY, not `count === 1`. English collapses to one/other, but Russian/Arabic/Polish return few/many/two/zero; branch on the returned string, do not re-derive from `count`.',
        'Assuming the same categories across locales — `resolvePluralCategory("en", 0)` is `"other"` while `resolvePluralCategory("ar", 0)` is `"zero"`. Design your message keys around the categories the TARGET locale actually produces.',
      ],
      seeAlso: ['createI18n'],
    },
    {
      name: 'preferredLocales',
      kind: 'function',
      signature: '() => string[]',
      since: '0.56.0',
      summary:
        "The user's preferred locales, most preferred first, as BCP 47 tags with conventional casing (`['cs-CZ', 'en-US']`): web `navigator.languages`, iOS `Locale.preferredLanguages` (a per-app language set in Settings comes first), Android `LocaleList.getDefault()` (a per-app locale comes first). `_` reads as `-`, Unicode extensions (`-u-mu-celsius`) are dropped, unparseable entries and repeats removed. Synchronous, so the starting locale is chosen before the first render. A SNAPSHOT, not a signal: read it once at start and let the app own `i18n.locale`. In a browser Web Worker it reads the worker's `navigator.languages`. For client-only (SPA, Web Worker) and native starts: on the server it returns `[]` and warns once in development (even though Node, Bun and Deno define a `navigator`: its list is the server's own locale), so a server-rendered app picks its locale from the REQUEST (`@pyreon/zero`'s `zero({ i18n })` negotiation, the same `matchLocale` over `Accept-Language`, carried in the URL) and starts the client from the server's choice (`createI18n({ locale: routeLocale })`). Lowers natively (PMTC) to `PyreonLocales.preferred()`. Available from both `@pyreon/i18n` and `@pyreon/i18n/core`.",
      example: `const i18n = createI18n({
  locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'),
  messages,
})`,
      mistakes: [
        'Passing `preferredLocales()[0]` straight to `createI18n({ locale })` — the first preference is often a locale the app does not ship (`de-AT`), and `t()` then falls back key by key. Pass the list through `matchLocale(preferredLocales(), supported, defaultLocale)`.',
        'Using it to choose the locale of a server render — the server has no device and returns `[]`, so the server renders the default while the hydrating client may pick another (a hydration mismatch). For SSR / SSG, let the server pick from the request with `@pyreon/zero`\'s `zero({ i18n })` negotiation (the same `matchLocale` over `Accept-Language`, carried in the URL) and bind the instance to the routed locale: `createI18n({ locale: routeLocale, … })`.',
        'Expecting it to update when the system language changes — it is a snapshot. iOS relaunches the app and Android recreates the activity on a language change, so the next start reads the new list; an in-app choice made through `i18n.locale.set()` is the app\'s to keep.',
        'Reaching for `navigator.language` or `Intl.DateTimeFormat().resolvedOptions().locale` in shared code — neither lowers to iOS / Android; `preferredLocales()` does.',
      ],
      seeAlso: ['matchLocale', 'createI18n'],
    },
    {
      name: 'matchLocale',
      kind: 'function',
      signature: '<T extends string>(requested: readonly string[], supported: readonly T[], defaultLocale: T) => T',
      since: '0.56.0',
      summary:
        'Pick the best of the app\'s `supported` locales for the user\'s `requested` list (most preferred first), or `defaultLocale`, following the Unicode CLDR data behind ICU\'s LocaleMatcher. The user\'s order comes first: each preference takes its closest supported locale, ranked: the exact tag (first the raw strings, ASCII case-insensitive, so a configured identifier that is no BCP 47 tag such as `x-pirate` still matches itself and takes no part in the rest); the same language, script and region (a bare `en` is `en-US`, `pt` is `pt-BR`, `zh-TW` is `zh-Hant-TW`); a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`, `zh-MO` → `zh-HK`); the region-less language (`es` for `es-MX`); a sibling under the same parent (`en-GB` for `en-AU`); the likely region (`en-US` for `en-CA`), then any other region; ties keep `supported` order. Scripts are compared after adding the likely script (`zh-TW` Traditional, `sr` Cyrillic, `sr-ME` Latin), and another script of the same language is accepted only when no preference matches in its own. CLDR language aliases apply on both sides (`iw`=`he`, `in`=`id`, `tl`=`fil`, `mo`=`ro`, `sh`=`sr-Latn`, `cmn`=`zh`), and `nb`/`no` match each other after every match in the language itself. Case-insensitive, `_` reads as `-`, extensions ignored, a tag with a non-ASCII character matched exactly only, an empty subtag in a requested tag (`en-`, `en--US`) skipped, never throws. Returns the `supported` entry exactly as written, typed as their union. Natively the result is a String, as on the web: a string-union list (`const LANGS: Lang[]`) or default, an enum there, is passed as its member strings; writing the result into a `signal<Lang>` converts it into the enum by its raw value (a non-member string gives the union\'s first member natively). Same argument order as `Intl.LocaleMatcher` / `@formatjs/intl-localematcher` `match()`. Lowers natively (PMTC) to `PyreonLocales.match(…)`: the data tables are generated from one TS source and all three implementations run one 105-case table. Imported alone, `matchLocale` is about 1.7 KB gzip with its CLDR tables; it tree-shakes away from an app that does not call it.',
      example: `matchLocale(['zh-Hant-TW', 'en'], ['en', 'zh-Hans', 'zh-Hant'], 'en') // => 'zh-Hant'
matchLocale(['es-MX'], ['en', 'es-ES', 'es-419'], 'en')              // => 'es-419'
matchLocale(['en-AU'], ['en-US', 'en-GB'], 'en-US')                  // => 'en-GB'
matchLocale(['pt'], ['pt-PT', 'pt-BR'], 'pt-PT')                     // => 'pt-BR'
matchLocale(['nb-NO'], ['en', 'no'], 'en')                           // => 'no'
matchLocale(['de-AT'], ['en', 'cs'], 'en')                           // => 'en'`,
      mistakes: [
        'Listing a bare language and expecting every script of it — `zh` is Simplified (its likely script), so a `zh-TW` user is matched to `zh-Hant` first when you ship it; ship `zh-Hant` for Traditional readers.',
        'Relying on `supported` order to pick a regional variant — order only breaks ties between equally close candidates; CLDR parents and likely regions decide first (`pt` gets `pt-BR` even when `pt-PT` is listed first, `es-MX` gets `es-419` over `es-ES`).',
        'Building the `supported` list from a prop, a signal or a function call inside a natively-compiled component — iOS seeds `createI18n` in a stored-property initializer that cannot see the component, so PMTC reads every `matchLocale` argument at compile time: a literal, or a `const` (module-level or in the component) holding one; `requested` may be `preferredLocales()`. Anything else is named in a warning and not lowered on either target.',
        "Casting a default that is no member of the union into it in natively-compiled code (`lang.set(matchLocale(tags, LANGS, 'xx') as Lang)`) — the web keeps `'xx'`, but natively the union is an enum with no case for it, so the raw-value lookup gives the union's first member. Keep the default a member of `supported`.",
      ],
      seeAlso: ['preferredLocales', 'createI18n'],
    },
    {
      name: 'parseRichText',
      kind: 'function',
      signature: '(text: string) => (string | { tag: string; children: string })[]',
      summary:
        'The low-level parser behind `<Trans>` — splits a translated string into an array of plain-text segments and `{ tag, children }` rich parts, matching flat `<tag>content</tag>` runs (regex `/<(\\w+)>([^<]*)<\\/\\1>/g`). Exported for advanced callers that map rich segments to something other than JSX (e.g. terminal ANSI, a native renderer). Most apps should use `<Trans>` instead.',
      example: `parseRichText("Hello <bold>world</bold>, <link>here</link>")
// ["Hello ", { tag: "bold", children: "world" }, ", ", { tag: "link", children: "here" }]`,
      mistakes: [
        'Expecting NESTED tags to parse — the children class is `[^<]*`, so `<b><i>x</i></b>` does NOT match as a nested structure; keep rich tags flat and non-overlapping.',
        'Using hyphenated tags or attributes — tag names are `\\w+` only; `<my-tag>` / `<a href="…">` won\'t match. Use plain single-word tags (`<link>`, `<bold>`) and map them in `<Trans components>`.',
        'Reaching for it when `<Trans>` suffices — `parseRichText` returns data, not VNodes; `<Trans>` does the parse AND the component mapping. Use this only for non-JSX render targets.',
      ],
      seeAlso: ['Trans', 'interpolate'],
    },
    {
      name: 'MessageKeys',
      kind: 'type',
      signature: 'type MessageKeys<M> // dot-path key union of a messages object, plural suffixes collapsed',
      summary:
        "The dot-path key union of a messages object — every translatable key, nested keys joined with '.', plural suffixes (_one/_other/_zero/_two/_few/_many) COLLAPSED to their base key (you call `t('items', { count })`, not `t('items_one')`). Recursion is depth-capped at 6 nesting levels; over an index-signature `TranslationDictionary` it degrades gracefully to `string`. Foundation of the opt-in typed instance: `createI18n<typeof en>(...)`. Type-only, zero runtime bytes.",
      example: `const en = {
  greeting: 'Hello {{name}}',
  nav: { home: 'Home', about: 'About' },
  items_one: '{{count}} item',
  items_other: '{{count}} items',
} as const
type Keys = MessageKeys<typeof en> // 'greeting' | 'nav.home' | 'nav.about' | 'items'`,
      mistakes: [
        "MessageKeys over a messages object TYPED as `TranslationDictionary` (or any index signature) gives `string` — the literal keys are erased; pass `typeof en` of a literal object (values may widen, keys survive without `as const`; params extraction needs `as const`)",
        "Raw plural-suffixed keys ('items_one') are deliberately NOT in the union — call the BASE key with `{ count }` and the runtime picks the form",
        'Namespaced keys ("auth:errors.invalid") are not derivable — namespaces load at runtime; the typed instance accepts any `ns:key` string unchecked',
        'A legit key that merely ENDS in a plural suffix (`phase_one`) collapses too — rename it if that is unwanted',
        'Trees deeper than 6 levels contribute no keys past the cap (documented recursion guard) — flatten pathological nesting',
      ],
      seeAlso: ['TranslationParams', 'TypedTranslationKey', 'createI18n'],
    },
    {
      name: 'TranslationParams',
      kind: 'type',
      signature: 'type TranslationParams<M, K extends string> // {{param}} names of the message at key K',
      summary:
        "Derive the interpolation params of ONE message: the `{{param}}` names in the message literal (inline format specs like `{{amount, currency}}` contribute the name before the comma), plus `count: number` when the key resolves through plural suffixes. Requires LITERAL message values (`as const`) — over widened `string` values it degrades to the loose `InterpolationValues` record. Type-only, zero runtime bytes.",
      example: `const en2 = { greeting: 'Hi {{name}}', items_other: '{{count}} items' } as const
type P1 = TranslationParams<typeof en2, 'greeting'> // { name: InterpolationValue }
type P2 = TranslationParams<typeof en2, 'items'>    // { count: number }`,
      mistakes: [
        'Without `as const` the message VALUES widen to `string` and params degrade to `InterpolationValues` — the literal is what carries the `{{param}}` names',
        'It derives from ONE locale\'s messages — a param present only in another locale\'s translation is invisible; keep placeholder parity across locales',
        'Unknown keys degrade to `InterpolationValues` rather than erroring — pair with `MessageKeys` for key checking',
      ],
      seeAlso: ['MessageKeys', 'createI18n'],
    },
    {
      name: 'TypedTranslationKey',
      kind: 'type',
      signature: 'type TypedTranslationKey<M> // MessageKeys<M> | `${string}:${string}`, degrading to string',
      summary:
        "The key type a TYPED i18n instance accepts: the derived `MessageKeys` union PLUS any `namespace:key` string (namespaced lookups stay unchecked — namespaces load at runtime). This is what `createI18n<typeof en>()` plugs into `I18nInstance<TKey>`; when the messages type carries no literal keys it degrades to plain `string`, so untyped usage is byte-identical. Type-only, zero runtime bytes.",
      example: `const en3 = { nav: { home: 'Home' } } as const
const i18n = createI18n<typeof en3>({ locale: 'en', messages: { en: en3 } })
i18n.t('nav.home')          // ✓ autocompleted + checked
i18n.t('auth:errors.bad')   // ✓ namespaced — unchecked by design`,
      mistakes: [
        'Expecting namespaced keys to be typo-checked — any `ns:key` string is accepted (runtime-loaded namespaces cannot be enumerated at compile time)',
        'Reading a typed instance back through `useI18n()` — context erases the key type (returns `I18nInstance<string>`); keep a module-level typed instance for typed `t`',
      ],
      seeAlso: ['MessageKeys', 'createI18n', 'useI18n'],
    },
  ],
  gotchas: [
    {
      label: 'Two entry points',
      note: '`@pyreon/i18n` includes JSX components (Trans, I18nProvider, useI18n) and depends on `@pyreon/core`. `@pyreon/i18n/core` is framework-agnostic with only `@pyreon/reactivity` as a dependency — use it for backends and edge workers.',
    },
    {
      label: 'Plural suffixes + _zero + context',
      note: 'Pluralization uses `_one`/`_other` key suffixes (e.g. `items_one`, `items_other`) selected by `count`. `count === 0` tries an explicit `_zero` form first (so English can say "No items"). `context` (gender/variant) combines with plurals: `t(key, { context: "male", count: 1 })` tries `key_male_one` → `key_male` → `key_one` → `key`. Custom plural rules can be provided for non-English languages.',
    },
    {
      label: 'Formatters are reactive + memoized',
      note: '`n()`/`d()`/`rt()`/`l()`/`dir()` read the locale signal, so read them inside reactive scopes (JSX/effect) to re-format on locale change. The underlying `Intl.*Format` instances are memoized per (locale, options) — repeated calls in a rendered list are cheap. Configure reusable named formats via `numberFormats`/`dateFormats`/`relativeTimeFormats`/`listFormats` and reference them by name (`n(9.99, "currency")`) or inline (`"{{amount, currency}}"`).',
    },
    {
      label: 'Reserved value keys',
      note: '`count`, `context`, and `defaultValue` in the `t()` values object are interpreted as options (not interpolated as `{{context}}` unless the translation literally references them). `defaultValue` is returned (interpolated) when the key is missing, before the key-as-fallback.',
    },
    {
      label: 'Namespace deduplication',
      note: 'Concurrent calls to `loadNamespace` for the same locale+namespace share a single fetch — the second call awaits the first, not a duplicate request.',
    },
    {
      label: 'Devtools',
      note: 'Import `@pyreon/i18n/devtools` for a WeakRef-based registry of live i18n instances. Tree-shakeable — zero cost unless imported.',
    },
  ],
})
