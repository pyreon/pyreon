---
'@pyreon/i18n': minor
'@pyreon/reactivity': minor
'@pyreon/zero': patch
---

`@pyreon/i18n` joins the one locale source, and a module-level instance is safe on a server.

- `<I18nProvider>` provides the app's locale source (`provideLocaleSource` from `@pyreon/core`) with the instance's locale, `dir`, `switchTo` and `translate`. `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` read it through `@pyreon/ambient`, so `i18n.locale.set('de')` now also moves `<DateTime>`, `<Num>`, the formatters and calendars below the provider. Remove a `provideLocale(() => i18n.locale())` you wrote next to the provider; it is harmless but redundant. An app that set ambient's `setLocale` to something different from the i18n locale now formats in the i18n locale below `<I18nProvider>`.
- `createI18n({ locale })` takes a tag, which the instance owns, or a locale source it follows (`{ locale, timeZone?, switchTo? }`, the `I18nLocaleSource` type). With a source, every read goes to it, `i18n.locale.set(tag)` calls `switchTo` (a read-only source throws a `[Pyreon]` error), and `d()` and inline `{{x, date}}` format in the source's `timeZone`.
- An instance created with a tag keeps its locale per request on a server: `i18n.locale.set()` during a request changes that request only; outside a request it sets the default every request starts from. A module-level instance used to share one locale across every concurrent request.
- `i18n.translate(key, values?)` is `t()` without a fallback: `undefined` when the key is missing, no warning, no `onMissingKey`.
- `i18n.timeZone` is the bound source's zone accessor, or `undefined`.
- `loadedNamespaces` is now a plain accessor `() => Set<string>` (it was a `Computed`): a computed cached the namespaces of the locale it last read, which on a server is another request's. Calling it is unchanged.
- Security: a locale passed to a `loader` may contain only letters, digits, `-` and `_` (up to 64 characters). Anything else (`..`, `/`, `\`, `%`, NUL) rejects `loadNamespace` with a `[Pyreon]` error before the loader runs, so a locale taken from a URL, cookie or header cannot steer a `import(\`./locales/${locale}/…\`)` path. Match such a locale against your supported locales with `matchLocale` before setting it.

`@pyreon/reactivity` exports `requestScopedSignal(base)`, moved from `@pyreon/zero`: a module-level signal that is per request while a server request is active and `base` everywhere else. Each facade's per-request entry is keyed by its base signal, so two facades can never share one. zero's theme and locale signals use it from there.

The native (PMTC) warning for a non-literal `createI18n` locale now says a locale source is web-only and names the literal or `matchLocale(preferredLocales(), …)` alternative.

Upgrade: manual — `loadedNamespaces` is an accessor (call sites unchanged; a type that named `Computed<Set<string>>` needs `() => Set<string>`); a loader receives only path-safe locales; formatters below `<I18nProvider>` follow the i18n locale.
