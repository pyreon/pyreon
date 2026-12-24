---
'@pyreon/zero': minor
'@pyreon/cli': patch
'@pyreon/compiler': patch
---

**`revalidateHandler`: a call says what happened.** The API route for "this page has changed" webhooks is now called `revalidateHandler` (it was `vercelRevalidateHandler`, and works on every host with a server). It answers `{ accepted: true }` only when the next visitor gets a fresh page, or when your host took the request.

```ts
// src/routes/api/_pyreon-revalidate.ts
import { revalidateHandler } from '@pyreon/zero/server'
import { server } from '../../entry-server'

export const POST = revalidateHandler({
  onRevalidate: (path) => server.revalidateNow(path),
})
```

- `onRevalidate` is required, and it returns what happened: the result of `revalidateNow` or `revalidateTag`, a `Response`, or `true` / `false`.
- The handler takes the context of the API route, so `export const POST = revalidateHandler(…)` works as written.
- A path passes when its page exports `revalidate`, and not `0`. The handler asks the same function as the page cache of the server. Pages that are rendered on request are included now.
- The build no longer writes `_pyreon-revalidate.json`.
- An error in `onRevalidate` answers 500 without its text. The text is in the server log.

**`Adapter.revalidate(path)` answers `{ accepted }`** instead of `{ regenerated }`. It says that the host took the request, which is all that a host reports.

**The build names prerendered pages that export a `revalidate` time.** Such a page is a file, so the time has no effect. Use `renderMode = 'isr'`, or `revalidate = false` and a new deployment when the content changes.

Upgrade: codemod zero-revalidate-handler

The codemod renames the import. The type checker names what is left to do by hand:

- Export the server from `src/entry-server.ts` (`export const server = createServer({ … })`), pass `onRevalidate`, and return the result of `server.revalidateNow(path)`.
- Pass the context instead of the request: `handler(ctx)`, not `handler(ctx.request)`. Or export the handler directly.
- Remove `manifestPath`.
- Read `accepted` instead of `regenerated` or `revalidated`.
