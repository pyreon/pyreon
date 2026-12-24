---
'@pyreon/core': minor
'@pyreon/ambient': minor
'@pyreon/calendar': patch
'@pyreon/format': patch
---

One source for the active locale and time zone: `provideLocaleSource` and `useLocaleSource` in `@pyreon/core`.

A `LocaleSource` is a set of optional, read-only accessors (`locale`, `timeZone`). The package that owns the locale provides it; every reader treats each field as optional and keeps its own default when it is absent, so each package still works alone and no package depends on a sibling. Owner-based on the client, request-scoped on a server.

- `provideLocaleSource(source)` merges over the nearest outer source. An absent field is inherited.
- The provided values are checked once, in core. Tags are canonical (`de_DE` reads as `de-DE`); a malformed tag, or one over 100 characters, reads as `en`, and an unknown or empty zone as `UTC`, with a development warning. `@pyreon/calendar` used to throw a `RangeError` on a bad tag.
- `@pyreon/ambient`'s `provideLocale` and `provideTimeZone` are now providers of that source, and `locale()` and `timeZone()` read it, so `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow whichever package provides it. `provideLocale(string)` and `provideTimeZone(string)` no longer throw on a bad value.

`@pyreon/calendar` captures the locale source when a calendar is created, so its range, week start and title follow the source even when read from an event handler, outside any component scope.

Error messages of `@pyreon/ambient` and `@pyreon/format` cut a quoted bad value to 40 characters.

Upgrade: manual — `provideLocale` and `provideTimeZone` no longer throw on a bad string, and an empty provided zone reads as `UTC` instead of the runtime's zone.
