---
'@pyreon/router': minor
'@pyreon/runtime-server': patch
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

A route loader that reads `ctx.request` now makes its page per-visitor, like `currentRequest()` and `useCookie` already did (#5132). Before, the loader got the `Request` object directly, so nothing marked the render: under ISR's default key an anonymous render of the page was stored, and a signed-in visitor was then served that stored page as a HIT (no data leaked, but the visitor never saw their own state).

`ctx.request` is now an accessor. Reading it during a page render (`preloadRoute`, `createHandler`, `renderPage`, zero's SSR and ISR, the `/_pyreon/data` endpoint, OG images) marks the request per-visitor: the response gets `Cache-Control: private` and `x-pyreon-per-visitor: locals`, and ISR neither stores the page nor serves it from the cache. A loader that never reads it keeps the page cacheable. Nothing in the framework reads it on the loader's behalf.

**Behaviour change.** A page whose loader (or layout loader, or server loader) reads `ctx.request` is no longer stored by ISR, under the default key or a custom `cacheKey` function: it renders on every request. That includes:

- any read, even `new URL(ctx.request.url)`;
- destructuring the parameter (`loader: ({ request }) => …`) or spreading the context (`{ ...ctx }`), which read the accessor whether or not the value is used;
- passing it on (`getSession({ request })`, `getCollection('blog', { request })`, `isPreview(request)`).

To keep such a page cached:

```ts
// before: reads the request only for the URL, so the page was cached
export const loader = async (ctx) => getPost(new URL(ctx.request!.url).searchParams.get('id'))
// after: read the URL through params / query; the page stays cached
export const loader = async ({ query }) => getPost(query.id)
```

- Read the URL through `params` and `query`, never through `request.url`.
- Do not destructure `request` in a loader that does not need it.
- Decide visitor-dependent redirects in route middleware (`requireUser`, a `redirect()`): in zero it runs in front of the ISR cache for every request, HITs included, and does not make the page per-visitor unless it puts visitor data in `ctx.locals`.
- A page that really renders per-visitor data is rendered for each request: serve it with `mode: 'ssr'`, or keep the page the same for everyone and personalise a server island.

Code that copies a loader context should copy its property descriptors (`Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))`) rather than spread it.

zero's build warning for an ISR route that reads cookie / authorization headers now says that a read in a loader cannot be fixed with a `cacheKey`.
