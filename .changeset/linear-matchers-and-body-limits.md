---
'@pyreon/zero': patch
'@pyreon/http': patch
---

`webVitalsEndpoint` stops reading a body once it passes 4 KiB and answers `413`. It uses the same reader as server actions, so the limit counts bytes and also holds for a body without a `Content-Length`.

`cacheMiddleware` rules and `routeRules` are matched by one wildcard matcher that compares the pattern directly instead of building a regular expression, so matching a path takes time proportional to its length however many wildcards a pattern has. What each pattern matches is unchanged.

In `@pyreon/http`, `bearer()` and `forwardHeaders()` compare the resolved origin of the request with the resolved origin of the `baseUrl` (or of the inbound request). With a root `baseUrl` such as `/`, that is the page's own origin, in the browser and on the server.
