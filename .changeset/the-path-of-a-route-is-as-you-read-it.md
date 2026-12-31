---
"@pyreon/router": minor
---

The `path` of a route (`to.path`, `from.path`, `useRoute().path`, `path` in a loader) is the address as you read it, in one form for every way to write it: `/café` for `/caf%C3%A9` and `/about` for `/%61bout`. So a guard that compares it reads the names that decide which page is shown. A space and the signs that mean something in a URL or in HTML stay escapes (`/a%20b`, and `%2F` for a slash inside a name), so it can still be used in a link. Params are as before.

Upgrade: manual — where you compare the path of a route with an escaped name, write the name: `to.path === '/café'` in place of `'/caf%C3%A9'`. For an HTTP header write `new URL(path, 'http://localhost').pathname`.
