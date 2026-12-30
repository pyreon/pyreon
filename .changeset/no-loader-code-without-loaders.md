---
"@pyreon/router": patch
---

A site built with `@pyreon/zero` whose routes have no loader is about 0.7 KB (gzip) smaller: the code that names loader data, takes it over from the server and loads it again is left out with the rest of the loader engine. In such a build `router.revalidate()` and `router.invalidateLoader()` have nothing to do. The same holds for an app that defines `globalThis.__PYREON_ROUTER_LOADERS__` as `false`.
