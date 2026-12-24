---
'@pyreon/zero': minor
'@pyreon/server': minor
'@pyreon/cli': patch
---

**A server has one page cache, and its purges are on the server.** `createServer` returns a server with `revalidateNow(key)`, `revalidateTag(tag)` and `revalidateAll()`, for `mode: 'isr'` and for single pages with `export const renderMode = 'isr'` alike. (#5386)

```ts
// src/entry-server.ts
export const server = createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: { isr: { tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/blog') ? ['posts'] : []) } },
})
export default server

// src/routes/api/posts-changed.ts
import { server } from '../../entry-server'
export const POST = async () => Response.json(await server.revalidateTag('posts'))
```

**`createISRHandler` around `createServer` is an error**, at build when the entry spells it out, else when the server starts. The two kept pages apart from each other, so a purge of the outer one could leave the old page in the inner one. The message shows the lines to write. The same goes for a `createISRHandler` around another one. `createISRHandler` stays for a `createHandler` of `@pyreon/server` and for a function of your own. When such a function calls a server with a page cache, the handler logs an error once, and its purges reject with what to write.

**`wrapServer(server, fn)` in `@pyreon/server`** puts a function of your own around the whole server, for example an error tracker. The result has everything the server has: its middleware, which `zero dev` runs, and its purges. It replaces `keepCacheFront(fn, server)`. `zero dev` now says when the default export of the server entry hides its middleware, and loads the entry before the API routes, so an API route can import the server from it. (#5389)

**One answer to "how long is a page fresh"**: a page behind a route guard is never kept; else the `revalidate` of the page or of the nearest layout decides, then `isr.revalidate`, then 60 seconds. `isr.revalidate` is optional now, so `isr: { cacheKey }` needs nothing else.

Containers that share the folder of `createFsStore(dir)` can write the same page at the same time.

**How to upgrade:** run `pyreon upgrade`. It moves the options into `createServer({ config: { mode: 'isr', isr } })` where the entry spells them out, and renames `keepCacheFront`. Elsewhere the build stops and prints the lines. A page with `export const renderMode = 'ssr'` of its own is then rendered for every request; the outer handler kept it too.

Upgrade: codemod zero-one-page-cache
