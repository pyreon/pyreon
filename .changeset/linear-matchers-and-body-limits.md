---
'@pyreon/zero': patch
'@pyreon/http': patch
---

`webVitalsEndpoint` stops reading a body once it passes 4 KiB and answers `413`. It uses the same reader as server actions, so the limit counts bytes and also holds for a body without a `Content-Length`. The answer no longer waits for the rest of the body to be given up.

`cacheMiddleware` rules, `routeRules` and the route of a prerendered page are matched by one wildcard matcher that compares the pattern directly instead of building a regular expression, so matching a path takes time proportional to its length however many wildcards a pattern has. What a cache rule and a route rule match is unchanged.

In the `revalidate` values a build records, a page with its own static route always has that route's value: `/` next to `[...rest].tsx` used to get the catch-all's. A parameter is a whole path segment, as in the router, so a route such as `[2fa].tsx` gets its value too.

On the Node adapter, an answer sent before the request body has arrived (a refusal, a body over its limit) no longer blocks the connection. The rest of a body nobody reads is received and dropped, so the client gets the whole answer and its next request on that connection is answered. A client that goes on sending is cut off within about 3 seconds. A body the handler still reads after its answer, such as a `202` with the work in the background, is left to it, also when the connection ends with the answer; such work should start reading before the answer goes out, and has a second to do so unless the answer is an error (status 400 or higher).

In `@pyreon/http`, `bearer()` and `forwardHeaders()` compare the resolved origin of the request with the resolved origin of the `baseUrl` (or of the inbound request). With a root `baseUrl` such as `/`, that is the page's own origin, in the browser and on the server. For a custom scheme (`app://local`, `capacitor://localhost`, `http+unix://…`) the scheme and host are compared.
