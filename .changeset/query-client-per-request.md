---
'@pyreon/create-zero': patch
'@pyreon/query': patch
'@pyreon/reactivity': patch
'@pyreon/cli': patch
'@pyreon/mcp': patch
---

A scaffolded app no longer shares one query cache between server requests (#4998). The `create-zero` templates created the `QueryClient` at module scope, which a server evaluates once per process; `useQuery` fetches during a server render, so data a query fetched for one visitor was rendered for the next (reproduced in string and streaming SSR with two requests carrying different cookies), and the cache grew for the life of the process. The root layout now creates the client, so the server makes one per request and the browser one per app. `@pyreon/query` warns in development when one `QueryClient` is read by two different server requests; the check is exact (the request's owner scope, exposed as `_requestOwner()` from `@pyreon/reactivity/internal`) and is compiled out of production. The `pyreon add @pyreon/query` recipe and the query docs show the per-request pattern.
