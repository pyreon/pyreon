---
'@pyreon/router': minor
'@pyreon/compiler': patch
'@pyreon/server': patch
'@pyreon/zero': patch
---

`hydrate` is a field of `RouteMeta`

`meta: { hydrate: 'islands' }` and `notFoundMeta: { hydrate: 'islands' }` on a route of `@pyreon/router` need no type of your own. The values are `'islands'` and `'app'`.

When a layout has no page for its own address, the message in the console and its diagnosis say what is enough in the `index.tsx`: a page that returns `null`.

Upgrade: manual — for apps without `@pyreon/zero` that have `hydrate` in a route's `meta`. A route table in a `const` without a type stops compiling when `hydrate` stands beside another field of `meta`, such as `{ title: 'Help', hydrate: 'islands' }`. Give the table its type: `const routes: RouteRecord[] = [...]`, or `satisfies RouteRecord[]` after it. If your app adds `hydrate` to `RouteMeta` with another type, TypeScript reports that too. Remove your line, or give a field of your own another name.
