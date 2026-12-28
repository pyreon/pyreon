---
"@pyreon/router": minor
"@pyreon/cli": minor
"@pyreon/compiler": patch
"@pyreon/mcp": patch
---

A navigation runs its steps in one order: `beforeLeave` of the records it leaves, the global guards, then each matched record, parent first: its `middleware`, then its `beforeEnter`. The first step that refuses ends it, and nothing after it runs. The order is the same for `push()`, Back and Forward, the first page, the server and the data request, and iOS and Android have it too. So no step of a route runs before the app's own guards let the visitor through, and no step of a child before its parent did.

`beforeLeave` is asked only for a record that is left: the new page does not match it, or matches it with another value of a path param of its own. A layout that stays is not asked, and a new query or hash asks nobody.

A guard's `notFound()` gives the app's not-found page inside the layouts of the records that let the visitor through, also when the refused route has children with steps of their own.

Upgrade: manual — read your global guards (`beforeEach` of `createRouter` and `router.beforeEach()`): they run before the `middleware` and `beforeEnter` of every route now. `pyreon upgrade` lists the ones that read state, each `beforeLeave` of a route with `children`, and each component with two `<RouterView>`.

**A global guard that reads what a route's step writes** finds it empty on the first navigation. One that refuses only when it finds something then lets the visitor through:

```ts
// before: the route's middleware had filled the session store
const routes = [{ path: '/app', component: App, middleware: loadSession, children }]
createRouter({ routes, beforeEach: [(to) => (session()?.isSuspended ? '/suspended' : true)] })

// after: load it in a global guard in front of it
createRouter({
  routes: [{ path: '/app', component: App, children }],
  beforeEach: [loadSession, (to) => (session()?.isSuspended ? '/suspended' : true)],
})

// or check it behind the step that loads it, in the same record
const routes = [{ path: '/app', component: App, middleware: [loadSession, refuseSuspended], children }]
```

In a global guard `loadSession` gets `(to, from)` instead of a context, and returns nothing to go on.

**A layout that wants to be asked for every page inside it** puts the check into a global guard. Its `beforeLeave` is asked when the visitor leaves the layout:

```ts
createRouter({ routes, beforeEach: [(to, from) => (from.path.startsWith('/edit') && isDirty() ? confirmLeave() : true)] })
```

**A `<RouterView>` takes its place from the views around it**, as on iOS and Android: it shows the child of the route in whose component it is, whenever it mounts and wherever it is in that component. Two of them in one component show the same page. An app that puts a list and the page of one entry beside each other gives the second view to the component of the list (`pyreon upgrade` lists each component with two views):

```tsx
// routes: { path: '/mail', component: List, children: [{ path: ':id', component: Message }] }

// before: the second view showed the child of the page in the first one
const App = () => <div class="columns"><RouterView /><RouterView /></div>

// after: the page of the child is in the component of its parent
const App = () => <RouterView />
const List = () => <div class="columns"><MailList /><RouterView /></div>
```

Also different:

- `onBeforeRouteLeave` follows the rule of `beforeLeave` for the route in whose component it is called: a layout is asked when it is left, not for another page inside it, and a new query or hash asks nobody.
- When a global guard and a step of a route both refuse, the global guard's answer counts.
- A child's `middleware` runs after its parent's `beforeEnter`, so the parent's guard does not see the child's `ctx.data`.
- When a route answers `notFound()`, the global guards have been asked about that route already. They are not asked again with `to.isNotFound`.
