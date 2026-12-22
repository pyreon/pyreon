---
'@pyreon/zero': minor
'@pyreon/i18n': patch
'@pyreon/cli': minor
---

`@pyreon/zero`: the routed locale is the app's one locale source, and `setLocale(locale, config)` is `switchLocale(locale)`.

- `switchLocale(tag)` replaces `setLocale(tag, config)`: it reads the config `zero({ i18n })` registered, so the second argument is gone, and it returns a `Promise` that settles with the navigation. The old name collided with `@pyreon/ambient`'s `setLocale(tag)`.
- Security: only a configured locale is ever written. `switchLocale` throws a `[Pyreon]` error for any other tag (`setLocale` wrote it into the locale cookie and the URL, so a value from a form or a URL could add a cookie attribute or steer the navigation), and it throws when no `zero({ i18n })` is configured. The cookie now carries `SameSite=Lax`, and `Secure` on https. A current path that starts with `//` stays a path on this site.
- On the server `switchLocale` does nothing (with a development warning): the request URL decides the locale. `setLocale` used to write the fallback `localeSignal`; write that with `localeSignal.set(tag)` if you relied on it.
- With `zero({ i18n })`, every page is wrapped in a provider of the routed locale: `routeLocale`, a new export, is that locale as a `LocaleSource` (`locale`, `dir`, `switchTo`). `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow the URL, and `createI18n({ locale: routeLocale, messages })` binds an i18n instance to it (safe at module level on a server: every read is the request's URL). This replaces the `effect(() => i18n.locale.set(useLocale()))` recipe.
- With `zero({ i18n })`, zero writes `<html lang dir>` from the routed locale (only ever a configured locale: an unknown URL prefix is the default locale). A `useHead({ htmlAttrs: { lang } })` of your own still wins.
- `<Meta origin>` generates the hreflang alternates from the registered `zero({ i18n })` config when no `i18n` prop is passed. Without an `origin` nothing changes (search engines ignore relative hreflang).

`@pyreon/i18n` exports `localeDirection(tag)` from its main and `/core` entries: the writing direction of a locale tag (`'rtl'` for Arabic, Hebrew, Persian, Urdu and the other right-to-left scripts).

`@pyreon/cli`: `pyreon upgrade` gains the `zero-switch-locale` and `zero-remove-i18n-routing` codemods.

Upgrade: codemod zero-switch-locale
