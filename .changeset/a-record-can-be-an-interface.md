---
'@pyreon/form': patch
'@pyreon/feature': patch
'@pyreon/validation': patch
'@pyreon/store': patch
'@pyreon/sync': patch
'@pyreon/url-state': patch
'@pyreon/server': patch
'@pyreon/zero': patch
---

The type you give to these functions can be an `interface`, not only a `type`: `useForm<User>()` and the rest of `@pyreon/form`, `defineFeature<User>()`, the schema adapters of `@pyreon/validation`, `defineStore`, `syncedStore`, `useUrlState(defaults)`, `serverIsland<Props>()`, `getSession<Visitor>()`, `useSession` and `requireUser`.
