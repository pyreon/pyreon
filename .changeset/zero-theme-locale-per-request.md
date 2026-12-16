---
'@pyreon/zero': patch
---

The theme and the i18n fallback locale are per request on the server (#5069). `theme`, `setTheme`, `setSSRThemeDefault`, `localeSignal` and `setLocale` were module-level values, so a server-side write during one request (a layout calling `setTheme` from a theme cookie, `setSSRThemeDefault` from a header, `setLocale` on the server) was rendered for whichever request read them next: concurrent visitors could get each other's theme or locale. Now a write during a server request affects that request only, and a default set outside any request (at startup) is every request's default and is never overwritten by a request. The browser behaviour is unchanged.

ISR also reads a request's per-visitor mark again after a streamed page's body has been rendered, so a streamed page that read the visitor's request (a cookie through `useCookie`, `currentRequest()`) late in the render is never stored and served to another visitor.
