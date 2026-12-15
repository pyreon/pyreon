---
'@pyreon/storage': minor
---

`useCookie` now reads the cookies of the request being rendered on the server, with no setup, under `@pyreon/server`'s `createHandler`, `@pyreon/zero`, or `runWithRequestContext(fn, { request })` (#5068).

**Breaking: `setCookieSource(string)` is refused (it throws).** The recipe documented until now, calling `setCookieSource(request.headers.get('cookie') ?? '')` at the top of each request, stored the header in ONE module-wide slot. On a server handling concurrent requests, a render that resumed after an await (a loader, an async component, a streamed boundary) read whichever visitor's header was written last, so one visitor's page could be rendered with another visitor's cookie values, such as a session id or preferences, and that HTML was sent to the first visitor.

Upgrade: under `createHandler` or zero, delete the `setCookieSource` call. A custom server passes the request with `runWithRequestContext(() => renderToString(<App />), { request })`, or keeps a per-request context of its own and passes an accessor once at startup: `setCookieSource(() => store.getStore()?.headers.get('cookie') ?? '')`. The accessor form is unchanged and takes precedence over the request.

A page whose server render reads a cookie depends on the visitor (including one who sent no cookie), so it is now per-visitor: its response grants no shared-cache permission, and ISR neither stores nor serves it. Pages that read no cookie are cached as before.

**`HttpOnly` cookies now reach the server render.** The browser cannot read them (`document.cookie` hides them), so an app that called `useCookie('session')` in a component without a cookie source rendered the default on both sides before. Now the server renders the real value and the client hydrates with the default, a hydration mismatch, and the value is written into the HTML. Read `HttpOnly` cookies in a loader or middleware (pass what the page needs through loader data or `ctx.locals`) and keep `useCookie` for cookies the browser can read.
