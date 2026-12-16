---
'@pyreon/server': patch
'@pyreon/zero': patch
'@pyreon/vite-plugin': patch
---

Cookies set while answering a request now reach the browser on every answer, not only on a rendered page and the data endpoint's answer (#5176). Middleware rotating a session, a loader, or a server action can set a cookie on `ctx.headers`. Before, that cookie was dropped whenever something other than the page render answered:

- a gate's redirect or 401, or any Response a middleware or API route returned;
- a loader's `throw redirect()` (a login loader lost its session) and a failed render;
- a guard's `notFound()` and the 405;
- the server action answer to the direct call and the enhanced `<Form>` (a sign-in action signed nobody in), and the form action's 303.

Now each cookie goes out once, and a cookie the answer sets itself wins over an earlier one with the same name, domain, path and `Partitioned` flag. An answer that gains a cookie this way is private and keeps no shared-cache permission, and ISR does not store it. A middleware that throws now answers its 500 with the cookies set earlier in the chain.

Never carried, so the answer stays exactly as it was:
- an answer that grants shared caching itself (`public`, `s-maxage`, or a CDN header such as `CDN-Cache-Control`), such as an OG image or a public API feed. `no-store` anywhere wins: `public, no-store`, or a CDN header of `no-store`, grants nothing, so that answer carries the cookie and goes out private;
- a protocol switch (`101`, a WebSocket upgrade).

The answer is copied, never edited, so a module-level Response returned to every visitor is safe. The copy keeps Cloudflare's `encodeBody`.

Several `Set-Cookie` headers on one answer no longer collapse to the last one:
- in the generated Node server, which affected every Node deployment, for example a session cookie and a locale cookie on the same page;
- in ISR's BYPASS and unstored MISS answers;
- in a no-JS form action's re-render;
- in `@pyreon/vite-plugin`'s SSR dev server.

Only `Set-Cookie` is carried onto a Response that app code or a middleware returned; its other headers stay its own. Every JSON answer zero builds for its own client now carries the rest of the middleware's headers too (CORS, `Server-Timing`, the app's own), as the data endpoint's answer already does (#5173): the action answer to the direct call, `useSubmission` and the enhanced `<Form>`, and the gate envelopes of action and data requests. They follow the data answer's rule: `private, no-store`, without shared-cache headers or validators.
