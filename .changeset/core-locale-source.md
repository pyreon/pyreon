---
'@pyreon/core': minor
'@pyreon/ambient': minor
'@pyreon/calendar': patch
---

One locale source for every package: `provideLocaleSource`, `useLocaleSource` and `documentLocale` in `@pyreon/core`.

The active locale used to be modelled separately by zero's routing, `@pyreon/i18n`, `@pyreon/ambient` (read by `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar`) and the `<html lang>` attribute, and an app bridged them by hand. Core now holds one slot, the same way it holds the colour mode: a `LocaleSource` is a set of optional accessors (`locale`, `timeZone`, `dir`, `switchTo(tag)`, `translate(key, params)`). The package that owns the locale provides it; every reader treats each field as optional and keeps its own default when it is absent, so each package still works alone and no package depends on a sibling. Owner-based on the client, request-scoped on a server.

- `provideLocaleSource(source)` merges over the nearest outer source. `timeZone` is inherited; `dir`, `switchTo` and `translate` are inherited only when `locale` is, because they describe the outer locale.
- `documentLocale()` returns the page's `<html lang>` as a canonical BCP 47 tag, or `undefined` on a server, when the attribute is absent, or when it is not a valid tag.
- `@pyreon/ambient` reads the source first and provides it: `provideLocale(tag)` and `provideTimeZone(zone)` are now providers of the core source, so `locale()` and `timeZone()` (and through them format, time and calendar) follow whichever package provides it. Its own contexts are gone; no public type changed.

`@pyreon/calendar` captures the locale source when a calendar is created, so its range, week start and title follow the source even when read from an event handler, outside any component scope.

Behaviour change: with no provided source and no `setLocale`, ambient's `locale()` on the client now reads the page's `<html lang>` before `navigator.language`. An app whose `index.html` declares `lang="en"` (every create-zero scaffold does) now formats with `en` on the client where it used to format with the browser's language. That matches what the server rendered, so an unprovided client root (an island) no longer hydrates a different locale. To keep the old behaviour, remove `lang` from `<html>` or call `setLocale(navigator.language)` at startup.

Upgrade: manual — ambient readers with no provider now read `<html lang>` before `navigator.language`; set `lang` to the locale you want, or call `setLocale(navigator.language)` at startup to keep the browser language.
