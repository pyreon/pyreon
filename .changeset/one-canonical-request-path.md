---
'@pyreon/server': patch
'@pyreon/zero': patch
---

Middleware and the router read the same path, for a page and for every request that acts for a page.

**One canonical path (`createHandler` and zero's `createServer`, in dev too).** Before the first middleware runs, runs of `/` in the request path become one, percent-encoded letters, digits, `-`, `.`, `_` and `~` are decoded, and other escapes get upper-case digits (`%C3`). A `GET` or `HEAD` of a page under another spelling (`//about`, `/%61bout`) is answered with a `308` to the canonical path on the same origin (`Cache-Control: no-store`). Any other method, and in zero an API route or framework endpoint, is not redirected: `ctx.url` and `ctx.path` are rewritten in place, and `ctx.req.url` stays what was sent. A trailing slash and letter case stay as sent.

**Middleware runs for each URL a request stands for.** The first `Response` answers. Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run again.

- A server action, an OG image and a server-island fragment act for a page: app-wide and route middleware run with `ctx.url` and `ctx.path` as the URL the request was sent to, as before, and then as that page. For an action it is the page that declares it, with its real params when the same-origin `Referer` is that page, else as its route pattern (`/users/:id`). A form posted to one page with an action another page declares (`?_action=<id>`) runs them for both pages. Data requests already showed middleware their page, and an action declared outside a page still has only its own URL.
- A page can have a second URL: a request outside the app's `base` runs middleware for the path as sent and then for the path under `base`, and a param with an escape the router decodes runs it for the path as sent and then as the router reads it (`/users/%40me`, then `/users/@me`; in a catch-all `/docs/a%2Fb`, then `/docs/a/b`).
- `requestUrl(ctx)` (`@pyreon/zero/server`) is always the URL the request was sent to.

**Route middleware runs for the page the router serves.** A page file's `middleware` and `action` are decided by the route record the router resolves, as a layout's are, not by comparing URL patterns. `it/admin.tsx` keeps its own middleware when `it` is also a configured locale.

**What an app can notice**

- The `308` is answered before any middleware, so a logger or a security-headers middleware does not see that one response.
- If a proxy in front of the app adds a slash to every request (`proxy_pass http://app/$request_uri` in nginx), the browser would be redirected again and again. Remove the extra slash there.
- Middleware that reads the path, and what follows it, runs twice for a server action, an OG image and a server-island fragment, and for every request behind a proxy that removes `base` (let the proxy keep it to avoid that). If a middleware consumes something (a one-time token, a refresh token), put it before the ones that read the path, or let it return early when it already ran for this `ctx`. `loggerMiddleware`, `rateLimitMiddleware`, `sessionMiddleware` and `compressionMiddleware` do their work once.
- `rateLimitMiddleware`: `include: ['/admin/*']` also counts the actions, images and fragments of those pages, and `/login` covers `/login/`. `exclude` on a page exempts that page and its data, not its actions, images or fragments, and not another page's action in a form posted to it.
- `users/new.tsx` does not run the middleware (or the `action`) of `users/[id].tsx`, whose pattern also matches `/users/new`. If such a page relied on that, export `middleware` from it or from a shared `_layout`.
- A redirect that middleware answers to a fragment request becomes a `403` (unless it goes to the same path, on https or with a trailing slash), so the island keeps its fallback instead of showing the page redirected to.
