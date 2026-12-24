---
'@pyreon/zero': minor
'@pyreon/query': minor
'@pyreon/reactivity': minor
---

A server action can name the queries it made stale: `ctx.invalidate(['posts'], ['stats', id])`. The browser that called the action, through `<Form>`, `useSubmission` or a direct call, refetches the matching queries on screen and marks the others stale, before it follows a `redirect()` or re-runs loaders. There is nothing to wire up: it reaches every client under a mounted `<QueryClientProvider>` or `<PersistQueryClientProvider>`.

- One array per key, matched by prefix as in `invalidateQueries({ queryKey })`.
- The browser is told however the action ends (a value, `fail()`, `redirect()` or an error).
- The keys travel to the browser: put nothing private in one. A key JSON cannot carry unchanged (a `Date`, a class instance) is skipped and logged on the server; it never fails the action.

`ActionContext` has a new required member, `invalidate`.

Upgrade: manual — a test that calls an action's handler with a context it built by hand adds `invalidate: () => {}` to it.
