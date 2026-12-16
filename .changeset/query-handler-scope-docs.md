---
'@pyreon/query': patch
---

The dev warnings and docs no longer say API routes, server actions and middleware run outside a request. Under `createHandler` and Zero they run in the request's own handler scope (since 0.56), so a module-level `QueryClient` there is per request, and no "outside a request" warning fires for them. The warnings now name what is still outside a request: startup code, background jobs, and a custom server that opens no request scope. The docs also say that the page render is a scope of its own, so pass data from middleware to the page through `ctx.locals`.
