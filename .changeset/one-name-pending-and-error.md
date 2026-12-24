---
'@pyreon/hooks': minor
'@pyreon/reactivity': minor
'@pyreon/router': minor
'@pyreon/i18n': minor
'@pyreon/form': minor
'@pyreon/query': minor
'@pyreon/atlas': minor
'@pyreon/feature': minor
'@pyreon/upload': minor
'@pyreon/auth': minor
'@pyreon/cli': minor
'@pyreon/native-compiler': patch
---

One name per concept: `pending()` and `error()` on everything that loads or submits

What is on its way has `pending()`, and what went wrong is in `error()`, which is `undefined` when nothing did:

- form: `isSubmitting` is `pending`, `submitError` is `error` (`errors` is still the map of the fields).
- feature: the record that edit mode loads is `form.record.pending()` and `form.record.error()` (they were `isLoading` and `loadError`). `form.record.data()` is new: the record as the server sent it.
- `useFetch`: `isPending` is `pending`. `createResource`: `loading` is `pending`. Both give an `Error` for a rejection without a reason.
- router and i18n: `loading` and `isLoading` are `pending`. i18n has a new `error()`: why a namespace that the current locale shows could not be loaded. A loader that throws at once is a failed load like one that rejects: `loadNamespace` rejects and `pending()` ends.
- query: `error()` of `useQuery`, `useInfiniteQuery`, `useMutation` and `useSSE` is `undefined`, not `null`, when nothing failed, and so are `data()` of `useSSE` before the first message and `error` of the query states in Atlas. `result()` is still TanStack's own object, with `null`.
- upload: `isUploading` is `pending`; the `busy` prop of the drop zone is `pending`; `error()` of a file is `undefined` instead of `null` when there is none.
- auth: `Auth` and `useOidc()` have `pending()`, and their `error()` is `undefined` instead of `null`.
- `useAuth`, `useGeolocation`, `usePayments`, `usePush`, `useWebSocket`, `useBackgroundTasks`, `useCrashReporter` and `useMap` return accessors like every other hook: `auth.user` is `auth.user()`, so a destructured value stays live. `error()` of the first five is `undefined` instead of `null` when nothing failed.
- On iOS and Android an absent `error()` in a template or in `String(...)` reads `undefined`, as on the web.

`pyreon upgrade` makes these edits with the codemod `one-name-per-concept`. It finds the names by their type, changes only what the types prove, and lists the rest with file and line: a comparison with `null` that such an `error()` can reach through a variable or a function is on that list. `pyreon upgrade` stops without a change when a `@pyreon/*` import cannot be found, so install the project first. It also stops when the codemod fails, and names the `package.json` files of a workspace that it does not raise. If you raised the versions by hand before the codemod ran, it changes nothing for those packages and says how to go back one step: https://pyreon.dev/docs/upgrading-to-v1#the-versions-are-raised-already

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept
