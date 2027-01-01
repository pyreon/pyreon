---
"@pyreon/router": minor
"@pyreon/zero": patch
---

The `path` of a route (`to.path`, `from.path`, `useRoute().path`, `path` in a loader) is the address as you read it, in one form for every way to write it: `/café` for `/caf%C3%A9` and `/about` for `/%61bout`. So a guard that compares it reads the names that decide which page is shown. A space and signs such as `/`, `?`, `%`, `<` and `"` in a name stay escapes (`/a%20b`, and `%2F` for a slash), so it can still be used in a link. Params are as before. With `trailingSlash: 'strip'`, the default, any number of slashes at the end is taken off.

`reportWebVitals()` gives the first page the path of its route, without the `base` and in the same form as the pages after it.

Upgrade: manual — where you compare the path of a route with an escaped name, write the name: `to.path === '/café'` in place of `'/caf%C3%A9'`. For an HTTP header write `new URL(path, 'http://localhost').pathname`.
