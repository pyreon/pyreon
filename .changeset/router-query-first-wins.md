---
'@pyreon/router': minor
'@pyreon/native-router-swift': minor
'@pyreon/native-router-kotlin': minor
---

A repeated query key keeps its FIRST value, as `URLSearchParams.get()` does.

`parseQuery`, and with it `route.query`, `to.query` in guards, `useRoute().query`, the loader context's `query` and `validateSearch`'s input, used to keep the LAST value of a repeated key. A server loader that reads its `request.url` with `URLSearchParams` gets the FIRST, so a guard and a loader could disagree on one URL: with `/t?role=admin&role=x` a guard that refuses `role === 'admin'` read `x` and approved, while the loader read `admin`. Now both read `admin`. The Swift and Kotlin routers' `parseQuery` change the same way, so a URL gives the same `query` on web and on device; the Swift router also skips a pair with an empty key (`=x`), as the web does (it read it as the key `x`).

Upgrade: an app that relied on the last value of a repeated key now gets the first. Use `parseQueryMulti` (or `URLSearchParams.getAll()`) to read every value.
