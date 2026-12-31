---
"@pyreon/zero": minor
---

A key of `routeRules` has names, `*` for any one segment and `**` for any number. A key with a route parameter (`'/shop/:id'`, `'/shop/[id]'`) or a `*` inside a name (`'/docs-*'`) stops the build, `zero dev` and the server, and the message has the key to write.

A key has the same meaning in the build and on the server. The key for `routes/(admin)/users.tsx` is its address, `'/users'`. One with the folder in it, `'/(admin)/users'`, stops the build and `zero dev` when it sets `frame`, and otherwise there is a warning. Both have the key to write.

Write a name as you read it: `'/café'`, `'/a b'` and `'/@acme'` are compared in one form with the address that a browser sends, on the server and in the header files for the hosts. The same goes for the patterns of `rateLimitMiddleware`, `cacheMiddleware` and `loggerMiddleware`. An `exclude` rule of `rateLimitMiddleware` that does not decode, as `'/50%'`, excludes nothing: `'/50%25'` is that name. In `_headers` and `netlify.toml`, a stopped build prints a line for each form of a name.

Two keys for the same pages, as `'/docs'` and `'/docs/'` or `'/café'` and `'/caf%C3%A9'`, stop the build and `zero dev` when they have a different `frame`. For `renderMode` and `hydrate` there is a warning.

A pattern of `ssg.withoutMiddleware` is made and read like a key of `routeRules`.

Upgrade: manual — In `routeRules`, write `'/shop/*'` for `'/shop/:id'` and `'/shop/[id]'`, `'/files/**'` for `'/files/[...path]'`, and `'/users'` for `'/(admin)/users'`. The build names each key and what to write. Of two keys for the same pages, keep one. When a build stops with lines for `_headers` or `netlify.toml`, add each line it prints. In `exclude` of `rateLimitMiddleware`, write a `%` of a name as `%25`.
