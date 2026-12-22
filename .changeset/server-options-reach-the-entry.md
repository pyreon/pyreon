---
'@pyreon/zero': patch
---

A build and a server start check the functions in `zero({ … })`. `vite.config.ts` is not part of the server, so a function there does not run: `middleware`, `isr.cacheKey`, `isr.responseFilter`, `isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` belong in `createServer` in `src/entry-server.ts`:

```ts
// src/entry-server.ts
import { createServer } from '@pyreon/zero/server'
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    middleware: [auth], // from zero({ middleware })
    isr: { revalidate: 60, cacheKey }, // from zero({ isr })
  },
})
```

- When the entry does not pass a `middleware`, `isr.cacheKey` or `isr.responseFilter` that `zero({ … })` has, the build stops and prints the lines to add. When the build cannot tell from the entry's source, the built server compares again and does not start without it.
- The other three options give a warning, at build and at start. They become errors in 0.60.
- A `middleware` list of only `loggerMiddleware()`, `corsMiddleware()`, `compressionMiddleware()` or `varyEncoding()` gives a warning instead, because the app is no less protected without them.
- An entry with its own `createServer({ middleware })` gives a warning: check that your function is in it, then remove it from `zero({ … })`. `securityHeaders()` in the entry does not count for a function of your own.
- `middleware` with `mode: 'ssg'` or `'spa'` gives a build warning, because static files are served without it.
- `zero dev` prints the same when it starts, as a warning.

The server entry can be `src/entry-server.ts`, `.tsx` or `.js`, in `zero dev` and in the build alike. The build ignored a `.tsx` or `.js` entry until now. It uses one that has a default export and imports from `@pyreon/zero` or `@pyreon/server`; for any other file it warns and generates the entry. A file that imports `createServer` and has a syntax error stops the build with that error. `.ts` comes before the others, with a warning that becomes an error in 0.60, and an SSR or ISR app with a `.tsx` and a `.js` entry does not build.

`zero dev` now also runs the middleware an entry passes as `createServer({ config: { middleware } })`, as production does.
