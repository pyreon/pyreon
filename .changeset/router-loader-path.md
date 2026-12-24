---
'@pyreon/router': minor
---

`LoaderContext.path`: a loader (`loader`, `serverLoader`, `loaderKey`) knows the routed path of the page it runs for, without the base and the query, the same path guards see. In a browser the previous page is still on screen while a loader runs, so the target URL could not be read from anywhere else. Reading it does not make a page per-visitor, as `ctx.request` does.

A loader that reads `ctx.path` is cached per path. That matters for a layout, whose record and params are the same on every page below it. A loader that does not read it keeps its cache keys.

Upgrade: only code that builds a `LoaderContext` by hand (a test that calls a loader) must add `path`.
