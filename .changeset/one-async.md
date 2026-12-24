---
'@pyreon/core': minor
'@pyreon/query': minor
'@pyreon/cli': minor
'@pyreon/atlas': patch
'@pyreon/compiler': patch
'@pyreon/lint': patch
'@pyreon/mcp': patch
'@pyreon/native-compiler': patch
---

One component for data that loads: `<Async>`

- **The content of `<Async>` stays while its data changes.** It gets an accessor per source, is built once and updates in place: `{(rows) => <p>{rows().length}</p>}`. New data keeps the elements, the focus and what was typed. The accessor never returns `null` or `undefined`.
- **Data stays on screen while a reload runs and when it fails.** `pending` and `error` show only while there is no data; read `error()` of the source to mention a failed reload.
- **Several sources:** `<Async of={[user, posts]}>{(me, list) => …}</Async>`.
- **`empty`** shows for `null`, `undefined` and an empty array. With several sources, all of them have to be empty arrays.
- **A source has three accessors:** `pending()`, `error()` (undefined when nothing failed) and `data()`. Every query result has them; `pending` is the same signal as `isPending`.
- **`useQueries` is one source over all its queries**, so `<Async of={useQueries(…)}>` works.
- `<QuerySuspense>`, `useSuspenseQuery`, `useSuspenseInfiniteQuery` and `useSuspenseQueries` are gone: use `<Async>`, `useQuery`, `useInfiniteQuery` and `useQueries`.

A source of your own for `<Async>` needs `pending` instead of `isPending`, and no `isError`.

Upgrade: codemod async-one-component
