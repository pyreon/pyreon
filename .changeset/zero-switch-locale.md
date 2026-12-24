---
'@pyreon/zero': minor
'@pyreon/i18n': patch
'@pyreon/cli': minor
---

`@pyreon/zero`: the routed locale is the app's one locale source, and `setLocale(locale, config)` is `switchLocale(locale)`.

- `switchLocale(tag)` replaces `setLocale(tag, config)`: it reads the config `zero({ i18n })` registered, so the second argument is gone, and it returns a `Promise` that settles with the navigation. The old name collided with `@pyreon/ambient`'s `setLocale(tag)`.
- Only a configured locale is written. The promise of `switchLocale` rejects with a `[Pyreon]` error for any other tag, and when no `zero({ i18n })` is configured. It never throws from the call. A navigation that is refused or fails resolves, and stores nothing: the choice is stored once the page in the new locale is there, also when a click on a link in that locale replaced the navigation. If the tag comes from a form or a URL, check it first or handle the rejection.
- On the server `switchLocale` does nothing (with a development warning): the request URL decides the locale. `setLocale` used to write the fallback `localeSignal`; write that with `localeSignal.set(tag)` if you relied on it.
- With `zero({ i18n })`, every page is wrapped in a provider of the routed locale: `routeLocale`, a new export, is that locale as a `Signal<string>` (read: `useLocale()`; `set`/`update`: `switchLocale`). `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow the URL, and `createI18n({ locale: routeLocale, messages })` binds an i18n instance to it (also at module level on a server: every read while a page renders is that request's URL). Reading it runs an effect again only when the locale changes, not on every navigation. This replaces the `effect(() => i18n.locale.set(useLocale()))` recipe.
- With `zero({ i18n })`, zero writes `<html lang dir>` from the routed locale (only ever a configured locale, as a canonical tag: `pt_BR` is `pt-BR`; an unknown URL prefix is the default locale). A `useHead({ htmlAttrs: { lang } })` of your own still wins. Both come from zero's `createApp`; a server entry of your own that renders without it must provide them (recipe in the zero docs, 'The routed locale is the app's locale').
- In a route loader, take the locale from `ctx.path`: `extractLocaleFromPath(path)` now works with only a path and uses the `zero({ i18n })` config. `useLocale()`, `routeLocale` and a bound `t()` do not answer for the page a loader runs for; reading them there warns in development, as do `formatNumber()` and `locale()` (in a browser up to the loader's first `await`).
- `switchLocale` and `extractLocaleFromPath` keep a trailing slash (`/de/about/` → `/cs/about/`).
- `switchLocale` on a page with no router (an islands-only page) loads the localized page; `setLocale` changed only the address bar.
- `<Meta origin>` generates the hreflang alternates from the registered `zero({ i18n })` config when no `i18n` prop is passed. It writes none when `alternateLocales` is passed, when the canonical is on another site, or when `autoCanonical` is off. Without an `origin` nothing changes (search engines ignore relative hreflang). A trailing slash on `origin` no longer gives a double slash.

`@pyreon/i18n` exports `localeDirection(tag)` from its main and `/core` entries: the writing direction of a locale tag (`'rtl'` for Arabic, Hebrew, Persian, Urdu and the other right-to-left scripts).

`@pyreon/cli`: `pyreon upgrade` gains the `zero-switch-locale` and `zero-remove-i18n-routing` codemods.

Upgrade: codemod zero-switch-locale
