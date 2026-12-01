---
'@pyreon/i18n': patch
'@pyreon/native-compiler': patch
'@pyreon/mcp': patch
---

An app can now start in the user's language on the web, iOS and Android. `preferredLocales()` returns the user's preferred locales, most preferred first, as normalized BCP 47 tags (web `navigator.languages`, iOS `Locale.preferredLanguages`, Android `LocaleList.getDefault()`; a per-app language comes first on both mobile platforms). `matchLocale(requested, supported, defaultLocale)` picks the best supported locale: exact tag, then parents (`zh-Hant-TW` → `zh-Hant` → `zh`), then a sibling in the same script (`pt-PT` for a `pt-BR` user), comparing likely scripts (`zh-TW` is Traditional, `sr` is Cyrillic), and another script of the same language only when no preference matches in its own. Both are exported from `@pyreon/i18n` and `@pyreon/i18n/core`.

```ts
const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
```

On iOS and Android both functions lower to the new co-located `PyreonLocales` runtime, and `createI18n({ locale: matchLocale(…) })` seeds `PyreonI18n` with the device's match. It is a snapshot read at start, not a signal. On the server `preferredLocales()` returns `[]` and warns once in development; carry an SSR locale in the URL with `@pyreon/zero`'s `i18nRouting`. Nothing existing changes: a literal `locale` emits byte-identically, and any other non-literal `locale` keeps its warning. The native compiler's reserved Swift names gain `PyreonLocales` and `PyreonLocaleTag`, so an app type with either name is emitted with a trailing `_` on iOS, as for every runtime type.
