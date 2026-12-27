---
"@pyreon/query": patch
---

`useQueryClient()` returns the `QueryClient` that `@pyreon/query` exports, for TypeScript too: `const client: QueryClient = useQueryClient()` compiles again. The client in the callbacks of `useSubscription`, `useSSE` and `useStream`, in `QueryClientContext` and in the callbacks of a mutation has the same type, and so has a client made with TanStack's own class. The `transfer` option can now be passed to the methods of the client from `useQueryClient()`. Only types change.

Upgrade: none
