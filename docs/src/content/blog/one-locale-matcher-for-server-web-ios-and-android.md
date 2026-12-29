---
title: "One locale matcher for server, web, iOS and Android"
description: "A reader in Mexico, your app ships es-ES and es-419: which one do they get? Most locale pickers match the exact tag and then the first language prefix, and get this wrong. How the Unicode CLDR rules decide it, a checklist for any app, and how Pyreon runs one matcher, tested by one table of 119 cases, on the server, in the browser, on iOS and on Android."
date: 2027-01-03
slug: one-locale-matcher-for-server-web-ios-and-android
tags: [i18n, javascript, ios, android]
cover: /blog/covers/one-locale-matcher-for-server-web-ios-and-android.png
---

Your app ships Spanish twice: `es-ES` for Spain and `es-419` for Latin America. A reader in Mexico opens it. Their browser says `es-MX`. Which Spanish do they get?

Most locale pickers try the exact tag, find nothing, fall back to "the first supported locale with the same language", and hand them Spain's Spanish. Pyreon's server-side detection did that too, until 0.56. The right answer is `es-419`, and the reason is written down in a public dataset you can use from any language.

This post is about choosing the starting locale well: what the rules are, where they come from, a checklist for your own app, and how Pyreon now uses the same rules everywhere it runs.

## Prefix matching gets the hard cases wrong

"Exact tag, then same language" sounds reasonable. Here is where it breaks:

| The user says | You support | Prefix matching picks | The better answer |
| --- | --- | --- | --- |
| `es-MX` | `es-ES`, `es-419` | `es-ES` (listed first) | `es-419`: Latin American Spanish |
| `zh-TW` | `zh-Hans`, `zh-Hant` | `zh-Hans` (listed first) | `zh-Hant`: Taiwan writes Traditional Chinese |
| `en-AU` | `en-US`, `en-GB` | `en-US` (listed first) | `en-GB`: Australian English follows British |
| `pt-AO` | `pt-BR`, `pt-PT` | `pt-BR` (listed first) | `pt-PT`: Angola follows European Portuguese |
| `nb-NO` | `en`, `no` | `en` (no `nb` prefix) | `no`: Bokmål and "Norwegian" are one written language |
| `iw-IL` | `he`, `en` | `en` | `he`: `iw` is the old code for Hebrew |

None of these are exotic. Every one is a real user who gets a language that is "close" instead of the one they read every day, because a supported list happened to be in a certain order.

## The rules already exist

The Unicode Common Locale Data Repository (CLDR), the dataset behind ICU, records what you need:

- **Parent locales.** `es-MX` inherits from `es-419`; `pt-AO` from `pt-PT`; `en-AU` from `en-001`, the parent of `en-GB`.
- **Likely subtags.** A bare `zh-TW` is written in Traditional script; a bare `pt` is Brazil; a bare `en` is the United States; `sr` is Cyrillic.
- **Language aliases.** `iw` is `he`, `in` is `id`, `tl` is `fil`, `mo` is `ro`, `sh` is `sr-Latn`, `cmn` is `zh`.

ICU's `LocaleMatcher` combines them into a distance between locales. Reduced to an ordered list, which is the form Pyreon ports, it reads: for each of the user's preferences, most preferred first: the exact tag, then the same region (written or likely), then a CLDR parent, then the language without a region, then a sibling under the same parent, then the likely region, then anything else in that language. Script is compared before region, so a Traditional Chinese reader is never quietly moved to Simplified while a later preference of theirs would match in their own script.

## Check your own app

Whatever framework you use:

1. **Find where the starting locale is chosen.** On the server it is usually the `Accept-Language` header; in a browser, `navigator.languages`; on a phone, the OS's preferred language list. Often it is three different pieces of code.
2. **Test the table above against it.** Six inputs, six expected outputs. If yours picks by list order, you will see it at once.
3. **Read the whole preference list, not only the first entry.** `zh-TW, en;q=0.5` against `['en', 'zh-Hans']` should give `en`, the reader's second choice in a script they read, not Simplified Chinese.
4. **Respect the header's grammar.** `q=0` means "not acceptable". `en_US` is a common spelling of `en-US`. Extensions such as `-u-ca-gregory` and private use such as `x-private` are not a language.
5. **Make the server and the client agree.** If the server renders in one locale and the client picks another, the user sees the page change language during hydration, or gets a mismatch.

## What Pyreon does

Since 0.56 there are two functions for it in `@pyreon/i18n` ([#5001](https://github.com/pyreon/pyreon/pull/5001)):

- `preferredLocales()` returns the user's preferred locales, most preferred first, as normalised BCP 47 tags: `navigator.languages` on the web (in a Web Worker too), `Locale.preferredLanguages` on iOS, `LocaleList.getDefault()` on Android, with a per-app language first on both phones.
- `matchLocale(requested, supported, defaultLocale)` picks the best supported locale by the CLDR data behind `LocaleMatcher`, as described above.

```ts
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'

const i18n = createI18n({
  locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR', 'zh-Hant'], 'en'),
  messages,
  fallbackLocale: 'en',
})
```

A few answers straight from its test table:

```ts
matchLocale(['es-MX'], ['en', 'es-ES', 'es-419'], 'en') // 'es-419'
matchLocale(['pt'], ['pt-PT', 'pt-BR'], 'pt-PT')        // 'pt-BR'
matchLocale(['nb-NO'], ['en', 'no'], 'en')              // 'no'
matchLocale(['nn'], ['en', 'no'], 'en')                 // 'en': Nynorsk is not Bokmål
matchLocale(['de-AT'], ['en', 'cs'], 'en')              // 'en': no German, so the default
matchLocale(['x-pirate'], ['en', 'x-pirate'], 'en')     // 'x-pirate': an exact identifier still matches itself
```

That last line matters for real apps: an identifier that is no BCP 47 tag (`x-pirate`, `pt-br.v2`) still matches itself exactly, so an existing configuration does not break; it takes no part in fallback matching.

Both functions tree-shake away from an app that does not call them.

## The same answer on four platforms

Here is the part we care most about. The same matcher decides in four places:

- **The server.** With `zero({ i18n })`, Pyreon Zero picks the locale of a first visit to `/`: from the locale cookie if there is one, else from `Accept-Language`, which it gives to the same `matchLocale`. It does so in production and in `zero dev`. Up to 0.55 it took the exact tag, and then the first configured locale with the same base language.
- **The browser** runs the TypeScript implementation.
- **iOS and Android.** Both calls compile to a native runtime, `PyreonLocales`, in Swift and Kotlin. Its CLDR tables are generated from the TypeScript source, so they cannot drift by hand.

And all of them answer to **one table of 119 cases** ([`locale-match-cases.ts`](https://github.com/pyreon/pyreon/blob/main/packages/fundamentals/i18n/src/tests/locale-match-cases.ts)), grouped by the rule that decides each one: scripts, Chinese regions, Portuguese, Spanish, English, aliases, Norwegian, the user's order, and input that is not quite a tag. The web suite runs it directly. A generator renders the same 119 cases into the Swift and Kotlin test suites, which run them against their ports, and the web suite fails if a rendered copy drifts from the table. A case added for one platform is a case for all of them.

## The one rule for server rendering

`preferredLocales()` reads the device, and a server has no device: there it returns `[]` and warns once in development. Calling it during a server render would make the server render the default while the client picks the user's locale, which is a hydration mismatch.

So in a server-rendered app, keep the locale in the URL (`/es-419/…`) with `zero({ i18n })`, and let the server's `Accept-Language` detection, now the same matcher, choose where a first visit lands. Use `preferredLocales()` in client-only apps, Web Workers, and on iOS and Android, where the first render already has the device's list.

## Upgrading

If you come from 0.55 or older and configure several variants of one language (`zh-Hans` and `zh-Hant`, `es-ES` and `es-419`, `en-US` and `en-GB`, `nb` and `no`), some visitors get a different locale than before. That is the point, but check it: the [upgrade guide](https://pyreon.dev/docs/upgrading-to-v1#the-server-detects-the-locale-with-matchlocale) shows which headers are answered differently, and the [i18n docs](https://pyreon.dev/docs/i18n#pick-the-starting-locale) show both functions.

Start an app that speaks your users' language from the first screen: `npm create @pyreon/zero@latest`, or `npm create @pyreon/multiplatform@latest` for iOS and Android (native targets are experimental).
