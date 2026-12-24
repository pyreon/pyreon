---
'@pyreon/i18n': minor
'@pyreon/reactivity': minor
'@pyreon/zero': patch
---

`@pyreon/i18n` joins the one locale source, and a module-level instance has one locale per request on a server.

- `<I18nProvider>` provides the app's locale source (`provideLocaleSource` from `@pyreon/core`) with the instance's locale. `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` read it through `@pyreon/ambient`, so `i18n.locale.set('de')` now also moves `<DateTime>`, `<Num>`, the formatters and calendars below the provider. Remove a `provideLocale(() => i18n.locale())` you wrote next to the provider; it is harmless but redundant. An app that set ambient's `setLocale` to something different from the i18n locale now formats in the i18n locale below `<I18nProvider>`.
- `createI18n({ locale })` takes a tag, which the instance owns, or a `Signal<string>` it follows (zero's `routeLocale`, or your own): `i18n.locale` is then that signal.
- An instance created with a tag keeps its locale per request on a server: `i18n.locale.set()` during a request changes that request only; outside a request it sets the default every request starts from. A browser bundle gets the plain signal (see `@pyreon/reactivity/request-scope` below), so the scoping costs a browser nothing.
- `loadedNamespaces` is now a plain accessor `() => Set<string>` (it was a `Computed`) and answers for the current locale. Calling it is unchanged.
- A `loader` gets a locale of letters, digits, `-` and `_`, up to 64 characters. `loadNamespace` rejects any other with a `[Pyreon]` error before the loader runs. Match a locale that comes from outside the app against your supported locales with `matchLocale` before you set it.
- `availableLocales` lists a locale only once messages exist for it. A failed load used to add the locale and keep an empty entry for it for good.

`@pyreon/reactivity/request-scope` (a new subpath; the main entry is unchanged) exports `requestScopedSignal(base)`, moved from `@pyreon/zero`: a module-level signal that is per request while a server request is active and `base` everywhere else. Each facade's per-request entry is keyed by its base signal, so two facades can never share one. The subpath is split by export condition: a browser resolves a build that returns `base` itself (and fails a server renderer's load loudly if it ever runs on a server), so no browser bundle carries the facade. zero's theme and locale signals use it from there, so a zero app's browser bundle no longer carries it either.

The native (PMTC) warning for a non-literal `createI18n` locale now says a bound signal is web-only and names the literal or `matchLocale(preferredLocales(), …)` alternative.

Upgrade: manual — `loadedNamespaces` is an accessor (call sites unchanged; a type that named `Computed<Set<string>>` needs `() => Set<string>`); a loader receives only locales of letters, digits, `-` and `_`; formatters below `<I18nProvider>` follow the i18n locale.
