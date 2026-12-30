---
"@pyreon/zero": minor
---

One order for the keys of `routeRules`, for `renderMode`, `hydrate` and `frame`: an exact key wins over a pattern. Between patterns, the one with more segments that are named or `*` wins; `**` does not count. With `'/'` and `'/**'` the home page has the rule of `'/'`, and with `'/docs'` and `'/docs/**'` the page `/docs` has the rule of `'/docs'`.

Two patterns can share pages while each has some of its own, as `'/embed/*'` and `'/**/admin/**'` do. When they have a different `frame`, the build and `zero dev` stop and name the key to add for those pages. For `renderMode` and `hydrate` they print a warning that names the key that decides.

Upgrade: manual — Look for pages that two keys of `routeRules` are for. An exact key such as `'/docs'` decides now, also beside `'/docs/**'`, and of two patterns `'/*'` wins over `'/*/**'`. Where the other key should decide, write the exact address of the page or remove the key. When the build names two keys with a different `frame`, add the key that it prints, such as `'/embed/admin': { frame: 'deny' }`.
