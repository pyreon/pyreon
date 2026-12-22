---
'@pyreon/zero': minor
---

`@pyreon/zero/server` no longer exports `i18nRouting()`. It was deprecated and did nothing: `zero({ i18n })` negotiates the locale (cookie, then `Accept-Language`) in `zero dev` and in production. Remove the plugin call from `vite.config` and put any of its options (`detectLocale`, `cookieName`, `strategy`) in `zero({ i18n })`.

Upgrade: codemod zero-remove-i18n-routing
