---
"@pyreon/query": minor
"@pyreon/feature": minor
"@pyreon/hooks": patch
---

On iOS and Android, `error()` of `useQuery`, `useInfiniteQuery`, `useMutation` and the hooks of a feature is the error or `undefined`, as in a browser.

Since 0.64, `q.error() === undefined` is accepted there, and the build refuses `q.error() === null`, which is never true in a browser.

Upgrade: manual — write `q.error() == null` or `q.error() === undefined` instead of `q.error() === null`, and `q.error() != null` instead of `q.error() !== null`.
