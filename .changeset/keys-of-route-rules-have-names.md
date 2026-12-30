---
"@pyreon/zero": minor
---

A key of `routeRules` has names, `*` for any one segment and `**` for any number. A key with a route parameter (`'/shop/:id'`, `'/shop/[id]'`) or a `*` inside a name (`'/docs-*'`) stops the build, `zero dev` and the server, and the message has the key to write.

Write a name as you read it: `'/café'`, `'/a b'` and `'/@acme'` are compared in one form with the address that a browser sends, on the server and in the header files for the hosts. The same goes for the patterns of `rateLimitMiddleware`, `cacheMiddleware` and `loggerMiddleware`, of route middleware and of API routes.

Two keys for the same pages, as `'/docs'` and `'/docs/'` or `'/café'` and `'/caf%C3%A9'`, stop the build and `zero dev` when they have a different `frame`. For `renderMode` and `hydrate` there is a warning.

Upgrade: manual — In `routeRules`, write `'/shop/*'` for `'/shop/:id'` and `'/shop/[id]'`, and `'/files/**'` for `'/files/[...path]'`. The build names each key and what to write. Of two keys for the same pages, keep one.
