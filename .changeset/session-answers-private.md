---
'@pyreon/runtime-server': patch
'@pyreon/server': patch
'@pyreon/zero': minor
---

Every answer whose handling read or wrote the session gets `Cache-Control: private, no-store` and `Vary: Cookie`, whoever built it: a page, its data, an API route, a middleware that answers itself, a redirect, an error. The same holds while a visitor sees a preview.

- An answer with a `Cache-Control` of its own, or with a CDN header such as `CDN-Cache-Control`, goes out as it is.
- A public header that a middleware sets for pages applies to a page only while the visitor's session is empty.

Upgrade: manual — when a middleware reads the session for every request, give the API answers that a browser or a CDN may keep a `Cache-Control` of their own.
