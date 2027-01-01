# @pyreon/router

## 0.64.0

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/core@0.64.0
  - @pyreon/native-compiler@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/sized-map@0.64.0

## 0.63.0

### Minor Changes

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. Until now it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. An address that only such a layout had goes to another route now that matches it, for example `[page].tsx`, or the `index.tsx` of another route group. In development the console names the missing file once.

  The not-found page of a folder that has only a `_layout.tsx` and a `_404.tsx` stands in that layout now, as in any other folder.

  A route table you write by hand works as before: a record with a `component` and `children` is a page at its own address. New is `layout: true` on a record, which says that the component is only the frame of its children.

  `createServer({ notFoundComponent })`, for an app without a `_404.tsx`, asks the router which addresses are pages. It answered 404 for a page below a layout, such as `docs/start.tsx`, and at an address without its optional parameter.

  The dashboard template of `create-zero` sends `/app` to its overview.

  Upgrade: manual — a folder with a layout needs an `index.tsx` for its own address; an empty one is enough. In a route table by hand nothing changes.

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `notFound()` from a loader shows the not-found page of the layouts that the page itself stands in: the nearest `notFoundComponent` (in zero the `_404.tsx`) around it, inside those layouts. It is the same page on the server, in the browser that takes over the server's page and after a click.

  This matters where layouts of two folders have the same path, as with a route group: `(open)/admin/export.tsx` stands in the root layout and not in `(app)/admin/_layout.tsx`, so its `notFound()` shows the root `_404.tsx`. A guard's `notFound()` is looked up by the same rule, among the layouts above the guard.

  For an address that no route has nothing changes: it still shows the nearest not-found page on its path.

  Upgrade: manual — when the page of a loader has no `_404.tsx` in its own folders and showed the one of another folder with the same path, put one beside its `_layout.tsx` or beside the root layout.

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An address without a page shows the not-found page of the nearest layout also when the path of that layout has a parameter. With `routes/[lang]/_404.tsx`, or a `notFoundComponent` on the route `/:lang`, `/de/unknown` had no page at all, or that of the root. Now it has the page of the language: `useParams()` has `lang: 'de'` in its layouts, and their guards, loaders and `meta` count as for any page.

  The address goes down the routes as for a page, a written part before a parameter. So nothing below `/shop` gets the page of `[lang]`. A route written by hand has its not-found page below each `alias`, too.

  Upgrade: manual — only for an app with such a not-found page. There an address that begins with an unknown part, such as `/unknown/page`, shows it too, with that part as the parameter. To show the page of the site for values you do not know, throw `notFound()` in the guard of the layout: a guard gets the not-found page above it.

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `hydrate` and `meta` exports of a `_404.tsx` count as those of a page: `export const hydrate = 'islands'` keeps the not-found page as static HTML with its islands, and `route.meta` has its `meta`. A `hydrate` of a layout above it counts too. In a route table that is `notFoundMeta`, beside `notFoundComponent`.

  - A link in the app to such a page loads its document.
  - `dist/404.html` of such a page starts no app, except in an app with a dynamic `'spa'` route, whose addresses the host answers with the same file.
  - In an app with `mode: 'spa'` the build refuses `hydrate = 'islands'` on it, as on every page there.

  For your own server, `lazy.always` of `clientStyles` is gone: `notFoundMeta: { hydrate: 'islands' }` says it for the not-found page.

  Upgrade: manual — remove `export const hydrate = 'islands'` from a `_404.tsx` that needs the app: one with a handler outside an island, or one that shows pages of a dynamic route that were not prerendered.

- [#5893](https://github.com/pyreon/pyreon/pull/5893) [`b816c7d`](https://github.com/pyreon/pyreon/commit/b816c7da4615fe768d59b569f6672b3761f9fb5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A guard or route middleware that throws `redirect('/login')` redirects in the browser as well, on every navigation: the same as `return '/login'`. A route's own `redirect` function can throw it, too. So a function that a guard calls can send the visitor on, and one spelling works in loaders, guards and middleware, on the server and in the browser. On the server the redirect keeps its status, and development no longer reports it as a guard that failed.

  Upgrade: manual — read each guard that throws `redirect()`: the browser goes to that page now, and `push()` resolves to `'committed'`. To stay on the page, return `false`.

- [#5894](https://github.com/pyreon/pyreon/pull/5894) [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `path` of a route (`to.path`, `from.path`, `useRoute().path`, `path` in a loader) is the address as you read it, in one form for every way to write it: `/café` for `/caf%C3%A9` and `/about` for `/%61bout`. So a guard that compares it reads the names that decide which page is shown. A space and signs such as `/`, `?`, `%`, `<` and `"` in a name stay escapes (`/a%20b`, and `%2F` for a slash), so it can still be used in a link. Params are as before. With `trailingSlash: 'strip'`, the default, any number of slashes at the end is taken off.

  `reportWebVitals()` gives the first page the path of its route, without the `base` and in the same form as the pages after it.

  Upgrade: manual — where you compare the path of a route with an escaped name, write the name: `to.path === '/café'` in place of `'/caf%C3%A9'`. For an HTTP header write `new URL(path, 'http://localhost').pathname`.

### Patch Changes

- [#5885](https://github.com/pyreon/pyreon/pull/5885) [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page whose name has an accent, a space or a sign answers every way to write its address, on the server, after a reload and after a click: `routes/café.tsx` is `/café` and `/caf%C3%A9`, and `/docs/@acme` is also `/docs/%40acme`. Links, `useIsActive()`, `matchPath()`, tabs, the not-found page of a layout and the middleware of a route compare the same way. An API route has one address, the one a URL writes: `routes/api/café.ts` is `/api/caf%C3%A9`.

  A slash or a percent sign that belongs to a name is written `%2F` or `%25` in the path of a route. Params are as before.

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The not-found page stands in the layouts that let it. When a layout around it refuses the visitor, the `notFoundComponent` (in zero the `_404.tsx`) above that layout is shown.

  - **A route group with a not-found page of its own**, for example `(app)/_404.tsx` beside `_404.tsx`: when the group's guard throws `notFound()`, the page above the group is shown. Until now the server answered 404 without a page, and the browser showed nothing.
  - **A guard or middleware of such a layout that says `false`** to an address without a page, when it is the first one the browser opens: the page above that layout is shown. A `beforeEach` that says `false` stands around every layout, so only a not-found page without a layout is shown then. Until now the place stayed empty.

  A server still answers `403` for a `false`, and a later navigation that a guard refuses still stays on the page the visitor is on.

  Upgrade: none.

- [#5850](https://github.com/pyreon/pyreon/pull/5850) [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A first page that a guard or route middleware refuses is never blank. `false` means "stay where you are", and on the first page there is no such place:

  - In a client-only app `<RouterView>` shows the route's `errorComponent`, or a short message.
  - On a page of the server, the server's HTML stays as it is, with links and forms that work, until a navigation has a page to show. Nothing of the refused page runs in the browser. When the server refused the page as well, the app starts and shows the error state in the empty place.

  A click before the first page has been decided, one that a guard refuses or that fails, changes nothing about that page: its guards are asked again, and it shows. The server's page, and what was typed into it, stay as they are meanwhile.

  It is the same when a redirect leads to a page that is refused. Development names the page once in the console and says to return a path instead, such as `'/login'`. A step that sends the browser elsewhere returns the address (`return 'https://login.example.com'`), and nothing shows on the way; one that calls `location.assign()` and returns `false` has refused the page.

  Upgrade: manual — only for an app that takes its last `<RouterProvider>` off the page and shows the same router again later: when a `push()` beside it fails, because its guard throws, `onError` hears of it as before, and the page the router was on loads. It was the error page of the target.

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What listens to the end of the page (`beforeunload`) comes with `useBlocker` now, so an app without a blocker does not carry it.

  Upgrade: none.

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `404.html` of a static build is the not-found page in every app. Beside a page that has every address at its place, such as `routes/[slug].tsx` or `routes/[...all].tsx`, the build wrote that page into it, for an address that nobody opened. Now it asks for the not-found page itself, so no guard of a page is called for it, and `useRoute()` has the path `/404.html` in the layouts (`/de/404.html` for a language). The page stands in the layouts that let it: where the `guard` of a layout refuses or redirects, the file has the page without layouts.

  When every `_404.tsx` stands in a folder below, the file has no content, and the build says so.

  Upgrade: none.

- [#5896](https://github.com/pyreon/pyreon/pull/5896) [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The docs say how the steps of a route behave on the first page of a server-rendered app. `middleware` and guards run on the server and again in the browser before the page becomes interactive, so they decide and set values, and what the page shows comes from a loader. The router never sends `ctx.data`: after hydration `useMiddlewareData()` holds what the browser's own run wrote. A new section, "Who is signed in", shows a check that works for the first page and for a click, with zero and with the router alone.
- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/native-compiler@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/sized-map@0.63.0

## 0.62.0

### Minor Changes

- [#5768](https://github.com/pyreon/pyreon/pull/5768) [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: in an app that comes from React or Preact, a form, a query and every other `use…` of Pyreon lasts as long as its component

  The body of a component runs again there with every state change, and a hook of Pyreon that it calls used to start over each time. A form lost what was typed, a table its sorting, a drag ended. **A body that read `useQuery()`, such as `data()` or `isFetching()`, asked the server again and again, without end.** If your app has one, update.

  Now what such a hook makes lasts, as with the hooks of React:

  - **`useQuery`, `useInfiniteQuery`, `useQueries`, `useMutation`, `useStream`** ask once for each key, and show what they got.
  - **`useForm`, `useFieldArray`, `useTable`, `useFlow`, `useVirtualizer`, `useUploader`**, the hooks of `@pyreon/dnd` and those of a feature keep their state.
  - **`useHotkey`** knows the first key of `g d` when the second one comes, and `once` is once. **`useCommand`** stays in its place in the list. **`useScript`** loads its script once, `useImage` keeps an image that is there, and a file dialog may stay open.
  - **`useUpdateEffect`** no longer cancels a delayed save at the next render, and **`useEditorSignal`** no longer writes over a text that is not finished.
  - The options are those of the last run: another `queryKey` asks for that one, and `onSubmit` sees the state on the screen. What a hook starts with counts once, such as `initialValues`.

  The same holds in the layers for Vue, Solid and Svelte. A component of Pyreon itself runs once, as before.

  Upgrade: manual — only in an app with a compat layer: a form whose `initialValues` come from state that changes keeps the first ones. Give the component a `key`, or call `form.reset(values)`. The edit form of a feature does it by itself: another `id` is another form. A bare `signal()` in such a body still starts over with each run; keep state in `useState()`.

- [#5744](https://github.com/pyreon/pyreon/pull/5744) [`062c5d1`](https://github.com/pyreon/pyreon/commit/062c5d1bc3b1691e2650ff8160a869a044b6c619) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(router): a `lazy()` page and its data arrive together

  On the first visit to a `lazy()` page, a navigation used to load the data first, then change the address and leave the page's place empty while the code loaded. Now the code loads beside the data, and the page you are on stays until both are there. The address, the title and the page change together, `await router.push(…)` resolves when the page is in the document, and `useTransition()` is true until then.

  - A lazy layout and its lazy page load at the same time.
  - With `lazy(load, { loading })` the navigation ends when the data is there and `loading` shows until the code arrives, as before. Its code starts earlier.
  - When the code does not load after three retries, the page shows the `error` of `lazy()`, else the nearest `errorComponent`, else a short text. The component gets `error` and `reset`, and `reset()` loads the code again. The router's `onError` is called, and `false` from it stays on the old page. The next visit tries again.

  Upgrade: manual — an app that showed something of its own while the view was empty passes `loading` to `lazy()`, or uses `useTransition()` in its layout.

- [#5806](https://github.com/pyreon/pyreon/pull/5806) [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A navigation runs its steps in one order: `beforeLeave` of the records it leaves, the global guards, then each matched record, parent first: its `middleware`, then its `beforeEnter`. The first step that refuses ends it, and nothing after it runs. The order is the same for `push()`, Back and Forward, the first page, the server and the data request, and iOS and Android have it too. So no step of a route runs before the app's own guards let the visitor through, and no step of a child before its parent did.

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
  const routes = [
    { path: '/app', component: App, middleware: [loadSession, refuseSuspended], children },
  ]
  ```

  In a global guard `loadSession` gets `(to, from)` instead of a context, and returns nothing to go on (`NavigationGuardResult` now allows that for a declared function too). This is about any shared state, not only about `ctx`: a store, a signal, a module variable.

  **A parent's `beforeEnter` runs before its child's `middleware`.** If it checks what the child loads, move the check into the child, behind the step that loads it:

  ```ts
  // before: the child had loaded the team when its parent asked about it
  const routes = [
    {
      path: '/t',
      beforeEnter: () => !team()?.isLocked,
      children: [{ path: ':id', middleware: loadTeam }],
    },
  ]

  // after
  const routes = [
    { path: '/t', children: [{ path: ':id', middleware: [loadTeam, () => !team()?.isLocked] }] },
  ]
  ```

  **A global guard also runs for a navigation that the route then refuses.** One that counts visits or marks a page as seen belongs in `afterEach`, which runs after a navigation that shows its page. It does not run for the first page: count that one when the app starts.

  ```ts
  createRouter({ routes, afterEach: [(to) => countVisit(to.path)] })
  ```

  **A layout that wants to be asked for every page inside it** puts the check into a global guard. Its `beforeLeave` is asked when the layout is left:

  ```ts
  createRouter({
    routes,
    beforeEach: [
      (to, from) => (from.path.startsWith('/edit') && isDirty() ? confirmLeave() : true),
    ],
  })
  ```

  **A `<RouterView>` takes its place from the views around it**, as on iOS and Android: it shows the child of the route in whose component it is, whenever it mounts and wherever it is in that component. Two of them in one component show the same page. An app that puts a list and the page of one entry beside each other gives the second view to the component of the list (`pyreon upgrade` lists each component with two views):

  ```tsx
  // routes: { path: '/mail', component: List, children: [{ path: ':id', component: Message }] }

  // before: the second view showed the child of the page in the first one
  const App = () => (
    <div class="columns">
      <RouterView />
      <RouterView />
    </div>
  )

  // after: the page of the child is in the component of its parent
  const App = () => <RouterView />
  const List = () => (
    <div class="columns">
      <MailList />
      <RouterView />
    </div>
  )
  ```

  Also different:

  - `onBeforeRouteLeave` follows the rule of `beforeLeave` for the route in whose component it is called: in a layout it is called when the layout is left, not for another page inside it that keeps the layout. In a component of a compat layer a navigation asks it once, also when the component renders again meanwhile.
  - The page the router starts with can be left once a `<RouterView>` has shown it, or the server has sent it. Without a view the page of a navigation counts as shown, so a test without one goes there first: `await router.push('/form')`, then the navigation that `beforeLeave` is asked about.
  - When a global guard and a step of a route both refuse, the global guard's answer counts.
  - When a route answers `notFound()`, the global guards have been asked about that route already. They are not asked again with `to.isNotFound`.
  - The first load of an app is the first page at an address with a fragment (`/a#x`), too: when it fails, it shows its error page and is reported once. A click on the link of the page that is shown is a later navigation, also when it is the first one.
  - When the code of a page is gone after a deploy and the document has the address of that page already, with or without a slash at its end, the document is reloaded at most once a minute. After that the failure goes to `onError`. Another address is loaded each time, as before.

- [#5754](https://github.com/pyreon/pyreon/pull/5754) [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route with `children` and no `component` is a group: the child stands in its place, with no extra element. The guards, the loader, `meta` and the `errorComponent` of the group count for every child, as on iOS and Android.

  ```tsx
  { path: '/admin', beforeEnter: () => isAdmin() || '/login', children: [{ path: 'users', component: Users }] }
  ```

  - The types follow: a route has a `component`, `children` or a `redirect`. A route with none of them stays a type error, and a redirect needs no component any more.
  - The address of a group itself is no page. Give it one with a child whose path is empty, or with a `redirect`.
  - Upgrade: manual, for code that reads routes. `RouteRecord` is a type alias now, and its `component` can be `undefined`. An `interface AdminRoute extends RouteRecord { … }` becomes `type AdminRoute = RouteRecord & { … }`.

### Patch Changes

- [#5828](https://github.com/pyreon/pyreon/pull/5828) [`120e5fb`](https://github.com/pyreon/pyreon/commit/120e5fb3b4b293177b2cd7a8b46d247308d4cd73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Link ref={…}>` gives you the link's `<a>`. The ref was left out before. A component built on `useLink()` passes its `ref` on as well, once it puts `link.ref` on its root element.

- [#5833](https://github.com/pyreon/pyreon/pull/5833) [`38bd69e`](https://github.com/pyreon/pyreon/commit/38bd69e720eb857974be511b6666a5bb07c17fca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A site built with `@pyreon/zero` whose routes have no loader is about 0.7 KB (gzip) smaller: the code that names loader data, takes it over from the server and loads it again is left out with the rest of the loader engine. In such a build `router.revalidate()` and `router.invalidateLoader()` have nothing to do. The same holds for an app that defines `globalThis.__PYREON_ROUTER_LOADERS__` as `false`.

- [#5809](https://github.com/pyreon/pyreon/pull/5809) [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links every stylesheet that its layouts and its route import, with what they import, and no other page's. A page is styled from the first paint and without JavaScript: prerendered, server-rendered (string, streaming), from the ISR cache, and also an error page or the not-found page. Pages that `codeSplitting.groups` puts into one file link its stylesheet. In 0.61 a page links the stylesheet of the client entry; the stylesheets that its route imports come with the route's script.

  The order is the one in which the browser added the files until now, on a first load and after a click in the app alike: the client entry, the layouts, the page, and what a file imports before its own rules. So the same rule wins as before. The app finds the links when it starts and asks for no stylesheet twice. `ssg: { earlyHints: true }` names the stylesheets of a page as well.

  An app whose every page is islands-only has the images, the fonts and the stylesheets that its pages use in the build output. The service worker of `zero({ pwa })` keeps them when the browser visits the page, and the stylesheets of a prerendered page from the start, with the page.

  The rules that `@pyreon/styler` adds in the browser go in front of the page's stylesheets, as on a page that has rules from the server. On a page without any, `<meta name="pyreon-styler">` marks that place, so a prerendered page and one that is sent in one piece have no empty `<style>`, which `style-src 'self'` would refuse. With a nonce the mark carries it, and the styler gives it to the elements that it adds. In 0.61 those rules went to the end of the head there. So where one of them and a rule of the client entry's stylesheet weigh the same, the stylesheet wins now, as on every other page.

  For your own server, `createHandler` and `renderPage` of `@pyreon/server` take `clientStyles`: the stylesheets of the built client, by the `hmrId` of a route. `renderPage` names those of the page in `result.stylesheets`, and `processTemplate` puts the link tags in `styles` at the end of the head.

  Upgrade: none

- [#5729](https://github.com/pyreon/pyreon/pull/5729) [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useUrlState(search)` takes what `defineSearch` made, as the `search` of a route does. A plain schema or function is a type error now, and an error in development. `@pyreon/url-state` exports `defineSearch` for apps without a router; what `defineSearch` of `@pyreon/router` makes works in the route and in `useUrlState`.

  The value brings the code that reads an address, so an app that uses only defaults, `useUrlState('page', 1)` or `useUrlState({ page: 1 })`, is about 0.4 KB (gzip) smaller.

  Upgrade: write `defineSearch(…)` around the schema or function. The type check finds every place.

  ```ts
  // before
  const { q, page } = useUrlState(
    z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }),
  )
  // after: from '@pyreon/router', or from '@pyreon/url-state' in an app without a router
  const search = defineSearch(
    z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }),
  )
  const { q, page } = useUrlState(search)
  ```

- Updated dependencies [[`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/native-compiler@0.62.0
  - @pyreon/sized-map@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/sized-map@0.61.1

## 0.61.0

### Minor Changes

- [#5690](https://github.com/pyreon/pyreon/pull/5690) [`f181f69`](https://github.com/pyreon/pyreon/commit/f181f69833f7f1e81e89208c2384364e7bdc4fa4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route shows its page, its `errorComponent` or its `pendingComponent` by what its loader did, not by the value it returned.

  - **The first page is loaded like every other one** ([#5466](https://github.com/pyreon/pyreon/issues/5466)): guards, then loaders, then the page. In an app without a server the loaders of the page it opens on now run by themselves, once, and `await router.isReady()` waits for them. The route shows its `pendingComponent` meanwhile, after `pendingMs` and for at least `pendingMinMs`, or nothing when it has none; its layouts show at once. On a server only `preloadRoute()` runs loaders, as before.
  - **A loader that returns nothing has loaded** ([#5408](https://github.com/pyreon/pyreon/issues/5408)). The route shows its page and `useLoaderData()` reads `undefined`: on the server, after hydration and after a click. The `errorComponent` shows only when the loader failed.
  - **A refresh that fails keeps the data on the page** ([#5429](https://github.com/pyreon/pyreon/issues/5429)). `router.revalidate()` uses the answers of the loaders that worked, tells `onError` of each failure once and rejects with the first one, for a `loader` as for a server loader. When a navigation, a sign-out or `destroy()` overtakes it, it resolves.
  - **A page from the server that came without its data** (its inline script was blocked or dropped on the way) keeps the server's markup until the browser has loaded the data, and hydrates then.

  Upgrade: manual — six things to look at:

  1. A component with a `loader` is no longer rendered before its first data. Move a loading state that waits for `data()` to be there into the `pendingComponent` of the route.
  2. `router.revalidate()` can reject. Handle it; a call without `await` needs a `.catch()`. An `onError` that returns `false` cannot cancel a refresh: the call rejects all the same and the page keeps its data.
  3. A test that mounts a route with a `loader` waits for `await router.isReady()` before it looks at the page.
  4. An `await router.replace(location.pathname)` at the start, there only to run the loaders of the first page, can go. If it stays, the loaders still run once.
  5. `startClient` of `@pyreon/server` in an empty container no longer calls `afterEach` for the first page. If you count page views there, count the first one yourself.
  6. `router.isReady()` waits for the loaders of the first page. A guard or a loader that awaits it would wait for itself: take the `await` out.

### Patch Changes

- [#5681](https://github.com/pyreon/pyreon/pull/5681) [`87cb198`](https://github.com/pyreon/pyreon/commit/87cb198d6e4b1b9928aebfaa7f226109e732573d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A loader's `notFound()` answers 404 with the not-found page also when the URL ends with a slash: `/old/` as `/old`. With `trailingSlash: 'add'` it is the same the other way round. The answer was kept for the one form of the URL and looked up for the other ([#5470](https://github.com/pyreon/pyreon/issues/5470)).

  The same for a guard's `notFound()` with the option `guardNotFound`, and for `prefetchLoaderData()` of the page on screen.

  Upgrade: none

- [#5694](https://github.com/pyreon/pyreon/pull/5694) [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

  - A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
  - When a guard refuses a step Back or Forward, the browser returns to the entry of the page on screen, also after two or three quick steps; it stopped one or more entries off. The entry gets the address of that page, if the browser had refused to write it before. What the app itself has added to the address (`?tab=2`) stays.
  - `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
  - A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

  Upgrade: none

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/sized-map@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/reactivity@0.60.1
  - @pyreon/sized-map@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A click on a page with route middleware runs it, as a page load does.** When a route file or a `_layout` above it has `middleware`, the router asks the server before it shows the page, also when the page has no server loader. A redirect becomes a navigation, a 401, 403 or 404 page is loaded as a document, and a `loader` of the browser runs after the answer. Such a click costs one request, the same one that brings the data of a server loader. `revalidate()` asks too; a new query or fragment on the page that is on screen does not. Apps without a server (`ssg`, `spa`, an adapter of files only) make no request.

  An app with route middleware and no loader loads about 3.6 KB more JavaScript (gzip); with a loader in the browser it is about 1.5 KB. Other apps don't change.

  In `@pyreon/router` a route record has a new field for this, `hasServerMiddleware`. zero sets it. `diagnose` in `@pyreon/compiler` explains the error of a router that has such a record and no `serverData()`.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 ([#5114](https://github.com/pyreon/pyreon/issues/5114)).

  The page renders inside the layouts ABOVE the record that denied. It is the page a loader's `notFound()` renders (the deepest `notFoundComponent`, zero's `_404`, inside its layouts), looked up for the deepest layout above the denier whose not-found page sits on layouts above it only, else for `/`. A catch-all route is not chosen.

  A denied navigation is ONE run: every guard and middleware step runs at most once, on the server, on the data endpoint and in the browser alike, and the step that denied never runs again. **The page renders only if nothing ran before the denial but the steps of the page's own layouts**: no middleware or `beforeEnter` of another matched record (the denying record's own earlier steps included), and no other global guard. If one ran, the answer is the bare 404 (in the browser, a cancelled navigation). **The middleware of the whole matched chain runs before any `beforeEnter`**, so a `beforeEnter` that refuses a route whose records below the page's layouts have middleware always gives the bare 404. To get the page, load the data in the route's loader (it never runs for a refused route) and refuse in the route's first step. An approved layout between the page and the refusing route that has steps of its own needs its own `notFoundComponent`, so the page renders inside it. Development logs the reason once per route. What the page's own layouts' steps wrote stays, their middleware data (`ctx.data`) included, and so does what the denying step itself wrote before it threw. So call `notFound()` before you write to a store or to `ctx.data`.

  The steps of the page's chain that have not run yet run once, in order, each with the not-found route as `to` (`to.isNotFound` is `true`): the `beforeEnter` of its layouts when a route middleware denied, and the global guards after the one that denied. Of those, a redirect is followed (one to the URL being asked for gives the bare denial), and a second `notFound()` falls to the next not-found page further out, or to the bare denial when there is none. A cancel refuses the page: the denial stays bare, the server's 404 with `private, no-store` and a cancelled navigation in the browser. A thrown error (sync or async) is the navigation's error, as on any route: the server answers 500 and the browser reports it to `onError`. Nothing of the denied route or below renders, none of its loaders runs, and none of its meta applies. The loaders of the layouts above it do run.

  - **Who passes it:** It takes the router option `guardNotFound`. On a server, `guardNotFoundPages()` from the new subpath `@pyreon/router/guard-not-found`. In a browser, `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`, which loads the page selection on the first denial that happens in the browser; hydrating a page the server rendered does not load it. `@pyreon/server` (`createHandler`, and `startClient` lazily) and zero (server render, dev server, data endpoint, and its browser client lazily) pass them for you. A hand-built SPA or SSR setup passes them to `createRouter` itself. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page (a browser router without it still hydrates a page the server sent). The chunk loads with a route chunk's retries. One that still cannot load fails the navigation as a route chunk does: a stale deploy loads the target as a document, any other failure is reported to `onError` and cancels. On the first load of a page the refusal does not wait for that code: the page the server sent leaves the screen as soon as the guard has answered, the not-found page appears when its code is there, and when it cannot load, the place stays empty and the failure is reported (no reload).
  - **In the browser** a client navigation renders the page in place: the URL moves as on any navigation, with no document load, in every router mode. The first navigation of a client-rendered app does the same. A browser hydrating the page the server sent runs no guard and none of the denied route's steps. Route middleware runs again in the browser on hydration, as on every page (only the not-found page's own layouts', once: that is how `ctx.data`, never sent to the browser, reaches it), so when the denier overwrote a store value an earlier middleware wrote, the hydrated page shows the middleware's value ([#5350](https://github.com/pyreon/pyreon/issues/5350)).
  - **The same address again:** the guards are asked at every navigation. A page that is refused again at the same address shows the not-found page of the guard that refuses now, and one that is let through shows itself. `resetScope('user')` forgets the refusal, so the next user's guard decides.
  - **On the server:**
    - The page answers status 404 with `Cache-Control: private, no-store`.
    - The page sends the store state as it stands at the denial (see above). The denied route's loaders never run; the page's run once.
    - The loader-data blob carries the path the page was looked up for, and a hydrating browser resolves it with the same resolver.
  - **SSG** does not pass the value: a guard-denied path is still not prerendered.
  - **The data endpoint** answers 404 with the page the server chose (`at`) and that page's server-loader data (`runServerLoaders` returns `{ kind: 'data', data, at }`). A browser uses it only when its own guards chose the same page. When only the server's guard denies, the client navigation is still cancelled.

  These keep the bare 404 (`private, no-store`) on the server and the cancelled navigation in the browser:

  - a denial after anything but the page's own layouts' steps had run (see above);
  - an app with no not-found page above the denier;
  - a pathless group that denies and has its own `notFoundComponent` (its page shadows the root one);
  - a global `beforeEach` that denies while the not-found page sits on the root layout;
  - a `lazy()` value as `notFoundComponent` (the not-found lookup skips it everywhere).

  Workaround: put the `notFoundComponent` on a layout above the guarded one. For a global guard, deny with a `beforeEnter` on the guarded layout instead.

  Upgrade: manual — a guard of the not-found page's chain that throws a plain `Error` now answers 500 on the server (the navigation's error, as on any route); before this change the guard's `notFound()` answered a bare 404 without running it. zero's `createApp({ guardNotFound })` takes the router value instead of `true`. An app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard. A client that read the data endpoint's 404 body directly can now get `at` and `data` in it. `runServerLoaders` can now return `at` on its `data` result. The server HTML and the client JS must come from the same router version: HTML from this version hydrated by an older router's client renders blank.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: `dispose()`, `by`, `serialize`, `enabled`, `supported`, and one options object

  - An object ends with `dispose()`: `scope.stop()`, `blocker.remove()` and `doc.destroy()` (sync) were three names for it. A router still ends with `destroy()`.
  - The identity of an item is `by`: `itemKey` of `<List>` and `<Iterator>`, `keyFn` of `<TransitionGroup>`.
  - storage: `serializer` and `deserializer` are `serialize` and `deserialize`; a call that still passes one of the former names throws. Command ranker: `cacheSize` is `maxCacheSize`.
  - hooks: `active` of `useFocusTrap` and `useInertOthers` is `enabled`; `isAvailable()` and `available()` of the device hooks are `supported()`.
  - http: `getRequest()` is `getAmbientRequest()`.
  - Settings are one object after the required arguments: `useIdle({ timeoutMs })`, `useWindowResize({ debounceMs })`, `useEventListener(event, handler, { target })`, `useIsActive(path, { exact })`, and `fetch`, `now` and `maxAge` of the functions of @pyreon/auth, which throw `invalid_option` for a function or a number in place of the object.

  The codemod `one-name-per-concept` makes these edits.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: `pending()` and `error()` on everything that loads or submits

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `resetScope('user')`: one call clears everything that belongs to the signed-in user

  ```ts
  await api.logout()
  await resetScope('user')
  await router.replace('/login')
  ```

  - **Every package takes part by being loaded**: stores, state-tree singletons, permissions, query and mutation caches, router loader data and prefetches, `localStorage`, `sessionStorage`, cookies, IndexedDB, synced documents, toasts, command recents, uploads, secrets. There is no list to keep.
  - **What is in flight ends** with an `AbortError`: requests, token refreshes, mutations with all their callbacks. Everything is cleared one task later, so what they still wrote goes too.
  - **The page leaves and is built again** around the clearing. `<UserScope>` from `@pyreon/core` does the same for an app shell outside `<RouterView>`. The container of `mount()` and `hydrateRoot()` holds what is mounted in it until that is unmounted, so a reset also reaches what only the page uses, such as permissions made in a component.
  - **The router loads the page again as on a first visit**, unless the app navigates. A guard or a loader that finds the session gone may call `resetScope('user')` itself and return `/login`.
  - **A sign-in waits for the sign-out before it**: `auth.signOut(); auth.signIn()` clears the page first and then goes to the provider. So does one after `resetScope('user')`, or after the `signOut()` of another provider. One that was on its way before `resetScope('user')` ends signed out with the error `cancelled`.
  - **Every other tab of the browser starts over**, once per sign-out. Tabs whose guards call `resetScope('user')` when they load do not load each other again and again, and what stood in the fields of a page does not come back with the new one.
  - **Every reset runs**, also when one throws; an `AggregateError` reports them together, and the page is loaded again as a document, which leaves behind what could not be cleared. When the visitor chooses to stay on a page that asks before it is left, it stays empty until it is loaded again: the next click or key press does that, in Firefox it can take a manual reload. So does whatever on the page cannot show nobody (`user().name`): a text, a condition, a `computed`, an `effect()` or a listener that threw when it last ran.
  - **A `computed` made at module level** has no last value after a reset: when it throws because nobody is signed in, the page gets `undefined`. An error of a `computed` that only removed content read is dropped, also when that read it through another one: it runs again when it is next read. One with an `equals` option that nothing reads tells its error then too, not at the write.
  - **The title of the tab** goes with its page: `resetScope` empties a `useHead` title when the next page sets none.
  - **Going back asks the server again after the cookies changed**: a zero page without a `Cache-Control` of its own says `Vary: Cookie` when the request had a cookie.
  - **On a server** it clears the state of its own request only, and a token `refresh()` of `@pyreon/http` belongs to one request.
  - **`perUser: false`** keeps what every user of the browser shares: `useStorage('theme', 'light', { perUser: false })`, and the same option on a store, an `asHook` singleton, permissions, a query, `useDatabase`, a synced document and command recents.
  - **`registerReset(fn)`** adds state of your own; **`resetSignal()`** ends a plain `fetch`, and `refresh()` of `@pyreon/http` hands its callback a signal.
  - **A zero app needs no call**: when a request ends the session, or leaves another `userId` in it (`sessionMiddleware({ userKey })` names another key), the browser clears before it goes on.
  - **Tests**: `render(ui, { wrap: [await withRouter({ routes }), withQueryClient(), withI18n({ … }), withTheme()] })`, and the `@pyreon/testing/vitest` setup file runs `resetScope('test')` after each test.
  - **iOS and Android**: `<UserScope>` compiles to its children, and the compiler names a call of `resetScope` as web only.

  An app that signs nobody out carries nothing of it: `@pyreon/vite-plugin` decides from the sources, with or without zero, and stops the build when `resetScope` or `<UserScope>` is in the finished files all the same, or when a file loads a `@pyreon/*` package from outside the build. In an app that does, it is about 8 KB gzipped. A `resetScope('user')` that is called in such a build after all loads the page again, like a reset that failed. `zero({ users: true })`, or `pyreon({ users: true })` without zero, always keeps it.

  What to change:

  - **Apps with a zero session:** a sign-out now deletes stored values too. Add `perUser: false` to a theme, a sidebar or another setting that every user of the browser shares. Zero's own theme and locale stay.
  - **Tests:** `renderWithRouter`, `renderWithQueryClient`, `renderWithI18n` and `renderWithTheme` are gone: write `render(ui, { wrap: [withRouter(…)] })` and read `router`, `navigate`, `client`, `i18n`, `setLocale` and `setMode` from the wrapper. `@pyreon/testing/store` and `clearToasts` are gone: the setup file, or `afterEach(() => resetScope('test'))`, does it.
  - **state-tree:** a write to a field of a destroyed model does nothing. `resetHook()` and `resetAllHooks()` destroy the instance, so call the hook again afterwards.
  - **router:** a router that two `<RouterProvider>`s show is destroyed when the last of them leaves, not the first. `destroy()` keeps the guards and hooks, so a router that is shown again asks them. When the app adds them in the setup of a component and is mounted again, they add up: `beforeEach()` and `afterEach()` return a function that removes the one they added, so call it in `onUnmount()`. A router that is shown again loads its page as on a first visit, guards included. `revalidate()` and the background refresh of a `staleWhileRevalidate` route end when the next navigation loads its data; an answer or an error of theirs that comes later is dropped.
  - **upload:** `clear()` no longer starts the files that waited. `createResumeStore` and its types come from `@pyreon/upload`, no longer from `@pyreon/upload/core`: what it saves belongs to the signed-in user, and the core entry depends on nothing.

  Upgrade: manual — add perUser: false to stored settings every user of the browser shares; import createResumeStore and its types from @pyreon/upload instead of @pyreon/upload/core; in tests replace renderWithX(ui, options) by render(ui, { wrap: [withX(options)] }). The first and the last need a decision or a second variable, so no codemod does it; TypeScript reports the import.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function next to every provider component

  `provideForm`, `provideI18n`, `providePermissions`, `provideQueryClient`, `provideRouter`, `provideHead` and `provideChartTheme` do what the provider component does, from the setup of your own component:

  ```tsx
  function App(props: { children?: VNodeChild }) {
    provideQueryClient(client)
    provideI18n(i18n)

    return <>{props.children}</>
  }
  ```

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `safeRedirectLocation(target, base)` takes the base path of the app and puts it in front of a path of the app, as the router does in the browser: `/login` is `/app/login`, and a refused target is `/app/`. A path that has the base already and another origin stay as they are. Without `base` nothing changes.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One `search` per route. A route says once which parameters its address has, and the loader, the page and its URL cells read the same checked, typed result.

  ```tsx
  // src/routes/orders.tsx
  export const search = defineSearch(
    s.object({
      q: s.string().default(''),
      page: s.coerce.number().int().min(1).default(1),
    }),
  )
  export const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search)
  const current = useSearch<typeof search>() // current().page is a number
  ```

  - `defineSearch` of `@pyreon/router` takes any synchronous Standard Schema, or a function. `search` replaces `validateSearch`; `useSearch` replaces `useValidatedSearch`, `lazySearch` replaces `lazyValidateSearch`, and the type `SearchReader` replaces `SearchValidator`.
  - A refused value counts as absent: `?page=abc&q=tea` is page 1 of `tea`. An address that the schema refuses even without the refused keys is answered like a path without a route (a catch-all page, else the 404 page), and no loader or component of the route runs. In development the console and the 404 page name the route, the key and the fix.
  - The name `search` is special in a route file now, and only what `defineSearch` made counts. A plain function there fails the build and a plain schema makes the page not found; the text says what to write. Any other export of that name is ignored, with a warning in development: give it another name.
  - The data of a loader is cached under the checked search, so a parameter the route does not know never runs it again. Such a loader gets `search` and no `query`.
  - A change of the search keeps the page mounted, as before.
  - `resolveRoute(path, routes)` answers which records serve a path, whatever its query says.
  - A route table written by hand takes the same value: `search: defineSearch(schema)`. It brings the code that reads an address, so an app without a `search` does not bundle it.
  - A broken escape in an address (`?a=%E0%A4`) reads as the replacement character.
  - `useSearchParams` and `useTypedSearchParams` are gone. Read with `useSearch()`, write with a URL cell of `@pyreon/url-state`.

  Upgrade: codemod router-search

  The steps by hand are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-search-for-a-route

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `router.destroy()`, which `RouterProvider` calls when it unmounts, ends the navigations under way: `push()` and `replace()` resolve to `'superseded'`, and neither the route nor the address changes any more. A navigation that waited for another page's run of a shared layout loader and has ended meanwhile does not start a run of its own.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `LoaderContext.path`: a loader (`loader`, `serverLoader`, `loaderKey`) knows the routed path of the page it runs for, without the base and the query, the same path guards see. In a browser the previous page is still on screen while a loader runs, so the target URL could not be read from anywhere else. Reading it does not make a page per-visitor, as `ctx.request` does.

  A loader that reads `ctx.path` is cached per path. That matters for a layout, whose record and params are the same on every page below it. A loader that does not read it keeps its cache keys.

  Upgrade: only code that builds a `LoaderContext` by hand (a test that calls a loader) must add `path`.

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pyreon's own hooks work next to the hooks of the layer in a compat app. In a component that used both, `useQuery()` left one more live query behind with every state change, and `useHead()` left its tags on the next page. `onMount()` and `onUnmount()` warned that they were called outside of a component and did nothing: in React and Preact mode from the second run of the body on, in Vue, Solid and Svelte mode always. These hooks now begin and end with each run of the body.

  `onMount()` runs again after every run of the body. To load data once, use `onMounted()` of Vue, `onMount()` of `solid-js` or `svelte`, or `useEffect(..., [])` of React and Preact. In development a warning names a component whose `onMount()` starts 25 times in a row. `useQuery()` asks the server again on every run too, unless you set a `staleTime`. A `signal()` or a `useForm()` made in the body still starts over with each run: keep such state in `useState()`, `ref()`, `createSignal()` or a store.

  The hooks of `@pyreon/hooks`, and `useSubscription()` and `useSSE()`, last as long as the component calls them, in all five modes. A timer goes on, a debounced callback keeps its last call, `useToggle()` and `useCounter()` keep their state, a connection stays open, and a focus trap keeps its place under a dialog that was opened later. A callback is that of the last run. In React and Preact mode, `useFetch()` with a URL, `useElementSize()` and `useIntersection()` no longer make a component run without an end, nor does `useDebouncedValue()` with a getter that makes a new object or date each time: the content counts.

  In every app, `useInterval()` with a getter starts over only when the time it gives changes, as its page says. Before, any signal that the getter read started it over. `useElementSize()`, `useIntersection()` and `useFocusTrap()` keep what they have when their getter gives the same element again.

  What `useStorage()`, an upload or a command sets up in a run ends with that run. What `useState(() => ...)`, `useReducer()`, `useMemo()` or a class component makes keeps what it has set up, with its effects, `onMount()` and `onUnmount()`, until the component goes or the memo makes another value. So make an object that has to last there, and not in the body or in a ref: `const [uploader] = useState(() => createUploader(...))`. `onUpdate()` works in every run too, and a store that a component makes first keeps its effects when that component runs again.

  The next run sets up before the last one ends, also when a signal has asked for it, and what is on the page goes on while the next run waits or when it throws. An `effect()` in the body that sets something and puts it back, or that sends something, belongs in `useEffect()`. What a page says with `useHead()` goes on winning when only the layout around it runs again. In React and Preact mode `onMount()` finds the refs of its component set, also after the first run.

  `useBlocker()` may get the same function in two components: when one of them goes, the other still asks. The listeners of `useCrashReporter()` end with the component, no matter where `start()` was called.

  They also work in a component that waits for its data: `createResource()` below a `<Suspense>` in Solid mode, `onServerPrefetch()` in Vue mode and `use(promise)` in React and Preact mode. Its body runs more than once, and only the run that is shown leaves something behind.

  In Vue, Solid and Svelte mode an error thrown when a component runs again reaches the `ErrorBoundary` around it. It was only written to the console, and the old content stayed.

  A run that throws leaves nothing behind in any of the five modes: its `useHead()` tags, effects and queries end, and those of the content that stays on the page go on. Without an `ErrorBoundary`, a Vue, Solid or Svelte component whose first run throws comes back when its state changes, and its `onMounted()` or `onMount()` runs then. In React and Preact mode, a component that set a state and then threw below an `ErrorBoundary` kept the rest of the page from updating; it no longer does.

  In React and Preact mode, a Pyreon component can read its props and call its handlers in `onUnmount()`. Reading one threw an error, and a handler was not called.

  In Vue mode, a watcher made in `onMounted()` or `onUpdated()` ends with the component. It used to run on. In Svelte mode, so does an `effect()` made in `onMount()` or `afterUpdate()`.

  A Vue `computed()` and a Solid `createMemo()` or `createSelector()` that reads a store lets go of it when its component is gone.

  In Solid mode `createResource()` and `createStore()` made in a component keep their state when its body runs again. A resource used to load again each time, and the signals after it lost their values. `getOwner()` in a component returns an owner that lives as long as the component.

  In Vue mode, a `watchEffect()` or the getter of a `watch()` that writes what it reads, like `count.value++`, runs once for each change, as in Vue. It used to run again and again until a limit stopped it. A watcher with `flush: 'sync'` that such a function asks for runs when the function is over.

  In Vue mode, writing the value that is there already to a `ref()`, a `reactive()` or a writable `computed()` no longer runs the body again, as in Vue. A `customRef()` made in a component keeps its value when the body runs again.

  In Vue, Solid and Svelte mode a component stops after 50 runs with an error when each run sets a new state in its body, in Pyreon's `onMount()` or in a cleanup. It used to hang the page.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugin API: `ctx.component().reads(body, params)` gives the component values an expression reads besides its own parameters (props, body-level declarations), by the name the author wrote and each with its owner, by scope. A declaration emitter sets `snapshot: true` when Compose reads its binding as a plain value (`useParams()`, `useColorScheme()`), so that a lowering knows it cannot follow it. A lowering that moves a callback out of the component's body uses it to refuse one that would no longer see the component's current values.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route guard that cannot be lowered to iOS or Android is a compile error, and a parent's guard applies to its children.

  **What to do:** if the build stops at a guard, the message names the route, the reason and the form that works.

  - `beforeEnter` takes an inline function with any body, a function declared in the file by its name, or an array of guards.
  - A parent's `beforeEnter` runs before its children's, at any depth. The page a stack opens on passes its guards too, and a redirect passes those of the page it leads to.
  - A guard is an error when it, or something it runs in this file or another, does not lower completely: an async guard, a returned path, `throw redirect(…)`, a read of `to.params`, `to.query` or `from`, a `switch` case that runs on into the next, and `!`, `!!` or `Boolean(…)` on a string union with an empty member (`'' | 'admin'`; compare it instead: `role() !== null && role() !== ''`).
  - The build stops at a `loader`, `serverLoader` or `search` in which it finds a `redirect(…)`, a `notFound()` or a `throw`, itself or in what it calls or hands a function to: guard the route instead. A `try` or a promise whose `catch` cannot throw is no such end: `api.items().catch(() => [])` compiles. A `catch` that throws the error again is one: return the failure as data.
  - `redirect(…)`, `notFound()` or a `throw` in a component's body is an error too, also where it checks for a missing provider (`if (!ctx) throw …`). Guard the route, return what the page shows then, or, for a context, which has no native form, pass the value as a prop or keep it in a store. A helper or a `computed` that throws an `Error` lowers, and compiles.
  - A statement of a component's body that has no native form is an error when it returns or opens another page (`if (!authed()) router.replace('/login')`): return what the page shows from the `if`, guard the route, or navigate in an inline function of `onMount` or `effect`. An early return of nothing, `if (!ready()) return null`, works on both platforms.
  - A guard added to a router that exists (`router.beforeEach(…)`) is an error: list it in `createRouter({ beforeEach: […] })`.
  - The build also stops where the compiler cannot read what such code runs: an import that is not found (a missing file, or an alias that is not in the `paths` of `tsconfig.json`), and a function of another package that a loader, a guard or a component's body calls only for what it does, such as `requireUser()` from `@acme/auth`, or that is the loader. A call that only reports belongs in `onMount`. When a loader uses the result, the build warns that the page opens whatever the package answers.
  - A package that is given a caught error (`captureException(e)`) reports it: the build says that this does not run natively, and goes on. What `onMount`, `effect`, `watch`, a query and the callbacks of a mutation run does not count as the page's body.
  - A handler that a web entry sets (`onExpired(() => redirect('/login'))` in `entry-web.tsx` or `main.ts`) counts for the code that calls it, although the entry itself has no native file. The CLI reads every script of the app's package for this, except tests, stories, tooling and build output. If no file sets a handler that a route calls, the build warns.
  - A guard that reads what the code of a module writes when it loads (`locked.set(true)` at the top level of a file, or `const ready = lock()`) is an error: such code does not run natively. An app that restores its session in `onMount` compiles.
  - A `.ts` file with a generic arrow function (`<T>(x: T) => x`) or a cast (`<T>x`) is read like any other.
  - `middleware`, a function as `redirect`, and routes, guards or router options that come from a variable, a spread or a computed key are errors, and so is a router created outside a component.
  - A path is answered by the same route as on the web, whatever the order of the table: `/docs/internal` before `/docs/:slug`, and an index child before its layout. Routes with a parameter, a redirect or a wildcard inside a layout work natively, and a layout receives its `params`.
  - A page or a layout can be declared in another file than the route table. An optional parameter, `{ id?: string }` for `:id?`, is absent when the path leaves it out.
  - A redirect to a path no fixed route has, an `alias` and a loader that is not an inline arrow with an expression as its body are left out with a warning; the route's own page stays.
  - A `beforeLeave` or `afterEach` hook that cannot be lowered is left out with a warning.
  - A native plugin says what its package's exports do for an app (`exportRoles`): create the router, leave a page, keep what they are given. `createRouter` is an error when no loaded plugin says so: declare `@pyreon/router` in the app's dependencies, at the version of the compiler.
  - An `afterEach` hook that is a single call, `afterEach: [(to) => track(to.path)]`, builds on both platforms.

  The guide lists every form: https://pyreon.dev/docs/multiplatform#native-routing

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a provider of Pyreon (`RouterProvider`, `PyreonUI`, `QueryClientProvider`, `HeadProvider` and the others) is set up once and stays when its parent renders again. Its children change in place, whatever they are: an element, a text or nothing. So a router no longer ends when `{user ? <App /> : null}` changes below it.

  A component you mark with `nativeCompat()` that reads `props.children` once, while it sets up, is mounted again when they change from or to a text, a number or nothing. To keep its state, read them in a function: `{() => props.children}`. One case is not followed: a component that reads them in an effect or a `computed()`, and shows what it read once inside an element of its own.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error in something that reads a signal no longer throws at the code that writes the signal. When a DOM binding, a `renderEffect()`, a `subscribe()` listener, a direct updater or the `equals` of a computed throws during an update, the error goes to the error handler, as an error in an `effect()` always did, and `count.set(1)` returns. Every other reader still updates. Before, the write threw the first such error, so a form reported a submit that had worked as failed, a stream ended, and a machine dropped its queued events, because a text on the page could not render.

  Two things still throw at the writer: the code inside `batch()`, and an error handler that throws itself. The first run of a binding throws where it is mounted, as before.

  In a browser, such an error is now reported with `reportError()` when no `setErrorHandler()` takes it, so `window.onerror`, error monitoring and test runners see it. That is new for an error in an `effect()`, which was only printed: your monitoring may show errors that were always there. With the setup file `@pyreon/testing/vitest`, such an error fails the test run in happy-dom too. A server and an old browser print, as before. `registerErrorHandler()` hears of these errors and does not take them, so `window.onerror` gets them as well. An error that ends a mount, with no boundary around it, is printed and given to `registerErrorHandler()`, as before.

  A `redirect()` or `notFound()` that nothing takes is no error of the page: it is printed, as before, and never reported.

  `bindRichTextToSignal`'s `onError` gets the errors of the conversion and the editor, no longer those of other readers of your signal.

  Upgrade: manual — a `try`/`catch` around a write, and a test with `expect(() => count.set(1)).toThrow()`, no longer get the error of a reader. Use `setErrorHandler()` or `registerErrorHandler()`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README says that an `<ErrorBoundary>` lets `redirect()` and `notFound()` pass, and what to check in your own `try`/`catch`.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README examples of redirects, links, guards, middleware, pending components and search params compile.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - After `resetScope()` or `destroy()`, what a router started before keeps nothing and starts nothing: a prefetch that still waited for the code of its page, or for another page's run of a shared layout loader, runs no loader, and `preloadRoute()` in a browser puts no data in place.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Link>` and `useLink()` follow a `prefetch` that changes to or from `"viewport"` after the page was shown, and a `<Link>` without children shows its new address as its text.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterProvider>` may come and go around a router that was made once, in a module:

  - A router that is shown again after it was hidden loads the data of its page and asks its guards. A `push()` at the same moment goes first, so a sign-in that shows the app and goes to `/orders` ends on `/orders`. When the server answers with a page of its own (a sign-in page in front of the app), that page is loaded.
  - A navigation that still waits when the app is unmounted ends there: the address stays as it is, and no further request starts.
  - When two providers show one router and one of them leaves, the back button works for the other one.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterView announceRouteChanges={…}>` follows a value that changes after the view was shown. The `router` of `<RouterProvider>` and `<RouterView>` is read once, when they are mounted; the reference says so.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A redirect gives way to a newer navigation, and a loader's not-found page keeps its layouts' data

  - When a guard, a middleware or a loader redirects while another navigation starts, the newer navigation wins.
  - A browser that takes over a page whose loader answered `notFound()` on the server has the data of the page's layouts, also when the route has a guard.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A stored page (ISR, SSG) is rendered from exactly what its key says.

  - For a route with a `search`, the key is the path plus the checked search: `/orders`, `/orders?page=1` and `/orders?utm_source=x` are one page, `/orders?page=2` is another.
  - Parameters that a `cacheKey` does not tell apart are not in the address while the page renders. In the browser the page hydrates as it was rendered and then goes to the search of the address bar.
  - Pages of addresses with a query take at most a fifth of `maxEntries`, in a store of your own too; the least used goes first. Each process counts the pages it stores and serves, so give the entries of a shared store a lifetime. An address with a query over 512 characters or with more than 32 parameters is rendered and not stored.
  - `createISRHandler` around a function that calls your handler does the same, also when the function hands on a copy of the request. It does not ask that function for a compressed page when the page is for the store: compress in front of the cache.
  - A page is stored only when the cache can run the app's middleware again for the next visitor. `createISRHandler` around a plain function that calls a handler with middleware stores none of the pages it ran for, and says so once. Write `createISRHandler(wrapServer(handler, fn), options)`: the middleware then runs in front of the cache for every visitor.
  - The middleware runs in front of a background render too. When it answers that render itself, the stored page stays, and the log says so with the status.
  - With `'path-only'` or a `cacheKey` of your own, a function in `createISRHandler` that is not a page handler (a feed, for example) gets the URL with the parameters the key keeps, and no others.
  - A visitor with a `Cookie` or `Authorization` header, whose page is not stored, gets the page of the address they opened. When they leave a page that never ends, the cache lets it go after `revalidateTimeoutMs`.
  - `revalidateNow('/posts/[x]')` also finds the page visited as `/posts/%5Bx%5D`, and the other way round; the same for `|` and `!'()*`.
  - The code for that is only in a client that needs it. zero sees it in the build. With `@pyreon/server` alone, pass it when you write pages with `prerender()`: `startClient({ App, routes, storedPages })`.
  - `startClient` of `@pyreon/server` runs the loaders of the route when the page came without server markup.
  - A prerendered page is the page of the empty search. A route whose `search` refuses it has none: the build reports the reason and writes no file.

  Upgrade: manual — a function around a handler with middleware goes into `wrapServer` before `createISRHandler`; a `cacheKey` that ignores a parameter the server renders must include it now; a `cacheKey` that only dropped tracking parameters can go where the route has a `search`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - URL cells: `useUrlState` gives writable signals that read and write the address of the router above the component, on the server too.

  - A cell is a `Signal<T>`, so it fits wherever a signal fits: a form field, a query key, a table.
  - `useUrlState(search, options)` gives one cell per key of a route's `search`. The other two forms, a key with a default and an object of defaults, stay.
  - The cell finds `@pyreon/router` by itself. On the server it shows what the address of the request says: `?page=3` renders page 3. Make it in the component that needs it, or in a store: a cell made in a module belongs to no request, so on the server it shows its default and a write to it is ignored.
  - All writes of one tick are one navigation and one history entry, and Back and Forward bring all of them back. `resets: 'page'` takes the page number out in the same entry.
  - A value longer than 8192 characters, or JSON deeper than 32 levels, gives the default.
  - `setUrlRouter`, `batchUrlUpdates`, `UrlRouter` and `UrlNavigateOptions` are gone. New types: `UrlCells`, `UrlWriteOptions`.

  Upgrade: codemod url-state-own-router

  What changes for a router object of your own is in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#url-cells-find-the-router

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/sized-map@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Each loader keeps its own data. A layout and its index page, or two routes with the same `loaderKey`, no longer show each other's data: cache entries and shared in-flight runs belong to the loader function plus its key. `invalidateLoader` takes the same keys as before; a predicate also sees the keys of loaders that are running, and may see a key twice.

  Routes that use the same loader function with the same `loaderKey` still share one entry. In a zero app in SSR or SPA mode every route has its own loader function, also when two routes re-export one loader or a page is expanded per locale: each loads its own data, with one more request.

  The data sent with a server-rendered page also reaches the right layout or page when several of them are at one path and not all of them have a loader. If your client entry has no hash in its file name (`clientEntry: '/dist/client.js'`), purge cached HTML when you update: the new script does not find such a page's data in HTML written by an older version.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A plain object is text, whatever its keys are. Only JSX and `h()` create a VNode.

  What they create carries a mark (`$$pyreon`), which `{ ...vnode }` keeps. Every other object renders as text on the client, on the server and in hydration. In development, the first one with the keys of a VNode logs a warning that says how to build a VNode.

  **Update all `@pyreon/*` packages together:** a 0.59.0 renderer or compat package next to a 0.59.1 core shows some JSX as text.

  What to change in your code:

  - **A VNode built by hand is a type error now.** The `VNode` type requires the mark, so `const v: VNode = { type: 'b', props: {}, children: [], key: null }` does not compile. Write `<b />` or `h('b', null)`.
  - **JSX does not survive `JSON.stringify`.** Send data and create the JSX where you render it. That includes JSX returned from a route loader, which reaches the browser as JSON; a development warning on the server names the route and the field.
  - **`structuredClone` of a VNode throws.** Clone the data instead.
  - **Island props:** elements and fragments in a prop of an `island()` still work, and now have their own encoding. A component element there, and any JSX in the props of a `serverIsland()`, becomes `null` with a development error.
  - **Store state:** a field with JSX that still holds the value of the store's setup is not sent, so the browser keeps its own. Once the server wrote the field, it is sent with `null` in the place of the JSX. Both log a development warning. Keep the data in the store and create the JSX where you render it.
  - **JSX in state is one value.** `reconcile()`, `deepPatch()`, `merge()` of `@pyreon/ui-core` and Solid's `setStore()` replace it as a whole instead of merging into it.
  - `isValidElement` of `@pyreon/react-compat` and `@pyreon/preact-compat` returns `false` for a plain object, as in React and Preact, and their `cloneElement` returns anything that is not an element as it is.
  - `isDocNode` of `@pyreon/document` accepts a parsed document tree whose nodes have a `key`.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Prefetching a link no longer runs the route's loaders by default. It loads the route's code; the loaders run at the navigation, after the route's guards.

  The rule: outside a navigation, a loader runs only for the exact URL the router is at (path and query) once its guards have passed, or when its route opted in.

  **To keep a route's data prefetched, opt in**: add `prefetchLoader: true` to its record, or in zero `export const prefetchLoader = true` in the route file (a `true`/`false` literal; anything else fails the build). It states that the loader is safe to run for a visitor who may never open the page or whom its guards refuse: no side effects, and access checked at the data source.

  What changes:

  - `<RouterLink prefetch>` loads the route's code (lazy components, lazy `validateSearch`) and runs only opted-in loaders. It never runs a guard, and never prefetches a server loader.
  - `prefetchLoaderData(router, path)` follows the same rule. A server warming its router's own URL works as before: the guards, then every loader of the chain.
  - `preloadRoute(router, path, request)` throws when `path` is not the URL the router is at, as `runServerLoaders` already did. Create the router at the path you render: `createRouter({ routes, url: path })`. To warm another route's code, call `router.preloadComponents(path)`.
  - `revalidate()` on a page the guards refused runs no local loader.
  - zero: `<Link>` and `prefetchRoute()` warm code only and inject nothing into `<head>`. `ssg.speculationRules` lists only a page's links to other prerendered pages, and its link scan reads single-quoted and unquoted `href`s.

  Also fixed: under a `base`, the dev server and SSG hand the router the URL with its base, so a route whose own path starts with the base (`/docs/x` under `/docs`) and the base root with a query resolve to the page that renders. `renderWithRouter({ router })` without a `route` settles the router at its own URL.

- [#5381](https://github.com/pyreon/pyreon/pull/5381) [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A navigation guard or route `middleware` answers with `true` or nothing to continue, `false` to cancel, or a string to redirect. From this version on, a guard that returns another value, for example `null` from `() => session()`, cancels the navigation. Write the answer instead: `beforeEnter: async () => ((await session()) ? true : '/login')`.

  - `onError` receives an `Error` for such a value, in production too (without an `onError`, the console). Development also prints a warning, once per guard and route, with the route's pattern and the type of the value.
  - A leave guard (`beforeLeave`, `onBeforeRouteLeave`) decides nothing about access: there another value lets the navigation continue, with the warning.
  - The rule is the same on a navigation, on the first navigation, in a server render and on a data request.
  - `pyreon doctor diagnose` explains the messages, and warnings name guards from `onBeforeRouteLeave` and `onBeforeRouteUpdate` by their own name.

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every navigation guard and hook runs once per navigation, also when one of them is removed meanwhile. Guards and blockers that keep adding more of them cancel the navigation with an error that says so.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `node`, `bun` and `deno` runners share one static-file resolver, and every request gets an answer.

  - A static path is decoded once and must name a public file inside the client folder. File names that need encoding (`/my%20file.pdf`) are served by all three runners, and the Deno runner now honours `base`. A symlink is served only when it leads to a public file inside the client folder; copy a file that lives elsewhere into `public/`.
  - All three serve files without an extension (`/.well-known/apple-app-site-association`, `/CNAME`), answer `HEAD` for a file, match file types without regard to case (`/logo.PNG`), and revalidate `sw.js` and `*.webmanifest`. A path that names no file goes to the app, also one with a slash at the end or a malformed escape. The build's records (`_pyreon-*.json`) and platform configuration (`_headers`, `_redirects`, `_routes.json`, `_worker.js`) in the client folder are not served.
  - The Deno runner needs to read the client folder only: `deno run --allow-net --allow-env --allow-read=dist/client dist/main.js`.
  - A `TRACE` request is answered with 501, and a response that Node or Deno cannot write with 500. The runners and the dev server keep serving after either.
  - `safeRedirectLocation` returns a value that is always a valid `Location` header: characters a header cannot carry are percent-encoded, so the redirect names the same URL. The preview endpoint, form posts and the dev server use it too.

- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/core@0.59.1
  - @pyreon/sized-map@0.59.1

## 0.59.0

### Patch Changes

- [#5272](https://github.com/pyreon/pyreon/pull/5272) [`9eac264`](https://github.com/pyreon/pyreon/commit/9eac264d0a7d99e59089807631397b978725f878) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prefetch of another path no longer changes the page on screen. Hovering a link whose loader throws `notFound()` used to turn the page on screen into the not-found page, and a sibling page's prefetch (`/items/2` from `/items/1`) replaced the stored loader data of the page on screen. `prefetchLoaderData` and `preloadRoute` now write the not-found state only for the path on screen. They no longer replace the data of a record on screen with another path's data. That result stays in the loader cache, and navigating there uses it. A record not on screen is still stored ([#5261](https://github.com/pyreon/pyreon/issues/5261)).

- [#5243](https://github.com/pyreon/pyreon/pull/5243) [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Guards that start each other's navigation with `push()` / `replace()` synchronously are now stopped in the browser too ([#5146](https://github.com/pyreon/pyreon/issues/5146)). Before, only returned redirects were capped there, so two guards pushing each other locked the tab.

  A `push()` that a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls synchronously while it runs starts its navigation one step call deeper. A navigation started 11 step calls deep is stopped in every build: that `push()` rejects with a `[Pyreon]` error (in development naming the routes in the cycle and the steps that started them; in production a short message with a docs link), and the router stays on its last committed route.

  What decides is whether the `push()` is made inside a step call, not whether the hops commit: an `afterEach` ping-pong that pushes synchronously commits every hop and is stopped at 11 too.

  What is not stopped:
  - **A push made outside a step call** (after an `await` in the step, from a timer, or from the app's own code) spins as before, in every build. From outside it looks the same as a person typing or dragging a slider faster than the loader. Development warns once when 500 such navigations start with none committing. Production carries no counter and no warning. One whose hops commit is neither stopped nor warned about, as before.

  Clicking a link again while its page loads restarts the navigation, as before. Returned redirects keep their cap of 10.

  `pyreon doctor diagnose` and the MCP `diagnose` tool explain the stopped step loop (development and production text) and the development warning.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/sized-map@0.59.0

## 0.58.0

### Minor Changes

- [#5143](https://github.com/pyreon/pyreon/pull/5143) [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router data path fixes.

  - A client navigation's data request sends the page's query as written (`?tag=a&tag=b`, `?flag`), and the same for `from`; zero's data endpoint gives the server loader a `request` with the page's URL and the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load ([#5095](https://github.com/pyreon/pyreon/issues/5095)).
  - A guard or route middleware whose lazy chunk is stale after a deploy loads the target as a document (the first navigation reloads once), like a stale `validateSearch` chunk, and so does a lazy loader whose chunk is stale (a `revalidate()` reports it and keeps the data); any other client guard throw is reported through `onError` and still cancels the navigation. Server behaviour is unchanged ([#5103](https://github.com/pyreon/pyreon/issues/5103)).
  - zero's data endpoint parses the target once, as the page URL, and every reader gets that URL: the route-middleware gate, the router's guards, `useRoute`, the loader context, the server loader's `request` and `currentRequest()` (the endpoint runs the loaders in the page request's scope). Only the `fetch` headers differ from a full page load: `Accept`, `Sec-Fetch-*`, `Referer`. A target (or `from`) holding a raw control character or a trailing space, which URL parsing drops, is refused with a 400: the guard could otherwise approve `role=adm\nin` while the loader read `role=admin`.
  - A navigation the framework starts and nobody awaits (`RouterLink`, zero's `<Link>`, a locale switch, `<Form>`'s redirect and revalidate) that fails is reported once through `onError` (or the console), never an unhandled rejection.
  - A `revalidate()` the server refuses no longer keeps the old data on screen: a guard denial (403/404), a guard or middleware failure, a middleware's `{ document: true }` envelope (401/403), or an HTML page instead of data (a sign-in page, a redirected fetch) reloads the page once per URL per minute, never over a navigation in flight; otherwise the route shows its error state until data comes back or a navigation commits. A server failure (the loader failed, which the endpoint now marks with `failed: "loader"`; any other 5xx that names no failed step, such as a proxy's 5xx page or a gateway's JSON error; the network) keeps the data, reports through `onError` and rejects `revalidate()` ([#5130](https://github.com/pyreon/pyreon/issues/5130)).
  - A guard or route middleware that throws on the first client navigation is reported once and shows the route's error state instead of a blank page; on later navigations a route middleware throw is reported and cancels, like a guard's.
  - `pyreon doctor diagnose` explains the new messages.

- [#5171](https://github.com/pyreon/pyreon/pull/5171) [`ac03b8a`](https://github.com/pyreon/pyreon/commit/ac03b8ad555e22c2553ef1c5fe5ad54684baaea9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route loader that reads `ctx.request` now makes its page per-visitor, like `currentRequest()` and `useCookie` already did ([#5132](https://github.com/pyreon/pyreon/issues/5132)). Before, the loader got the `Request` object directly, so nothing marked the render: under ISR's default key an anonymous render of the page was stored, and a signed-in visitor was then served that stored page as a HIT (no data leaked, but the visitor never saw their own state).

  `ctx.request` is now an accessor. Reading it during a page render (`preloadRoute`, `createHandler`, `renderPage`, zero's SSR and ISR, the `/_pyreon/data` endpoint, OG images) marks the request per-visitor: the response gets `Cache-Control: private` and `x-pyreon-per-visitor: locals`, and ISR neither stores the page nor serves it from the cache. A loader that never reads it keeps the page cacheable. Nothing in the framework reads it on the loader's behalf.

  The mark goes to the request the data belongs to, wherever the read happens: a loader that hands its context to shared code (a batcher whose flush timer another request set, a worker started at module load) still marks its own page, and the request doing the reading is marked too. Assigning `ctx.request` replaces the value; reading it back still marks. The server renderer (`@pyreon/runtime-server`) installs the accessor; without it, `request` is a plain property, and a browser bundle carries only the small hand-off.

  **Behaviour change.** A page whose loader (or layout loader, or server loader) reads `ctx.request` is no longer stored by ISR, under the default key or a custom `cacheKey` function: it renders on every request. That includes:

  - any read, even `new URL(ctx.request.url)`;
  - destructuring the parameter (`loader: ({ request }) => …`) or spreading the context (`{ ...ctx }`), which read the accessor whether or not the value is used;
  - passing it on (`getSession({ request })`, `getCollection('blog', { request })`, `isPreview({ request })`).

  To keep such a page cached:

  ```ts
  // before: reads the request only for the URL, so the page was cached
  export const loader = async (ctx) => getPost(new URL(ctx.request!.url).searchParams.get('id'))
  // after: read the URL through params / query; the page stays cached
  export const loader = async ({ query }) => getPost(query.id)
  ```

  - Read the URL through `params` and `query`, never through `request.url`.
  - Do not destructure `request` in a loader that does not need it.
  - Decide visitor-dependent redirects in route middleware: in zero it runs in front of the ISR cache for every request, HITs included, and does not make the page per-visitor unless it puts visitor data in `ctx.locals`.
  - A page that really renders per-visitor data is rendered for each request: serve it with `mode: 'ssr'`, or keep the page the same for everyone and personalise a server island.

  **Preview: pass the loader's context itself.** The preview recipe is now `export const loader = (ctx) => getCollection('blog', ctx)` (or `isPreview(ctx)`). Given a loader context, `isPreview` and `@pyreon/zero-content`'s `getCollection` check the verified-preview flag without reading `ctx.request`, so a public blog stays ISR-cached. That is safe because ISR skips its cache for every request that carries the preview cookie, verified or not: a preview answer is never stored, and a forged or expired cookie only gets a fresh public render. The old form, `({ request }) => getCollection('blog', { request })`, still gives the right answer but makes the page per-visitor (never cached); change it to `(ctx) => getCollection('blog', ctx)`.

  **Per-user ISR through a loader is gone.** A page whose render read the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session, `ctx.locals` with visitor data) is never stored, whatever the `cacheKey`: the framework cannot know a key covers everything the render read, and `cacheKey: (req) => new URL(req.url).pathname`, the documented way to strip analytics parameters, would otherwise store one user's page for everyone. A session-keyed `cacheKey` no longer caches personalised pages; use `mode: 'ssr'` for them, or keep the page the same for everyone (check the visitor in route middleware) and personalise a server island. A `cacheKey` function still chooses the entry and still lifts the credential refusal for pages that read nothing of the visitor. The docs, the ISR runtime warnings and the build warning no longer suggest a session `cacheKey`.

  Code that copies a loader context should copy its property descriptors (`Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))`) rather than spread it.

- [#5140](https://github.com/pyreon/pyreon/pull/5140) [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Navigation safety: guard push loops on the server stop at the redirect cap, the initial gate opens with the path, and `loading()` always returns to false.

  - **On the server, guards that navigate each other no longer loop forever ([#5112](https://github.com/pyreon/pyreon/issues/5112)).** During a server request a navigation started while another one runs (a `router.push()` / `router.replace()` from its guard, route middleware, route `redirect` function, loader or `afterEach`) belongs to that navigation's redirect chain, so it meets the existing cap of 10 redirects. Before, each push started a fresh count: two guards that push each other (or a guard that pushes its own route) looped in microtasks, pegged a core and starved every timer of the process. Past the cap the request fails (`preloadRoute` / `renderPage` reject, so the host answers 500 with `no-store`; `runServerLoaders` answers `guardError`). The navigations a guard starts now run inside the request: the answer (a redirect to where the chain ended) waits for them, and nothing keeps running after it.
  - **What is capped on the client is unchanged: returned redirects only.** A chain of more than 10 redirects that guards, middleware, loaders or route `redirect` functions RETURN is cancelled, and is now also reported (`onError` receives an `Error`, "more than 10 redirects in one chain"; before it only logged in dev). A navigation the client starts with `push()` / `replace()` always starts its own count, as before: app code legitimately navigates from navigations (an `afterEach` that normalises the URL, a run of `replace()` calls), and no timing rule tells those from a loop. Guards that `push()` each other on the client still loop, as before ([#5146](https://github.com/pyreon/pyreon/issues/5146)); return the path instead.
  - **A guarded layout never renders before its guard's redirect ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** On an SPA cold start the commit opened the initial gate before it moved the path, so for one render `<RouterView>` mounted the refused route's components. The gate, the initial error state, the tab stacks, the not-found state and the path now change in one batch.
  - **`currentRoute()` never exposes a refused or not yet approved initial route ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** While the initial gate is set, `currentRoute()` / `useRoute()` carry the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) no longer shows a denied route's title over a blank view. For a route with guards, middleware, a `redirect` or a lazy `validateSearch` the gate is set from `createRouter`; guards added later with `router.beforeEach()` set it when the initial navigation starts.
  - **`loading()` / `useTransition()` return to false after every navigation ([#5104](https://github.com/pyreon/pyreon/issues/5104), [#5109](https://github.com/pyreon/pyreon/issues/5109)).** A throw from a route `redirect` function, a blocker, route middleware or the commit no longer leaves the count up, and a lazy route component loading in `<RouterView>` no longer counts as a navigation (it left `loading()` true for the page's life).

  Upgrade: code reading `useRoute()().meta` or `matched` outside `<RouterView>` before the initial navigation is approved now sees an empty `meta` and no records until it is. A guard that navigates should return the path instead of calling `push()`.

  `pyreon doctor diagnose` explains the redirect-cap message.

  Dev SSR (`renderPage({ bailOnUnmatched })`) and zero's dev error overlay read the route at the path, so a guard-denied page is not answered as unmatched.

- [#5143](https://github.com/pyreon/pyreon/pull/5143) [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A repeated query key keeps its FIRST value, as `URLSearchParams.get()` does.

  `parseQuery`, and with it `route.query`, `to.query` in guards, `useRoute().query`, the loader context's `query` and `validateSearch`'s input, used to keep the LAST value of a repeated key. A server loader that reads its `request.url` with `URLSearchParams` gets the FIRST, so a guard and a loader could disagree on one URL: with `/t?role=admin&role=x` a guard that refuses `role === 'admin'` read `x` and approved, while the loader read `admin`. Now both read `admin`. The Swift and Kotlin routers' `parseQuery` change the same way, so a URL gives the same `query` on web and on device; the Swift router also skips a pair with an empty key (`=x`), as the web does (it read it as the key `x`).

  Upgrade: an app that relied on the last value of a repeated key now gets the first. Use `parseQueryMulti` (or `URLSearchParams.getAll()`) to read every value.

### Patch Changes

- [#5159](https://github.com/pyreon/pyreon/pull/5159) [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server action called directly in the browser returns the failure its type promises ([#5136](https://github.com/pyreon/pyreon/issues/5136)).

  `defineAction(schema, handler)` is typed `Action<T | ActionFailure<ActionInputError>>`, and on the server `await createPost(input)` returned the schema's `422` failure. In the browser the same call threw `new Error(body.error)` for every non-2xx answer, so `isActionFailure(result)` was never true and the field errors were dropped. Every caller of an action now reads its answer through one function, and each ends the way the action's type says:

  - A `fail(status, data)` the handler returned, the schema's `422` included, resolves a direct call with an `ActionFailure` (`status` and `data` intact) in the browser, as on the server. A `fail(500, …)` is a failure too, never confused with a crash.
  - A thrown error, or an answer the action did not produce, rejects the call: a middleware refusal (`401`, the origin `403`, `413`), an unknown action, a proxy's error page, a network failure. The message carries the HTTP status. `useSubmission` keeps that status in `status()` (it was `500`, or nothing for a JSON refusal).
  - A redirect is followed by one rule for every caller: a path in the app goes through the active router (so `base` applies; it used `location.assign` with the base-less path), an `http(s)` URL loads as a page (the router used to rewrite it to `/`), and a target that is not navigable (`javascript:`, `//host`) is never followed. A direct call whose action redirects in-app starts the navigation and rejects with the redirect error, as on the server (it resolved with `null`); check `isRedirectError(err)`, now exported from `@pyreon/zero/actions`. If the router navigation a redirect starts fails, the router reports it once (`onError`, else the console) for every caller, never as an unhandled rejection. A call nobody awaits (`onClick={() => save()}`) does not report that as an unhandled rejection; a real failure is still reported.
  - When middleware in front of the action redirects (a sign-in gate), the server turns the redirect into an answer the browser's `fetch` can read, and the browser loads the sign-in page, on this origin or another (Auth0, Okta: a cross-origin redirect used to fail as "Failed to fetch"). A `next=` that named `/_zero/actions/<id>` names the page the visitor was on. Any other answer of a gate (`401`, `403`) rejects the call with its status. A `307`/`308` back to the same action request runs the action and returns its answer.
  - An answer without zero's action answer header is never read as an action's answer: a static host's page or a foreign JSON body is an error naming the endpoint to check, with its real status. An unknown action says to reload the page (it was built before the latest deploy).
  - The direct call posts to `<base>/_zero/actions/<id>` (it ignored `base`; with no active router it uses the `base` the plugin built the app with), and refuses an argument holding a `File`, `Blob` or `FormData`, which JSON sent as `{}`.
  - A handler that returns nothing resolves the call with `undefined` in the browser too (it was `null`), and `useSubmission().result()` is `undefined` after it.
  - A handler that returns or throws a `Response` is reported as an error with a `[Pyreon]` message on every path (a returned one was sent as `{}`).
  - `<Form onSuccess>` runs only when that submission succeeded. A redirect after an earlier success called it again with the old result, and of two forms of one action only the last one submitted got its `onSuccess`.

  In production the browser's messages are short (`[Pyreon] Action failed: HTTP <status>`, `… was called directly with a binary argument`, `[Pyreon] Action redirect to "…" is not navigable`); a development build adds the explanation, and `pyreon doctor diagnose` (the MCP `diagnose` tool) explains each short form.

  The direct call and `<Form>` send `X-Zero-Action: 1`; `/_zero/actions/<id>` answers that header with the same JSON envelope page form posts use. Other clients of the endpoint get the plain answers as before.

  - `<Form>` and `useSubmission` on a new page still read the answers of a zero server from before this change (a rolling deploy), when the body is exactly the old envelope at its status and no redirect was followed. A direct call to an old server rejects until the server is updated.
  - A cross-origin caller needs `X-Zero-Action` in the CORS allowed headers and `X-Zero-Action-Answer` in the exposed headers (`corsMiddleware({ allowedHeaders, exposedHeaders })`).
  - `classifyRedirectTarget(target, outcome?)` (`@pyreon/router`) takes what the caller does with a blocked target for its development warning; for an action's redirect it says that nothing navigates instead of `Redirecting to "/" instead.`

  Upgrade: manual — code that wrapped a direct action call in try/catch to read a validation failure must check `isActionFailure(result)` on the resolved value instead; a 4xx the action returned no longer rejects. A direct call whose action redirects in-app now rejects with the redirect error: code that awaits it (`await save()` inside an async handler) and shows its error (`catch (e) { show(e.message) }`) adds `if (isRedirectError(e)) return` first. A proxy or host that answers `/_zero/actions/*` itself must pass zero's answers through with their `X-Zero-Action-Answer` header.

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0
  - @pyreon/sized-map@0.58.0

## 0.57.0

### Minor Changes

- [#5092](https://github.com/pyreon/pyreon/pull/5092) [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The default loader cache key covers the query, so a query-only navigation no longer serves the previous query's data ([#5089](https://github.com/pyreon/pyreon/issues/5089)).

  **Fixed.** The default key was `path + params`. A loader that read `query` (`?page=1` → `?page=2`) was served the cached result of `?page=1` for its `gcTime` (5 minutes by default): the URL said page 2 and the page showed page 1. The default key is now path + params + the WHOLE query: a loader never answers another query's data, and it re-runs on any query change.

  **New.** `queryReadKeys()`: `createRouter({ loaderKeys: queryReadKeys() })` keys each loader on the query parameters it READS. Each loader's `ctx.query` records the parameters it reads, and its entry is keyed on path + params + those parameters' raw values. A loader that reads no parameter (a layout's session loader) is never re-run by a query-only navigation, a parameter no loader reads (`utm_source`) refetches nothing, and only raw strings are compared, so validated values such as a `Set` cannot collide. The run is keyed on the WHOLE query instead when the loader enumerates `ctx.query` (spread, `Object.keys` / `entries`, `JSON.stringify`), or when its returned data could read the query later, whether or not the loader read it during the run: one complete scan of the settled data (every own key, any depth; skipped on the server) finds a function, a getter, the query view (replaced by a plain copy), any object other than a plain object, plain array, `Date`, `RegExp` or binary data (a Promise, Map, Set, class instance, a `Date` or `Array` subclass), more than 1,000,000 own keys, or a Proxy whose traps throw. Remedy: return plain data, or give the route a `loaderKey`. A `Proxy` in the data cannot otherwise be detected. A read through the view (or through a closure over `ctx`) after the loader settled drops the entry. It is a separate value, so an app without loaders does not bundle it (about 1 KB gz); zero passes it for apps whose routes have client loaders. `ctx.query` is then a tracked view: it is not structured-cloneable, so copy it with `{ ...ctx.query }`. A loader whose set of read parameters depends on outside state (auth, a fetched flag) should set a `loaderKey`. An explicit `loaderKey` still decides alone. The page stays mounted through a query-only navigation, as before ([#4814](https://github.com/pyreon/pyreon/issues/4814)): the new data arrives through `useLoaderData()`.

  **Fixed.** A client navigation's data request (`hasServerLoader` routes) never parses a page as data any more ([#5084](https://github.com/pyreon/pyreon/issues/5084)). An answer `fetch` reached by following a redirect, an answer that is not JSON (a proxy's login page, an SPA fallback in front of the endpoint), and a `{ document: true }` envelope (zero: a gate refused the request) load the page as a DOCUMENT, so the visitor sees what a full page load shows. Before, the first two threw `SyntaxError: Unexpected token '<'` into the route error boundary and a refusing gate surfaced as "data endpoint returned HTTP 401". The document load uses the path as the navigation asked for it (repeated keys and spelling kept). It never targets the page already on screen, compared in one canonical form (trailing-slash policy, base, parsed and re-serialised query): the cold start and a revalidate of the current page fail into the route error boundary with the reason instead. As a belt for hosts that rewrite URLs in ways the comparison cannot model, the cold-start chain of a freshly loaded document (its first navigation replaying the URL on screen, and the redirects that follow) never loads a URL this tab loaded that way in the last 30 seconds (a short list per base path in `sessionStorage`, cleared by a data answer); a visitor's own navigation (Back and click again) is never refused. It never leaves the origin: a path such as `//host` is refused, not followed. A hash- or memory-mode router, which cannot load a route as a document, fails the navigation with that reason. A 403/404 JSON answer WITHOUT `document` is the server's router guards refusing (`navigation denied`, or a guard's `notFound()`): the navigation is cancelled. Any other failed answer (5xx, network) rejects `push()` and never commits the target, with or without `onError`. `runServerLoaders` loads the target's lazy `validateSearch` before its guards (the initial navigation's preparation step) and returns the new `{ kind: 'prepareError', error }` when that chunk fails, with no guard and no loader run.

  **Behaviour change and what to do instead:**

  - A loader whose route has no `loaderKey` now runs again on a query-only navigation (any parameter, or, with `queryReadKeys()`, a parameter it reads). With `queryReadKeys()`, a loader that reads the query some other way (`location.search`, a global) is not tracked: read it from `ctx.query`, or set a `loaderKey`.
  - `router.invalidateLoader('<key>')` with a hand-built DEFAULT key: the key now ends in `?<the whole query>` (with `queryReadKeys()`: `?<read parameters>`, `/search:{}?q=a`; a parameter the URL lacks is the bare name). Give the route a `loaderKey` and invalidate by that, or pass a predicate.

  Upgrade: manual — to keep layout loaders from re-running on every search, pass `loaderKeys: queryReadKeys()` (zero does); a loader that reads the query other than through `ctx.query` sets a `loaderKey`; code that invalidates a hand-built default key uses a `loaderKey` or a predicate; a hand-written router with `hasServerLoader` routes passes `serverData: serverData()`.

  **Breaking (0.x minor).** The data-endpoint client is a separate value: `createRouter({ serverData: serverData() })`, or `serverData` on a `hasServerLoader` record (zero's generated routes set it). An app without server loaders no longer bundles it. A hand-written router with `hasServerLoader` routes and no client fails those navigations with a message naming `serverData()`.

  **New.** `lazyValidateSearch(() => import('./page').then((m) => m.validateSearch))`: a route `validateSearch` that lives in a lazily loaded module. The router loads it in the async part of a navigation (before middleware, guards and loaders read `to.search`), in `preloadComponents` / `preloadRoute` (SSR, SSG and the hydrating client), when `RouterView` loads the route's lazy component, and in `prefetchLoaderData`. Every pipeline (a navigation and the initial navigation of a deep link, on the server and the hydrating client) resolves it in ONE preparation step, after blockers (which see the raw search) and before route middleware, `beforeEnter` and `beforeEach`, so guards see the same validated `to.search` whichever way the route was reached. Matching stays synchronous, so a route resolved before its module has loaded carries the raw query as `search`; a component of that route never sees it. A plain function `validateSearch` is unchanged.

  A chunk that fails to load is retried with the same policy as `RouterView`'s lazy component (3 retries, 500 ms / 1 s / 2 s). If it still fails, the navigation fails and NOTHING commits: the route on screen stays, `onError` hears of it, and the next attempt runs the whole pipeline again. A stale chunk after a deploy loads the target as a document, so the server serves the new build and gates it. When the FIRST navigation of a document fails this way before anything is on screen (the router's initial navigation, or a navigation that replaces it, such as zero's cold-start replay of the URL), the initial gate stays shut and SSR answers with an error. On the client the app hears of it exactly once, after one retry series; `RouterView` renders the route's `errorComponent` (with the route props, `error`, and a `reset` that reloads), else a default alert, until a route commits; and `isReady()` resolves. A stale chunk there reloads the page once per path per minute (`RouterView`'s stale-chunk reload follows the same rule); a reloaded page that still fails reports instead of reloading again.

  **Fixed.** A Back/Forward navigation that throws (route middleware, a blocker, a route `redirect` function) was an unhandled rejection that left the URL on the target. It is reported through `onError`, and the URL goes back to the route on screen, as for a refused traversal. A Back/Forward step to a server-loader page whose data answer is a page loads it as a document: a reload of the URL the browser shows, fragment kept.

- [#5106](https://github.com/pyreon/pyreon/pull/5106) [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route guard or route middleware that throws on the server now fails closed, and the single-fetch data endpoint runs the target route's guards before its server loaders ([#5102](https://github.com/pyreon/pyreon/issues/5102)).

  **Fixed (security).** In 0.56.0 and earlier, a `beforeEnter` / `beforeEach` guard or route `middleware` that THREW on the server during the initial navigation was treated as "cannot decide here, let the client decide". The server rendered the guarded route, ran its loaders, embedded their data in the page, and answered 200. A deny-by-default guard that threw because the service it checks was down (an auth service, a database timeout) or because of a bug sent the protected page and its data to whoever asked. The client's later re-check could not take back what was already sent. A guard that RETURNED `false` or a path was always enforced.

  Now a throw (or a rejected promise) from a guard or route middleware on the server stops the request. `preloadRoute` and `router.preloadComponents` reject with the error, no loader runs, and `<RouterView>` stays empty. `createHandler` (string and stream mode) and zero's `createServer` answer `500 Internal Server Error` with `Cache-Control: no-store` and report the error to `onError` (phase `render`). Nothing is flushed first. ISR stores nothing. Zero's SSG records the path as a failed page and writes no HTML for it. A guard that throws `redirect()` on the server now redirects, as a loader does. On the client a throw still cancels the navigation.

  **Fixed (security).** The single-fetch data endpoint (`runServerLoaders`, zero's `/_pyreon/data`) did not run the target route's router guards (`beforeEnter`, zero's `export const guard`) or router route `middleware` at all. A guard that returned `false` kept a route's markup out of the server render, but its `serverLoader` data was still answered to a direct request. The endpoint now runs the same initial-navigation pipeline as the page first. A cancel answers HTTP 403 `{ "error": "navigation denied" }` (`runServerLoaders` returns the new `{ kind: 'denied' }`), a redirect answers the redirect envelope, a throw answers a JSON 500 and is reported to `onError`. In none of these cases does a server loader run. Every endpoint answer carries `Cache-Control: no-store`.

  **Fixed (security), same class.** Other ways a route's content or data could leave the server without its guards having passed:
  - The documented custom-SSR recipe (`prefetchLoaderData` + `serializeLoaderData`) embedded the loader data of a route whose guard returned `false` or threw. `prefetchLoaderData` now runs the initial navigation's guards for the router's initial path, and `serializeLoaderData` serializes only the rendered, approved chain.
  - A guard that called `router.push('/login')` and then returned `false` rendered `/login` with the abandoned route's loader data embedded, and `runServerLoaders` answered that route's data. On the server, the request now redirects to where the guard navigated, and no loader of the abandoned route runs.
  - `runServerLoaders(router, path)` with a router created at another URL ran no guards. It now throws.
  - zero's route OG image rendered for a route whose guard returned `false`. It now answers 404.
  - With `createHandler({ base })`, a request under a doubled base (`/app/app/admin`) was routed without its guards. The base is now stripped once.

  A guard or route middleware that throws `notFound()` on the server answers a bare 404 (nothing of the app renders); to show a not-found PAGE, throw `notFound()` from the route's loader. A data request answers 404 `{ "error": "not found" }`. On a client navigation, a 403 or 404 data answer now cancels the navigation (it rejected `push()` and left `loading()` stuck), and a failed data request (5xx, network) still fails the navigation as before (`push()` rejects naming the status and the target never commits), but `loading()` no longer stays stuck. On the client a guard's `notFound()` cancels, as before. A loader's `notFound()` is unchanged. zero's OG image endpoint answers 404 `no-store` for a not-found or redirecting route. A guard or route middleware that throws on the data endpoint answers `{ "error": "guard or middleware failed" }` (a server loader: `"loader failed"`).

  The data request also sends a `from`, which the server's guards receive as `from`. A navigation to another location sends the route it leaves. A `revalidate()` (zero's `<Form revalidate>`), a replace of the current URL or the SPA cold start sends the `from` of the navigation that committed the current route, or none. It is client-supplied and advisory.

  Upgrade: manual — a guard's SERVER answer now gates both the page and the route's `/_pyreon/data` request (every client navigation to a route with a `serverLoader`). Check every guard and router route middleware for what it does on the server. (1) It throws there (it reads `window`, `localStorage` or `document.cookie`): the deep link now answers 500 and the client navigation fails; before, the server rendered the page for everyone. (2) It RETURNS `false` there (`!isServer && isAdmin()`, a client-side auth store that is empty on the server): the client navigation to a route with a server loader now gets 403 every time; before, the data endpoint ran no guards. (3) It redirects there based on `from` (a wizard step): the client now sends the route it navigates from, so the guard sees it, but `from` is client-supplied and must never decide access. The fix for (1) and (2): a guard that cannot decide on the server must PASS there (`isServer || isAdmin()`), and the data must be protected where the credentials are, in the `serverLoader` / `loader` (they receive the request) or in route middleware. A guard that can decide on the server reads the request's session through route middleware instead. Code that switches over `runServerLoaders` results must handle `{ kind: 'denied', status: 403 | 404 }` and `{ kind: 'guardError', error }` (a guard or middleware that throws no longer makes it reject), and code that switches over `renderPage` results must handle `{ kind: 'guardNotFound' }`, and must create its router at the path it serves (`runServerLoaders` now throws otherwise). A custom SSR handler built on `prefetchLoaderData` should call `preloadRoute`; `prefetchLoaderData` and `serializeLoaderData` now also honour the guards, and `serializeLoaderData` no longer emits loader data outside the rendered chain.

### Patch Changes

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends ([#5070](https://github.com/pyreon/pyreon/issues/5070)). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

  The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

  A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

  The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/sized-map@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [[`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`e8c09ea`](https://github.com/pyreon/pyreon/commit/e8c09ea4b5b9d14c27b20ebc342a07ebf9d2aa96), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/sized-map@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Minor Changes

- [#4817](https://github.com/pyreon/pyreon/pull/4817) [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A navigation that changes only the query or the hash no longer remounts the route component ([#4814](https://github.com/pyreon/pyreon/issues/4814)). `<RouterView>` decides whether to remount by the matched route records, their params and the route's loader key, not by the full URL. This holds for `push`, `replace`, Back/Forward, nested layouts and tab stacks. A search box written to the URL with `router.replace`, `useSearchParams().set` or `@pyreon/url-state` keeps its focus and local state on every keystroke.

  - The page's `params`, `query` and `meta` props are live. The page being replaced keeps its own params until it unmounts.
  - The page still remounts when its params or its loader key (`loaderKey`, else path + params) change.
  - **`useLoaderData()` returns an accessor `() => T`**, like `useRoute()` / `useMiddlewareData()`. Loader data that changes under the same key (`revalidate()`, `staleWhileRevalidate`, `gcTime: 0`, a server loader) arrives in place, and the page is never remounted for it. The page being replaced never sees the next page's data, and a consumer re-runs only when the data itself changes.
  - A route error boundary showing its `errorComponent` is remounted on any navigation, so it recovers. The error page receives live `params` / `query` plus `error` and `reset`; `reset()` recovers in place.
  - `<RouterLink>` takes `scroll` and `viewTransition` props, forwarded as `NavigateOptions`.
  - New `NavigateOptions` for `push` / `replace`: `{ scroll?: boolean, viewTransition?: boolean }`. A `replace()` that changes only the query (same route, params and hash) defaults both to `false`. Every other navigation defaults to `true`. With `scroll: false` the `scrollBehavior` option is not consulted. `useSearchParams` / `useTypedSearchParams` setters pass `{ scroll: false, viewTransition: false }`.

  **Migration.**

  `useLoaderData()` now returns an accessor. Call it where the value is used:

  ```tsx
  // before
  const data = useLoaderData<Post>()
  return <h1>{data.title}</h1>
  // after
  const data = useLoaderData<Post>()
  return <h1>{data().title}</h1>
  ```

  Destructuring (`const { title } = useLoaderData()`) and reading `data()` once into a body `const` no longer follow the data. Use `{data().title}` in JSX, `<For each={() => data().items}>`, `<Show when={() => data().post}>`, `useHead(() => ({ title: data().title }))`, or an `effect` / `computed`. An early `if (!data) return …` in the body becomes a returned accessor: `return () => (data() ? <Page /> : null)`. On native (PMTC) the accessor shape lowers to the same Swift/Kotlin reads; a destructure is no longer lowered and warns.

  A page no longer re-runs its body on a query- or hash-only navigation. Code that read the query ONCE in the body (`const page = props.query.page`, or an `onMount` fetch keyed on the query) stops updating. Read the query inside an accessor, `effect` or `computed` instead: `() => props.query.page`, `useRoute()().query`, or `useSearchParams()`. Alternatively, make a query-dependent route `loader` declare a `loaderKey` that includes the query, which remounts the page per key.

- [#4857](https://github.com/pyreon/pyreon/pull/4857) [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking (router): View Transitions are now opt-in.** A navigation no longer runs inside `document.startViewTransition()` unless you ask for it: `createRouter({ routes, viewTransition: true })` for the whole router, or `meta: { viewTransition: true }` on a route (meta merges down the matched chain, so a layout route covers its children). `meta.viewTransition: false` still opts one route out of a router that has them on. Reduced motion and `mode: 'memory'` still skip them.

  Why: a transition costs every navigation that runs one. The DOM swap waits for the browser to capture the old page on the next frame, and the page is not hit-testable while the cross-fade runs (250 ms by default), so a click in that window reaches the transition overlay instead of the page. On the catalogue app (`examples/real-bench/app`, Chromium) each route change took 14–17 ms from click to the new DOM with transitions on and 0.2–1.6 ms with them off, where Solid's router takes 0.3–0.8 ms. The default path also no longer calls `matchMedia` on every navigation.

  To keep the previous behaviour, pass `viewTransition: true` to `createRouter`. In a zero app, `export const meta = { viewTransition: true }` from the root `_layout.tsx`.

### Patch Changes

- [#4887](https://github.com/pyreon/pyreon/pull/4887) [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Page markup can no longer stand in for the server-to-client hand-over globals.

  In a browser, an element with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`, `<object name>`, `<img name>`) makes the global `X` resolve to that element or frame when no script assigned it (named access on Window). On a page whose inline script was not written, `<div id="__PYREON_LOADER_DATA__">` and its siblings were taken for server data or for a bridge function:

  - `@pyreon/zero`: `startClient` took the element for server loader data, skipped the initial loader run, and rendered the page without its data. It now runs the loaders.
  - `@pyreon/server`, `@pyreon/zero`: `startClient` and zero's islands runtime called an element shadowing `__PYREON_HYDRATE_STORES__` (no `@pyreon/store` on the page), throwing "is not a function". The bridge is now called only when it is a function.
  - `@pyreon/router`: `hydrateLoaderData(router, data)` applies only an object literal (prototype exactly `Object.prototype`) and returns whether it did. A null-prototype object is refused: a cross-origin frame's WindowProxy reports prototype `null` and throws SecurityError on the first key read, which stopped the app from starting. Its `data` parameter is now `unknown`, so pass `window.__PYREON_LOADER_DATA__` as it is; `?? {}` does not catch an element.
  - `@pyreon/store`: `hydrateStores(data)` ignores anything that is not an object literal. Its parameter is now `unknown`.
  - `@pyreon/styler`: the sheet calls the per-request SSR scope slot only when it is a function, so `reset()` on the client no longer throws on such markup.

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The dev warning for a plain internal `<a href>` now honours `data-allow-reload` on an ancestor as well as on the anchor, so a host can mark a region whose links are not the router's (embedded CMS markup, a component workbench's preview).

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A memory router no longer claims the global route-HMR hook (`globalThis.__pyreon_hmr_swap__`). Its routes are not the page's (a component workbench's preview, an embedded widget), and creating one after the page's router took route-component HMR away from the page: every edit fell back to a full reload.

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A navigation that changes only the query or the hash no longer runs a View Transition. Query writes are state bookkeeping (`@pyreon/url-state` through `setUrlRouter`, filters, Atlas syncing its controls), often per keystroke; each one snapshotted and cross-faded the whole document, and in a same-origin iframe it crashed the Chromium renderer.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/sized-map@0.55.0

## 0.54.0

### Minor Changes

- [#4038](https://github.com/pyreon/pyreon/pull/4038) [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLoaderData<T>()` works on iOS and Android: field reads compile, and the destructured form lowers.

  On the web a route's loader runs before its component renders, so `useLoaderData()` always has the data. Natively the loader runs when the route appears, and the compiled read was optional: `data.title` failed to compile on both targets with no warning, and `const { title } = useLoaderData<T>()` was not lowered at all. Now:

  - Reads are non-optional, as on the web. The component renders only once its loader data exists: Kotlin returns early until then, and Swift gates the body. `PyreonRouteLoader` on iOS holds the route's component back until the loader has run, so `onMount` sees the data, the web's order.
  - `const { title, views: count } = useLoaderData<T>()` lowers to one accessor per field. A field `T` does not declare, a rest element, a nested pattern or a default is reported by name.
  - An inline type (`useLoaderData<{ x: string }>()`) names the same struct the route loader's object literal builds, which the runtime's cast needs.

  Also fixes a Swift emitter gap the destructure exposed: field lookups on a struct declared in the file (`type X = { … }`) came back empty, unlike Kotlin. That also corrects `@pyreon/table` columns over such a struct on iOS, which stringified number columns, so they sorted as text.

- [#4049](https://github.com/pyreon/pyreon/pull/4049) [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createRouter` accepts `beforeEach` and `afterEach` arrays. They run before any guards or hooks added later with `router.beforeEach()` / `router.afterEach()`, with the same contract. This is the form the native targets lower, so a shared source that declares its guards with the routes now behaves the same on the web. Before, the web router ignored the option and the guarded route rendered, although the API reference already listed it.

- [#4108](https://github.com/pyreon/pyreon/pull/4108) [`3acf603`](https://github.com/pyreon/pyreon/commit/3acf60374e846db9d16e3b5906d4488c5dbe3038) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The INITIAL navigation now runs the guard pipeline. A deep link, a reload, or the URL an SSR request asked for used to be committed with no guard ever running, so `beforeEnter` and `beforeEach` (option or `router.beforeEach()`) blocked `push('/admin')` but let `https://app/admin` straight in. Route-level `redirect:` and route `middleware` were skipped the same way.

  Now the first URL goes through route `redirect`, `middleware`, `beforeEnter` and global guards, with `from` = a START route that has no matched records (Vue Router's model):

  - A redirect replaces the deep link on the client. On the server, `router.preload(url)` throws the same `redirect()` a loader does, so `@pyreon/server`'s handler answers with a 307 and zero's SSG writes it to `_redirects`.
  - While the guards are pending, and after they cancel, `<RouterView>` renders nothing. A guarded route's loaders never run and its chunk is never preloaded.
  - On the server, a guard that THROWS (one reading `window`/`localStorage`) is treated as undecidable: the server renders and the client's initial navigation enforces it. A guard that returns `false` or a path on the server gates the SSR HTML.
  - `isReady()` now resolves after the initial guards (and any redirect) settle.

  Behaviour change to check: an app whose guards reject a deep link will now see that rejection on first load (that is the fix). If you hydrate by hand with guards, `await router.isReady()` before `hydrateRoot` so the first client render matches the server; `@pyreon/zero` already awaits it. Apps with no guards are unaffected.

- [#4241](https://github.com/pyreon/pyreon/pull/4241) [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `notFound()` thrown from a route `loader` or `serverLoader` now renders the not-found page instead of failing. The route enters the router's not-found state: `currentRoute()` resolves to the same `notFoundComponent` / `_404.tsx` chain an unmatched URL gets (inside its layouts, `isNotFound: true`, URL, params and query kept). SSR answers HTTP 404 in string and stream mode, where it used to answer 500 ("SSR render failed … Error: Not Found"). The loader-data blob carries a `__pyreonNotFound` marker, so the hydrating client resolves the same chain. The `/_pyreon/data` endpoint answers `{ "notFound": true }` instead of HTTP 500. A client navigation, `prefetchLoaderData` and `revalidate()` land on the same page. `router.runServerLoaders` can now return `{ kind: 'notFound' }`. Behaviour change: a loader's `notFound()` no longer calls `onError` and no longer leaves the page rendering with `undefined` loader data; like `redirect()`, it is treated as flow control. The next navigation leaves the not-found state.

- [#4652](https://github.com/pyreon/pyreon/pull/4652) [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createRouter({ mode: 'memory' })`: an in-memory history, for a router embedded in a page that already has one (a live demo, a widget, a test harness) and for hosts with no `window`.

  The location lives in an entry stack inside the router. `push`, `replace`, `back`, `forward` and `go` run the full navigation pipeline against it (blockers, middleware, guards, loaders, redirects, `afterEach`); a traversal that a guard cancels leaves the position where it was, and a step past either end does nothing. Nothing is read from or written to `window.history` or `location`, no window listener is attached, and a memory router never takes over the page router's restore of a cancelled Back, so it can share a page with a hash- or history-mode router. Start it with `initialEntries` (default `[url ?? '/']`) and `initialIndex` (default: the last entry). `<RouterLink>` renders the plain route path as `href`. A memory router leaves `document.title`, View Transitions and (unless `scrollBehavior` is set) scrolling to the page, and resolves an external `redirect('https://…')` as `'cancelled'`.

  `Router['mode']` now includes `'memory'`. `@pyreon/url-state` reads and writes a memory router's own query instead of `location.search`. The native compiler names `initialEntries` / `initialIndex` as ignored on iOS/Android (the native routers are in-memory stacks already and open on their root route).

- [#4696](https://github.com/pyreon/pyreon/pull/4696) [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The router's server-only loader passes are free functions now, so client bundles no longer carry them (about 250–310 B gzipped off the initial JS of every routed app, measured on hn-clone, ui-showcase and collab-board). A method on the router object ships whether or not anything calls it; a free function that the client never imports is dropped.

  Breaking (`@pyreon/router`):

  - `router.preload(path, request?)` is now `preloadRoute(router, path, request?)`: initial guards, lazy route components, then the matched loaders. Every SSR/SSG host calls it before rendering.
  - `router.preload(path, request?, { skipLoaders: true })` is now `router.preloadComponents(path)`: lazy route components only, never loaders. It resolves `false` when the initial guards refuse the route. Zero's hydrating client and `<Link>` prefetch use it.
  - `router.runServerLoaders(path, request?)` is now `runServerLoaders(router, path, request?)`. Its result type is exported as `ServerLoadersResult`.

  `router.preload` is gone rather than changed, so an old call fails loudly (a type error, and `router.preload is not a function` at runtime) instead of silently rendering without loader data.

  Breaking (`@pyreon/server`): `renderPage`'s `RenderablePageRouter` is now the router's `Router` type rather than a structural `{ preload, currentRoute }` shape, because `preloadRoute` needs the whole router. Pass the router `createRouter` or zero's `createApp` returns. New `RenderPageOptions.onPreloaded` is called once the preload has settled and before the render; zero's dev SSR uses it instead of wrapping `router.preload` to tell a loader failure from a render failure.

  Upgrade: codemod router-server-loader-functions

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

- [#4702](https://github.com/pyreon/pyreon/pull/4702) [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-tab back stacks are a value the app imports, so the tab engine (stacks, history stamps, tab planning) is bundled only by apps that use tabs: about 440–480 B gzipped off the initial JS of every routed app without tabs (measured on hn-clone, ui-showcase and collab-board).

  Breaking (`@pyreon/router`): `createRouter({ tabs: [...] })` is now `createRouter({ tabs: routerTabs([...]) })`, with `routerTabs` exported from `@pyreon/router`. The tabs themselves (`{ name, root }`) and every router method (`activeTab`, `selectTab`, `tabStack`, `withTab`) are unchanged. A plain array throws at `createRouter` with the fix in the message.

  Breaking (`@pyreon/native-compiler`): PMTC lowers `tabs: routerTabs([...])` exactly as it lowered the array before; a bare array is now refused with a warning naming the fix, matching the web router.

  `@pyreon/primitives` (`<Tabs router>` dev warning), `@pyreon/compiler` (the `selectTab` diagnose fix) and the `@pyreon/router` docs show the new form.

  Upgrade: codemod router-tabs-function

- [#4401](https://github.com/pyreon/pyreon/pull/4401) [`fb2f90b`](https://github.com/pyreon/pyreon/commit/fb2f90bf1f2c63d7cbd4508e65d4299c6966ff8e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useTypedSearchParams`: `set()` now changes only the params it is given. It used to rebuild the query from the schema alone, so `set({ page: 2 })` at `?page=1&utm=a` dropped `utm` (and wrote `q=` / `flag=false` for absent schema keys); an `undefined` value now removes a key. A `'number'` param that is absent or not a number now reads `undefined` instead of `0`, so its type is `number | undefined` (default it with `?? 1`). Both `set()`s (`useSearchParams` too) keep the URL hash.

### Patch Changes

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native routers: a router with a nested layout route no longer drops its redirects (the path fell through to the 404 page) or its route loaders, and the wildcard is only the fallback branch. A parameterless `beforeEach` / `afterEach` function compiles on iOS and Android. `useRouter()` lowers to a handle with `push`, `replace`, `back` and `forward`.

- [#4202](https://github.com/pyreon/pyreon/pull/4202) [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An own `"__proto__"` key now keeps its shape when state crosses a boundary.

  - `@pyreon/router`: new `stringifyLoaderDataForScript(data)` serializes loader data (or store state) for an executable `<script>window.X=…</script>` assignment. A JavaScript object literal treats a `"__proto__":` key as a prototype setter, so a user-keyed map holding that key lost it on the client and every missing-key lookup inherited its fields. The key is now emitted as the computed `["__proto__"]`; output without that key is byte-identical to `stringifyLoaderData`, which stays the JSON-text serializer for JSON responses.
  - `@pyreon/server`: the loader-data and store-state scripts use it, and the island props codec keeps an own `__proto__` key in both directions instead of dropping it on encode and grafting it into the prototype on decode.
  - `@pyreon/store`, `@pyreon/state-tree`: schema-mode `deepPatch` no longer turns a nested own `__proto__` key (from `JSON.parse`) into the merged object's prototype, which let the schema parse read optional fields the payload never contained.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4399](https://github.com/pyreon/pyreon/pull/4399) [`9627463`](https://github.com/pyreon/pyreon/commit/962746396dcd5d2f7b6dc951088f22dd899284b9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useBlocker` no longer shows the browser's "Leave site?" prompt on every tab close while any blocker is mounted. The `beforeunload` handler now asks each blocker (synchronously, with the current route as `to` and `from`) and prompts only when one blocks; a blocker that returns a Promise still counts as blocking. New `useBlocker(fn, { beforeUnload })` option: `true` / `false`, or a function such as `() => form.isDirty()`. Removing a blocker twice no longer unregisters another blocker's tab-close prompt.

- [#4018](https://github.com/pyreon/pyreon/pull/4018) [`700a06c`](https://github.com/pyreon/pyreon/commit/700a06c75804dd488000db0cb7716f421d997823) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler no longer warns on every `useLoaderData<T>()` that auto-running a route's `loader` is "future work". Route loaders have run natively for some time: an expression-body `loader` fires on the route's first appear and stores its result where `useLoaderData` reads it. A loader shape that can't be lowered still warns at the route itself. The destructured form `const { … } = useLoaderData<T>()` still warns, because it is not emitted yet.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A path that does not start with `/` no longer matches a route. The matcher assumed the leading `/` and dropped the path's first character, so `xabout` resolved to `/about` and `xuser/42` to `/user/:id`. Such a path now resolves like any other miss: to the catch-all route if there is one, otherwise to the not-found fallback. Every well-formed path (starting with `/`) resolves exactly as before.

- [#4668](https://github.com/pyreon/pyreon/pull/4668) [`2575f71`](https://github.com/pyreon/pyreon/commit/2575f710fa2e1146461405c4771d45408fac4dc5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router hooks no longer read another request's router during server rendering. `<RouterProvider>` also stored its router in a module-level fallback, and the hooks used it when no provider was above them. On a server that slot held the last page request's router, so a server-island fragment (rendered without a provider) saw another user's path and query through `useRoute()`, `useParams()` or `useSearchParams()`. The fallback is now client-only: on a server `setActiveRouter` stores nothing and the hooks resolve through `<RouterProvider>` context alone, throwing the usual "no router installed" error otherwise.

- [#4104](https://github.com/pyreon/pyreon/pull/4104) [`42343f4`](https://github.com/pyreon/pyreon/commit/42343f44de58e4ec797c1cd02685833bd4515c11) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A tab bar inside a layout route now works. `<Tabs router>` (or `router.withTab()`) placed inside a parent route's component, such as a zero `_layout.tsx`, started each tab's `<RouterView>` at depth 0, so every tab rendered the layout again inside itself, recursively, until the page ran out of memory. A tab's first view now sits one level below the views that enclose the tab bar.

- [#4676](https://github.com/pyreon/pyreon/pull/4676) [`f84ebc7`](https://github.com/pyreon/pyreon/commit/f84ebc7919cde856440cf0771c843eb735563d55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterLink prefetch="viewport">` no longer throws when it unmounts in the same tick it mounted. It started observing its anchor from a microtask scheduled at setup, which could run after the unmount had cleared the ref, so `observer.observe(null)` threw an uncaught TypeError. It now observes from `onMount` and disconnects in that hook's cleanup.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Upgrade: none

  Zero's development error overlay is redesigned and now shows real, actionable data. An SSR render error, a loader error or a middleware error answers 500 with a self-contained page (no app CSS, system fonts) that names what failed and where: a status chip (`Server render failed`, `Loader threw`, `Middleware threw`), the matched route and phase, the message, the first stack frame in your own code as a link with **Open in editor** (Vite's `/__open-in-editor`), that file's lines around the error with the failing line marked, the stack with framework and dependency frames dimmed, a **How to fix it** box filled from the diagnose catalog when an entry matches (left out otherwise), **Copy for your AI assistant** (the whole report as plain text) and **Reload**. Hydration mismatches the runtime reports now open the same overlay over the running page, with the server value, the client value and the DOM path. The overlay is a dialog (`role="alertdialog"`): focus moves to it and stays inside, Esc dismisses it and gives focus back, it follows the stored `zero-theme` preference or the OS colour scheme, respects reduced motion, and fits a 320 px viewport. Development only: the browser half loads through a module zero injects into dev-server pages (new internal subpath `@pyreon/zero/dev-overlay`), and none of it reaches a build.

  `@pyreon/router`: in development, `router.preload` tags a loader's error with the route whose loader threw (a non-enumerable `Symbol.for('pyreon.router.loaderErrorRoute')` property) before rethrowing the same error, so a dev host can tell a loader failure from a render failure. Folded out of production builds.

  `@pyreon/compiler`: the diagnose catalog answers `window is not defined` (and `document`, `localStorage`, `navigator` and other browser globals) with the server-rendering cause and the `onMount` / `isServer` fix. These messages used to reach the generic `X is not defined` entry, which explains a compiler scope leak and advised updating `@pyreon/compiler`.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/sized-map@0.54.0

## 0.53.0

### Minor Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

### Patch Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/sized-map@0.53.0

## 0.52.0

### Minor Changes

- [#3070](https://github.com/pyreon/pyreon/pull/3070) [`0e434c8`](https://github.com/pyreon/pyreon/commit/0e434c89a2d317a2862d56cc8d1e623a68d9b332) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix redirect target handling: cross-origin redirects now actually work on the
  client, and client + server agree on what a target means.

  Two defects were tangled together. **Functional**: `redirect()`'s docs promised
  cross-origin support (`redirect('https://provider.com/oauth')`), but the client
  router rewrote EVERY absolute URL to `/` via `sanitizePath` — so a cross-origin
  redirect silently failed to `/` on an SPA navigation (breaking e.g. an OAuth
  hand-off), while the SSR handler emitted it verbatim. **Security**: that same
  client/server disagreement meant a guard a developer verified on the client (which
  blocks absolute URLs) did not hold on the server (which emitted them raw).

  A single shared classifier — `classifyRedirectTarget` (exported) — now drives
  BOTH paths:

  - **`external`** (an explicit `http(s)://` URL): a real `window.location`
    navigation on the client (was silently `/`), a `Location:` header on the server.
    The target is trusted to the caller — validate an untrusted `?next=` value
    against an allowlist, exactly as with any framework (Remix/Next model); the
    `redirect()` JSDoc now says so.
  - **`block`** (protocol-relative `//host`, or a non-`http(s)` scheme like
    `javascript:` / `data:` / `mailto:`): refused and routed to `/`, on both the
    client redirect application and the server `Location:` (`safeRedirectLocation`).
  - **`internal`** (a same-origin path): an in-router SPA navigation, unchanged.

  Bisect-verified: reverting the client external branch fails a cross-origin
  redirect (no real navigation); reverting the server sanitizer emits
  `javascript:alert(1)` as the raw `Location`. Full `@pyreon/router` 758/758 +
  `@pyreon/server` 256/256, typecheck + lint + budgets clean. `push`/`replace` of a
  string path and route-config redirects keep their same-origin-only behavior.

- [#3635](https://github.com/pyreon/pyreon/pull/3635) [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router loaders can now be compiled out of the bundle. Defining `globalThis.__PYREON_ROUTER_LOADERS__` as `false` at build time removes the loader engine (cache, in-flight dedup, stale-while-revalidate, server-loader single-fetch) and the loader render path (pending components, loader-data provider, link prefetch). Leaving it undefined changes nothing.

  `@pyreon/zero` sets it for you in production builds: `false` when its scan of `src/routes` finds no `loader` export and no `.server.ts` sibling, `true` otherwise. Measured on real apps, initial JS drops by 1,020 B gz (ui-showcase) and 891 B gz (kanban); an app with loaders changes by 1 B. `zero dev` never sets it. A value you define yourself always wins.

  A route passed to `startClient`/`createApp` by hand is outside the scan. If such a route has a loader while loaders are compiled out, the app now throws a `[Pyreon]` error at startup naming the fix, instead of rendering without its data. `pyreon doctor diagnose` explains it.

### Patch Changes

- [#3192](https://github.com/pyreon/pyreon/pull/3192) [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three defects found auditing the changes since 0.51.0.

  **`safeRedirectLocation` failed open to an open redirect and to `javascript:`
  XSS.** The guard classified the RAW target while a browser classifies a
  PREPROCESSED one, and the gap is one character wide. The WHATWG URL parser
  strips leading/trailing C0 controls and space, and removes ALL ASCII tab and
  newline from anywhere in the input; `String.prototype.trim()` covers the first
  only partially and the second not at all, because that character sits in the
  middle. So `"/<TAB>/evil.example"` was classified `internal` and resolves to
  `https://evil.example/`, and `"java<TAB>script:alert(1)"` was classified
  `internal` and resolves to a live `javascript:` URL — both verified against the
  platform's own URL parser, which is the oracle the regression test uses. The
  `internal` branch also returned the ORIGINAL string rather than the one it had
  inspected, so even a correct verdict handed back bytes that produce a different
  one. The target is now normalised the way the parser does, before classifying,
  and the normalised value is what ships.

  **`@pyreon/lathe`'s YAML reader replaced an object's prototype instead of
  setting a key.** Both mapping paths assigned `map[key] = value`, and for
  `__proto__` that runs the inherited accessor: the key vanishes from the parsed
  document while its value's properties leak into every later member read on that
  object. A spec reaches this parser over the network — `lathe pull <url>` fetches
  one and writes it to disk — and the IR it produces is what the emitters turn
  into source, so a silently-dropped field is a missing field in a generated
  client and a silently-added one is a generator input nobody wrote. The `.json`
  half of the same reader was always correct, because `JSON.parse` defines the
  property rather than assigning it; the two formats disagreed about the same
  document. Fixed by doing what `JSON.parse` does.

  **The three file pickers leaked their `<input>` when neither `change` nor
  `cancel` fired.** `useCamera` / `useFilePicker` / `useImagePicker` each appended
  a hidden input to `document.body` and removed it inside `settle`, under a
  comment promising that "a browser that fires neither event must not leak the
  node". The `settled` flag cannot provide that: with no event `settle` never
  runs, so neither does `input.remove()`, and the document then holds the node,
  its listeners and the `resolve` closure for the life of the page — once per
  pick, unbounded. `cancel` is the event that would have fired, and the same
  comments describe it as "not universal across older browsers". The three
  implementations were byte-identical and are now one helper, whose `onCleanup`
  settles any pick still open when the component unmounts.

- [#3174](https://github.com/pyreon/pyreon/pull/3174) [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party dependencies to their latest compatible releases,
  extending [#3174](https://github.com/pyreon/pyreon/issues/3174)'s sweep to every package.json the first pass hadn't reached
  (that pass touched only the root manifest, so nothing there tripped the
  Changeset gate — this one edits per-package manifests directly and does).

  Runtime dependencies that reach consumers: `oxc-parser`/`oxc-transform`
  0.147 → 0.148 (`@pyreon/compiler`, `@pyreon/native-compiler`, `@pyreon/lint`
  — `@oxc-project/types` alongside it), `magic-string` 1.2.2 → 1.2.3
  (`@pyreon/compiler`), the CodeMirror 6 family — `@codemirror/search` and
  `@codemirror/state` 6.7.1 → 6.7.2, `@codemirror/legacy-modes` 6.5.3 → 6.5.4
  (`@pyreon/code`), TipTap 3.30.3 → 3.31.2 (`@pyreon/rich-text`), TanStack Query
  5.102.2 → 5.102.8 across `@tanstack/query-core` and its persist/devtools
  companions (`@pyreon/query`, and the shared root override so `@pyreon/http`
  agrees), `@tanstack/table-core` 9.1.2 → 9.2.4 (`@pyreon/table`), the
  pragmatic-drag-and-drop family (`@pyreon/dnd`) — core 3.0.0 → 3.1.0,
  auto-scroll 3.1.0 → 3.2.0, hitbox 2.1.0 → 2.2.0, all in-range within the
  v3 major this repo already adopted.

  Dev-only comparison/tooling bumps across the touched packages: `rolldown`,
  `react-hook-form`, `hotkeys-js`, `axios`, `ky`, `i18next`, `xstate`, `joi`,
  `typia`, `nuqs`, `@tanstack/react-virtual`, `@tanstack/react-table`,
  `@tanstack/react-query`, `motion`, and `mobx-state-tree` 7.4.0 → 8.0.0 — a
  real major, but its own peer range for `mobx` moved `^6.3.0` → `^7.0.0`,
  which matches what this repo already declares (`^7.0.3`); the OLD pin was
  the one silently out of range.

  `happy-dom` deduped to ONE resolved version repo-wide — three stale copies
  (20.11.6/20.12.0/20.13.2) were co-installed before this pass across the ~17
  packages that each pin it independently. The unification target is
  **20.11.6, not the newest 20.13.2** — bumping past 20.11.6 breaks
  `@pyreon/styler`'s `memory-growth.test.ts` deterministically (5/5 local
  runs, plus a CI failure on `test (fundamentals+ui-system+zero)`), a pure
  `environment: 'happy-dom'` test whose eviction-cycle counting depends on
  CSSOM/`cssRules` behavior that changed somewhere between those versions —
  confirmed by isolating the version with an exact pin, not by assumption; 3/3
  clean at 20.11.6, 5/5 failing at 20.13.2. Verified pre-existing on `main`
  (3/3 passes there, at 20.11.6) so this is the same "routine bump, unvetted
  runtime behavior change" shape as the `@tanstack/virtual-core` finding
  below, just caught before push instead of by CI. The one other consumer
  pinning past 20.11.6 — `@happy-dom/global-registrator` in
  `examples/benchmark`, whose own 20.13.2 release requires `happy-dom
  ^20.13.2` as a peer — is reverted to `^20.11.6` alongside it, so the whole
  graph resolves to one version again.

  `examples/benchmark`'s framework competitors were refreshed too so the
  "fastest framework" comparisons stay honest against current releases: Vue +
  `@vue/server-renderer` + `@vue/compiler-dom` 3.5.41 → 3.5.42, Svelte 5.56.10
  → 5.57.0, and Octane 0.1.46 → 0.2.2 (its peer `@octanejs/vite-plugin`
  0.1.46 → 0.1.52 alongside it) — a real minor jump, verified with a clean
  production build before committing to it. Octane 0.2.2 replaces the
  `forBlock` fast-path flag the row-list bench's own doc comment describes
  un-handicapping with a new `fastKeyedForBlock` path; the bench impl still
  reaches it (confirmed by compiling `octane.tsrx` through `octane/compiler`
  0.2.2 and reading the emitted flags), so the comparison stays fair, but
  every previously-published Pyreon-vs-Octane number in
  `.agents/guides/benchmarks/README.md` was measured against 0.1.46 and
  needs re-verification against 0.2.2 before being cited again — flagged
  there, not restated as fact here.

  Held deliberately, each for a stated reason found by actually reading the
  dependency rather than assuming: TypeScript stays capped `<7.0.0` (removes
  the classic Compiler API `@pyreon/compiler`/`@pyreon/mcp`/`@pyreon/cli` are
  built on). `vitest`/`@vitest/browser`/`@vitest/browser-playwright`/
  `@vitest/coverage-v8` stay on 4.1.11 as one locked unit (5.0.0 just went GA
  and changes `clearMocks` to default `true`, tightens `coverage.include`/
  `exclude` matching, and removes several import entrypoints — exactly the
  class of change this repo's `Coverage (Full)` gate has already rotted on
  three times; a real migration, not a version bump). `@changesets/cli`
  2.31.1 → 3.0.1 and `@changesets/changelog-github` 0.7.0 → 1.0.0 stay put:
  1.0.0 ships `"type": "module"` with no CJS export, and this repo's own
  `.changeset/resilient-changelog.cjs` does `require('@changesets/changelog-
  github')` — bumping it would break `changeset version` at release time with
  `ERR_REQUIRE_ESM`, verified by reading the published package's `exports`
  map, not assumed. The root `uuid` override stays at `11.1.1` for the same
  reason, one level removed: it force-pins a transitive dep of `exceljs`
  (`^8.3.0`, itself already outside its own declared range on purpose), and
  `uuid` 12.0.0 dropped CommonJS support entirely — `exceljs`'s own bundled
  code does `require('uuid')`, verified directly in its installed `dist/`, so
  the same ESM-only trap applies one hop further down the graph.

  One more found by actually running the browser test tier, not just typecheck
  and the node/happy-dom suite: `@tanstack/virtual-core` was bumped 3.17.4 →
  3.17.8 in this branch's first pass (a routine-looking override edit, not
  vetted as carefully as the deps above), and it broke
  `@pyreon/virtual`'s real-Chromium `repositions a STAYING row below when row 0
  is remeasured taller` test deterministically (3/3 local runs, plus 3/3 CI
  retries) — bisected down to virtual-core's own 3.17.7 "synchronous
  notification for scroll compensation" change, not to anything else in this
  branch (ruled out `@tanstack/react-virtual`, unrelated — not imported by this
  code path at all; ruled out the `oxc-parser`/`magic-string`/`rolldown`
  bumps too, by reverting each in isolation and rebuilding). Reverted back to
  3.17.4, matching what's currently on `main`, and NOT bumped further.

  This surfaced something that predates this PR: `@pyreon/virtual`'s own
  `package.json` has declared `@tanstack/virtual-core: "^3.17.7"` since an
  earlier fix (commit 973c4e323, "the root overrides pinned
  @tanstack/virtual-core to 3.17.4 while three packages declared ^3.17.7, so
  the installed version did not satisfy its own consumers' declared range")
  — but the root override was only ever bumped to 3.17.4 there, not to
  3.17.7+, so the exact mismatch that fix describes is still live on `main`
  today: the declared floor and the resolved version disagree, silently,
  because the currently-resolved 3.17.4 happens to still pass. Bumping the
  override to actually satisfy the package's own declared range (3.17.7,
  confirmed — not just 3.17.8) is what surfaces the real compatibility break
  in `use-virtualizer.ts`'s remeasurement handling. Left as-is here rather
  than fixed, because closing it needs either updating the wrapper for
  virtual-core's new synchronous-notification timing or re-adjudicating the
  test's assumptions against it — real source-level work, not a version
  bump. Tracked as a known gap, not silently left broken: someone picking
  this up should treat `bun run test:browser` in `@pyreon/virtual` as the
  regression gate, not just `bun run test`, which does not exercise this
  path at all (confirmed: the full node/happy-dom suite passes 1805/1805
  regardless of which virtual-core version is resolved).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3418](https://github.com/pyreon/pyreon/pull/3418) [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Detector findings can be suppressed inline, with the comment `@pyreon/lint` already uses

  `detectPyreonPatterns` / `detectReactPatterns` are pattern matchers without a
  type checker, so a small number of their findings are correct code the pattern
  cannot tell apart. `@pyreon/router`'s `RouterView` is the standing example: it
  ends on `child as unknown as VNodeChild`, where `child` is `VNodeChild | null`
  — a union no `h()` overload accepts in rest position, so removing the cast is a
  TS2769. A comment beside it had argued exactly that since the detector shipped,
  and the finding was reported on every `pyreon doctor` and MCP `validate` run
  regardless.

  A detector with no local escape hatch leaves two options and both are bad: carry
  a permanent false positive, or change correct code to quiet a tool. So a
  `// pyreon-lint-ignore <code>` on the line above now silences one — the SAME
  convention `@pyreon/lint` has always used, rather than a second one, so a reader
  does not need to know which matcher produced a finding. Both the bare code and
  the prefixed id the doctor prints (`pyreon-patterns/as-unknown-as-vnodechild`)
  are accepted; a different code, a typo, or a comment two lines up do not
  suppress.

- [#3776](https://github.com/pyreon/pyreon/pull/3776) [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Show a visible error when a loaded Example component fails to render, and keep sibling examples interactive.

  Mark generated static 404 pages so the client mounts the requested route instead of hydrating a fallback from a different route. This prevents duplicated 404 content and stale fallback loader data on catch-all and dynamic routes.

  Render the first resolved loader data for leaf routes without a pending component. Preserve the pending component's minimum display interval when configured.

  Add a diagnostic explaining first-loader data that remains empty on affected router versions, including the upgrade path.

- [#2759](https://github.com/pyreon/pyreon/pull/2759) [`a6e9c1a`](https://github.com/pyreon/pyreon/commit/a6e9c1a428aaec7de6d6ecd76e7601d2c7f41b48) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Test-infrastructure only — no runtime or consumer-facing behavior change. The happy-dom spec-parity `hashchange`-echo guard (happy-dom fires a deferred synthetic `hashchange` for hash-changing `history.pushState`/`replaceState`; real browsers never do) was extracted from `@pyreon/router`'s test setup into the shared internal `@pyreon/test-utils` and installed in every suite that drives a real router in happy-dom: router (unchanged behavior), a11y (fixes a load-dependent CI flake where a stale echo made the route announcer fire for a traversal the test never made, plus a deterministic regression spec), and testing's own suite (internal devDep on the private `@pyreon/test-utils`; the shipped `/vitest` setup module is unchanged).

- [#3048](https://github.com/pyreon/pyreon/pull/3048) [`ce819ca`](https://github.com/pyreon/pyreon/commit/ce819cadd41f50af25200da1cc130a35c52ab523) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: harden the SSR loader/store-state serializer against inline-`<script>` context injection.

  `stringifyLoaderData` — the shared helper that serializes `window.__PYREON_LOADER_DATA__` and `window.__PYREON_STORE_STATE__` into inline `<script>` bodies — previously escaped only `</`. That is insufficient: the HTML tokenizer enters the script-data-double-escaped state on `<!--` followed by `<script` (neither token contains a slash), so a loader/store value like `<!--<script>` survived verbatim and could corrupt the script boundary (hydration DoS; XSS-adjacent). Raw U+2028/U+2029 in a JSON string were also emitted unescaped and are `SyntaxError`s inside a `<script>`.

  The serializer now neutralises the whole `<` class (`<` — makes `</script`, `<!--`, and `<script` all unformable, superseding the old `</`-only escape) plus U+2028/U+2029. Escaped forms parse back to the original characters under `JSON.parse`, so hydrated data is byte-identical — only the serialized representation is neutralised. Both embed sites (loader data and store state) route through this one helper, so both are covered.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#3515](https://github.com/pyreon/pyreon/pull/3515) [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: closes five README/manifest gaps against shipped 0.52-cycle APIs, found by auditing every package README against its real exports.

  - **`@pyreon/core`** — `<Async>`, `use()` (already in the manifest but undocumented in the README) and `elementRef()` (missing from BOTH the README and the manifest) are now documented. `elementRef` gets a new manifest `api[]` entry with a real `mistakes` catalog, and the package `longExample` now demonstrates all three primitives so they surface in `llms-full.txt` / the MCP `api-reference` (the manifest's `longExample`, not `api[].example`, is what drives that section).
  - **`@pyreon/sync`** — the multiplatform pure-TS CRDT engine (`pyreonAdapter`, `PyreonCrdtAdapter`, `PyreonCrdtDoc`, `createActorId`, `connectPyreonSync`, `webSocketChannel`, `createNativeSyncHost`) shipped via [#2824](https://github.com/pyreon/pyreon/issues/2824)/[#3207](https://github.com/pyreon/pyreon/issues/3207) and was undocumented everywhere — the README's own roadmap table still implied only the Yjs engine had landed. Adds a "Multiplatform engine" README section, 7 new manifest `api[]` entries, and a roadmap row.
  - **`@pyreon/table`** — `createTableState` (the dependency-free, PMTC-lowerable table-state core) was documented in the manifest but absent from the README, which reads as TanStack-only. Adds a full section + a comparison table + a gotcha distinguishing it from `useTable`.
  - **`@pyreon/router`** — `safeRedirectLocation` / `classifyRedirectTarget` (public open-redirect-guard exports) get a short "Redirect-target security" subsection under `notFound() / redirect()`.
  - **`@pyreon/hooks`** — the README's "full surface" table-count line said "55 hooks across 7 categories" against a real 65 (the prose line three lines above it was correct and already guarded by `check-doc-claims`; this second, unguarded restatement of the same number silently drifted on its own). The table itself listed three hooks that do not exist (`useRootSize`, `useSpacing`, `useThemeValue`) and was missing 19 real ones across Interaction/Data (`useBluetooth`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useDeviceInfo`, `useCamera`, `useAudioRecorder`, `useWakeLock`, `useAppState`, `useCrashReporter`, `useAuth`, `useDatabase`, `useGeolocation`, `useMap`, `useWebSocket`, `useSecureStorage`, `usePush`, `usePayments`). The table is now a verified 1:1 match against `src/index.ts`'s real exports (programmatically diffed).
  - **`@pyreon/cli`** — `check-doc-claims` gains a guarded claim site for the hooks README's table-count line, closing the exact gap that let it drift silently: `packages/tools/cli/src/doctor/gates/doc-claims.ts`'s `hook export count` check previously only watched the prose line in that file, not this second restatement a few lines below it. Bisect-verified: reverting the new claim spec makes the new regression test fail with `expected +0 to be 1` (drift undetected); restored, it passes.
  - **`@pyreon/mcp`** — `api-reference.ts` regenerated (`bun run gen-docs`) from the `@pyreon/core` / `@pyreon/sync` manifest edits above; no hand edits.

  No runtime behavior changes in any package.

- [#3192](https://github.com/pyreon/pyreon/pull/3192) [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a polynomial ReDoS introduced by the redirect-normalisation hardening in
  this same PR.

  The normalisation used an anchored alternation quantified over an AMBIGUOUS
  character class: the `U+0000`-`U+0020` range already contains everything `\s`
  adds below U+0080, so on a long run of matching characters the engine retries
  the `$`-anchored branch from every position. Measured: 5k chars 13.5ms, 20k
  204ms, 80k **3,563ms**. Clean quadratic.

  `redirect()` targets can come straight from a `?next=` parameter, and this guard
  runs on every SSR redirect, so it was reachable rather than theoretical - an
  attacker sending 80k spaces burns 3.5 seconds of server CPU per request.

  Replaced with an index walk: linear, no backtracking, and closer to the spec.
  `<= 0x20` is exactly the "C0 control or space" set the URL parser strips, so
  dropping `\s` makes it MORE faithful - a leading U+00A0 is not stripped by a
  browser either, so it correctly stays part of the path.

  Found by CodeQL on the PR that introduced it.

- [#2885](https://github.com/pyreon/pyreon/pull/2885) [`80e2ce2`](https://github.com/pyreon/pyreon/commit/80e2ce2a77551338b3bf58c5bb6ef88236e5e285) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a rapid double-Back silently losing a history entry.

  A BROWSER-initiated traversal (popstate/hashchange) has already moved the URL — the browser owns it, and the router's commit is only catching the app up. `commitNavigation` nonetheless ran `syncBrowserUrl(path, replace)` for it, which is redundant in the happy path and actively wrong once a newer traversal has moved the history: the write lands on whatever entry is current NOW, stamping the older navigation's URL onto it.

  The observable failure is pressing Back twice quickly. Back [#1](https://github.com/pyreon/pyreon/issues/1) starts an async navigate; Back [#2](https://github.com/pyreon/pyreon/issues/2) fires while it is still in flight and is dropped by the same-path guard (which compares against a `currentPath` that [#1](https://github.com/pyreon/pyreon/issues/1) has not yet updated); [#1](https://github.com/pyreon/pyreon/issues/1) then commits and `replaceState`s its URL over the entry the browser had already moved to. The second Back is silently undone.

  A browser-initiated commit now writes nothing. Cancellation remains the one case where the router legitimately rewrites a browser-initiated URL, and `handleBrowserNav` already owns that path.

- [#3127](https://github.com/pyreon/pyreon/pull/3127) [`6b84f8a`](https://github.com/pyreon/pyreon/commit/6b84f8aeca2303abb29e4a70b35cc664f790d256) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A rapid second browser Back landing on the ORIGINAL path is no longer dropped. The popstate echo guard compared the incoming traversal against `currentPath` — which the first (still in-flight) browser navigation had not updated yet — so the second traversal read as an echo and was silently discarded, leaving the router's path/query state diverged from the real URL (stale `currentRoute().query` and search readers) until the next navigation. The guard now compares against the in-flight browser navigation's target (`_pendingBrowserTarget`, identity-guarded on settle), so the second traversal runs the full pipeline and supersedes the first. This is the other half of the race [#2885](https://github.com/pyreon/pyreon/issues/2885) fixed (the URL-clobber half).

- [#3150](https://github.com/pyreon/pyreon/pull/3150) [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A malformed percent-escape in a URL no longer 500s an SSR app

  `decodeURIComponent` throws `URIError` on a lone `%`, `%zz`, or a truncated multi-byte escape. Every decode in `@pyreon/router`'s matcher is applied to attacker-supplied text — a path segment, a query key, a query value — and the matcher is reached PRE-AUTH from `router.preload` inside the SSR handler. So `GET /?q=%` was an unauthenticated 500 on every server-rendered Pyreon app: one character, no auth, and a STATIC route, because the QUERY parser decodes too and no dynamic parameter is needed.

  The matcher is a pure function with no HTTP context, so it cannot answer 400; an undecodable segment now resolves to its literal text, which keeps matching total and leaks nothing. Well-formed encoding is untouched (`/posts/a%20b` still yields `a b`) — this is a guard, not a retreat from decoding. A host that wants to reject malformed URLs should validate before routing.

  `@pyreon/zero`'s server-islands fragment endpoint (`GET /_pyreon/fragment/<name>`) had the same unguarded decode on the same pre-auth path; unlike the matcher it HAS a request context and already answers 400 for a malformed name, so a malformed escape joins that branch rather than falling through as raw text.

  The adapters (`bun.ts`) and `url-guard.ts` already guarded this, so the unguarded sites were an oversight rather than a policy.

- [#3149](https://github.com/pyreon/pyreon/pull/3149) [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterLink>` composes the consumer's `onClick` / `onMouseEnter` / `onFocus` instead of overwriting them

  `onClick: handleClick` was spread AFTER `...rest` in the internal `h('a', …)` call, so any handler the consumer passed was silently dropped — the same defect `class` had already been fixed for ("overriding the user's class silently dropped any conditional class"). Fixing one prop and leaving the events is folklore rather than a fix, so the class stayed open.

  The shipped instance is the docs search overlay, which closes itself in `onClick`: on pyreon.dev a search result navigated correctly and left the modal dialog covering the destination page. Its unit test passed throughout, because it mocks `RouterLink` with a stub that does call `onClick` — a mock that is more correct than the component.

  The user's handler runs FIRST, so `e.preventDefault()` in it suppresses navigation: `handleClick` already bails on `defaultPrevented`, which is what makes user-first the composable order rather than a race.

- [#3634](https://github.com/pyreon/pyreon/pull/3634) [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterLink>` now forwards signal-driven attributes live. It destructured its props, which read every getter-backed prop once at setup, so a reactive `aria-label`, `title`, `class` or any other attribute on a link froze at its first value. It now carves its own props with `splitProps` and forwards the rest with `mergeProps`, keeping each attribute a live binding on the `<a>`.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3389](https://github.com/pyreon/pyreon/pull/3389) [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close five correctness holes on the compiled path and the redirect boundary, two of them security-relevant.

  **The compiled template path skipped `setStaticProp` branches it never re-stated.** The compiler routes each attribute by name straight to `_setAttr` / `_setValue` / `_setStyle`, so every branch `setStaticProp` runs _above_ that dispatch point is one the compiled path skips. Three shipped that way: `_setAttr` had no URL guard, so a compiled `<a href={u}>` wrote `javascript:alert(1)` while `h()` dropped it and SSR omitted it (an XSS in every compiled app, and a hydration mismatch); `_setValue` had no nullish branch, so `<input value={undefined}>` displayed the literal text `undefined`; and `_setStyle` cleared an object style on a nullish flip but never a string one. The shared branch is now one predicate both paths call, locked by a differential test over {attribute} × {payload} × {compiled, `h()`, SSR}.

  **A namespaced JSX attribute reached every template name-reader as the empty string.** `xlink:href` parses as `JSXNamespacedName`, and the readers test for `JSXIdentifier`. Neither backend errored: the JS backend baked malformed HTML (`<use ="/static">`), the Rust backend dropped the attribute — so `<use xlink:href="#icon">`, the SVG sprite idiom, rendered nothing in every compiled app, differently per backend, for static and dynamic values alike. Both backends now bail the element to `h()`, where the runtime sets the qualified name and guards it.

  **`\` is an authority delimiter, so blocking only `//host` left three bypasses.** The URL parser resolves `\\evil.com`, `/\evil.com` and `\/evil.com` off-origin exactly as `//evil.com` does, but the router's redirect boundary — whose verdict is emitted as a raw `Location:` header — classified all three as internal. Fixed as the class (any leading run of two or more `[/\]`), in the redirect boundary and in `classifyHref`, where an `internal` verdict renders a real `href` that a ctrl-click resolves without ever reaching the click handler. A blocked target now says so in dev instead of silently landing on `/`.

  **A subscriber could be skipped when the tier promoted mid-notify.** `createSelector`'s `notifyBucket` snapshotted both inline subscribers, then asked whether the second was still subscribed using an identity compare against the inline tiers only — so when the first registered a third subscriber and `addSubscriber` promoted both slots into a Set, the second matched neither and was silently dropped. The check now covers every shape the two-tier store can be in.

  Also: the hydration adoption marker is removed on final dispose, and the fuzz gate's timeout is derived from its seed count so the documented high-seed command can finish.

- [#3511](https://github.com/pyreon/pyreon/pull/3511) [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74) Thanks [@vitbokisch](https://github.com/vitbokisch)! - url-state: ask the router which part of the URL owns the route

  `useUrlState` read `location.search` and wrote `${location.pathname}?${search}`
  unconditionally. `@pyreon/router` defaults to `mode: 'hash'`, where the whole
  route — query included — lives in the fragment (`#/products?page=3`) and
  `location.search` is empty. So under the documented `setUrlRouter(useRouter())`
  bridge, a single `page.set(3)` handed the router `/?page=3`, which it wrote as
  `#/?page=3`: the app left `#/products` on the first filter change, and the value
  never read back.

  Three fixes, all from the same wrong assumption:

  - **Hash mode** — the query is now read from, and written into, the fragment
    beside the route path, so a param update keeps the app where it is.
  - **The fragment is preserved** on history-mode writes (router and raw-history
    alike). `/docs#installation` used to become `/docs?page=2`, jumping the reader
    back to the top of the page on every change.
  - **A sub-path deploy** gets a base-relative path: the router prepends `base`
    itself, so passing `location.pathname` produced `/app/app/products?page=2`.

  `UrlRouter` gained optional `mode` and `_base` fields; `useRouter()` satisfies
  both structurally, so nothing changes at the call site. A router without `mode`
  (hand-rolled) still means history mode, and without a registered router
  url-state owns `location.search` exactly as before.

  In `@pyreon/router`, `mode` moves from the internal `RouterInstance` type onto
  the public `Router` type. It was always present on the router object — only the
  public type omitted it, which is what let the wrong assumption look correct.

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/router`: `stringifyLoaderData` serializes with native `JSON.stringify` and only walks the data for cycles when serialization fails. Output is byte-identical (checked against the previous implementation over 2,000 seeded payloads) and it is ~3.7× faster on a 200-item payload; the named circular-reference error is unchanged. It runs on every loader-backed SSR request, every SSG page and every data-endpoint call.
  - `@pyreon/zero`: apps that are SPA everywhere no longer ship hydration code (−6.6 KB gz, −10.6% of initial JS on the kanban example). A production build defines `__ZERO_HYDRATE__` from the app mode, `routeRules` and route files; anything that could be server-rendered keeps hydration.
  - `@pyreon/zero`: `<Link>`'s `aria-current="page"` now follows client-side navigation (it was set once and never moved).
  - `@pyreon/zero`: SSG fails the build when two different route files produce the same URL (the check never ran for auto-detected paths), and a `_redirects` file shipped in `public/` is kept, with build-time loader redirects appended after it, instead of being overwritten.
  - `@pyreon/zero`: new `@pyreon/zero/app` subpath exporting `createApp`; dev SSR loads it instead of the whole server package.
  - `@pyreon/runtime-server`: `renderToStream` accepts `nonce`, which it puts on every inline `<script>`/`<style>` it emits. `@pyreon/server` passes the request's CSP nonce to it and to the streamed loader-data script, so streaming SSR works under a strict nonce CSP.

  Upgrade: none

- [#3662](https://github.com/pyreon/pyreon/pull/3662) [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server functions for `@pyreon/zero`: a route's `action` export (a `defineAction()`) now handles a plain HTML form POST to its page WITHOUT JavaScript — the server runs it, then answers `303 See Other` for a `redirect()` or re-renders the page with the result. New `<Form>` renders that form and enhances it to `fetch` when JavaScript runs; new `useSubmission(action)` exposes `pending`, the optimistic `input`, `result`, `status` and `error`, and re-runs the current route's loaders after a successful mutation (`revalidate: false` or a list of loader keys to target). New `fail(status, data)` returns an expected failure with its HTTP status. Page form posts share the actions endpoint's same-origin check, and every action request is now capped at 1 MiB (`createServer({ actions: { bodyLimit } })`, `413` above it). A build-time action manifest lets a fresh server answer any action (JSON endpoint or form post) by loading its module on demand — previously every action 404'd until a render had loaded its module. Form actions run the same way under `vite dev`, and dev SSR now passes the page query to the router (it rendered every page as if its query were empty). A `redirect()` from an action called directly now navigates instead of failing with 500.

  `@pyreon/router`: `router.revalidate()` now re-renders the current page with the fresh loader data; previously the data was refreshed but the leaf kept rendering the old `useLoaderData()` value.

- Updated dependencies [[`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`5b93f4c`](https://github.com/pyreon/pyreon/commit/5b93f4cb70a6e210325aca3c79678b62383bc773), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb)]:
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/sized-map@0.52.0

## 0.51.0

### Patch Changes

- Every package manifest now declares its MULTIPLATFORM story as data: (4e53471)
  `multiplatform: { tier: 'shared' | 'service-backend' | 'web-only', rationale }`
  (a discriminated union — `web-only` REQUIRES the rationale sentence). The
  assignments transcribe the classification the multiplatform docs and the PMTC
  compiler's own `WEB_ONLY_PACKAGES` registry already maintain, and the new
  `check-multiplatform-tier` gate (validate-fast family) holds the contract:
  a manifest without a tier, a published package with neither manifest nor
  explicit exemption, a `web-only` without a rationale, or a stale generated
  tier table all fail CI — so a new package can never again silently default
  to web-only while the ecosystem advertises "one codebase, three targets".

  No runtime change in any package: manifests are docs-pipeline inputs and are
  stripped from published tarballs; every generated surface (llms, MCP
  api-reference, reference pages) is byte-identical.

- Teach `pyreon doctor diagnose` / MCP `diagnose` the MAX_PASSES batch-flush error. (83fc05a)

  The reactivity batch flush drops queued effects after 32 passes and logs in both
  dev and production, so users hit the string in production builds — but the
  catalog had no entry for it. The new entry explains the cause (an effect that
  writes a signal it also reads, re-enqueueing until the cap) and the three real
  remedies: use `computed()` when only deriving, `.peek()` to read without
  subscribing, or gate the write so it cannot re-trigger.

  Also compresses verbose source comments across the core packages. No runtime
  behaviour changes — the published artifacts are byte-identical, since `src/` is
  stripped from the tarball and the bundler strips comments from `lib/`.

- The browser Back tests waited a fixed number of milliseconds, and flaked in CI. (2454a80)

  `router.browser.test.tsx` drove real browser traversals with
  `window.history.back(); await flushMs(150)`. That encodes a guess about how long
  Chromium takes to fire popstate AND how long the router's navigation pipeline
  takes to run — and since the Back pipeline now does the full job (loaders,
  guards, blockers, afterEach, scroll, title) rather than a bare state sync, 150ms
  is not enough under CI load.

  It surfaced on #2553, a bench-hygiene PR touching only `scripts/`, which cannot
  affect the router at all. It ran the browser suite because any `scripts/**`
  change forces `--filter=*`, and then failed with
  `expected '/about' to be '/posts'` — the assertion running before the pipeline
  finished. The same suite passes 46/46 locally on that exact branch, and main was
  green: the signature of a load-dependent timing flake, not a regression.

  Three of the four fixed sleeps are now condition polls (`waitUntil(pred, label)`
  with a generous 4s BACKSTOP — a passing case costs one 20ms interval, so the
  budget only matters when the test is already failing, and a timeout now names
  what it was waiting for instead of asserting on a half-finished navigation).

  The fourth is deliberately NOT converted, and that is the interesting one. It
  asserts a BLOCKED traversal changes nothing, so its expected end state is
  identical to its start state — any predicate would pass instantly, before
  Chromium had even moved the URL, and the test would assert nothing at all.
  A fixed wait is the only honest option for proving the absence of a change; its
  budget is raised from 250ms to 1200ms because it must cover the traversal event,
  the pipeline, and the restoring `go()` round-trip.

  Verified the poll is load-bearing rather than a no-op: making one predicate
  unsatisfiable fails with `waitUntil timed out after 300ms: Back to settle on
  /posts with the loader re-run`, so it genuinely waits. 46/46 pass restored.

- Updated dependencies:
  - @pyreon/runtime-dom@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/core@0.51.0
  - @pyreon/sized-map@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/sized-map@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/reactivity@0.49.0
  - @pyreon/sized-map@0.49.0

## 0.48.0

### Minor Changes

- [#2353](https://github.com/pyreon/pyreon/pull/2353) [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Inference type helpers across the libraries — "derive, don't annotate twice". All type-only (`export type`, zero runtime bytes):

  - `@pyreon/reactivity`: `SignalValue<S>` / `ComputedValue<C>` (unwrap a signal/computed/accessor to its value type), `MaybeAccessor<T>` (the framework-wide value-or-accessor parameter shape — NOT auto-called, resolve inside a reactive scope), `AccessorReturn<A>` (resolve a MaybeAccessor back to its value type).
  - `@pyreon/store`: `StoreState<Api>` (unwrapped per-field value shape — schema stores give the schema-inferred `TRaw`; composition stores give the signal fields unwrapped, computeds/actions excluded, mirroring the runtime `api.state` snapshot), `StoreActions<Api>` (the plain-function action surface).
  - `@pyreon/form`: `FormValues<F>` (TValues from the `useForm` return OR its options), `FieldNames<F>`, `FieldValue<F, K>`, and the standalone opt-in `NestValues<T>` (flat dot-path shape → nested payload shape — the type companion of runtime `nestValues()`; deliberately NOT threaded through `useForm`'s signature, whose value model stays flat).
  - `@pyreon/router`: `LoaderData<L>` — a loader's resolved data type from the loader function itself, for `useLoaderData<LoaderData<typeof loader>>()`.
  - `@pyreon/i18n`: opt-in typed translation keys — `MessageKeys<M>` (dot-path key union, plural suffixes collapsed, recursion depth-capped at 6 levels), `TranslationParams<M, K>` (`{{param}}` extraction incl. inline format specs + `count: number` for plural keys; needs `as const`), `TypedTranslationKey<M>`, and a purely additive generic overload `createI18n<typeof en>(options)` returning `I18nInstance<TypedTranslationKey<M>>` whose `t` rejects typos (namespaced `ns:key` strings stay unchecked). `I18nInstance` gained a `TKey extends string = string` parameter (default `string` — untyped usage byte-identical); `t` is now declared method-style so typed instances stay assignable to `I18nInstance` (Provider contract).
  - `@pyreon/machine`: `StateOf<M>` / `EventOf<M>` — state/event unions from the machine INSTANCE or a raw config (the pre-existing `InferStates`/`InferEvents` are config-only and silently yield `never` on an instance — README example fixed accordingly).
  - `@pyreon/query`: `QueryData<R>` / `QueryError<R>` — unwrap the adapter's fine-grained result bags (`useQuery`/suspense/infinite; infinite results derive `InfiniteData<Page>`); tagged query-KEY inference remains TanStack's own `InferDataFromTag` (not duplicated).

### Patch Changes

- [#2389](https://github.com/pyreon/pyreon/pull/2389) [`0ba8da3`](https://github.com/pyreon/pyreon/commit/0ba8da3c22bdf722b5f6a6aea11ee7a9e53a2e7d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(router): register the PURE-call RESULT of the default-chrome layout so its `nativeCompat` marker survives tree-shaking

  The synthesized `DefaultChromeLayout` (`<main data-pyreon-default-chrome>`, wrapping a layout-less `notFoundComponent` page) is registered with `match.ts` via a module-load `_setDefaultChromeLayout(...)` side effect. Under the `/* @__PURE__ */` PURE-form marker sweep it was registering the BARE function, so a real consumer bundle that imports `RouterProvider` (triggering the setter) but never the `DefaultChromeLayout` export dropped the `@__PURE__` `nativeCompat(...)` call as unused — registering an UNMARKED layout. Harmless today (the synthetic layout renders only via native `h()`, never a compat `jsx()` wrapper, and users never author it), but a latent trap if it ever gains setup-frame code or becomes user-referenceable. Now registers the PURE-call result `_DefaultChromeLayout`, keeping the call live and the marker applied — same runtime object, zero bundle cost. Locked by a bundle-level tree-shake regression test.

- [#2369](https://github.com/pyreon/pyreon/pull/2369) [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Whole-class bundle-size fix: every module-level `nativeCompat(X)` STATEMENT (28 sites across 16 packages) converted to the `/* @__PURE__ */` assignment form. Inside a built lib's shared chunk the bare statement is an unremovable side effect that retains the component's body in every consumer bundle that never imports it — measured ~1.2KB gz of dead transition machinery in a mount-only app from runtime-dom's three sites alone; the sweep applies the same fix to ErrorBoundary, HeadProvider, Router components, RouteAnnouncer, Form components, providers across i18n/permissions/query (6 sites)/toast's Toaster, and the ui-system providers. Marker semantics are unchanged (`nativeCompat` returns the same fn; live-probed and locked by the existing native-marker suites). Two new locks: a lib-level tree-shake spec (mount-only bundle must not contain transition machinery, with a positive control) and a repo-wide census guard that fails on any new bare statement.

- [#2361](https://github.com/pyreon/pyreon/pull/2361) [`c3dab73`](https://github.com/pyreon/pyreon/commit/c3dab7368cb22ea2229b5d5a03e7f86b94098cd6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - First-char fail-fast mask for route misses: `resolveRoute` now jumps straight to the wildcard/not-found tail when no non-wildcard route's first segment starts with the path's first character (a 128-slot mask built once per route table) — the first-character fail a radix-tree matcher gets for free. Measured ~3× on the miss→catch-all path (91 → 31ns on the 50-route protocol table), flipping the one remaining find-my-way-led row. Resolution behavior is byte-identical by construction — the mask only skips matching work; `%`-encoded first chars, leading `//`, trailing-slash statics, unicode routes (mask self-disables), and dynamic-first tables (mask self-disables) all keep the full pipeline. Locked by a 24-spec differential suite (masked vs structurally-unmasked table over explicit edges + 300 seeded fuzz paths), bisect-verified via condition inversion.

- [#2373](https://github.com/pyreon/pyreon/pull/2373) [`c1f398a`](https://github.com/pyreon/pyreon/commit/c1f398aff02411a49c922902be7721a253ba2443) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Harden `parseQuery` / `parseQueryMulti` against the downstream prototype-pollution hop: dangerous keys (`__proto__`, `constructor`, `prototype`) are now DROPPED at the parse boundary instead of stored as own properties of the null-prototype record. The null prototype protected the record itself, but an own `__proto__` data property still escaped into consumer objects — `Object.assign(target, query)` (or any `target[k] = query[k]` copy loop) uses [[Set]] semantics, mutating the target's prototype one hop downstream. This is the standard `qs`/`query-string` convention; a genuine query param by these names has no legitimate use. Also closes CodeQL `js/remote-property-injection` ([#275](https://github.com/pyreon/pyreon/issues/275)/[#276](https://github.com/pyreon/pyreon/issues/276)) at the source.

- [#2365](https://github.com/pyreon/pyreon/pull/2365) [`068754c`](https://github.com/pyreon/pyreon/commit/068754caba2fbea93a794342f6d6ccdf87d047c1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `scanCleanPath` (the fast-lane plain-path gatekeeper) gains a frozen-oracle behavior lock: a 5000-path differential fuzz + explicit edge suite against a verbatim copy of the implementation, via two `@internal` test hooks. Also records a measured negative result on the function itself: a native-`indexOf` scan rewrite was behavior-identical but 15% SLOWER at realistic path lengths (JSC per-call overhead vs the JIT'd char loop) and was reverted — the note prevents re-attempts. No behavior change.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/sized-map@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/core@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/sized-map@0.47.0

## 0.46.0

### Minor Changes

- [#2245](https://github.com/pyreon/pyreon/pull/2245) [`6164409`](https://github.com/pyreon/pyreon/commit/6164409767c2b7a9668a004ab085406ae8e2178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): route prefetch injected `rel="modulepreload"` at the route path → strict-MIME error on every hovered link

  `<Link>` / `useLink` / `createLink` / `prefetchRoute`'s hover + viewport prefetch (`doPrefetch`) injected `<link rel="modulepreload" href={routePath}>`. The href is the navigation PATH, which an SSR server returns as `text/html`, so the browser fetched it as a module script and logged `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"` on **every** hovered link — plus a wasted HTML round-trip. Navigation still worked (the real chunk loads via the router's lazy loader on nav), so it was cosmetic-but-noisy, in dev and any SSR deployment.

  The chunk is now warmed correctly through the router's own lazy loader: `router.preload(path, undefined, { skipLoaders: true })` imports the real Vite-resolved chunk into the component cache (code only — no loader/data side effects on hover), always the correct chunk URL. Only the valid `rel="prefetch" as="document"` document hint is injected. `@pyreon/router` now exports `getActiveRouter` / `setActiveRouter` (the standalone `prefetchRoute` resolves the active router the same way the hooks do).

### Patch Changes

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2240](https://github.com/pyreon/pyreon/pull/2240) [`f807c5e`](https://github.com/pyreon/pyreon/commit/f807c5e4e1f64da2a1786b1c3578861c77749d8d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(router): source-verified `mistakes[]` foot-gun catalogs added to the flagship
  APIs that had none — RouterView, useLoaderData, useRoute, useSearchParams,
  onBeforeRouteLeave. Every entry verified against the worktree source: RouterView's
  SSR-blank-on-lazy (`prefetchLoaderData` runs loaders only; the handler must also
  `router.preload`), the single atomic `depthEntry` computed (param changes don't
  remount the layout), useLoaderData's non-reactive context read + per-depth
  provider, useRoute's accessor/destructure trap, useSearchParams' tuple shape, and
  the guard return-value inversion vs useBlocker (guard `false`=cancel/string=redirect
  vs blocker `true`=block — confirmed at router.ts:756-757). Regenerates the MCP
  api-reference router region. Docs/manifest only — no runtime behavior change.

- [#2274](https://github.com/pyreon/pyreon/pull/2274) [`cfb2862`](https://github.com/pyreon/pyreon/commit/cfb2862480f48fa3eeaf647e17e25c70e8bb5a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(router): document 6 missing public exports in the manifest — `useNavigate`, `useParams`, `useValidatedSearch`, the `notFound`/`NotFoundBoundary` 404 pair, and `lazy`. `useNavigate`+`useParams` are two of the most-used router hooks framework-wide and had no api[] entry. All signatures, return shapes, and footguns are source-verified: `useNavigate` returns a `void`-typed pusher (drops the NavigationResult); `useParams` returns a string SNAPSHOT (not a live accessor); `useValidatedSearch` is an argument-less READ-ONLY accessor distinct from `useTypedSearchParams`/`useSearchParams`; `notFound()` throws a `Symbol.for('pyreon.notFound')`-branded error and `NotFoundBoundary` re-throws non-notFound errors; `lazy()` returns an inert descriptor cached by the router (not `lazy` itself). Regenerates the MCP api-reference + docs-site reference page.

- [#2291](https://github.com/pyreon/pyreon/pull/2291) [`33d9b55`](https://github.com/pyreon/pyreon/commit/33d9b555bb501b4341c1c5cc92400b162323ced5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(router): faster dynamic route matching — win the realistic-size averages

  Two semantics-preserving cuts to the `resolveRoute` fast lane (`match.ts`),
  both hot on every param-bearing / splat / catch-all match:

  - **Fold `firstSegmentOf` into `scanCleanPath`.** The clean-path scan already
    walks past the first internal `/` while counting segments; it now records
    that offset so the fast lane slices the dispatch-map key directly instead of
    re-scanning with `indexOf('/', 1)`.
  - **Skip the segment-0 re-comparison in `matchFlattenedFast`.** Every candidate
    reached through `segmentDispatch`/`segmentMap` is keyed by its static
    `firstSegment` (=== the path's first segment), so segment 0 is a proven
    match; matching now resumes at segment 1, eliding one `indexOf('/')` + one
    `startsWith` per matched dynamic route. `dynamicFirst` (param-first) routes
    still match from the top.

  Measured (200-route table, 8-router pooled-CI95 protocol, `scripts/bench/core/router.ts`,
  Apple M3 Max / Bun 1.3): `dynamic (1 param)` 102→78ns — now an OUTRIGHT win
  (find-my-way 85, radix3 88); dynamic-2 157→139, nested-dynamic 156→140,
  splat 120→102, catch-all 86→81. Pyreon now wins the realistic-size **averages
  outright at both 50 and 200 routes** (1.00× vs find-my-way 1.05–1.10× / radix3
  1.12×; was 3rd at 200 routes). Static/nested-static unchanged (already fastest).

  Byte-identical to the prior implementation over a 300k-random-path differential
  (query/hash/`//`/`%`/trailing-slash/optional/splat/nested/param-first/miss);
  all 680 router tests pass.

- Updated dependencies [[`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0
  - @pyreon/sized-map@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/sized-map@0.45.0

## 0.44.0

### Minor Changes

- [#2171](https://github.com/pyreon/pyreon/pull/2171) [`28fbd77`](https://github.com/pyreon/pyreon/commit/28fbd7799f015503d45c8642d8822bff64e9e155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router excellence pass — browser-navigation correctness + in-place revalidation:

  - **Browser Back/Forward now runs the FULL navigation pipeline.** Pre-fix, popstate/hashchange did a bare path write — so loaders never re-ran (`useLoaderData()` was `undefined` after pressing Back, since loader data is pruned on leave), guards/blockers/middleware were bypassed, `afterEach` never fired (the a11y route announcer was silent on Back/Forward), and scroll positions + `meta.title` were not maintained. A traversal cancelled by a guard/blocker now restores the URL and history position (`history.go` via a per-entry `history.state.__pyreonIdx` stamp, `replaceState` fallback for entries the router didn't create).
  - **`push()`/`replace()` resolve with a `NavigationResult`** (`'committed' | 'cancelled' | 'superseded'`) instead of `void` — Vue-Router-style navigation-failure detection in value form (`if (await router.push('/x') !== 'committed') …`). Existing `await router.push(...)` call sites keep compiling and behaving identically.
  - **New `router.revalidate()`** — re-runs the CURRENT route's loaders in place and re-renders affected components (the mutation-then-refresh primitive; closes the "`invalidateLoader` only takes effect on next navigation" limitation). A revalidating loader that throws `redirect()` navigates.
  - **`useMiddlewareData()` fixed** — it returned `{}` since inception (data was attached to an in-flight route object that never becomes `currentRoute()`). Middleware data is now published at commit time and read reactively; it resets per navigation.
  - **`<RouterLink>` prefetch dedup** — hover/viewport prefetch now routes through the loader cache + in-flight dedup, so a prefetch and the click that follows share ONE loader run (was a guaranteed double-fetch).
  - Behavioral notes: browser-traversal route updates are now asynchronous (they run the pipeline); when an explicit `scrollBehavior` is configured the router sets `history.scrollRestoration = 'manual'` for its lifetime (restored on `destroy()`) — without one, native scroll restoration keeps owning Back/Forward scroll exactly as before.

### Patch Changes

- [#2184](https://github.com/pyreon/pyreon/pull/2184) [`9ef1b14`](https://github.com/pyreon/pyreon/commit/9ef1b1422313b49a020b7deb1ffa0871a5cc012a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: harden user-controlled-key parsers against property injection (CodeQL `js/remote-property-injection`)

  `parseQuery`/`parseQueryMulti` (`@pyreon/router`) write user-controlled query KEYS into the result, and `parseCookies` (`@pyreon/zero` i18n routing) writes client-controlled cookie NAMES — a plain `{}` result let `?__proto__=…` / `Cookie: constructor=…` reach inherited prototype slots. All three now build a **null-prototype** result object (`Object.create(null)`, the `qs`/`query-string` standard), so every user key is a plain own data property: prototype/property injection is structurally impossible, and `?__proto__=x` becomes a retrievable own key rather than a `Object.prototype`-shadowing footgun. Public return types (`Record<string, …>`) are unchanged; consumer access (`q[key]`, `key in q`, `Object.keys`, spread) is unaffected. Regression-locked + bisect-verified in both packages.

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/core@0.44.0
  - @pyreon/sized-map@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/sized-map@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/runtime-dom@0.43.0
  - @pyreon/sized-map@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0
  - @pyreon/sized-map@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/sized-map@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/sized-map@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/runtime-dom@0.41.0
  - @pyreon/sized-map@0.41.0

## 0.40.0

### Minor Changes

- [#2046](https://github.com/pyreon/pyreon/pull/2046) [`0dc1f13`](https://github.com/pyreon/pyreon/commit/0dc1f1379434bbc855ee4e7a7a585759dfc2836e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Respect `prefers-reduced-motion` for route View Transitions (WCAG 2.3.3 "Animation from Interactions"). When the user's OS is set to reduce motion, the router now skips `document.startViewTransition()` and swaps the DOM synchronously via the existing non-VT path — the navigation still happens, only the fade/slide animation is suppressed. The preference is read per-navigation (not cached), so toggling it mid-session takes effect on the next route change. No configuration needed; `meta.viewTransition: false` still opts a route out entirely.

- [#2047](https://github.com/pyreon/pyreon/pull/2047) [`8a7bff0`](https://github.com/pyreon/pyreon/commit/8a7bff0dda93f15afbee9a0d9ab040e2e8969ff0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Announce route changes to screen readers (accessibility). In an SPA, navigation swaps content without a full page load, so assistive tech is never told the page changed. The root `<RouterView>` now writes the new page's name into a visually-hidden `aria-live="polite"` region on every navigation (the new `document.title`, falling back to the pathname) — the same pattern Next.js / Remix / gov.uk ship. Zero config, on by default.

  Only genuine path changes announce (the initial load and same-path query/hash changes don't), and only the root view announces (nested layout views don't double-announce). Opt out with `<RouterView announceRouteChanges={false}>`. SSR-safe (no-op on the server). Layer-safe — mirrors `@pyreon/a11y`'s live-region pattern inline rather than importing it (router is a core-layer package).

### Patch Changes

- [#2068](https://github.com/pyreon/pyreon/pull/2068) [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - RouterLink/anchor link-DX fixes (PZ-07 + PZ-06).

  **PZ-07 — `<RouterLink>` without a provider was broken three ways.** `RouterLink` now resolves its router exactly like every router hook does (`useContext(RouterContext) ?? activeRouter` via `getActiveRouter()`), so `setActiveRouter(router)` without a `<RouterProvider>` component renders correct hrefs and client-navigates. With NO router resolvable at all, the link degrades to a **plain anchor**: the `href` is the plain path and clicks are no longer intercepted, so the browser performs a full-load navigation. A dev-only (client-only) warning fires once per `to`: `[Pyreon] <RouterLink to="…"> rendered without a RouterProvider — falling back to a plain anchor…`.

  **BREAKING (pre-1.0, deliberate):** the no-router fallback behavior changed — previously the `href` fell back to a hash URL (`#/path`) and `handleClick` called `preventDefault()` before bailing, leaving a dead link that swallowed clicks. If you relied on the hash-fallback `href` from provider-less links, pass a real router (provider or `setActiveRouter`).

  **PZ-06 — dev-mode warning for full-reload internal anchors.** In dev (client only), `createRouter()` registers ONE document-level click listener that warns when a plain internal `<a href="/x">` is about to trigger a full page reload, with the `<RouterLink to="/x">` replacement in the message. `RouterLink`/framework links never warn (they `preventDefault()` the internal clicks they handle — the discriminator). External/`mailto:`/`#hash` hrefs, modifier/middle clicks, and anchors with `target`/`download` are skipped; deliberate full-load links can also opt out with a `data-allow-reload` attribute. Applies in both history and hash mode; the listener is removed by `router.destroy()` and is dev-only (tree-shaken from production bundles).

  `@pyreon/compiler`: new `diagnoseError` catalog entry teaching the RouterLink-without-provider shape (the dev warning text + the old hash-fallback/dead-click symptoms) with the `<RouterProvider>` fix.

- [#2048](https://github.com/pyreon/pyreon/pull/2048) [`0ea9c60`](https://github.com/pyreon/pyreon/commit/0ea9c6006f19489eb42af9146b790ff826f2a0a3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: satisfy `@pyreon/lint`'s `no-window-in-ssr` for the reduced-motion `matchMedia` guard added in the previous release. The inline `typeof matchMedia === 'function' && matchMedia(...)` check is refactored into a `prefersReducedMotion()` helper with an `if (typeof matchMedia === 'undefined') return false` entry guard (the form the rule recognises). No behavior change — SSR still returns false; the browser still reads `prefers-reduced-motion` per-navigation.

- Updated dependencies [[`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0
  - @pyreon/sized-map@0.40.0

## 0.39.0

### Minor Changes

- [#1962](https://github.com/pyreon/pyreon/pull/1962) [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(router): typed route paths + automatic external-link handling for `<RouterLink>`

  **Typed routes.** `<RouterLink>` is now generic over its `to` literal (`RouterLink<const T>` + `CheckHref<T>`). Augment the new `RegisteredRoutes` interface (a build step like `@pyreon/zero`'s `typedRoutes` can emit this) and `to` gains autocomplete + a real "did you mean …" type error on a mistyped internal path — while dynamic `string`s and external URLs are still accepted with no cast. Concrete paths validate against `:param` patterns via `InterpolateRoute` (`/user/:id` accepts `/user/42` but rejects `/users/42`). Zero routes registered → `RoutePath` widens to `string` (the historical untyped behaviour, unchanged). This is a strict superset of `to: string`; nothing that compiled before stops compiling.

  `CheckHref<T, Routes = RoutePath>` takes an optional second type argument so other route-aware link components (e.g. `@pyreon/zero`'s `<Link>`) can reuse the validator against their own route registry. New type exports also include `InterpolateRoute`.

  **External links.** `<RouterLink>` classifies `to` at runtime and only intercepts INTERNAL navigations. External `http(s)`/protocol-relative URLs render `<a target="_blank" rel="noopener noreferrer">` and full-navigate (no router intercept); `mailto:`/`tel:`/other schemes and `#hash` anchors render a plain `<a>` the browser owns; same-origin absolute URLs are treated as internal by default. Modifier/middle-clicks always fall through to the browser. Configure globally with `createRouter({ links: { sameOriginAbsolute, externalNewTab, externalRel } })` or override per link with the new `external` / `target` / `rel` props (explicit prop > config > auto-detect).

  New public exports: `RegisteredRoutes`, `RoutePath`, `CheckHref`, `ExternalHref`, `LinkConfig` (types) + `classifyHref`, `toRouterPath` (runtime helpers).

### Patch Changes

- Updated dependencies [[`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`a401811`](https://github.com/pyreon/pyreon/commit/a40181170cad2c71efa66244aa9306b4b3f8527f), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31)]:
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/sized-map@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/runtime-dom@0.38.0
  - @pyreon/core@0.38.0
  - @pyreon/sized-map@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/sized-map@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/runtime-dom@0.37.0
  - @pyreon/sized-map@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies:
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/sized-map@0.36.0

## 0.35.0

### Patch Changes

- [#1841](https://github.com/pyreon/pyreon/pull/1841) [`06971cc`](https://github.com/pyreon/pyreon/commit/06971cc33850a70dbf5ab335e491a535823dd576) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a parameterised parent layout's `useLoaderData()` going stale across a child navigation.

  PR [#1833](https://github.com/pyreon/pyreon/issues/1833) made parent layouts persist (mount once) across child navigations so their chrome/scroll/state survives — but a NON-leaf depth never re-emitted, and `useLoaderData()` reads a plain (non-reactive) context snapshot. So a parameterised parent layout with its OWN loader (e.g. `/users/:id` whose loader fetches the user) kept showing the first user after navigating `/users/42/profile → /users/99/profile`: the parent record stays the same, the id changed 42→99, its loader re-ran and `_loaderData` updated, but the persisting layout's `useLoaderData()` stayed on user-42. (The leaf was always fine — it re-mounts. `useParams()` was also fine — it keys off the `currentRoute` signal; but loader data is depth-specific and can't fall back to a signal the same way.)

  Fix: a non-leaf depth now re-emits (re-mounts, re-reading `useLoaderData()` in its body) when THIS depth's own loader data changes. Loader-LESS layouts (the common chrome/sidebar case — and the exact case [#1833](https://github.com/pyreon/pyreon/issues/1833) fixed) keep `loaderData === undefined` on both sides, so they still mount once. A same-param child navigation (e.g. switching tabs under the same `/users/42/…`) leaves the parent data unchanged → still no re-mount.

- [#1833](https://github.com/pyreon/pyreon/pull/1833) [`af85ce3`](https://github.com/pyreon/pyreon/commit/af85ce3dfc590db06838834c32d88f434e7f2769) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(router): parent layouts persist across child navigation (restore "layouts mount once")

  `RouterView`'s per-depth `depthEntry` computed dedup included `a.route === b.route`
  in its `equals`. Because `router.currentRoute()` returns a fresh `ResolvedRoute`
  object on every navigation, that comparison was _always_ false on any nav — so the
  component at **every** matched depth re-mounted on every page change, including the
  **parent layout**. That defeated the documented "layouts mount once" contract: a
  layout re-mount tears down its persistent chrome (sidebar/header), resetting things
  like scroll position and flashing the UI on each navigation.

  Now `route` only forces a re-emit at the **leaf** depth (the page that actually
  consumes `params` / `query` / loader data via `renderWithLoader`). Parent layouts
  re-emit only when their own `rec` / `comp` / `errored` changes, so they persist
  across child navigations while the leaf still re-renders with fresh route data.
  Components needing parent-level route data read it reactively (`useParams` /
  `useLoaderData`), which update without a re-mount.

  Verified: a new `integration.test.tsx` contract test (a parent layout's live DOM
  node survives navigation between its children — bisect-verified to fail against the
  old equals), the full 612-test router suite (incl. all loader tests), and the
  `ssr-showcase` e2e (loaders + nested layouts + back/forward + 404 all still pass).

- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/reactivity@0.35.0
  - @pyreon/sized-map@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/sized-map@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.32.0

### Minor Changes

- [#1524](https://github.com/pyreon/pyreon/pull/1524) [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server loaders (Phase 5 of the render-modes plan) — `.server.ts` siblings + single-fetch.

  A route file's `.server.ts` sibling can export `serverLoader(ctx)` — it runs in-process on SSR/SSG (full `LoaderContext` incl. `request`), and on client-side navigations the router fetches the whole matched chain's data in **one** request from the auto-mounted `GET /_pyreon/data` endpoint (cookies flow; `redirect()` becomes a client navigation). The client bundle structurally excludes `.server.ts` modules — the client routes module never imports them (CI-gated by an artifact sentinel scan). A route may have `loader` OR a server-loader sibling, not both (build error names the fix).

  Also fixed: route records whose data came from a server loader rendered WITHOUT the `LoaderDataProvider` (both render-gate branches checked only `record.loader`) — `useLoaderData()` read undefined even though preload had populated the data and the hydration blob carried it.

### Patch Changes

- [#1503](https://github.com/pyreon/pyreon/pull/1503) [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add canonical runtime environment flags `isServer` / `isClient` to `@pyreon/reactivity` (re-exported from `@pyreon/core`).

  `isServer` is `typeof document === 'undefined'` — the most reliable "is there a DOM" discriminator (more correct than `typeof window`, which misreports Deno and polyfilled Node). Plain runtime constants, evaluated once at module load: correct in every runtime with zero bundler configuration. Use them for small environment guards (module-level singletons, lazy globals, render output that differs server vs client); for heavy server-only code prefer a `/server` subpath export, and for DOM access inside a component prefer `onMount` / `effect` (which never run during SSR).

  Internally, this replaces seven hand-rolled `typeof window` / `typeof document` env consts across `router`, `hooks`, `url-state`, `elements`, `ui-core`, and `styler` with the single primitive — removing the drift (the copies disagreed on `window` vs `document`) and the inconsistency. Behavior is unchanged in browsers and Node; the `window` → `document` switch is a strict improvement for Deno / Web Workers.

  `@pyreon/lint`'s `no-window-in-ssr` rule now recognises an imported `isClient` / `isServer` (or `isBrowser` / `isSSR`) as an SSR guard — but only when imported from `@pyreon/reactivity` or `@pyreon/core`, so `if (isClient) window.x` / `if (isServer) return` / `if (!isClient) return` are clean while a same-named local `const isBrowser = true` or a foreign-source import stays flagged.

- [#1538](https://github.com/pyreon/pyreon/pull/1538) [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: replace hand-rolled `typeof window/document` environment checks with the canonical `isServer` / `isClient` primitives from `@pyreon/reactivity`. Behavior is identical (`isServer`/`isClient` ARE `typeof document {===,!==} 'undefined'`) — the framework now uses its own primitive instead of dogfooding the pattern its own `pyreon/prefer-isserver` rule flags. No public API change.

  Function-body SSR guards whose SSR branch is verified by deleting `document`/`window` at runtime in tests (e.g. `@pyreon/elements` Overlay positioning, `@pyreon/styler`'s sheet, `@pyreon/head`'s `syncDom`) intentionally KEEP the call-time `typeof` check — a module-load-time `isServer` const can't be re-evaluated by that test method, and the call-time form is equally production-correct. Those files are scoped-off from `prefer-isserver` in `.pyreonlintrc.json` with that rationale.

- [#1502](https://github.com/pyreon/pyreon/pull/1502) [`a359e29`](https://github.com/pyreon/pyreon/commit/a359e2917567419655dd31c5d093d0a4479ba021) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `resolveRoute` hot-path overhaul — Pyreon is now the fastest router at realistic route-table sizes on the cross-framework matching benchmark (`bench:router`, vs find-my-way / Hono / radix3 / react-router / TanStack / vue-router / path-to-regexp): 1.00× (leader) at 50 and 200 routes, ahead of radix3 at every table size; only Hono's mega-regex leads the 10-route toy table (an approach that measures 4.5× SLOWER than Pyreon at 50+ routes). Average throughput improved 13–29% per table size vs the previous implementation.

  What changed (semantics preserved — 599 router specs + zero/server suites pass):

  - **One index probe per resolve.** `buildRouteIndex` self-compiles on miss; a same-`routes`-reference identity memo (the dominant single-router case) replaces even the WeakMap probe.
  - **`validateSearch` precomputed at flatten time.** Each flattened route stores its chain's effective validator (leaf→root, most-specific wins) — resolves no longer walk the matched chain per navigation.
  - **Null-prototype dictionary indexes.** `staticMap` / `segmentMap` switched from `Map` to null-proto objects (~3× faster hit path; hostile keys like `__proto__` are plain own properties).
  - **Offset-walking fast lane.** Plain paths (no `%`, no `//`, no trailing slash — the overwhelmingly common shape) match by walking the URL with offsets: static pattern segments compare in place via `startsWith`, only param values are sliced, no parts array. A single-pass shape scan routes encoded / empty-segment / trailing-slash URLs to the previous split-based matcher, so every edge shape behaves exactly as before by construction.
  - **Per-bucket segment-count dispatch.** All-fixed-count buckets index candidates by count, structurally eliminating count-mismatch rejects; buckets containing splat/optional candidates keep the ordered flat scan so definition-order priority (first match wins) is preserved — locked by a bisect-verified spec.
  - **Frozen empty singletons** for no-params / no-query / no-search results (the `meta` freeze precedent): three fewer allocations per navigation; mutation of an EMPTY `params`/`query`/`search` now throws in strict mode instead of silently polluting a shared object. Non-empty values are still fresh per resolve.

  Also fixed along the way: **URL hash/query split order now follows the WHATWG URL spec.** `resolveRoute('/user/42?tab=posts#bio')` previously leaked the fragment into the query (`{ tab: 'posts#bio' }`) because `?` was split before `#`; a `?` inside a fragment was misread as a query separator. The fragment is now everything after `#`, with the query between `?` and `#`.

- [#1533](https://github.com/pyreon/pyreon/pull/1533) [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server-loaders correctness fixes (adversarial review of the Phase 5 release):

  - **`.server.tsx`/`.server.jsx` siblings now excluded from routes.** The exclusion regex matched only `.server.[jt]s`, so a `.server.tsx`/`.jsx` server-loader module silently shipped as a client route — violating the "never reaches the client bundle" guarantee. All four extensions are now excluded, and the sibling-detection probes all four.
  - **Single-fetch no longer collides layout + page data.** The `/_pyreon/data` endpoint keyed loader data by `record.path`; a layout and its index page share a path, so the page's serverLoader data was silently overwritten by the layout's (timing-dependent, reproduced). The endpoint now runs ONLY serverLoaders (not isomorphic loaders — those run client-side; running them here double-fired their side effects) and keys by matched-chain index via the new `router.runServerLoaders(path, request)`.
  - **Render gate** — `useLoaderData()` now resolves for server-loader routes (both RouterView render-gate branches already covered by a shared `carriesLoaderData` predicate from the Phase 5 fix; this PR adds the regression locks).

  Also corrects two Phase 4 server-island docstrings that wrongly claimed zero's `startClient` auto-runs `activateServerIslands` (markers self-activate via a `ref`) and that the manual scan's cleanup aborts in-flight fetches (it doesn't — detached swaps are skipped via `isConnected`).

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63)]:
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.29.0

### Patch Changes

- [#1311](https://github.com/pyreon/pyreon/pull/1311) [`6b97bcc`](https://github.com/pyreon/pyreon/commit/6b97bcc78493586d7fb2134c85714a0b990ff1c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(router): add real tests for redirect / not-found / loader serialization

  17 new tests in `branch-coverage-real.test.ts` covering:

  - `redirect()` + `isRedirectError` + `getRedirectInfo` branch matrix
  - `notFound()` throw + message handling
  - `prefetchLoaderData` with/without optional `request` arg
  - `stringifyLoaderData` circular detection, function-stripping, Date toJSON, `</script>` escape

  Branches lifted 88.06% → 88.17%. Incremental real-test coverage on the smaller files (redirect.ts, loader.ts, not-found.ts) while the larger router.ts (51 uncov) and match.ts (27 uncov) remain for follow-up work.

- [#1321](https://github.com/pyreon/pyreon/pull/1321) [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: derive the singleton-sentinel version from package.json (was a stale hardcoded `0.24.6`)

  Every `@pyreon/*` package called `registerSingleton('@pyreon/X', '0.24.6', import.meta.url)`
  with a hardcoded version literal that the release process never bumped — so the
  duplicate-instance sentinel reported `0.24.6` for packages actually shipping
  `0.28.x`. The version is diagnostic-only (detection keys on module location, not
  version), but its diagnostic VALUE is exactly to surface a version skew between
  two installed copies — which a frozen literal silently defeats.

  Name + version are now derived from each package's own `package.json`
  (`import { name, version } from '../package.json' with { type: 'json' }`), so the
  diagnostic is always accurate and can never drift on release. The build inlines
  the strings (no `package.json` bloat); dev reads the live file. No new tooling
  needed — drift is structurally impossible.

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770), [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.28.1

### Patch Changes

- [#1213](https://github.com/pyreon/pyreon/pull/1213) [`a8452b5`](https://github.com/pyreon/pyreon/commit/a8452b5780a19695fee8031ae625ab7c384fc3d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(router): cover loader.ts toJSON-returning-primitive + NotFoundBoundary re-throw — 94.93 → 95.09

  Two focused test additions close the gap to 95:

  - `loader.ts` line 140: `detectCycle` early-returns when an object's
    `toJSON()` returns a primitive (Date is the canonical case — `toJSON`
    returns a string, so the cycle detector must NOT recurse into a
    non-existent ancestor chain). Added test using Date + a custom
    `toJSON() → number`.
  - `not-found.ts` line 64: `NotFoundBoundary`'s fallback re-throws when
    the caught error isn't a `notFound()` error. Without this branch, a
    real bug inside the boundary would silently render the 404 fallback,
    masking the error. Added test asserting the notFound fallback does
    NOT render when a regular Error is thrown.

  Statements: 94.93% → 95.09% (now passes the 95 threshold).
  Threshold bumped 94 → 95.

- Updated dependencies [[`a448ff4`](https://github.com/pyreon/pyreon/commit/a448ff4fa5b5627622be0fcd7fbe65b5f8c51991)]:
  - @pyreon/sized-map@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [[`1aeb610`](https://github.com/pyreon/pyreon/commit/1aeb610a10ce5069b52b2882a6175a16c16483b3)]:
  - @pyreon/sized-map@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

### Patch Changes

- [#1189](https://github.com/pyreon/pyreon/pull/1189) [`0fae784`](https://github.com/pyreon/pyreon/commit/0fae784fdb1bd1ef0c41ffc2f58472c4392ce781) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: publish `@pyreon/sized-map` and force topological build order

  The 0.27.0 release silently failed: `bun run --filter='./packages/*/*' build`
  runs in parallel, and seven framework packages (`@pyreon/core/router`,
  `@pyreon/core/runtime-dom`, `@pyreon/tools/lint`, `@pyreon/ui-system/elements`,
  `@pyreon/ui-system/rocketstyle`, `@pyreon/ui-system/kinetic`, `@pyreon/zero/zero`)
  listed `@pyreon/sized-map` in `devDependencies` despite IMPORTING it from `src/`.
  Bun's filter respects `dependencies` for topological ordering but not
  `devDependencies`, so a consumer could start building before sized-map's `lib/`
  existed, crashing with `[UNLOADABLE_DEPENDENCY] Could not load .../sized-map/lib/index.js`.

  This also closes a type-leak: `@pyreon/router/lib/types/index.d.ts:3` carries
  `import { SizedMap } from '@pyreon/sized-map'`, which would degrade to `any`
  for npm consumers if sized-map stayed private.

  Changes:

  - `@pyreon/sized-map` is now publishable to npm (was `private: true`). The
    package is a small, focused, bounded-Map primitive (FIFO or LRU-on-read) —
    safe to use directly even though Pyreon's main consumers are framework-internal.
  - All 7 consumers move `@pyreon/sized-map` from `devDependencies` →
    `dependencies`. This forces `bun run --filter` to respect topological order
    and makes the transitive dep explicit for npm consumers.
  - Added to `.changeset/config.json` `fixed[0]` group so it ships with every
    other framework package at the synced version.

  First-publish is bootstrapped manually following the OIDC trusted-publisher
  procedure documented in CLAUDE.md.

- Updated dependencies [[`0fae784`](https://github.com/pyreon/pyreon/commit/0fae784fdb1bd1ef0c41ffc2f58472c4392ce781)]:
  - @pyreon/sized-map@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Patch Changes

- [#1127](https://github.com/pyreon/pyreon/pull/1127) [`06d66e9`](https://github.com/pyreon/pyreon/commit/06d66e976ad3e5da9777e61eb0f09c70f7b2b871) Thanks [@vitbokisch](https://github.com/vitbokisch)! - HMR coordinator no longer leaks into `_loadingSignal` (PR-S8)

  **Pattern C from the deep-audit campaign** (async cleanup race — counter incremented but never decremented). Pre-PR-S8 the dev-only `_hmrSwap` coordinator bumped `_loadingSignal.update((n) => n + 1)` after each successful component-cache swap to force `RouterView`'s `depthEntry` computed to re-emit. But the bump was never paired with a `n - 1` — so `loading() > 0` (i.e. `useTransition()` / `router.loading()`) was STUCK `true` for the page lifetime after the first HMR swap. Visible to users via permanently-active loading indicators or always-pending transition states in dev.

  Originally surfaced in PR [#783](https://github.com/pyreon/pyreon/issues/783)-era HMR work; the asymmetry was hidden because nothing read `loadingSignal` after the bump in test environments. Real-app development sessions saw the bug after the first edit.

  **The fix**: a dedicated `_hmrTick` signal that `depthEntry` subscribes to alongside `_loadingSignal`. HMR bumps `_hmrTick`; navigation bumps `_loadingSignal`; the two never interfere. The category-confusion fix is structural — a navigation-loading signal is for navigation lifecycle (paired start/end counters), repurposing it for "force re-emit a downstream computed" was the original mistake.

  New `RouterInstance._hmrTick?: Signal<number>` field — optional because production builds tree-shake `_hmrSwap` (which is the only writer); `depthEntry` reads via `router._hmrTick?.()` to no-op gracefully in prod. `depthEntry`'s subscription order is `_loadingSignal()` then `_hmrTick?.()` — both subscriptions track for re-emission triggers.

  **Regression coverage**: 3 new tests in `router.loading` describe block in `router.test.ts` (`_hmrSwap does NOT leak into _loadingSignal`, `_hmrTick is a separate counter from _loadingSignal`, `multiple HMR swaps don't accumulate in _loadingSignal`). Bisect-verified: reverting `router.ts` + `components.tsx` + `types.ts` to the pre-fix state fails all 3 with the documented error messages. Restored → 546/546 router tests pass.

  **No public API change**: `_hmrTick` is `@internal` (prefixed with `_`, same convention as `_loadingSignal` / `_hmrSwap`). `RouterView`'s public behavior is unchanged. Production builds are byte-identical except for the new tree-shaken-out HMR coordinator.

- [#1049](https://github.com/pyreon/pyreon/pull/1049) [`9275a00`](https://github.com/pyreon/pyreon/commit/9275a00f72f071edfeb66584516e093b074b6986) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(router): reuse the cached FlattenedRoute meta on dynamic-route navigations

  `resolveRoute` pre-computes each route's merged `meta` once at flatten time (cached in the WeakMap-keyed route index). The static and wildcard fast paths already reuse it, but the two dynamic-route paths re-ran `mergeMeta(matched)` — a fresh object allocation plus a per-record `Object.assign` loop — on every navigation to a dynamic route (the most common case: `/posts/:id`, `/user/:id`).

  `MatchResult` now carries the cached `f.meta`, so the dynamic paths reuse it like the others. Behavior-preserving (the value is byte-identical — it's the same merge). Bisect-verified: two navigations to the same dynamic route now return the SAME `meta` object identity (`tests/meta-cache.test.ts`); pre-fix each allocated a fresh `mergeMeta` result. 522/522 existing router tests pass.

- [#1144](https://github.com/pyreon/pyreon/pull/1144) [`434b83f`](https://github.com/pyreon/pyreon/commit/434b83f202060c3a517e67e1ebf4d147369a69c8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(router): freeze `ResolvedRoute.meta` at flatten time to prevent silent cache corruption

  `resolveRoute` caches each `FlattenedRoute`'s pre-merged `meta` object once at flatten time — the static, wildcard, and dynamic fast paths all return the SAME `f.meta` object identity across every navigation that resolves through the same FlattenedRoute. This is the cache that keeps resolution O(1) (and was extended to the dynamic path in the recent `meta-cache` PR — `/posts/42` and `/posts/99` now share one meta object).

  The cache identity is what makes the design fast — but it also turns any user code that does `(props as any).meta.x = …` (the natural shape for "stash some per-navigation state here") into a permanent cache-poisoning bug. The mutation silently survives every future navigation to the same route AND every sibling navigating through the same parent chain. The footgun was not surfaced anywhere — `ResolvedRoute.meta` was typed `RouteMeta` (mutable), and the JSDoc said nothing about identity stability.

  **Fix**:

  - `Object.freeze` the cached meta in `makeFlatEntry` so mutation throws `TypeError` in strict mode (every Pyreon module file is strict).
  - Mirror the freeze in `mergeMeta` (used by the not-found-fallback path) so the contract is consistent regardless of which resolver path produced the meta.
  - Type-side: tighten `ResolvedRoute.meta` to `Readonly<RouteMeta>` + JSDoc documenting the identity-stability and per-navigation-state guidance ("attach to your own store / context — never write through `route.meta`").

  The framework never writes to `route.meta` — only reads — so the freeze is purely a user-mutation safety net. Verified by typechecking every downstream package (`@pyreon/zero`, `@pyreon/server`, `@pyreon/head`, `@pyreon/core`) — none broke under `Readonly<RouteMeta>`.

  Surfaced by an audit of all framework commits since v0.25.1 (sequential 7-agent workflow).

  Bisect-verified-with-restore: 3 new regression specs in `meta-cache.test.ts` (`meta is frozen at flatten time (cache-mutation safety)` describe block) — `Object.isFrozen(meta)`, `mutation throws TypeError`, `cache stays uncorrupted after a thrown mutation attempt`. Reverting just the two `Object.freeze` lines fails all 3 specs, and the last one (`expected 1 to be undefined`) is the load-bearing proof of real cache corruption — a write on `/posts/42`'s meta leaks onto `/posts/99`'s meta. Restoring → 555/555 green.

- [#1128](https://github.com/pyreon/pyreon/pull/1128) [`f54cec8`](https://github.com/pyreon/pyreon/commit/f54cec8f13dffb7fdeceb05021005e342bb856a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `findNotFoundFallback` now uses a pre-built prefix trie — O(URL segments) per 404 lookup instead of O(routes-in-tree) (PR-S9)

  Pre-fix `findNotFoundFallback` walked the entire route tree on every 404, re-doing path-prefix checks and chain accumulation for every record. With N notFoundComponent-bearing records, lookup was O(N) and constant-factor heavy (string ops per record). Real i18n × dynamic-route apps with deeply-nested layouts can have dozens of such records — and the walk fires per request (and per render in dev).

  **The fix**: a prefix trie of notFoundComponent records, built once at `buildRouteIndex` time and cached via `_indexCache` (WeakMap keyed on `RouteRecord[]` identity, same pattern as `staticMap`). Lookup walks the URL by segment, descending the trie in O(URL segments) and tracking the deepest layout-best and page-best entries along the way.

  **Implementation details:**

  - New `NotFoundTrieNode` with two parallel tracks per node: `layout` (record with children) and `page` (record without children — used only for layout-less synthetic-chrome fallback). Matches the layout/page distinction the old walk made.
  - Specificity tiebreaker preserved: deeper chain wins; ties go to more specific (more-segments) paths. Encoded as `depth` + `specificity` fields on each trie entry.
  - Path-prefix semantics naturally encoded by the trie structure: `/de` lives at depth 1 (segment `"de"`), so URL `/de/unknown` traverses root → "de" → no match, passing through the `/de` entry. URL `/encyclopedia` traverses root → "encyclopedia" → no match, never seeing the `/de` entry. No more substring-prefix false positives, and no more `startsWith` string comparisons per record.
  - `pathPrefixApplies` helper is gone — its responsibility moved to the trie's structural prefix semantics.
  - `findNotFoundFallback` signature gained a `trie: NotFoundTrieNode` parameter (called by `resolveRoute` after `buildRouteIndex`). The function body collapsed from 100+ lines to ~30 lines.

  **Regression coverage**: 6 new tests in `match.test.ts` under `resolveRoute — PR-S9 notFoundComponent trie` describe block, asserting the trie produces byte-identical results to the old walk across the representative shapes (deepest-prefix wins; substring-prefix doesn't false-match; 3-level nesting; empty tree → null; cache reuse). Plus 1 perf assertion (1000 lookups across a 26-record tree stay sub-100ms — generous threshold, the trie typically lands at 5-20µs/call).

  **No public API change**: the trie + caching are internal. `RouteIndex.notFoundTrie` is a new `@internal` field; no consumer references it. Behavioral contract is preserved (all 543 existing router tests pass unchanged).

- [#1145](https://github.com/pyreon/pyreon/pull/1145) [`f8fbb3b`](https://github.com/pyreon/pyreon/commit/f8fbb3b240fd8aab94900b97e9bab6be3d822b28) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(router): `captureSplat` fast path — wildcard route resolution +24%

  `captureSplat` (called for `:path*` splat routes) previously allocated
  a fresh `string[]`, pushed `decodeSafe(segment)` per part, and joined
  with `'/'`. The intermediate array + per-segment function-call
  overhead dominated wildcard match cost.

  Now builds the joined string directly via concatenation, with an
  inlined `indexOf('%')` per-segment decode check that skips
  `decodeURIComponent` on clean paths (the overwhelming majority of
  real URLs). No allocation, no per-segment function call, no array
  round-trip.

  Companion lazy `params` initialization in `matchFlattened`: starts as
  `null` and materializes on first param write, so candidates that fail
  on a static-segment mismatch don't pay the `{}` allocation cost.

  Both changes are semantic-equivalent — no public API change, no
  behavior change on URL decoding (existing `%`-encoded tests pass
  plus 4 new regression tests covering clean + encoded splat paths).
  552 → 556 router tests, all green.

  **Measured impact** (microbench, 50-route table, 7 trials × 1s, median):

  | Test                   | Before      | After       | Δ          |
  | ---------------------- | ----------- | ----------- | ---------- |
  | static `/` (fast path) | 27.5M ops/s | 27.4M ops/s | flat       |
  | dynamic 1-param        | 8.00M       | 7.95M       | flat       |
  | dynamic 2-params       | 6.04M       | 5.98M       | flat       |
  | nested 3-deep          | 5.59M       | 5.67M       | flat       |
  | **wildcard 4-segment** | **4.28M**   | **5.29M**   | **+23.6%** |

  Public bench (`scripts/bench/core/router.ts`) confirms the win
  holds across 10 / 50 / 200-route tables (+25-27% on wildcard rows;
  all other rows flat).

  Bisect-verified: reverting `captureSplat` only → wildcard drops back
  to 4.30M baseline; restoring → climbs to 5.29M. Static and dynamic
  rows unaffected in both states.

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

## 0.25.1

### Patch Changes

- [#901](https://github.com/pyreon/pyreon/pull/901) [`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bundle-size shrink across browser-shipped packages — **~7 KB gzipped saved** total. A typical Pyreon app shipping `runtime-dom + reactivity + core + router` is now **~5.7 KB lighter**.

  ## Wins (gzipped, measured at the production-define bundle level)

  | Package               | Before | After | Saved                      |
  | --------------------- | ------ | ----- | -------------------------- |
  | `@pyreon/runtime-dom` | 12,655 | 9,719 | **−2,936 B (−23%)**        |
  | `@pyreon/reactivity`  | 7,870  | 6,328 | **−1,542 B (−20%)**        |
  | `@pyreon/core`        | 4,972  | 4,191 | **−781 B (−16%)**          |
  | `@pyreon/router`      | 10,148 | 9,582 | **−566 B (−6%)**           |
  | `@pyreon/rocketstyle` | 4,390  | 3,992 | **−398 B (−9%)**           |
  | `@pyreon/styler`      | 5,624  | 5,453 | **−171 B (−3%)**           |
  | `@pyreon/server`      | 3,575  | 3,431 | **−144 B (−4%)**           |
  | `@pyreon/attrs`       | 1,017  | 915   | **−102 B (−10%)**          |
  | (8 more)              | ...    | ...   | smaller wins (1–98 B each) |

  17 packages shrunk total. Net **−7,153 B** gzipped across the published Pyreon footprint.

  ## Two complementary fixes

  **1. `check-bundle-budgets.ts` now measures the PRODUCTION-stripped size.** The script's `Bun.build` invocation was missing `define: { 'process.env.NODE_ENV': '"production"' }`. As a result, the budget measurement INCLUDED every `if (process.env.NODE_ENV !== 'production') console.warn(...)` string from `lib/` — overstating the real consumer bundle by 5–20% per package and forcing budget bumps for dev-only diagnostic growth that never reaches end users. Real consumers (Vite/Webpack/esbuild) all set this define at their build time; the measurement now matches what they actually ship.

  **2. Removed the `const __DEV__ = process.env.NODE_ENV !== 'production'` alias** from 22 files across 7 browser-shipped packages, in favor of the bare gate `if (process.env.NODE_ENV !== 'production')` at the use site. The alias pattern is recognized by `dev-guard-warnings` lint rule but is silently worse for downstream bundle size — Bun.build and several esbuild configurations don't propagate the const-folded value through the alias even when the production define is set. The bare gate folds reliably at the use site because the bundler replaces the expression with a literal `false` directly. This is the bundler-agnostic library convention used by React, Vue, Preact, Solid.

  Pure internal optimization — no API change, no behavior change. DEV mode behavior unchanged (warnings still fire identically in development). The migration is locked in by `pyreon/no-process-dev-gate` lint rule and the regenerated `scripts/bundle-budgets.json` floor.

  ## QA
  - All 1,378 compiler tests + 680 runtime-dom tests + 521 router tests + 168 server tests + 998 zero tests pass (storage test failures are pre-existing on main, unrelated to this PR)
  - Whole-repo `bun run lint` + `typecheck` clean
  - `gen-docs --check` clean
  - `bench:fair` (real-Chromium across 8 frameworks): Pyreon at top of tied cluster on 4 of 7 tests (create-1k, replace-all, partial-update, create-10k), tied in cluster on the other 3 — no regression
  - One pre-existing test (`dev-gate-treeshake.test.ts non-Vite consumer runtime correctness`) updated to reflect the new bare-gate contract: esbuild's `platform: 'browser'` default replacement (`process.env.NODE_ENV = "development"`) folds the bare gate AND the minifier strips the warn body — strictly better than the old `__DEV__` alias pattern the test was guarding

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf), [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/reactivity@0.25.1
  - @pyreon/core@0.25.1
  - @pyreon/runtime-dom@0.25.1

## 0.25.0

### Patch Changes

- [#883](https://github.com/pyreon/pyreon/pull/883) [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Singleton sentinel default-on across every `@pyreon/*` package with module-level state (PR A of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  Each package's `src/index.ts` now calls `registerSingleton('@pyreon/<name>', <version>, import.meta.url)` at module load. The first registration records a marker on `globalThis`; a second registration with a DIFFERENT normalized location triggers detection. Default mode throws an actionable Error naming both file paths and three concrete fixes (Vite `resolve.dedupe`, `npm ls`, `bun ls`). `PYREON_SINGLE_INSTANCE=warn` demotes to `console.error`; `PYREON_SINGLE_INSTANCE=silent` opts out entirely (browser extensions, micro-frontends, nested SSR via `rocketstyle-collapse`).

  **HMR-aware.** Vite re-evaluates modules with the SAME path but possibly different query params (`?v=12345`, `?t=12345`, `?import`). The sentinel normalizes the location (strips query string) before comparing — same normalized location → HMR re-eval → silently allowed; different location → genuine dual-instance → throws.

  **Per-package detection.** The earlier prototype put the sentinel only in `@pyreon/reactivity` — insufficient because `@pyreon/core` (and every other package) has its own module-level state that can be silently corrupted under dual-load. The full plan requires per-package registration, which this PR ships.

  **Zero behavior change in correct setups.** Apps that already have a single instance of each `@pyreon/*` package (the overwhelmingly common case) see no runtime change. Apps with silently-tolerated duplicates today (sub-dep version mismatch, custom bundler config) will see their app throw at startup after upgrading with an error message naming the fix. `PYREON_SINGLE_INSTANCE=warn` is the immediate mitigation for any consumer surprised by the change.

  **Test coverage.** Contract tests at `packages/core/reactivity/src/tests/singleton-sentinel.test.ts` (57 specs) exercise the sentinel directly with synthetic `file://` URLs: default-mode throw + actionable error message, HMR re-eval allowance, `PYREON_SINGLE_INSTANCE=warn` / `=silent` escape hatches, per-package coverage across all 24 registered packages, and cross-package isolation. Bisect-verified — neutralizing the throw branch fails 49 positive-case tests; restored passes all 57. The synthetic-URL approach replaces the heavier filesystem dual-load reproducer (it's the sentinel's normalized-string comparison that matters, not Node's ESM loader behaviour).

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`cddc592`](https://github.com/pyreon/pyreon/commit/cddc5926f2f23d1b600d01f60fa4e72513d2b6fe), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/reactivity@0.25.0
  - @pyreon/core@0.25.0
  - @pyreon/runtime-dom@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/reactivity@0.24.6
  - @pyreon/runtime-dom@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/reactivity@0.24.5
  - @pyreon/runtime-dom@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/runtime-dom@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/runtime-dom@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/reactivity@0.24.2
  - @pyreon/runtime-dom@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/runtime-dom@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`c41aa1a`](https://github.com/pyreon/pyreon/commit/c41aa1ae90efe00d82c97f623a02ed17acb2427c), [`bc65b82`](https://github.com/pyreon/pyreon/commit/bc65b825505016e4433b50cd1276c9982ef10b8a), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd), [`84cd28f`](https://github.com/pyreon/pyreon/commit/84cd28feba1899d70696e9a292bb078601558e8f), [`49cc686`](https://github.com/pyreon/pyreon/commit/49cc6869c42e3d3a7ef9e6568f7aade0be23edc0), [`73a6949`](https://github.com/pyreon/pyreon/commit/73a694940a0121508dee84b8a88812753e26fb10)]:
  - @pyreon/core@0.24.0
  - @pyreon/runtime-dom@0.24.0
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/runtime-dom@0.23.0
  - @pyreon/reactivity@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/runtime-dom@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/runtime-dom@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7), [`9aa21a0`](https://github.com/pyreon/pyreon/commit/9aa21a0ae858c9ca88744f4c0d3a730a5d35a29f)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/runtime-dom@0.20.0
  - @pyreon/core@0.20.0

## 0.19.0

### Patch Changes

- [#612](https://github.com/pyreon/pyreon/pull/612) [`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security / memory-leak / correctness hardening sweep across core, fundamentals, and zero. 12 source-grounded defects fixed; every fix has a bisect-verified regression test (revert → fail → restore → pass).

  **Security (prototype pollution / XSS / DoS)**

  - `@pyreon/reactivity` `reconcile()` + `createStore` set trap — a documented "apply an untrusted API response into a store" path (`reconcile(JSON.parse(body), store)`) had no `__proto__`/`constructor`/`prototype` guard. Added on both the write and stale-key-removal passes + defense-in-depth in the proxy set trap.
  - `@pyreon/i18n` `addMessages` — `nestFlatKeys` (dotted-key expansion) ran BEFORE `deepMerge`, so deepMerge's own pollution filter never saw the dotted form; `__proto__.x` walked into `Object.prototype` and wrote onto it. Message JSON is routinely CDN/community-sourced. Guarded.
  - `@pyreon/document` HTML renderer — `language` was interpolated raw into `<html lang="…">` and `styleStr` emitted string values raw into `style="…"`; a CMS/author-supplied value containing `"><script>` broke out → stored XSS. `lang` is now charset-restricted + escaped; style values route through the renderer's existing `sanitizeCss`.
  - `@pyreon/zero` rate-limit — `MAX_STORE_SIZE` was a declared-but-unenforced constant; the cleanup only evicted EXPIRED entries, so a flood of unique keys within one window (spoofable `X-Forwarded-For`) grew the Map unbounded — an unauthenticated memory-exhaustion DoS. Added a hard cap with oldest-first eviction (mirrors the ISR cache's proven `set()`).
  - `@pyreon/zero` ISR — the cache stored ANY response and replayed it as a 200 for the whole revalidate window: a transient 5xx/3xx became a self-inflicted outage, and a `Set-Cookie` response was replayed cross-user. Now only 2xx, cookie-free responses are cached; everything else passes through verbatim with its original status (`x-isr-cache: BYPASS`).
  - `@pyreon/server` `prerender` + `@pyreon/zero` SSG plugin (3 sites) — the path-traversal guard used a bare `startsWith(resolve(outDir))` (string-prefix, not path containment): a `getStaticPaths` slug resolving to the SIBLING `dist-evil/` passed and wrote outside the output root. Now separator-terminated containment (`isInsideDist`).
  - `@pyreon/zero` API-route matcher — dangerous param names from the route pattern guarded (defense-in-depth; consistent with the reconcile / i18n guards).

  **Memory leaks**

  - `@pyreon/reactivity` `signal._d` — direct-updater disposal nulled an array slot but never compacted, so a long-lived signal (theme/locale/auth, or signals read in `<For>` rows) bound by churning components accumulated one permanent dead slot per ever-mounted binding — an app-lifetime leak that ALSO degraded the signal-write hot path (`notifyDirect` iterated O(total-ever), not O(live)). Switched to a `Set` (same as `_s`): O(1) disposal, O(live) iteration, bounded growth. Proven structurally — `_d.size` stays 0 after 10 000 register/dispose cycles.
  - `@pyreon/dnd` `useSortable` — `itemRef` pushed every pdnd registration onto a shared array and the unmount (`ref(null)`) branch was a no-op, so a churning `<For>` sortable (todo list / kanban — the documented usage) leaked every removed item's draggable/dropTarget registration until the whole sortable unmounted. Now per-key disposal on unmount and re-register.
  - `@pyreon/zero` ISR — a hung revalidation handler pinned its key in the in-flight set forever (`finally` never ran), so the entry could never recover from stale. Background revalidation is now timeout-bounded (`ISRConfig.revalidateTimeoutMs`, default 30 s).

  **Correctness / silent-failure**

  - `@pyreon/router` `stringifyLoaderData` — the cycle detector used an all-seen `WeakSet` that was never pruned, so a shared (DAG) reference — extremely common, e.g. `{ author: user, lastEditor: user }` from an ORM — falsely threw "circular reference" and 500'd the SSR response. Replaced with true ancestor-path detection (the original code's own comment anticipated exactly this remedy). **Behaviour change (bug fix, strictly more permissive):** payloads that previously 500'd now serialize; real cycles still throw.
  - `@pyreon/server` `processTemplate` — used `String.prototype.replace` with string replacements, so rendered HTML containing literal `$&` / `$$` / `` $` `` / `$'` (prices, code, math) was corrupted by regex-pattern substitution. Switched to function replacements.
  - `@pyreon/i18n` `interpolate` — a serialization failure (circular value, throwing `toString`) was swallowed silently, rendering `{{key}}` to end users with no signal. Now dev-warns (fallback behaviour unchanged).
  - `@pyreon/query` `useSSE` — the reactive effect unconditionally reset `intentionalClose = false`, so an explicit `close()` was silently overridden by any later reactive `url`/`enabled` change. Now respects `intentionalClose` (mirrors `useSubscription`); `reconnect()` is the explicit resume.

  **Disclosures (honest scope)**

  - **An attempted SWR-swallow fix (surface the empty `.catch` via `__DEV__` warn + `_onError`) was REVERTED from this PR.** Probing empirically proved `revalidateSwrLoaders` is invoked **0 times** even by the canonical `staleWhileRevalidate` nav pattern: `resolveRoute` returns fresh `RouteRecord` objects per resolution, so `runLoaders`' `r.staleWhileRevalidate && router._loaderData.has(r)` gate is never true across navigations — the SWR branch is **dead code**, and the existing "revalidates in background" test's count actually comes from the blocking path running twice. Adding error-surfacing to provably-unreachable code is not hardening (and it dropped router coverage). **The real bug — `staleWhileRevalidate` is effectively non-functional for the nav-away/back case (record-identity-keyed gate)** — is a distinct, significant finding whose correct fix (key the gate by a stable path/loaderKey) is a non-trivial router behaviour change deserving its own focused, aligned PR. Documented in `router/src/tests/loader.test.ts` as a flagged follow-up; deliberately not bundled here (scope/risk).
  - One audit finding (`decodeKeyFromMarker`) was investigated and **dropped as a false positive** — `%2D` never appears in `encodeURIComponent` output, so the manual substitution is uniquely reversible.
  - Z5 (API-route param guard) is defense-in-depth: a string param value assigned to `__proto__` is a silent JS no-op (not exploitable); the guard prevents the real own-prop shadow for `constructor`/`prototype` and matches the repo-wide convention.

  Validation: lint 0 errors; typecheck clean (8 touched packages); gen-docs in sync; audit-types `--all --strict` 0 HIGH; bundle-budgets 54/54 within budget. Per-package suites all green (reactivity 294, router 520, server 78, i18n 155, document 269, dnd 111, query 151, zero 884).

- [#615](https://github.com/pyreon/pyreon/pull/615) [`8e4b607`](https://github.com/pyreon/pyreon/commit/8e4b607b01c6399153bd504f1411f213db987a9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: reconcile manifest doc-metadata with source

  `useTransition()` / `useMiddlewareData()` manifest entries documented the
  wrong shape (`{ isTransitioning }` / `<T>(): T`); source returns reactive
  accessors (`() => boolean`, `() => Record<string, unknown>`). The mcp
  `get_pattern` summary said "Eight foundational patterns" — actually 16.
  Manifest-only / regenerated-api-reference; no runtime behavior change.

- [#597](https://github.com/pyreon/pyreon/pull/597) [`7150368`](https://github.com/pyreon/pyreon/commit/7150368f85daa783e55f05541d0c45356c13b00d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `RouterLink` viewport-prefetch polish + prefetch discoverability docs.

  **Code — `prefetch="viewport"` refinements** (`components.tsx`):

  - IntersectionObserver now uses `rootMargin: '200px'` (was the implicit 0px). The prefetch starts _before_ the link is fully on screen, so a fast scroll-then-click typically lands on already-resolved loader data instead of waiting. Matches the margin instant.page / Astro use.
  - The prefetch is scheduled via `requestIdleCallback` (falls back to `setTimeout(1)` on Safari < 16.4 / jsdom) instead of running synchronously inside the observer callback — so it never contends with the scroll the user is actively performing. The observer disconnects _synchronously_ on first intersection before the idle slice is queued, so scroll jitter can't double-schedule.

  No behaviour change for `"intent"` (the default), `"hover"`, or `"none"`.

  **Docs — closed a discoverability gap.** `docs/docs/router.md` previously:

  - Omitted `'intent'` from the `prefetch` type entirely
  - Documented the default as `"hover"` — the actual default is `'intent'` (hover **and** keyboard focus)

  So readers couldn't discover that prefetch is on by default, and keyboard / screen-reader users' coverage (focus-triggered prefetch) was invisible. The Prefetch Strategies section is rewritten: corrected type + default, a strategy table, the accessibility rationale for why `"intent"` is the default, and a note on the viewport polish + dedup/eviction bound. CLAUDE.md's router prefetch line updated to match.

  Bisect-verified: reverted the `components.tsx` polish to the pre-fix shape → the new regression test `viewport prefetch uses 200px rootMargin + idle scheduling` failed at `expect(capturedRootMargin).toBe('200px')`; restored → all 3 viewport-prefetch tests pass. Full `@pyreon/router` suite: 519 tests pass (518 prior + 1 new).

- [#617](https://github.com/pyreon/pyreon/pull/617) [`2ee82eb`](https://github.com/pyreon/pyreon/commit/2ee82eb340c515c16aaa7a652ffc5b0c97b59ed6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: `staleWhileRevalidate` route loaders now actually work for the realistic navigate-away-and-back case.

  **The bug.** `commitNavigation` pruned `router._loaderData` on every navigation — deleting any entry whose `RouteRecord` was not in the _new_ matched chain. Navigating away from a `staleWhileRevalidate` route therefore deleted its loader data, so on return `runLoaders`' `r.staleWhileRevalidate && router._loaderData.has(r)` gate was always false and the route went through the **blocking** loader path every time. `revalidateSwrLoaders` never ran; SWR was effectively a no-op (it only worked if you re-navigated to the route _without_ navigating away first — never the real-world pattern).

  **The fix.** The prune now skips `staleWhileRevalidate` records (`!to.matched.includes(record) && !record.staleWhileRevalidate`), so their last-loaded data survives navigating away — which is exactly SWR's contract: on return, serve the stale value immediately and revalidate in the background. Retained data is bounded by the number of SWR route _records_ (a developer-declared set; param routes share one record); per-key freshness/LRU is still handled by `_loaderCache`.

  **Behaviour change (bug fix, not breaking).** Returning to a `staleWhileRevalidate` route now resolves the navigation instantly with stale data + a background revalidation, instead of blocking on a fresh fetch — i.e. the documented behaviour, which previously never happened. No app could have depended on SWR being broken.

  **Note (corrects a prior disclosure).** PR [#612](https://github.com/pyreon/pyreon/issues/612) hypothesised the cause was `resolveRoute` returning fresh `RouteRecord` objects (identity-keyed gate never matching). That was **wrong** — record identity is stable. An instrumented probe pinned the true cause to the `commitNavigation` prune (SWR fires for `/data → /data`, but not `/data → / → /data`).

  **Verification.** The pre-existing `staleWhileRevalidate` test was strengthened into a load-bearing regression guard: the revalidation (2nd) loader call now takes a real ~40 ms delay, and the test asserts that immediately after the return navigation the served data is still the STALE `data-v1` (SWR returned without blocking) — pre-fix that navigation went through the blocking path and the data was already `data-v2`. Bisect-verified (revert the prune-skip → the stale-window assertion fails with `expected 'data-v2' to be 'data-v1'`, and the nav even takes ~45 ms because it blocked on the 40 ms loader; restore → 520/520 router tests pass). `bun run coverage` exits 0 with `@pyreon/router` at 91.19 % (the strengthened test now exercises the real `revalidateSwrLoaders` path).

- [#621](https://github.com/pyreon/pyreon/pull/621) [`4f410b6`](https://github.com/pyreon/pyreon/commit/4f410b6403ce1c033f049aa6cd2700f64193b2d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: a failing `staleWhileRevalidate` background revalidation no longer fails silently.

  `revalidateSwrLoaders`' rejection handler was an empty `.catch(() => {})`. A persistently-failing background revalidation loader (auth expiry, API outage, a bug thrown in the loader) therefore produced **zero signal** — the developer saw permanently-stale data with nothing pointing at the cause: exactly the silent-failure anti-pattern the project's own `anti-patterns.md` forbids ("Silent plugin/init error swallowing — always log in `__DEV__` and call the user `onError`").

  Now the rejection is surfaced like every other loader error: a `__DEV__` `console.warn` plus the user-supplied `router.onError(err, route)` hook. It does **not** act on the return value — the navigation already settled on stale data and must not be cancelled/redirected, and a failed revalidation must not clobber the still-valid stale value.

  **Context (why this wasn't fixed before).** This `.catch` was unreachable dead code until [#617](https://github.com/pyreon/pyreon/issues/617): the `commitNavigation` prune deleted SWR loader data on every nav-away, so `revalidateSwrLoaders` never ran for the realistic nav-away/back case. An earlier attempt to surface this error (in [#612](https://github.com/pyreon/pyreon/issues/612)) was correctly **reverted** at the time precisely because the path was dead — adding error-surfacing to unreachable code is not hardening, and it couldn't be tested. [#617](https://github.com/pyreon/pyreon/issues/617) made the SWR path live; this PR is the now-worthwhile, now-**testable** completion.

  **Verification.** New load-bearing regression test: `/data → / → /data` with the revalidation (2nd) loader call rejecting after a real 40 ms delay. Asserts the error reaches `onError` exactly once, the navigation is **not** cancelled (`currentRoute().path === '/data'`), and the stale value is retained (not clobbered by the failed revalidation). Bisect-verified: reverting the `.catch` to the empty body fails the test with `expected "vi.fn()" to be called 1 times, but got 0 times`; restored → 521/521 router tests pass. `bun run coverage` exit 0 (`@pyreon/router` 91.21 %); lint + typecheck clean.

- [#596](https://github.com/pyreon/pyreon/pull/596) [`e8e95bc`](https://github.com/pyreon/pyreon/commit/e8e95bc2d6785d397f4b8f85039ce76c2a7f6cea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component-level HMR for zero/router apps — editing a route/page component now updates the DOM in place without a manual refresh, preserving module-scope signal state.

  Previously `@pyreon/vite-plugin`'s `injectHmr` emitted a bare `import.meta.hot.accept()` (no callback): Vite re-evaluated the edited module but nothing re-rendered the mounted tree, and the self-accept suppressed Vite's full-reload fallback — so every component/JSX edit produced a silently-stale UI until a manual browser refresh.

  Now the accept callback hands the fresh module to `globalThis.__pyreon_hmr_swap__` (registered by `@pyreon/router` in a dev browser, zero import coupling). The coordinator finds every active matched lazy route whose `_hmrId` matches (emitted by `@pyreon/zero`'s fs-router as `lazy(() => import(…), { hmrId })`), swaps the component, and bumps the loading signal so `RouterView` re-renders only that subtree in place — no page reload, so module-scope signals keep their values via the existing `__pyreon_hmr_registry__`. Edits outside the active route tree (nested components, unrelated routes, signal-only modules) or apps without the coordinator fall back to `import.meta.hot.invalidate()` → an automatic full reload (still no manual refresh). Production is unaffected (dev+browser gated).

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/core@0.19.0
  - @pyreon/runtime-dom@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/runtime-dom@0.18.0
  - @pyreon/core@0.18.0
  - @pyreon/reactivity@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/runtime-dom@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Minor Changes

- [#554](https://github.com/pyreon/pyreon/pull/554) [`321bac0`](https://github.com/pyreon/pyreon/commit/321bac062b68cabf66357f0362385384a96b5692) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Auto-wrap layout-less `_404.tsx` in default chrome. Apps that ship a page-level `notFoundComponent` (e.g. `_404.tsx` at the route root without a wrapping `_layout.tsx`) used to render the not-found component bare — the documented "no chrome" limitation in CLAUDE.md. `findNotFoundFallback` now runs a two-pass walk: first the original layout-with-`notFoundComponent` pass (precedence preserved), then a fallback for page records with `notFoundComponent`. When the page-record pass fires, the resolver synthesizes a chain `[DefaultChromeLayout, syntheticLeaf]`. `DefaultChromeLayout` is a new built-in component rendering `<main data-pyreon-default-chrome><RouterView /></main>` — semantic-HTML landmark for accessibility / SEO + a `data-pyreon-default-chrome` attribute for users to target via CSS if they want to customize. No prescribed visual design. Graceful degradation: if `components.tsx` isn't imported (unit-test isolation), the setter doesn't fire and the fallback returns null, falling back to the standalone-render path. Bisect-verified across 4 layout-less specs in `match.test.ts`.

- [#555](https://github.com/pyreon/pyreon/pull/555) [`f82584b`](https://github.com/pyreon/pyreon/commit/f82584b3dfb1362d376065354d023647fdbdfa02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `router.preload(path, request?, options?)` gains an optional third `options` argument with `skipLoaders: true` — bypasses the loader-running step while keeping lazy-component resolution intact (so the synthetic chain still renders cleanly). The SSG plugin's `__renderNotFound` now passes `{ isNotFound: true }` through `renderPath` → `router.preload(probePath, undefined, { skipLoaders: true })`, so auth-touching parent-layout loaders (`fetchUser`, session reads, private APIs) no longer fire during static 404 generation. Closes the documented "Loaders on parent layouts run during 404 render" limitation. Runtime SSR intentionally still runs loaders for 404 — analytics / audit-logging hooks that fire per-request should keep firing even when the request resolves to a not-found. Bisect-verified at the unit layer (4 new specs in `router.preload — PR C — skipLoaders`). Back-compat: the new arg is positional and optional, so 2-arg callers (`router.preload(path, request)`) continue to work unchanged.

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8)]:
  - @pyreon/core@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/runtime-dom@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`c97783a`](https://github.com/pyreon/pyreon/commit/c97783a85b6f7ffc5d25ad16fd280c92808b5ea6), [`12dbf14`](https://github.com/pyreon/pyreon/commit/12dbf14c92ea3e107c89039a269181a500cb60d4)]:
  - @pyreon/runtime-dom@0.14.0
  - @pyreon/core@0.14.0
  - @pyreon/reactivity@0.14.0

## 0.13.0

### Patch Changes

- [#262](https://github.com/pyreon/pyreon/pull/262) [`ec30b4e`](https://github.com/pyreon/pyreon/commit/ec30b4e2188fb493fdde77a77f521abe000beae0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - QA audit fixes (5 HIGH + 2 MEDIUM):

  - **router**: `useBlocker` uses shared ref-counted `beforeunload` listener instead of per-blocker — prevents listener accumulation across multiple blockers
  - **router**: `destroy()` clears `_activeRouter` global ref and releases remaining blocker listeners — prevents stale router surviving in SSR/re-creation
  - **query/useSubscription**: close WebSocket BEFORE nulling handlers — prevents race where queued message fires null handler
  - **query/useSubscription**: respect `intentionalClose` when reactive deps change — user's explicit `close()` no longer gets overridden by signal change
  - **store**: plugin errors now logged with `__DEV__` console.warn instead of silently swallowed
  - **storage/IndexedDB**: initialization errors (corrupted DB, quota exceeded) now call `onError` callback and log in dev mode instead of silently falling back to default

- [#258](https://github.com/pyreon/pyreon/pull/258) [`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Performance rearchitecture: reactive theme/mode/dimension switching via computed (not effect).

  - **styler**: `DynamicStyled` uses one `computed()` per component (not `effect()`) to track theme + mode + dimension signals. The resolve itself runs `runUntracked()` to prevent exponential cascade. String-equality memoization eliminates redundant DOM updates. Per-definition WeakMap cache (Tier 2) skips resolve entirely for repeated identical inputs.
  - **styler**: `ThemeContext` is a `createReactiveContext<Theme>`. `useThemeAccessor()` returns the raw accessor for tracking inside computeds.
  - **ui-core**: `PyreonUI` nested `inversed` prop inherits parent mode reactively — inner section automatically flips when outer mode changes.
  - **unistyle**: `styles()` uses key→index lookup (Tier 1) — 257 descriptor iterations reduced to ~10-20 per call.
  - **rocketstyle**: passes `$rocketstyle`/`$rocketstate` as function accessors tracked by the styled computed.
  - **router**: `RouterLink` guards non-string `props.to` in activeClass (fixes SSR crash with `styled(RouterLink)`).
  - **core**: `popContext()` is a silent no-op on empty stack.

  Expected impact: 2+ GB memory → < 100 MB, 20s render → < 2s for 150-component pages.

- Updated dependencies [[`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/core@0.13.0
  - @pyreon/reactivity@0.13.0
  - @pyreon/runtime-dom@0.13.0

## 0.12.15

### Patch Changes

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(router): don't clobber nav `_abortController` from prefetch/preload; bound scroll-position cache

  Two router issues found during QA:

  1. **Prefetch/preload destroyed navigation abort capability.**
     `prefetchLoaderData` (called from `<Link>` hover) and `router.preload()`
     both assigned `router._abortController = new AbortController()`,
     overwriting the controller owned by an in-flight navigation. The
     navigation's `signal` became orphaned — subsequent calls to
     `router._abortController?.abort()` cancelled the prefetch instead of
     the actual navigation. Fixed: both operations now use a LOCAL
     `AbortController`; only real navigations touch the shared field.

  2. **`ScrollManager._positions` was unbounded.** Saved scroll position
     per distinct URL path, so SPAs with parametrised routes
     (`/user/:id`) or query-string variations accumulated entries
     forever. Added a 100-entry LRU cap — covers typical back-navigation
     depth; beyond that, scroll restoration is a nice-to-have not a
     correctness requirement.

- Updated dependencies [[`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa)]:
  - @pyreon/runtime-dom@0.12.15
  - @pyreon/core@0.12.15
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- [#242](https://github.com/pyreon/pyreon/pull/242) [`95e7e00`](https://github.com/pyreon/pyreon/commit/95e7e00bd3e3b3926bd8348cf91f88494605ccc6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router anti-pattern cleanup + lint rule precision

  `@pyreon/router`:

  - `ScrollManager.save()` / `_applyResult()`: added `typeof window === 'undefined'`
    early-return guards so the SSR-safety contract is explicit at the method
    entry instead of relying on callers to pre-check.
  - `useBlocker`: replaced bare `if (beforeUnloadHandler)` guards with
    `if (_isBrowser && beforeUnloadHandler)` — same runtime behaviour (the
    handler is non-null only when `_isBrowser` is true), but links the check
    back to the typeof-derived const so `no-window-in-ssr` can prove the
    body is browser-safe.
  - `destroy()`: same pattern for `_popstateHandler` / `_hashchangeHandler`.
  - Error prefix normalised: `[pyreon-router]` → `[Pyreon]` (matches the
    `no-error-without-prefix` rule + the rest of the framework).

  `@pyreon/lint` — `no-window-in-ssr`:

  - Parameter-shadowing: identifiers like `location`/`history`/`navigator`
    that are FUNCTION PARAMETERS (or destructured parameter patterns) no
    longer false-positive as browser-global references. E.g. `router.push`
    takes a `location` parameter — inside its body, every `location`
    references the parameter, not `window.location`.
  - Typeof-derived `&&` chains in const bindings: `const useVT = _isBrowser
    && meta && typeof document.startViewTransition === 'function'` now
    registers `useVT` as typeof-bound, so `if (useVT) { document.X }` is
    recognised as guarded.

  `@pyreon/lint` — `no-imperative-navigate-in-render`:

  - Full rewrite of the safe-context detection. Previously only recognised
    `onMount`/`effect`/`onUnmount` call callbacks as safe — this false-fired
    on `router.push()` inside any locally-declared event handler
    (`const handleClick = (e) => router.push(...)`). Now tracks a
    `nestedFnDepth` counter across ALL nested functions inside a component
    body, so any nested ArrowFn/FunctionExpression is treated as deferred
    execution. Fires only on direct-in-render-body imperative navigation —
    which is the actual bug the rule is designed to catch.

  `@pyreon/lint` — `no-dom-in-setup`:

  - Extended safe-context set: now includes `onUnmount`, `onCleanup`,
    `renderEffect`, and `requestAnimationFrame`. `document.querySelector`
    inside a `requestAnimationFrame` callback is guaranteed to run in a
    browser frame post-setup, so it doesn't warrant the setup-phase warning.

  9 new bisect-verified regression tests for the three rule precision
  improvements.

- Updated dependencies []:
  - @pyreon/core@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/runtime-dom@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/reactivity@0.12.13
  - @pyreon/runtime-dom@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/reactivity@0.12.12
  - @pyreon/runtime-dom@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/reactivity@0.12.11
  - @pyreon/runtime-dom@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.2
  - @pyreon/core@0.7.2
  - @pyreon/runtime-dom@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.1
  - @pyreon/core@0.7.1
  - @pyreon/runtime-dom@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.0
  - @pyreon/core@0.7.0
  - @pyreon/runtime-dom@0.7.0

## 0.6.0

### Patch Changes

- feat(core): add `provide()` helper, widen `ComponentFn` return to `VNodeChild`, add `ExtractProps` and `HigherOrderComponent` utility types

  Migrate router, head, preact-compat to use `provide()` instead of manual `pushContext`/`popContext`

- Updated dependencies []:
  - @pyreon/core@0.6.0
  - @pyreon/runtime-dom@0.6.0
  - @pyreon/reactivity@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.5.7
  - @pyreon/core@0.5.7
  - @pyreon/runtime-dom@0.5.7

## 0.5.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.6
  - @pyreon/runtime-dom@0.5.6
  - @pyreon/reactivity@0.5.6

## 0.5.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.4
  - @pyreon/reactivity@0.5.4
  - @pyreon/runtime-dom@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.3
  - @pyreon/reactivity@0.5.3
  - @pyreon/runtime-dom@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.2
  - @pyreon/reactivity@0.5.2
  - @pyreon/runtime-dom@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.1
  - @pyreon/reactivity@0.5.1
  - @pyreon/runtime-dom@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.0
  - @pyreon/runtime-dom@0.5.0
  - @pyreon/reactivity@0.5.0

## 0.4.0

### Minor Changes

- ### @pyreon/router
  - `go(n)` and `forward()` for history navigation
  - Named `replace()` — navigate by route name
  - Optional params (`:id?`) with compile-time type inference
  - `isReady()` promise for initial navigation
  - `onBeforeRouteLeave` / `onBeforeRouteUpdate` in-component guard composables
  - Route aliases — render same component from multiple paths
  - Base path support for sub-path deployments
  - Navigation blockers (`useBlocker`)
  - Relative navigation from current route
  - Trailing slash normalization (strip/add/ignore)
  - Typed search params (`useSearchParams`)
  - Stale-while-revalidate loaders

  ### @pyreon/head
  - Cached resolve with dirty flag (30M+ ops/sec cached path)
  - Single-pass HTML escaping (regex + lookup table)
  - DOM element tracking via Map (avoids querySelectorAll per sync)
  - 7-9.5x faster SSR serialization than Unhead (Vue/Nuxt)

  ### @pyreon/server
  - Pre-compiled template splits at handler creation (17x faster on real templates)
  - Pre-built client entry tag avoids per-request string construction
  - `buildScriptsFast` skips array allocation
  - Template validation moved to `createHandler` time
  - New exports: `compileTemplate`, `processCompiledTemplate`, `CompiledTemplate`

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.4.0
  - @pyreon/core@0.4.0
  - @pyreon/runtime-dom@0.4.0

## 0.3.1

### Patch Changes

- Router performance: flattened route matching with first-segment dispatch index (39% faster at 200 routes). Core type fixes: export `ReadonlySignal<T>` from reactivity, widen `h()` component overloads to support optional children and generic components, add minimal `process` type declaration so consumers don't need `@types/node`.

- Updated dependencies []:
  - @pyreon/reactivity@0.3.1
  - @pyreon/core@0.3.1
  - @pyreon/runtime-dom@0.3.1

## 0.3.0

### Minor Changes

- ### Performance
  - **2x faster signal creation** — removed `Object.defineProperty` that forced V8 dictionary mode
  - **Event delegation** — `el.__ev_click` instead of `addEventListener` for compiled templates
  - **`_bindText`** — direct signal→TextNode subscription with zero effect overhead
  - **`_bindDirect`** — single-signal attribute bindings bypass effect tracking entirely
  - **`signal.direct()`** — flat-array updater registration for compiler-emitted DOM bindings
  - **Batch Set pooling** — snapshot-free subscriber notification eliminates array allocations
  - **`createSelector` snapshot-free** — O(1) selection without copying subscriber maps
  - **`renderEffect` fast path** — lighter than full `effect()` for DOM bindings
  - **SSR `renderToString` micro-optimizations** — sequential loops, `for...in`, `escapeHtml` fast path
  - **Hydration optimizations** — reduced overhead during island hydration
  - **Nested `_tpl` support** — compiler emits nested `cloneNode(true)` templates

  ### Features
  - **True React compatibility** — `useState`, `useEffect`, `useMemo` with re-render model matching React semantics
  - **True Preact compatibility** — hooks with re-render model matching Preact semantics
  - **True Vue compatibility** — `ref`, `reactive`, `watch`, `computed` with re-render model matching Vue semantics
  - **True SolidJS compatibility** — signals with re-render model matching Solid semantics, children helper fixes

  ### Benchmark Results (Chromium)

  Pyreon (compiled) is fastest framework on 6 of 7 tests:

  - Create 1,000 rows: 9ms (1.00x) vs Solid 10ms, Vue 11ms, React 33ms
  - Replace all rows: 10ms (1.00x) vs Solid 10ms, Vue 11ms, React 31ms
  - Partial update: 5ms (1.00x) vs Solid 6ms, Vue 7ms, React 6ms
  - Select row: 5ms (1.00x) — tied with all signal frameworks
  - Create 10,000 rows: 103ms (1.00x) vs Solid 122ms, Vue 136ms, React 540ms

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.3.0
  - @pyreon/core@0.3.0
  - @pyreon/runtime-dom@0.3.0

## 0.2.1

### Patch Changes

- Release 0.2.1

  - feat(vite-plugin): add `compat` option for zero-change framework migration
  - fix: resolve `workspace:^` dependencies correctly during publish
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

- Updated dependencies []:
  - @pyreon/reactivity@0.2.1
  - @pyreon/core@0.2.1
  - @pyreon/runtime-dom@0.2.1

## 0.2.0

### Minor Changes

- Release 0.2.0
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option for Vite 8
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.2.0
  - @pyreon/core@0.2.0
  - @pyreon/runtime-dom@0.2.0

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

- Updated dependencies []:
  - @pyreon/reactivity@0.1.2
  - @pyreon/core@0.1.2
  - @pyreon/runtime-dom@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.1.1
  - @pyreon/core@0.1.1
  - @pyreon/runtime-dom@0.1.1
