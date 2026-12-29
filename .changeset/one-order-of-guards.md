---
"@pyreon/router": minor
"@pyreon/cli": minor
"@pyreon/compiler": patch
"@pyreon/mcp": patch
"@pyreon/zero": patch
---

A navigation runs its steps in one order: `beforeLeave` of the records it leaves, the global guards, then each matched record, parent first: its `middleware`, then its `beforeEnter`. The first step that refuses ends it, and nothing after it runs. The order is the same for `push()`, Back and Forward, the first page, the server and the data request, and iOS and Android have it too. So no step of a route runs before the app's own guards let the visitor through, and no step of a child before its parent did.

`beforeLeave` is asked only for a record that is left: the new page does not match it, matches it with another value of a path param of its own, or builds its view anew. A layout stays as long as its key stays: with a loader the key holds all params of the address, or what `loaderKey` returns. So a new query or hash asks only a record whose `loaderKey` reads the query. A record is asked for another value of its own param even when its key stays.

Who is on the screen and goes away is asked, once in a navigation. A not-found page or an `errorComponent` that comes instead of the new page asks who goes for it before it shows, and after a no the address, the page and its data stay. As long as no page has been shown, nobody is asked, and a route whose error is on the screen is not there to be asked.

A guard's `notFound()` gives the app's not-found page inside the layouts of the records that let the visitor through, also when the refused route has children with steps of their own.

Upgrade: manual — read your global guards (`beforeEach` of `createRouter` and `router.beforeEach()`): they run before the `middleware` and `beforeEnter` of every route now. `pyreon upgrade` lists each of them, each `beforeEnter` of a route above one with a `middleware`, each `beforeLeave` of a route with `children`, each `onBeforeRouteLeave`, and each component with two `<RouterView>`. A router whose options come from a package or a function is listed too: read its global guards yourself.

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

In a global guard `loadSession` gets `(to, from)` instead of a context, and returns nothing to go on (`NavigationGuardResult` now allows that for a declared function too). This is about any shared state, not only about `ctx`: a store, a signal, a module variable.

**A parent's `beforeEnter` runs before its child's `middleware`.** If it checks what the child loads, move the check into the child, behind the step that loads it:

```ts
// before: the child had loaded the team when its parent asked about it
const routes = [{ path: '/t', beforeEnter: () => !team()?.isLocked, children: [{ path: ':id', middleware: loadTeam }] }]

// after
const routes = [{ path: '/t', children: [{ path: ':id', middleware: [loadTeam, () => !team()?.isLocked] }] }]
```

**A global guard also runs for a navigation that the route then refuses.** One that counts visits or marks a page as seen belongs in `afterEach`, which runs after a navigation that shows its page. It does not run for the first page: count that one when the app starts.

```ts
createRouter({ routes, afterEach: [(to) => countVisit(to.path)] })
```

**A layout that wants to be asked for every page inside it** puts the check into a global guard. Its `beforeLeave` is asked when the layout is left:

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

- `onBeforeRouteLeave` follows the rule of `beforeLeave` for the route in whose component it is called: in a layout it is called when the layout is left, not for another page inside it that keeps the layout. In a component of a compat layer a navigation asks it once, also when the component renders again meanwhile.
- The page the router starts with can be left once a `<RouterView>` has shown it, or the server has sent it. Without a view the page of a navigation counts as shown, so a test without one goes there first: `await router.push('/form')`, then the navigation that `beforeLeave` is asked about.
- When a global guard and a step of a route both refuse, the global guard's answer counts.
- When a route answers `notFound()`, the global guards have been asked about that route already. They are not asked again with `to.isNotFound`.
- The first load of an app is the first page at an address with a fragment (`/a#x`), too: when it fails, it shows its error page and is reported once. A click on the link of the page that is shown is a later navigation, also when it is the first one.
- When the code of a page is gone after a deploy and the document has the address of that page already, with or without a slash at its end, the document is reloaded at most once a minute. After that the failure goes to `onError`. Another address is loaded each time, as before.
