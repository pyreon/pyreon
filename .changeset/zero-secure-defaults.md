---
'@pyreon/zero': minor
'@pyreon/create-zero': patch
'@pyreon/cli': minor
'@pyreon/atlas': patch
---

**BREAKING (`@pyreon/zero`): security headers and compression are on by default.** Every answer of a Zero app (pages, streamed pages, API routes, redirects, errors, the data endpoint) and every static file the deploy serves carries `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy: camera=(self), microphone=(self), geolocation=(self)`, `X-Frame-Options: DENY` and a baseline CSP (`object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'`), which restricts no script and no style. Production answers to https requests add `Strict-Transport-Security`. The server compresses its answers with br, zstd or gzip, and the node and bun builds write `.br` / `.gz` siblings of static files.

- New config: `zero({ security: { frame, csp, hsts, headers }, compression: { threshold, encodings } })`; `false` turns one off. `routeRules[glob].frame` changes who may frame some paths, and always writes `X-Frame-Options` and `frame-ancestors` together.
- Static hosts get the headers through their own file: `_headers` (Cloudflare Pages, Netlify and others), the Vercel output, or the nginx and Caddy lines the `static` build prints. Where your own host file sets a header, that value is sent. A `frame` with a list of origins needs `frame-ancestors`, so if that file has its own `Content-Security-Policy` without it, the build stops and prints the lines to add.
- `securityHeaders()` and `compressionMiddleware()` in the `middleware` list of `createServer` throw in development, naming the config key. An app whose own middleware calls one of them gets the same error, and `pyreon upgrade` lists such a call with file and line: remove it and put its options in the zero config, or set `compression: false` (`security: false`) to keep it. They stay for a plain `createHandler`; `securityHeaders(config?)` takes the same options as `zero({ security })`.
- `Cross-Origin-Opener-Policy` is a setting, `security.headers`, and not sent by default: it cuts a sign-in popup that returns to a page of the app from the page that opened it.
- `cspMiddleware` and `buildCspHeader` throw for a directive name they do not know (`'script-src'` instead of `scriptSrc`), and the message names the right one.
- A form post to a server action that has no `Sec-Fetch-Site`, `Origin` and `Referer` header is answered with `403`. Current browsers always send one of them, and JSON calls are accepted without. For a client that posts forms and cannot send `Origin`: `createServer({ actions: { allowMissingOrigin: true } })`. `Sec-Fetch-Site` is read before `Origin`, so an app behind a proxy that ends TLS accepts its own pages' posts.
- A page that carries a CSP nonce is always `private`, also when a `cacheMiddleware` rule asks for shared caching.

An app needs a setting if it

- is shown in a frame on another page, or shows its own pages or files in a frame;
- posts a form to another origin, or answers a form post with a redirect to another origin (a payment page, a sign-in without JavaScript);
- shows a PDF with `<object>` or `<embed>`, or has a `<base href>` with another origin;
- embeds a page of another origin that uses the camera, the microphone or the location;
- cannot promise https for a year, or sits behind a proxy that compresses or sends these headers itself;
- has answers that must not be compressed (`compression.filter`);
- receives form posts from something that is not a browser;
- passes header names (`'script-src'`) as keys to `cspMiddleware` or `buildCspHeader`.

The setting for each is in the upgrade guide, "Upgrading from 0.59.1 to 0.60".

`@pyreon/create-zero`: new apps no longer list `securityHeaders()` and `varyEncoding()` in their server entry. `@pyreon/cli`: `pyreon upgrade` gets the codemod `zero-security-defaults`. `@pyreon/atlas`: the workbench stays embeddable in a frame on another site (`?embed`).

Upgrade: codemod zero-security-defaults
