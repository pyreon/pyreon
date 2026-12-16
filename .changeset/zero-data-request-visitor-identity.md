---
'@pyreon/zero': patch
'@pyreon/mcp': patch
'@pyreon/runtime-server': patch
---

A server loader on a client navigation finds the visitor's session and preview mode again (#5173). Since the data endpoint gave loaders a `request` for the page URL, `getSession({ request })` threw and `isPreview({ request })` (and `getCollection` drafts) was always false on `/_pyreon/data`, while the same page loaded in full worked. The Requests the framework builds for a visitor (the data endpoint's page request, a form action's re-render, the dev server's page render) are now linked to the visitor's own request, and the session and preview lookups follow that link. A forged or expired preview cookie still gives no drafts.

Cookies set while answering a data request now reach the visitor: the data endpoint's answer carries the headers the middleware set for the request, so a session the middleware rotated or a loader wrote is saved. Every data answer (a loader's data, a gate's envelope, an error) is `Cache-Control: private, no-store` and drops whatever describes another body or grants a shared cache permission: `CDN-Cache-Control`, `Surrogate-Control` and the other targeted CDN headers, `ETag`, `Last-Modified`, `Expires`, `Location`, `Content-Length`, `Content-Encoding`. An action request's gate envelope (the direct call, `useSubmission`, `<Form>`) drops the same headers.

The Request a loader gets on a data request (and on a form action's re-render) carries what the runtime attached to the visitor's: the socket address (`remoteAddress(request)`, node, bun and dev) and Cloudflare's `request.cf`. They were `undefined` on a client navigation. `Accept`, `Sec-Fetch-*` and `Referer` stay the fetch's own. A form action's re-render sends the session a loader wrote while the page rendered, and in dev a page load sends cookies its loader set.
