---
"@pyreon/url-state": minor
"@pyreon/meta": minor
"@pyreon/router": patch
"@pyreon/reactivity": patch
"@pyreon/compiler": patch
---

`useUrlState(search)` takes what `defineSearch` made, as the `search` of a route does. A plain schema or function is a type error now, and an error in development. `@pyreon/url-state` exports `defineSearch` for apps without a router; what `defineSearch` of `@pyreon/router` makes works in the route and in `useUrlState`.

The value brings the code that reads an address, so an app that uses only defaults, `useUrlState('page', 1)` or `useUrlState({ page: 1 })`, is about 0.4 KB (gzip) smaller.

Upgrade: write `defineSearch(…)` around the schema or function. The type check finds every place.

```ts
// before
const { q, page } = useUrlState(z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }))
// after: from '@pyreon/router', or from '@pyreon/url-state' in an app without a router
const search = defineSearch(z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }))
const { q, page } = useUrlState(search)
```
