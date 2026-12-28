---
'@pyreon/router': minor
'@pyreon/compiler': patch
---

A route with `children` and no `component` is a group: the child stands in its place, with no extra element. The guards, the loader, `meta` and the `errorComponent` of the group count for every child, as on iOS and Android.

```tsx
{ path: '/admin', beforeEnter: () => isAdmin() || '/login', children: [{ path: 'users', component: Users }] }
```

- The types follow: a route has a `component`, `children` or a `redirect`. A route with none of them stays a type error, and a redirect needs no component any more.
- The address of a group itself is no page. Give it one with a child whose path is empty, or with a `redirect`.
- Upgrade: manual, for code that reads routes. `RouteRecord` is a type alias now, and its `component` can be `undefined`. An `interface AdminRoute extends RouteRecord { … }` becomes `type AdminRoute = RouteRecord & { … }`.
