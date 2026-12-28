---
"@pyreon/query": minor
---

`throwOnError` works. `useQuery`, `useInfiniteQuery`, `useQueries` and `useMutation` had the option in their types, and it did nothing. Now the nearest `<ErrorBoundary>` shows the error, and its `reset` loads again:

```tsx
const orders = useQuery(() => ({ queryKey: ['orders'], queryFn: fetchOrders, throwOnError: true }))
```

- It can be a function: `throwOnError: (error, query) => query.state.data === undefined` keeps old data on the page when a reload fails.
- A default of the client counts too: `new QueryClient({ defaultOptions: { queries: { throwOnError: true } } })`.
- Without a boundary around the component, the error goes to `setErrorHandler`, and the component keeps its page.

Upgrade: manual — if your app sets `throwOnError`, a failed request now shows the fallback of the nearest `<ErrorBoundary>` instead of what the component shows. Remove the option where the component should keep its page.
