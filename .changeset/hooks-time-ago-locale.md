---
'@pyreon/hooks': minor
---

`useTimeAgo` writes its text in the language of the nearest locale source (an `<I18nProvider>`, `provideLocale`, zero's locale routing) and follows a switch. Without a source it stays English, and your own `formatter` still wins.

Upgrade: manual — under a locale source other than English the default text is no longer English. Pass a `formatter` to keep your own wording.
