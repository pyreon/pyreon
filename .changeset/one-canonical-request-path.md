---
'@pyreon/server': patch
'@pyreon/zero': patch
---

Middleware and the router read the same path, for a page and for every request that acts for a page.

- **One canonical path.** Before the first middleware runs (`createHandler`, zero's `createServer`, `zero dev`), runs of `/` in the request path become one, encoded letters, digits, `-`, `.`, `_` and `~` are decoded, and other escapes get upper-case digits. A `GET` or `HEAD` of a page under another spelling is answered with a `308` to the canonical path on the same origin. Other methods, API routes and framework endpoints are not redirected: `ctx.url` and `ctx.path` are rewritten, and `ctx.req.url` stays as sent. An app's `base` is read in the same form.
- **Middleware runs for each URL a request stands for.** A server action, an OG image and a server-island fragment run it for their own URL and then for the page they act for. A page with a second URL (outside `base`, or a param with an escape: `/users/%40me` is `/users/@me`) runs it for both. The first `Response` answers. Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run again, each time with the `ctx.locals` the ones before it left.
- **Route middleware follows the router and its pattern.** A page file's `middleware` runs when the router serves that file, so `it/admin.tsx` keeps its own when `it` is also a locale, and also when its pattern matches the path, as before. Its `action` runs only when the router serves that file.

`oncePerRequest(middleware)` is new (`@pyreon/server`, `@pyreon/zero/middleware`). No API is removed or renamed.

**What an app can notice**

- The `308` is answered before any middleware, so a logger or a security-headers middleware does not see that one response.
- A proxy that rewrites the path of every request (adds a slash, encodes `~`) makes the browser redirect again and again. Let it pass the path on as it came.
- Middleware that reads the path, and what follows it, runs more than once for a server action, an OG image, a server-island fragment, a page whose param has an escape, and every request behind a proxy that removes `base`. If it consumes something (a one-time token), wrap it in `oncePerRequest`. `loggerMiddleware`, `rateLimitMiddleware`, `sessionMiddleware` and `compressionMiddleware` do their work once.
- For an action, middleware sees the URL of the page that declares it. Its params are those of the page the action is called from; when that page lacks one, middleware sees the route pattern (`/orgs/:id`) in `ctx.url`, not a value.
- A direct call of an action sends its page's path in a new request header, `X-Zero-Action-Page`. An app that calls actions from another origin adds it to `allowedHeaders` of `corsMiddleware`.
- `rateLimitMiddleware`: `include: ['/admin/*']` also counts the actions, images and fragments of those pages, and `/login` covers `/login/`. `exclude` on a page exempts that page and its data, not its actions, images or fragments.
- A page does not run the `action` of another page file whose pattern also matches its URL: `users/new.tsx` beside `users/[id].tsx`, or `admin/users.tsx` beside `admin/[...rest].tsx`.
- A redirect that middleware answers to a fragment request becomes a `403` (unless it goes to the same path, on https or with a trailing slash), so the island keeps its fallback.
- Middleware that answers a page's HTML itself also answers that page's OG image and fragments; check `requestUrl(ctx)` first.
- An API handler's `url` and `path` have runs of `/` as one; `request.url` is as sent.
- A route path written with an escape for a plain character (`/u/%7Ex`) no longer matches. Write `/u/~x`.
- Write a rule on a path with the plain character (`/files/R&D`), as the docs say: a visitor can always send that form. A rule in the escaped form alone does not cover it.
