---
'@pyreon/zero': patch
'@pyreon/runtime-server': patch
---

- With `ssr: { mode: 'stream' }`, a title or meta tag that `useHead()` sets in a late `<Suspense>` part follows the order of the page, as with `mode: 'string'`. The part that was ready last won.
- The server of a zero app holds `@pyreon/server` and `@pyreon/runtime-server` once. Their main entry came from `lib` and their subpaths from `src`, two copies with a state of their own.
- In dev, an app that does not list these two packages can load their subpaths too. They are found through `@pyreon/zero`, like the main entry.
