# @pyreon/compiler

## 0.64.0

No changes in this release.

## 0.63.0

### Minor Changes

- [#5871](https://github.com/pyreon/pyreon/pull/5871) [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The rows of a keyed `.map()` that the server has sent stay in the page at hydration, with what a visitor typed into them, the focus and the listeners ([#5533](https://github.com/pyreon/pyreon/issues/5533)). Until now the browser built such a list again.

  Each row is found by its key. When the browser has the rows in another order, a new row or one less, only a new row is built. `<For>` follows the same rule now: when one row differs, the other rows stay and keep their input and focus. Before, the whole list was replaced. In a browser without `moveBefore`, a row that moves to another place loses the focus, as in every keyed list; its text stays.

  For this the server writes the keys of `{items().map((item) => <li key={item.id}>…</li>)}` into the HTML, as it does for a `<For>`. Everybody who gets the page can read them, so use an id and nothing private. The expression in `key` runs on the server now, too. A list with a key that is neither a string nor a number, or with a row without a key, is written without keys and built in the browser, as before.

  Upgrade: none for an app. A test that compares the exact HTML of such a list sees two more comments around its rows.

### Patch Changes

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. Until now it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. An address that only such a layout had goes to another route now that matches it, for example `[page].tsx`, or the `index.tsx` of another route group. In development the console names the missing file once.

  The not-found page of a folder that has only a `_layout.tsx` and a `_404.tsx` stands in that layout now, as in any other folder.

  A route table you write by hand works as before: a record with a `component` and `children` is a page at its own address. New is `layout: true` on a record, which says that the component is only the frame of its children.

  `createServer({ notFoundComponent })`, for an app without a `_404.tsx`, asks the router which addresses are pages. It answered 404 for a page below a layout, such as `docs/start.tsx`, and at an address without its optional parameter.

  The dashboard template of `create-zero` sends `/app` to its overview.

  Upgrade: manual — a folder with a layout needs an `index.tsx` for its own address; an empty one is enough. In a route table by hand nothing changes.

- [#5885](https://github.com/pyreon/pyreon/pull/5885) [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page whose name has an accent, a space or a sign answers every way to write its address, on the server, after a reload and after a click: `routes/café.tsx` is `/café` and `/caf%C3%A9`, and `/docs/@acme` is also `/docs/%40acme`. Links, `useIsActive()`, `matchPath()`, tabs, the not-found page of a layout and the middleware of a route compare the same way. An API route has one address, the one a URL writes: `routes/api/café.ts` is `/api/caf%C3%A9`.

  A slash or a percent sign that belongs to a name is written `%2F` or `%25` in the path of a route. Params are as before.

- [#5876](https://github.com/pyreon/pyreon/pull/5876) [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In Plain Mode, a variable, a parameter or a function named `signal`, `computed`, `effect` or `createStore` can stand in any scope: `let signal = state('green')` in a component is a state like every other one.

- [#5850](https://github.com/pyreon/pyreon/pull/5850) [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A first page that a guard or route middleware refuses is never blank. `false` means "stay where you are", and on the first page there is no such place:

  - In a client-only app `<RouterView>` shows the route's `errorComponent`, or a short message.
  - On a page of the server, the server's HTML stays as it is, with links and forms that work, until a navigation has a page to show. Nothing of the refused page runs in the browser. When the server refused the page as well, the app starts and shows the error state in the empty place.

  A click before the first page has been decided, one that a guard refuses or that fails, changes nothing about that page: its guards are asked again, and it shows. The server's page, and what was typed into it, stay as they are meanwhile.

  It is the same when a redirect leads to a page that is refused. Development names the page once in the console and says to return a path instead, such as `'/login'`. A step that sends the browser elsewhere returns the address (`return 'https://login.example.com'`), and nothing shows on the way; one that calls `location.assign()` and returns `false` has refused the page.

  Upgrade: manual — only for an app that takes its last `<RouterProvider>` off the page and shows the same router again later: when a `push()` beside it fails, because its guard throws, `onError` hears of it as before, and the page the router was on loads. It was the error page of the target.

- [#5848](https://github.com/pyreon/pyreon/pull/5848) [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ordinary React, Preact, Vue, Solid or Svelte code is no finding any more in an app with `pyreon({ compat })` ([#5578](https://github.com/pyreon/pyreon/issues/5578)). `pyreon-lint`, `pyreon check` and `pyreon doctor` go by that option, so `doctor:ci` of a new `--compat` project stays green.

  In a project on a compat layer:

  - `className`, `htmlFor` and a destructured context are right with `react` and `preact`. Destructured props, `.map()` and a ternary or `&&` in JSX are right with every layer except `solid`, and `onChange` with every layer.
  - Nothing suggests a function of Pyreon: `useEventListener`, `useStorage`, `useIsActive`, `cx()`, `styled()`, `isServer`.
  - A rule about an export of Pyreon looks at files that import it from a package of Pyreon. TanStack's `useQuery`, the `<For>` of Chakra UI or Solid and the `effect` of Preact's signals are left alone.
  - `no-mutate-store-state` and `no-store-outside-provider` are on when the project depends on `@pyreon/store`.
  - `document` and `window` are safe in `useEffect`, `onMounted`, `createEffect(on(…))`, `watchEffect` with `flush: 'post'` and the other hooks that a server never runs.
  - `onCleanup` of Solid and `onDestroy` of Svelte count as the cleanup of a listener in `onMount`. The advice for Solid names `onCleanup`.
  - A file that begins with `/** @jsxImportSource @pyreon/core */` is checked as in any Pyreon app. One that names a layer there, as in `@pyreon/react-compat`, counts as React code for the linter in any project.

  The nearest Vite config counts, so two apps in one package can differ. Without one, or when it computes the option, `jsxImportSource` in `tsconfig.json` says it, and then the compat package in `package.json`. With `@pyreon/vue-compat` there, `@pyreon/core` in `tsconfig.json` does not count, because Vue code works with those types too.

  A rule that you set by its id in `.pyreonlintrc.json`, or with `--rule`, is on in such a project too. A preset or a group does not do that.

  In every project:

  - `no-missing-cleanup` accepts an `onUnmount` beside the `onMount`, and `no-dom-in-setup` the callback of `nextTick`, and that of `watch` without `immediate`.
  - `no-window-in-ssr` reports a browser global in the callback of `watch(source, callback, { immediate: true })`, which runs in the setup, on a server too. With options that it cannot read it does the same.
  - Destructured props in `nativeCompat(({ label }) => …)` are reported now. A marked component runs once, so read `props.label` where you use it. `pyreon check` and the `pyreon-patterns` gate report a copy of the props or an early return in it too.
  - `useCartStore()` is no store for `no-mutate-store-state` and `no-store-outside-provider` when the file that makes it is found and has no `defineStore` of Pyreon.
  - `pyreon-lint --why-off` names the layer when a rule is silent because of it. For a file it reads the first comment and the imports, as a run does. With the folder of a package, or without a path, it looks at that package. It used to look at the one above, so it called a rule silent although the project has the library.
  - `detectPyreonPatterns` has the option `isCompat`: a finding by the name of an export then needs its import from a package of Pyreon.

## 0.62.0

### Minor Changes

- [#5781](https://github.com/pyreon/pyreon/pull/5781) [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a visitor typed, ticked or chose before the page was hydrated is kept, and your app gets it. Until now hydration put every field that has a `value` or `checked` from the app back to the app's value, so a form that was filled in while the JavaScript was loading lost it ([#5583](https://github.com/pyreon/pyreon/issues/5583)).

  The field keeps what the visitor did and gets its `input` and `change` events once the handlers are attached. This also works in islands and in `lazy` or async components, when they are hydrated, and every handler of your app hears of a change once. A field that nobody changed has the value of the app, as before, also when the browser filled it in again after Reload or Back.

  Not carried over: text in a `contenteditable` element, and a handler that only listens to `click`.

  Only an app that hydrates and has a form field carries the code, about 0.5 KB (gzip). The compiler asks for it with a call of the new `trackVisitorChanges()`, also for the fields of our packages: `Field`, `Select` and `Toggle` of `@pyreon/primitives`, the `Field` of a feature, and `<Playground>`. In React, Preact, Vue, Solid and Svelte mode the compat package makes the call, so an app in one of these modes carries the code whenever it hydrates.

  Upgrade: none for an app that is compiled or uses a compat package. Manual for one without the compiler, or whose only fields have a tag that is known when the app runs, like `<Dynamic component={kind} />`: call `trackVisitorChanges()` once before `hydrateRoot()`. In development a warning names such a field. A package that is built without the compiler calls it at the top of the module that holds the field.

- [#5711](https://github.com/pyreon/pyreon/pull/5711) [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon plain --write` converts a signal that is used above its declaration, for example in a function written before `const count = signal(0)`. It used to leave such a signal as it was. Uses in a class `static` block are converted too, and a signal declared with `var` in an inner block is converted with its uses in the whole function.

  In Plain Mode, `if (open) { var n = state(1) }` makes `n` a state in the whole function, as `var` does in JavaScript. Where the same function also has another `n`, such as a parameter, the state stays in its block and a warning says to declare it with `let`.

  Upgrade: manual — `'forward-reference'` is no longer a `PlainDeclineCode`; remove a comparison with it. A signal that is declared twice with `var` in one function is now declined (`reassigned`): give the second one its own name.

- [#5717](https://github.com/pyreon/pyreon/pull/5717) [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app is about 0.2 KB (gzip) smaller when its templates are HTML and whole icons (`<svg>` with fixed content). The code for a component that is a part of a drawing (`<g>`, `<path>`, `<mi>`), for one that is a link or a `<title>`, and for content that is shown in an `<svg>` comes only with a component like that.

  Upgrade: manual — for authors of component libraries. If your package publishes compiled Pyreon output, build it with `@pyreon/compiler` of this release and publish a new version. Older output of such a component throws "Compiled by an older @pyreon/compiler" and names the step. In an `<svg>` of older output, a component that is a link becomes an HTML element; the development build warns and names the step. Apps, and libraries that publish their JSX source or go through the JSX runtime, need no step.

### Patch Changes

- [#5821](https://github.com/pyreon/pyreon/pull/5821) [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A text from your source that the compiler or the Vite plugin writes into code (a `key`, the `value` of a `<select>`, the name of an island) has `<`, `>` and the two Unicode line separators as escapes. It is the same text, and the code can also stand in a `<script>` of a page.

- [#5739](https://github.com/pyreon/pyreon/pull/5739) [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A select that is made from the name of its tag keeps its value when the options come later: `styled('select')`, `h('select', { value })`, a component with `tag="select"` or `component="select"`, and a rocketstyle component with `tag: 'select'`. `form.reset()` goes back to its first value. Before, that worked only when the app also had a `<select value>` in its JSX.

  A range that is a component, such as a styled input used with `type="range"`, keeps its value when `max` or another limit comes later.

  The select may be made in a `.ts` file, for example a `styles.ts` with `export const Select = styled('select')`.

  Upgrade: none

- [#5763](https://github.com/pyreon/pyreon/pull/5763) [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `<ErrorBoundary>` shows its `fallback` for an error in an update, too, and not only when a component below it fails while it is created. The same holds for the `errorComponent` of a route.

  ```tsx
  <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Try again</button>}>
    <h1>{user().name}</h1>
  </ErrorBoundary>
  ```

  When `user()` becomes `null` here, the button appears. Before, the old name stayed on the page and only the error handler heard of it.

  - It holds for expressions in JSX, also a condition (`{isAdmin() ? <Tools /> : null}`) and what a component got as a prop, attributes, a binding of `createSelector()`, the condition of a `<Show>` or `<Match>`, lists, an `effect()` of a component, and `onMount`.
  - A `computed()` that fails is shown by every boundary around something that reads it at that time. Content that is built after that, also with `reset`, gets the last value of a `computed()` that was made outside of it, until something it reads changes.
  - Several parts that fail in one update give one fallback, with the first error, and the page around the boundary stays. A further error of a `computed()` goes to the error handler; only when nothing reads that `computed()` any more, it can stay silent.
  - An error of a fallback goes to the next boundary outside. A `computed()` that has already failed in the content can give the fallback its last value instead: then the page outside stays, and the error handler hears of the error. When it runs again for the fallback, and fails, that is an error of the fallback.
  - When a `computed()` fails while a spread reads it for the first time (`<p {...{ title: name() }}>`), only the error handler hears of it, as before.
  - Not for a boundary, as before: event handlers, `subscribe()` listeners, `onUnmount` and other cleanups, an `effect()` that no component made, `redirect()` and `notFound()`.
  - Nor what a store or another scope of its own made: whichever part of the page used it first, its errors go to the error handler.
  - In React, Preact and Vue mode, a class component with `getDerivedStateFromError`, `useErrorBoundary()` and `onErrorCaptured()` hear of these errors as well.
  - A thrown `undefined` or `null` comes to the fallback as an error with that word as its message.
  - When the row that `createSelector()` leaves fails, the row that it chooses instead still hears of it.
  - While a page hydrates, too: the fallback takes the place of all that the server wrote for the boundary, also when a row of a list or one of several elements fails. Not yet for every `computed()` that fails at its first read there: its error can go to the error handler alone, as before.
  - In Solid mode, an error of a resource that a function reads (`{() => user()}`) reaches the `<ErrorBoundary>` as well.
  - What fails in content that is out of view does not replace the page: a hidden `<KeepAlive>`, or kinetic content that was hidden at the start. The error handler hears of it.
  - Without a boundary nothing changes: the page keeps what it showed, and the error handler gets the error.
  - While `resetScope()` runs, an error still makes the reset fail.

  Upgrade: manual — a part of the page that failed quietly in an update now shows the `fallback` of the boundary around it, or the error page of the route. Look at what your error monitoring lists with the phase `effect`: these are the places. Ask first there, `{user()?.name}` or `<Show when={() => user()}>`, or put a smaller `<ErrorBoundary>` around the part. The handler of `setErrorHandler()` does not get an error that a boundary shows; `registerErrorHandler()` still gets it, with the component `ErrorBoundary` and the phase `render`.

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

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

- [#5775](https://github.com/pyreon/pyreon/pull/5775) [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<Suspense>` that a page hands to its layout streams. With `renderToStream`, a boundary in `{props.children}`, in another prop or in the result of a call held back the whole layout until its content was there. The layout and the fallback now go out first and the content follows. When the content fails or takes longer than `suspenseTimeoutMs`, the layout stays and shows the fallback; before, the layout was missing or the stream did not end.

  A `redirect()` or `notFound()` elsewhere in the layout still decides the status of the page.

  Upgrade: none for most apps. In stream mode, a `useHead()` inside such a `<Suspense>` that comes after an `await` now reaches the page with a script instead of the first `<head>`, as in any other `<Suspense>`. Set the title of the page outside of it.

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

## 0.61.1

No changes in this release.

## 0.61.0

### Minor Changes

- [#5676](https://github.com/pyreon/pyreon/pull/5676) [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that hands its child on hands a render function on with its arguments: `<Async of={props.user}>{props.children}</Async>`, also in `<For>`, in the components of `@pyreon/ui-primitives` and in your own. Before, the function was called without arguments, and what it returned was missing or `undefined`.

  It works for the only child of a component when it is a name or a member (`{props.row}`, `{own.children}`) or a choice of such (`{props.row ?? defaultRow}`). The result of a call is still read as content. When it is the function to hand on, use the prop: `children={props.makeRow()}`.

  A child that a component only places is followed as before.

  Upgrade: none

- [#5697](https://github.com/pyreon/pyreon/pull/5697) [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: the default of a prop has the value JavaScript gives it. In `function Field({ id = createId(), items = [] }) { … }` the id is made once for each `Field` that gets none, and every read of `id` is that one; before, each place that read it made another, so a label and its input had different ids. `items = []` is now one array for each component: what you push into it is there in the next read.

  Such a default still follows what it reads (`{ label = t('save') }` changes with the locale), and a default that holds an element (`{ icon = <Star /> }`) makes one for each place that reads it. A function in a default can read a prop that is declared after it, and `this` and `arguments` in a default are the component's. `null` counts as not given, as before.

  The `diagnose` tools explain the warning "props destructuring kept, read once, not live". The output for Swift and Kotlin does not change.

  Upgrade: manual — if a component counts on a new array or object at each read of a prop that was not given, take a copy there: `[...items]`.

- [#5665](https://github.com/pyreon/pyreon/pull/5665) [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every way to read a prop in JSX follows the prop, with both compiler backends. A value that stood still until now follows its prop or signal, so after this update a page can change in places where it kept its first value.

  Upgrade: manual — Look for a `const` from the props that a function in JSX reads, such as a row callback. It follows the prop now. To keep a first value on purpose, read the prop into a `let`. Where a call is spread on a component and gets a bare signal (`{...toProps(count)}`), pass `() => count()` if the result has to follow.

  - **Keys, types and other names:** `{props['data-id']}`, `{props[key]}`, `{(props as CardProps).title}` and `{props!.title}` follow like `{props.title}`, and so does a `const` made of one of them. `const p = props`, the result of `mergeProps` and `splitProps(…)[0]` are live props too.
  - **A component inside a call:** `defineComponent((props) => …)`, `const Card = withFrame((props) => …)` and `export default withFrame((props) => …)` are compiled like any other component, so `{props.title}` is live and a bare signal (`{count}`) is read. That includes a call that is spread on a component: `<Child {...toProps(count)} />` hands over the value of `count`, read once, where it handed over the signal itself. Write `toProps(() => count())` for something that follows. To keep the first value of a prop on purpose, read it into a `let`.
  - **Handlers:** `onClick={props.onSave}`, `onClick={on() ? save : undefined}` and `onClick={props.canSave && save}` are read when the event fires, and none means that nothing happens. A component gets such a handler as a live prop. A handler that a call makes is still made once, so `onClick={debounce(save)}` keeps its one debounced function.
  - **A `const` from the props** also follows inside a function (`{items.filter((item) => item.tag === tag).length}`), a class, a default value, `throw`, `import(path)` and the value of a `switch`. A name that the expression declares itself, a label or a member is never taken for it.
  - **Rows share the work of a `const`:** with `const ranked = rank(props.items)` that rows read, `rank` runs once per change of `items`, however many rows there are.
  - **A `const` that holds a function** stays one function: with `const save = () => props.onSave(props.id)`, `onClick={save}` and `<Row onPick={save} />` pass that same function.
  - **A function with a parameter**, or an `async` one, in an element is called as it is written: `<p>{(item = first) => label(item)}</p>` reads its own `item`. A function in parentheses or with a type compiles like one without them.
  - **An element held in a `var`** (`var icon = <Icon />`, then `<p>{icon}</p>`) is mounted by both backends, like one held in a `const` or `let`.

### Patch Changes

- [#5692](https://github.com/pyreon/pyreon/pull/5692) [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element that gets a name the browser refuses for an attribute, like `first name` from the columns of a table export, is rendered without it: `h('li', row)` and `<li {...row}>` show the row with its other attributes. Browsers from 2024 also refuse a name like `2024` or `price(EUR)`; the element is there in them too. In development a warning says which name was left out.

  Upgrade: none

- [#5657](https://github.com/pyreon/pyreon/pull/5657) [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `children` on an element is its content, and never an attribute ([#5535](https://github.com/pyreon/pyreon/issues/5535)).

  - A component that hands its props on, `h('button', props, props.children)`, renders `<button>Save</button>` on the server, as in the browser. The server also wrote a `children` attribute.
  - `<b children="Save" />` renders `<b>Save</b>` everywhere: on the server and inside a larger piece of JSX the element stayed empty.

- [#5678](https://github.com/pyreon/pyreon/pull/5678) [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element inside a spread child builds: `<b>{...[<i>x</i>, <u>y</u>]}</b>` compiles to valid code with the Rust backend too ([#5575](https://github.com/pyreon/pyreon/issues/5575)).

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5659](https://github.com/pyreon/pyreon/pull/5659) [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Where the server's HTML differs from what the browser renders, hydration corrects it in its place. What fits stays, typed text included. What the server did not have is created, and what the browser does not render is removed and reported. A difference stays inside its element, its list row, its `{() => …}` or its async component: what stands beside it keeps its elements.

  An element that the browser renders without children is empty after hydration, as it is after a navigation in the browser. Not emptied are custom elements, `<textarea>`, an element with `contenteditable` and what is in it, `<html>`, `<head>`, `<body>` and the container. In development a warning names the element, and `pyreon doctor diagnose` explains it.

  A component that failed without an `<ErrorBoundary>` around it, or that is still loading, keeps what the server sent for it, inside a `{() => …}` as in an element. It goes when the component is there, or when the part of the page around it renders again.

  Upgrade: manual — an element that a script fills before the page is hydrated is emptied now, if the browser renders it without children. Fill it in a `ref`, or in the `onMount` of the component that renders it, or give it `dangerouslySetInnerHTML={{ __html: '' }}`, and hydration keeps what it holds.

- [#5697](https://github.com/pyreon/pyreon/pull/5697) [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: a props default that reads a later prop or parameter through a getter, a coercion, a spread, a template or a function held by an earlier default (`{ f = () => b, a = f() }, b`) throws `ReferenceError`, as in plain JavaScript, and the compiler warns that the props are read once. It computed with the later value before. A parameter of a function in a default may have the name of a later parameter: `{ a = [1].map((b) => b) }, b` stays live.

  Upgrade: manual — where the compiler warns, declare the prop before the default that reads it: `{ b, a = b }`.

- [#5650](https://github.com/pyreon/pyreon/pull/5650) [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: `const { title, ...rest } = props;` in the body of a component keeps its semicolon. The compiled line had none, so more code on the same line was a syntax error, and a next line that starts with `(` or `[` was read as its continuation. A `const { title } = props` that the compiler takes out leaves its semicolon too.

- [#5697](https://github.com/pyreon/pyreon/pull/5697) [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: a prop or state can be a JSX tag. `function Box({ as: Tag = 'div', ...rest }) { return <Tag {...rest} /> }` stopped with `ReferenceError: Tag is not defined`; it now renders the element or component that `as` names, and another one when `as` changes. The same holds for a member (`<ui.Row>` of a prop `ui`), a state (`let View = state.raw(Home)`, `<View />`) and a `derived`. Only the code chooses the tag, never a spread. For Swift and Kotlin, where a tag cannot be chosen at runtime, the compiler says so.

  `<Dynamic component={views[tab().kind]}>` keeps what is on the page when `tab` changes and `component` is still the same: an input in it keeps its focus and its text. It was built anew each time.

  Upgrade: none

- [#5706](https://github.com/pyreon/pyreon/pull/5706) [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In Plain Mode it does not matter where a state is declared. A function above `let count = state(0)` reads and writes the state as one below it does: in the module, in a component and in every block, for `state`, `state.raw`, `state.from`, `derived` and deep state. A function above an inner `const count = 5` reads that `count`, not a state of the same name outside.

  Two shapes stay as written, with a warning that says what to move: `const { name } = props` below a function that reads `name` (its props are read once), and an early return such as `if (loading) return <Skeleton />` above a name that a function further up uses (the condition is checked once).

  Upgrade: manual — in a Plain Mode file, write a state above its declaration as you write it below: `count` instead of `count()`, `count = 1` instead of `count.set(1)`, and `signalOf(count)` where an API wants the signal itself.

- [#5622](https://github.com/pyreon/pyreon/pull/5622) [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: `effect` and `derived` can read a destructured prop under a condition. `function Panel({ open, title }) { effect(() => { if (open) log(title) }) }` stopped with `ReferenceError: title is not defined`; it now runs, and runs again when `title` changes, like it does for state. The same holds for `derived(open ? title : 'closed')`, a read after an early return or an `await`, and renamed, nested and defaulted props. A read that fails while its condition does not hold (`{ user, name = user.name }`, `if (user) log(name)`) no longer stops the effect. An object in a prop is followed as a whole there: after an `await`, or behind a condition that did not hold in the last run, read `cart.count` before it if the effect should follow that key.

  For iOS and Android, an effect with a read under a condition no longer gets a stray `""` line and a warning about `void`.

- [#5678](https://github.com/pyreon/pyreon/pull/5678) [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A name that a scope declares again hides a signal in that scope, and only there. The name of a function or class expression, a `const` in a block and the variable of a loop no longer read as the signal inside, and the signal is read again after the block.

  `new item.Row()` with a signal `item` makes what the signal holds: `new (item()).Row()`.

- [#5658](https://github.com/pyreon/pyreon/pull/5658) [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Switch>` finds a `<Match>` that comes from a list, a fragment or a condition: `{tabs().map((tab) => <Match …>)}` and `{isAdmin() && <Match …>}` work, in the browser, on the server and at hydration. The first one in the order of the page wins. Before, `<Switch>` showed its fallback without a word. A `<Match>` inside another element or component, such as `<For>`, is still not found. In development a warning names it now, and `pyreon doctor diagnose` explains it. In an app with components of another framework (`@pyreon/react-compat` and the other compat packages), such a branch keeps its state when the component around the `<Switch>` renders again, as a `<Match>` directly in the `<Switch>` does.

  Upgrade: none

- [#5638](https://github.com/pyreon/pyreon/pull/5638) [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Where `pyreon check --fix` and `pyreon-lint --fix` go by a name such as `signal`, `For` or `useQuery`, they change your code only when the file imports it from a `@pyreon/*` package. A `<For key>` of Chakra UI, a `<p>{count}</p>` with a signal of Preact or a `useQuery` of TanStack Query stays as it is, in every project. Where the file does not say where a name is from, for example for a `<For>` out of `./ui` or from an auto-import, the finding stays and the code too.

  `pyreon check --fix` leaves four more shapes alone that it changed into something else: a computed that is called with a value (it has no `.set`), another variable with the name of a signal, `count((n) => n + 1)` and other calls whose result is used or that mean `update`, and the `key` of a `<For>` that is itself in a list (`key={group.id}`). Both tools leave `count(next)` alone where `next` is a function, or can be one: it is from another file, its type has a name, or the variable can change. It also respects a `// pyreon-lint-ignore` comment above the line.

  `migratePyreonCode()`, `detectPyreonPatterns()` and `analyzeReactivity()` take `{ isExcerpt: true }` for code that can come without its imports, as the MCP server gets it. Without it, code that does not import `signal`, `For` or `VNodeChild` is reported and not changed. The `fixable` of a finding is now true exactly when `migratePyreonCode()` changes it; it was true for every finding of its three codes.

## 0.60.1

No changes in this release.

## 0.60.0

### Minor Changes

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **When a compiled element is built.** An element that you keep (in a `const`, a prop, an array, a condition, a row of `.map()`) is built where its JSX stands, as before. New is that it waits for its mount when it shows only what is known: fixed text, an element, a component, and signals that the same file makes with `signal()` from `@pyreon/reactivity` and reads by a bare call, like `<b>{count()}</b>`. An element with a `key` and a direct child of an element, a fragment or a component are built at the mount, as before. Part of [#5433](https://github.com/pyreon/pyreon/issues/5433).

  An element that waits

  - **follows its signals after it was hidden and shown again,**
  - **leaves nothing behind when it is never shown,** as a `fallback` for example,
  - **is two elements when it is used in two places.**

  An element that shows anything else (a variable, a property, a call, a `computed()`, an imported signal, `{() => …}`) works as in 0.59: it follows its signals until it is hidden. That goes for a variable next to a signal of the file too: `const el = <p>{count()} {unit}</p>`. Put such an element into the JSX instead of a `const`, or make it a function when it has to follow them longer: `const rows = () => items.map(…)`, `fallback={() => <p>{t('closed')}</p>}`.

  Also fixed:

  - **A counter keeps the value of its row.** `n++` in a keyed `.map()`, or in one whose rows are the content of a component, showed `3, 3, 3`. It is right when only the loop or the callback around the JSX changes the variable, or when it is an object or an array made in the component. When something else can change it too, like a function of the component that counts, the last value still shows: copy it in the row, `const at = n`, and read `{at}`. The server still shows the last value in a row that holds a component or is the only child of one; there the copy helps too. The browser still shows it too when the value stands in an inner element next to a component, `<p><Kid /><b>{n}</b></p>`: copy it in the row there as well.
  - **An error in the content of a component reaches the `<ErrorBoundary>`.** In `<Card><p>{user.name}</p></Card>` without a `user` it was only logged, and the card stayed empty. The same goes while a page is hydrated: a part that throws or calls `notFound()` shows the fallback of its boundary, as on a fresh mount. Before, the server's content stayed, and what stood behind the part no longer followed its signals. When several parts of its content fail, the boundary takes all of those errors. Before, the second one was printed as if nobody handled it, or replaced the page around an inner boundary with the fallback of the outer one. Now the inner fallback shows and the rest of the page stays. An error in a row of a `<For>`, in a row that has a key or stands directly in a component, `<Card>{rows.map(…)}</Card>`, or in an element that also holds a component, `<p><Icon />{() => user().name}</p>`, still does not reach the boundary. It goes to `setErrorHandler()`, and without one it is reported on `window`.
  - **A collapsed `<Button>` in a `fallback` or a variable** follows the theme after it was hidden, and leaves nothing behind when it is never shown.
  - **`<Switch>` keeps a compiled element in its `<Match>` while the same branch stays picked**, as `<Show>` does. It was built again, and what the user had typed was lost.
  - **A built-in method of a string, a number or an array that the file made** (`{trail.join('/')}`) is a plain value: each link of a breadcrumb shows its own path.
  - **The compiler warns in more places when a value is read too late** (`variable-read-late`): for an object, an array, a `Map` and a `Set`, and for an expression in braces that becomes a function. It no longer warns about an element that is built where it stands, which is right. It also warns when a component changes something that its page read only once (`variable-read-once`).

  Not fixed: with string templates the server can still show another value than the browser, as in 0.59. Hydration puts most of these right, so the text can change visibly at that moment.

  - **An element that you keep and that holds a component** shows on the server what its variables are at the end: `const el = <p>{n}<Icon /></p>; n = 7` shows 7. A list that you empty or replace below the JSX loses its rows there, and after hydration too: `out.push(<ul>{group.map((x) => <Row x={x} />)}</ul>); group = []`. Work the value out in a `const` in front of the JSX.
  - **One of several children of a component, and a child of a fragment,** is read on the server where the JSX stands. Below a provider it gets the default of the context, and `<Show when={user}>` with two children that read `user().name` fails on the server without a `user`. Put them into one element or into one function, `{() => <>…</>}`.
  - **A `createUniqueId()` in the JSX** of such a child is counted in another order than in the browser. Make the id in the setup.
  - **A signal of the file that is set below the JSX,** `const el = <p>{count()}</p>; count.set(2)`, shows its first value on the server.
  - **An element that is built where it stands** and calls something with a variable that changes later, `const el = <p>{format(n)}</p>; n = 7`, shows the last value once the page is hydrated.

  What can be different in your code:

  - **A text that mixes a value with a signal, in an element with a `key` or a spread, can change when the page is hydrated.** In `<li key={k}>{n}. {x()}</li>` with a counter `n`, the server and the browser both showed the last number in every row. Now the browser shows the number of the row, and the server still shows the last one. Copy the value in the row, `const at = n`, and both are right. With `ssrTemplate: false` this goes for every element, also for `const el = <p>{n} {x()}</p>; n = 6`.
  - **A text that a built-in method makes from a list or a string, in an element with a `key` or a spread, is read on the server where the JSX stands.** In `const l = [1, 2]; const el = <p key="a">{l.join('/')}</p>; l.push(3)` the server sent `1/2/3`. Now it sends `1/2`, and the page shows `1/2/3` once it is hydrated. With a spread both show `1/2`, unless the element is the content of a component or stands in a fragment: then it changes like the one with a `key`. Work the text out first, `const text = l.join('/')`.
  - The `ref` of an element that waits, `const el = <p ref={r}>Total</p>`, is set when `el` is mounted, not when the line runs.
  - A component inside an element that waits runs at the mount. The server and a reload did both before.
  - `const el = <p>{rows()}</p>` with a signal of the same file whose list is changed in place below, `rows().splice(0)`, shows the changed list. Give the signal a new one, `rows.set([])`.
  - A plain part next to a signal in one text, `const el = <p>{state.count} {x()}</p>`, was read again whenever the signal changed. `{state.count}` alone never was. In an element whose values are read where the JSX stands it keeps that value now. Write `{() => state.count}` to follow it.
  - Libraries compiled with 0.59 have to be built again: the compiler no longer uses the helper `_lc`, and `@pyreon/core` no longer exports it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose "<message>"` explains a Pyreon error: the cause, the fix and an example, the same text as the MCP `diagnose` tool. Without a message it reads standard input, so a log can be piped in. `--json` prints the answer as JSON. The exit code is 0 when the cause is known and 1 when it is not. Earlier release notes and docs already named this command, but the CLI did not have it.

  `@pyreon/compiler/diagnose` exports `formatDiagnosis`, which prints a diagnosis as Markdown.

  A log with a very long line, such as the crash of a minified bundle, is answered at once: `diagnoseError`, the command and the MCP tool read the first 1000 characters of each line.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `useMode()` is removed from `@pyreon/ui-core` and `@pyreon/meta`: use `useColorMode()` from `@pyreon/core`, which returns an accessor, so get it in setup and call it where you need the mode; `pyreon upgrade` rewrites the calls directly in a component's body, its JSX or its `effect` and `onMount`, and lists every other use of it, and each `export *` of the two packages, for you to change by hand (codemod `ui-core-use-color-mode`). Without a provider the mode now follows the page and the system, where `useMode()` always said `'light'`, so on a dark system the first render in the browser can differ from the server's HTML ([#5425](https://github.com/pyreon/pyreon/issues/5425), [#5474](https://github.com/pyreon/pyreon/issues/5474)).
  - `PyreonUI` without a `mode` takes the mode of a `ColorModeProvider` above it, not only of another `PyreonUI`.
  - `useColorMode()` warns once in development when it is called while no component is active.
  - **Breaking:** the vite plugin's `collapse.mode` is gone, and the plugin warns when a config still has it; the compiler's `collapseRocketstyle.mode` is replaced by `modeContext`, the context to read the mode from. A collapsed component reads the same mode as the component itself, now also below rocketstyle's own `Provider`.
  - `pyreon upgrade` lists code that a codemod found and did not change, with file, line and what to write, and prints a note when a result changes.
  - `pyreon upgrade` does not write a file whose result would not parse, and lists it. The codemod `zero-remove-vite-option` no longer comments out what stands behind the `vite` option on the same line, which broke a config on one line.
  - `pyreon upgrade` runs its codemods on `src/lib/` too. It skipped every folder with the name `lib` or `dist`; now it skips `lib`, `dist` and `build` only beside a `package.json` or a `src` folder, where they are build output.
  - The compiler refuses a `collapseRocketstyle` without a complete `modeContext`, with a message that says what is missing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The form consumes the shared `FieldIssue` shape and owns its field errors.

  - `@pyreon/form/issues` (new subpath, outside the main entry so a form that does not use it pays nothing): `setIssues(form, issues)` routes `FieldIssue`s by path (leaf, then ancestor field; the first issue per path wins), shows an issue matching no field through `formMessage(form, failed)`, and focuses the first errored field; `formatIssue` maps an issue to its displayed text (for example through i18n by `key`). `useForm({ issues: fieldIssues() })` routes what `onSubmit` throws or returns when it is a field-issue carrier (an `@pyreon/http` `ClientError` for a 400 / 422 `{ issues }` body once the app called `carryFieldIssues()` from `@pyreon/http/schema`, a zero `fail(422, { issues })`); the submit then fails without an `error()`. `formMessage(form, 'Could not save. Please try again.')` is the one call for the whole form: the message about the input as a whole, from the server or from a rule of your own schema without a path ("Passwords must match"), else your text when the submit itself broke; `failed` may be a function of the error, and the raw error is never shown on its own. A returned failure whose issues cannot be read (`fail(409, { error })`) fails the submit like a thrown one. A plain `{ issues }` object and a thrown `@pyreon/validate` `ValidationError` do not count.
  - Fixed: an error set with `setFieldError`, `setErrors`, `setIssues` or by `bindFileField` disappeared when the user left the field, because blur validation cleared it. It stays now until the field's value changes, the next submit (or `validate()` / `trigger()`), or a reset.
  - Fixed: a submit that was still running when the form was reset wrote its error onto the new form, and the next submit was joined to it instead of being sent. `reset()` now ends it for the form, also while a schema is still checking; a late failure is logged in development, and a late success does not mark a newer submit as successful.
  - **Breaking (codemod `form-field-error-writes`):** `FieldState.error` and `useField(...).error` are read-only accessors (`ReadonlySignal<FieldError>`): call them to read. `.set` is gone; write errors through `form.setFieldError` / `form.setErrors` / `setIssues(form, …)`. `.peek()` and `.subscribe()` are gone too (by hand: `untrack(() => field.error())`, and an `effect`).
  - Fixed: a field's error, and the `checked`, `disabled`, `readOnly` and `aria-*` bindings of `register()`, stopped updating after the first component that read them unmounted (a dialog closed and opened again). They belong to no component now, and are plain accessors: call them to read.
  - `resetScope('user')` also clears a form that stays on the page (in a shell outside `<UserScope>`): what was typed, its errors, what `reset(values)` loaded and the rows of a `useFieldArray` go, a submit still running shows nothing in it, and the form is back at its `initialValues` (an accessor is asked again; a field it names no longer is blank). zero's `<Form>` loses what was typed too, and calls no `onSuccess` for a submission the sign-out overtook. An edit form of `@pyreon/feature` refuses to submit until it is built again: it does not hold the record any more.
  - Fixed: a file input bound with `register(name, { type: 'file' })` went on showing and posting the chosen file after `reset()` or `setFieldValue(name, null)`. It is emptied with its field; a list the app still holds stays whole.
  - Fixed: leaving an input whose field was removed with `unregisterField` was an unhandled rejection.
  - Fixed: zero's `<Form>` threw after a successful submit when a control in it was called `reset`.
  - Fixed: after a failed post without JavaScript and a corrected one, zero's `<Form>` showed the first, rejected values again.
  - Fixed: `reset()` during a validation left `isValidating` on, and `<Submit>` disabled, until the old validator answered.
  - `<Form of={form}>` renders `method="post"`, and every input below it that spreads `register()` gets its `name`, so a submit before hydration posts the fields under their form keys. In any other form `register()` sets no `name`: write it yourself, in a form with `method="post"`. **Breaking (codemod `form-register-name-last`):** the bag now has a `name`, so write your own AFTER the spread (`<input {...form.register('email')} name="email" />`); one before it is overwritten, and TypeScript reports it (TS2783). The codemod moves it, and lists for you what it cannot follow (a form that comes from a prop or an import, another spread between the two, `register()` spread into an object). A wrapper component that types `name` as a string gets a type error for the bag: accept an accessor, or write `name` after the spread.
  - `@pyreon/lint` (`pyreon/no-id-with-register-spread`) and the MCP `validate` detector (`register-spread-with-id`) also report a `name` before a `register()` spread.
  - `@pyreon/core`: `name` on `<input>`, `<textarea>` and `<select>` accepts an accessor, like `id`, `value` and `disabled`.
  - **Breaking (codemod `form-field-error-writes`):** `@pyreon/upload`'s `bindFileField(uploader, form, name, options?)` takes the form and the field name and writes the error through `form.setFieldError`.
  - **Breaking (by hand):** `@pyreon/zero`'s `ActionInputError` drops `fields`; read the issues from `issues`. An `ActionFailure` (from `fail()` or a failed client call) carries its `data.issues` through the field-issue protocol, so a form routes a returned or thrown failure directly.
  - Fixed: an `onSubmit` that rejects without a reason (`Promise.reject()`) left the error of the form empty (`submitError()`, now `error()`); it holds an `Error` now.
  - `useField('email')` (from context, without a type argument) type-checks when its `register()` props are spread onto an input, textarea or select; `value()` stays `unknown`. The same holds for `useFormContext().register('email')`. In development, typing into a text-like `register()` binding whose field held a boolean, a `Date` or an array warns and names the right binding, unless a wrapper converts the value itself; where the field's type is known it stays a type error.

  Upgrade: manual — `error.peek()` becomes `untrack(() => field.error())`; zero action failures: read `result.data.issues` instead of `result.data.fields`; form and upload writes migrate with codemod form-field-error-writes, and a `name` before a `register()` spread with codemod form-register-name-last

### Patch Changes

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A call in an attribute runs before the component inside that element, as on the server and with `h()`. In `<div aria-labelledby={'l-' + createUniqueId()}><Child /></div>` the compiled client ran `Child` first, so the two ids were swapped between the server's HTML and the client.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A click on a page with route middleware runs it, as a page load does.** When a route file or a `_layout` above it has `middleware`, the router asks the server before it shows the page, also when the page has no server loader. A redirect becomes a navigation, a 401, 403 or 404 page is loaded as a document, and a `loader` of the browser runs after the answer. Such a click costs one request, the same one that brings the data of a server loader. `revalidate()` asks too; a new query or fragment on the page that is on screen does not. Apps without a server (`ssg`, `spa`, an adapter of files only) make no request.

  An app with route middleware and no loader loads about 3.6 KB more JavaScript (gzip); with a loader in the browser it is about 1.5 KB. Other apps don't change.

  In `@pyreon/router` a route record has a new field for this, `hasServerMiddleware`. zero sets it. `diagnose` in `@pyreon/compiler` explains the error of a router that has such a record and no `serverData()`.

  Upgrade: none

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Four compiler faults where the output did not mean what the source says:

  - **A parameter with the name of a signal.** With `const x = signal(0)` in the file and a function `(x) => …` that has an inner function `(x) => …`, the outer `x` was read as the signal below the inner function.
  - **An `async` row on the server.** `{items.map(async (item) => <li>{await load(item)}</li>)}`, and the same function as the child of `<For>`, was written again without `async`, so the server module did not parse. It keeps its source now.
  - **A comma expression with JSX as a child.** `{(log(), <b>x</b>)}` lost its brackets and became two arguments: the server rendered the result of `log()`, and the browser failed when it mounted `<b>`.
  - **Class members, in the Rust backend.** After a method such as `m(y) { return <b>{y.name}</b> }`, `y` was treated as the props of a component in every member below it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A custom element that adds content to itself when an attribute is set keeps it. That holds for an attribute by name with a value from your code, `<x-el state={props.state}>{text}</x-el>`, and for a spread of anything but a plain name, `<x-el {...props.rest}>{text}</x-el>` or `<x-el {...getProps()}>{text}</x-el>`. Those attributes are written once the element's content is in place, so a text does not overwrite the addition, and hydration does not take it for content of the server. The value is still worked out before the content, as on the server, so `id={createUniqueId()}` gives the same id. Listeners are still set first.

  Not changed: the spread of a plain name, `<x-el {...rest}>`, and an attribute with a fixed text, `<x-el state="open">`, are applied before the content.

  Also not changed: an attribute by name on an element that has a component next to a text or a value, or in front of another element, `<x-el state={props.state}>{text}<Icon /></x-el>`. With a component alone, or behind elements only, the addition is kept, unless `templatizeComponentChildren: false` is set in `@pyreon/vite-plugin`.

  On a fresh mount every spread is applied before the content, so there the addition stands in front of it. Content that the element added before the page is hydrated is replaced when the element has a spread and a value as its content, `<x-el {...props.rest}>{text}</x-el>`, or nothing inside.

  An element with a spread that stands on the page twice stays live when one of the two goes.

  Compiled code calls a new runtime helper, `_afterContent` from `@pyreon/runtime-dom`. Update the `@pyreon/*` packages together.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A name that an expression declares itself is no longer replaced by a const from the props with the same name. With `const step = props.step` in the component, `onClick={() => { for (const step of steps) save(step) }}` saves each `step` of the loop. The same holds for the variables of `for…in`, `catch` and `switch`, for a `var` that is read after its block, for destructuring with defaults and rest, and for the own name of a function or class expression.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A spread on an element behaves like the same props written by name, for every element. `<input {...props} />` updates when a prop changes, also when an attribute stands after the spread, when the element holds a component, `<Show>` or `<For>`, has a `key`, or stands inside another element. That holds on mount and on hydration. Before, those elements read the props once ([#5405](https://github.com/pyreon/pyreon/issues/5405)).

  - **A call in a spread** (`<input {...getInputProps()} />`) is read again when a signal it read changes. Names that appear are added (except `children`), names that are gone are removed, on every element; an attribute written after the spread still wins. Only values that changed are written again, so typed text, a checked box or an open `<details>` stays when something else in the call changes. Elements that were live before lost it. If the call corrects what the user types, pass a function: `value: () => digits(text())`. Children that the call hands on (`mergeProps(props, { title: title() })`) stay in place. In an element that holds an `await` the call is made once, where it stands, as before; the getters of its object stay live.
  - **An inline `ref` in a call runs again on every change.** `{...{ ref: (el) => el?.focus(), value: value() }}` returns a new function each time the call is read, so the old one receives `null` and the new one the element. Create the function outside the call to run it once.
  - **Handlers.** A handler from a spread follows its source: when the getter or the call returns another function, the next event runs that one. A handler written by name is evaluated once, as before (`onClick={debounce(save)}`).
  - **The last write of a name decides**, also for a live attribute before the spread, `style`, `ref` and handlers. A template no longer applies both.
  - A `style` that changes from a string to an object replaces the string's declarations.
  - A `<select>` with a spread takes an accessor passed on as its `value` (`value={props.value}`), as other elements do.
  - `<Transition>` and `<TransitionGroup>` keep the `ref` of their child.
  - **When an element with a spread is read has not changed.** In the browser, a child of a component is read when it is mounted if the spread is its last attribute, it has children and no `key`, and it holds no component next to other content: `<Show when={() => user()}><p title={user().name} {...user().attrs}>…</p></Show>` reads `user()` when it is shown. Every other one is read where the JSX stands, and on the server all of them. For a value that is there only when the content is shown, a function works on both sides: `{() => <p title={user().name} {...user().attrs}>…</p>}`.
  - **The `key` of a child of a component is read when it is asked for, in the browser**: `<Show when={() => user()}><p key={user().id}>` does not read `user()` before it is shown. The server reads it where the JSX stands.

  Compiled code calls three new runtime helpers, `_liveSpread`, `_customSpread` and `_lateNode` from `@pyreon/runtime-dom`. Update the `@pyreon/*` packages together.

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component written as a whole `{…}` child (`<div>{<Icon />}</div>`, also inside static DOM or a fragment there) is no longer moved to module scope. The module threw while it loaded when the component was a prop, a local variable or a `const` in the same file, and it rendered the wrong component, without an error, when the file also imported one of the same name. Static DOM elements are still created once at module scope.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A form control shows the value the app gave it, whatever order its attributes are written in.

  - **`<input type="range" value={150} max={200} />` shows 150.** It showed 100 when `value` stood before `max`, and also when both signals changed together. The same holds for `min`, `step`, a `type` that changes, and `defaultValue`. A `max` that falls and rises again gives the value back. Only an app with such a field ships this. The compiler finds it by the `type` on the element; for a `type: 'range'` in a spread, in `h()` or with a compat package, call the new `trackInputLimits()` from `@pyreon/runtime-dom` once. A warning in development says when that is needed.
  - **What the user chooses stays.** A range that was moved keeps its value when a limit changes. A `<select>` whose value waits for its option no longer replaces an option that the user picked in the meantime. One exception: `selected` on an `<option>` written with `h()` or in a spread now sets the choice itself, as in a template, so it follows later writes, and hydration sets the app's choice even if the visitor picked another option before it.
  - **`trackSelectOptions()`** is the public name of `_selectWait()`, the call for an app that builds a `<select value>` without the compiler. The old name still works. A module that makes one of these calls itself and also has such a field no longer fails with "has already been declared".

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `island()` without a `name` gets its name in `.ts` files as well as in `.tsx` files, and in an app on a compat layer.

  An island is named and put into the browser's registry however its call is written: with a comma behind the last argument, a type argument, a typed variable, a type assertion, an `async` loader or one with a body, a `name` in quotes or backticks, and with comments anywhere. A commented-out `name` is no name.

  Islands and exported signals are found in an app whose `root` is a link, as in `node_modules` of a Bun or pnpm workspace, and in a source folder that is a link.

  A page that shows the code of its own files through `?raw`, `?url` or `?worker` keeps the islands and signals of those files. Files ending in `.mts` and `.mjs` are read at the start as well.

  When an app starts its islands from the registry, the build names each island whose loader the registry cannot repeat, and says how to write it.

  Server actions: the action's id goes in front of the handler, also with a comment between `defineAction` and its arguments.

  The project map (`.pyreon/context.json`) shows the registry name of an island with a type assertion around its call.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Links in the native READMEs and in the explanation of `default-value=` open the right section of the docs.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Code in `src/lib/` is no longer skipped.** The tools treated every folder named `lib` as build output. Now a `lib` or `dist` folder is build output only beside a `src` folder or the `package.json` of a package. ([#5368](https://github.com/pyreon/pyreon/issues/5368))

  - `pyreon-lint` lints `src/lib/`. Files there are linted for the first time, so expect new findings. It still skips a `lib/` or `dist/` beside your `package.json`. When there is code in it that git does not ignore, the run now names the folder, in `--format json` under `skipped`. To lint it, pass it as well: `pyreon-lint . lib`.
  - `pyreon-lint` and `pyreon doctor` may now report code in `src/lib/` that runs only on the server, like `pyreon/no-secret-in-shared-module` in a `src/lib/db.ts` that reads `process.env.DATABASE_URL`. Mark such a file: name it `db.server.ts`, or put it into a `server/` folder. The message says so too: it no longer claims that the file runs on the client when the linter does not know that. `no-eager-import` leaves server files alone.
  - `.gitignore` and `.pyreonlintignore` patterns work as in git, including `!pattern`: `lib` followed by `!src/lib` lints `src/lib/`. The linter reads only the ignore files in the directory you run it from.
  - `no-process-dev-gate` no longer reports `import.meta.env.DEV` in an application, only in a package that others import.
  - A `package.json` that only sets `"type"`, like one in `src/`, no longer hides the dependencies of the package around it, and a `lib/` folder beside it is your own code.
  - `pyreon check` and `pyreon plain` read `src/lib/`, and name the build folders with code that they skip. `pyreon check` without paths checks every changed file that git does not ignore, in any folder. It now finds them in a subfolder of a repository and before the first commit; it reported that there were none.
  - `pyreon upgrade` migrates the code in `src/lib/`. It leaves build folders and the files git ignores as they are, and names the ones with code, so you can migrate your own code in them by hand. It no longer follows symbolic links. To migrate files an earlier upgrade missed, put the `@pyreon/*` version you upgraded from back in `package.json` and run `pyreon upgrade --write` again. Files that are already migrated stay as they are.
  - `pyreon doctor`, `pyreon context` and the native audit read `src/lib/`, and the MCP server finds an API client generated there.
  - Atlas finds a workspace package in a folder named `lib`, like `packages/lib`.

  **`pyreon check` and `pyreon-lint` fail when a path you pass does not exist.** They passed before, so a CI job with a mistyped or removed path turns red: correct the path, or remove it from the command. The other paths are still checked. `pyreon plain` is a report and names the path without failing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One component for data that loads: `<Async>`

  - **The content of `<Async>` stays while its data changes.** It gets an accessor per source, is built once and updates in place: `{(rows) => <p>{rows().length}</p>}`. New data keeps the elements, the focus and what was typed. The accessor never returns `null` or `undefined`.
  - **Data stays on screen while a reload runs and when it fails.** `pending` and `error` show only while there is no data; read `error()` of the source to mention a failed reload.
  - **Several sources:** `<Async of={[user, posts]}>{(me, list) => …}</Async>`.
  - **`empty`** shows for `null`, `undefined` and an empty array. With several sources, all of them have to be empty arrays.
  - **A source has three accessors:** `pending()`, `error()` (undefined when nothing failed) and `data()`. Every query result has them; `pending` is the same signal as `isPending`.
  - **`useQueries` is one source over all its queries**, so `<Async of={useQueries(…)}>` works.
  - `<QuerySuspense>`, `useSuspenseQuery`, `useSuspenseInfiniteQuery` and `useSuspenseQueries` are gone: use `<Async>`, `useQuery`, `useInfiniteQuery` and `useQueries`.

  A source of your own for `<Async>` needs `pending` instead of `isPending`, and no `isError`.

  Upgrade: codemod async-one-component

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute is written the same way by compiled templates, by `h()` and on the server, for every attribute of the HTML and SVG standards.

  - **`true` and `false` are words on the attributes that take them**: `aria-*`, `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` and SVG's `preserveAlpha`. `<span aria-hidden>` writes `aria-hidden="true"`, `<button aria-expanded={false}>` writes `aria-expanded="false"`, `<img draggable={false}>` writes `draggable="false"`. On every other attribute a boolean still means present or missing ([#5441](https://github.com/pyreon/pyreon/issues/5441), [#5443](https://github.com/pyreon/pyreon/issues/5443)).
  - **A text is written as given.** `translate="no"`, `autocorrect="off"`, `draggable="false"` and `<img width="100%">` reach the page unchanged through `h()` and in an element with a spread. An empty text makes a boolean attribute present: `disabled=""` disables, `muted=""` mutes ([#5440](https://github.com/pyreon/pyreon/issues/5440)).
  - **`value` in templates.** `undefined` or `null` as the `value` of `<progress>`, `<meter>`, `<li>`, `<option>`, `<button>` or `<data>` is no value. Before, `<progress value={undefined}>` threw, and `<option>` got the text "undefined". A boolean `value` is the text "true" or "false" everywhere, which it was in templates only.
  - **`checked` and `selected` are the live state, and their first value is the default** that `form.reset()` returns to, in templates and through `h()`. A signal moves `selected` also after the user has changed the `<select>`.
  - **Custom elements** follow the same rules for the attributes that every element has. `<my-card translate="no">` turned translation on, `title={undefined}` wrote the text "undefined", and `hidden=""` did not hide. A property that the element's class defines itself still gets the value as it is.
  - **Names.** The server writes `accesskey`, `closedby`, `commandfor`, the `shadowroot…` attributes, `srcdoc` and SVG's `refX`, `refY`, `primitiveUnits` and `preserveAlpha` under the name of the standard, also when JSX spells them in camelCase. ARIA's property names work everywhere: `ariaExpanded` is `aria-expanded`. `acceptCharset`, `httpEquiv` and `htmlFor` are removed again when their value becomes `undefined`. `className` takes arrays and objects on the server too, as `class` does.
  - `popover` accepts a boolean in JSX: `<div popover>`.

  `filterRes`, which SVG 2 removed, gets no special treatment on the server any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page with an open `<Portal>` renders on the server. It used to throw "Cannot convert a symbol to a string". The server now writes nothing for a Portal and does not run its content; hydration mounts it into its target and keeps the server's nodes. The target may be inside the hydrating page: the Portal's content comes after the target's own, where it used to be swept away as leftover server nodes.

  - `target` is optional and defaults to `document.body`, and it may be a function, called when the Portal mounts. Use one of the two in code that renders on the server, where `target={document.body}` throws before the Portal is created.
  - `createUniqueId()` inside a Portal uses its own namespace (`pyreon-p1-…`). It used to count on the page, so every id after an open Portal differed from the server's.
  - A `target` function that finds no element mounts nothing in production too, instead of throwing.
  - Solid's `<Portal>` and Vue's `<Teleport>` no longer read `document` on the server. A `<Teleport>` that finds no target renders nothing and warns in development, as in Vue; it used to render its children in place.
  - The wrapper element of the `<Portal>` in `@pyreon/elements`, and the host of Solid's `isSVG` and `useShadow`, are part of the Portal's content, so hydration keeps them too.
  - `<Portal>` brings the code that mounts it, so an app without one does not bundle it. Such an app keeps its size, or grows by about 0.05 KB gzipped when it hydrates. With a Portal it is about 0.4 KB, or 0.5 KB with hydration.
  - **Breaking:** `import { PortalSymbol } from '@pyreon/core'` now fails, because the export is gone. Use `<Portal>`, or `Portal({ target, children })` where there is no JSX.
  - `no-window-in-ssr` and `no-dom-in-setup` accept `document` in a Portal's `target` function, and `no-dom-in-setup` in event handlers and refs. A Portal imported under another name counts too.
  - `pyreon doctor diagnose` explains the warning about a Portal without a target.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/react-compat` and `@pyreon/preact-compat` keep components and DOM nodes on a re-render, as React and Preact do. Before, each render of a parent mounted its children again. Class components work in both layers.

  - A component keeps its state, refs, memos and effects as long as the same component with the same `key` stands at the same place in its parent. A changed `key`, type or place starts it new. This holds below `<Suspense>`, `<ErrorBoundary>`, `<Show>`, `<For>`, a portal and `<RouterView>` too, but not inside `Element` and `Text` of `@pyreon/elements` or a component built on one of them.
  - Elements are changed in place, so focus, caret, scroll position and typed text stay, with the same exception.
  - `Component` and `PureComponent` have the whole lifecycle, `defaultProps`, `contextType`, refs to the instance, and `getDerivedStateFromError` / `componentDidCatch`. In `@pyreon/react-compat` they were stubs. An app without classes does not carry the code.
  - `useInsertionEffect`, refs and `useLayoutEffect` run when the DOM of the whole update is in place, before the browser paints. `useEffect` runs after them, in a microtask.
  - An error in an update reaches the nearest error boundary. What a boundary takes also reaches `registerErrorHandler`, once.
  - State set several times in one handler renders once, and not at all when it ends where it was. A component that sets state on each render is stopped after 50 renders in a row, with an error.
  - `useSyncExternalStore` reads with the `getSnapshot` of the last render, `useImperativeHandle` takes a function as its ref, and a context has a `Consumer`.
  - `@pyreon/preact-compat` has `useInsertionEffect` and `useSyncExternalStore`, and `render` into the same container updates the tree.

  What to check when you update:

  - State you lifted up, or a `key` you changed, only to survive a parent's render is no longer needed.
  - Code that relied on a child starting new with each render of its parent needs a `key` that changes.
  - `useEffect(…, [])` of a child runs once, no longer with each render of its parent.
  - Preact: `useErrorBoundary` returns `[error, reset]` as in `preact/hooks`. It used to take a handler that returned `true` and to return nothing.
  - Preact: give a context its value with `<Context.Provider value>`. `provide()` and `withContext()` of `@pyreon/core` take contexts made with `createContext` of `@pyreon/core`.

  `Show`, `Switch` and `Match` of `@pyreon/core` are marked with `nativeCompat`, so every compat layer passes them through. `defaultValue` and `defaultChecked` reach the element as they are written.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README examples of the test audit, `diagnoseError` and the transform options compile.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component or a `<For>` row that returns a fragment keeps every element of the server's page when it is hydrated. An element behind a component with the same tag, as in `<><Tag /><b>{name()}</b></>`, takes its own node and follows its signals, also in a condition.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A static build fails when a page is missing.** With `mode: 'ssg'`, `zero build` ends with a non-zero exit code when a page could not be prerendered. It still writes every other page and prints every error first. Before, it ended with exit code 0, so a CI job could deploy a site without the page. ([#5414](https://github.com/pyreon/pyreon/issues/5414))

  - An error that an `<ErrorBoundary>` caught counts as a failure, also on a page that answers `notFound()` and on the 404 page.
  - The build also fails when it cannot write any page: `ssg.paths` is empty or not an array, or `index.html` is missing.
  - Not a failure: a `redirect()`, a `notFound()` from a loader, a guard or a component below a `<NotFoundBoundary>`, and a page for which `ssg.onPathError` returns HTML.
  - The error report moves out of the output folder, to `node_modules/.cache/pyreon-zero/ssg-errors.json`. The build prints the path.

  **The same rule for every adapter: with a server the build goes on, without one it fails.**

  - In `mode: 'ssr'` and `'isr'` the server renders a page that could not be prerendered. The HTML from `ssg.onPathError`, and the not-found page at a path whose loader answers `notFound()`, are therefore no longer written there.
  - The `static` adapter has no server. With `mode: 'ssr'` or `'isr'` it now fails and names the pages that need a server. A page with `renderMode = 'spa'` gets the client shell, as in `mode: 'ssg'`. An adapter of your own can say the same with `filesOnly: true`.

  **How to upgrade:**

  - Fix the page the build names, or return the HTML to publish in its place from `ssg.onPathError`.
  - When `getStaticPaths` throws, fix it, or catch the error inside it and return the pages you can build. `onPathError` is not called for it.
  - Give a component that throws `notFound()` a `<NotFoundBoundary>`, or throw it from the route's loader.
  - With `adapter: 'static'`, set `mode: 'ssg'`. The default mode is `'ssr'`.
  - Remove a CI step that looked for `dist/_pyreon-ssg-errors.json`; the exit code replaces it.

  A dynamic route without `getStaticPaths` still only prints a warning. One whose `getStaticPaths` returns `[]` now prints a line and still passes.

  **API routes are no longer listed as pages.** Files in `src/routes/api/` are left out of `sitemap.xml` and get no prerendered page. `llms.txt` lists them under "API endpoints". A build without a server prints that nothing answers them and leaves them out of `llms.txt`. Middleware does not change: a layout's `middleware` still covers the API routes below it. ([#5415](https://github.com/pyreon/pyreon/issues/5415))

  **Not-found pages are not listed as pages.** A path whose loader answers `notFound()`, or that matches no route, is left out of a sitemap built with `useSsgPaths`, and a server answers it with status 404 instead of the prerendered file. The sitemap plugin now reads the route files from Vite's `root`. Prerendered pages are served from files on Node and Bun also when `useSsgPaths` is on.

  **`_pyreon-ssg-paths.json` is written only in a build with a server.** It lists the prerendered pages for the server and its adapter, and is no longer copied into the client folder. A build without a server does not write it.

  **With a server, an adapter is called once, with `kind: 'ssr'`.** Before, an app with a prerendered page first got a call with `kind: 'ssg'` too. An adapter of your own needs no change if it handles `kind: 'ssr'`.

  **A failed client build shows its own error only.** The steps after it no longer run: no server bundle from older files, no summary, and with `mode: 'spa'` and `pwa` no second error about `sw.js` in place of the first.

  **`pwa` with `mode: 'spa'` accepts an absolute `build.outDir`.** The service worker was written to a path below the project root, and the build failed.

  **`adapter: 'deno'` works by name.** The config check refused it, although `denoAdapter()` worked.

  **The build summary counts prerendered pages only.** It no longer counts the client shell as a page, or a page from `ssg.onPathError` as failed. ([#5427](https://github.com/pyreon/pyreon/issues/5427)) An `ssr` or `isr` build now also prints the error when `getStaticPaths` throws and no other page is static.

  Upgrade: manual — fix each page the build names or return its HTML from `ssg.onPathError`, set `mode: 'ssg'` with `adapter: 'static'`, and stop reading `dist/_pyreon-ssg-errors.json`.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled element whose root tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) is now built in the namespace of the parent it goes into, as `h()` builds it and as the browser reads the server markup. Before, it was always HTML. An SVG tooltip component that returns `<title>` and is used in a `<circle>` showed no tooltip, a link component in an `<svg>` was not drawn, and hydration reported a `title` mismatch and built the node again.

  - One component can now be used in a `<div>` and in an `<svg>`. This holds for components, child functions, `<For>` rows, keyed `.map()` rows, conditions, fragments, `<Show>` content that is shown again, collapsed rocketstyle links, and for hydration.
  - A link or a `<title>` that you hand over in a prop or keep in a `const`, and that shows a value, from props for example, is still built where its JSX stands: outside an `<svg>`, or when every use of that `const` is in a `<foreignObject>`, it is an HTML element, and the development build warns when it goes into an `<svg>`. Pass a function: `<Icon title={() => <title>{props.label}</title>} />`.
  - An element with content that cannot be in SVG (`<a><span>`) is HTML.
  - `<svg><a href="#"><span>x</span></a></svg>` no longer loses the `<span>`.
  - Content that is mounted in an `<svg>` while a `<Suspense>` holds it off the screen is SVG.
  - The development build warns when a component is called as a function, kept in a variable and then put under a parent of the other kind. It also warns when a template with a literal `<svg>` or `<math>` root lost an element to the parser.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<title>` or a `<textarea>` with an expression, a component or a `<Suspense>` in it no longer shows `<!--$-->` as text, in a page from the server and in the browser. Whatever is rendered in one is its text.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The error for a TypeScript without the parser API names the cause, an override that forces TypeScript 7 on `@pyreon/compiler`, and how to remove it. It no longer asks you to keep your project below TypeScript 7.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A write counts as a write in every form: `n!++`, `(n as number) = 6`, `[n] = [6]`, `for (n of list)`.

  - `pyreon plain --write` leaves a signal binding alone that is written by destructuring, a `for` loop, `++` or through a type cast. It produced code that does not parse, such as `[signalOf(count)] = …` ([#5544](https://github.com/pyreon/pyreon/issues/5544)).
  - A props parameter that is written through a type cast, `(p as Props) = next`, compiles like one that is written directly.
  - The native compiler no longer turns `((n as any)!) = 6` into an assignment to a call when `n` has the name of a signal.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`revalidateHandler`: a call says what happened.** The API route for "this page has changed" webhooks is now called `revalidateHandler` (it was `vercelRevalidateHandler`, and works on every host with a server). It answers `{ accepted: true }` only when the next visitor gets a fresh page, or when your host took the request.

  ```ts
  // src/routes/api/_pyreon-revalidate.ts
  import { revalidateHandler } from '@pyreon/zero/server'
  import { server } from '../../entry-server'

  export const POST = revalidateHandler({
    onRevalidate: (path) => server.revalidateNow(path),
  })
  ```

  - `onRevalidate` is required, and it returns what happened: the result of `revalidateNow` or `revalidateTag`, a `Response`, or `true` / `false`.
  - The handler takes the context of the API route, so `export const POST = revalidateHandler(…)` works as written.
  - A path passes when its page exports `revalidate`, and not `0`. The handler asks the same function as the page cache of the server. Pages that are rendered on request are included now.
  - The build no longer writes `_pyreon-revalidate.json`.
  - An error in `onRevalidate` answers 500 without its text. The text is in the server log.

  **`Adapter.revalidate(path)` answers `{ accepted }`** instead of `{ regenerated }`. It says that the host took the request, which is all that a host reports.

  **The build names prerendered pages that export a `revalidate` time.** Such a page is a file, so the time has no effect. Use `renderMode = 'isr'`, or `revalidate = false` and a new deployment when the content changes.

  Upgrade: codemod zero-revalidate-handler

  The codemod renames the import. The type checker names what is left to do by hand:

  - Export the server from `src/entry-server.ts` (`export const server = createServer({ … })`), pass `onRevalidate`, and return the result of `server.revalidateNow(path)`.
  - Pass the context instead of the request: `handler(ctx)`, not `handler(ctx.request)`. Or export the handler directly.
  - Remove `manifestPath`.
  - Read `accepted` instead of `regenerated` or `revalidated`.

## 0.59.1

### Patch Changes

- [#5567](https://github.com/pyreon/pyreon/pull/5567) [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute name that starts with `on` is treated as an event handler everywhere, in the browser, on the server and in compiled templates; ordinary words such as `once` or `online` are written as before.

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose` and the MCP `diagnose` tool explain the server's message about an async part of a page that failed.

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose` and the MCP `diagnose` tool explain the server's message about an error handler that threw.

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose` and the MCP `diagnose` tool explain the router error for guards and blockers that keep adding more of them.

- [#5560](https://github.com/pyreon/pyreon/pull/5560) [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose` explains the error of a list that cannot move a row because the node at the end of the row is gone.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The URL guard decides on the string that is written. A URL attribute (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`, `xlink:href`) is converted to a string once, the guard decides on that string, and that string is written. `h()` and compiled templates in the browser, both server renderers, `@pyreon/head`, react-compat's resource hints, `<WebView>` when its `reloadKey` changes, and zero's `<Script>` all use the same function. A refused URL means no attribute, on the first render and on an update, in the browser as on the server. zero's `<Script>` reports a refused `src`, which includes every `data:` URL, through `onError` and loads nothing; inline code goes into its `children`. A `TrustedScriptURL` with an allowed text is written as the object it is.

  A URL constant in JSX is checked by the same guard in the browser as on the server, and a compile-time `vbscript:` URL is treated like `javascript:`.

  Event-handler attribute names are recognised in any case, so `ONLOAD` is treated like `onload`. Such a name is left out in the browser as it is on the server, with any value, and a function under it is not called (use `onClick`). A name that is not a handler, such as `once`, is still an ordinary attribute.

  A camelCase handler behind a getter (`get onClick()`) is attached as a listener and runs on the event. It is no longer called at mount.

  `protocol`, `host`, `hash` and the other parts of a link's URL are plain attributes on `<a>` and `<area>`, as the server writes them. `outerHTML` and `outerText` are not props: they replace the element itself, so no renderer writes them, from JSX or from a spread. In development the browser logs a warning that names the props for content.

  A sanitizer registered with `setSanitizer()` is used by the `innerHTML` prop in every browser.

  `@pyreon/head` writes the same attributes in the browser as on the server: `true` is an empty attribute, and `false`, `null`, `undefined` and a refused URL mean no attribute, also on a tag that already has it.

  `@pyreon/primitives` and `@pyreon/zero` need the exact `@pyreon/core` version they are released with, as `@pyreon/runtime-dom` does. Update the `@pyreon/*` packages together.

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

## 0.59.0

### Patch Changes

- [#5203](https://github.com/pyreon/pyreon/pull/5203) [`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function held in a name and passed as an attribute, `class`, `style` or `dangerouslySetInnerHTML` now stays live in a compiled template, as it does on the `h()` path. `title={f}` with `const f = () => size()` was set once and never updated; `class={props.cls}` with a function-valued prop wrote `class=""`, and a function `style` or `dangerouslySetInnerHTML` was dropped.

  In static position the compiler now emits `_setAttrStatic`, `_setClassStatic` or `_setHtmlStatic` (new `@pyreon/runtime-dom` exports) for any value that may be a function, and `_setStyleOnce` binds a function value. These bind a function live and set any other value once. Values that can never be functions (literals, templates, object and array literals, unary and binary operations, pure calls, and conditionals of these) keep the plain setters. `_setClass`, `_setStyle` and `_setHtml` now call a function value instead of treating it as data. Event handlers, `ref` and component props are unchanged.

  The live binding a static-position setter starts is owned by its TEMPLATE: the setter returns its disposer and the compiled template's cleanup runs it, like a reactive binding's. Before, such a binding registered with the surrounding component scope, which a `{() => cond() ? <p …/> : …}` arm or a `{() => list().map(…)}` re-run does not have, so every re-run left a binding running on a detached node, and all of them kept running after unmount. This also fixes the same leak in `_setPropStatic` (`checked={isOn}`), `_setChild` and `_setChildAt` (`{label}` as a child, a VNode child, `a{f}b`), which leaked on earlier versions too. A static value that can never be a function or mount anything keeps a plain statement and adds nothing to the cleanup. A setter that bound nothing returns a shared no-op, which the template cleanup helpers drop, so a template whose static values are not functions (`class={styles.box}`, `title={row.label}`) registers no cleanup, as before.

  Templates compiled by an earlier `@pyreon/compiler` (for example a library published with its own precompiled `lib/`) ignore the disposer these setters now return, so on this runtime a function or VNode they pass to a static attribute or child is no longer cleaned up with the component: rebuild such code with the matching compiler, since `@pyreon/compiler` and `@pyreon/runtime-dom` are released as one version.

- [#5201](https://github.com/pyreon/pyreon/pull/5201) [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode now treats a write through a TypeScript assertion or parentheses as a write to the state, on both compiler backends: `(count as any) = 1`, `count! = 1`, `(count satisfies number) += 1`, `(<any>count) = 1`, `(count) = 1`, `(count as any)++` and wrapped destructuring targets such as `[(count as any)] = xs` all become `.set(…)`. They used to compile to code that does not parse (`(count() as any) = 1`), overwrite the variable holding the signal (`(<any>count) = 1`), or drop a parenthesis (`(count) = 1`). A wrapped for-in / for-of head, or a wrapped write to imported state, is left as written with the same warning as the bare form. A read through `<T>` (`<number>count`) is now rewritten too.

  A parameter default no longer sees a `var` or function declared in the function's body: `function f(a = count) { var count = 1 }` reads the plain state, as JavaScript does.

  A destructured props pattern is kept as written, with a warning, when live `props.*` reads would compute something else: a prop that is written in the function (`a = 2`, `(a as any) = 2`, `(a!)++` — the output used to reference the removed local; `rest = {}` on a `...rest` local, which used to write the emitted `const`), a body `var` that re-declares a prop (`var a; return a` or `if (c) { var a = 1 } return a` used to lose the prop's value; such a `var` starts with it), or a default whose pasted text reads a name re-bound where the prop is read (`{ a = count } … var count = 1`, or `{ a = count, b = a }` read under `(count) => b`, used to read the inner `count`, not the outer state; a closure parameter named `props` used to be read as the props object). Its props are then read once, not live, and the warning names the binding, the reason and one action (write a local copy, rename the `var`, or rename the inner binding); components without such a collision compile exactly as before (`{ a, b = a }` read under `(a) => …` stays live).

- [#5255](https://github.com/pyreon/pyreon/pull/5255) [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A file that binds its own `parseInt`, `Math`, `JSON` or another name the compiler treats as a pure global call no longer gets that call set once. `parseInt('abc')` or `Math.max(1, 2)` with literal arguments counted as a static value even when the file declared, imported or took a parameter of that name; a local one returning an accessor was set once and never updated, while the h() path bound it live. The static-call shortcut now applies only when the file never rebinds the root name (a member read like `Math.max` or a call is a use of the global; a declaration, import, parameter or rest element is a rebinding) ([#5244](https://github.com/pyreon/pyreon/issues/5244)).

  Both backends read JS whitespace (NBSP, `\v`, U+FEFF, U+2028, …) and comments the same way in this check, so a declaration like `function /* c */ parseInt(…)` counts as a rebinding, and the two backends emit identical output.

- [#5251](https://github.com/pyreon/pyreon/pull/5251) [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - compiler: a parenthesised sequence expression keeps its parentheses in every compiled sink, in both backends. `data-s={(a, b)}` compiled to `_setAttr(el, "data-s", a, b)`, which set `a` and dropped `b`; JS gives `b` ([#5215](https://github.com/pyreon/pyreon/issues/5215)).

  compiler: `String(…)`, `Number(…)` and `Boolean(…)` count as pure coercions only when the file never rebinds the name. A file-local `String` that returns an accessor was set once and never updated; it is now bound live, as through `h()` ([#5217](https://github.com/pyreon/pyreon/issues/5217)).

  runtime-dom: a custom element gets one property-or-attribute rule on both paths, compiled and `h()`. A property when the value is an object or function, or when the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself); otherwise an attribute (removed for null/undefined/false), so an element that reads `observedAttributes` sees it; hyphenated names are always attributes, and so is `tabindex` (the property is `tabIndex`). Behaviour change on the `h()` path: it used to set every non-`data-`/`aria-` prop on a hyphenated tag as a JS property, so an attribute-only element never saw `count={1}` or `tabindex={1}`; those are now attributes. That includes an element defined after mount with a property-only API: until it is defined, a primitive goes to the attribute (main's h() set a property), and its properties take over from the first update after `customElements.define`. The compiled path used to stringify an object into an attribute; it now sets the property ([#5216](https://github.com/pyreon/pyreon/issues/5216)).

- [#5296](https://github.com/pyreon/pyreon/pull/5296) [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component whose root is a bare MathML element (`<mi>`, `<mrow>`, `<semantics>`, …) now renders MathML elements on the client. Before, its compiled template was parsed as HTML, so the root and everything below it were `HTMLUnknownElement`s in the XHTML namespace. That included an `<mi>` returned by an `ErrorBoundary` or `Suspense` fallback under `<math>`, and hydration re-mounted the server's correct nodes. The compiler now marks such a template from its root tag (`_tpl` flag 4), and the runtime parses it inside a `<math>` wrapper, as it does for bare SVG roots with an `<svg>` wrapper. Text integration points (`<mi>`, `<mtext>`, …) and an HTML-encoded `<annotation-xml>` keep their HTML children HTML. A JSX hole under a MathML-only element now follows its parent's namespace, as one under `<math>` already did. An element whose child the HTML parser would move out of SVG or MathML content (an HTML element such as `<div>` or `<span>` directly under `<mrow>` or `<g>`, or any child of an `<annotation-xml>` whose `encoding` is an expression) is now built with `h()`, so that child stays where it was written; before, a template could drop it. In development, `_tpl` warns when parsing a foreign template moved part of it out. Server output is unchanged.

- [#5236](https://github.com/pyreon/pyreon/pull/5236) [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: a component nested in another component no longer shadows the outer one's props. Each destructured props pattern gets the first of `props`, `__props`, `__props2`, … that is bound nowhere in the function (declarations, parameters and catch bindings) and in no enclosing scope, so `function A({ x }) { const B = ({ y = x }) => <i>{y}</i> }` reads A's `x` inside B instead of `undefined`. A prop read under a closure or catch binding named `props` now stays live instead of keeping the pattern. Every parameter is now in scope for every parameter default (a later one in its TDZ, as in JS), so `(props = { icon: count })` or `(g = () => count, count = 1)` no longer reads an outer binding of that name. A props default that reads a binding not yet initialized where JS evaluates it (a later parameter, the pattern's own or a later key, its rest — `function C({ a = b }, b)`, `({ a = c, c })`), outside a function that is not immediately invoked, now keeps the pattern as written with a warning, so the output throws the same TDZ `ReferenceError` JS throws when the prop is missing; before, a default reading the same pattern's later key or rest read a value instead.

- [#5275](https://github.com/pyreon/pyreon/pull/5275) [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode keeps a destructured props pattern as written (with the "read before it is initialized" warning) when a default reads a later parameter, its own or a later key, or the rest inside a function passed to a call, `new` or tagged template, or used as one: `{ a = [1].map(() => b)[0] }, b`, `{ a = (() => b).call() }, b`, `{ a = call(() => b) }, b`, ``{ a = tag`${() => b}` }, b``. JavaScript throws a `ReferenceError` there when the prop is missing; the live rewrite returned a value instead. A closure that is the default value, or sits in an object or array literal that is, still reads its props live. A closure passed to a call that only stores it (`{ a = computed(() => b) }, b`) is now read once, with the warning.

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

## 0.58.0

### Minor Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New check for an element that spreads the `register(…)` of a `@pyreon/form` binding (`useForm`, `useFormContext`, `useField`) and also sets `id` (`<input id="email" {...form.register('email')} />`). `register()` returns its own `id`, which `labelProps()` and focus-on-error use: with the spread last a `<label for>` points at nothing; with `id` last, `labelProps().for` and `focusFirstError` miss the field. Another library's `register` (react-hook-form's, in a compat project) is not reported. `detectPyreonPatterns` (MCP `validate`, `pyreon doctor`, `pyreon check`) reports it as `register-spread-with-id`, and `@pyreon/lint` adds `pyreon/no-id-with-register-spread` to `recommended` (145 rules). Both suggest `<label {...form.labelProps('email')}>` (`field.labelProps()` for a `useField` binding). The `register()` API is unchanged.

### Patch Changes

- [#5127](https://github.com/pyreon/pyreon/pull/5127) [`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode now rewrites a read of plain state (`count` → `count()`) in more positions, on both compiler backends: destructuring and parameter defaults (a destructured props default's own reads too), computed keys, decorators, class fields, `accessor` fields, abstract members and static blocks, `import()` options and `#p in x`. The JavaScript and native pre-passes used to disagree on four of them. These positions read the value once, where they are evaluated; to pass the signal itself, use `signalOf(count)`. A decorator that gains a call is parenthesized (`@count.x` becomes `@(count().x)`).

  Name resolution follows strict-mode JavaScript, as TypeScript resolves it. A function declaration (a body-less `declare function` or overload signature included) shadows plain state of the same name in its own block — also when it is declared after the read — and nowhere outside that block. A named function or class expression shadows it inside itself.

  Plain Mode does not rewrite reads inside `namespace` / `module` bodies or `enum` initializers: write `count()` there.

- [#5143](https://github.com/pyreon/pyreon/pull/5143) [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router data path fixes.

  - A client navigation's data request sends the page's query as written (`?tag=a&tag=b`, `?flag`), and the same for `from`; zero's data endpoint gives the server loader a `request` with the page's URL and the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load ([#5095](https://github.com/pyreon/pyreon/issues/5095)).
  - A guard or route middleware whose lazy chunk is stale after a deploy loads the target as a document (the first navigation reloads once), like a stale `validateSearch` chunk, and so does a lazy loader whose chunk is stale (a `revalidate()` reports it and keeps the data); any other client guard throw is reported through `onError` and still cancels the navigation. Server behaviour is unchanged ([#5103](https://github.com/pyreon/pyreon/issues/5103)).
  - zero's data endpoint parses the target once, as the page URL, and every reader gets that URL: the route-middleware gate, the router's guards, `useRoute`, the loader context, the server loader's `request` and `currentRequest()` (the endpoint runs the loaders in the page request's scope). Only the `fetch` headers differ from a full page load: `Accept`, `Sec-Fetch-*`, `Referer`. A target (or `from`) holding a raw control character or a trailing space, which URL parsing drops, is refused with a 400: the guard could otherwise approve `role=adm\nin` while the loader read `role=admin`.
  - A navigation the framework starts and nobody awaits (`RouterLink`, zero's `<Link>`, a locale switch, `<Form>`'s redirect and revalidate) that fails is reported once through `onError` (or the console), never an unhandled rejection.
  - A `revalidate()` the server refuses no longer keeps the old data on screen: a guard denial (403/404), a guard or middleware failure, a middleware's `{ document: true }` envelope (401/403), or an HTML page instead of data (a sign-in page, a redirected fetch) reloads the page once per URL per minute, never over a navigation in flight; otherwise the route shows its error state until data comes back or a navigation commits. A server failure (the loader failed, which the endpoint now marks with `failed: "loader"`; any other 5xx that names no failed step, such as a proxy's 5xx page or a gateway's JSON error; the network) keeps the data, reports through `onError` and rejects `revalidate()` ([#5130](https://github.com/pyreon/pyreon/issues/5130)).
  - A guard or route middleware that throws on the first client navigation is reported once and shows the route's error state instead of a blank page; on later navigations a route middleware throw is reported and cancels, like a guard's.
  - `pyreon doctor diagnose` explains the new messages.

- [#5140](https://github.com/pyreon/pyreon/pull/5140) [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Navigation safety: guard push loops on the server stop at the redirect cap, the initial gate opens with the path, and `loading()` always returns to false.

  - **On the server, guards that navigate each other no longer loop forever ([#5112](https://github.com/pyreon/pyreon/issues/5112)).** During a server request a navigation started while another one runs (a `router.push()` / `router.replace()` from its guard, route middleware, route `redirect` function, loader or `afterEach`) belongs to that navigation's redirect chain, so it meets the existing cap of 10 redirects. Before, each push started a fresh count: two guards that push each other (or a guard that pushes its own route) looped in microtasks, pegged a core and starved every timer of the process. Past the cap the request fails (`preloadRoute` / `renderPage` reject, so the host answers 500 with `no-store`; `runServerLoaders` answers `guardError`). The navigations a guard starts now run inside the request: the answer (a redirect to where the chain ended) waits for them, and nothing keeps running after it.
  - **What is capped on the client is unchanged: returned redirects only.** A chain of more than 10 redirects that guards, middleware, loaders or route `redirect` functions RETURN is cancelled, and is now also reported (`onError` receives an `Error`, "more than 10 redirects in one chain"; before it only logged in dev). A navigation the client starts with `push()` / `replace()` always starts its own count, as before: app code legitimately navigates from navigations (an `afterEach` that normalises the URL, a run of `replace()` calls), and no timing rule tells those from a loop. Guards that `push()` each other on the client still loop, as before ([#5146](https://github.com/pyreon/pyreon/issues/5146)); return the path instead.
  - **A guarded layout never renders before its guard's redirect ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** On an SPA cold start the commit opened the initial gate before it moved the path, so for one render `<RouterView>` mounted the refused route's components. The gate, the initial error state, the tab stacks, the not-found state and the path now change in one batch.
  - **`currentRoute()` never exposes a refused or not yet approved initial route ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** While the initial gate is set, `currentRoute()` / `useRoute()` carry the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) no longer shows a denied route's title over a blank view. For a route with guards, middleware, a `redirect` or a lazy `validateSearch` the gate is set from `createRouter`; guards added later with `router.beforeEach()` set it when the initial navigation starts.
  - **`loading()` / `useTransition()` return to false after every navigation ([#5104](https://github.com/pyreon/pyreon/issues/5104), [#5109](https://github.com/pyreon/pyreon/issues/5109)).** A throw from a route `redirect` function, a blocker, route middleware or the commit no longer leaves the count up, and a lazy route component loading in `<RouterView>` no longer counts as a navigation (it left `loading()` true for the page's life).

  Upgrade: code reading `useRoute()().meta` or `matched` outside `<RouterView>` before the initial navigation is approved now sees an empty `meta` and no records until it is. A guard that navigates should return the path instead of calling `push()`.

  `pyreon doctor diagnose` explains the redirect-cap message.

  Dev SSR (`renderPage({ bailOnUnmatched })`) and zero's dev error overlay read the route at the path, so a guard-denied page is not answered as unmatched.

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

## 0.57.0

### Minor Changes

- [#5041](https://github.com/pyreon/pyreon/pull/5041) [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled conditional child is now kept while its condition's truthiness is unchanged: `{T ? A : B}`, `{T && A}` and `{() => (T ? A : B)}`, when building each branch makes no read the compiler can see (lowered to the new `_cond` helper, both backends). Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7.

  The proof is conservative. A value the compiler defers (a reactive prop, a `() =>` child or attribute, a template binding) is fine. A value evaluated while the branch is built (an attribute or child the compiler leaves bare, `key` / `ref` / `on*`, a static component prop) may only be a literal, a template literal or an operator over those, a local / parameter / import used as a value, a function, array or object literal of such parts, or JSX that passes the same rule. Any member access (`store.label`, `row.id`, a getter), call, `new`, `await`, tagged template, optional chain, spread, `in` / `instanceof`, or a member tag (`<ui.Panel/>`) in such a position keeps the previous `_mountSlot` emit, because the compiler cannot see whether it reads a signal through a store proxy or a getter. The compiler refuses every SYNTACTIC read in those positions; a read hidden behind coercion of a user object is not detected: an operator, a template literal or a text child converting an object whose `toString` / `valueOf` / `Symbol.toPrimitive` reads a signal (`title={'$' + p}`, `{`${p}`}`) is evaluated once, so the kept branch does not update where `_mountSlot` re-ran. Workaround: make the read a call (`{String(p)}` is a call, so the branch is not lowered) or read a signal.

  **What lowers:** a branch lowers when everything evaluated while it is built is a literal, a plain identifier (a local, a parameter, an import), a function / array / object literal of those, or JSX that passes the same test. Signal calls in props and children (`label={row.label()}`, `{count()}`) are wrapped by the compiler and are fine. **What does not:** an eager member read such as `id={row.id}` or `title={store.label}`, a call or `new` in `key` / `ref` / `on*`, or a member tag such as `<ui.Panel/>` keeps today's `_mountSlot` behaviour (the branch is rebuilt on every re-run).

  Any other shape also keeps the previous `_mountSlot` emit and still rebuilds on every re-run of anything the expression reads: `||` and `??` arms, nested ternaries, branches that are a call or an identifier, an `async` arrow child, conditionals inside SVG/MathML content, and accessors written by hand with `h()` (`h('div', null, () => c() ? h(A) : h(B))` rebuilds, while the same arrow written in compiled JSX keeps its branch). Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

  The boundary subscribes to the test before any binding of the branch it builds, on a client mount and after hydration, so a flip tears the branch down before its own bindings see the new value: `{user() ? <b>{user().name}</b> : <i>none</i>}` no longer throws reading `null.name` when `user` goes to `null`. (Main's `_mountSlot` threw on this shape on a client mount.) User code in a branch that writes the condition while the branch is being mounted or adopted (a `ref`, a component's setup or `onMount`, a binding) settles on the written branch, with one branch in the DOM, on a client mount and after hydration alike.

  `<Show>` / `<Switch>` are unchanged: on a same-truthiness re-run `<Show>` keeps one or several compiled-template children and rebuilds a component child, an `h()` child (a self-closing `<input />`) and several children that include one; `<Switch>` rebuilds its picked branch, a templated one included. (The `@pyreon/core` change is documentation only: the `<Show>` reference no longer says a ternary is less efficient. The `@pyreon/lint` change is the description of the opt-in `no-ternary-conditional` / `no-and-conditional` rules, which said a ternary and `<Show>` lower to the same accessor.)

  A branch that throws while it is BUILT (its template's bindings throw) is retried on every re-run of the condition, as before. A throw while the built branch is MOUNTED (a component's setup) is reported by the mount, and the branch is retried when the condition flips, not on a change that keeps the same truthiness.

  Who this can affect: a component in a lowered branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup.

### Patch Changes

- [#5092](https://github.com/pyreon/pyreon/pull/5092) [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnose` explains a data request answered with a page ([#5084](https://github.com/pyreon/pyreon/issues/5084)): the router's refusal to load it as a document (the URL already on screen, a hash or memory router, a path that is not a plain same-origin path) and the `data endpoint returned HTTP 401` / `403` an older router threw for a refusing gate, with what to check in front of `/_pyreon/data`; and a `hasServerLoader` route on a router without the `serverData()` client.

  Upgrade: none

- [#5113](https://github.com/pyreon/pyreon/pull/5113) [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native (Rust) backend now compiles JSX in every syntactic position, as the JavaScript backend does. It used to leave JSX untransformed in parameter and destructuring defaults (for example `({ icon = <b>{count()}</b> }) => …`), TypeScript `namespace` and `module` bodies, decorator arguments, `extends` expressions, `accessor` fields, computed keys and a few other positions. That JSX then rendered without Pyreon's lowering and read its signals only once.

  The JavaScript backend no longer keeps a signal declared inside a TypeScript `namespace` or `module` body registered after that body ends, so a same-named reference later in the module is not auto-called. The native backend already behaved this way.

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends ([#5070](https://github.com/pyreon/pyreon/issues/5070)). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

  The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

  A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

  The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.

- [#5094](https://github.com/pyreon/pyreon/pull/5094) [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One reader for a route's `revalidate` export: `readRevalidateExport` / `revalidateExportProblem` (`@pyreon/compiler`, also on `@pyreon/compiler/fs-route-convention`) read the value from the AST, the number a literal denotes (`86_400`, `3_600 as const`, `0x3c`, `60.`) or `false`, also through `const revalidate = 60; export { revalidate }`, and say exactly what to write for `export let`, a re-export, a reference or an out-of-range value. `@pyreon/zero`'s route inliner and build manifest and `pyreon/revalidate-not-pure-literal` all use it, so lint and build cannot disagree. The rule and the `pyreon doctor` SSG audit no longer say a non-literal is "silently dropped": it is a build error in `@pyreon/zero`; the audit accepts `as const` / `satisfies` / parentheses around a number like the build does.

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

## 0.56.0

### Patch Changes

- [#5007](https://github.com/pyreon/pyreon/pull/5007) [`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `await` (or `yield`) in JSX is now compiled as a value evaluated once, where the async component body runs. `<List items={await load()} />` inside an async component used to become `_rp(() => await load())`, which does not parse, so the build failed; DOM attributes, children, `<Show when>`, class and style objects, text fusion and both SSR emits had the same problem. The awaited expression is no longer wrapped, and an element tree holding one stays on the `h()` path. A signal read inside the awaited expression is read once with it; an `await` inside a nested function (an async handler) is unchanged. The `<Defer>` inline rewrite skips a child holding an `await`, with a `defer-inline/suspending-child` warning.

- [#5013](https://github.com/pyreon/pyreon/pull/5013) [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnoseError` (and `pyreon doctor diagnose` / the MCP `diagnose` tool) explains two messages streaming SSR logs: a `renderToStream` `shellPrefix` / `interleave` hook that threw, and a streamed page's `useHead()` head that could not be serialized.

- [#5021](https://github.com/pyreon/pyreon/pull/5021) [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`'s server request scoping no longer ships to browsers. The package has two entries with the same exports, classes and types: the default entry installs the request scoping at load, and the `browser` export condition resolves a build without it (browser bundles: about 5965 B to 4915 B gzipped). The default entry is what Node, Bun and Deno resolve, Vite SSR and Vitest through `@pyreon/vite-plugin`, and Cloudflare / Vercel Edge / Netlify Edge through `workerd`, `worker`, `edge-light` and `deno`. A plain custom server needs no extra import.

  Behaviour changes:

  - `@pyreon/query`: a process that loads the browser build AND `@pyreon/runtime-server`, even indirectly (a server bundle or a test runner that resolved `browser`), now throws `[Pyreon] @pyreon/query's browser build is running on a server` from every `QueryClient` / `QueryCache` / `MutationCache` method, hook, `useQueryClient`, `dehydrate`, `defineQueryClient` getter and constructor, inside and outside requests, including in purely client-side tests in that process. On main such a setup was request-scoped. `diagnoseError` from `@pyreon/compiler` explains it. Setups that need action, each fixed by adding the `pyreon-server` export condition where that code is bundled or resolved:
    - esbuild `platform: 'browser'` for a Worker or server bundle: `conditions: ['pyreon-server']` (or `platform: 'node'` / `'neutral'`).
    - Rollup with `@rollup/plugin-node-resolve` `browser: true`: `exportConditions: ['pyreon-server']`.
    - webpack with a browser or webworker target for server code: `resolve.conditionNames: ['pyreon-server', '...']`.
    - `Bun.build({ target: 'browser' })` for a Worker: `conditions: ['pyreon-server']`, or `target: 'bun'`.
    - Vite `ssr.target: 'webworker'` WITHOUT `@pyreon/vite-plugin`: `ssr.resolve.conditions: ['pyreon-server', 'module', 'browser', 'development|production']`. With the plugin nothing is needed.
    - Jest with `testEnvironment: 'jsdom'` (or any DOM test runner that does not run through `@pyreon/vite-plugin`) whose suite loads `@pyreon/runtime-server`: `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }`. Vitest with `@pyreon/vite-plugin` needs nothing, whatever `--mode`.
  - `@pyreon/query`: the package's `exports` gain the conditions `pyreon-server`, `workerd`, `worker`, `edge-light`, `deno` and `browser`, and a `./browser` subpath. `sideEffects` now lists the default entry.
  - `@pyreon/query`, browser build only: `shareAcrossRequests` has no effect there, as before. Giving one cache to a `shareAcrossRequests` client and a request-scoped one no longer throws when both clients are built through the browser build before the default entry loads (it still throws on a server, and when either client is built after it).
  - `@pyreon/vite-plugin`: client builds keep Vite's default resolve conditions (`module`, `browser`, `development|production`) next to `bun`. Setting `resolve.conditions` to `['bun']` replaced them, so Pyreon client bundles resolved every dependency's server build instead of its `browser` build. Dependencies now resolve as in plain Vite, including their `development` builds in dev and `production` builds in a build.
  - `@pyreon/vite-plugin`: every non-client environment (Vite SSR on node and on `ssr.target: 'webworker'`) gets the `pyreon-server` condition. So does the client environment when Vitest runs Vite (detected from the runner: `process.env.VITEST` on a dev server, whatever `--mode`), because a DOM test suite may also render on the server. A build never gets it on the client, whatever its `--mode` or `NODE_ENV`. A webworker SSR target without Zero now resolves `@pyreon/query`'s default entry.
  - `@pyreon/reactivity`: new internal `_onRequestOwnerReader(fn)` (one-shot notification when `@pyreon/runtime-server` installs its request reader; every waiter runs even if one throws, then the first error is rethrown).

- [#5067](https://github.com/pyreon/pyreon/pull/5067) [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Middleware, API routes and server actions run in a request scope of their own, and middleware state never reaches the page ([#5012](https://github.com/pyreon/pyreon/issues/5012)).

  **Fixed.** `createHandler` and zero's `createServer` open a HANDLER scope for each request before any user code. Middleware, API routes, server actions and response hooks run in it, so what they use is per request: `defineStore` stores, a module-level `QueryClient`, `useCookie`, state-tree hooks, `provide()`, and effects (disposed when the response is produced). Before, they ran outside any request scope and wrote to the process-wide instance every other visitor read.

  The page render runs in its OWN scope, as before: its own stores, query cache, context, ids and styles. Nothing middleware put in its scope reaches the page. `ctx.locals` is the one channel from middleware to the page.

  Upgrade: manual — move data the page needs from stores or query clients filled in middleware into `ctx.locals` (leave keys unset for anonymous visitors), move data only a server island reads into `ctx.islandLocals`, read the socket address with `remoteAddress(req)` (dev warns once when code still reads `ctx.locals.remoteAddress`), add `islandLocals: {}` to hand-built `MiddlewareContext` objects in tests, wrap streamed non-SSE bodies that create effects in `holdUntilBodyEnds`.

  **Breaking changes and what to do instead:**

  - **A page that receives a value through `ctx.locals` is per-visitor.** When any key holds a value (not `undefined` / `null`; framework keys such as `cspNonce` excepted), every response of the request gets `Cache-Control: private` (added when absent; `public`, `s-maxage`, `proxy-revalidate` removed), loses every shared-cache header (`CDN-Cache-Control`, any `*-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`) and carries `x-pyreon-per-visitor: locals`; zero's ISR never serves it from the cache, never stores it and never shares its render. Before, such a page could be cached for, and served to, other visitors. Leave a key unset for anonymous visitors so their pages stay cacheable; read data that does not vary by visitor (a locale) from the request in the loader instead.
  - **`useRequestLocals()` returns a frozen snapshot** of `ctx.locals` taken when the render starts: each own enumerable key is read once then, a key added later is not seen, and writing to it throws. Type your keys by augmenting `RequestLocals` from `@pyreon/server`.
  - **A store or query client filled in middleware is not the page's.** Put the data in `ctx.locals` and seed the page's store from `useRequestLocals()` (recipe in the server docs: "Middleware scope vs page scope").
  - **Stores used as process-wide counters in middleware (a rate limiter) now reset per request.** Use a module-level `Map` or an external store.
  - **`ctx.locals.remoteAddress` is no longer set.** Read the socket address with the new `remoteAddress(req)` from `@pyreon/server`. A custom rate-limit `keyFn` still reading it gets `undefined` (every caller in one bucket); dev warns once with a `[Pyreon]` message.
  - **`MiddlewareContext` has a new required field, `islandLocals`.** Hand-built contexts (tests) add `islandLocals: {}`; zero's `createTestContext` sets it.
  - **Data in `ctx.locals` makes a server-island page's shell per-visitor too.** Put data only an island needs in the new `ctx.islandLocals` (read with `useIslandLocals()` inside the island): the page never receives it, so the shell stays cached and shared, and the fragment that receives it answers `private, no-store`. zero's session with data is page data and marks the page.
  - **zero's `getContext(ctx)`** keeps its bag outside `ctx.locals` (keyed by the request), so the page no longer sees it.
  - **`renderToString` / `renderToStream` called from middleware or an API route** (an email) start from a fresh scope and no longer see the caller's state; pass what they need as props. Inside `runWithRequestContext` or a render they inherit as before.
  - **A streamed body (other than `text/event-stream`) that creates effects while it is sent** needs the new `holdUntilBodyEnds(response, request)`: the handler scope otherwise ends when the handler returns (dev warns when an effect is created on an ended request).

  **New:** `ctx.islandLocals` / `useIslandLocals()` / `IslandLocals` (`@pyreon/server`), the fragment-only channel above. `renderServerIslandFragment(name, props, locals, islandLocals)` takes it as a fourth argument.

  **Also fixed:**

  - An outer `createISRHandler(createServer(...))` or `createISRHandler(createHandler(...))` decided before any middleware ran: a signed-in visitor could be served the shared page, and a HIT replayed the headers the first visitor's middleware set ([#5072](https://github.com/pyreon/pyreon/issues/5072)). Both entries now expose their middleware phase, and `createISRHandler` runs it in front of its cache, as `mode: 'isr'` does: middleware runs once per request (a HIT too), visitor data bypasses the cache, a HIT carries its own request's middleware headers, and response hooks run on every response.
  - zero's ISR gate (the middleware in front of the cache in `mode: 'isr'`, and now in front of an outer `createISRHandler`) never called `onError`: a middleware failure there was only logged, and `ctx.reportError` behind the cache reached nothing. Both now reach `onError` as in `createHandler`.
  - Behind an outer `createISRHandler(createServer(...))`, endpoints (API routes, `/_pyreon/data`, fragments, actions) and non-GET/HEAD requests skip that cache and go straight to the server's handler, as `mode: 'isr'` routes them around its own.
  - A nested `createISRHandler(createISRHandler(...))` keeps the front (middleware once, in front of the outer cache). New `keepCacheFront(wrapper, handler)` (`@pyreon/server`) forwards it through a wrapper function of yours; without it, dev warns that the wrapper hid the middleware from the cache.
  - A server island that calls `useIslandLocals()` answers `private, no-store` even for a visitor with no island data: its anonymous render shares the fragment URL with a signed-in visitor's, so its own `cache` would let a browser or CDN replay it.
  - `createServer({ notFoundComponent })` without a `_404` route answered its 404 page before any middleware ran (API routes, middleware answers and POSTs to unknown paths got the 404 page, without security headers). It now runs last in the middleware chain, only for a GET/HEAD that matches no route; a POST to an unknown path gets `405` like any other page path.
  - `zero dev` marks a page whose locals carry visitor data per-visitor (`private`, shared-cache headers removed), as production does.
  - `holdUntilBodyEnds` dropped a `Blob` body's Content-Type on Bun (the headers are now copied before the body is read); a held body with no Content-Type warns in dev.
  - `createISRHandler` no longer fails at startup on a runtime without `AsyncLocalStorage.snapshot()`: revalidation then runs outside every Pyreon request scope (other `AsyncLocalStorage` stores, such as a tracing span, are the caller's there).

  - A request opened before `@pyreon/store`, `@pyreon/storage` or `@pyreon/state-tree` first loaded (a lazy route chunk importing it) shared the process-wide registry with every other request in flight. The registries now resolve through the active request on every access.
  - ISR stored the headers the first visitor's middleware set (`x-user: alice`) and replayed them to later visitors. It now stores the page without them; each request's own are applied on top of a cached page.
  - ISR background revalidation ran inside the triggering visitor's async context (request scope, tracing spans, any `AsyncLocalStorage`). It now runs in the context the ISR handler was created in.
  - `renderPage` accepts a function that creates the router, so the router is created inside the render's own scope; `createHandler` and zero's data endpoint use it.

## 0.55.0

### Minor Changes

- [#4796](https://github.com/pyreon/pyreon/pull/4796) [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiled refs now run after their element's children and attributes, as `h()` refs do, and a `ref` passed inside a spread (`<div {...props}>`) follows the same order ([#4764](https://github.com/pyreon/pyreon/issues/4764)). A ref that cleared its element made a client mount throw when the template had a slot placeholder, a static child overwrote what a ref added, a ref read an empty computed `class`, and during hydration a ref saw server content before it was adopted.

  Migration: a compiled ref (literal or spread-carried) that read its element's children or attributes used to see the template's placeholders and the attributes not yet computed; it now sees the mounted content, as on the `h()` path. A child's ref fires before its parent's. In a compiled template every ref fires once the whole template is built. Layout reads still belong in `onMount`. Recompile libraries that ship compiled output: `_applyProps` / `_bindSpread` without the new third argument keep the old immediate ref. The other way round does not work: output from this compiler needs this `@pyreon/runtime-dom` (it calls the `.r()` the new third argument returns). The two packages are in the same fixed version group, so installing matching versions guarantees it.

  Hydration also recovers from a server/client divergence without leaving its range:

  - A `<For>` whose server block is missing no longer deletes past its range. Inside a reactive range it took the range's boundary and every later sibling, and hydration threw.
  - An accessor, a `<For>` or a static element after a divergent static child adopts its own server output (rows and typed inputs keep their identity) instead of taking the stale node as content and re-creating the later siblings.
  - A compiled slot holding a static value removes the server nodes the value did not claim. A value that renders nothing without running code (`null`, `false`, `undefined`, `''`, or an array of those) over server content now removes that content and reports it, on the compiled slot and on the `h()` path, where it used to stay unreported. (An `h()` element whose only child is `[]` keeps today's behaviour: `h()` flattens it to no children, which a prop such as `innerHTML` may own.)
  - A client value longer than its server range keeps its extra nodes inside the range.

### Patch Changes

- [#4852](https://github.com/pyreon/pyreon/pull/4852) [`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler now emits the same code as the JavaScript compiler for every file in the repository ([#4851](https://github.com/pyreon/pyreon/issues/4851)). It wrapped a `new` expression in a reactive prop (`client={new QueryClient()}` built a new client on every read), missed a component's props when its JSX sat in a callback or object literal (`return items.map((i) => <li title={p.x} />)` read `p.x` once), and added a lazy-children wrapper to templates in a fragment row under a component's sole child.

- [#4882](https://github.com/pyreon/pyreon/pull/4882) [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The charts migration name table lists the new `@pyreon/charts` root exports (`A11yInput`, `ChartMessages`, `getLocale`), so `charts-legacy-import` keeps matching the package.

- [#4818](https://github.com/pyreon/pyreon/pull/4818) [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A spread on a DOM element compiles the same way whether the element is a template or goes through `h()` (a self-closing element, an element with a component child, every server render). The `h()` path left the spread argument as written, so `<div {...{ onClick: () => count.set(count + 1) }} />` set the signal to its own source text plus "1", `"data-n": count + 1` rendered the signal's source, and a prop-derived const read its setup value. The argument is now compiled like the template path's: signals are read and prop-derived consts inlined. A bare signal property (`{...{ title: count }}`) stays the signal on both paths, so it remains a live binding; an `on*` or `ref` property is read (`{...{ onClick: handlerFor }}` binds the handler the computed returns).

- [#4802](https://github.com/pyreon/pyreon/pull/4802) [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A signal passed as a component prop inside a render prop stays reactive again ([#4797](https://github.com/pyreon/pyreon/issues/4797)). `render={() => <For each={items}>…</For>}` and `<Show when={open}>` inside a render prop compiled to a one-time read (`each={items()}`) since 0.54, so the list or condition never updated. JSX inside a render prop (any non-handler, non-`ref` attribute value, including a property of a spread object) is now compiled like any other JSX, so such a prop is `_rp(() => items())`, the same as at a component's top level. A render callback passed as an attribute (`children={(item) => …}`) compiles like the child form: its parameter is an item, not reactive props.

  Event handlers and refs keep 0.53's pass-through: JSX they build is built when they run, an explicit read there (`row={selected()}`) is the value at that moment, and a bare signal prop or child (`show(<For each={items}>…</For>)`) is passed through as the signal itself. The native compiler no longer panics (and silently falls back to the JavaScript compiler) on a component spread whose object builds JSX.

- [#4779](https://github.com/pyreon/pyreon/pull/4779) [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed element is now compiled as one template, with its key on the template item.

  - `{rows().map((row) => <tr key={row.id}>…</tr>)}` used to keep every row on `h('tr', { key })`, with one separate template per cell, because a template item had nowhere to keep the key. The row is now one `_tpl` clone, and the key is passed as `_tpl`'s fourth argument (`_tpl(html, bind, 1, row.id)`). The item exposes it as `key`, which is where a VNode's key is read from, so the keyed list reconciler and components that read their children's keys see the same value. The item is built when it is mounted. A keyed `.map()` re-runs its callback for every row on each change, so the rows it keeps are never cloned.
  - A `key` on an element nested inside a template no longer stops that template from being used. Nothing reads a nested key: its parent is a DOM element, which never reconciles its children. The key is dropped, which the server render already did.
  - These cases still use `h()`: a keyed root with a spread (the spread may carry its own `key`), a string key containing `&`, a key whose expression contains JSX, and a `key` with no value. On the server a keyed root still renders as a VNode (`_ssr` raw HTML has no key), so the server and the client expose the same keys.
  - Kinetic's group read a child's key only from a VNode. It now reads `key` from any child, so compiled keyed children are tracked by key instead of by position, and an unkeyed compiled child gets the same dev warning as an unkeyed VNode.

- [#4842](https://github.com/pyreon/pyreon/pull/4842) [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer when>` takes a value or an accessor, like `<Show when>` ([#4830](https://github.com/pyreon/pyreon/issues/4830)). `when={hasData}` with a component-local signal or computed, and `when={open()}`, threw `props.when is not a function` and never loaded the chunk, because the compiler turns both into a reactive prop that already reads the value. The same fix applies to `<Transition show>`, `<KeepAlive active>` and `<TransitionGroup items>` (an array `items` used to fall back silently to the plain-container shape, and so did an `items` that was undefined on the first render).

  A `<Defer>` chunk that fails to load goes to the enclosing `<ErrorBoundary>`, both when the trigger is already true at mount and on a later load ([#4831](https://github.com/pyreon/pyreon/issues/4831)). The boundary's `reset()` remounts the `Defer`, which retries. Without a boundary the failure is reported to `registerErrorHandler`, logged in development, and the slot renders nothing. It used to be rethrown from a reactive re-run that no boundary sees.

  `<ErrorBoundary>` now catches errors from the subtree it encloses. Before, the handler came from the top of a module-level stack, which is the boundary mounted last: a component that threw next to a mounted boundary rendered that sibling's fallback, and an async component's rejection went to whichever boundary mounted last. The boundary is now found through the component tree (context). An error thrown while a boundary already shows its fallback goes to the next boundary out, including a `fallback` that rethrows (`NotFoundBoundary` with a non-404 error used to end as an unhandled effect error and a blank page). A throw from the boundary's own children expression (`{() => data.items.length}`) is caught by that boundary. Boundaries no longer leave handlers on a module-level stack after server renders.

  The compiler tracks signals in a component declared inside a callback (`test('…', () => { function Page() {…} })`) the same way as at module level, in both backends. Before, every `const` inside a call-argument callback was untracked, including a nested component's body, so the same component compiled differently in a test file.

  `pyreon doctor diagnose` and the MCP `diagnose` tool explain the new development message for a `<Defer>` that failed to load outside any `<ErrorBoundary>`, and point at a boundary whose `reset()` retries the load.

- [#4784](https://github.com/pyreon/pyreon/pull/4784) [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native (Rust) compiler backend is rebuilt against refreshed transitive crates (itoa 1.0.19, syn 3.0.10, smallvec 1.16.5, unicode-width 0.2.3, utf8_iter 1.1.0). Output is byte-identical to the previous build.

- [#4789](https://github.com/pyreon/pyreon/pull/4789) [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh. `@pyreon/compiler` depends on `@jridgewell/sourcemap-codec` ^1.6.0, `@pyreon/table` and `@pyreon/feature` on `@tanstack/table-core` ^9.3.1, and `@pyreon/mcp` on `zod` ^4.6.7.

  New `create-zero` apps install `@tanstack/query-core` ^5.107.1, `@tanstack/virtual-core` ^3.19.11, `zod` ^4.6.7, `vite` ^8.3.7, `oxlint` ^1.93.0 and `oxfmt` ^0.78.0. The `@tanstack/table*` range it would write moved from the v8 line to ^9.3.1, which is the major `@pyreon/table` is built on. New `create-multiplatform` apps install `oxlint` ^1.93.0, `oxfmt` ^0.78.0, `typescript` ^6.0.3 and `vite` ^8.3.7.

- [#4898](https://github.com/pyreon/pyreon/pull/4898) [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Devtools now links attribute, class, style and DOM-property bindings, and text that reads more than one signal, to the signals they read ([#4446](https://github.com/pyreon/pyreon/issues/4446)). `nodesForElement(el)` used to see only text bound directly to one signal; it now returns the sources of every binding that writes `el` or a node inside it, each as `{ id, name, kind, binding, key?, node }` (`binding` is what it writes: `text`, `attr`, `class`, `style`, `prop`, `child`, `list`; `key` the attribute or property). The inspector and the reactive overlay's picker show them with the binding (`busy → prop disabled`).

  The link is recorded at bind time, in development only. A binding's first run already reports the node each DOM setter writes; the binding's registration now links that node to its graph id, and its sources are its edges in the reactive graph. A compiled `_bind` that writes several elements keeps, per element, the reads made for that element's write. Nothing is recorded in a production build.

  Compiled output changes so that every binding writes through a sink the runtime can see: a DOM property bound directly to a signal (`disabled={busy}`, `checked={done()}`) writes through `_setProp`, the sink the tracked tier already used, instead of a raw `el.disabled = v`; formatted single-signal text (`{price().toFixed(2)}`) and a selector ternary in a text position write through the new `_setText` (the same `.data` assignment). A test harness that evaluates compiled output with hand-passed helpers needs `_setProp` and `_setText` in its helper list.

- [#4777](https://github.com/pyreon/pyreon/pull/4777) [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnose` explains the new dev warning for a `provide()` that ran after the component's children mounted (the lazy context owner): cause, fix and a reactive-context example.

- [#4793](https://github.com/pyreon/pyreon/pull/4793) [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758) Thanks [@vitbokisch](https://github.com/vitbokisch)! - User code that throws during teardown no longer breaks the teardown around it, on the client-mount and the hydrate path alike: an `onUnmount` hook, the cleanup an `onMount` callback returns, an `onCleanup` registered in `onMount`, and a ref callback receiving `null`. Before, a throw from one of these could escape a `<For>` update as "Unhandled effect error" and leave every row on screen, or throw out of a root's unmount. Now it is logged (`[Pyreon] Error in onUnmount hook of <Name>`, `[Pyreon] Error in ref callback`, or the effect error handler for a scope cleanup) and reported through `reportError`. The remaining hooks, the other rows and the rest of the dispose still run. `EffectScope.stop()` continues past a cleanup that throws.

  `diagnose` explains the new `[Pyreon] Error in onUnmount hook of <Name>` and `[Pyreon] Error in ref callback` messages: what threw, that the teardown continued, and how to make the hook or ref safe.

- [#4809](https://github.com/pyreon/pyreon/pull/4809) [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon/no-stale-for-item-field` and the `for-stale-item-field` detector (`pyreon check`, MCP `validate`, `pyreon doctor`) no longer report a value that the `<For>`'s `by` key reads. A key such as ``by={(r) => `${r.id}:${r.done}`}`` changes when `done` changes, so the row is rebuilt with the new item and `r.done` cannot go stale. Every read in the key counts: a template literal, a concatenation, an array `join`, `r['done']`, a destructured key param, `const { id } = r` in the key body, and a key function declared in scope. The match is by exact path: a key on `r.node.id` does not cover a row's `r.node.title`, and `${r.meta}` (an object) covers none of `meta`'s fields. A key that changes on any replacement (`(r) => r`, `JSON.stringify(r)`) silences the `<For>`. A key the check cannot see into (an imported `keyOf`, `(r) => keyOf(r)`, `keyBy('id')`) still reports, and the message says the read is safe only if that function reads the field.

- [#4817](https://github.com/pyreon/pyreon/pull/4817) [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Follow `@pyreon/router`'s `useLoaderData()` accessor ([#4814](https://github.com/pyreon/pyreon/issues/4814)). `diagnose` explains the symptoms of code written for the old value-returning API: a destructure, `data.title` on the accessor, and a value read once in the body that goes stale. The `create-zero` templates and the zero docs read loader data as `data().field`.

  Native (PMTC): a bare signal, computed or `useLoaderData()` accessor passed to a component prop typed `() => T` is now wrapped in a closure (`C(d: { data })`), where it used to emit a Swift/Kotlin type error. `data.field` on the loader accessor and `useLoaderData<T>()()` (the accessor called where it is made) warn with the fix: bind it once and read `data().field`.

- [#4847](https://github.com/pyreon/pyreon/pull/4847) [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<select value>` selects its option when that option arrives after mount (a `<For>` over a list that loads later, options swapped in by `<Show>`, options inside an `<optgroup>`) ([#4820](https://github.com/pyreon/pyreon/issues/4820)). The value is applied at mount and, if no option matched yet, once a matching option arrives; after that the select is uncontrolled, so a user's pick, a removed option or an unmatched value behave as before. Set the signal to select something else. `multiple` selects are unchanged. Before, the value was applied once after the first children mount, and a select whose options arrived later showed its first option while the signal held a valid value. The handling ships only with apps that render `<select value>`: the compiler emits `_setValue` for it (as for `<input>`/`<textarea>`) plus a module-level `_selectWait()` call that turns it on (also for a `<select {...spread}>`, which may carry `value`); an app that builds selects with `h()` and no compiler calls `_selectWait()` (from `@pyreon/runtime-dom`) once itself. Plain `mount` grows by 32 B gzipped. A nullish `value` leaves the selection to the options' own `selected`, on both paths.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4843](https://github.com/pyreon/pyreon/pull/4843) [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `email()` accepts internationalised domains at every precision ([#4821](https://github.com/pyreon/pyreon/issues/4821)), in both forms. Written in its own letters (`jan@müller.de`, `a@пример.рф`, also with the ideographic full stops `。` `．` `｡` as separators and ZWNJ / ZWJ inside a label) or in punycode (`a@xn--e1afmkfd.xn--p1ai`, the form a browser's `<input type=email>` returns — a punycode TLD used to be refused at `standard` / `rfc5322`). Invalid shapes are still refused (no leading hyphen or joiner, no empty label, a 2+ letter or `xn--` TLD outside `html5`). Two all-ASCII verdicts change: a punycode TLD now passes, and `rfc5322` now refuses a domain label longer than 63 characters (the DNS limit). The IDNA context and bidi rules are not checked, so the check is a superset of valid IDNs. The local part stays ASCII. The same grammar now applies on every target: the compiled validator emit (`@pyreon/compiler`) and the Swift / Kotlin lowering (`@pyreon/validation`'s native plugin), which used to lower every `.email()` to zod's ASCII approximation and ignored `precision`. A `precision` the native compiler cannot read is now reported by name and left unchecked on device, instead of guessed.

  `TFn` accepts `@pyreon/i18n`'s `t` directly ([#4822](https://github.com/pyreon/pyreon/issues/4822)). `formatError`, `formatErrors`, `formatErrorsByPath`, `toFormValidator` and `resolveMetaField` refused i18n's `t` under `strictFunctionTypes` (TS2345), because its `values` parameter is `InterpolationValues`. `TFn` is now a method-signature type, so any `(key, params?) => string` translate function, a key-typed i18n instance's `t` included, is accepted without a cast; a function of a different shape is still rejected.

## 0.54.0

### Minor Changes

- [#4654](https://github.com/pyreon/pyreon/pull/4654) [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `detectPyreonPatterns` code `css-prop-on-component` (24 codes): `css` passed to a component in JSX. The message and the suggestion point at a named `.multiple()` modifier applied by name (`multiple="look"`). Not fixable. The detector knows no library, so it also reports `css` on a `@pyreon/coolgrid` component; the lint rules skip those. `pyreon doctor` leaves the code to the lint gate (`pyreon/prefer-style-modifier`, `pyreon/no-raw-css-string`), which only runs in a project that declares `@pyreon/elements`, so an Emotion `css` prop is not reported.

- [#4705](https://github.com/pyreon/pyreon/pull/4705) [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The JSX inside a template hole now compiles. An expression child of a templated element that builds JSX (`{items.map((x) => <li/>)}`, `{cond() ? <a/> : <b/>}`, `{() => …}`) used to be sliced into the template's bind as source text, so every element in it became a runtime `jsx()` call; it is now walked, so those elements become templates of their own. The example apps compile to 269 fewer element `jsx()` calls (616 → 347), the library packages to 147 fewer (292 → 145). The SSR emit walks the same holes, so the server brackets the nested templates' placeholders and hydration adopts them.

  Behaviour change: a signal read inside a `.map` item (or a conditional arm) now updates that element in place through its own binding, instead of re-running the whole list and re-creating every row; a component inside one now receives reactive props and is not re-created when they change. A component that destructures its props therefore stops refreshing on a re-render it no longer gets — read `props.x` instead, as everywhere else.

  Holes in SVG or MathML content are not turned into templates (an element built there would be a template root namespaced by its own tag alone); they are walked with their elements left as `jsx()` calls, which mount in the parent's namespace.

  Also fixed: the `_ssr` `.map` and `<For>` item builders auto-called a callback parameter that shadowed a signal (`x()` on a number item — a server crash) and inlined a prop-derived alias the parameter shadowed; and the native backend registered an optional call's callback parameter (`rows()?.map((r) => …)`) as reactive props, wrapping its reads.

- [#4289](https://github.com/pyreon/pyreon/pull/4289) [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `migrateReactCode` (MCP `migrate_react`, `pyreon check --fix`, `pyreon doctor --fix`) now produces Pyreon that updates. Reads of `useState` / `useMemo` values become `count()`. Setter calls become `count.set(v)` / `count.update(fn)`, and a setter passed as a value becomes a value-or-updater function. `useReducer` becomes a signal plus a `dispatch`. A body-level `const` derived from state becomes a `computed`, and a `return` that reads state outside JSX becomes an accessor. `memo` / `forwardRef` are really unwrapped, and the ref arrives as `props.ref`. `useRef(value)` becomes `{ current: value }`, not a signal. `createRoot(el).render(app)` becomes `mount(app, el)`, `<Fragment>` becomes `<>`, and `useNavigate` / `useParams` / `Link` / `Outlet` map to `@pyreon/router`. `dangerouslySetInnerHTML` and `onChange` on selects and checkboxes are left alone. References are resolved lexically, so shadowing locals are untouched. What cannot be converted safely stays in place with its React import and is listed in the new `MigrationResult.manual` (line and column in the migrated code, reason, suggestion). `migrate_react` lists those notes together with whatever `validate` still finds in the output, and `pyreon check --fix` / `doctor --fix` report them as `not-migrated` findings.

  When two planned rewrites overlap, `migrateReactCode` now throws `[Pyreon] migrateReactCode: two rewrites overlap at offset N` instead of silently dropping one, and `diagnoseError` (MCP `diagnose` / `explain_error`) explains that error: find the construct at that offset, convert it by hand, migrate the rest, and report the input.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon check` and doctor's react-patterns gate no longer skip files whose only React habit is `.map()` in JSX, `onChange` on an input, a compound `.value +=` on a signal, a bare `memo(...)`, or `useLayoutEffect`. `hasReactPatterns` is now derived from one trigger per detector code (`REACT_PATTERN_TRIGGERS`, typed over `ReactDiagnosticCode`), so it cannot drift from the detectors. `hasPyreonPatterns` now also passes Plain Mode modules, so `plain-mode` findings reach `pyreon check` and doctor.

  Breaking (types): five `ReactDiagnosticCode` members that no detector ever emitted are removed — `use-layout-effect` (reported under `use-effect-*`), `dangerously-set-inner-html` (a supported Pyreon prop), `key-on-for-child`, `create-context-import` and `use-context-import` (reported under `react-import`).

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

- [#4477](https://github.com/pyreon/pyreon/pull/4477) [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `<For>` row that reads a field of an item replaced under the same key is now caught before it ships.

  On the web, `<For each={todos} by={(t) => t.id}>` runs a row once per key. An update such as `todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))` keeps the key, so the row is kept and `{t.done ? …}`, `class={t.done ? …}` or `<Row todo={t} />` with `props.todo.done` keep showing the first value. iOS and Android redraw the row, so the same source was right on two targets and stale on the web.

  - `detectPyreonPatterns` has a new code, `for-stale-item-field`, so `pyreon check`, the MCP `validate` tool and the Reactivity Lens report it. It fires only when the file also replaces items under their key and the read field is one that update overrides. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so it is skipped.
  - `@pyreon/lint` has the matching rule, `pyreon/no-stale-for-item-field` (error in `recommended`, accepts `exemptPaths`). There are now 134 rules.
  - The `diagnoseError` catalog (the MCP `diagnose` tool) recognises the symptom ("my <For> row does not update").
  - The fix in each message: read the live value by key through a call (`isDone(t.id)`), which stays reactive on the web and lowers to a plain lookup on native, or give the field its own signal.
  - The `@pyreon/primitives` docs example now reads `done` by id.

- [#4199](https://github.com/pyreon/pyreon/pull/4199) [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component props built from constant parent props are no longer re-evaluated through a getter chain. Inside a component, `<Child depth={props.depth - 1} />` now evaluates once when `props.depth` is a plain value (and stays a live getter when it is reactive), and `<Child x={props.x} />` forwards the parent's own getter instead of wrapping it, so a prop threaded through many levels costs one call instead of one per level. Adds the compiler helpers `_pk` and `_pp` to `@pyreon/core` (a newer compiler needs a matching core).

### Patch Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Atlas: the Atlas v2 design parts that needed a data source ([#4440](https://github.com/pyreon/pyreon/issues/4440)).

  - **Canvas → Layout**: `centered` (default), `padded` and `fullscreen`, carried in the link as `?layout=`.
  - **Permissions** now renders the scenario as every role sees it, side by side, each under its own recording `can()`, with the keys that render consulted and a verdict against the role's policy (`presets.roles` or the shipped roles): an enabled action whose label starts with a known verb, rendered although that role's key for the verb was denied — or with no `can()` behind it while the policy withholds the verb — is flagged. Breaking (0.x): the single-role picker and the consulted-keys list it showed are replaced by the cards; a card's chip still renders the canvas as that role (`?role=`).
  - **Schema** lists where every control came from (schema, rocketstyle dimension, prop type, content seed, `defineComponent`, or the catalog) and, under `atlas dev`, marks a prop that appeared on a rescan as new / "added N min ago". New optional fields: `PropControl.source` (`ControlSource`), `WorkbenchControl.source` and `WorkbenchControl.addedAt`. The panel now applies to every component with a control, not only one with a schema.
  - **Reactive coverage** shows the recording's percentage as a bar.
  - **Lens** prints a "Fix:" line under a footgun (the detector's own rewrite) and under a baked-once read.
  - Every panel except Controls, Actions, A11y, Canvas and Addons now loads its body on first open, which takes the workbench's main bundle below its previous size.

  Compiler: `analyzeReactivity` findings for a detector footgun carry the detector's suggested rewrite as `fix`.

- [#4565](https://github.com/pyreon/pyreon/pull/4565) [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Components that decorate their child element now handle compiled literal children on every side. An initially-hidden kinetic stagger item whose children are literal markup is prerendered with its hidden class and style (it rendered visible and flashed before hydration), and hydration adopts it. `<Transition>` from `@pyreon/runtime-dom` animates a literal element child (it warned "Transition child is a component" and removed the element without a leave transition). The SSR template compile keeps a keyed root element on the `h()` path, as the client compile already did, so a component sees the same child keys on the server and the client. A child's own string `style` is kept when kinetic adds its per-item style, and a numeric CSS custom property (`--i: 2`) renders without a `px` unit.

- [#4577](https://github.com/pyreon/pyreon/pull/4577) [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `ref` on an element of compiled JSX now behaves as it does on the `h()` path. The element it receives belongs to the page document, so `el.ownerDocument.defaultView` is the window; it used to be the template's inert document, which broke code that reads the window from the element, such as `@pyreon/virtual`'s scroll observer. On unmount the ref now receives `null` (a callback ref is called with `null`, an object ref's `current` is cleared); compiled refs used to keep the detached element. Elements built by `createTemplate` are owned by the page document too.

- [#4536](https://github.com/pyreon/pyreon/pull/4536) [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A bare signal inside a function nested in JSX is now read on every element, not only on template elements. `<Button onClick={() => count.set(count + 1)} />`, a childless `<div onClick={…} />`, a spread-carrying element, a function child of a component (`<Box>{() => count + 1}</Box>`), every SSR render and a rocketstyle-collapsed site used to keep `count` as the signal function, so the click stored the function's source text plus "1" and SSR printed the function instead of its value. They now compile to `count()` exactly as `<button>x</button>` always did, in both compiler backends. `count.set(…)`, the shorthand `{ count }`, assignment targets and shadowing parameters keep their meaning. To pass the signal itself from a handler (`subscribe(count)`), define that function outside the JSX.

- [#3930](https://github.com/pyreon/pyreon/pull/3930) [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix four places where the two compiler backends disagreed, and where the output lost reactivity or didn't parse.

  - A value derived from a prop, through another local, is now reactive inside object-literal methods, higher-order component wrappers, class fields, array elements, ternary branches and `export default` objects. Previously the native backend left the inner local un-inlined and the value stopped updating.
  - A component with a defaulted props parameter (`(props = {}) => …`) now binds its props reactively. The JavaScript backend had been baking them in as static values.
  - An object key or class member named like a signal (`{ source: 1 }`) is no longer treated as a read of that signal, so static literals are no longer wrapped in a reactive getter.
  - A signal written inside an event handler (`i = 2`, `i++`, `a[i] = 1`, `s.value++`, destructuring targets) is no longer called as if it were read. Both backends used to produce output that was a syntax error or wrote to the wrong place.

  An expression that starts with an object literal and is then accessed (`{ a: s() }.a`) is now parenthesized, so it no longer parses as a block.

- [#4016](https://github.com/pyreon/pyreon/pull/4016) [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A bare signal used as JSX text (`<span>{count}</span>`) now compiles to the same direct `_bindText(count, …)` binding as the called form `{count()}`, in both the JS and Rust backends. It used to go through the general `bindPolymorphicText` binding, which re-tracks on every update. Behaviour is unchanged: `_bindText` still mounts a VNode if the signal holds one. A local variable that shadows a signal's name is not affected.

- [#4585](https://github.com/pyreon/pyreon/pull/4585) [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A signal's own method passed by reference inside JSX is now bound to its signal: `ref={el.set}`, `onInput={value.set}`, `onClick={count.update}`, `cb={sig?.trigger}` and `[1].forEach(count.set)` inside a handler compile to `el.set.bind(el)`, so they work instead of throwing. This applies to every element path, components, nested functions, client and SSR, and both backends. The `signal-method-reference` compiler warning is removed, because every form it reported now compiles correctly. A method the compiler cannot see belongs to a signal (`ref={props.sig.set}`, `promise.then(sig.set)`) still throws `[Pyreon] signal.set() was called without its signal` in dev. That message's examples now name those cases.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/charts` migration detector knows the new `fillBy`, `shadeBy`, `ItemChannel`, `ItemFill` and `ShadeOptions` exports, so importing them is never reported as part of the removed ECharts wrapper.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/charts` migration detector knows the new `log`, `sqrt`, `symlog`, `SymlogOptions` and `ScaleView` exports, so importing them is never reported as part of the removed ECharts wrapper.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The content audit (`pyreon doctor`) recognises collections that are not a literal `defineCollection({...})`: a preset such as `blogCollection()`, a factory call, or a collection held in a variable. Each gets its literal `path` when it passes one, and `src/content/<name>` otherwise. Before, every post of a `blogCollection()` collection was reported as an orphaned markdown file.

  Plain Mode (`'use plain'`) no longer wraps the tail of an `async` component after a reactive early return in `return () => { … }`. The tail of an async component contains `await`, so the wrapped output did not parse; an async body runs once, so there is no branch to keep live. Fixed in both the JS and the Rust backends.

  `diagnoseError` (MCP `diagnose` / `explain_error`) explains the `orphaned-md-file` finding, including the misread of non-literal collections that older compilers reported.

- [#3928](https://github.com/pyreon/pyreon/pull/3928) [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The inline-`<Defer>` pre-pass no longer parses `.ts` / `.js` modules that merely mention `Defer`. The rewrite only matches a JSX `<Defer>` element, and those languages can't contain one, so the result is unchanged. Large non-JSX modules no longer pay for a full parse they can't use: a production `vite build` of `examples/app-showcase` got about 40ms faster.

- [#4284](https://github.com/pyreon/pyreon/pull/4284) [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnoseError` (and the MCP `diagnose` / `explain_error` tools) now explain "does not provide an export named 'jsxDEV'" from a compat package's `jsx-runtime` and "'TransitionGroup' is not exported by" `@pyreon/runtime-dom/transition`, both symptoms of the 0.53.0 packaging collision: upgrade past 0.53.0, or on 0.53.0 import `TransitionGroup` from the `@pyreon/runtime-dom` root.

- [#4241](https://github.com/pyreon/pyreon/pull/4241) [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnoseError` recognises the pre-fix symptoms of a loader's `notFound()` answering HTTP 500 (`SSR render failed … Error: Not Found`, `data endpoint returned HTTP 500`) and explains the upgrade and the `_404.tsx` page.

- [#4297](https://github.com/pyreon/pyreon/pull/4297) [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnoseError`: the mock-vnode / `audit_test_environment` diagnosis now carries its pointer to the test-environment parity rules as `related` (it was under an unknown `docs` key, so the MCP `diagnose` tool never showed it), and the `_fuse` version-skew diagnosis no longer returns stray keys left over from a mis-closed `fixCode` string.

- [#3885](https://github.com/pyreon/pyreon/pull/3885) [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Signal reads through a literal index or a TypeScript type layer now get the direct binding tier. `{row.queries[0].elapsed()}`, `{(row.cell as Cell).elapsed()}` and `{row.cell!.elapsed()}` used to compile to a fully tracked binding (one effect re-run per update) instead of `_bindText` / `_bindDirect`. A literal key is as stable as a named property and a cast is erased at runtime, so both now bind the signal directly. A dynamic index (`row.queries[i]`) still takes the general path. Measured on the dbmon benchmark (600 cells updating per tick): Pyreon goes from about 1.09× behind Svelte to a statistical tie.

- [#4587](https://github.com/pyreon/pyreon/pull/4587) [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop-derived `const` whose initializer contains JSX anywhere is now referenced, never inlined, on every path and in both backends. Examples: `const el = <img alt={props.alt} />`, `const el = props.f ? <b /> : <i />`, `const row = () => <li>{props.x}</li>`. The inlined copy was un-lowered source: it read props once and rebuilt the element (and any component state in it) on every read. The const's own JSX already binds props live. Under SSR the native backend used to inline a ternary, `&&` or function initializer that the JS backend kept, so the two backends produced different output. A const that picks a branch by a prop now picks it at setup. Write the choice where it is used, as `{() => (props.f ? <b /> : <i />)}`, or make the const a function.

  `@pyreon/zero`'s image placeholder and `@pyreon/zero-content`'s `CodeBlock` line-number gutter are now function consts, so they still follow their props under this rule.

- [#3925](https://github.com/pyreon/pyreon/pull/3925) [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The JSX compiler is now linear in template size. Each child's DOM-walk key used to spell out every sibling hop (`.nextSibling` repeated up to the child's index), so building, hashing and prefix-searching those keys cost O(position) per child, which made large literal templates quadratic. Keys are now one segment per tree level, and the longest-captured-prefix search walks the same candidates in the same order, so emitted code is byte-identical: 1,550 compilations of 775 real `.tsx` files across `examples/`, `docs/` and the UI packages, client and SSR, matched `main` exactly.

  Native backend, one large table template:

  | rows | before | after  |
  | ---- | ------ | ------ |
  | 100  | 735µs  | 610µs  |
  | 400  | 4.82ms | 2.49ms |
  | 800  | 14.3ms | 5.0ms  |

  The JS fallback is up to 33% faster.

  Two smaller native-backend savings, on every client transform: the `String`/`Number` rebinding scans (two whole-source searches that only the SSR template path reads) are now computed lazily, as the JS backend already did, and `clean_jsx_text` no longer allocates per line. Compiling 775 real `.tsx` files is about 5% faster, with output byte-identical (2,325 compilations across client, SSR and SSR-template modes).

- [#4578](https://github.com/pyreon/pyreon/pull/4578) [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component referenced through a member tag (`<m.Chart data={props.data} />`, `<UI.Button {...rest} />`, `<Ctx.Provider>`, `<motion.div>`) now compiles like an identifier-bound component: props are `_pp` / `_rp` / `_rpd`, spreads keep their getters through `_wrapSpread`, and a sole template child is `_lc`-deferred. Before, such a prop arrived as an unbranded function. An identifier tag is a DOM element only when it starts with an ASCII lowercase letter, so `<_Foo>` / `<$Foo>` are components in both backends (the JS backend used to template `<_Foo>` as an element).

- [#4494](https://github.com/pyreon/pyreon/pull/4494) [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6) Thanks [@dependabot](https://github.com/apps/dependabot)! - Update the Rust crates behind the native compiler backend (the cargo dependency group) to their latest releases. The emitted output is unchanged.

- [#4178](https://github.com/pyreon/pyreon/pull/4178) [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c) Thanks [@dependabot](https://github.com/apps/dependabot)! - The native (Rust) compiler backend is built against napi 3.16.1 and oxc 0.157.0. napi 3.16.1 avoids a deadlock when a worker loads the addon during `block_on` (napi-rs [#3670](https://github.com/pyreon/pyreon/issues/3670)).

- [#3927](https://github.com/pyreon/pyreon/pull/3927) [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native-binary loader now finds an in-tree `native/pyreon-compiler.node` from the built entry as well as from source. The build code-splits the JSX transform into `lib/_chunks/`, two levels below the package root, but the loader only probed one level up. So anything that loaded the compiler's built `lib/` from a source checkout silently ran the slower JS backend. Published installs don't ship `native/`, so they're unaffected and keep resolving the per-platform `@pyreon/compiler-<platform>` package.

- [#4005](https://github.com/pyreon/pyreon/pull/4005) [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native (Rust) JSX backend moves to `oxc_*` 0.155 and `napi` 3.15, matching the `oxc-parser` 0.155 the JS backend already uses, so both backends parse with the same oxc release.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stack traces in compiled `.tsx` modules point at the failing line and column again ([#4418](https://github.com/pyreon/pyreon/issues/4418)).

  - `@pyreon/compiler`: the native (Rust) backend now returns a V3 source map, identical to the JS backend's, so `transformJSX` returns a map on both backends. A Plain Mode module's map now describes the text you passed in, not the pre-pass rewrite. `transformDeferInline` returns a `map`, and no longer emits `import {  from './x'` when two `<Defer>` children drop bindings of the same import. New export: `composeMappings(outer, inner)`, which composes the `mappings` of two maps (native when the binary is present).
  - `@pyreon/vite-plugin`: the `transform` hook returns one map through every pass it runs, not only the compiler's. Before, a bare `<Show>` or `<For>` (auto-imported), an inline `<Defer>`, island auto-naming, the compat `className` rename, the validator rewrite and the dev HMR and signal-name passes each shifted frames that came after them. Signal debug names (`__sourceLocation`) now report the source position instead of the compiled one.

- [#4556](https://github.com/pyreon/pyreon/pull/4556) [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler binary is now locked to the exact `@pyreon/compiler` version. Its seven `@pyreon/compiler-<platform>` optional dependencies are pinned exactly instead of with a caret, and the loader checks the installed binary's version at runtime. When the binary comes from a different release (a lockfile dedupe, an override, or a native publish that lagged), Pyreon uses the JavaScript compiler and prints one `[Pyreon]` warning outside production. The output stays correct; builds are slower. Previously, a mismatched binary loaded silently. The Rust and JavaScript backends match only within one version, so it could emit different code.

- [#4551](https://github.com/pyreon/pyreon/pull/4551) [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode `signalOf(x)` now passes the signal itself inside JSX. The pre-pass lowered it to the bare signal, which the JSX compiler then read as a value, so `<Field value={signalOf(draft)} />` or `onClick={() => register(signalOf(draft))}` handed over the current value instead of the signal (`.set` was not a function). It now stays the signal on every element and in both compiler backends. Code that relied on the old behaviour (a `signalOf` in JSX meant as a read) should use the plain read `draft` instead. Classic (non-Plain-Mode) output is unchanged.

- [#4548](https://github.com/pyreon/pyreon/pull/4548) [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop-derived `const` whose initializer creates state anywhere in it is no longer inlined at its JSX use sites. `const count = props.shared ?? signal(0)` (the standalone `<Example>` counter in the docs) was re-evaluated at every use, so with no `shared` prop each read created a new signal and the counter never updated. The check used to look only at the initializer's outermost call; it now covers a stateful call (`signal`, `computed`, `effect`, `batch`, `defineStore`, any `useX` / `createX`) on either side of `??` / `||` / `&&`, in a ternary branch, a call argument, an object, array or template literal, or a callback the initializer calls, plus any `new` other than `Date` / `URL` / `RegExp` / `Intl.*`, a class expression, a write, and `await` / `yield`. Such a `const` keeps the value it had at setup.

  Two related changes users could notice. A pure prop-derived `const` (`const label = props.label`) is now inlined on every element, not only on template elements: a handler, `ref` or render prop on a component, a childless or spread-carrying element, and a component's function child (`<Box>{() => label}</Box>`) now read the current prop instead of the value at setup. And a use where inlining would change what a name refers to keeps the `const`: `const lbl = props.label + tag` used inside `items.map((tag) => …)` used to read the map parameter. Both compiler backends; the native one also now inlines the initializer shapes it used to skip (`new`, tagged templates, comma expressions, spread arguments), matching the JS backend.

- [#4485](https://github.com/pyreon/pyreon/pull/4485) [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `innerHTML` (and the other props that are DOM properties without an attribute of the same name: `textContent`, `innerText`, `defaultValue`, `defaultChecked`, `defaultSelected`, `defaultMuted`, `currentTime`, `playbackRate`, `defaultPlaybackRate`, `volume`, `srcObject`, `httpEquiv`, `acceptCharset`) on an element inside a compiled template no longer becomes an attribute. The element is rendered through the h() path, so `innerHTML` is sanitized content as it is everywhere else. Server rendering writes `textContent` and `innerText` as the element's escaped content instead of a `text-content` attribute, matching the client.

- [#3891](https://github.com/pyreon/pyreon/pull/3891) [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled style that can never re-run (one computed from a `<For>` item, or any non-reactive expression) is now written with the new `_setStyleOnce`, which skips the skip-if-equal cache that reactive styles keep. Recording that cache read `cssText` back after every write, a full serialization of the declaration, on every templated element with a computed style. Reactive styles are unchanged. Mounting a 10,000-item virtual list is about 8% faster.

- [#3890](https://github.com/pyreon/pyreon/pull/3890) [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR compile-to-string: an attribute whose value is a conditional between two string literals (`class={selected ? 'row on' : 'row'}`) is now baked at compile time. Both renderings are escaped when the page is compiled and the test picks one, instead of calling a runtime attribute helper on every render. Output is byte-identical; server rendering of a 1,000-row table is about 20% faster.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `ssrTemplate`: an expression child that contains JSX the compiler cannot lower to a string (a `.map` whose item holds a component, a component ternary arm) is now kept in place and re-walked, so its own elements compile to `_ssr` templates instead of `jsx()`/`h()` per element. Any template call whose holes still build JSX is wrapped in `_ssrDeferred`, which fixes components in such holes rendering before an enclosing provider when the template is built outside a component's return (module-level constants), where they read context defaults.

- [#4682](https://github.com/pyreon/pyreon/pull/4682) [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Less retained memory per mounted component. On the 2,047-component deep tree, retained heap drops from about 602 KB to about 534 KB (−11%).

  - A reactive text binding (`{expr}`, `{props.x}`) no longer builds its text↔subtree swap machinery up front. It builds it only when the value first stops being text.
  - Bindings built by a compiled template are owned only by the template's cleanup. They no longer also register with the component's scope. If a setup, a render or a `<For>` row callback throws after building bindings, those bindings are still disposed.
  - A template with several bindings returns its cleanup through a runtime helper (`_dispose2`, `_dispose3`, `_dispose4`, `_disposeN`). The old inline cleanup kept the component's props and captured locals alive for as long as the template was mounted. Code compiled by this compiler needs this `@pyreon/runtime-dom`. The packages are released together.
  - Fixed: an accessor or VNode passed as a template child through `_setChild` / `_setChildAt` (for example `<p>{label}</p>` where `label` is a function) is now fully disposed when its component unmounts. Before, only its inner binding was disposed, and only when that binding happened to register with the component's scope.
  - Fixed: a component mounted inside its parent's template now restores the parent's current scope when it finishes, instead of clearing it. Effects and computeds that the parent's template creates after a child component are now owned by the parent.

- [#4077](https://github.com/pyreon/pyreon/pull/4077) [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native (Rust) JSX transform is rebuilt against updated Cargo dependencies.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4002](https://github.com/pyreon/pyreon/pull/4002) [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party runtime dependencies to their latest releases: `magic-string` 1.4.4 (compiler), the `@tanstack/query-*` packages 5.105.0 (query), `@tanstack/virtual-core` 3.19.8 (virtual) and `@modelcontextprotocol/sdk` 1.32.2 (mcp). These are patch and minor releases with no API changes on the Pyreon side.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the runtime dependency floors to the latest releases: oxc-parser 0.159, vite 8.3.8, TanStack Query 5.107, TanStack Virtual 3.19, TipTap 3.34, shiki 4.6, axe-core 4.14.1, magic-string 1.4.5, and the unified/mdast helpers. No API changes.

- [#4405](https://github.com/pyreon/pyreon/pull/4405) [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `array-map-jsx` React-pattern detector (MCP `validate`, `pyreon check`, doctor) no longer fires on a `.map()` that renders no list: an attribute value that maps data (`rows={lines.map((l) => [l.item, l.qty])}`) or a callback that returns no JSX. It reports a `.map()` rendered as children whose callback renders JSX, or whose callback is not inline.

- [#4756](https://github.com/pyreon/pyreon/pull/4756) [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - User-facing commands are scoped: `pyreon add @pyreon/loom` / `@pyreon/atlas` print `npx @pyreon/loom …` / `npx @pyreon/atlas …`, the compiler's diagnostics say `npx @pyreon/cli upgrade`, and the MCP missing-catalog message says `bunx @pyreon/atlas scan`. An unscoped `npx loom` / `npx pyreon` runs whatever npm package has that name when ours is not installed locally. The doctor's `doc-claims` gate now checks the string text of published source for such commands, not only docs pages and READMEs.

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#4497](https://github.com/pyreon/pyreon/pull/4497) [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Source comments no longer point at the retired `examples/docs-pyreon` and `examples/experiments` directories; the E2 rocketstyle-collapse record now lives in `.agents/guides/internals/references/experiments/`. No runtime change.

- [#4546](https://github.com/pyreon/pyreon/pull/4546) [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `for-missing-by` finding now suggests your own `<For>` tag with `by` added, instead of a generic `<For each={items} by={(item) => item.id}>`. For `<For each={visible()}>` the fix reads `<For each={visible()} by={(item) => item.id}>`, so `pyreon check`, MCP `validate` and editors show a fix that keeps what you wrote. The `<For>` diagnosis that `diagnose` / `explain_error` return reads the list as `items()`.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` without `by` now fails with `[Pyreon] <For> requires a \`by\` prop`, naming the fix, on the client, the server and in hydration, instead of `getKey is not a function`deep inside the list.`by`was already required by the type and the docs; the compiler's`missing-key-on-for`warning and the`for-missing-by` detector no longer promise an index-based fallback.

- [#3946](https://github.com/pyreon/pyreon/pull/3946) [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` SSR output is now about half as many DOM nodes for a typical list. A leading run of single-element rows (a table body, a list) no longer gets a `<!--k:KEY-->` comment before every row. Their keys travel once, space-separated, on the closing marker instead: `<!--/pyreon-for:k0 k1 …-->`. This covers component rows too, when the component renders one element: `<For>{(r) => <Row r={r} />}</For>` is classified by what `Row` returned, including compiled `_ssr` output and components that wrap another component. From the first row of any other shape (a fragment, an accessor such as the reactive-conditional component return, text, or an async or still-loading component), every row keeps its own marker as before, because those rows can span any number of nodes.

  The string renderer, the stream renderer and the compiled `_ssrForKeyed` fast path emit identical bytes. Hydration rebuilds the row table from both forms and still verifies every key before adopting anything. A list whose keys don't match is re-rendered, exactly as before. The previous format (a marker before every row) still hydrates, so a cached prerendered page keeps working after an upgrade.

  Measured on the 1,000-row hydration benchmark (real Chromium, n=60, the same session for both arms): Pyreon goes from 6.33 ms (a tie with Vue at 6.26 ms) to 6.11 ms, an outright first place (Vue 6.31 ms, CIs disjoint). The framework walk drops from 1.31 ms to 1.17 ms, and the browser's layout flush gets cheaper with fewer nodes to lay out. The HTML is smaller too.

  The server and client halves must be the same version. Every app already ships both from one build, and `@pyreon/*` releases as a fixed version group.

  The `runtime-server.for.keyMarker` dev counter now counts only rows that get their own marker, so it reads 0 for a plain table.

- [#4203](https://github.com/pyreon/pyreon/pull/4203) [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Head serialisation of script and title text.

  - `@pyreon/head`: a JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) now escapes every `<` as `<`. The generic rewrite turned `<!--` into `<\!--`, and `\!` is not a JSON escape, so JSON-LD whose data contained `<!--` stopped parsing and its structured data was dropped. A `%s` title template now inserts the title literally on the server and the client: `$&`, `` $` ``, `$'` and `$$` in a title were expanded as replacement patterns.
  - `@pyreon/core`: new `escapeJsonForScript(json)`, the one inline-script JSON recipe `@pyreon/head` and `@pyreon/zero` share.
  - `@pyreon/zero`: `jsonLd()` uses the shared helper, and `render404Page` inserts the rendered body into the template literally.
  - `@pyreon/compiler`: `diagnoseError` explains the `JSON.parse` invalid-escape error (V8, Firefox and JavaScriptCore wordings) that a JSON `<script>` body given the `<\!--` script-code escape produces, and points at `escapeJsonForScript`.

- [#4675](https://github.com/pyreon/pyreon/pull/4675) [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A throw while hydrating a component's subtree is now contained the way a mount contains it. Before, it escaped `hydrateRoot`: the app got no cleanup back, so effects already hydrated (a sibling's) could never be disposed, and the context owner was left pointing at the component that threw. Now the throwing component's scope stops, the owner is restored, the error goes to the nearest `ErrorBoundary` (or is logged), and hydration continues with the siblings. `hydrateRoot` also restores the context owner on every exit.

- [#3993](https://github.com/pyreon/pyreon/pull/3993) [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix prop-derived const inlining breaking semicolon-free code ([#3987](https://github.com/pyreon/pyreon/issues/3987)). The compiler replaces an inlined name with `(<its initializer>)`, so a statement that began with such a name began with `(`, and ASI joined it to the previous line: `start.set(x)` then `loadItems()` became a call of `start.set(x)` (a runtime `TypeError`), and `const seq = ++counter` then `api.fetchItems()` a parse error that failed the whole build. A leading `;` is now emitted exactly where one is needed (an expression statement in a statement list, after a statement that does not already end itself), in both the JS and native backends. Semicolon-style code compiles byte-for-byte as before.

- [#4570](https://github.com/pyreon/pyreon/pull/4570) [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `hydrate: 'visible'` (and `prefetch: 'visible'`) now observes the first elements under an island that generate a box, walking through `display: contents` wrappers at any depth, so an island whose content starts under a nested `<PyreonUI mode>` scope hydrates when scrolled into view instead of never. An element hidden right now (`display: none`, a closed `<details>`) is still observed and hydrates when shown. A `display: contents` island that holds no element at all falls back to its nearest boxed ancestor and warns once in dev; `diagnose` explains the warning. Closes [#4435](https://github.com/pyreon/pyreon/issues/4435).

- [#4736](https://github.com/pyreon/pyreon/pull/4736) [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyed `.map()` lists: a signal read inside a row updates that row, and a list whose first render is empty still reconciles by key.

  **Row reads.** In `<Comp>{rows().map((row) => <li key={row.id}>{row.label()}</li>)}</Comp>` — and in a component prop holding such a list, the inner `.map` of a keyed row, or a list inside SVG or MathML content (`<svg>{rows().map((row) => <g key={row.id}>…</g>)}</svg>`) — the compiler copied the expression into its accessor as raw text, so `{row.label()}` was not made reactive. The list re-ran instead, kept the row for the unchanged key, and the cell stayed stale. Both compiler backends now walk such expressions, keeping their JSX on the `h()` path (an SVG row is still created in the SVG namespace), so a row reads its own signals as a `<For>` row does, and a component in a row gets live props. The same shape directly inside a compiled HTML element (`<ul>{rows().map(…)}</ul>`) was fixed by the template-hole walk. Compiled output changes accordingly: a prop-derived or signal read inside such JSX is now the element's own accessor (`class={() => (props.x + '-b')}` instead of `class={(props.x + '-b')}`). A hand-written `h()` row keeps the existing contract: a value read eagerly while building the row is captured once per key, so use an accessor (`() => row.label()`).

  **Empty first render.** A reactive child whose first value was `[]` or `undefined` (`rows()?.map(…)` before the data arrives) was fixed to the general path, so every later update re-created every row and lost focus, typed input and transitions. The binding now waits for a value it can classify; hydration over an empty server list does the same. A keyed list also accepts a later non-array value (`null` renders nothing, a lone vnode renders one row) instead of throwing.

- [#4629](https://github.com/pyreon/pyreon/pull/4629) [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `formatReactivityLens` (and so MCP `explain_reactivity`) names each finding once. It printed the kind badge in front of a detail that already starts with the kind, so every line read `◆ live — live — …` or `○ baked once — baked once into the DOM — …`. Structural findings now get only the glyph (`◆ live — this text re-renders…`). Footguns keep `⚠ footgun [code] — …`. The finding `detail` strings, which the LSP tooltips use, are unchanged.

- [#4558](https://github.com/pyreon/pyreon/pull/4558) [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Input that does not parse no longer gets a clean verdict.

  The detectors parse with an error-recovering parser, so on code they cannot read they found nothing, and "nothing" was reported as a pass. MCP `validate` answered `✓ No issues found` for an unclosed `<div>`, stray tokens, prose, empty input and, most often, code still wrapped in a markdown fence (the backticks parse as template literals, so the code became a string the detectors skipped).

  - `@pyreon/mcp`: `validate`, `explain_reactivity`, `migrate_react`, `migrate_pyreon` and the `componentSource` of `diagnose` / `explain_error` check the input first. A syntax error is the verdict (`✗ Syntax error at line L, column C: <message>`), with any findings from the part that parsed listed under it. A single surrounding markdown fence is stripped, the code inside is checked, and the result says so. Several fences or prose around the code, empty input, and `.vue` / `.svelte` filenames are reported as such. Output for valid input is unchanged.
  - `@pyreon/compiler`: new `findSyntaxErrors(code, filename)` in `@pyreon/compiler/analyze`, the shared "did this parse?" check, in the parse mode the filename names. `auditIslands` lists files that do not parse in `summary.unparseableFiles` and no longer reports a clean audit while there are any.
  - `@pyreon/cli`: `pyreon check` reports a file that does not parse as a `syntax-error` finding (non-zero exit), and `--fix` leaves it untouched.
  - `@pyreon/lint`: a file that does not parse gets one `pyreon-lint/parse-error` error and no rules run on it (it used to come back as "no problems").

- [#4088](https://github.com/pyreon/pyreon/pull/4088) [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function held in a NAMED binding is now an accessor in compiled JSX, as it already was on the `h()` path ([#4086](https://github.com/pyreon/pyreon/issues/4086)). `<p>{label}</p>` with `const label = () => …` (or a `function` declaration, a helper param, a function-valued prop) rendered the closure's SOURCE text; it now mounts reactively and follows its signals. A DOM-property binding (`checked`, `disabled`, `selected`, `multiple`, `readOnly`, `indeterminate`, `value`) with a non-literal value assigned the function object itself — `checked={isOn}` left the box permanently checked — and now resolves it: through the new `_setProp` sink inside a reactive binding, and through `_setPropStatic` (which binds a function live) in static position. Literal values keep the plain property assignment. `<input value>` additionally resolves a function in `_setValue`.

- [#3952](https://github.com/pyreon/pyreon/pull/3952) [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update the native (Rust) compiler backend to oxc 0.154 and napi 3.14. oxc renamed `ParserReturn::panicked` to `fatal_error` (same meaning: the parser terminated early), so both parse-failure guards now read the new field.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4478](https://github.com/pyreon/pyreon/pull/4478) [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Plain Mode codemod (`pyreon plain`) no longer breaks a signal that a closure or hoisted function references above its declaration (`const done = () => n.set(n.peek() + 1)` written before `const n = signal(0)`). The codemod registered each name at its declaration, so it converted `n` to `let n = state(0)` and left the earlier closure calling `.set` and `.peek` on a plain number. Such a binding now declines with the new `forward-reference` code and keeps its classic text. Every block's declarations are also in scope for the whole block, so a later inner `const x = 5` no longer lets an earlier closure's `x` be rewritten as an outer signal.

- [#3975](https://github.com/pyreon/pyreon/pull/3975) [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a `<Show>` (or any component) whose children are compiled elements going stale after they are torn down and mounted again ([#3955](https://github.com/pyreon/pyreon/issues/3955)). A multi-child `<Show>` stopped updating its bindings the first time `when` re-ran truthy, and hiding then re-showing even a single child froze its content at the first value: a compiled template built once as a component child was re-inserted after its bindings had been disposed. The compiler now marks a templated child (`_tpl(html, bind, 1)`), the item rebuilds itself when mounted after a teardown, and a `<Show>` whose verdict did not change keeps its DOM (focus and typed input survive) for several children as it already did for one. Both compiler backends emit the flag and agree byte for byte.

- [#4696](https://github.com/pyreon/pyreon/pull/4696) [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The router's server-only loader passes are free functions now, so client bundles no longer carry them (about 250–310 B gzipped off the initial JS of every routed app, measured on hn-clone, ui-showcase and collab-board). A method on the router object ships whether or not anything calls it; a free function that the client never imports is dropped.

  Breaking (`@pyreon/router`):

  - `router.preload(path, request?)` is now `preloadRoute(router, path, request?)`: initial guards, lazy route components, then the matched loaders. Every SSR/SSG host calls it before rendering.
  - `router.preload(path, request?, { skipLoaders: true })` is now `router.preloadComponents(path)`: lazy route components only, never loaders. It resolves `false` when the initial guards refuse the route. Zero's hydrating client and `<Link>` prefetch use it.
  - `router.runServerLoaders(path, request?)` is now `runServerLoaders(router, path, request?)`. Its result type is exported as `ServerLoadersResult`.

  `router.preload` is gone rather than changed, so an old call fails loudly (a type error, and `router.preload is not a function` at runtime) instead of silently rendering without loader data.

  Breaking (`@pyreon/server`): `renderPage`'s `RenderablePageRouter` is now the router's `Router` type rather than a structural `{ preload, currentRoute }` shape, because `preloadRoute` needs the whole router. Pass the router `createRouter` or zero's `createApp` returns. New `RenderPageOptions.onPreloaded` is called once the preload has settled and before the render; zero's dev SSR uses it instead of wrapping `router.preload` to tell a loader failure from a render failure.

  Upgrade: codemod router-server-loader-functions

- [#4702](https://github.com/pyreon/pyreon/pull/4702) [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-tab back stacks are a value the app imports, so the tab engine (stacks, history stamps, tab planning) is bundled only by apps that use tabs: about 440–480 B gzipped off the initial JS of every routed app without tabs (measured on hn-clone, ui-showcase and collab-board).

  Breaking (`@pyreon/router`): `createRouter({ tabs: [...] })` is now `createRouter({ tabs: routerTabs([...]) })`, with `routerTabs` exported from `@pyreon/router`. The tabs themselves (`{ name, root }`) and every router method (`activeTab`, `selectTab`, `tabStack`, `withTab`) are unchanged. A plain array throws at `createRouter` with the fix in the message.

  Breaking (`@pyreon/native-compiler`): PMTC lowers `tabs: routerTabs([...])` exactly as it lowered the array before; a bare array is now refused with a warning naming the fix, matching the web router.

  `@pyreon/primitives` (`<Tabs router>` dev warning), `@pyreon/compiler` (the `selectTab` diagnose fix) and the `@pyreon/router` docs show the new form.

  Upgrade: codemod router-tabs-function

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A signal's own method passed by reference in JSX (`ref={panel.set}`, `onClick={panel.set}`) is no longer rewritten to `panel().set` (the value's `set` field, `undefined`): the compiler binds it to its signal instead, in both backends (see the bind entry). A signal method called detached, from outside the compiled code, now fails in dev with `[Pyreon] signal.set() was called without its signal` instead of `Cannot read properties of undefined (reading '_v')`.

- [#4109](https://github.com/pyreon/pyreon/pull/4109) [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR no longer emits a content attribute twice when an element carries both a live prop and its default. `<input defaultValue="def" value="cur">` rendered `value="def" value="cur"`, and the HTML parser keeps the FIRST, so the server page showed the default until hydration (and for good with JavaScript off). `checked` + `defaultChecked` and `muted` + `defaultMuted` had the same shape: `checked={false} defaultChecked` came out checked.

  The live prop now decides the attribute whenever it is set (non-nullish), matching the control state a client mount and a hydration produce; a nullish live prop leaves the default in place. The compile-to-string SSR path routes such an element through the `h()` renderer in both compiler backends, since which prop wins is only known at runtime.

- [#4026](https://github.com/pyreon/pyreon/pull/4026) [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server rendering now serialises props that have no attribute of the same name the way the browser stores them, instead of kebab-casing the name into an attribute nothing reads:

  - On an `<input>`, `defaultValue` becomes `value` and `defaultChecked` becomes `checked`.
  - On a `<textarea>`, `defaultValue` becomes the text content; `value` still wins when both are given.
  - On a media element, `defaultMuted` becomes `muted`.
  - Props that exist only as properties (`indeterminate`, `currentTime`, `playbackRate`, `volume`, `srcObject`) are no longer written into the HTML at all.

  Before this, `<input defaultValue="x">` rendered `default-value="x"`, so the input was empty until hydration and stayed empty with JavaScript off. The compiled SSR path matches in both compiler backends.

- [#4598](https://github.com/pyreon/pyreon/pull/4598) [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts a compiled element whose fixed (non-reactive) child sits between siblings, for example `<span>{flag ? <b>{flag}</b> : null}<i /></span>` or a `<For>` row `<li><b />{row.name}<i /></li>`. The server rendered such a child without a range, so the client could not find where it ended and re-created the whole element with identical content and no report. The SSR compile now brackets every child the client template gives a placeholder (`_slot` from `@pyreon/core` on the h() path, baked markers on the `_ssr` path), and `_setChildAt` adopts that range. Server HTML grows by 17 bytes (`<!--$-->` and `<!--/$-->`) per such child. A static `false` child of a compiled element no longer renders the text "false".

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR: `<script>` and `<style>` text is escaped for the namespace the HTML parser will actually be in. Raw text is only raw in the HTML namespace; inside `<svg>` / `<math>` the parser tokenizes it as markup and decodes entities, so there both are now entity-escaped (which round-trips exactly). The renderer tracks the namespace through the tree — `<svg>`, `<math>` and `<foreignObject>` (back to HTML only from SVG), compared case-insensitively — and the compiled `ssrTemplate` path passes each child hole under a baked `<svg>` / `<math>` / `<foreignObject>` the path of those tags (`_escSole(x, "s")`), in both compiler backends. In the HTML namespace, a `<script>` also neutralises the end tag of an enclosing raw-text or RCDATA element (`</noscript`, `</textarea`, `</title`, `</iframe`, `</noembed`, `</noframes`, `</xmp`), and `<style>` escapes every tag-opening `<` as the CSS escape `\3c `.

- [#3921](https://github.com/pyreon/pyreon/pull/3921) [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Text fusion now also covers an ALL-STATIC text run. `<li>Row {it.index}</li>` inside a `<For>` row used to bake `Row <!>` and swap the placeholder for a new text node on every row (a `createTextNode` plus a `replaceChild`). It now compiles to one `_setChild(el, _fuse("Row ", it.index))` into an empty element: a single text node, and the same in-place `.data` adoption on hydration that a lone static `{x}` child gets. Measured on the virtual-list scenario against `@tanstack/react-virtual`: `jump to row 5,000` (23 rows remounted) moved from 1.15–1.23× behind to 1.09–1.15× ahead, and `scroll 60 steps` from a tie to 1.11–1.12× ahead. SSR and `h()` output are unchanged.

  `_setChild` (and the other static/polymorphic child setters) now mount an array that contains a nested array or a function, instead of stringifying it. A fused run whose part is a `VNode[]` or a reactive accessor renders its elements, or stays live; it no longer prints `[object Object]` or the function source.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The test-environment audit no longer counts the member list of an `interface` or `type` alias (`type`, `props`, `children`) as a mock-vnode literal: it declares a shape, it is not a value standing in for a render.

- [#4688](https://github.com/pyreon/pyreon/pull/4688) [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The compiler now decides whether a template is rooted at a bare SVG element, so client bundles no longer carry an SVG tag table.

  A compiled template rooted at `<g>`, `<path>`, `<linearGradient>` or any other SVG element outside an `<svg>` has to be parsed inside an `<svg>` wrapper, or the browser builds inert HTML elements that draw nothing. The runtime used to recognise those templates by looking the root tag up in an 80-name table that every app shipped. The compiler (both the Rust and the JS backend) now does the lookup at build time and passes it to `_tpl` as flag `2` in its third argument, which is now a bit set (`1` still marks a re-mountable component child, so both together are `3`). About 380 B gzip comes off every client bundle.

  Breaking only for hand-written `_tpl()` calls, which are documented as compiler-only: an SVG-rooted template string now needs the flag (`_tpl('<g>…</g>', bind, 2)`); without it the string parses as HTML. Code compiled by the matching `@pyreon/compiler` needs no change.

- [#4640](https://github.com/pyreon/pyreon/pull/4640) [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `detectPyreonPatterns` (MCP `validate`, `pyreon check`, `pyreon doctor`) catches two more documented "components run once" mistakes:

  - `props-early-return-conditional`: `if (props.loading) return <Skeleton/>` (or `return null`) at the top of a component body. The `if` reads the prop once, at mount, so a reactive prop never moves the component off its first branch. Use `<Show when={() => props.loading}>` or a returned accessor. It is a separate code from `static-early-return-conditional` because a single file cannot show whether the parent passes a reactive value; for a prop that never changes, silence the line with `// pyreon-lint-ignore props-early-return-conditional`.
  - `props-object-copy`: `Object.assign({}, props, …)` or `{ ...props }` in a component's setup scope copies the values, not the getters. Use `mergeProps` / `splitProps`. JSX spreads (`<div {...props}>`), copies inside JSX and copies inside handlers or effects are not flagged.

  MCP `diagnose` (`diagnoseError`) gains entries for both symptoms ("stuck on the skeleton", a props copy that never updates).

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Upgrade: none

  Zero's development error overlay is redesigned and now shows real, actionable data. An SSR render error, a loader error or a middleware error answers 500 with a self-contained page (no app CSS, system fonts) that names what failed and where: a status chip (`Server render failed`, `Loader threw`, `Middleware threw`), the matched route and phase, the message, the first stack frame in your own code as a link with **Open in editor** (Vite's `/__open-in-editor`), that file's lines around the error with the failing line marked, the stack with framework and dependency frames dimmed, a **How to fix it** box filled from the diagnose catalog when an entry matches (left out otherwise), **Copy for your AI assistant** (the whole report as plain text) and **Reload**. Hydration mismatches the runtime reports now open the same overlay over the running page, with the server value, the client value and the DOM path. The overlay is a dialog (`role="alertdialog"`): focus moves to it and stays inside, Esc dismisses it and gives focus back, it follows the stored `zero-theme` preference or the OS colour scheme, respects reduced motion, and fits a 320 px viewport. Development only: the browser half loads through a module zero injects into dev-server pages (new internal subpath `@pyreon/zero/dev-overlay`), and none of it reaches a build.

  `@pyreon/router`: in development, `router.preload` tags a loader's error with the route whose loader threw (a non-enumerable `Symbol.for('pyreon.router.loaderErrorRoute')` property) before rethrowing the same error, so a dev host can tell a loader failure from a render failure. Folded out of production builds.

  `@pyreon/compiler`: the diagnose catalog answers `window is not defined` (and `document`, `localStorage`, `navigator` and other browser globals) with the server-rendering cause and the `onMount` / `isServer` fix. These messages used to reach the generic `X is not defined` entry, which explains a compiler scope leak and advised updating `@pyreon/compiler`.

## 0.53.0

### Minor Changes

- [#3797](https://github.com/pyreon/pyreon/pull/3797) [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler`'s main entry is now TypeScript-free. Everything that parses with the TypeScript compiler API moved behind three new subpaths, so consumers that only need `transformJSX` (the Vite plugin's static graph, test harnesses, bundler integrations) no longer load `typescript`. **Breaking for direct importers — migrate the import path:**

  - `@pyreon/compiler/analyze`: `detectReactPatterns`, `hasReactPatterns`, `migrateReactCode`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `migratePyreonCode`, `AUTO_FIXABLE_PYREON_CODES`, `analyzeReactivity`, `formatReactivityLens`, `firesToCreationSiteFindings`, `mergeFireDataIntoFindings` (+ types)
  - `@pyreon/compiler/audits`: `auditTestEnvironment`, `auditIslands`, `auditSsg`, `auditNative`, `detectNativePatterns`, `auditContent` and the content-audit helpers, their `format*` helpers, `generateContext` (+ types)
  - `@pyreon/compiler/validate`: `analyzeValidate`, `emitSchemaSource`, `emitValidator`, `isEmittable` (+ types)

  The main entry keeps `transformJSX`, `transformJSX_JS`, `rocketstyleCollapseKey`, `scanCollapsibleSites`, `TPL_HOLE_ATTR`, `transformDeferInline`, the Plain Mode functions, the fs-route convention and island naming. `@pyreon/compiler/diagnose`, `/plain` and `/fs-route-convention` are unchanged.

  `transformClientDirectives` (`hydrate="…"` attribute lowering) is removed: nothing in the repo used it. `@pyreon/vite-plugin` now loads its validator rewriting, the islands doctor-lite and the `.pyreon/context.json` scanner lazily, only when those features run. `@pyreon/cli`, `@pyreon/mcp`, `@pyreon/lint` and `@pyreon/atlas` import from the new subpaths.

- [#3824](https://github.com/pyreon/pyreon/pull/3824) [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the multiplatform (PMTC) project audit out of the web compiler and into the native one, and make the web-only package map exist exactly once.

  **Breaking (`@pyreon/compiler`, 0.x minor):** `auditNative`, `detectNativePatterns` and the `Native*` types are no longer exported from `@pyreon/compiler/audits`. Import them from the new `@pyreon/native-compiler/audit` subpath instead. The web compiler no longer carries a second generated copy of the web-only package map; `@pyreon/native-compiler` owns it (`src/web-only-packages.ts`) and the parser's import warning and the audit both read that one set. The diagnose catalog gained an entry that names the new location when an importer hits the old one.

  **`@pyreon/native-compiler`:** new `./audit` subpath exporting `auditNative` and `detectNativePatterns`. It is deliberately a separate, light entry: it needs only `oxc-parser` and the package map, so it does not pull the Swift/Kotlin emitters. It parses with oxc (what PMTC itself uses); a file oxc cannot parse is skipped, where the previous TypeScript-API parser recovered from syntax errors.

  **`@pyreon/cli`:** `pyreon doctor` `native-audit` gate now loads the audit lazily from the optional peer `@pyreon/native-compiler`. When it is not installed the gate SKIPS with an install hint (never a crash, and its category is excluded from the score rather than counted as 100).

  **`@pyreon/mcp`:** `validate` loads the native detector lazily from the optional peer. When absent, a snippet that imports `@pyreon/primitives` still gets the React and Pyreon checks, and the response says the native checks were skipped and how to install them.

### Patch Changes

- [#3794](https://github.com/pyreon/pyreon/pull/3794) [`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix compiled reactive attributes going stale when their expression reads a signal conditionally ([#3782](https://github.com/pyreon/pyreon/issues/3782)). The template emitter combined every general reactive attribute into one `_bind`, the fixed-dependency fast path that tracks only on its first run, so `disabled={() => pending() && !failed()}` never subscribed to `failed` while `pending` was false. `_bind` is now chosen only when the dependency set is provably stable (unconditional reads of known signals/computeds, pure builtins); short-circuits (`&&`, `||`, `??`, `?:`, `?.`) with reads in the skipped arm, unknown calls, props reads and prop-derived consts take `renderEffect` (verify-mode dependency re-collection). Both compiler backends (JS and native) classify identically.

- [#3830](https://github.com/pyreon/pyreon/pull/3830) [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix prop-derived alias inlining crossing function scopes ([#3815](https://github.com/pyreon/pyreon/issues/3815)). `function First(props) { const label = props.label … }` made every later `label` in the module — a sibling component's own local, an import, a module const — compile to `props.label`, throwing `ReferenceError: props is not defined` at mount with no warning (native backend; the JS backend only caught a sibling's local redeclaration). Aliases, `props` names and signal variables are now lexically scoped in both backends (byte-identical): they un-register when their declaring scope ends and a nested binding of the same name hides them. A function-local `signal()` no longer makes a same-named import in a sibling function auto-call. Shadowed locals now stay plain values instead of being wrapped in a needless reactive binding.

- [#3828](https://github.com/pyreon/pyreon/pull/3828) [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop-derived `const` (`const h = foo(props.n)`) now stays live at every use site on the native compiler, matching the JS backend. The member-call and callee fast paths no longer freeze the setup-time value, the expression gate covers `new`, tagged templates, TS wrappers, `await`, update expressions and JSX nested in an expression, and an expression mixing a bare signal with a prop-derived const no longer emits unparseable code (JS) or panics (native).

- [#3870](https://github.com/pyreon/pyreon/pull/3870) [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Preserve signal callable references through optional calls, computed members and TypeScript wrappers in both JavaScript and Rust. Keep lexical function, class, block, loop and catch bindings distinct from outer signals, including parameter defaults and hoisted var declarations. Visit native class expressions and prop-derived computed keys consistently, and retain the exact nested conditional/For regression from issue [#3861](https://github.com/pyreon/pyreon/issues/3861).

- [#3827](https://github.com/pyreon/pyreon/pull/3827) [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The "stateful initializer" call list shrinks from 15 library names to the 5 the `useX` / `createX` naming convention cannot reach (`signal`, `computed`, `effect`, `batch`, `defineStore`), in both the JS and Rust backends. `useForm`, `useQuery`, `useMutation`, `useStore`, `useContext`, `useRef`, `createRef`, `createContext`, `createReactiveContext` and `createSelector` were redundant with the convention and compile identically; a new matrix test pins each of them (both backends) so narrowing the convention fails by name.

- [#3866](https://github.com/pyreon/pyreon/pull/3866) [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix controlled checkbox and radio inputs rendered through `h()` so signal resets update live checked state after user interaction. Preserve the initial form-reset default and honor explicit `defaultChecked` props. Add guidance for diagnosing stale controlled input state.

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apply prop-derived expression substitutions and signal auto-calls together using original source positions in both compiler backends, and terminate static JSX hoists before following statements. Discover and auto-name only real island calls, preserving diagnostic examples in strings, comments and regular expressions so they cannot inject nonexistent hydration imports.

- [#3836](https://github.com/pyreon/pyreon/pull/3836) [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now adopts an explicitly rendered whitespace-only text child (`<First />{' '}<span/>`) instead of skipping the server's space and inserting a duplicate (plus a `Hydration mismatch (text): expected TextNode, got 1` warning). The whitespace decision is made by the client VNode walk — a whitespace text vnode claims the whitespace node the cursor skipped behind it — never by the DOM alone, since explicit and formatting whitespace are the same bytes. The SSR↔hydration parity fuzzers now generate whitespace-only text children. Adds a diagnose-catalog entry for the mismatch shape.

- [#3866](https://github.com/pyreon/pyreon/pull/3866) [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apply compiled static mixed-checkbox props as live DOM state. Expose indeterminate in input JSX types. Apply mixed-checkbox and media-muted props to their live DOM properties. Preserve media attribute defaults and add diagnosis guidance for live boolean state and serialized form defaults.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Audit islands within the nearest application package, support flat projects and author source directories, and retain explicit workspace audits. Cancel deferred dev audits and context regeneration on server close or replacement so closed Vite servers cannot keep scanning or writing files. Update diagnostic guidance and generated API documentation.

## 0.52.0

### Minor Changes

- [#3503](https://github.com/pyreon/pyreon/pull/3503) [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiler audit fixes (both backends, byte-identical):

  - A multi-line JSX attribute (or a JS-string attribute carrying `\n`/`\r`/U+2028) baked a raw line terminator into the `_tpl` HTML string and broke the build with `Unterminated string`; line terminators now bake as numeric entities, a JSX attribute string preserves a well-formed entity once (`title="a&quot;b"` renders `a"b`, not the source text), and a template-literal attribute bakes its cooked value.
  - Static content inside `<script>`/`<style>` (raw-text elements — entities are never decoded there) keeps the h() path instead of an entity-corrupted bake; a void element written with children bails instead of silently dropping them. `renderToString`/`renderToStream` now serialize `<script>`/`<style>` text raw with the React-style break-out escape instead of `escapeHtml`.
  - A plain attribute written AFTER a spread (`<a {...p} rel="noopener">`) bails to h() so it wins over the spread key, as JSX object semantics require — the template path applied the spread last and inverted it.
  - The signal auto-call pass recognises every binding form as a shadow (`catch (e)`, `for (const x of …)`, nested destructuring, block-scoped `let`, function/class declarations); a local sharing a module signal's name was auto-called and threw `x is not a function`.
  - SSR fast path (`ssrTemplate`): a lowercase handler (`onclick={fn}`) is skipped like the h() path skips it — it used to reach `_ssrAttrGen`, which invoked the function during render and baked its return; a literal `aria-*={false}` bakes `aria-*="false"` (was omitted); a method call (`x.join()`, `n.toFixed()`) no longer counts as a string proof (a null return baked `name="null"`), and `String(x)`/`Number(x)` prove a value only while the module does not rebind the global.
  - Plain Mode: a read inside a nested function is no longer hoisted into the effect's tracking prologue (it re-ran the effect on state the body never reads — a timer pile-up); a name shadowed inside the effect is not mistaken for the outer state; a hoisted deep path is optionally chained so the prologue cannot throw before the body's own guard.
  - `renderToString`/`renderToStream`: an accessor child of a raw-text element (`<script>`/`<style>`) whose value is not text is invoked once, not twice.
  - The native backend parses every filename as TSX exactly like the JS backend (a Vite `?v=` id, `.pyreon`, an uppercase extension used to parse as plain JavaScript and return raw JSX as a success); the Reactivity Lens reports props-backed component children; a native panic falls back to the JS backend as documented (`catch_unwind`).

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New detector, `charts-legacy-import`, for code written against the `@pyreon/charts` 0.51 ECharts wrapper. `@pyreon/charts` 0.52 is Pyreon's own engine and the wrapper is removed, so `pyreon check` and the MCP `validate` tool now flag an import of a removed entry (`/manual`, `/vite`, `/webview`) or of the wrapper's names on the main entry (`useChart`, `connect`, `getCore`, the ECharts option types, and a `<Chart options>` render), with guidance on the engine shape to move to.

  It is a diagnostic, not a rewrite: an ECharts option has no mechanical translation to marks, so `pyreon check --fix` and `migrate_pyreon` leave the code unchanged.

  `diagnoseError` also recognises the errors an unmigrated app hits: the bundler's missing specifier for a removed entry and TypeScript's missing member. The detector-tag drift test now derives its code list from the `PyreonDiagnosticCode` union instead of a hand-kept copy that let a new code through.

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

- [#2893](https://github.com/pyreon/pyreon/pull/2893) [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop allocating a per-row closure that the `_bindText`/`_bindDirect` fast path throws away

  For a member-expression callee (`{row.label()}` — the dominant `<For>` row shape) the compiler emitted a `caller` thunk: `_bindText(row.label, __t2, () => row.label())`. That argument exists solely so the runtime's SLOW path can preserve `this` when `source` turns out to be a plain method rather than a signal — the fast path (`source.direct`) returns before ever reading it. So every signal-backed member text/attribute binding allocated one closure per row and immediately discarded it.

  The emit now passes the RECEIVER instead: `_bindText(row.label, __t2, undefined, row)`. `row` is an identifier already in scope, so the argument costs no allocation, and the runtime rebuilds the call with `.call(receiver)` only if it actually reaches the slow path. Both backends emit byte-identically.

  Scope and limits:

  - The receiver occupies its OWN positional slot rather than sharing the third with the thunk, because **a receiver can itself be callable** — `typeof x === 'function'` cannot tell a receiver from a thunk, so one shared slot would invoke the receiver instead of the method (a callable store's `store.getState()` would render the store's own return value).
  - Only depth-1 chains (`row.label()`) use the receiver. Deeper chains (`row.data.name()`) deliberately keep the thunk, because passing their receiver would mean evaluating `row.data` a second time at the call site and could double-fire a getter.
  - Bare-identifier signals (`{count()}`) were already on the 2-arg form and are unchanged.
  - The slot-3 thunk is still honoured, so a runtime can serve output from an older compiler without silently breaking `this`.
  - Wall-clock is a wash: the eliminated allocation is real and structurally visible in the emit, but it sits below measurement resolution (repeated interleaved runs over 10,000 rows produced deltas of both signs, −2.9% to +9.5%). This ships as a defect fix, not a speedup.

- [#3042](https://github.com/pyreon/pyreon/pull/3042) [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76) Thanks [@vitbokisch](https://github.com/vitbokisch)! - During hydration, `dangerouslySetInnerHTML` now TRUSTS the server-rendered DOM instead of re-assigning `el.innerHTML` — React's exact semantics, closing the code-block residual [#3018](https://github.com/pyreon/pyreon/issues/3018) named.

  The problem had two halves, both measured on the docs production build (`/docs/router`, 132 code blocks, 9,111 of the page's 9,511 still-rebuilt body nodes under `.code-block`). First, every one of the 132 code-block `_tpl` calls WAS armed at its real cursor — the [#3018](https://github.com/pyreon/pyreon/issues/3018) deferral worked — and every one bailed in the adopt verifier: an innerHTML-bearing template element is EMPTY (the payload is applied by the bind) while its SSR counterpart is FULL (the server renders `__html` as inner content), so the verifier read the parsed Shiki output as extra elements and cloned the whole template. Second, even a passing verify would have lost the nodes anyway: the compiled bind inlined `el.innerHTML = _h.__html`, re-parsing byte-identical HTML into fresh nodes on its first (mount) run.

  Three coordinated seams close it. The compiler (both backends, byte-identical) now emits `_setHtml(el, expr)` for every `dangerouslySetInnerHTML` binding — the `_setClass`/`_setStyle` rule: export the runtime normalizer, emit a call to it — and bakes a `data-pyreon-html` declaration onto the template element (the `data-pyreon-hole` mechanism; stripped at parse, never reaches user DOM, baked only for a template-empty element). The verifier accepts ANY server children on a declared element — the binding owns them — and marks it on a full match. The shared sink (`applyDangerousHtml`, exported as `_setHtml`) skips its FIRST write to a marked element; every later write — reactive re-runs, post-hydration flips, all of CSR — assigns exactly as before. The h() hydration path marks through `hydrateElement` (the `<select value>` sibling — but skip-first rather than defer, because the reactive form's effect must still run to subscribe). A template with declared innerHTML elements refuses the `<For>` plan-replay fast path the same way holes do: the replay records no marks, so a replayed row's bind would re-parse the children the adoption kept.

  No string comparison is performed, deliberately: innerHTML serialization round-trips differ (entity encoding, attribute quoting), so an equality check would false-negative on identical content. React compares nothing, and neither do we — which buys the same trade React accepted: a client `__html` that GENUINELY differs from the server's shows the server content until the first reactive update. The trade is locked by its own spec. The sanitized `innerHTML` prop is out of scope and still re-assigns (its server DOM is the parse of SANITIZER output, which this trust cannot vouch for).

  Measured on the docs production build (serve-ssg, Playwright Chromium): `<body>` retention 2,010/11,514 (17.5%) → 11,121/11,514 (96.6%). The residual ~393 nodes sit under the docs `api-card` regions and the live `<Example>` mounts — different component shapes, not innerHTML. The app-page fixture is unregressed: 2206/2206 adopted in both arms, hydration median 3.71ms (before) → 3.64ms (after) on the same harness, CIs adjacent — a wash within run noise.

- [#2953](https://github.com/pyreon/pyreon/pull/2953) [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<input value>` / `<textarea value>` now establish `defaultValue` on a client mount, so `form.reset()` behaves the same on a client-mounted page as on a hydrated one

  SSR serializes `value` as a content ATTRIBUTE — it has to, because before JS arrives the box still has to show text — and that attribute is what `form.reset()` restores from, since `input.defaultValue` reflects it. A client mount only ever set the PROPERTY, and a property assignment never creates the attribute. The result was the same form behaving differently depending on how the user arrived:

  ```
  client-mounted, then form.reset()  ->  ""       field clears
  hydrated,       then form.reset()  ->  "hello"  field restores
  ```

  `applyValueProp` (exported to the compiler as `_setValue`) now assigns the property and, on the FIRST application only, sets `defaultValue`. Both compiler backends emit it for `input`/`textarea`, byte-identically; every other element that owns a `value` property (`<progress>`, `<option>`, `<select>`, custom elements) keeps the plain property assignment and pays nothing.

  The default is established once rather than alongside every write, which matters more than it looks: a controlled input writes its signal from `onInput`, so its value binding re-runs on every keystroke. Moving `defaultValue` with it would drag the reset target along with the typing and quietly turn `form.reset()` into a no-op. React draws the line in exactly the same place — `initInput` seeds the default from the initial value, `updateInput` only ever follows an explicit `defaultValue` prop.

  Because the reflected default makes the client's serialized DOM byte-match the server's, `input.value` and `textarea.value` are now ARMED in the SSR↔hydration parity fuzzer instead of masked. `select.value` stays masked deliberately: its default lives in `<option selected>`, and React, Preact and Solid all diverge there identically.

- [#2916](https://github.com/pyreon/pyreon/pull/2916) [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lazy component children — a component's sole JSX child is now built when the component READS `props.children`, not when the `jsx(Comp, …)` argument is evaluated.

  `<Provider><div>{useCtx()}</div></Provider>` lowers to `jsx(Provider, { children: _tpl(html, bind) })`, and `_tpl(…)` is an argument: it ran before `Provider`'s body, so every binding in that child snapshotted the context owner from BEFORE `provide()` and resolved to the default value. Measured on the previous release: the client rendered `DEFAULT`, plain SSR rendered `PROVIDED`, and SSR with `ssrTemplate` (default-on via the vite-plugin) rendered `DEFAULT` — wrong on the client and disagreeing with itself across the flag. The accessor form `{() => useCtx()}` was equally affected, because deferring the read does not move the effect's construction.

  Both compiler backends now emit `{_lc(() => _tpl(…))}` (and `{_lc(() => _ssr(…))}`) for a component's sole child. `_lc` is a memoized, untracked thunk branded as a reactive prop, so the existing `makeReactiveProps` step turns it into a property getter — `props.children` still yields the same VALUE it always did, leaving every structural children consumer untouched. A component that never reads its children now builds nothing at all, which also removes an orphaned, undisposable binding those children used to leave behind.

  Components with two or more children keep the previous eager behaviour: there `props.children` is an array, and deferring it would change what that array contains.

- [#2939](https://github.com/pyreon/pyreon/pull/2939) [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now ADOPTS a compiled template's mount holes, closing the blocker that kept `templatizeComponentChildren` opt-in for its main shape

  A compiled template whose children are all absorbed COMPONENT children is emitted EMPTY and filled at mount by trailing `_mountChild` calls. Its server counterpart holds those components' real output, which the adoption verifier read as "extra elements" — so the whole subtree was cloned and swapped instead of hydrated, and everything below it with it. On a 3-level layout that measured **0 of 4 nodes retained**; the same page with the option off retained 4 of 4.

  It now retains **4 of 4**, with three adoptions.

  Three things had to be right, and doing only the first is a correctness bug rather than a partial win:

  1. **The verifier skips a hole's DOM range.** The compiler DECLARES the element it leaves empty (`data-pyreon-hole`, baked into the template string and stripped by `_tpl` at parse time, so it never reaches user DOM). Declared rather than inferred: `_setChild` and a spread `innerHTML` also fill an empty template element and do not hydrate, so a blanket "an empty element may have extra children" rule would duplicate or discard their content.
  2. **The compiled bind hydrates that range instead of mounting into it.** `_mountChild` threads a per-hole cursor when it runs inside an adopting bind, so a component absorbed into a hole hydrates the server's copy — which recursively arms its own template, and so on down. Relaxing (1) alone leaves the bind appending a second copy beside the server's.
  3. **The range is delimited without any SSR change.** A hole is always trailing — the compiler routes a component child with static content after it through a `<!>` placeholder instead, and no template containing one is adoptable — so the parent element's own tag boundary supplies the extent. SSR emits exactly the same bytes it did before; a per-component range marker would have taxed every hydrated page.

  Whatever the bind does not claim is swept, which is precisely the empty element a clone would have produced. A mis-declared hole therefore costs an adoption, never correctness.

  Both compiler backends emit the declaration byte-identically (locked by the cross-backend equivalence suite and a 5,000-seed fuzz). Plan replay is refused for a hole-bearing template, because a plan records marker spots but not hole cursors.

  **Still opt-in.** The residual is the MIXED shape — a component with a static sibling — which compiles to `<!>` + `_mountSlot` and measures 3/4 retained with the option off against 0/4 with it on. That is the pre-existing dynamic-slot limit reached through a component; its server range markers already exist, and closing it needs a verifier that can adopt a comment-placeholder-bearing template.

- [#2911](https://github.com/pyreon/pyreon/pull/2911) [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiled templates now chain sibling refs instead of re-walking from the parent, making a K-child template cost O(K) DOM property reads instead of O(K²).

  `childNodeAccessor` built every child ref as an independent walk — `__root.firstElementChild`, `__root.firstElementChild.nextElementSibling`, … — so child N cost N+1 pointer reads and an 8-cell row cost 36 reads where 15 would do. Nesting compounded it, because a non-dynamic element passed its own full walk down as its children's base. Each phase-1 capture now chains off the nearest node another phase-1 const already holds.

  This is safe by construction rather than by care: chaining is applied ONLY to expressions emitted into phase 1 (`refLines`), every one of which is captured from the pristine clone before any phase-2 mutation runs, so `__e0.nextElementSibling` and the long walk are the same node. Phase-2 expressions are untouched. The `children[]` indexed-getter cutoff still applies — it is now measured against the hop count AFTER shortening, so a far sibling reached in one hop from a captured neighbour keeps the cheaper chain.

  Mirrored byte-identically in both backends (JS + Rust), locked by the existing cross-backend equivalence and differential-fuzz suites.

  Measured, production build, real Chromium, 2,000 rows x 8 cells, JS half only: 4,443ns/row -> 3,917ns/row. On the two-cell krausest-style row the saving is one pointer read per row and is below that benchmark's noise floor — this is a win for the wide rows real apps render, and is reported as such.

- [#2898](https://github.com/pyreon/pyreon/pull/2898) [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: a nested component setup no longer closes its parent's lifecycle-hook frame.

  `runWithHooks` opened the setup frame with `setCurrentHooks(hooks)` and closed it
  with `setCurrentHooks(null)` — a reset to a constant rather than a restore of the
  caller's frame. Component setup genuinely nests: the compiler lowers an element
  with a conditional or `.map` child to `_tpl(html, bindFn)` whose `bindFn` calls
  `_mountSlot(...)`, and `_tpl` runs `bindFn` synchronously at its call site. So

  ```tsx
  const box = <div>{show && <Child />}</div> // Child's full setup runs HERE
  onMount(() => {
    /* ... */
  }) // frame already closed → dropped
  ```

  ran `Child`'s entire setup partway through the parent's, and every
  `onMount` / `onUnmount` / `onUpdate` / `onErrorCaptured` the parent registered
  afterwards was silently discarded — surfacing only as a dev warning that blamed
  the caller for using a hook "outside component setup".

  The frame is now restored rather than reset, so each component keeps its own
  hooks at any nesting depth.

  `pyreon doctor diagnose` / MCP `diagnose` now also explain the residual case —
  the hook genuinely called outside setup (after an `await`, in a handler, inside
  an effect), which drops the callback silently.

- [#3110](https://github.com/pyreon/pyreon/pull/3110) [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode (experimental): write reactive code as plain JavaScript. A module carrying the `'use plain'` directive (or importing from the new `@pyreon/core/plain` entry) is rewritten by a compiler pre-pass before the JSX transform: `let count = state(0)` declares a signal, bare reads and plain assignments (`count = count + 1`, `count++`, `count += n`) compile to tracked calls and `.set(...)`, `derived(expr)` compiles to a computed, and `effect(fn)` gets total tracking — state mentioned only in a branch, after an `await`, or inside a nested function is subscribed via a hoisted prologue, so a conditional read can never silently lose its subscription. Destructured component props (`function C({ name })`) compile to live `props.*` reads instead of the captured-once footgun, and a component-body `if (<reactive>) return <jsx>` early return re-evaluates when the state flips. Cross-module: `export let x = state(0)` exports the live signal; the vite plugin's signal registry feeds importers on both dialects, and marker-bearing `.ts` store modules are transformed too. Out-of-scope shapes (deep mutation of state objects, destructuring assignment onto state, rest/nested props patterns) warn loudly instead of failing silently, and plain code that never went through the compiler throws with the fix at runtime.

- [#3122](https://github.com/pyreon/pyreon/pull/3122) [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode follow-up tier: deep state, the classic→plain codemod, readiness report, Lens verdicts, and native-target support.

  - **Deep state** — `let user = state({ … })` / `state([ … ])` (a literal object/array initializer) now lowers to `signal(createStore(...))`: member writes (`user.name = x`) and array mutations (`todos.push(t)`) notify with per-key granularity, whole reassignment replaces the store, and every JSX position stays live through the existing signal machinery. `state.raw(v)` opts a literal out to a shallow signal (replace-the-value semantics); non-literal initializers stay shallow — the split is static. Total tracking hoists conditional static member paths (`void (user().name);`), never a write target.
  - **Codemod + readiness** — `pyreon plain [paths] [--write] [--json]`: per-binding classic→plain migration (`migrateToPlain` in `@pyreon/compiler`) whose dry-run is the readiness report with a declined-shape histogram. Object-literal signals convert to `state.raw(...)` — the codemod never changes semantics. A seeded round-trip fuzz oracle (classic → codemod → compile → behavioral DOM diff) locks both directions.
  - **Reactivity Lens** — plain pre-pass warnings surface as `plain-mode` footgun findings in `analyzeReactivity`, at their source locations.
  - **Native targets** — the PMTC compiler runs the same pre-pass via the new light `@pyreon/compiler/plain` subpath; a plain shared-source file emits byte-identical Swift/Compose to its classic twin.
  - **Cross-module** — the vite-plugin signal-export registry now recognizes `state.raw(...)` exports; imported-state member-write warnings give conditional (deep vs shallow) guidance.

- [#3761](https://github.com/pyreon/pyreon/pull/3761) [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode is now production-ready: write reactive code as plain JavaScript (`let count = state(0)`, `count++`, `{count}`) and the compiler emits fine-grained signals.

  - **New markers in `@pyreon/core/plain`.** `signalOf(x)` hands the underlying signal to an API that needs one (it compiles to the bare signal). `state.from(sig)` and `derived.from(sig)` adopt an existing signal (a hook result, a store field) as a plain binding. `derived(() => expr)` is now typed by the thunk's return value.
  - **Newly supported shapes.** Destructuring assignment onto state (`[a, b] = [b, a]`, with exact JS semantics including defaults and rest). Nested props patterns (`{ user: { name } }` reads `props.user.name` live). A top-level `...rest` in props becomes a reactive `splitProps` copy, so `{...rest}` stays live.
  - **Project-wide mode.** `pyreon({ plain: true })` compiles every app module as plain with no per-file directive; a `'use classic'` directive opts a file out. `@pyreon/zero` forwards the option to its SSR build.
  - **Codemod (`pyreon plain --write`).** Converts far more real code and no longer changes behaviour or types:
    - Arrow handlers that return a write (`() => x.set(v)`) now convert.
    - Signals passed as values, stored, or used through `.subscribe` now convert via `signalOf`.
    - Complex `.update` callbacks now convert via `x = (fn)(untrack(() => x))`.
    - Fixed: an `.update` substitution discarded rewrites inside the callback body. `.update` inside an effect or computed no longer adds a subscription.
    - Fixed: marker names that collide with a local binding are aliased, and `type` modifiers on kept imports are preserved.
    - Exported signals now decline, since their importers still call them.

    - `pyreon plain` skips test and spec files unless `--include-tests` is passed. Test runners often run without the `pyreon()` plugin, where plain code can't compile.

    Across this repo's 883 example files: 86 declined before, 0 now.

  - **Native compiler.** Plain Mode's `void (…)` tracking hints lower to the plain value. Before, a derived value with a conditional read emitted an empty string on iOS and Android. The emit is now deterministic: name counters are reset per file, where they used to drift with whatever the process compiled first.
  - **Vite plugin fix.** Dev mode's source-location injection no longer rewrites the text `effect()` or `signal()` inside JSX (for example, prose in a `<Code>` demo) into a broken call. Each match is now confirmed against the AST.
  - **Plain Mode safety net.**
    - New `pyreon/plain-mode-footgun` lint rule (on in `recommended`). It reports every Plain Mode compile-time warning, such as mutating shallow state or writing to a `derived` value, as an error in the editor and CI. Before, these only printed in the Vite terminal while the app was silently wrong.
    - Reactivity lint rules that opt into `meta.plainLowered` also check plain files, by linting their compiled form and reporting at the source line: `no-signal-in-loop`, `no-nested-effect`, `no-unguarded-async-signal-write` and `no-unbatched-updates`. Without this, plain files were invisible to them.
    - `detectPyreonPatterns`, which backs MCP `validate`, `pyreon check` and doctor, gains a `plain-mode` code for the same warnings.
    - The "did not compile" runtime error now names the usual cause: a test runner without the `pyreon()` plugin.
  - **Scaffold.** The `create-zero` counter page is written in Plain Mode.

- [#3122](https://github.com/pyreon/pyreon/pull/3122) [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode pre-pass, native: a Rust mirror of `transformPlain` in the napi binary (`transformPlain` export). `transformJSX` prefers it when the loaded binary ships the export — older per-platform binaries fall back to the JS implementation transparently, and the JS implementation remains the oracle. Byte-equality (output code and the full warnings array) is locked by a cross-backend differential suite: a 31-shape corpus covering every dialect feature plus a seeded grammar fuzz (300 seeds in CI; a 10,000-seed sweep ran clean).

- [#2970](https://github.com/pyreon/pyreon/pull/2970) [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two SSR fast-path divergences where the compiled `_ssr` output disagreed with the `h()` path.

  **A function-valued attribute serialized the closure SOURCE.** The compile-to-string SSR fast path picks the lean `_ssrAttrGen` / `_ssrAttrUrl` helpers from the attribute NAME alone, but whether `renderProp` resolves a value depends on the value's TYPE — so the name-based selection could never rule out the function branch, and both helpers omitted it. A bare identifier holding an accessor (`d={geometry}` where `geometry` came from a prop or a `const`) rendered as `d="() =&gt; geometry()?.path ?? &quot;&quot;"` instead of the resolved value: visible in the SSR HTML and a guaranteed hydration mismatch, since the client's `applyAttrProp` resolves. Affected the lean subset only — `d`, `id`, `title`, `role`, `data-*`, `href`, `src` — while `class` / `style` / `aria-*` / camelCase names (which route through `renderProp` verbatim) were correct, which is why the shape hid. Resolution now runs before the URL guard, so an accessor returning `javascript:` is stripped rather than stringified.

  **A prefilled `<textarea>` server-rendered blank.** `<textarea>` has no `value` CONTENT attribute — the value IS the element's text content — so `renderProp` skips it and emits it as the child. The fast path serialized it as an attribute instead, producing a dead `value="…"` and an EMPTY textarea: any server-rendered draft, bio or comment came back blank, stayed blank with JS off, and mismatched on hydration. `<textarea value>` now bails to the `h()` path, joining the existing `select` / `option` bail for the same PZ-09 concern; the bail is placed at the attribute seam so it also covers the compile-time bake arm and costs nothing for a `<textarea>` without a `value`. Mirrored in both compiler backends.

- [#2950](https://github.com/pyreon/pyreon/pull/2950) [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Templatize COMPONENT children by default — the mixed shape now hydrates too

  `templatizeComponentChildren` absorbs a component child into the enclosing
  `_tpl()` template instead of bailing the whole element to `h()`. It is worth a
  measured −13.0% on the 2,047-component deep-tree mount (41% of the gap to
  Solid), and it has been opt-in because it cost hydration retention. It now
  **defaults ON** in `@pyreon/vite-plugin`. The compiler primitive stays opt-in,
  the same split `ssrTemplate` uses, because the emit injects an import.

  Two things changed to make that safe.

  **The mount hole no longer has to be the element's whole content.** A hole is
  marker-free because it is TRAILING — the element's own closing tag supplies its
  extent — and that never required the element to be EMPTY, only for the hole to
  come last. So an element with static children followed by components is now
  declared a hole that starts after them: the compiler bakes the static prefix as
  usual, and the verifier matches those children first and starts the hole cursor
  after them. How many there are is read off the template itself, so no count
  crosses the compiler/runtime boundary to drift, and the all-components case is
  the same code path with a count of zero. The shape this closes measured 3 of 4
  nodes retained with the option OFF and 0 of 4 with it ON; it now retains 4 of 4.

  **Shapes that cannot adopt are no longer absorbed at all.** The emitter takes
  exactly `[element*][component+]` and bails everything else to `h()`, which is
  byte-identically what it emits with the option off. The `<!>` + `_mountSlot`
  form for components is gone: it rendered correctly, but produced a template
  containing a comment, which the adopt verifier refuses — so it cost more
  retention than the absorb bought. The result is that the option changes an emit
  exactly when it absorbs, and there is no shape it makes worse.

  Also fixes a latent interaction between this option and `collapseRocketstyle`.
  Both rewrite the same node; collapse decided whether to wrap its call in JSX
  braces from the node's AST parent, which is still a JSX element even after the
  template pass has relocated that node's text into a call argument. The result
  was `_mountChild({__rsCollapse(…)}, …)` — not parseable JavaScript. It needed
  both features at once, so it was unreachable while this one was opt-in.

  Set `templatizeComponentChildren: false` to restore the previous emit.

- [#2924](https://github.com/pyreon/pyreon/pull/2924) [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler): mirror `templatizeComponentChildren` into the native (Rust) backend

  `templatizeComponentChildren` shipped opt-in and, while it was on, FORCED the
  compiler's JS backend — deliberately, so the two backends could not disagree and
  a bisect of the feature could not pass against a "reverted" build. That made
  enabling the option cost a ~10x slower transform for the whole build.

  The native backend now emits the same bytes, so the force is gone.

  **Parity.** 1,183 real `.tsx` files across the repo compile byte-identically at
  the default (3,549 comparisons, 0 differences — and the same harness reports 209
  differences with the option on, so it discriminates). The seeded differential
  fuzz gains a fourth mode, `client-tpl-components`, proven at **20,000 seeds x 4
  modes** with the grammar extended to the shapes this feature's gate
  discriminates: self-closing component children, member/namespaced tags
  (`<Ns.Comp/>`, which `jsxTagName` reports as `''`), bare and nested fragment
  children, and runs of 1-3 component siblings with and without interleaved static
  content. `native-equivalence.test.ts` gains a 29-case hand corpus for the shapes
  a reader needs to see named.

  The fuzz mode also asserts it is ALIVE — that the option changes the emit for a
  real fraction of seeds, in BOTH shapes (append `_mountChild` and placeholder
  `_mountSlot`). A differential mode that never changes the output would pass
  byte-identically against a backend where the option was never implemented.

  **Transform cost.** 173 real `.tsx` files (333 KiB), 9 interleaved passes,
  median: native 3.2ms off / 3.8ms on; JS 34.5ms off / 37.4ms on. So the forced-JS
  path cost **9.7x** with the option on, and that is what is removed. The option
  itself costs native ~1.22x, because elements that used to bail early now take
  the real template path — small in absolute terms and honest about doing more
  work.

  **The runtime win survives, by construction rather than by re-measurement.**
  Building `examples/benchmark` with the option on produces a byte-identical
  bundle from both backends (`sha256 9400e813…` from each; the JS arm verified to
  really be JS by its ~10x slower transform). Re-measured anyway on the native
  build: the 2,047-component deep-tree mount goes **4.57ms → 3.90ms (−14.7%)**,
  CIs strictly disjoint, controls within 2.3%. `ui-showcase-regression` is **26/26
  with the option ON** — verified live by the dev server's own output showing real
  `<Title>`/`<Paragraph>` component children absorbed into the parent `_tpl` and
  mounted through phase-1 refs.

  **Still default OFF.** This removes one of the two blockers `[#2914](https://github.com/pyreon/pyreon/issues/2914)` named. The
  other is unchanged and independent: a `_tpl` result is SWAPPED at hydration, so
  every element this newly templatizes stops adopting its SSR DOM. The plugin's
  one-time warning keeps that half and drops the now-false JS-backend half.

- [#2917](https://github.com/pyreon/pyreon/pull/2917) [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `templatizeComponentChildren` — absorb COMPONENT children into the enclosing
  `_tpl()` template instead of bailing the whole element to `h()`. **Opt-in,
  default off.**

  The template emitter bails on a component child, so one `<Node/>` makes
  `templateElementCount` return −1 for that element and every ancestor — an app's
  whole composition skeleton lowers to `h()` + `mountElement`. With the option on,
  the skeleton bakes into the template HTML and each component child is mounted
  into the clone: `_mountChild` appended when nothing static follows it (no
  placeholder comment), `_mountSlot` + a `<!>` placeholder otherwise.

  Measured on the 2,047-component deep-tree mount — production builds, real
  Chromium, three interleaved passes, arms verified by grepping the built bundle
  for the baked `<div class="branch"></div>` template before reading any number:
  **4.53ms → 3.94ms (−13.0%)**, with Vanilla/Solid/React/Vue/Svelte as in-run
  controls all moving ≤2% except two noisier arms at ≤5.5%. The gap to SolidJS
  closes 1.31ms → 0.77ms, i.e. **41% of the remaining deep-tree deficit**;
  standing 1.41× → 1.24×.

  Ordering is safe by construction. A `_tpl` bind runs when the CALL EXPRESSION
  evaluates, so a bind that MOUNTS COMPONENTS is ordered against the enclosing
  component's setup. A component's sole child is `_lc`-deferred, and every other
  eager-argument position (multi-child component parent, member/namespaced tag
  parent, fragment, expression container) bails to `h()`.

  **Why it stays off by default:** a `_tpl` result is SWAPPED at hydration, so
  every element this newly templatizes stops adopting its SSR DOM — and so does
  everything below it. Measured on a 3-level layout, node retention 4/4 → 0/4 (it pinned 3/4 when written; [#2918](https://github.com/pyreon/pyreon/issues/2918) then taught hydration to ADOPT compiled templates, so the OFF arm now keeps all four).
  Only enable it for a client bundle that never calls `hydrateRoot()`. The plugin
  warns once when it is on, because it also forces the compiler's JS backend (no
  native mirror yet).

- [#2764](https://github.com/pyreon/pyreon/pull/2764) [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `auditTestEnvironment` no longer reports two false-positive HIGH findings, and the
  "zero HIGH/MEDIUM" invariant is now asserted instead of merely documented.

  Two file classes carry `{ type, props, children }` literals that are not Pyreon VNode
  mocks, so the "no `h()` import" signal was structurally inapplicable:

  - `*.types.test.ts(x)` — type assertions never render; the literal is a cast used to
    obtain a value of the type under assertion, so "add a real `h()` test" is not a fix.
  - `@pyreon/document` tests — `DocNode` is that package's own tree format which happens
    to share the shape. Those tests call the REAL `Document`/`Page`/`Text` constructors
    and the real `render`; there is no `h()` anywhere in the package to import.

  `.agents/rules/test-environment-parity.md` specifies the pre-merge guard as "verify
  HIGH + MEDIUM count is still 0", and the scanner's own test file recorded that T1.2
  achieved it — but nothing asserted it, so the count drifted back to 2 unnoticed. A
  documented invariant with no test is a convention, not a guard; the real-repo count is
  now locked at zero and names the offending paths on failure.

### Patch Changes

- [#2768](https://github.com/pyreon/pyreon/pull/2768) [`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two new static detectors for the "accessor used as a VALUE" bug class, plus a hook tier for `static-early-return-conditional`:

  - `accessor-uncalled-in-template` — a tracked accessor binding interpolated UNCALLED into a template literal (`` `${itemWidth}%` `` where `itemWidth = computed(...)`) stringifies the function SOURCE into the output — a CSS value / DOM text silently renders `() => …` (upstream-reported shipped bug; the compiler's signal auto-call pass covers JSX expression regions, not template interpolations). Fix named in the message: call it (`${itemWidth()}`). Tagged templates are excluded (a `css`/`styled` tag legitimately receives function interpolations).
  - `accessor-uncalled-in-condition` — a tracked accessor binding used BARE (or under `!`) as the whole test or a top-level `&&`/`||` operand of an `if`/ternary outside JSX. An accessor is a function — always truthy — so `if (!has)` is dead and `if (has)` always-taken. `typeof x === 'function'`, `x == null`, property access, and guard shapes where the name is called in the same statement never fire.
  - `static-early-return-conditional` now also fires on a zero-arg call of a hook-result const (`const loading = useLoading(); if (loading()) return <Skeleton/>`), exactly parallel to the signal tier.

  All three share one binding collector. Zero-false-positive gating: hook-tier bindings (`const x = useX(...)`) fire only with in-file proof the binding is callable (a plain zero-arg `x()` call — `useId()`-style plain values and nullable `useRouter()`-style handles stay silent), and any name also bound by a non-accessor declaration/param/import anywhere in the file is ambiguous under the scope-blind collector and never fires (both shapes found by real-corpus validation over 4,451 files — 0 findings after gating). A new `diagnoseError` catalog entry teaches the rendered-function-source symptom.

- [#3302](https://github.com/pyreon/pyreon/pull/3302) [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now ADOPTS the SSR text node behind a mixed-content interpolation,
  instead of rendering its value twice.

  An element whose last child is an interpolation, with any sibling before it,
  rendered the value TWICE and left a stray close marker:

  ```
  SSR       <div class="b">Count: <!--$-->7<!--/$--></div>
  hydrated  <div class="b">Count: 77<!--/$--></div>
  ```

  `<p>Hello {name}</p>`, `<div>Count: {n()}</div>`, `<p><b>B</b>{tail()}</p>` —
  among the commonest shapes a rendered page contains.

  The compiler bakes a `<!>` placeholder for such a slot and used to inline
  `createTextNode("") + replaceChild` against it. That is right for a CLONE and
  wrong for an ADOPTED container, where the placeholder ref resolves to the live
  `<!--$-->` opening the range that already holds this slot's server-rendered
  text. The bind wrote the value into its fresh node while the server's own text
  survived beside it.

  `_mountSlot` has been marker-aware for ELEMENT slots since the compiled path
  became a consumer of the SSR range. The text slot never joined that agreement,
  because its swap is INLINE generated code the runtime cannot intercept — so the
  fix is a new runtime helper, `_textSlot`, carrying the same
  clone-vs-marked-range discrimination, which both compiler backends now emit in
  place of the inlined pair.

  **This supersedes [#3299](https://github.com/pyreon/pyreon/issues/3299) and removes it.** That PR fixed the same defect by
  REFUSING the shape in the verifier so the element rebuilt — correct, and
  deliberately minimal, because a correctness fix should not wait on a compiler
  change. It paid for correctness with adoption, and now that the text bind is
  adoption-aware the refusal would only cost the adoption back: with [#3299](https://github.com/pyreon/pyreon/issues/3299) on
  `main` and `_textSlot` in place, the adoption specs read 0 instead of 3/3, 3/3
  and 4/4. So the guard is deleted here, and its own specs are kept — they lock
  the OUTPUT half of the contract while the new file locks the adoption half.

  Measured on the shapes above, SSR then hydrate, counting node identity:

  | shape                  | before                    | [#3299](https://github.com/pyreon/pyreon/issues/3299) | now                      |
  | ---------------------- | ------------------------- | ----------------------------------------------------- | ------------------------ |
  | `<p>Hello {n()}</p>`   | 3/3 adopted, WRONG output | correct, rebuilt                                      | **3/3 adopted, correct** |
  | `<p><b>B</b>{t()}</p>` | 4/4 adopted, WRONG output | correct, rebuilt                                      | **4/4 adopted, correct** |

  Adoption is not a nicety here: a rebuilt node loses typed input, focus, scroll
  position and any listener attached by non-Pyreon code, so this is a correctness
  metric before it is a speed one.

  An empty range (`<!--$--><!--/$-->`, the accessor rendered `''`) and any range
  holding content a polymorphic binding will replace are handled explicitly —
  cleared depth-counted so a nested range cannot end the walk early, then given a
  fresh node. Correct, simply not adopted.

  Two gaps let the original defect ship. The hydration parity fuzzer builds its
  trees with `h()` and never `transformJSX`, so it reaches the runtime path only
  and structurally cannot see a compiled-template defect — a gap its own record
  already names as owed. And a real `@pyreon/zero` page re-mounts most of its body
  rather than adopting it, so the broken branch rarely ran where it would be
  noticed. The new specs compile through the REAL transform for that reason, and
  assert node identity and the `runtime.tpl.adopt` counter alongside the HTML — an
  output-only suite would pass for a fix that gave up adoption.

  Bisect-verified in both halves. Neutering `_textSlot`'s marked-range branch
  fails five specs with `Hello AdaAda` / `Count: 77` / `tailtail` / `v=11`;
  reverting the JS emit with the native binary moved aside (so the JS backend is
  actually exercised) fails the same five. Both backends emit `_textSlot`
  byte-identically, locked by the compiler's native-equivalence suite.

  Three compiler specs asserting the old emit were updated rather than deleted:
  each protects an invariant this change preserves — mixed content still uses a
  comment placeholder rather than a baked space that would merge during parsing,
  and PZ-08's slot target is still the phase-1 hoisted const, never a walk
  re-evaluated after `_mountSlot` mutated the sibling list.

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `smooth` and `step` are now exported from the `@pyreon/charts` root, so a `<Line curve={smooth}>` needs no `/engine` import. The docs, README and manifest examples now use the `<Chart>` grammar. The typed-channel claim is corrected: `<Chart<Row>>` checks its own channels, but a mark checks its field names only when given the row type (`<Bar<Row> y="revenue">`). The charts import migration routes `smooth`/`step` to the root.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The technical indicators are now `<Chart>` marks: `<Sma y window>`, `<Ema y window>`, `<Trend y>` and `<Bollinger y window k>` (a filled envelope `k` standard deviations wide, 2 by default, plus its middle line). They draw exactly what the array form's `sma`, `ema`, `trend` and `...bollinger` factories draw. Under a `color` pivot each series gets its own indicator over its own column. A mark with no `window` is skipped with a dev warning.

  Each indicator component carries its own factory, so a `<Chart>` without one does not bundle the indicator arithmetic. The resolver code shared by all indicators adds about 0.2 KB gzipped to `<Chart>` + `<Line>` (43.9 KB to 44.1 KB).

  On iOS and Android the compiler desugars the tags to the same `sma` / `ema` / `trend` / `...bollinger` calls, and the emit is byte-identical to the array form when `window` and `k` are numeric literals. The charts import migration lists the new names.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `CHARTS_ROOT_NAMES` (the `@pyreon/charts` 0.51 → 0.52 migration name table) was missing `date` and `formatDate`, both real exports of the package's main entry — so `detectPyreonPatterns`'s charts-migration sync test would have flagged a name the new entry legitimately exports, and a false positive there is exactly the class this table exists to prevent (telling a user to rewrite working code). Added both names in their sorted position.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: the README gains a "Native geometry" section stating that every `@pyreon/charts/plot` family is generated into `PyreonChartEngine.swift` / `.kt`, which API shapes exist because of the crossing (index hits, `{ min, max }` domains, ISO/day dates, `rampColor`, `calendarValues`, `parallelRows`, the seeded LCG), and what stays web-only (hosts, gestures, sonification, the tween); the manifest's multiplatform rationale says the same, and the derived web-only rationale in `@pyreon/compiler`'s native audit and `@pyreon/native-compiler`'s web-only warning carries the same text.

- [#3177](https://github.com/pyreon/pyreon/pull/3177) [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PieChart>` and `<GaugeChart>` from `@pyreon/charts/plot` cross to native: PMTC lowers them to the new runtime `PyreonPieChart` / `PyreonGaugeChart` views (SwiftUI + Compose), drawn by the generated `PyreonChartEngine` — web and native render the same byte-locked geometry. Accessor props pass through as closures (the wrappers are generic over the row type, with `Number`/`Int` seams for integer columns), `data-testid` + a11y ride the special-emitter tail, and the decline paths warn by name (an `(d, index)` accessor, missing required props, the web-only legend/hit-testing surface). The charts manifest now declares `nativeFrontend`, so subpath imports of the web-only components (`PlotChart`, heatmap, candlestick) get the per-package advice instead of silence — the symbol-level warn table lookup is root-normalized (`@pyreon/charts/plot` matches the `@pyreon/charts` entry).

  The diagnose catalog teaches the unlowered-chart-tag error: `cannot find 'PieChart' in scope` / `Unresolved reference 'PlotChart'` now explains the radial decline paths and the web-only cartesian family, with the `<Web>` remedy.

- [#3725](https://github.com/pyreon/pyreon/pull/3725) [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compat-layer `lazy()` / `defineAsyncComponent()` now take part in the SSR lazy contract: `renderToString` and `renderToStream` wait for a still-loading chunk (via `__load`) instead of rendering nothing or the `<Suspense>` fallback, and hydration adopts the server content.

  - The compat `jsx()` runtimes wrapped a lazy component, hiding `__loading` / `__load` behind the wrapper — `<Suspense>` never showed its fallback on the client and the server could not see a pending chunk. Compat lazies are now marked `nativeCompat`.
  - `@pyreon/react-compat` and `@pyreon/preact-compat` previously re-exported `@pyreon/core`'s `lazy`, which mounts the loaded component raw: a lazily-loaded component using hooks threw "Hook called outside of a component render". Their `lazy` now mounts it through the compat wrapper, like `jsx()` does.
  - `@pyreon/solid-compat`'s `lazy` and `@pyreon/vue-compat`'s `defineAsyncComponent` expose `__load` (settles, never rejects) and keep their load-on-first-use semantics.
  - `@pyreon/vue-compat`'s `<Suspense>` renders core's `Suspense` as a child vnode instead of calling it, so the server recognises the boundary.
  - `@pyreon/core`'s `Suspense` is marked `nativeCompat`, so react/preact/vue-compat's `jsx()` no longer wraps it (solid/svelte-compat already routed it natively).
  - solid/svelte-compat's component wrapper forwards `__load` alongside `__loading`, so a core `lazy()` reaching it is still waited for on the server.
  - `@pyreon/compiler`: a diagnose-catalog entry for "Hook called outside of a component render" pointing at a core `lazy()` used in a compat app.

- [#3318](https://github.com/pyreon/pyreon/pull/3318) [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bake LITERAL expression children into the template HTML. `{"t"}`, `{54}`,
  `{null}`, `{true}`, `{undefined}` and a substitution-free template literal used
  to emit a `<!>` placeholder plus `_setChildAt(parent, p, "t")` — a runtime call
  per literal on every mount — while plain JSX text baked. They now bake exactly
  like plain text (escaped for the template parser; `&` and `>` unconditionally,
  since a JS string is data, not markup), adjacent texts merge into ONE entry the
  way the parser merges them, and null/boolean/undefined bake nothing, which is
  the JSX contract (the old `{false}` → "false" divergence is closed).

  Why it matters beyond the mount call: the server renders the same literal as
  plain text with no range markers, so the compiled-template adopt verifier found
  a placeholder with no `$` range and bailed — this ONE shape was every root swap
  (78 of 300 seeds) the compiled-path hydration parity fuzz recorded. A numeric
  literal bakes only when its source is its `String()` form (plain decimal, no
  exponent/leading zeros/trailing fraction zeros, ≤ 15 digits); `1.50`, `1e3`,
  `-1` keep the runtime path. Both backends, byte-identical (native-equivalence +
  the differential fuzz).

  Same sweep, second fix: `<textarea value="0">` (string attribute or literal
  expression) baked a DEAD `value` attribute — a textarea's value is its text
  content — so a static textarea mounted EMPTY on the client, and its SSR form
  `<textarea>0</textarea>` never adopted. It now emits the one-time `_setValue`
  the reactive form already uses (the PZ-09 select rule, one tag over), against a
  phase-1 element const; both forms mount with the value and hydrate in place.

- [#3489](https://github.com/pyreon/pyreon/pull/3489) [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two detector/pre-pass fixes found while covering the compiler's branches.

  - Plain Mode (native backend): a `.ts` / `.mts` / `.cts` module is now parsed WITHOUT JSX, mirroring the JS pre-pass. The Rust mirror forced JSX on for every extension, so a generic arrow `<T>(x: T) => x` or an angle-bracket assertion `<number>x` made the parse fail and the module was silently treated as not-plain — its `state()` calls then reached the runtime and threw.
  - `on-change-input`: the `type` probe now reads an `<input>` written with a closing tag (`<input type="checkbox" …></input>`), which arrives as a JSX opening element; it previously reported such a checkbox as text-like.

- [#3314](https://github.com/pyreon/pyreon/pull/3314) [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two template-emit fixes found by the new compiled-path hydration parity fuzz,
  in both backends (byte-identical, native-equivalence locked):

  - A DYNAMIC children expression in a template slot — `{props.children}` — is now
    wrapped in an accessor exactly as the h()/SSR emit wraps it (`shouldWrap`). It
    was passed BARE to `_mountSlot`, which handed the CHILD's own accessor to the
    slot: one reactive level on the client where the server markup carried two
    (`<!--$--><!--$-->x<!--/$--><!--/$-->`). Hydration adopted the outer range,
    mis-walked the inner one and mounted the child's text a second time
    (`<Comp>{() => sig()}</Comp>` rendered `propalphaalpha`); a reactive
    `children` prop was also frozen at bind time. A static local stays bare.

  - `elementHasDynamic` now looks THROUGH fragments. `<b><i/><>{x}</></b>`
    flattens to a placeholder child of `<b>` at emit time, but `<b>` never got a
    phase-1 const, so its walk was inlined into the phase-2 `_setChildAt` and
    evaluated AFTER an earlier placeholder had been replaced —
    `null.replaceChild`, a client-mount crash on two fragment-wrapped texts in
    one template.

- [#3095](https://github.com/pyreon/pyreon/pull/3095) [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: cut per-node allocations in the JS transform (byte-identical output)

  Internal transform-speed improvements to the JS backend (the fallback path; the
  Rust backend is the default). Emitted output is byte-identical — verified against
  the full compiler suite plus a client+SSR differential across signal auto-call,
  prop-derived, event, SSR-attr, and element-var shapes.

  - `scopeBoundSignals` / `scopeBoundPropDerived` are called for every AST node of
    every signal-/prop-referencing expression (the highest cumulative node-visit
    count in the transform). Each unconditionally ran `out.filter(closure)` — a
    fresh closure + array — even though `out` is empty for the overwhelmingly common
    node kinds. Guarded with `if (out.length === 0) return out` (the local `out` is
    a fresh array per call, so returning it is identical to returning `[].filter`).
  - Three inline `/^on[A-Z]/` regex literals now reuse the existing module-level
    `EVENT_RE` (a regex literal is re-allocated per evaluation); the SSR `/[A-Z]/`
    and element-var identifier regexes are hoisted to module-level `UPPER_RE` /
    `IDENT_RE`. No `g`/`y` flags, so the shared instances are stateless under `.test`.

- [#3518](https://github.com/pyreon/pyreon/pull/3518) [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Refuse event-handler attributes on every render path, not just one

  An inline `onclick="…"` is executable markup, and the refusal added in [#3432](https://github.com/pyreon/pyreon/issues/3432)
  reached exactly one of the sinks a prop can travel through. Verified executing in
  real Chromium, three did not refuse it: the `h()` path wrote it on any SVG /
  MathML element (its foreign-namespace branch returns before the later checks),
  the compiled template sink (`_setAttr`) wrote it on plain HTML too — and CALLED a
  function-valued one to build the string — and the compiled SSR sink
  (`_ssrAttrGen`) serialized it, because the compiler's own `on*` bail is
  camelCase-only.

  The name set was HTML-only as well: enumerating the `on*` IDL handlers a shipping
  browser exposes on the HTML, SVG and Window prototypes found 36 missing,
  including SVG's SMIL handlers (`onbegin` / `onend` / `onrepeat`) and the
  vendor-legacy names browsers still compile (`onmousewheel`, `onwebkit*`,
  `onbeforecopy`, `onsearch`). The set is now a vocabulary union and is ratcheted
  against a real browser so a new handler reds a gate instead of becoming a sink.

  `@pyreon/head` had no attribute guard at all, in either of its renderers: an
  attribute NAME went out raw, so a user-keyed object could inject sibling
  attributes (`{ 'name x="y" onload': 'z' }` serialized as
  `<meta name x="y" onload="z">`), and `javascript:` URLs on `<link href>` /
  `<script src>` were emitted verbatim. Head now runs the same guards the element
  renderer already ran, sharing the predicates rather than re-deriving them.

  Scripted-SVG detection in `data:image/svg+xml` URIs required whitespace before an
  `on*=` handler; a slash separator, a comment-looking one, and no separator at all
  (the closing quote of the previous attribute) each produced a live handler and
  were allowed.

  The documented camelCase props (`onClick`) are unaffected, and attributes that
  merely start with "on" (`once`, `onyx`, `only`) still render.

- [#3169](https://github.com/pyreon/pyreon/pull/3169) [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Export `ERROR_PATTERNS` from the browser-safe `diagnose` subpath so the error
  catalog can be held to a contract as a whole rather than spot-checked entry by
  entry. `diagnoseError` returns the first match, so an entry that throws, renders
  an empty `fix`, or reads a capture group its own pattern cannot produce does not
  just fail itself — it decides what every entry after it can answer.

- [#3753](https://github.com/pyreon/pyreon/pull/3753) [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh to latest. `@pyreon/dnd` moves to `@atlaskit/pragmatic-drag-and-drop` 4 and `-hitbox` 3 (the auto-scroll adapter already required core 4, so v3 core would have been installed twice). Runtime deps of the other packages move to their latest in-major releases (`oxc-parser` 0.152, `magic-string`, `@tanstack/query-*` 5.104, CodeMirror, tiptap, `yjs`, `sharp`, `vite`, …).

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

- [#2879](https://github.com/pyreon/pyreon/pull/2879) [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Diagnose catalog: teach the `elementRef` `.current` assignment TypeError

  `elementRef()`'s `.current` is a read-only getter (the value is set by
  CALLING the ref, which is what the runtime does at mount/unmount). Code
  migrated from `createRef()` that assigns `el.current = node` throws
  `Cannot set property current of … which has only a getter` — `pyreon doctor
  diagnose` / MCP `diagnose` now explain the callable-ref contract and point
  at `el(node)` or `createRef()`.

- [#3192](https://github.com/pyreon/pyreon/pull/3192) [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Teach `pyreon doctor diagnose` / MCP `diagnose` the loader circular-reference
  error, which the catalog did not cover at all.

  `@pyreon/router`'s loader serializer throws `[Pyreon] Loader returned circular
  reference at "…"`. It is one of the few SSR failures that surfaces as a hard 500
  with a stack pointing into framework code, and the cause is almost always an ORM
  instance with its back-references intact rather than anything the author wrote
  deliberately — so the paste-the-error path is where it should be answered.

  The diagnosis names the distinction the serializer actually draws, because that
  is the part a reader gets wrong: a SHARED reference (`{ author: user,
  lastEditor: user }`) is a DAG and serializes fine, so this error means the graph
  genuinely closes on itself. The fix points at a plain projection and says why
  that is worth doing regardless — everything a loader returns is embedded in the
  HTML and shipped to every visitor, so returning a whole ORM row also ships
  columns the page never renders.

- [#2773](https://github.com/pyreon/pyreon/pull/2773) [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose` (and the MCP `diagnose` tool) now teach the mock-vnode audit's residual footgun.

  The test-environment audit matches on **shape**: a `{ type, props, children }` literal in a test file reads as a hand-rolled mock VNode, which is the real anti-pattern — PR [#197](https://github.com/pyreon/pyreon/issues/197)'s silent metadata drop stayed invisible for a package's whole lifetime because no test used the real `h()` form.

  That shape is not exclusive to Pyreon. A package with its own tree format carries it while its tests call the real constructors, and the audit cannot tell the two apart from the literal alone. The entry says so, and names the reflex the exemption invites: when your own package has such a tree, the fix is an explicit ratchet entry, **not** a widened heuristic. A general rule for "this literal is not a VNode" hides the findings the audit exists to surface.

- [#3776](https://github.com/pyreon/pyreon/pull/3776) [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Show a visible error when a loaded Example component fails to render, and keep sibling examples interactive.

  Mark generated static 404 pages so the client mounts the requested route instead of hydrating a fallback from a different route. This prevents duplicated 404 content and stale fallback loader data on catch-all and dynamic routes.

  Render the first resolved loader data for leaf routes without a pending component. Preserve the pending component's minimum display interval when configured.

  Add a diagnostic explaining first-loader data that remains empty on affected router versions, including the upgrade path.

- [#2939](https://github.com/pyreon/pyreon/pull/2939) [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a fragment-wrapped absorbed component child losing its phase-1 element ref

  `templatizeComponentChildren` gives an element a phase-1 `const __eN` ref when it absorbs a COMPONENT child, because that child's `_mountChild` runs in phase 2 — after a preceding `_setChildAt` / `_mountSlot` has already detached the node an inlined walk would start from (PZ-08).

  The scan that decided this read only DIRECT children, while `flattenChildren` — which the emit actually uses — recurses into fragments at any depth. So `<div>{x}<section><><Leaf /></></section></div>` absorbed the component but got no ref, and its `_mountChild` received `__p0.nextSibling` evaluated after `__p0` was gone: a null parent, rendering `<section></section>` with the component silently dropped.

  Both backends now mirror `flattenChildren`'s fragment recursion. Pinned by two shapes in the ON-vs-`h()` equivalence table.

  Bisect-verified per BACKEND: reverting only the JS side leaves all 28 specs green, because `transformJSX` prefers the native binary.

- [#2850](https://github.com/pyreon/pyreon/pull/2850) [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three detector/rule precision fixes, each found by running the analyzers against
  the framework itself and reading what they flagged.

  - `static-return-null-conditional` had NO signal gate, unlike its documented
    sibling `static-early-return-conditional`. It fired on every top-level
    `if (cond) return null`, including `if (typeof document === 'undefined')` —
    an SSR guard that can never re-evaluate — and told the author to wrap it in a
    reactive accessor. Now gated on a tracked binding in the condition, matching
    the sibling and the message's own claim.
  - `pyreon/no-unbatched-updates` counted any `.set()` as a signal write. A signal
    write is single-argument; `map.set(k, v)`, `headers.set(k, v)` and
    `params.set(k, v)` are not. Server middleware calling `ctx.headers.set(...)`
    five times was reported as unbatched signal updates in code containing no
    signals. Arity now rules those out, which also generalises past the existing
    receiver-name tracking (that only caught locals bound to `new Map()`).
  - `native-audit`'s `WEB_ONLY_PACKAGES` had gone stale: elements / styler /
    rocketstyle / coolgrid gained native frontends and declare
    `multiplatform: { tier: 'shared' }`, and the native compiler carries
    `emit-rocketstyle.ts` / `parse-rocketstyle.ts` / `attrs-native.ts` for them —
    but they stayed listed, so the tri-target examples that exist to PROVE
    ui-system on native were reported as native-build hazards. A new drift test
    asserts the list mirrors the manifest tiers, because a hand-maintained mirror
    without one is a convention rather than a guard.

  Also widens `pyreon/no-error-without-prefix` to accept the scoped
  `[Pyreon <scope>]` form (`[Pyreon Router]`, `[Pyreon ISR]`), which the rule's own
  comment already says is acceptable.

- [#3517](https://github.com/pyreon/pyreon/pull/3517) [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): sweep the server DOM the client did not claim at the element and root hydration boundaries

  Hydration's tag-mismatch recovery deliberately leaves an unmatched server node
  for the next sibling to adopt (client `[<b>, <i>]` over server `[<i>]` — the
  `<i>` still matches), and documented the other half as "swept at the
  element/root boundary, where the extent is known". No such sweep existed:
  `hydrateElement` discarded the residual cursor `hydrateChildren` returned, and
  `hydrateRoot` did the same with `hydrateChild`.

  Seven ordinary divergences therefore left dead DOM on the page — a static text
  mismatch beside an element sibling, as last child, or as sole child; a tag
  mismatch sole or mid-list; a server-rendered extra trailing element or text
  node. `<div><b>a</b><i>a</i></div>` where a cold mount gives
  `<div><b>a</b></div>`: visible, countable, and carrying no handler. React and
  Vue both delete the extra hydratable nodes.

  Both boundaries now remove everything from the residual cursor to the closing
  tag / the container's end. Two gates keep it honest. It runs only when the
  vnode HAS children, so an adopted `dangerouslySetInnerHTML` payload and a
  client-written `innerHTML` are untouched — with no children the cursor is still
  the element's first child and "nothing was claimed" is indistinguishable from
  "a prop owns this content". And it declines when NOTHING precedes the cursor:
  that is not a divergence, it is hydration not having happened (a component that
  throws in setup is caught per component and returns an unadvanced cursor), and
  leaving the server's markup visible-but-inert beats blanking the page. The static-text mismatch was also aligned with its reactive twin
  — replace the stale node and advance — so the following sibling meets the
  server node it owns and ADOPTS it instead of having it swept.

  `@pyreon/compiler` gains one diagnose-catalog entry for the JSC/Safari spelling
  of a missing injected runtime helper (`Can't find variable: _setChild`), whose
  page-level symptom under hydration is exactly this class: the throw is caught
  per component and the server markup stays on screen, so the page looks rendered
  while none of its bindings exist.

- [#3731](https://github.com/pyreon/pyreon/pull/3731) [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydrating a `lazy()` whose client chunk has not landed no longer rebuilds its server-rendered region. The server's nodes stay in place (no fallback, no empty gap) and are hydrated once the chunk loads, inside the context owner of the hydration point — so node identity, focus and typed input survive. Covers core `lazy()`, the react/preact/solid-compat `lazy` and vue-compat's `defineAsyncComponent` (including `suspensible: false`, as Vue's hydration awaits every async wrapper).

  `lazy()` now renders through an accessor, which also fixes a lazy mounted while its chunk was loading and NOT inside a `<Suspense>` rendering nothing forever. Its server output gains a `<!--$-->…<!--/$-->` range, like any reactive child. solid-compat's `lazy` now starts loading on first render, as Solid does. `pyreon doctor diagnose` explains a failed code-split chunk.

- [#3046](https://github.com/pyreon/pyreon/pull/3046) [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update the Rust JSX backend's napi bindings from 2.x to 3.x (`napi` 3.8.6,
  `napi-derive` 3.6.3).

  The `#[napi(object)]` prelude helpers moved behind napi 3's `compat-mode`
  feature, so the feature list gains it. Emit is unchanged: the seeded
  differential fuzz reports 5000 seeds × 3 modes byte-identical between the JS
  and Rust backends against the rebuilt binary.

- [#3151](https://github.com/pyreon/pyreon/pull/3151) [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native audit no longer reports working code as broken.

  A top-level `interface` **is** compiled to native — both emitters produce a
  `struct` / `data class` for plain, optional-field, nested-object and
  array-field shapes, and PMTC warns by name for the shapes it cannot take
  (`extends`, generics, a method member). The rule claimed it was "silently
  dropped" and told authors to rewrite it as a type alias. That arm is removed;
  `enum` and `class` are still reported, with the message corrected to say PMTC
  warns about them at build time.

  The web-only package set is now DERIVED from the manifests, alongside the
  native compiler's copy, instead of being hand-maintained beside it. The hand
  list had drifted both ways: five packages that declare a `nativeFrontend` and
  partially cross were flagged, and seventeen genuinely web-only packages were
  not. The warning now quotes each package's own `rationale` rather than one
  blanket sentence.

- [#3623](https://github.com/pyreon/pyreon/pull/3623) [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop whose accessor returns another accessor now resolves to its value. The compiler inlines a function-valued `const` passed as a prop on a spread element (`const tabIndexFor = () => …; <div {...rest} tabIndex={tabIndexFor} />`) into `() => (() => …)`, and `applyProp` resolved only the outer level. `el.tabIndex` then received a function and became 0 on every item, so roving focus in Radio, Tabs and SegmentedControl made every item a tab stop, with one dev warning per item. The `pyreon doctor diagnose` entry for that warning now explains this shape too.

- [#3000](https://github.com/pyreon/pyreon/pull/3000) [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update the Rust JSX backend's `oxc_*` crates 0.126 → 0.147, closing a 21-minor
  skew against the JS backend's `oxc-parser`.

  Two AST restructures had to be migrated rather than renamed. `ArrowFunctionExpression`
  lost its `expression: bool` field and its body became an `ArrowFunctionBody` enum —
  under 0.126 a concise `() => expr` carried a SYNTHETIC `ExpressionStatement`, so
  every walker that iterated `body.statements` also visited the expression; under
  0.147 there are no statements at all. And `export const x = …` moved out of
  `ExportNamedDeclaration` (now specifier-only) into a new `Statement::ExportDeclaration`,
  which a statement walker misses silently rather than failing to compile.

  Emit is unchanged: the seeded differential fuzz reports 5000 seeds × 3 modes
  byte-identical between the JS and Rust backends.

- [#2998](https://github.com/pyreon/pyreon/pull/2998) [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party dependencies to their latest compatible releases.

  Runtime dependencies that reach consumers: `oxc-parser` / `oxc-transform`
  0.144 → 0.147 (`@pyreon/compiler`, `@pyreon/native-compiler`), the CodeMirror 6
  family (`@pyreon/code`), TipTap 3.29 → 3.30 (`@pyreon/rich-text`), TanStack
  Query 5.101 → 5.102 (`@pyreon/query`), the
  pragmatic-drag-and-drop auto-scroll/hitbox companions (`@pyreon/dnd`),
  `y-protocols` (`@pyreon/sync`), `oxlint` 1.78 → 1.80 (`@pyreon/lint`), and the
  shiki / remark / unist chain (`@pyreon/zero-content`).

  No API surface changes. Held deliberately, each for a stated reason: TypeScript
  stays capped `<7.0.0` (TS7 removed the classic Compiler API), and
  `@changesets/cli` v3, `@atlaskit/pragmatic-drag-and-drop` v3, and `ky` v2 are
  majors that need their own PRs.

- [#3397](https://github.com/pyreon/pyreon/pull/3397) [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Namespaced JSX attributes (`xlink:href`, `xml:lang`) work on the compiled
  template path, and the SVG sprite idiom renders on every path.

  `xlink:href` parses as a namespaced name, which every name reader in the
  template emitter read as the empty string — so the JS backend baked malformed
  HTML and the Rust backend dropped the attribute. Both backends now read the
  qualified name through one helper, so the element keeps its template instead of
  bailing to `h()`.

  The runtime half is the part that was actually broken on both paths:
  `setAttribute('xlink:href', …)` creates a null-namespace attribute an SVG
  `<use>` ignores, where the HTML parser (SSR bytes, and the compiled bake) puts
  it in the XLink namespace. `applyAttrProp` / `setStaticProp` now resolve the
  namespace the parser would have assigned, so an assigned attribute reproduces a
  parsed one byte for byte and a client mount agrees with its own server render.

- [#3149](https://github.com/pyreon/pyreon/pull/3149) [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop re-invoking a hook / factory call at every JSX use site

  The prop-derived inlining pass exists to keep `const a = props.x + 1` reactive: it splices the initializer back in at each JSX use site so every binding re-reads the props getter. That is sound for a pure expression and catastrophic for a stateful factory. `const state = useSearch(opts)` compiled to `useSearch({…}).open()` inside every `_bind` / `_mountSlot`, so each binding observed its OWN freshly-minted instance while the component's event handlers mutated the one the body created. Nothing updated, nothing threw, and no unit test could see it.

  The guard was `STATEFUL_CALLS`, a hand-maintained list of 15 names — that is, a list of "things that must not be inlined", which is a silent-hole generator: every factory nobody thought to add was re-invoked per use site. It is now backed by the `useX` / `createX` naming convention (identifier and member callees alike), so a hook or factory is covered by construction, and the explicit list only carries the names that do not match it (`signal`, `computed`, `effect`, `batch`, `defineStore`).

  This shipped twice. `@pyreon/atlas`'s `createModel` was worked around per-site by declaring the binding `let` — the inliner ignores `let` — which is folklore the next author cannot be expected to know, and `@pyreon/loom`'s Observatory duly wrote `const` and inherited the same dead UI (measured: 29 model instances where 1 was intended). `@pyreon/zero-content`'s `useSearch` did the same and left the pyreon.dev search overlay dead on every page: Cmd+K toggled a signal no binding was subscribed to.

  Scope: this widens only the NON-inlining decision. A call to an unrecognised callee (`cx(props.a)`, `formatDate(props.d)`) is still inlined and therefore still reactive — narrowing that would trade a silent state bug for a silent staleness bug. Both backends emit byte-identically (locked by the native-equivalence oracle). `@pyreon/atlas`'s `let` workaround is reverted to `const`, so the atlas-workshop e2e is now a live regression test of this fix.

- [#3154](https://github.com/pyreon/pyreon/pull/3154) [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two `detectReactPatterns` rules no longer report correct code as a mistake.

  `dangerouslySetInnerHTML` is no longer flagged. Pyreon ships both it (raw,
  React semantics, the author owns sanitization) and `innerHTML` (sanitized),
  with different contracts. The old advice to "use innerHTML in Pyreon" silently
  changed the value through a sanitizer, and `innerHTML` throws during SSR — so
  taking the suggestion broke server rendering.

  `onChange` is flagged only where `change` actually fires on blur: `<textarea>`
  and text-like `<input>`. On a checkbox, radio, file, range, colour or date
  input — and on `<select>` — `change` fires when the value is committed, which
  is what the author wants, so `onInput` is the wrong fix there.

- [#3325](https://github.com/pyreon/pyreon/pull/3325) [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reactive props reach the signal's DIRECT tier. `<Row value={sig()} />` used to
  lower to `_rp(() => sig())`, an opaque thunk, and the row's `{props.value}` to
  `bindPolymorphicText(() => props.value)` — a tracked effect whose teardown is a
  hashed `Set.delete`. The dispose-500 ablation ladder measured that wrapper at
  roughly half the residual over Solid: with the prop holding the signal itself,
  the text bind's share of the teardown drops from ~31µs to ~11µs per 500 rows.

  Now a BARE signal/computed call as a component prop lowers to `_rpd(sig)`
  (`@pyreon/core`): a `REACTIVE_PROP`-branded thunk that also carries the
  signal's `.direct` / `._v` / `.peek`, re-targeted to the signal. A prop READ in
  a template text child lowers to `_bindProp(props, "key", node, parent)`
  (`@pyreon/runtime-dom`), which binds through the prop's GETTER — the thunk
  `makeReactiveProps` installed — and takes `_bindText`'s direct tier when the
  getter carries `.direct`, falling back to the tracked polymorphic path for any
  other getter or a plain data property. Value semantics are unchanged on every
  path (the getter's value, re-rendered on change; VNode values still upgrade to
  a subtree mount); the signal itself is never branded. Both compiler backends,
  byte-identical. Anything that is not exactly a bare call (`sig() + 1`,
  `String(sig())`, a shadowed name) keeps `_rp`; a deeper read (`props.a.b`)
  keeps `bindPolymorphicText`.

- [#3635](https://github.com/pyreon/pyreon/pull/3635) [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router loaders can now be compiled out of the bundle. Defining `globalThis.__PYREON_ROUTER_LOADERS__` as `false` at build time removes the loader engine (cache, in-flight dedup, stale-while-revalidate, server-loader single-fetch) and the loader render path (pending components, loader-data provider, link prefetch). Leaving it undefined changes nothing.

  `@pyreon/zero` sets it for you in production builds: `false` when its scan of `src/routes` finds no `loader` export and no `.server.ts` sibling, `true` otherwise. Measured on real apps, initial JS drops by 1,020 B gz (ui-showcase) and 891 B gz (kanban); an app with loaders changes by 1 B. `zero dev` never sets it. A value you define yourself always wins.

  A route passed to `startClient`/`createApp` by hand is outside the scan. If such a route has a loader while loaders are compiled out, the app now throws a `[Pyreon]` error at startup naming the fix, instead of rendering without its data. `pyreon doctor diagnose` explains it.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One light/dark mode for the whole framework. `useColorMode()` in `@pyreon/core` returns the mode in scope: the nearest `<ColorModeProvider mode>` or `provideColorMode(mode)`, else the page's declared `color-scheme`, else `prefers-color-scheme` (light on the server). `mode` is `'light'`, `'dark'` or `'system'`, or an accessor. `systemColorMode()` is the page-and-OS half alone.

  `<PyreonUI mode>` now provides it, so everything below a PyreonUI follows the UI system's mode with no extra wiring.

  **Breaking, `@pyreon/charts`:** charts read the shared mode, so a chart below a dark `<PyreonUI>` is dark. `<ChartThemeProvider>` no longer takes `mode`: set it with `<PyreonUI mode>` or `<ColorModeProvider mode>`. `systemChartMode()` is now `systemColorMode()` in `@pyreon/core`. The provider hands down a theme per mode, so a mode set below a provider still picks that provider's `light` / `dark` override. `pyreon doctor diagnose` explains both upgrade errors.

  **Native:** a literal `<ColorModeProvider mode>` or `<PyreonUI mode>` is a compile-time scope the charts below inherit, and it re-resolves an outer provider's per-mode overrides. `'system'` keeps the platform scheme. A reactive mode on `<ColorModeProvider>` warns by name; on `<PyreonUI>` it is silent, as it was before. In both cases the charts below follow the platform scheme instead of being pinned to light.

- [#2935](https://github.com/pyreon/pyreon/pull/2935) [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sole-child accessor slots are SSR-emitted without `<!--$-->…<!--/$-->` range markers.

  SSR wraps every reactive accessor's output in range markers because an accessor's DOM extent is runtime-unknowable — it can render zero nodes, one, or many. There is exactly one construct where it is knowable: an accessor that is its element's ONLY child, where the tag boundary already delimits the slot. Everything between `<a>` and `</a>` IS the extent, whatever the value. Those markers carried no information, so they are gone: 18 bytes of HTML per slot and, on hydration, a whole per-row DOM triplet locate-verify-remove replaced by a single node check.

  The elision is decided from the STATIC vnode shape (`children.length === 1 && typeof children[0] === 'function'`), never from the rendered value — so it is uniform across every value a slot can produce, which is what separates it from the value-conditional scheme that previously regressed 83/5000 parity-fuzz seeds by putting a marked range next to an unmarked one. An accessor with siblings, inside a Fragment, or at the root keeps its markers, because there the extent genuinely is unknowable.

  Four surfaces move together: `renderElement` and `streamElementNode` (`@pyreon/runtime-server`), `hydrateElement` plus the `<For>` row plan and the compiled-`_tpl` adopt verifier (`@pyreon/runtime-dom`), and the new `_escSole` emit in BOTH `@pyreon/compiler` backends. `_escSole` is a new `@pyreon/runtime-server` export: `_esc` with one extra branch that unwraps a function value without markers, which is what makes the emit correct for `{() => sig()}` (the accessor reaches the hole as a function) and `{sig()}` (the compiler wraps it, so it arrives as a value) alike.

  The marker triplet also carried a per-row structural guard on the hydration fast paths — it is what proved a compiled row's dynamic slot still held a TEXT node, so a row whose accessor rendered empty or a VNode bailed to the interpretive walk instead of binding the wrong node. With the markers gone that invariant is stated directly, in both `replayRowPlan` and the `_tpl` adopt replay.

  Verified at 20,000 seeds of the SSR↔hydration parity fuzz and 5,000 seeds each of the compiler's cross-backend `fuzz-equivalence` and the `_ssr`-vs-h() `ssr-template-fuzz`; the seed counts of all three are now overridable via `PYREON_FUZZ_SEEDS`.

- [#3328](https://github.com/pyreon/pyreon/pull/3328) [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix DUPLICATED DOM after hydration when a compiled slot's value begins with a
  nested reactive range — a `<Show>` (its root accessor is range-marked) or a
  fragment whose first child is an accessor — inside an element where that slot
  is the sole child.

  runtime-server elides the `<!--$-->` pair around an element's SOLE accessor
  child (the tag boundary already delimits it), so in that shape the slot's first
  server node was the NESTED range's `<!--$-->`. `_mountSlot` read a `<!--$-->` at
  its placeholder as the slot's own range, handed the nested consumer a region
  whose markers were already consumed, and that consumer fell to the legacy
  remove-one-node path: `<b>t<input><input></b>`, a `<For>` under a `<Show>` with
  every row twice. Found by the compiled-path hydration parity fuzz at 3000 seeds
  (seeds 1237 / 2447); it is on every release since compiled-slot adoption
  landed, and became reachable for the `<p>{sig()}x</p>` sibling shape once
  literal children started baking ([#3318](https://github.com/pyreon/pyreon/issues/3318)).

  The runtime cannot decide soleness. Position fails the mirror shapes
  (`<main>{null}{acc}</main>`, `<span><>{acc}</></span>` — SSR counts the `{null}`
  and the fragment as children and MARKS the slot, while the client template
  renders no node for them and the ref lands on `firstChild` all the same; seeds
  150 / 273 / 291), and the marker fails the nested-range shapes. So the compiler
  emits the verdict: `_mountSlot(…, true)` on exactly the sole shape, derived from
  the same `ssrSoleChild` predicate the SSR emit uses for `_escSole`, in both
  backends (byte-identical, native-equivalence + fuzz-equivalence locked). Every
  other slot's emit is unchanged. The same verdict now gates the lone-reactive-
  text `firstChild` fast form: `<p>{null}{n()}</p>` and `<p><>{n()}</></p>` take
  the `_textSlot` placeholder form, so hydration adopts their server text instead
  of the verifier refusing the template and rebuilding it.

  Locked by `sole-slot-verdict.test.tsx` (both seed shapes, the three mirror
  shapes, and server-text-node identity for the text twin), all compiled through
  the real `transformJSX` for SSR and client alike. Bisect-verified two ways:
  runtime reverted → the seed shapes duplicate; compiler reverted → the seed
  shapes duplicate and the text twins lose the server node.

- [#3065](https://github.com/pyreon/pyreon/pull/3065) [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: validate SSR attribute NAMES to close an XSS sink.

  `renderToString`/`renderToStream` escaped attribute VALUES but not attribute
  NAMES — and `escapeHtml` leaves space and `=` intact, while an attribute name is
  never quoted. So a spread of a user-keyed object onto an SSR element
  (`<el {...userKeys}>`) let an attacker-controlled key like
  `{ ['x onmouseover=alert(document.cookie)']: '1' }` render as
  `<el x onmouseover=alert(document.cookie)="1">` — a live event handler. The
  boolean-true form (`{ ['y onclick=alert(1)']: true }` → `<el y onclick=alert(1)>`)
  was an even cleaner breakout.

  `toAttrName` now validates the resolved name against the breakout-char set
  (whitespace, `/ > = < " '`, control chars) and DROPS the attribute (with a dev
  warning) when it is unsafe — matching React/Preact, and the client `setAttribute`
  which already throws on such names. Valid `data-*` / `aria-*` / camelCase / SVG
  (`xlink:href`) names are unaffected. Covers the runtime prop loop, the `h()` path,
  and the compiler's `_ssrAttr` fast path (all route through `renderProp`).

- [#2792](https://github.com/pyreon/pyreon/pull/2792) [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fixes a compile-to-string SSR bug where sibling `.map()` callbacks could swap expressions, producing code that referenced a binding from the wrong scope.

  A prop-derived `const` is inlined at its use sites by slicing the ORIGINAL source for its initializer. That is correct on the DOM path — the inlining is what keeps a prop-derived value reactive at the use site — but wrong under SSR the moment the initializer contains JSX: the sliced text is pre-transform, so the JSX is re-emitted verbatim and never lowered, and the raw text drifts against offsets the emit has already shifted.

  The observed shape was two sibling `.map()` callbacks. An axis label came out carrying the edge map's path literal, referencing `p1` — a binding that exists only in the other callback's scope — so the page failed to render with `ReferenceError: p1 is not defined`. Under SSG that surfaced as a silently empty page: prerender reports pages attempted rather than rendered, so the build printed "5 prerendered pages" and exited 0 over a 356-byte shell.

  Under `ssr`, such a const is now referenced by name instead of inlined — always correct there, since SSR renders once and has no reactivity to preserve. The DOM path is unchanged. Fixed in both backends, with a native-equivalence spec locking the parity.

- [#3049](https://github.com/pyreon/pyreon/pull/3049) [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security fix: the sanitized `innerHTML` prop no longer emits RAW markup during SSR/SSG/streaming — it now fails loud.

  Pyreon ships two innerHTML props: `dangerouslySetInnerHTML` (raw, developer owns sanitization — React semantics) and `innerHTML` (the SANITIZED path — the client auto-sanitizes it via an allowlist sanitizer). The SSR, SSG, and streaming renderers were emitting the `innerHTML` value RAW next to the intentionally-raw `dangerouslySetInnerHTML` branch, so attacker-controlled markup landed in the initial HTML response and executed at parse time — before hydration could re-sanitize it. That is a server-side stored/reflected XSS: a client-side guard shipped without its server twin.

  The sanitizer is DOM-based (`DOMParser`) and cannot run in Node, so there is no safe one-line server sanitize (a hand-rolled string HTML sanitizer is mXSS-prone on exactly the SVG foreign-content surface the allowlist supports). The renderers therefore **throw a clear, actionable `[Pyreon]` error** instead of shipping raw markup — a loud failure beats a silent XSS.

  **Behavior break** (intentional, security): a server-rendered element with a non-empty sanitized `innerHTML` prop now throws at render time. Remedies, named in the error:

  - Untrusted content → render the element in a client-only island / SPA route so `innerHTML` is sanitized in the browser.
  - Trusted content, or your own server-safe sanitizer → use `dangerouslySetInnerHTML` (raw by design; pre-sanitize with e.g. DOMPurify+jsdom or sanitize-html).

  `dangerouslySetInnerHTML` is unchanged (raw, verbatim emit). Empty `innerHTML` still falls through to children. A follow-up may add a real-parser (parse5/DOM-in-Node) server sanitizer so the prop can emit sanitized instead of throwing. `@pyreon/compiler` gains a `diagnose` catalog entry teaching the new error.

- [#3715](https://github.com/pyreon/pyreon/pull/3715) [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR now waits for a `lazy()` component whose chunk has not loaded yet, the same way it waits for an async component. Before, `renderToStream` swapped an EMPTY template into a `<Suspense>` boundary, replacing the fallback with nothing, and `renderToString` left the fallback in place. This hit the first request after a lazily-evaluated chunk.

  `lazy()` exposes the settle promise as `__load()`. A streamed Suspense swap template is now bracketed with the same `<!--$-->…<!--/$-->` range the string renderer emits, so hydration adopts the swapped-in content instead of rebuilding it. Before, an async child was mounted a second time beside the server's copy.

  `pyreon doctor diagnose` now recognises the "Suspense boundary caught an error — fallback will remain" line. A failed `lazy()` import on the server surfaces there.

- [#3106](https://github.com/pyreon/pyreon/pull/3106) [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler,ssr): lower conditional DOM elements to `_ssr` in the compile-to-string SSR path

  A page-structure conditional — `{cond && <el>}` or `{cond ? <el> : <el|null>}` —
  previously left its branch element as raw JSX inside the `_esc`/`_escSole` hole,
  so the TAKEN branch allocated a VNode and walked `renderNode` on every request.
  The eligible DOM-element operand is now lowered to a nested `_ssr(...)` string
  build (the same treatment `.map` items already get via `_ssrChildren`), so the
  taken branch concatenates a string instead — the proven `ssrTemplate` mechanism
  extended to conditionals.

  Byte-identical to the h() path for every value: the `&&`/`?:` short-circuit is
  untouched (only an element operand's value changes VNode→RawHtml), each lowered
  element satisfies the `_ssr(el) ≡ renderNode(<el>)` invariant, and the runtime
  `_esc`/`_escSole` route a RawHtml through `renderNode` exactly as a VNode. The
  `sole`/`shouldWrap` marker decision reads the original expression and is
  unchanged. Only DOM elements with no component (preserved) children are lowered;
  component-child branches, non-element operands, and `.map`/`<For>` item bodies
  (mapitem/foritem mode) keep the VNode path — the last is a scoped follow-up.

  Both compiler backends emit byte-identically (locked by native-equivalence);
  SSR↔h() parity is fuzz-locked at 20,000 seeds. Measured ~1.65× faster
  renderToString on a 40-conditional-element page (5.7µs vs 9.4µs, byte-identical
  output, load 4.7, 6 interleaved passes).

- [#3419](https://github.com/pyreon/pyreon/pull/3419) [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): the compiled SSR path emitted a `javascript:` URL that every other path blocked

  `@pyreon/core`'s `URL_ATTRS` gained `xlink:href` to close a named vector — SVG's
  URL attribute, whose qualified name is not `href`, so `<a xlink:href="javascript:…">`
  inside inline SVG is clickable in every browser. The compiler mirrors that set
  twice (`jsx.ts` for the JS backend, `native/src/lib.rs` for the Rust one) and
  neither copy was updated, though both carried a "kept in sync" comment.

  An attribute missing from the mirror is classified GENERIC and routed to
  `_ssrAttrGen` — the lean SSR helper whose own docblock states it skips the
  url-guard regex. Measured:

  ```
  _ssrAttrGen("xlink:href", "javascript:alert(1)")  =>  xlink:href="javascript:alert(1)"
  _ssrAttr   ("xlink:href", "javascript:alert(1)")  =>  ""   (blocked)
  _ssrAttr   ("href",       "javascript:alert(1)")  =>  ""   (blocked)
  ```

  So a user-controlled value in `<a xlink:href={…}>` reached the server-rendered
  HTML verbatim, where the browser parses it before any framework code runs. The
  h() SSR path, the client `applyAttrProp` path and the DOMParser sanitizer all
  blocked it — one path of four shipped it. `ssrTemplate` is on by default
  whenever `@pyreon/runtime-server` resolves, so this was the default path.

  Both mirrors now carry the entry, and `ssr-url-attrs-identity.test.ts` locks
  them to core's set in BOTH directions rather than by comment. Its behavioural
  half runs `transformJSX` per `URL_ATTRS` entry and asserts none reaches
  `_ssrAttrGen`; because `transformJSX` prefers the native binary, that half
  exercises the Rust mirror too wherever the binary is built.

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

- [#3420](https://github.com/pyreon/pyreon/pull/3420) [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): text fusion rendered HTML entities as literal characters

  JSXText is HTML source — the parser decodes `&nbsp;` / `&amp;` / `&mdash;`
  before those characters ever reach a DOM text node. That is why the unfused
  path is correct by construction: the text is baked into the `_tpl` HTML string
  and `_tpl` parses it via `innerHTML`.

  Text fusion moved the same text into a JS string literal handed to
  `bindPolymorphicText`, which assigns `Text.data` — an assignment that parses
  nothing:

  ```
  <span>&nbsp;items</span>       ->  _tpl("<span>&nbsp;items</span>")   correct
  <span>{n()}&nbsp;items</span>  ->  _fuse(n(), "&nbsp;items")          literal
  ```

  So an element that interpolated anything rendered the visible characters
  `&nbsp;items`, while the same element without an interpolation was fine. On the
  SSR arm `_escSole` escapes the `&` again into `&amp;nbsp;`, so the two halves of
  a hydrating page disagreed as well. Affects `&nbsp;`, `&amp;`, `&mdash;`,
  `&times;`, `&copy;` and every numeric entity.

  Fusion now bails on any `&` in JSXText, falling back to the pre-fusion path.
  The bail is deliberately conservative rather than an entity-shaped regex: a bare
  `&` is harmless either way, HTML decodes some entities without the trailing
  semicolon, and being over-broad here costs a rare fusion, never correctness —
  `ssrSerializeChild` already bails on the same character for the same reason.
  A `{'…'}` JS string literal child is unaffected: its characters are already
  final, JSX does not decode it, so it still fuses.

- [#3341](https://github.com/pyreon/pyreon/pull/3341) [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Text fusion: a static-text run around an interpolation — `<p>Hello {name}!</p>`,
  `<td>{a}{b}</td>`, `<li>{n} items</li>` — now compiles to ONE accessor child,
  `() => _fuse("Hello ", name(), "!")`, on every emit path (the `_tpl` client
  template, the `_ssr` fast path, and the h() path). The element is then the
  sole-accessor-child shape the framework already renders and hydrates without
  `<!--$-->…<!--/$-->` range markers: SSR emits one text node, hydration adopts
  it in place, and every later update writes `.data` on that same node. Before
  this the same element carried one marker range PER interpolation, and the
  `$`-marker normalization those ranges force was the single largest item in
  the hydration walk (~20% of it on the 1,000-row bench) — the cost Vue never
  pays because `{{a}}{{b}}` is one text child there.

  `_fuse` (new in `@pyreon/core`, compiler-emitted) keeps Pyreon's polymorphic
  text semantics: null/undefined/false contribute nothing and numbers/`true`
  stringify exactly as a lone `{x}` does, and the moment ANY part is a VNode,
  array or function it returns the PARTS ARRAY, which `bindPolymorphicText` mounts
  as a subtree (and swaps back to text later) and `renderNode` renders — nothing
  is ever coerced to "[object Object]". The fusion boundary is exact and identical
  in both compiler backends: DOM elements only, children that are only text and
  text-position expressions, at least two parts and at least one reactive one. A
  lone `{sig()}` keeps its single-signal direct-tier binding, a static-only mix
  keeps its baked shape, and anything the template routes to a mount slot
  (`props.children`, an in-file JSX helper call, inline JSX, an element-valued
  const) or a component parent is untouched.

  A project whose `@pyreon/core` is older than its `@pyreon/compiler` fails its
  build with `"_fuse" is not exported by @pyreon/core` — the packages release as a
  fixed group; `pyreon upgrade` aligns them (a diagnose-catalog entry teaches it).

- [#3430](https://github.com/pyreon/pyreon/pull/3430) [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(core,compiler): the URL guard is bypassable by an obfuscated scheme on every path

  `UNSAFE_URL_RE = /^\s*(?:javascript|data):/i` tolerates LEADING whitespace only.
  The URL parser additionally strips ASCII tab and newline from ANYWHERE in the
  input, and trims leading C0-or-space, before it resolves a scheme. So all of
  these are live script URLs that the guard read as safe:

  ```
  java<TAB>script:alert(1)
  java<LF>script:alert(1)
  <0x01>javascript:alert(1)
  ```

  This defeats the guard for EVERY URL-bearing attribute at once, on all four
  render paths plus the `innerHTML` sanitizer, because each one routes through
  `isUnsafeUrl`.

  The repo already knew this in two places and neither was the guard:
  `@pyreon/router`'s `redirect.ts` implements both WHATWG steps, and
  `@pyreon/lint`'s `no-script-url` strips exactly this range with a comment
  naming `java\tscript:` as the bypass. So the STATIC rule, which only ever sees
  literals a developer typed, was strictly stronger than the RUNTIME guard, which
  sees attacker-controlled values.

  `isUnsafeUrl` now tests the normalized string as well as the raw one, and both
  compiler mirrors (`jsx.ts` and `native/src/lib.rs`) do the same for the
  static-literal bake decision — reachable there because `@pyreon/lathe` generates
  JSX from OpenAPI specs. Only the DECISION is normalized; the emitted value is
  untouched. The `charCodeAt(0)` fast path is unchanged and stays sound:
  normalization only removes characters <= 32, so a printable non-`j`/`d` first
  character is still first afterwards.

- [#3648](https://github.com/pyreon/pyreon/pull/3648) [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`@pyreon/validate` — schemas are now immutable (copy-on-write). BEHAVIOUR CHANGE.** Every chainable method (`.min()`, `.email()`, `.refine()`, `.catch()`, `.field()`, `.describe()`, …), every `@pyreon/validate/mini` action, `schema.check(...)` and `pipe()` now return a NEW schema and never mutate the receiver. Previously they pushed onto the receiver and returned it, so `const name = s.string().min(1); s.object({ name: name.max(3) })` silently tightened every other schema sharing `name` — and, once one had been parsed, the result depended on parse order. Code that called a chain method for its side effect (`schema.min(2)` without using the return value) must now use the returned schema.

  `withField()` likewise returns a new schema instead of mutating its input: two labels on one shared base no longer overwrite each other, and frozen schemas no longer throw. A Pyreon schema is cloned; a Zod / Valibot / ArkType schema is wrapped in a transparent Proxy (ArkType stays callable).

  Also in `@pyreon/validate`:
  - `.uuid()` accepts RFC 9562 versions 1–8 plus the nil and max UUIDs (v6/v7/v8 were rejected).
  - `.ip()` / `.cidr()` / `validateIp` use a split-based IPv6 parser: compressed forms like `2001:db8::1:2` / `fe80::1:2:3` and embedded IPv4 (`::ffff:192.0.2.1`) are now accepted. New export `isIPv6`.
  - `.url()` accepts single-character hosts (`https://a`); it stays http(s)-only on purpose.
  - `formatErrorsByPath` and `toJsonSchema` no longer drop fields named `constructor` / `toString` / `__proto__`.
  - `toFormValidator` supports async schemas: it returns a Promise of the error record when the schema is async (return type widened to `Record | Promise<Record>`).
  - `parseReactive` / `parseReactiveAsync` are typed with the schema's output (`ParseResult<Output<S>>`) instead of `unknown`.
  - `watchValid` now reports validity for async schemas once they settle (it never called back before).
  - New `configure({ jit: false })` for CSP without `'unsafe-eval'`; a refused `new Function` is also remembered after the first failure (one dev warning, no CSP violation per schema).
  - An async `.refine()` inside an object/array now files its issue at the field path (it landed at the root), and is invoked once per parse instead of twice.
  - `@pyreon/validate/server`'s `isDisposableEmail` matches subdomains of a listed domain.
  - `safeParse` docs corrected: it returns `{ ok, value | issues }`, not Zod's `{ success, data | error }`.

  **`@pyreon/validation`:**
  - Error records (`issuesToRecord`, `standardSchemaToValidator`, all adapters) have a null prototype, so a field named `constructor` / `toString` / `__proto__` keeps its error (the form used to report it valid).
  - `valibotSchema(schema, fn)` and `arktypeSchema(schema)` infer the form's value type from the schema; an explicit type argument still works.
  - `zodSchema` / `zodField` validate synchronously when the schema is sync (falling back to `safeParseAsync` only when Zod reports an async schema), so a sync schema no longer allocates a Promise per validation.
  - `arktypeSchema` recognises ArkType's error collection by its brand instead of "any array with a `summary` key".

  **`@pyreon/compiler`:** the build-emitted `.url()` / `.uuid()` verdict regexes mirror the runtime's updated ones.

- [#3681](https://github.com/pyreon/pyreon/pull/3681) [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate`: `s.string().url({ protocol })` (and the `/mini` `url({ protocol })` action) accepts any RFC 3986 absolute URI whose scheme matches the RegExp — the same option as zod 4's `z.url({ protocol })`. The default is unchanged (`http:` / `https:`): widening it would admit `javascript:` and `data:` in apps that used `.url()` to keep them out of rendered links.

  `@pyreon/compiler`: the build-time validator emitter no longer compiles `.url({ protocol })` or `.email({ precision })` to the default check (which would have rejected in a compiled build what the runtime accepts); a schema carrying either option falls back to the runtime.

- [#3737](https://github.com/pyreon/pyreon/pull/3737) [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR no longer serializes ten WebKit-only event-handler attributes (`onbeforeload`, `onorientationchange` and eight `onwebkit*` names). Chromium does not expose them, so the Chromium-run vocabulary ratchet never listed them in `EVENT_HANDLER_ATTRS`; WebKit compiles each into an inline handler, so a string-valued prop of that name reaching the server renderer (for example through a spread of user-keyed data) produced executable markup for Safari users. The client path was already safe — it asks the element which names are handlers. Both compiler backends' SSR fast-path sets are updated in lockstep.

- [#3654](https://github.com/pyreon/pyreon/pull/3654) [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/zero` (images): optimized image files are named `<name>-<hash>-<width>.<format>`. They were unhashed while served with year-long `immutable` caching, so a changed image stayed stale in browsers, and two images with the same file name in different folders overwrote each other. Variants now encode concurrently, are cached across builds in `node_modules/.cache/pyreon-zero-images/`, go straight to the bundle instead of through a temp file in the output directory, and widths that clamp to the source width produce one file instead of duplicates. A variant that fails to encode still falls back to the original bytes, but now logs which image and format failed.
  - `@pyreon/compiler` / `@pyreon/zero`: route parameters may contain hyphens. `[post-id].tsx` used to be treated as a static segment, so the page was only reachable at the literal URL `/posts/[post-id]`.
  - `@pyreon/zero-content`: heading ids keep letters from every script. A CJK heading got an empty id and Czech `Úvod` became `vod`; now they get `入门` and `úvod`. A heading with no letters or digits gets `section` (numbered when repeated) instead of an empty id.

## 0.51.0

### Patch Changes

- `@pyreon/loom`: the phantom detector now recognizes the DefinitelyTyped (19ee507)
  pattern (a declared `@types/x` twin satisfies a type-only import of `x`,
  scoped names included), the lexical scanner requires the import KEYWORD to
  sit in code (a `from '…'` inside a string — rule messages, fix catalogs,
  generated examples — never scans as an import), subtrees with their own
  package.json are separate units, and a root `loom.ignore` (reason
  REQUIRED) downgrades findings to info with the reason attached — never a
  silent drop.

  The other packages: devDependency range alignment only (same-major sync
  surfaced by `loom scan`); no runtime change.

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

- Drop the fresh-render duplicate-key `Set` in `<For>`'s keyed reconciler. (d82f233)

  `handleFreshRender` allocated a second `Set` purely for duplicate detection and
  paid `has` + `add` per row — an n-entry allocation plus two hash ops per row on
  the bulk-create path. The keyed `cache` already IS that membership set on this
  path (it is provably empty on entry, and every `renderInto` branch writes each
  key into it), so the check now reads `cache.has(key)`: one hash op per row, no
  second allocation.

  Semantics are unchanged — duplicate keys are still skipped, so the
  DOM-corruption safety the check exists for is intact, and the dev warnings are
  byte-identical. Measured in isolation at 0.144ms per 10,000 rows.

  Also teaches `pyreon doctor diagnose` / MCP `diagnose` the `<For>` duplicate-key
  error. The reconciler skips a duplicate key, so the visible symptom is a list
  rendering fewer rows than the data has — the new entry explains that causal
  chain and steers the fix away from the array index, which is unique but not
  stable across reorders.

  Benchmark fixes (no runtime impact): `form-bench` discarded its timed results,
  letting the JIT eliminate the work — that inflated our reported wins (191x ->
  171x) and fabricated a loss on setup-12-fields that is actually a tie. It now
  consumes results into a sink and gained the correctness gate it lacked. Adds a
  repo-wide benchmark objectivity audit and a Chromium-isolated DOM micro-harness.

- Bump `oxc-parser` to `^0.142.0` (from `^0.140.0`). (9415d31)

  The parser sits under the JS compiler backend, so an AST-shape change would surface as a JS/Rust divergence rather than a crash. Verified where that would show: `@pyreon/compiler` 1961 tests passing — including `native-equivalence` (the byte-identical oracle) and the 300-seed × 3-mode differential fuzz — plus `@pyreon/lint` 1150 and `@pyreon/native-compiler` 2311.

  No API or behavior change; this is a dependency-range bump only.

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

- SSR fast path: a DOM wrapper holding a COMPONENT child now compiles to `_ssr(...)` (f498ee6)

  Until now any element with a component child was declined outright, so
  `<main class="page"><Header /><Content /></main>` — the shape of essentially
  every layout wrapper in a real app — emitted zero `_ssr` and fell back to the
  h() tree walk. Component children now become holes, and the wrapper templates.

  The mechanism is the interesting part. An `_ssr(...)` hole is an ordinary
  function argument, so it is evaluated at the CALL SITE. That matches h() for a
  hole that reads a value, but not for one that RENDERS a component: rendering has
  context side effects, and h() defers it. So the compiler wraps the whole call in
  `_ssrDeferred(() => _ssr(...))`, and `renderNode` / `streamNode` invoke the thunk
  exactly where they would have rendered the equivalent vnode. Deferring the CALL
  rather than the individual hole is what makes it compose — a nested `_ssr`
  collapses into its parent's call and rides inside the same thunk, so no laziness
  has to propagate through the concat helpers.

  A previous attempt emitted the hole eagerly. It passed every unit gate and still
  broke 26 ui-showcase specs, because every one of those gates rendered the node at
  top level — the single position where call site and render position coincide.
  The regression tests added here cover the whole position space instead.

- Stop bailing the SSR compile-to-string fast path on nested self-closing / void elements. (a4a1766)

  `ssrSerializeElement` bailed on any self-closing element — a bail commented "rare", but `<img/>`, `<input/>`, `<br/>` and `<hr/>` are in most real markup, and the bail **propagates**: one `<img/>` dropped its whole enclosing component onto the slow `h()` path. Only void-free SIBLING subtrees were salvaged into their own `_ssr(...)`, which is why a substring check for `_ssr(` false-positives on this shape and hid the loss.

  Both forms serialize trivially, so they are now handled inline:

  - a **void** tag closes as `` ` />` `` — byte-identical to the runtime's `enqueue(`${open} />`)`; the space is load-bearing, any other spelling is a hydration-visible divergence
  - a **self-closing non-void** tag (`<div />`) emits `<div></div>`, matching the `h()` path

  A void tag written WITH an explicit children list (`<img>x</img>`) still bails deliberately — the runtime drops those children, so guessing which side to match would be wrong.

  Measured on a 9-shape corpus of realistic markup: **0/9 → 8/9 on the fast path**, byte-identity preserved in both states. Mirrored in the Rust backend; `native-equivalence` and the 300-seed × 3-mode differential fuzz are green. Root-level self-closing elements still bail (that gate is untouched) — only the propagating nested case was widened.

- SSR now emits `class=""` for an EMPTY-STRING class resolution (nullish stays omitted), across all emission paths: `renderPropValue`, `_ssrAttr`, and both compiler backends' static bakes. The client has always materialized `class=""` for the same value (`[class]` attribute selectors distinguish presence), so omitting it server-side was a real SSR/CSR parity divergence — CSS matching `[class]` behaved differently before and after hydration — and it forced hydration adoption to pay an attribute write per row purely to materialize the attribute. The SSR render-fuzz byte-identity gate verified all four sites agree. (9729e91)
- perf(ssr): root self-closing elements are eligible for the compile-to-string fast path (85ad5bf)

  A component whose own body is a self-closing element — `<Icon> = () => <img …/>`, `<Divider> = () => <hr/>`, `<Input> = () => <input …/>`, `<Spacer> = () => <br/>`, or a bare `<div class="box" />` — fell to the slow `h()` SSR path. #2515 widened the NESTED case (a `<img/>` inside a parent no longer drops its whole enclosing component) but deliberately left the ROOT gate in place; this closes it, plus the `.map` and `<For>` item-body gates, so `items.map(i => <img src={i.src}/>)` (an image gallery) no longer bails the whole list.

  These are the small leaf components a design system renders most often, and the ones most likely to appear inside a list — so the bail was multiplying across a page. The repo's own measurement of where SSR headroom remains points here: the `h()`-path self-time floor is structural (VNode allocation inherent to `h()`), so widening `_ssr` ELIGIBILITY is the lever, not micro-optimising `h()`.

  Semantics were already implemented — `ssrSerializeElement` has emitted both forms correctly since #2515 (void → `<img … />` with the load-bearing space, non-void → `<div …></div>`). Only the gates were left closed. Landed in BOTH backends; the native binary is what ~80% of users compile with, so a JS-only fix would have changed nothing for them.

  Also fixes a latent JS-backend bug this surfaced: `buildSsrForItemBody` requested the `_ssrItem` import unconditionally while only emitting the `_ssrItem` fallback when a hole was not provably a string, shipping a DEAD import on the no-guard branch. The native backend never had it. Self-closing item bodies made it visible because they carry attr holes (all `: string`-typed helpers) and no text children, so they take the no-guard branch essentially every time.

  Byte-identity against the `h()` path is locked per shape in `ssr-template-differential`, exact emitted bytes in `ssr-template-emit`, and JS↔Rust equality in `native-equivalence`. A void element given explicit children still bails — that one is genuinely ambiguous.

## 0.50.0

### Minor Changes

- [#2457](https://github.com/pyreon/pyreon/pull/2457) [`6029da4`](https://github.com/pyreon/pyreon/commit/6029da41bae4a4f52140cba939d778e079c89fee) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` now audits ANY workspace layout instead of silently scanning zero files (upstream-reported false green: in a multi-root workspace — `apps/* + packages/* + modules/*` — the pattern gates scanned 0 files from every cwd, `audit-tests` was pinned to `<root>/packages`, and the doctor still reported 100/100 Grade A).

  - **Workspace-root discovery**: the file-scanning gates (`react-patterns`, `pyreon-patterns`, `lint`, `audit-tests`) resolve their scope from the workspace's OWN `package.json` `workspaces` globs (array or `{ packages }` shape) or `pnpm-workspace.yaml`, discovered by walking up from the cwd — results are identical from any directory. No workspaces → single-package (nearest `package.json` dir). Per package, `src/**` is scanned when present; tests / fixtures / `.d.ts` stay excluded.
  - **Empty scan ≠ clean pass**: a gate that matches no files is skipped with a warning (`meta.emptyScan`), its category is "not measured", and a run where NOTHING was measured renders `Score: —` instead of the degenerate 100/A, emits a `::warning` in `--gha`, and exits non-zero under `--ci` (new `DoctorReport.measured` flag).
  - **Coverage visibility**: the report header prints the resolved scope (`Scope: N package root(s) from workspaces (…)`) + per-gate scanned counts; `--json` carries a new `workspace` field.
  - **Escape hatches**: new `--roots <glob,...>` flag overrides discovery for non-standard layouts; `pyreon.doctor.excludeRoots` globs in the root package.json exclude demo/docs workspaces from grading.
  - `@pyreon/compiler`: `auditTestEnvironment(startDir, { roots?, rootDir? })` accepts explicit package roots (new `TestAuditOptions` export) — the default `<root>/packages` walk is unchanged for existing callers.

  Behavior note (pre-1.0 clean break): in foreign repos the doctor now actually measures your code — scores will change from the previous meaningless 100. On the Pyreon repo itself the audited file set is byte-identical (locked by parity tests).

### Patch Changes

- [#2421](https://github.com/pyreon/pyreon/pull/2421) [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSG hybrid `renderMode: 'spa'` routes now work on direct URL out of the box, and
  `pyreon doctor --check-ssg` no longer false-positives on them.

  **@pyreon/zero** — a DYNAMIC `'spa'`-declared route in a `mode: 'ssg'` app
  (`item/[id]` fetching client-side data by an arbitrary id) can't be enumerated
  to a concrete `dist/` file, so a direct load of `/item/123` used to 404 on a
  static host. The SSG build now emits `dist/404.html` = the blank CSR shell when
  such a route exists (and no `_404.tsx` already wrote one). Every major static
  host — GitHub Pages, S3, Netlify, Cloudflare Pages, Firebase — serves 404.html
  for an unmatched path, so the shell boots, the client router matches the URL,
  and the route renders. (Platform adapters already emit `_redirects /* → 200`
  for a 200 status; this covers the generic hosts that don't get one.)

  **@pyreon/compiler** — the `dynamic-route-missing-get-static-paths` audit now
  respects a per-route `renderMode` opt-out: a route declaring
  `renderMode = 'spa' | 'ssr' | 'isr'` is exempt from the `getStaticPaths`
  requirement (it has explicitly opted out of SSG prerendering — exactly the fix
  the warning recommends). Previously the audit ignored `renderMode` and
  false-positived on the correctly-configured hybrid route it just told you to
  write.

## 0.49.0

### Patch Changes

- [#2403](https://github.com/pyreon/pyreon/pull/2403) [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler,runtime-dom): DOM-element spread cleans up on unmount — spread is now fully first-class

  Building on the spread-`ref` fire fix, the compiler now CAPTURES the cleanup that `_applyProps` returns instead of discarding it — so `<div {...props}>` on a bare DOM element disposes its reactive-prop bindings AND nulls a spread `ref` on unmount. Together with the ref-fire fix, spreading props onto a DOM element now Just Works: reactive props update, refs fire and null, everything is torn down on unmount.

  - Identifier spread `{...props}` → `const __dN = _applyProps(el, props)` (applied once, disposer captured).
  - Call spread `{...make()}` → `const __dN = _bindSpread(el, () => make())` — a new `_bindSpread` runtime helper (a `renderEffect` that re-applies on dependency change, disposing each pass's cleanup before the next and at unmount). `_bind`/`renderEffect` don't open an `onCleanup` window, so the cleanup is threaded explicitly in the helper.

  Both compiler backends (JS + native Rust) emit byte-identical code (native-equivalence + fuzz pass). `mountElement`/`hydrate` are untouched (internal `applyProps`), so no double-fire. Bisect-verified through the real transform; full lifecycle regression (reactive update+dispose, ref fire+null) added.

## 0.48.0

### Patch Changes

- [#2367](https://github.com/pyreon/pyreon/pull/2367) [`9b3fda4`](https://github.com/pyreon/pyreon/commit/9b3fda40b3c1e107475d3f15020f8ac73ba5977d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component-child `{props.x}` is now LIVE (fixes [#2348](https://github.com/pyreon/pyreon/issues/2348)): props-backed stable references (props-member reads, splitProps holders, prop-derived consts) emit the `() => expr` accessor in component-child position — the same liveness the identical expression already had as a component attr (`_rp(() => …)`) and under a DOM element (`bindPolymorphicText`). Previously the child was emitted bare, firing the reactive-prop getter once at jsx() time and freezing it. Plain (non-props) stable refs keep the bare emission that protects structural children consumers; both backends byte-identical.

- [#2375](https://github.com/pyreon/pyreon/pull/2375) [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR compile-to-string fast path: fused keyed-`<For>` emit. A `<For each by>{(item) => <el…>}</For>` child no longer bails its parent `_ssr` template to the h() walk — the parent skeleton compiles and the For lowers to one `_ssrForKeyed(each, by, item)` hole (new `@pyreon/runtime-server` export): a single tight loop producing the exact `<!--pyreon-for-->`/`<!--k:KEY-->` bytes of `renderForItems` while skipping the per-row `renderNode` dispatch + `RawHtml` unwrap. Byte-identical to the h() path by construction (locked by the runtime-dom differential + hydration cases, the compiler emit suite, and an explicit JS↔native byte-equality spec — the fuzz grammar generates no `<For>`); both compiler backends emit it. Bail conditions are exact (`fallback`, spreads, block-bodied or non-arrow children, ineligible item elements keep the h() path). Eligible SSR pages with keyed lists render substantially faster. The item callback compiles in a dedicated 'foritem' mode — recursed child semantics (wrap markers preserved) with a plain-string `_ssrItem` return, dropping the per-row `RawHtml` allocation (~5-7% additional on 100-1000-row pages; bytes identical, locked by the same differential).

- [#2384](https://github.com/pyreon/pyreon/pull/2384) [`bf97dfa`](https://github.com/pyreon/pyreon/commit/bf97dfa0f6f0f7f341625a4a4d14bf100e869163) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(ssr): fuse per-item row bodies into a direct concat — Pyreon is now the fastest SSR renderer at every list size

  The compiled SSR fast path built every `<For>` row and every `.map` item through an
  `_ssrItem(statics, …holes)` call: a per-item statics array, a per-item call, and a
  generic per-hole dispatch walk. A CPU profile at 1000 rows attributed ~21.6% of self
  time to that walk, against a Vue profile that is ~44% irreducible `escapeHtml` with no
  equivalent loop at all — Vue's compiler emits one fused string build per row.

  Both item paths now emit that same shape: each hole binds to a temp, then the statics
  and temps concat inline. Only holes that are not provably `string` are guarded
  (`_ssrAttr`/`_ssrAttrGen`/`_ssrAttrUrl` are declared `: string`); when a guard fails —
  an async `_esc`, or a `RawHtml` from a nested `_ssrChildren`/`_ssrForKeyed` — the item
  falls back to the UNCHANGED `_ssrItem` call, so byte-identity and the async promotion
  path are preserved by construction.

  Measured on the cross-framework SSR bench (paired passes, lead alternated, real
  compiler):

  - `<For>` list: **+29.2%** at 1000 rows (198.2 → 140.4 µs), +27.4% at 100, +14.9% at 10
  - `.map` list: **+30.7%** at 1000 rows (179.5 → 124.4 µs)

  Against `vue/server-renderer` on the same box: 1000 rows 134.8 µs vs 141.2 µs (CI95
  non-overlapping, 9/9 paired) — previously ~1.24× behind. Pyreon now leads at 10, 100
  and 1000 rows.

  Emitted byte-for-byte identically by both compiler backends (JS + Rust native).

## 0.47.0

### Patch Changes

- [#2335](https://github.com/pyreon/pyreon/pull/2335) [`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update parser/editor runtime dependencies: oxc-parser + @oxc-project/types 0.138.0 → 0.140.0 (compiler dual-backend equivalence + differential fuzz green), @codemirror/state 6.6.0 → 6.7.1 / @codemirror/view 6.43.0 → 6.43.6 / @codemirror/lang-markdown 6.5.1 (tree-wide coherence overrides bumped in lockstep; real-Chromium editor suite green). No API changes.

## 0.46.0

### Minor Changes

- [#2281](https://github.com/pyreon/pyreon/pull/2281) [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(runtime-server,compiler): opt-in compile-to-string SSR fast path (`_ssr`)

  Adds the SSR analog of the DOM `_tpl()` cloneNode fast path: an eligible static-skeleton JSX subtree can lower to an `_ssr(["<li>…","</li>"], hole0, …)` string template instead of a `h()` VNode tree, so `renderToString` concatenates precompiled HTML instead of walking a per-request VNode tree.

  - **runtime-server** — new public primitives `_ssr`, `_ssrChildren`, `_esc`. `_ssr`/`_ssrChildren` return a `RawHtml`-branded fragment (the SafeString trust boundary) so a nested fast-path result is concatenated verbatim while a plain string hole is still escaped. Every dynamic hole is resolved through the SAME `renderNode` the h() path uses, so the produced HTML is **byte-identical** to the h() walk it replaces — hydration is unaffected. `renderNode`/`streamNode` recognize `RawHtml` (and a Promise root) so `_ssr` composes through component boundaries and async holes. Maybe-async: sync subtrees pay zero promise hops.
  - **compiler** — new opt-in `TransformOptions.ssrTemplate` (requires `ssr: true`, default `false`). The JS backend lowers eligible elements (`buildSsrCall`); eligibility is deliberately conservative and bails to `h()` on any shape it can't prove renders byte-identically (dynamic attrs, `<select>`/void-with-content, spreads, component children, camelCase/URL-unsafe attrs, object styles, `innerHTML`, `&` in baked JSXText / raw JSX string attrs — oxc keeps HTML entities literal but the h() path's JSX runtime may decode them, so any `&` there bails, …). A `.map(item => <el>)` child compiles to `_ssrChildren(arr.map(item => _ssr(…)))` with the accessor markers baked in, so list items skip VNode allocation too.

  Opt-in and JS-backend-only in this release: with the flag OFF (the default, and what the cross-backend equivalence gates use) both backends stay byte-identical. The native (Rust) backend does not yet implement `ssrTemplate` — the dispatcher routes to the JS backend when the flag is set. Native parity + a `pyreon({ ssrTemplate: true })` vite-plugin option are the tracked follow-up.

  Measured (Apple M3 Max, Bun, `NODE_ENV=production`, `scripts/bench/core/ssr-template-fastpath.ts`) on ELIGIBLE shapes (static attrs + dynamic text): the fast path renders **~2× faster than Pyreon's current SSR** (card 2.0×, list-50 1.8×, list-1000 2.0×) and 2.3–2.5× faster than `react-dom/server`. Honest limit: the conservative eligibility bails on per-row DYNAMIC attributes (`href`/`data-*`/`id`), so list rows carrying those (e.g. the `bench:ssr-cross` harness's shape) fall back to `h()` — extending eligibility to dynamic attrs is the highest-value follow-up.

- [#2287](https://github.com/pyreon/pyreon/pull/2287) [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(ssr): lean concat + dynamic-attribute eligibility for the `_ssr` fast path

  Builds on the opt-in compile-to-string SSR fast path (`ssrTemplate`): makes it ~2–3× faster and much more broadly eligible, while keeping FULL byte-identity to the h() path.

  - **Lean concat.** The compiler now PRE-STRINGIFIES every hole — `_esc(text)`, an `_ssrAttr*` for a dynamic attribute, or a nested `_ssr`/`_ssrChildren` — and bakes the `<!--$-->` accessor markers into the surrounding statics, so `_ssr` is a `+=` accumulator with one type check per hole (no per-hole `renderNode` dispatch, no re-escape). New `_ssrItem` is the `.map` item form: a plain string that `_ssrChildren` concatenates with no per-item `RawHtml` wrap. `_esc` is now a smart escaper (primitive → escaped/`String`; a VNode in a text position still MOUNTS, possibly async).
  - **Dynamic attributes are now eligible** (previously bailed to `h()`). New `_ssrAttr` reuses `renderProp` VERBATIM — byte-identical incl. the url-guard, class `cx` / object-style normalize, boolean/aria rules, `toAttrName` name-map, and null-omit — with byte-identical LEAN fast paths for the common shapes: `_ssrAttrGen` (generic lowercase name) and `_ssrAttrUrl` (lowercase url name). So `<li data-id={r.id} href={h}>` rows now hit the fast path; the compiler still bails on spreads / `<select>` / component children / `innerHTML` / `&`-entity JSX strings.
  - **Proven-non-null attr baking.** When a dynamic attr's value EXPRESSION is syntactically provably non-null-non-boolean (`String(x)`, template literals, `` `${...}` ``, `.toFixed()`/`.toString()`/`.join()`, numeric literals, `+`-concat with a string operand, `a ? b : c` of provable branches — and, for a URL attr, a provably-safe start), the `renderProp` null-omit / boolean / url-guard branches are provably DEAD, so the attr name + quotes BAKE into the statics and only the value is escaped (like Solid's template baking) — byte-identical to the h() path. A genuinely-nullable attr (`data-id={r.id}`) keeps the runtime helper (null-omit safety — a real correctness advantage over Solid's `null → name=""`). Bisect-verified: forcing the baking on for a null-able value diverges (the runtime null-omit is load-bearing).

  The objective cross-framework bench (`bun run bench:ssr-cross`) now COMPILES the Pyreon side through the fast path (the fair analog of Solid's babel compile), guarded by its byte-identical correctness gate. Measured (M3 Max, Bun, real babel-Solid, prod): **card 12.3M/s (~9× over Solid, ~6× over Pyreon h())**, **list-50 111K/s (ties Solid — CI-overlap)**, **list-1000 6.4K/s (1.12× behind Solid, 2.8× over h())** — faster than `react-dom/server` on all three. The residual list-1000 gap is the byte-identity url-guard on `href` (Solid inlines a plain escape).

  Still opt-in and JS-backend-only: `ssrTemplate` CANNOT be defaulted-on until the native (Rust) backend implements it, or `native-equivalence` for `ssr: true` would diverge (JS `_ssr` vs native `h()`). Native parity → default-on is the tracked follow-up.

- [#2293](https://github.com/pyreon/pyreon/pull/2293) [`1d73037`](https://github.com/pyreon/pyreon/commit/1d730373c9adcbeef3a6575e7af199f27e69c7bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler): native `_ssr` compile-to-string SSR fast path (byte-identical to JS)

  The compile-to-string SSR fast path (`ssrTemplate`) — which lowers an eligible
  static-skeleton element tree to a single `_ssr(["<li>…","</li>"], hole0, …)`
  string template (the SSR analog of the DOM `_tpl()` cloneNode path) — is now
  implemented in the **Rust native backend**, byte-identical to the JS backend.

  Previously `ssrTemplate` was JS-only: the native backend emitted `h()`, so a
  `transformJSX({ ssr: true, ssrTemplate: true })` call was force-routed through
  the JS implementation. Now the flag is threaded to the native binary (7th arg)
  and both backends emit the identical `_ssr(...)` / `_ssrAttr` / `_ssrItem` /
  `_esc` / `<!--$-->`-marker output.

  Parity is locked by the byte-identical `native-equivalence` oracle (new
  `ssrTemplate` parity cases: static, dynamic-attr, `.map` list, safe/unsafe URL,
  nested, conditional child, bail catalogue) and the seeded `fuzz-equivalence`
  gate, which now compares THREE modes per seed (client, SSR h(), SSR
  compile-to-string) — 300 seeds × 3 modes byte-identical, plus a 10k-seed
  stress pass (0 divergence, ~9.7k real `_ssr` emissions).

  This removes the blocker for making `ssrTemplate` default-on. The flag remains
  opt-in; the default is unchanged.

### Patch Changes

- [#2244](https://github.com/pyreon/pyreon/pull/2244) [`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(compiler): source-verified `mistakes[]` foot-gun catalogs added to
  transformJSX_JS, diagnoseError, and deriveIslandName (+ one more on transformJSX);
  mistakes[] blocks 4 → 8. Every footgun verified against the worktree source:
  diagnoseError must be imported from the browser-safe `@pyreon/compiler/diagnose`
  subpath for client use (the main barrel transitively `import ts from "typescript"`
  via the AST detectors, dragging the TS compiler API into the browser bundle —
  confirmed index.ts re-exports it AND react-intercept/pyreon-intercept/ts.ts all
  import typescript); transformJSX_JS is the slow fallback with byte-identical output
  (not a lighter pass); deriveIslandName's fnv1a6 diverges if relPath isn't the
  `islandRelPath` normalization; transformJSX output isn't standalone (needs the
  Pyreon runtime helpers). Regenerates the MCP api-reference compiler region.
  Docs/manifest only — no runtime behavior change.

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2266](https://github.com/pyreon/pyreon/pull/2266) [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<TransitionGroup>` now works in shared multi-platform (`.tsx`) sources that
  render on web + iOS + Android.

  - `@pyreon/runtime-dom`'s `<TransitionGroup>` additively supports a **children
    (container) shape** in addition to the `items`/`keyFn`/`render` render-prop
    API: with no `items` accessor it renders whatever keyed list it wraps (e.g. a
    `<For>`) inside its container element. This is the shape PMTC lowers on native
    (SwiftUI `VStack` + `.animation` / Compose `animateContentSize`). Existing
    render-prop callers are unaffected; `items` without `keyFn`/`render` now
    dev-warns and degrades to the container instead of throwing.
  - `@pyreon/vite-plugin`'s jsxAutoImport now supplies `TransitionGroup` from
    `@pyreon/runtime-dom` on web (same mechanism as `For`/`Show` from
    `@pyreon/core`), so a shared source uses the **bare** `<TransitionGroup>` tag
    with no import — critical because PMTC classifies any file that imports
    `@pyreon/runtime-dom` as web-only and skips its native emit.
  - Adds a `diagnose` catalog entry for the two `<TransitionGroup>` web errors
    (`TransitionGroup is not defined`, `props.items is not a function`).

  Fixes a web mount crash where wrapping a `<For>` in `<TransitionGroup>` threw
  and the app never mounted.

## 0.45.0

### Patch Changes

- [#2215](https://github.com/pyreon/pyreon/pull/2215) [`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a compiler template fast-path bug where a **dynamic generic attribute** was
  emitted as a raw `setAttribute(name, value)` with no null / boolean
  normalization — so it diverged from the runtime `h()` path (`applyStaticProp`)
  and from the SSR serializer.

  In real (vite-plugin-compiled) apps this rendered the recommended ARIA shape
  `aria-disabled={x ? 'true' : undefined}` as the literal `aria-disabled="undefined"`
  on the nullish branch — an **invalid ARIA value** assistive tech reads as the
  opposite/default state — and a dynamic boolean `hidden={cond}` as `hidden="false"`
  (attribute present → element still hidden). It was also a latent SSR↔client
  hydration mismatch (SSR omitted the attribute; the client set `="undefined"`).
  It was masked in the `@pyreon/ui-primitives` browser tests because their config
  uses the oxc automatic JSX runtime (which routes through `h()`→`applyProps`),
  not the real compiler.

  The compiler's `attrSetter` (both the JS and Rust backends) and the
  `_bindDirect` bare-signal updater now emit a call to a new runtime helper
  `_setAttr` (`applyAttrProp`), exported from `@pyreon/runtime-dom`, that mirrors
  `applyStaticProp`'s generic-attribute normalization: `null`/`undefined` →
  `removeAttribute`, boolean `aria-*` → `"true"`/`"false"`, boolean → presence /
  absence, else `setAttribute(String(value))`. This is the aria/boolean/null
  sibling of the earlier class/style (`_setClass`/`_setStyle`) template-path
  fixes. Static string/number/boolean literals still bake into the template HTML
  (the guard fires only for dynamic values); class, style, and DOM-property
  (`value`/`checked`/…) attributes keep their existing routing.

  Byte-identical across both compiler backends (native-equivalence + differential
  fuzz), SSR-parity confirmed, and bisect-verified with a regression that compiles
  through the real `transformJSX` and mounts (revert → `aria-disabled="undefined"` /
  `hidden="false"` present; restore → absent).

- [#2192](https://github.com/pyreon/pyreon/pull/2192) [`14a78e6`](https://github.com/pyreon/pyreon/commit/14a78e6a28139c4b2af62f338a5e8533f73a96a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a compiler bug where a props-derived object **shorthand** in a style /
  object literal (`const color = pick(props.v); <span style={{ color }} />`)
  miscompiled. The native (Rust) backend inlined the prop-derived local into the
  shorthand value without expanding the `key:` prefix, emitting a keyless
  `{ (pick(props.v)) }` — a build-time syntax error (`Unexpected token '('.
  Expected a property name.`). The JS backend didn't crash but left the shorthand
  captured-once (non-reactive), diverging from the native backend.

  Both backends now **expand** a prop-derived shorthand to
  `{ color: (pick(props.v)) }` — byte-identical to the explicit `{ color: color }`
  form and reactive (the inlined value reads props inside the reactive accessor).
  Static (non-props) shorthand `{ color }` is untouched. Locked by the
  native-equivalence oracle + JS-output assertions; bisect-verified.

## 0.44.0

### Minor Changes

- [#2154](https://github.com/pyreon/pyreon/pull/2154) [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Single-source the zero fs-route convention + island-name derivation — the project scanner reports what zero actually serves.

  `@pyreon/compiler`'s project scanner (`generateContext` — behind `pyreon context` and the MCP `get_routes`/`get_components` tools) carried comment-synced copies of `@pyreon/zero`'s fs-route functions that had diverged at birth: it accepted `api/` at ANY depth (zero's `isApiRoute` requires the top-level `api/` prefix, so a nested `posts/api/x.ts` was reported as an API route zero never serves), invented API routes for method-handler `.ts` files outside `api/` (zero registers those as page routes), and reported auto-named islands under their bare binding name (`Widget`) instead of the actual registry name (`Widget$<fnv1a6(relPath)>`).

  The convention now has ONE home:

  - New pure subpath `@pyreon/compiler/fs-route-convention` — `filePathToUrlPath`, `isApiRoute`, `apiFilePathToPattern`, `ROUTE_EXTENSIONS`, `SPECIAL_ROUTE_FILES`, `stripRouteExtension` (byte-behavior-identical ports of zero's originals; no `typescript` cold-load). `@pyreon/zero`'s `fs-router.ts`/`api-routes.ts` re-export it; identity parity tests lock against a local copy ever being reintroduced.
  - New `@pyreon/compiler` exports `deriveIslandName` / `fnv1a6` / `islandRelPath` — the island auto-name derivation, re-exported by `@pyreon/vite-plugin`'s `island-auto-name.ts` (identity-locked) and used by the scanner so reported island names match the hydration registry.
  - Scanner fixes: nested `<dir>/api/*.ts` and method-handler `.ts` outside `api/` are reported as page routes (zero parity); auto-named islands carry the derived registry name; a bindingless nameless `island()`'s basename fallback is documented as a placeholder, not a registry name.

- [#2172](https://github.com/pyreon/pyreon/pull/2172) [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix SVG-rooted templates rendering nothing (the `@pyreon/flow` "edges don't render" bug) — two coupled bugs.

  **`_tpl` was SVG-namespace-blind.** The compiler lowers a DOM subtree to `_tpl("<html>")`; the runtime parsed it via `template.innerHTML`, which only enters SVG mode on a literal `<svg>`. A template rooted at a bare SVG child — `<g>`, `<path>`, `<rect>` (what a flow edge lowers to) — was parsed in the HTML namespace, so the cloned nodes were inert `HTMLUnknownElement`s that rendered nothing. `_tpl` now parses an SVG-rooted string inside an `<svg>` wrapper so the clone carries the SVG namespace.

  **The compiler's template `class` binding used `el.className = …`.** That's a writable string on HTML but a read-only `SVGAnimatedString` on SVG, so the assignment threw once `_tpl` gave the elements the correct namespace — the reactive effect threw and the edge was skipped. Both backends now emit `_setClass(el, v)` (the runtime `applyClassProp`, using `setAttribute("class", …)`, valid on HTML and SVG) — finishing the `_setStyle` extraction (`class` was the last attribute still inlined). No app code change; a reactive `class=` on an SVG element in a template now works.

  Verified in real Chromium (`getTotalLength()`/`SVGPathElement`, not a `querySelector` count) — happy-dom couldn't catch either bug (no `SVGAnimatedString`; HTML-namespace SVG parse).

### Patch Changes

- [#2156](https://github.com/pyreon/pyreon/pull/2156) [`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `_bindText` (the single-signal reactive-text fast path) now upgrades to a subtree mount on the first VNode-shaped value — `const node = signal(<b>hi</b>); <div>{node()}</div>` mounts `<b>hi</b>` instead of rendering `[object Object]`, matching what SSR already emitted for the shape (removing a guaranteed hydration mismatch). Covers `{sig()}`, `{() => sig()}` (which never avoided the fast path — the stale compiler comment claiming otherwise is corrected) and no-arg cross-file helper calls `{helper()}`. The binding stays permanently polymorphic after the first VNode: later string values restore the text node, later VNodes re-mount. String/number-only bindings are untouched — the no-change bail is byte-identical and the VNode check is one `typeof` on the value-actually-changed branch. The swap core is shared with `bindPolymorphicText` (no drift), resets `_elementDepth` for upgrade-at-setup mounts, uses live-parent reads, real removers, untracked child mounts and the setup-time context owner. The dev coercion warning now fires only for the degenerate detached-text-node case (nowhere to mount); the diagnose catalog's PZ-02 entry leads with "upgrade".

- [#2147](https://github.com/pyreon/pyreon/pull/2147) [`57808e6`](https://github.com/pyreon/pyreon/commit/57808e65d9b2d9823b0b054d0af0371cde078e85) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `validate` / `pyreon check` now catch props-destructuring inside the anonymous component a HOC returns. `const withLink = (W) => (props) => { const { href, ...rest } = props; … }` previously got "No issues found" — `detectPropsDestructuredBody` only accepted PascalCase-NAMED components, so the component-by-position shape slipped through (naming the inner component made it fire). The detector now also accepts an anonymous return-position arrow/function whose first parameter is literally `props` (`isReturnedPropsComponent`) — concise-body (`(W) => (props) => {…}`), block-body (`return (props) => {…}`), and paren-wrapped forms. False-positive gating preserved: render-prop children and `.map`/handler callbacks are arguments (not return position) and stay unflagged; the recommended-fix reactive accessor (`return (() => …)`) has no parameters and can never match; a returned arrow whose param isn't named `props` is an accepted miss (a wrong flag is worse than a missed one, per the detector's zero-FP doctrine).

- [#2168](https://github.com/pyreon/pyreon/pull/2168) [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate` excellence pass — async-composition correctness, a fuzz-found `.catch` bug, JSON Schema emit, and a valid-path perf sweep that wins back the scalar-email benchmark row.

  **Fixes (all bisect-verified, locked by three JIT↔interpreter differential fuzz suites):**

  - Async members (`.refine(async)` / `.transform(async)` / registered `.serverCheck`) now work inside EVERY composition — `union`, `discriminatedUnion`, `intersection`, `map`, `set`, `record`, `tuple` previously hard-errored "async member in sync parse" even under `parseAsync` (and Map/Set silently DROPPED async entries). A sync `parse()` of an async tree now reports the one canonical "use parseAsync" issue at the root.
  - The runtime JIT is async-aware: an async fallback subtree defers onto a pending list the root return awaits (previously any Promise from a fallback hard-errored — `parseAsync` was broken for JIT'd objects with async-refine fields). `serverCheck` no longer disqualifies a tree from the JIT.
  - **`.catch` no longer eats sibling issues under `parseAsync`** (fuzz-found): the catch window snapshotted the shared ctx's issue count across an await, so a concurrent sibling failure could misfire the fallback AND truncate the sibling's issue — an invalid object parsed `ok: true`. `.catch` now runs against a private child ctx.
  - `parseReactiveAsync` supersedes stale in-flight results (the file header claimed this but the implementation didn't do it): an awaited stale frame resolves to the LATEST run's verdict — typing fast can never apply a stale validation.
  - `s.discriminatedUnion` registers `s.enum(...)` / `s.nativeEnum(...)` discriminant values (previously only literals — enum-tagged members were unreachable) and dev-throws at construction on a non-registrable discriminant field or a duplicate tag value.
  - Union members now run against the shared parse ctx: a winning member's `pending` serverCheck entries propagate (previously silently dropped), and per-member result-envelope allocation is gone.
  - `schema['~standard']` is memoized — repeated reads return the same object (was a fresh object + closure per access).

  **New:**

  - `toJsonSchema(schema, { unrepresentable? })` — JSON Schema draft 2020-12 emission from the new `@pyreon/validate/json-schema` subpath (input-shape contract; unrepresentable kinds throw or emit `{}`; cyclic `s.lazy` throws — no `$defs` in v1).
  - `@pyreon/validate` now serves MCP `get_api` (api-reference region migrated).

  **Performance** (process-isolated bench, pooled CI95): scalar-email valid-parse is now 🤝 TIED with ArkType (was 1.4× behind) via a table-driven email scanner (~1.6× the Zod-parity regex, exhaustive+fuzz equivalence-locked); array rows now win 1.9–2.3× vs ArkType (were ~1.1–1.2×) via JIT static-path elision (`ctx.path` untouched on the valid path, full issue paths reconstructed only at failure sites); flat-object narrows to ~1.2× (ArkType aliases the input; Pyreon keeps immutable strip-clone semantics — documented Pareto). Error-path dominance kept on every row (33–44× Zod, 20–53× ArkType).

  **Security hardening:** numeric check bounds (`.min`/`.max`/`.length`/`.gt`/`.lt`/`.between`/`.multipleOf`) are now rendered into the JIT-generated source through `Number`-coercion (`numLit`), so the interpolated token is always a numeric literal — byte-identical for every real bound (incl. `Infinity`), and injection-proof for any non-numeric a raw-JS caller could sneak past the `number` types. Closes the CodeQL code-construction finding at its root (all runtime values were already closure-captured; literals `JSON.stringify`'d — this was the sole raw-value interpolation). Regression-locked by `jit-codegen-safety.test.ts` (bisect-verified: the payload executes at compile time without it).

  **Breaking (pre-1.0):** the never-implemented `ParseCtx.abortOnFirst` field is removed; JIT-compiled schemas now report field-level async-in-sync errors at the ROOT (interpreter parity) instead of a per-field message.

## 0.43.1

### Patch Changes

- [#2142](https://github.com/pyreon/pyreon/pull/2142) [`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cap the `typescript` dependency range to `>=5.0.0 <7.0.0` so a fresh install no longer resolves TypeScript 7.

  **The bug this fixes:** `@pyreon/compiler`'s detectors, audits, and migrators parse with the classic Compiler API (`ts.createSourceFile(f, code, ts.ScriptTarget.ESNext, …)`). TypeScript 7 ("tsgo", the native preview now published as `latest` on npm) REMOVED that API — `ts.ScriptTarget` is `undefined` there, so parsing throws the cryptic `Cannot read properties of undefined (reading 'ESNext')`. Because `@pyreon/mcp`/`@pyreon/compiler`/`@pyreon/cli` declared `typescript` with an uncapped `>=5.0.0` range, a fresh `bunx @pyreon/mcp` (or any clean install) pulled TS7 and every TS-backed tool (`validate` / migrate / audit) crashed, while a project pinned to 5.x/6.x worked. Capping `<7` keeps installs on the working classic-API 6.x line (the project's supported TypeScript).

  Also:

  - `@pyreon/compiler` now declares `typescript` as a real **dependency** (was a peer) — its shipped `lib` unconditionally imports it and calls the classic Compiler API, so consumers (including `bunx`/`npx` runs of `@pyreon/mcp`) get a working TypeScript without relying on peer auto-install.
  - Added a self-diagnosing guard (`assertClassicTs()`, `@pyreon/compiler`): if a project force-pins TypeScript 7 anyway, parse paths now fail with an actionable `[Pyreon]` message ("needs TypeScript 5.x or 6.x … pin `>=5.0.0 <7.0.0`") instead of the mystifying `undefined.ESNext`. It's a plain function (not an import-time check), so importing `@pyreon/compiler` never throws and the MCP server + non-parsing tools stay up.

## 0.43.0

## 0.42.0

### Minor Changes

- [#2134](https://github.com/pyreon/pyreon/pull/2134) [`35139f6`](https://github.com/pyreon/pyreon/commit/35139f6e6bf68cac5a268fd5fa148144f4c397d3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Project scanner (`generateContext`, powering `pyreon`/`zero context` and MCP `get_routes`) now detects **file-based routes** and **auto-named islands** — the dominant `@pyreon/zero` shapes it previously missed entirely.

  - **Routes**: scans `src/routes/` (or `app/routes/` / `routes/`) and derives each URL from the file path using the zero fs-router convention (`index` → `/`, `[param]` → `:param`, `[...param]` → `:param*`, `(group)` segments URL-invisible, `_layout`/`_error`/`_loading`/`_404` skipped). API routes (`.ts`/`.js` under `api/`, or method-handler files) are marked `isApi: true` and keep their `/api/` prefix. `hasLoader`/`hasGuard`/`params` are detected per file. The existing manual-`createRouter([...])` array detection is kept for non-zero apps; when both exist, fs-routes win on path conflicts. Previously a zero app (file-based routing, no manual array) produced `routes: []`.
  - **Islands**: `island(() => import(...), { hydrate: 'visible' })` bound to a `const <Name> = …` (zero's auto-naming, no explicit `name:`) is now detected via the TS AST, deriving the name from the binding identifier. Explicit `name:` still wins; the loader-argument shape is no longer over-constrained. Previously only islands with an explicit `name:` were found, so modern islands produced `islands: []`.

- [#2121](https://github.com/pyreon/pyreon/pull/2121) [`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Universal VNode[] child mounting — a `VNode[]` (or single VNode) interpolated as a bare `{value}` child now mounts as real elements regardless of its source (prop, param, const-from-call, function return, literal, map), instead of stringifying to `[object Object]`.

  Previously only an inline array-literal or a `.map()` const mounted; every other source hit the raw `textContent`/`_bind(.data =)` text path and stringified. The compiler now lowers general text children through three runtime helpers that detect a VNode/VNode[] value and mount it (falling back to text for primitives):

  - static sole child → `_setChild(el, value)`
  - static mixed/placeholder child → `_setChildAt(parent, placeholder, value)`
  - general reactive child → `bindPolymorphicText(() => value, textNode, parent)`

  Single-signal fast paths (`_bindText`/`_bindDirect` for `{sig()}`) are unchanged, so the common reactive-text case pays no new cost — verified perf-neutral against the krausest-style benchmark. Both compiler backends (JS + Rust native) emit byte-identical output.

## 0.41.2

### Patch Changes

- [#2117](https://github.com/pyreon/pyreon/pull/2117) [`72770bb`](https://github.com/pyreon/pyreon/commit/72770bbf4453be41332f595a1aa6fa191315199e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): array-of-JSX / map-of-JSX consts used as a bare `{x}` child now MOUNT instead of stringifying. Previously `const arr = [<a/>, <b/>]; <div>{arr}</div>` (or `const rows = items.map(i => <li/>); <ul>{rows}</ul>`) baked to `textContent = arr`, rendering `[object Object],[object Object]`. The compiler's element-binding tracking now recognizes array-of-JSX and map-of-JSX const initializers (`isJsxCollectionInit`, mirrored 1:1 in the Rust backend) and routes them through `_mountSlot` → `mountChild`, which renders arrays element-by-element. String/number consts stay on the text fast path (no over-classification). Cross-backend byte-equivalence verified.

## 0.41.1

## 0.41.0

## 0.40.0

### Minor Changes

- [#2052](https://github.com/pyreon/pyreon/pull/2052) [`ee8cd71`](https://github.com/pyreon/pyreon/commit/ee8cd7184fa439b3fe5bc60cf45d783439707a5c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a browser-safe `@pyreon/compiler/diagnose` subpath. `diagnoseError` + the `ERROR_PATTERNS` catalog (pure regex + strings) are extracted out of `react-intercept.ts` — which imports the Node-only TypeScript compiler API — into a new `diagnose.ts` module with **zero** `typescript` dependency, exported at `@pyreon/compiler/diagnose`. This lets error diagnosis load in the browser (enabling a dev-time throw-time fix printer) without dragging the ~8 MB TypeScript compiler into the client bundle. `react-intercept.ts` re-exports `diagnoseError` so existing consumers and the package main entry are unchanged. Locked by a bundle test asserting the subpath pulls no TS-API markers.

### Patch Changes

- [#2073](https://github.com/pyreon/pyreon/pull/2073) [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): hoist ALL template node-ref captures above `_mountSlot`/`replaceChild` mutations (two-phase template binds, both backends byte-identical)

  A reactive/conditional slot child (`{cond() ? <A/> : <B/>}`, `{cond && <el/>}`, `{arr.map(…)}`) placed BEFORE static siblings broke the compiled template's sibling ref-walk: `_mountSlot` removes its `<!>` placeholder and inserts content + a `<!--pyreon-->` marker (net sibling-count delta ≠ 0), and sibling refs / later placeholder walks were emitted AFTER that mutation. Symptoms (initial-state-dependent): `Cannot read properties of undefined (reading 'setProperty')` (style binding hit the marker comment), `null (reading 'setAttribute')` / `null (reading 'data')` (walk past the end), and — with TWO adjacent slots — the second slot's stale walk resolved to the FIRST slot's reactive marker, which `_mountSlot` then removed, so slot 0's next falsy→truthy re-flip threw `insertBefore … is not a child of this node` and SILENTLY lost the subtree (fired on client mount AND post-hydration; single flips were accidentally correct).

  Template-bind emission is now two-phase: phase 1 (`refLines`) captures every pristine-clone node reference — element walks (`const __eN = …`), sole-text captures (`const __tN = X.firstChild`), and new hoisted placeholder consts (`const __pN = <walk>`) for `_mountSlot` placeholder args + `replaceChild` targets — before phase 2 (`bindLines`) runs any mutation. Phase-2 ops are identity-based, hence order-independent w.r.t. sibling structure. No runtime-dom change; template HTML / hydration markers unchanged.

  This fixes the long-documented `@pyreon/flow` overlay child-order limitation at the root (bisect-verified in real Chromium): `<Controls>` before `<MiniMap>` now renders — the MiniMap-before-Controls ordering constraint is no longer required on current compiler versions. `@pyreon/flow`'s Controls/MiniMap JSDoc is updated accordingly (older compilers still need MiniMap first). Also adds a `pyreon doctor diagnose` catalog entry for the old-version error signatures.

- [#2070](https://github.com/pyreon/pyreon/pull/2070) [`80c19ac`](https://github.com/pyreon/pyreon/commit/80c19ac234888ab08b0aea198c87548debebcf18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `detectPyreonPatterns` code `static-early-return-conditional`: flags `if (loading()) return <Skeleton/>` at the top of a component body when the condition reads a tracked `signal()`/`computed()` binding. Components run ONCE — the branch is evaluated exactly once at mount and the component is pinned to it forever (verified end-to-end: the compiler emits the shape unchanged with zero warnings, and TS2774 does not cover it because the signal IS called). The message prescribes `<Show when={() => loading()} fallback={…}>` or a returned reactive accessor. Signal-binding-gated only (helper-call / props / env conditions stay unflagged); the `return null` shape stays with `static-return-null-conditional`, so the two codes never double-fire. Surfaced automatically by MCP `validate`, `pyreon check`, and `pyreon doctor`. Also fixes stale manifest prose (detector count 14 → 16; the "every diagnostic reports `fixable: false`" invariant claim, superseded when `migratePyreonCode` shipped).

- [#2074](https://github.com/pyreon/pyreon/pull/2074) [`32e1c66`](https://github.com/pyreon/pyreon/commit/32e1c660b4d1da33c592ef5165774981843f8180) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two root-cause fixes at the template child/attr classification seam (both backends, byte-identical):

  - **TS type-layers are now transparent to the template classifier (PZ-05).** `{(() => x()) as never}`, `{(expr) satisfies T}`, `{(expr)!}`, and plain parens `{(expr)}` classify (and compile byte-identically to) the bare form at BOTH the child seam and the attr seam. Pre-fix a wrapped accessor fell through to a static bake and rendered the function SOURCE as literal text (`textContent = (() => x()) as never`); the attr form setAttribute'd the source string.
  - **Calls to in-file JSX-returning helpers now MOUNT (PZ-02).** `const cell = (v) => <b>{v}</b>` + `<td>{cell(x)}</td>` (also the accessor form `{() => cell(x)}`, zero-arg calls, `function` declarations, and conditional `string|VNode` returns) route through `_mountSlot(() => (cell(x)))` instead of a reactive-text bind that stringified the returned VNode to "[object Object]". Scope-aware (shadowed callees are not routed, same discipline as the signal auto-call pass); reactive args re-render the slot; the client now matches SSR (which always mounted the shape — the old emit was a guaranteed SSR↔client mismatch). Cross-file callees are out of scope (no type info at this seam) and keep the reactive-text path.

  The seeded differential-fuzz grammar now generates cast/paren wrappers and helper-call children to police the seam; `pyreon doctor diagnose` teaches the cast shape.

- [#2069](https://github.com/pyreon/pyreon/pull/2069) [`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev-mode diagnostics for three silent-failure shapes reported from a production app:

  - **`_bindText` VNode-coercion warning (PZ-02)**: a VNode / NativeItem (or an array containing one) String()-coerced into a text binding — the `[object Object]` inline-JSX-helper shape (`<td>{props.getContent()}</td>`), which SSR renders correctly (so it's also a hydration mismatch) — now warns ONCE per binding in dev with extract-a-component guidance. Covers both `_bindText` paths (signal fast path + bare-callable fallback); compiler-emitted raw `__t0.data = expr` assignments are not hookable at runtime.
  - **`_bindText` function-coercion warning (PZ-05)**: a raw FUNCTION about to be stringified to its source text in a text position (e.g. an accessor neutralized by an `as never` cast) now warns in dev. The check targets the RESULT value only — legitimate callable sources are untouched.
  - **Setup-throw reactive-prop diagnosis (PZ-10)**: when a component setup throws `TypeError: X is not a function` AND `X` is a getter-backed (compiler-auto-unwrapped) reactive prop, the mount catch appends a dev diagnosis explaining that `props.X` is already the VALUE, with the explicit-arrow escape hatch. Printed to the console and the dev error overlay.
  - **Diagnose catalog** (`@pyreon/compiler/diagnose`): the generic `"X is not a function"` entry now teaches BOTH causes (signal-not-called AND reactive-prop auto-unwrap — the old entry's "call it: X()" advice was actively wrong for the prop shape); new entry for `[object Object]`-in-text reports teaching the extract-a-component fix.

  All warnings use the bare `process.env.NODE_ENV !== 'production'` gate and tree-shake to zero bytes in production bundles (locked by the bundle-level tree-shake gate). Zero prod-path allocations. Also fixes the stale `@pyreon/runtime-dom` manifest claim that a "raw-signal-as-child" warning exists (it never did) and that dev warnings use `import.meta.env.DEV` (they use the bundler-agnostic bare gate).

- [#2068](https://github.com/pyreon/pyreon/pull/2068) [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - RouterLink/anchor link-DX fixes (PZ-07 + PZ-06).

  **PZ-07 — `<RouterLink>` without a provider was broken three ways.** `RouterLink` now resolves its router exactly like every router hook does (`useContext(RouterContext) ?? activeRouter` via `getActiveRouter()`), so `setActiveRouter(router)` without a `<RouterProvider>` component renders correct hrefs and client-navigates. With NO router resolvable at all, the link degrades to a **plain anchor**: the `href` is the plain path and clicks are no longer intercepted, so the browser performs a full-load navigation. A dev-only (client-only) warning fires once per `to`: `[Pyreon] <RouterLink to="…"> rendered without a RouterProvider — falling back to a plain anchor…`.

  **BREAKING (pre-1.0, deliberate):** the no-router fallback behavior changed — previously the `href` fell back to a hash URL (`#/path`) and `handleClick` called `preventDefault()` before bailing, leaving a dead link that swallowed clicks. If you relied on the hash-fallback `href` from provider-less links, pass a real router (provider or `setActiveRouter`).

  **PZ-06 — dev-mode warning for full-reload internal anchors.** In dev (client only), `createRouter()` registers ONE document-level click listener that warns when a plain internal `<a href="/x">` is about to trigger a full page reload, with the `<RouterLink to="/x">` replacement in the message. `RouterLink`/framework links never warn (they `preventDefault()` the internal clicks they handle — the discriminator). External/`mailto:`/`#hash` hrefs, modifier/middle clicks, and anchors with `target`/`download` are skipped; deliberate full-load links can also opt out with a `data-allow-reload` attribute. Applies in both history and hash mode; the listener is removed by `router.destroy()` and is dev-only (tree-shaken from production bundles).

  `@pyreon/compiler`: new `diagnoseError` catalog entry teaching the RouterLink-without-provider shape (the dev warning text + the old hash-fallback/dead-click symptoms) with the `<RouterProvider>` fix.

- [#2073](https://github.com/pyreon/pyreon/pull/2073) [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: `<select value>` binding applied after option children exist, as a property (PZ-09)

  `HTMLSelectElement` has no `value` content attribute and its `.value` property setter selects a matching `<option>` — so the value must be applied AFTER the options exist. Four broken cells fixed:

  - **compiler** (both backends, byte-identical): static `value="b"` is never baked into the `_tpl` HTML (dead attribute the parser ignores) — a one-time `el.value = …` property set is emitted instead; and EVERY select-value bind line (static set and reactive `_bindDirect`) is deferred past the element's children lines, so the eager initial update sees `_mountSlot`-mounted dynamic options. Omit-semantic shapes (`undefined`/`null`/`false`) still emit nothing.
  - **runtime-dom**: `mountElement` and `hydrateElement` exclude `value` from the pre-children `applyProps` pass for `<select>` and apply it post-children via the new `applySelectValueProp` (descriptor-aware — reactive accessors get their initial run post-children too). Fixes both static and reactive initials on the `h()` path, and hydration across child-mismatch re-mounts.
  - **runtime-server**: SSR no longer serializes the dead `value` attribute on `<select>` — the matching `<option>` is marked `selected` instead (String()-coerced first-match; option value falls back to its text per HTML semantics; options with their own `selected` prop stay author-controlled). String and streaming renderers agree; the select frame flows via `AsyncLocalStorage` so concurrent renders/streams can't cross-contaminate.

  Known gaps (documented): spread `value` (`<select {...props}>`) on the compiled template path still applies before dynamic options; array values on `multiple` selects are unsupported on both client and server (String()-coerced, matching the DOM property setter).

## 0.39.0

### Minor Changes

- [#1971](https://github.com/pyreon/pyreon/pull/1971) [`2444405`](https://github.com/pyreon/pyreon/commit/244440585f0066759a0f1bc4aec087e44b131466) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: `migrate_pyreon` — auto-fix the mechanically-safe Pyreon footguns

  Closes the documented gap that kept every `detectPyreonPatterns` diagnostic `fixable: false` ("no migrate_pyreon tool yet"). New `migratePyreonCode(source, filename?)` in `@pyreon/compiler` + the `migrate_pyreon` MCP tool (parallel to `migrate_react`) rewrite Pyreon-footgun → correct-Pyreon for the three UNAMBIGUOUS, purely-mechanical codes:

  - `signal-write-as-call` — `sig(v)` → `sig.set(v)`
  - `for-with-key` — `<For key={k}>` → `<For by={k}>`
  - `as-unknown-as-vnodechild` — `x as unknown as VNodeChild` → `x`

  Every other footgun (props-destructured, on-click-undefined, raw-add-event-listener, …) needs human judgement and is returned in `remaining`, untouched. The codemod is span-based (exact `getStart`/`getEnd`), applied back-to-front, non-overlapping, and idempotent — so an agent can apply the result verbatim. This makes those three `detectPyreonPatterns` codes report `fixable: true` (kept in sync via the new `AUTO_FIXABLE_PYREON_CODES` set); every other code stays `fixable: false`.

### Patch Changes

- [#1980](https://github.com/pyreon/pyreon/pull/1980) [`514f28d`](https://github.com/pyreon/pyreon/commit/514f28da2c442e9fffd694a88a2b8fd8c9a48088) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a family of fuzz-found signal auto-call + static-attribute bugs — several runtime-broken on the shipped (native-first) backend:

  - **`onClick={() => count.set(count + 1)}` — the canonical counter — was broken on the native backend**: auto-call never descended into handler bodies, so the emitted code added the signal _function_ (`count.set(count + 1)` → `"() => {…}1"`). Both backends now walk nested function bodies (shadow-aware) uniformly.
  - **Signals inside `.map`/callback re-emits were never auto-called in either backend** — `title={sig ? "a" : "b"}` inside a `.map` was stuck forever (a bare signal function is always truthy).
  - **Nested JSX inside conditional slots stringified signal source on native** — `{cond() ? <span id={`v${sig}`}> : null}` rendered `id="v(...args) => {…"`. The native rewriter now descends into nested JSX like the JS backend.
  - **Exactly-bare signal attrs/children in re-emitted JSX now stay bare in both backends** (fine-grained runtime accessor binding — the attr updates without remounting the branch). Previously the JS backend value-called them, subscribing the whole slot and remounting the branch on every change.
  - **Static attributes are never silently dropped**: the native backend's static-attr catch-all dropped `tabIndex={-1}`, `title={1+2}`, and `id={("x")}` from the DOM entirely; the JS backend dropped no-substitution template attrs (``id={`x`}``). Both now unwrap parens/TS layers and bake literal / no-subst-template / signed-numeric shapes; anything else static-but-computed pays a one-time runtime `setAttribute`. `hidden={undefined}` is now omitted (it used to render the string `"undefined"`, which is truthy for boolean attrs).
  - **Duplicate JSX attributes now dedupe last-wins** in the template path (baking both handed the decision to the HTML parser, which is first-wins — the opposite of JSX object semantics) and emit a new `duplicate-jsx-attr` compiler warning.

  Backed by a new permanent seeded differential-fuzz gate (300 seeds × client/SSR, byte-equivalence JS ≡ Rust), a curated R21 equivalence corpus, and runtime regression locks (compile → mount → signal flip → DOM assert). Campaign result: 10,000 seeds × 2 modes, zero divergence, zero throws, zero invalid output.

- [#1985](https://github.com/pyreon/pyreon/pull/1985) [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>`: release the LIS reorder scratch after each pass — removed rows are now GC-eligible immediately.

  `forLisReorder` filled the per-`<For>` scratch array with `ForEntry` references (each pinning its row's DOM subtree + cleanup closure) and never cleared them. A large reorder followed by a shrink (e.g. 10k rows filtered down to 50) left the stale tail pinning every removed row's DOM for as long as the `<For>` stayed mounted — later reorders only overwrite the head of the scratch, so the tail never self-healed. GC-observable regression test (bisect-verified: 60/62 removed rows stayed pinned pre-fix) now runs in CI under `--expose-gc`.

## 0.38.0

### Minor Changes

- [#1930](https://github.com/pyreon/pyreon/pull/1930) [`4cfd22f`](https://github.com/pyreon/pyreon/commit/4cfd22f68088f937535064e0a01a42aaf957f3e2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `transformClientDirectives` — the directive-islands (`hydrate="…"`) lowering

  A pure source→source compiler transform that turns a `hydrate="<strategy>"`
  attribute on an imported component into a self-hydrating `island()` wrapper —
  the Astro-`client:*`-style ergonomics, but coherent with Pyreon's existing
  `island({ hydrate })` vocabulary (the directive value, the option key, and the
  runtime strategy are the same word).

  `<Counter hydrate="visible" />` → `island(() => import('./Counter'), { name,
  hydrate: 'visible' })` with a **file-derived stable name**, which eliminates the
  entire duplicate-name / registry-drift / dead-island bug class by construction.

  Supports default + named imports, all strategy strings (`load`/`idle`/`visible`/
  `interaction`/`media(...)`/`never`) + bare `hydrate` (eager). Unsupported shapes
  (dynamic strategy, local/non-imported component, namespace import, DOM element)
  are left UNCHANGED and reported as a warning — never silently mis-compiled.

  This is the compiler primitive (the `transformDeferInline` / `scanCollapsibleSites`
  pattern); the `@pyreon/vite-plugin` wiring that calls it in the transform hook +
  merges into the islands registry is the next increment.

### Patch Changes

- [#1951](https://github.com/pyreon/pyreon/pull/1951) [`a71dfa2`](https://github.com/pyreon/pyreon/commit/a71dfa2a359b278bee6a38fa7a8a41b454adca28) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Make directive-island registry names unique across files

  Follow-up to the within-file collision fix: `fileSlug` collapses `-`/`_`/`.` to
  `_`, so two sibling dirs differing only by the separator (`foo-bar/Page` vs
  `foo_bar/Page`) produced the SAME island `name` — the cross-file `duplicate-name`
  collision the feature promises to prevent by construction. A stable FNV-1a hash
  of the full file path is now appended to `name` (the readable slug is kept;
  `varName` is untouched — it's module-scoped).

- [#1944](https://github.com/pyreon/pyreon/pull/1944) [`a615f46`](https://github.com/pyreon/pyreon/commit/a615f46237685a1bf4a96f535b9375655cde2c79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix directive-islands duplicate-`const` collision for parameterized strategies

  `transformClientDirectives` deduped island wrappers by the FULL strategy string
  but derived `varName` + island `name` from a fragment truncated at the first
  `(` (`strategyFrag`). So two parameterized strategies that share a base word —
  `media(min-width: 100px)` vs `media(min-width: 999px)`, or `interaction(click)`
  vs `interaction(focus)` on one component — were kept as two distinct islands yet
  emitted the IDENTICAL `const __pyIsland_M_media` twice: a hard `SyntaxError`
  ("already been declared") that fails the bundler, plus a duplicate island
  `name` (exactly the `duplicate-name` bug the feature promises to prevent) and
  both call sites silently hydrating under the wrong strategy.

  Fixed by `strategyIdent`: the readable base fragment is kept for bare strategies
  (`visible`/`idle`/`load`/`never` stay hash-free), and a stable FNV-1a hash of
  the full strategy is appended only when the strategy is parameterized — so
  distinct strategies always get distinct identifiers. Regression-locked
  (bisect-verified) by two/interaction/media collision specs + a bare-strategy
  hash-free spec.

  Note: the transform has no consumer on `main` yet (the plugin wiring is a
  separate increment), so this shipped as dead code — but the emitted output was
  wrong and would have detonated the moment it was wired. A separate, niche
  cross-FILE registry-name collision (two sibling dirs differing only by `-` vs
  `_`) remains, and is caught by the `pyreon doctor --check-islands`
  `duplicate-name` detector.

## 0.37.1

### Patch Changes

- compiler: bare-signal attribute values now bind directly (`_bindDirect`), matching the accessor form (ab44b96)

  `class={active}` (a bare signal as an attribute value) compiled to a
  re-tracking `_bind(() => { … active() … })`, while the semantically
  identical accessor form `class={() => active()}` already took the direct
  `_bindDirect(active, …)` path. The two now compile **byte-identically** —
  a bare signal/computed attribute value (`class` / `style` / `data-*` /
  DOM props) takes the direct-subscriber path, skipping the per-update
  re-track. Both compiler backends (JS + Rust native) emit identical output.

  Scoped to **attributes** by design: bare-signal **text** children
  (`<div>{name}</div>`) keep their existing emission — promoting that
  dominant shape to `_bindText` is a separate, larger change.

  `createSelector` results stay on the general path (guarded by
  `isActiveSignal`); `_bindDirect` also falls back to a `renderEffect` for
  any source lacking `.direct`, so the change is safe at the edges.

## 0.37.0

## 0.36.0

### Minor Changes

- Add `emitSchemaSource(node, aliasPrefix?)` — the source-rewrite counterpart to `emitValidator`. It lowers the same `analyzeValidate` schema IR to a tree-shakeable `@pyreon/validate/mini` construction expression (`s.string().email().min(2)` → `string().check(email(), minLength(2))`) plus the set of mini exports it references, with collision-proof aliasing. Powers `@pyreon/vite-plugin`'s `optimizeValidators` "keep chaining, ship tree-shakeable output" rewrite. `analyzeValidate`'s `ValidateSchemaInfo` now also carries the initializer's `start`/`end` character offsets (additive) so consumers can rewrite the schema span in place. (7852409)

## 0.35.0

### Minor Changes

- [#1636](https://github.com/pyreon/pyreon/pull/1636) [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (multiplatform / PMTC) build-hazard detection across the doctor + MCP surfaces, so an AI/dev catches code that compiles for web but silently breaks the iOS/Android build.

  - **`pyreon doctor --check-native`** (new `native-audit` gate, also in the default fast set) scans `.tsx` files importing `@pyreon/primitives` for two hazards the `swiftc -parse` / `kotlinc`-stub gate can't catch: **web-only-package imports** (`@pyreon/charts`/`flow`/`code`/`dnd`/`document`/`query`/`table`/`virtual` + the CSS-in-JS UI stack — fix: host in `<WebView>` or use `@pyreon/primitives`) and **native-dropped top-level `interface`/`enum`/`class`** (fix: `type X = {…}` / string-literal union / functions). Scoped to multiplatform projects (skips gracefully otherwise); warnings only.
  - **MCP `validate`** now runs the same native detector per-snippet (the AI's per-keystroke feedback loop), firing only when the snippet imports `@pyreon/primitives`.
  - **`@pyreon/compiler`** exports `auditNative(cwd)` (project scan) + `detectNativePatterns(code, filename)` (snippet) + their types.

  Pairs with `get_pattern({ name: "multiplatform" })` and the `@pyreon/primitives` `get_api` entries so an AI has both the reference and the feedback to build a correct multiplatform app one-shot.

- [#1776](https://github.com/pyreon/pyreon/pull/1776) [`e8d945f`](https://github.com/pyreon/pyreon/commit/e8d945fe7a7c23307b0b7d88eeb4cc060224b3a5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `analyzeValidate()` + `emitValidator()` — compile-time specialized validators for `@pyreon/validate` (the build-time analogue of the runtime JIT). `analyzeValidate(code)` reads `s.*` schema definitions from source and parses each into a typed IR (`ValidateSchemaInfo` — `string`/`number`/`boolean`/`literal` primitives with their common checks, plus `object`/`array` composition and `.optional()`); it's conservative — any unrecognized shape becomes an `unsupported` node and the schema's `emittable` flag is false, so a partial understanding never yields a wrong validator. `emitValidator(node)` emits a monomorphic, fully-inlined validator function source for an emittable IR (typia-class straight-line `typeof`/regex/comparison checks — no op-array traversal). Pure, deterministic, TS-compiler-API based; mirrors the `analyzeReactivity` sidecar. Wiring the emit into `@pyreon/vite-plugin` is a follow-up.

- [#1792](https://github.com/pyreon/pyreon/pull/1792) [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `analyzeValidate` now reports `topLevel: boolean` on each `ValidateSchemaInfo` — true iff the schema is a module-level declaration (`VariableDeclarationList → VariableStatement → SourceFile`). Consumers that emit a module-end `name._attachCompiledVerdict(…)` (the `@pyreon/vite-plugin` verdict pass) use this to skip function/block-scoped schemas, which would otherwise be a ReferenceError at module load. Additive, non-breaking.

### Patch Changes

- [#1826](https://github.com/pyreon/pyreon/pull/1826) [`b3957fa`](https://github.com/pyreon/pyreon/commit/b3957fa6f913410e90f917ebce560a1bf85c2dd8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix Rust-backend JSX-compiler divergences from the JS oracle, found via a 644-file real-corpus dual-backend byte-diff sweep:

  - **Text-vs-vnode child classifier made generic (whole-class fix).** The JS oracle classifies a JSX child as a vnode (`_mountSlot`) vs text (`_bind .data`) via a generic walk over every descendant node; the Rust `contains_jsx_in_expr` was a hand-rolled partial mirror that missed nested-JSX shapes and rendered `[object Object]` — `obj?.map(x => <jsx/>)` (JSX in an optional-chained call's args) and IIFEs `(() => { … return <jsx/> })()` (JSX in the call callee). Both were the same class, so rather than patch shapes one at a time the classifier now uses an `oxc_ast_visit::Visit` walker that matches the JS oracle by construction (both visit every node), eliminating the entire class including shapes not in the corpus.
  - **`.map`/any-CallExpression-argument callback params** were over-bound as reactive props: a bare item read like `{item.label}` in a compiled element emitted a wasteful per-row `_bind()` renderEffect instead of static `textContent`, because the item-param carve-out only covered direct JSX-child render callbacks, not nested `.map`-arg callbacks.

  Both backends are now byte-identical for these shapes, locked by `corpus-sweep regressions` fixtures in `native-equivalence.test.ts` (bisect-verified).

- [#1629](https://github.com/pyreon/pyreon/pull/1629) [`f1e46fb`](https://github.com/pyreon/pyreon/commit/f1e46fb08da6a0fdf03f1eab8abc95ad0643def1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `dangerouslySetInnerHTML` in the compiled template fast path. When an
  element carrying a reactive/forwarded `dangerouslySetInnerHTML` (e.g.
  `<div dangerouslySetInnerHTML={props.html} />`) was template-ized into a
  `_tpl()` (any multi-element static tree), the binding was emitted as a generic
  `el.setAttribute("dangerouslySetInnerHTML", value)` — stringifying the
  `{ __html }` object to `dangerouslysetinnerhtml="[object Object]"` and leaving
  the element EMPTY. SSR rendered the content correctly, so it "blinked" then
  vanished the instant the client rendered the template (visible on any SSG/SSR
  page with a Shiki code block, `@pyreon/zero-content` docs, etc.). Both the JS
  and Rust backends now mirror the runtime `applyStaticProp`:
  `el.innerHTML = value.__html`. (`class`/`style` were already special-cased; this
  extends the same fix to `dangerouslySetInnerHTML`.)

- [#1838](https://github.com/pyreon/pyreon/pull/1838) [`d2d3cb4`](https://github.com/pyreon/pyreon/commit/d2d3cb4a6f585a59333ef5c28c1ba4eefa10e4ea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `emitValidator` crashing on nested arrays — under `pyreon({ compileValidators: true })` this silently false-rejected every input.

  A schema with two `array` nodes on one root-to-leaf path (`s.array(s.array(...))`, `s.object({ rows: s.array(s.array(...)) })`, etc.) emitted colliding loop variables: every array level used `__i`/`__e`, so the inner `const __e = __e[__i]` self-referenced the outer `__e` in the inner block scope → `ReferenceError: Cannot access '__e' before initialization` (TDZ) thrown for **every** input. Under the vite-plugin's compiled-verdict wiring the throw is swallowed by the verdict try/catch, so `Schema.is(validInput)` returned `false` while `Schema.parse(validInput).ok` returned `true` — a silent, total false-reject.

  Fix: thread an enclosing-array `depth` through `emitNode` so each nesting level names its loop vars `__i<depth>` / `__e<depth>`. Sibling arrays at the same depth keep the same name (they live in separate `for` block scopes — correct); only nested arrays now get distinct names. Locked by new nested-array cases in the emit⟷runtime equivalence corpus.

- [#1642](https://github.com/pyreon/pyreon/pull/1642) [`544c425`](https://github.com/pyreon/pyreon/commit/544c425b6bcf95f772ea04a5e740fb27fa6938d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh + Toaster lint annotation

  - **`@pyreon/toast`**: annotated the Toaster's `aria-live` region with a rule
    suppression + rationale for oxlint 1.70's new
    `jsx-a11y/no-noninteractive-element-interactions` rule. The labeled live
    region is the accessibility mechanism (toasts are announced + dismissable);
    pause-on-hover is an intentional mouse-only enhancement on top of it, not a
    clickable control. No behavior change.
  - **`@pyreon/compiler` / `@pyreon/lint`**: bump the `oxc-parser` (+ `oxc-transform`)
    runtime dependency range to `^0.137.0` (was `^0.133.0`). No API change in the
    affected surface — the full compiler (1603) + lint (993) test suites pass.

  Dev-tooling was also refreshed to latest in-range (vitest 4.1.9, playwright
  1.61, esbuild 0.28.1, oxlint 1.70, oxfmt 0.55, happy-dom, etc.) — not
  consumer-affecting.

- [#1648](https://github.com/pyreon/pyreon/pull/1648) [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three allocation fast paths in the template/mount hot paths (per-instance closure & array reductions)

  - **`@pyreon/compiler`** — a single-binding template returns its disposer
    directly (`return __d0`) instead of a per-instance wrapper closure
    (`return () => { __d0() }`). For the dominant `<For>`-row shape (a sole
    reactive-text child): ~97 B/row → ~948 KB + 10,000 fewer closure allocations
    on a 10k-row list. Both JS + Rust backends, byte-identical.
  - **`@pyreon/runtime-dom`** — `_rsCollapseH` uses an inline-first handler-disposer
    slot (no array for the common 0/1-handler collapsed shape): ~57 B/row +
    10,000 fewer array allocations on a 10k single-handler-collapse list.
  - **`@pyreon/runtime-dom`** — `mountChildren`'s 3+-child path collects only real
    (non-`noop`) cleanups inline-first instead of `children.map(...)`: no array /
    wrapper closure for child sets yielding ≤1 real cleanup. ~169 B/call → ~1.6 MB
    on 10k mixed 3-child elements (the `h()`/component path).

  All behaviour-identical (proven by the existing compiler + runtime-dom suites)
  with added bisect-verified regression tests. A fourth candidate (reusing the
  batch flush's per-pass `_visitedThisPass` Set) was implemented, measured as a
  wash (`Set.clear()` is marginally slower than `new Set()` in V8; the GC benefit
  was unmeasurable), and reverted.

- [#1779](https://github.com/pyreon/pyreon/pull/1779) [`a8a8b41`](https://github.com/pyreon/pyreon/commit/a8a8b41ae001883710cd6cd4e4c367987dd6312d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `emitValidator` correctness fixes surfaced by the new cross-runtime equivalence gate (a corpus test in `@pyreon/validate` that builds each schema both as the real runtime `s` and via `analyzeValidate`→`emitValidator`, then asserts the accept/reject verdict matches for every input): the emitted `email` check now uses `@pyreon/validate`'s strict standard `EMAIL_RE` (2+ char TLD, no leading/consecutive dots) instead of a loose `^…@…\.…$`, and the `.nonEmpty()` string check is recognized under its real camelCase method name (was `nonempty`). Email/url/uuid regexes are now emitted from verbatim `RegExp` literals via `re.source`/`re.flags` so they can't drift from the runtime in transcription.

## 0.34.0

### Patch Changes

- [#1592](https://github.com/pyreon/pyreon/pull/1592) [`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix reactive `class` and `style` bindings in the compiled template fast path.

  The template setter assigned the raw value to `className` / `style.cssText`, so several documented forms were silently broken — only correct through the slower `h()`/`applyProp` path:

  - `class={['a', cond() && 'b']}` rendered `class="a,b"` (comma-joined) instead of `"a b"` — the array was never passed through `cx()`.
  - `class={{ active: a() }}` rendered `class="[object Object]"`.
  - `style={() => ({ color: theme() })}` (the form the docs use) emitted `style.cssText = <object>` → `"[object Object]"` → **no inline styles at all**.
  - `style={{ color: theme() }}` applied once via a one-shot `Object.assign` and never updated on signal change; object styles also skipped number→px and stale-key removal.

  The compiled paths now match the runtime `applyProp` value-normalization exactly:

  - **class** → `typeof v === "string" ? v : _cx(v)` (string passthrough; array/object → `cx`). The injected `cx` import is aliased (`import { cx as _cx }`) so it can't collide with a hand-written component that already imports the public `cx`.
  - **style** → delegates to a new `_setStyle` runtime helper (`@pyreon/runtime-dom`, = `applyStyleProp`): string → `cssText`; object → per-property `setProperty` with kebab-casing, number→px, and stale-key removal; dynamic bindings wrapped in a reactive `_bind`.

  Fixed byte-identically in both backends (JS + Rust native; locked by the cross-backend equivalence suite) and verified end-to-end with runtime DOM mount specs + a real docs-site build. String class/style emit is behaviourally unchanged. Bisect-verified.

- [#1606](https://github.com/pyreon/pyreon/pull/1606) [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Rust native backend now implements the DYNAMIC-prop rocketstyle-collapse
  variants (`__rsCollapseDyn` + the handler-combined `__rsCollapseDynH`) —
  byte-for-byte identical to the JS backend. PR 3/N of pairing collapse to Rust
  (builds on the full + on\*-handler-partial foundations).

  `detect_dynamic_collapsible_shape` composes TWO relaxations onto the full bail
  catalogue: an `on[A-Z]…` handler is peeled, AND exactly ONE prop whose value is
  a ternary of two string literals (`state={cond ? 'a' : 'b'}`) is captured as a
  DynamicCollapsibleProp. Two+ ternaries bail (2^N axis blow-up is a separable
  scope); zero ternaries defer to the other detectors. The emit expands the ternary
  into truthy + falsy resolver lookups, requires matching templateHtml (one `_tpl`
  reused across both values), builds the stride-2 value-major class array
  `[v0_light, v0_dark, v1_light, v1_dark]`, and emits `__rsCollapseDyn(html,
  classes, () => (cond) ? 0 : 1, () => __pyrMode() === "dark")` — or the
  handler-combined `__rsCollapseDynH(…, handlerObj)`. Unions BOTH values' rule
  bundles (dedup by ruleKey). The dynamic paths set ONLY their own import flag
  (not needs_collapse), so the preamble gate widened to
  `needs_collapse || needs_collapse_dyn || needs_collapse_dyn_h` (matching JS).

  The JS force-route still routes collapse to JS until all variants land
  (element-child remains, then the force-route removal + vite-plugin native
  wiring). Verified: 11 cross-backend equivalence fixtures (no-handler / +handler /
  +extra-prop / brace-wrapped / complex-cond / multi-handler / half-resolved bail /
  template-mismatch bail / two-ternaries bail / non-literal-branch bail / rule
  dedup), all JS≡Rust; full compiler suite 1553/1553. Bisect-verified: disabling
  the dynamic fallthrough diverges 7 fixtures; restored → 324/324.

- [#1606](https://github.com/pyreon/pyreon/pull/1606) [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Rust native backend now implements the ELEMENT-CHILD rocketstyle-collapse
  variant — byte-for-byte identical to the JS backend. PR 4/N of pairing collapse
  to Rust; this completes the compiler-side port of ALL four collapse variants
  (full / on\*-handler-partial / dynamic-prop / element-child).

  Element-child reuses the UNCHANGED `__rsCollapse` emit (NO new runtime helper):
  the resolver SSR-renders the REAL component WITH its child subtree and bakes the
  full output HTML, so the cloned `_tpl` template already contains the children.
  What's new in the compiler is the detection + keying:

  - detect_static_element_child: a recursively-static DOM-child validator —
    lowercase tag, string-literal attrs only (no spread/boolean/{expr}/on\*), and
    children that are static text or recursively-static elements.
  - collect_static_children: text normalized via the SHARED clean_jsx_text (so a
    resolver reconstruction renders byte-identically); expression/fragment/spread
    children bail.
  - serialize_static_children: deterministic C0-delimited serialization (mirror of
    the JS serializer; delimiters built from byte values so the SOURCE carries no
    raw control byte and no \u escape). Fed to the collapse key as childrenText so
    distinct subtrees get distinct keys (never colliding with a text-only key).
  - detect_element_child_collapsible_shape requires ≥1 element child (text-only is
    the FULL-collapse shape); try_element_child_collapse emits the keyed \_\_rsCollapse.
  - Orchestrator fall-through is now full → partial → dynamic → element-child.

  The JS force-route still routes collapse to JS — the remaining work is the
  force-route removal + the vite-plugin native config wiring (the live-enabling PR).
  Verified: 11 cross-backend equivalence fixtures (single / mixed-text+element /
  recursive-nesting / multi-prop / brace-wrapped / text-only→full / component-child
  bail / handler-child bail / expr-child bail / unresolved / dynamic-root bail), all
  JS≡Rust; full compiler suite 1564/1564. Bisect-verified: disabling the
  element-child fallthrough diverges 5 fixtures; restored → 335/335.

- [#1606](https://github.com/pyreon/pyreon/pull/1606) [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Rust native backend now implements the FULL rocketstyle-collapse emission
  (`__rsCollapse`) — byte-for-byte identical to the JS backend. This is the
  foundation of pairing the collapse feature (previously JS-path-only) to Rust.

  Adds the resolved-collapse config across the napi boundary (a new optional 6th
  `transform_jsx` arg — `CollapseConfig` { candidates, sites, mode, … }; existing
  5-arg calls are unaffected), the FNV-1a collapse-key (UTF-16 code-unit hash,
  matching JS `charCodeAt`), the full-shape detector (string-literal props +
  text-only children), the `__rsCollapse` emit (with brace-wrap when the parent
  is JSX), and the imports + idempotent `injectRules` prologue.

  The JS `transformJSX` dispatcher still force-routes collapse to the JS backend
  (a file goes wholesale to one backend, so the route can only flip once ALL
  variants are ported); the remaining variants (partial `__rsCollapseH`, dynamic
  `__rsCollapseDyn`/`DynH`, element-child) + the force-route removal + the
  vite-plugin native wiring are follow-on PRs.

  Verified: a Rust FNV-key unit test against the JS oracle, + 8 cross-backend
  equivalence fixtures (top-level / fragment-child brace-wrap / multi-prop /
  unresolved / non-candidate / dynamic-prop bail / ruleKey dedup / JSON-escape),
  all JS≡Rust. Full compiler suite 1523/1523. Bisect-verified (disabling the
  collapse hook diverges 5 fixtures; restored → green).

- [#1606](https://github.com/pyreon/pyreon/pull/1606) [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rocketstyle-collapse now RUNS on the Rust backend in production (PR 5/N — the
  live-enabling step that completes the port). The JS `transformJSX` dispatcher no
  longer force-routes collapse builds to the JS path; it lowers the
  `collapseRocketstyle` config from its `Set`/`Map` shape to the napi array/Record
  shape (`toNativeCollapse`) and threads it as `transformJsx`'s 6th arg. The native
  backend implements all four collapse variants byte-identically (locked by the
  cross-backend equivalence suite), so a collapse build now gets the native
  backend's 3.7-8.x× transform speed instead of falling back to JS.

  Output is unchanged (the feature is opt-in via `pyreon({ collapse: true })` and
  the emit is byte-for-byte identical across backends) — only the backend that
  produces it changes. The JS path remains the graceful fallback when the native
  binary is unavailable (it still reads the `Set`/`Map` config directly).

  Verified: full compiler suite 1571/1571; the `verify-modes ui-showcase × spa`
  collapse cell (real `vite build`, `pyreon({ collapse: true })`) builds the
  rs-collapse / dyn / elem probes through the native backend and the
  collapse-exclusive fingerprints hold. Bisect-verified: feeding native empty
  `candidates` makes the cell fail with the raw (non-collapsed) Button mount,
  proving the native+config path is what drives the real-build collapse; restored
  → green.

- [#1606](https://github.com/pyreon/pyreon/pull/1606) [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Rust native backend now implements the on\*-handler PARTIAL rocketstyle-collapse
  variant (`__rsCollapseH`) — byte-for-byte identical to the JS backend. PR 2/N of
  pairing collapse to Rust (builds on the full-variant foundation).

  `detect_partial_collapsible_shape` is the EXACT full bail catalogue with ONE
  relaxation: an `on[A-Z]…` handler in a `{expr}` container is PEELED into the
  handler list (an event binding never changes the SSR-resolved styler class) while
  the literal-prop subset still feeds the UNCHANGED collapse key. The orchestrator
  falls through to the partial path only when the full shape is absent (a full shape
  with an unresolved key bails outright — it can never be a partial site). Emits
  `__rsCollapseH(html, light, dark, () => __pyrMode() === "dark", { "onClick":
  (<sliced expr>), … })`, brace-wrapped as a JSX child; each handler expression is
  re-emitted verbatim from its source span (paren-wrapped). Sets both
  needs_collapse + needs_collapse_h (matching JS — a partial-only module imports
  both helpers; the unused one tree-shakes out).

  The JS force-route still routes collapse to JS until all variants land (dynamic +
  element-child remain). Verified: 8 cross-backend equivalence fixtures
  (top-level / brace-wrapped / multi-handler+multi-prop / comma-sequence body /
  handler-only / unresolved / non-handler-{expr} bail / zero-handlers→full), all
  JS≡Rust; full compiler suite 1542/1542. Bisect-verified: disabling the partial
  fallthrough diverges 5 fixtures; restored → 313/313.

- [#1600](https://github.com/pyreon/pyreon/pull/1600) [`ec41abf`](https://github.com/pyreon/pyreon/commit/ec41abf8c6aaf8dbf442fb6c8e194ab607238e77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Element-conditional children now keep the `_tpl` cloneNode fast path.

  A DOM element wrapping an inline element-conditional —
  `<div class="card">{() => open() ? <Panel/> : <Empty/>}</div>`,
  `<section>{n() > 0 && <List/>}</section>`, or a `.map(x => <li/>)` child —
  previously bailed the whole wrapper to the jsx runtime (`h()`/`jsx()`).

  The compiler now templatizes the wrapper (`_tpl("<div class=\"card\"><!></div>", …)`)
  and routes the conditional child through `_mountSlot` + a `<!>` placeholder —
  the same path `.map`-returning children and element-valued-`const` children
  already take. The conditional child's own reactive boundary (`mountReactive`)
  is unchanged, so behaviour is identical; only the wrapper gains the cloneNode
  fast path. Inner JSX inside the conditional stays raw (compiled downstream by
  esbuild to `h()`), consistent with how all expression-nested JSX is handled.

  A DIRECT static JSX child (`<div>{<span/>}</div>`) is unaffected — it keeps its
  static-hoist path. Fixed byte-identically in both backends (JS + Rust native;
  locked by the cross-backend equivalence suite), with end-to-end runtime specs
  (reactive swap + disposal) in `@pyreon/runtime-dom`.

- [#1604](https://github.com/pyreon/pyreon/pull/1604) [`10bdb4a`](https://github.com/pyreon/pyreon/commit/10bdb4a449151a70ae2d1ffc1bf4a30f303c5bf0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a cross-backend escaping divergence: the Rust native backend left a bare
  numeric "entity" like `&123;` (digits with no `#`) unescaped in static text,
  while the JS backend correctly escaped the `&` to `&amp;` (per the HTML
  char-ref grammar — `&123;` is not a valid reference). The two backends now
  agree: `escape_html_text` recognizes a valid char-ref only as `#<dec>`,
  `#x<hex>`, or `<letter><word*>` — matching the JS `escapeHtmlText` regex
  exactly. Locked by 11 new cross-backend equivalence fixtures covering the
  entity edge cases; bisect-verified (the fixtures diverge on the pre-fix Rust).

- [#1619](https://github.com/pyreon/pyreon/pull/1619) [`9335e1f`](https://github.com/pyreon/pyreon/commit/9335e1fe75df850ffa6434d3a8f956c4c3e46646) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a JS↔Rust compiler parity gap: a prop-derived const read inside an inline
  event-handler / accessor function body was captured (stale) on the Rust native
  backend instead of inlined to the live prop source.

  `const a = props.x; <button onClick={() => send(a)}>` emitted `send(a)` on the
  native path (a captured at component setup — STALE) instead of `send((props.x))`
  (re-reads the live prop on each invocation). Because the dispatcher prefers the
  native backend, production apps shipped the stale-capture form — a real
  reactivity bug against the documented "const-from-props in JSX is reactive"
  contract. The JS backend already inlined correctly.

  Root cause: `accesses_props` returned `false` for ANY arrow/function, so the
  `slice_expr` gate never ran the inliner on a handler binding. The inliner
  (`collect_prop_derived_idents`) already matched JS once it ran. Added a
  gate-only `fn_body_accesses_props` that descends ONE level into a
  binding-function's body, mirroring JS `accessesProps`'s child-skip asymmetry:
  the body is descended, but NESTED functions stay skipped — so a function
  appearing as a CHILD (`foo(() => send(a))`) stays raw, exactly as JS. The
  `Arrow|Function => false` arm of `accesses_props` is unchanged.

  Bisect-verified (neutralizing the gate addition fails exactly the 4 "should
  inline" fixtures while the 5 "stays raw" fixtures keep passing; restored → all
  pass). Full compiler suite 1588/1588, 3 differential sweeps (108 shapes)
  0 divergences, typecheck clean, no cargo warnings.

  KNOWN remaining (documented, not a regression — both pre-date this change): a
  prop-derived const referenced inside a SEPARATELY-DECLARED named handler
  (`const f = () => send(a); onClick={f}`) or called via a local function in a JSX
  expression (`const f = () => i; {f()}`) still captures on the native path. JS
  inlines these by registering the function-valued const as prop-derived and
  either inlining its value at the binding (`{f}`) or rewriting its declaration
  (`{f()}`) — a coupled, larger feature (function-const registration with shadow
  filtering + a component-body statement-rewriting pass the native backend does
  not yet have). Scoped as a follow-up; the common inline-handler form ships here.

- [#1622](https://github.com/pyreon/pyreon/pull/1622) [`3ad3247`](https://github.com/pyreon/pyreon/commit/3ad32475b881b19792c010872fc31024b71b7acb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the two remaining JS↔Rust compiler parity gaps for prop-derived consts
  read inside SEPARATELY-DECLARED functions on the Rust native backend (the
  inline-handler form was fixed separately). The native backend captured (stale)
  where the JS backend inlined to the live prop source — and since the dispatcher
  prefers native, production apps shipped the stale form, a reactivity bug against
  the documented "const-from-props in JSX is reactive" contract.

  1. **Named handler / accessor reference** — `const f = () => send(a); onClick={f}`
     emitted `__ev_click = f` (closing over the stale captured `a`) instead of
     inlining `(() => send((props.x)))`. Root cause: `references_prop_derived` /
     `reads_from_props` had `_ => false` arms for arrow/function inits, so a
     function-valued const whose body read a prop-derived var (or props directly)
     never registered as prop-derived. Fix: a generic membership-only body walk
     (`fn_body_any_expr` + `stmt_any_expr`) in both registration helpers — matching
     JS, which descends into function bodies via `forEachChildFast` with NO shadow
     filter and NO nested-function skip (the precise shadow-aware substitution is
     the inliner's job).

  2. **Local function called in a JSX expression** — `const f = () => i; {f()}`
     emitted `_bindText(f, node)` (binding the stale `f`) instead of
     `_bindText((() => (props.start)), node)`. The `{f()}` nullary-call fast path
     (`try_direct_signal_ref`) raw-sliced the callee to avoid auto-calling signals;
     for a prop-derived `f` it now resolves the callee via `slice_expr` (inlines the
     value, no auto-call since `f` is not a signal).

  Edges verified byte-identical: a function reading props directly
  (`const f = () => props.x`) registers + inlines; a function locally shadowing a
  prop-derived name is over-registered exactly like JS (the inliner then leaves the
  shadowed name alone); a function reading neither stays a raw `f` reference.

  Verification: bisect-verified (neutralizing the registration + nullary-call
  changes fails exactly the 7 "should inline" fixtures while the "stays raw" fixture
  keeps passing; restored → all pass). Full compiler suite 1596/1596; a 370-check
  differential audit across ~18 syntactic categories × CSR + SSR + reactivity-lens
  span parity, plus 108 differential-sweep shapes — 0 divergences of any kind.
  typecheck clean, no cargo warnings. With this, there are NO known remaining
  JS↔Rust prop-derived parity gaps.

- [#1616](https://github.com/pyreon/pyreon/pull/1616) [`a9788cd`](https://github.com/pyreon/pyreon/commit/a9788cdfbebee4ea7468356c3fcea31a6857f11b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix three JS↔Rust compiler parity gaps in the Rust native backend's
  prop-derived / component-body handling (all surfaced by differential testing,
  each bisect-verified + locked with cross-backend equivalence fixtures):

  1. **Transitive prop-derived inlining** in arrow / function-expression
     components. `const a = props.x; const b = a + 1; return <div>{b}</div>` emitted
     `(a + 1)` on the native path (a captured, reactivity LOST) instead of
     `((props.x) + 1)`. Root cause: `find_init_expression_by_span` never descended
     into the component's arrow/function-expression body, so the recursive resolver
     fell back to raw source. Added `find_init_in_expression` descent.
     (Function-DECLARATION components masked it — their body was already descended.)

  2. **Function-EXPRESSION components** (`const C = function (props) { … }`) had
     their props baked STATIC (the walk arm deliberately skipped props registration)
     — now registered reactive like arrow + function-declaration components.

  3. **Default-exported arrow components** (`export default (props) => { … }`) hit
     the same transitive gap — the `ExportDefaultDeclaration` span-lookup arm only
     descended into `FunctionDeclaration`; now descends into a default-exported
     arrow/function expression too.

  Output is now byte-identical to the JS backend across all component-definition
  shapes (const-arrow, export-const-arrow, function-expression, function-declaration,
  export-default-arrow, export-default-function). Verified by new cross-backend
  fixtures + ~110 differential-sweep shapes (0 divergences) + full compiler suite
  1579/1579.

## 0.33.0

## 0.32.0

### Minor Changes

- [#1388](https://github.com/pyreon/pyreon/pull/1388) [`04525e1`](https://github.com/pyreon/pyreon/commit/04525e1dfc92ff4d7182818c3e9ddaddd8648cbc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor --check-content` audit — defensive gate for `@pyreon/zero-content`-shaped apps. Mirrors the existing `--check-islands` / `--check-ssg` audits: project-wide cross-file detectors with file:line:column pointers and actionable fix messages, surfaced through the unified doctor pipeline.

  Three detector codes ship:

  - **`missing-frontmatter-title`** (error) — a `.md` file under a `pages` collection has no `title:` field in its YAML frontmatter. Every documented collection schema requires it for sidebar / SEO / route naming. The content() plugin catches this at build time; the audit catches it at edit time so authors don't ship a silently broken page.
  - **`broken-internal-link`** (error) — a markdown `[text](/path)` link where `/path` matches a collection's URL pattern but no entry with that slug exists. Users hit 404 at runtime; the audit catches it before commit so the link can be fixed alongside the referenced page's rename / removal.
  - **`orphaned-md-file`** (warning) — a `.md` file under `src/content/` (or `content/`) that isn't under any declared collection's `path`. The runtime ignores it silently; the user thinks the page is published but the build skips it. Severity is `warning` because it might be intentional WIP.

  Same pure-syntactic style as the existing `island-audit.ts` / `ssg-audit.ts` — TypeScript compiler API for parsing `content.config.{ts,mts,js,mjs}`, naive line-by-line walker for frontmatter + internal-link extraction. No type-check pass, no module resolution. False negatives acceptable; false positives must be rare.

  CLI:

  ```bash
  pyreon doctor --check-content          # legacy single-purpose flag (equivalent to --only content-audit)
  pyreon doctor --only content-audit     # canonical
  pyreon doctor                          # included in the default fast-gate set
  pyreon doctor --json                   # machine-readable
  pyreon doctor --gha                    # GitHub Actions annotations
  ```

  New exports from `@pyreon/compiler`: `auditContent`, `formatContentFindings`, `parseContentConfig`, `findContentConfigs`, `readFrontmatter`, `readTitleFromFrontmatter`, `deriveSlug`, `extractInternalLinks` (+ corresponding types `ContentAuditResult`, `ContentFinding`, `ContentFindingCode`, `ContentLocation`, `CollectionDecl`, `AuditContentOptions`).

  35 per-detector specs in `packages/core/compiler/src/tests/content-audit.test.ts` (bisect-verified: reverting the missing-title condition → 3 specs fail with `expect(codes).toContain('missing-frontmatter-title')`; restored → 35/35 pass).

### Patch Changes

- [#1540](https://github.com/pyreon/pyreon/pull/1540) [`edaea04`](https://github.com/pyreon/pyreon/commit/edaea04231fc33b585e785bda61e63c14663c045) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sole-dynamic-text-child templates bake a single-space text node INTO the template HTML and bind via `.firstChild`, instead of `document.createTextNode("") + appendChild` per template instantiation (per ROW under `<For>`). Within-tree paired benchmark (60 pooled samples/op, only the emit flipped): the create-1k gap vs Vanilla closes from +700µs to ZERO (Pyreon 9.30ms [9.20–9.40] = Vanilla 9.30ms), replace-all gap from +500µs to zero, append-1k→10k −1.2ms. Correct by construction: whitespace-only text survives innerHTML parsing in every element context (including table foster-parenting, which exempts whitespace-only runs), and every binding path writes the initial value synchronously at bind time, so the space never renders. Mixed-content keeps the comment+replaceChild shape (adjacent baked text runs would merge during parsing). Implemented byte-identically in both backends (JS + Rust native).

- [#1501](https://github.com/pyreon/pyreon/pull/1501) [`f6f54a2`](https://github.com/pyreon/pyreon/commit/f6f54a254e43f3b36a4c55581381ab582322990e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiler no longer emits a wasteful per-row `_bind()` renderEffect for static item-property reads inside `<For>`/`<Index>`/render-callback children. A render callback's first parameter (`<For>{(row) => …}</For>`) is a runtime ITEM the framework passes per row, NOT reactive component props — so a bare property read like `{String(row.id)}` is provably static (Pyreon reactivity is via signal CALLS, e.g. `row.label()`) and is now baked as a one-time `textContent =` assignment instead of a `_bind(() => …)` effect.

  Previously `maybeRegisterComponentProps` registered the callback's first param as reactive props (because the callback returns JSX), making every bare item-property read look reactive. For a 1,000–10,000-row list that meant 1,000–10,000 unnecessary `renderEffect` allocations + disposer closures, each retained until the row unmounts — a real per-row CPU + retained-heap cost. Signal-valued item reads (`row.label()`, `() => row.x`) and real components (`function Row(props) { return <td>{props.x}</td> }`) are unaffected and stay reactive.

  Fixed in both the JS and Rust (native) backends — byte-identical output, all cross-backend equivalence tests pass. Attribute-value render functions (`component={(p) => …}`) are NOT affected (they can be real inline components receiving props).

- [#1541](https://github.com/pyreon/pyreon/pull/1541) [`73436e7`](https://github.com/pyreon/pyreon/commit/73436e782319940abde41200299489a809de70d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two `pyreon doctor` audit detectors that produced false-positive ERRORS across the monorepo.

  - **`auditContent` (content-audit gate) — per-config link scoping.** When two `content.config.*` files in one repo each declare a collection with the same name (e.g. the main `docs/` site and an `examples/*` mini-app both declaring a `docs` collection at `/docs`), the slug set was keyed globally by collection name, so the second config's (smaller) set OVERWROTE the first's — flagging every valid internal link in the larger app as broken (125 false `broken-internal-link` errors). Each config's pages now validate against ITS OWN collections; a link to another app's prefix is left alone.
  - **`auditTestEnvironment` (audit-tests gate) — three mock-vnode false positives.** (1) `const vnode = (await Foo()) as T` (a real component's output) was miscounted as a mock-helper factory because the arrow heuristic matched any leading `(`; now it requires the `(…) =>` shape. (2) A `vnode()` mention inside a `//` or `/* */` comment was counted as a mock-helper call; the scanner now masks comments (and template-literal interiors) while preserving regular-string contents so import-path detection is unaffected. (3) `jsx()` / `jsxs()` (the automatic JSX runtime — the same vnode-producing machinery as `h()`) are now counted as real-runtime calls, so a test driving the real `jsx()` runtime is no longer misclassified as mock-only.

  No public API change; the audits simply stop misfiring. Net effect on `pyreon doctor`: 129 → 0 errors monorepo-wide.

- [#1549](https://github.com/pyreon/pyreon/pull/1549) [`bfb813b`](https://github.com/pyreon/pyreon/commit/bfb813ba5a883c791a8df22c46fa82cf370c6ebe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` correctness + accuracy fixes (deep audit follow-up).

  **Robustness** — a gate that throws no longer crashes the whole run. The orchestrator isolates each gate in a try/catch and records a `<gate>/gate-failed` ERROR finding instead of rejecting `Promise.all` and losing every other gate's findings + the score.

  **False positives** (the gates flagged correct code):

  - `pyreon-patterns` now **defers to the `lint` gate** for codes a configured lint rule fully owns (`process-dev-gate`, `raw-add-event-listener`, `query-options-as-function`) — eliminating double-reporting at a wrong hardcoded `'warning'` severity AND the FPs on framework code the lint rule exempts. The kept codes (e.g. `raw-remove-event-listener`, which the add-only lint rule can't catch) honor the project's `.pyreonlintrc.json` exemptPaths.
  - `ssg-audit`'s `dynamic-route-missing-get-static-paths` is now **scoped to `mode: 'ssg'` apps** (resolved from the nearest `vite.config`). SPA/SSR/ISR apps never prerender, so a missing `getStaticPaths` there was a false positive.

  **Scoring** — `audit-leak-classes` findings now route to the advisory `best-practices` category. They were `info` "to keep the grade honest", but `info` still costs 1pt each, so ~45 advisory findings tanked the architecture grade to F. Advisory = VISIBLE but excluded from the grade + `--ci`, which is what the gate's stated intent actually requires.

  **CLI** — `check-dedup` was rejected by `--only`/`--skip` (the CLI's `VALID_GATES` was a hand-kept duplicate that dropped it) even though it runs by default. `VALID_GATES` is now derived from the orchestrator's `[...FAST_GATES, ...SLOW_GATES]`, so it can never drift again; the help text derives its counts the same way.

  **GHA renderer** — annotation property values (`file=`, `title=`) now URL-encode `,` and `:` per the workflow-command spec (a comma in a path previously ended the property early).

  Bisect-verified per fix. Docs (CLAUDE.md, `docs/src/content/docs/cli.md`, orchestrator header) corrected: the gate count (13 total / 11 fast, not 10/8), the 3 gates missing from every table (`content-audit`, `check-dedup`, `audit-leak-classes`), the "single entry point for every gate" overclaim (doctor is the health-gate entry point, not a runner for CI-pipeline gates), `--check-content`, and the stale non-CI-exit claim (`pyreon doctor` is informational and always exits 0; `--ci` gates).

## 0.31.0

## 0.30.0

## 0.29.0

### Patch Changes

- [#1328](https://github.com/pyreon/pyreon/pull/1328) [`8524e24`](https://github.com/pyreon/pyreon/commit/8524e24651184d275d5bf7520d65caade2ef25b8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(compiler): add 20 real branch-coverage tests; branches 84.63% → 85.34% (clears MINIMUM_BRANCH_FLOOR=85)

  `branch-coverage-real.test.ts` covers uncov arms in 3 small-helper modules:

  - **reactivity-lens.ts** (68.75% → 81.25%): `analyzeReactivity({ knownSignals })` truthy/falsy arms; `formatReactivityLens` code-badge branch (footgun vs no-code finding); parse-failure catch path
  - **lpih.ts** (82.6% → 97.1%): `mergeFireDataIntoFindings` nullish rate1s + kind aggregation arms; `firesToCreationSiteFindings` same-line aggregation with lastFire flip + kind-undefined fallback; sort comparator column branch
  - **test-audit.ts** (85.54% → 95.18%): `formatTestAudit` risk-level / singular-vs-plural arms (1 literal vs 2 literals, etc.), `importsH`-no-calls path, `describeRisk` low arm via `minRisk: 'low'`

  Threshold lifted: branches 84 → 85 in `vitest.config.ts`. `BELOW_FLOOR_EXEMPTIONS` entry updated: `currentBranches: 84 → 85`. Compiler now clears `MINIMUM_BRANCH_FLOOR=85`; exemption persists for STATEMENTS only (92.65% vs floor 95).

  Bisect-verified: with new file removed, branches fall to 84.63%, gate fails with `Coverage for branches (84.63%) does not meet global threshold (85%)`. Restored → 85.34%, gate passes.

- [#1325](https://github.com/pyreon/pyreon/pull/1325) [`0ef3f45`](https://github.com/pyreon/pyreon/commit/0ef3f4591fdd7339a0dd597dabc27295eeb09669) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: islands work natively in @pyreon/zero (self-hydrating island())

  Declaring an island in a `@pyreon/zero` route was broken: the build crashed
  (duplicate-`@pyreon/server` singleton sentinel) and, even forced past it, the
  island never hydrated (the route error boundary caught a thrown async render).
  Root cause: zero's route is a **reactive child of RouterView**, so on the client
  the SSR route DOM is **discarded and re-mounted** (not hydrated in place). That
  defeats the islands model — an inline async `island()` render throws inside the
  host mount/hydrate (no Suspense boundary), and the one-shot `hydrateIslandsAuto`
  scan races the async lazy-route mount.

  `island()` now **self-hydrates on the client**: it renders only the
  `<pyreon-island>` marker, then `onMount` loads the chunk and mounts the
  component into the marker per the `data-hydrate` strategy (load/idle/visible/
  interaction/media), reusing the existing schedulers (`scheduleHydration` /
  `schedulePrefetch`, now exported from `@pyreon/server/client` and dynamically
  imported so they stay out of the SSR graph). The island owns its own hydration
  lifecycle, so it's robust whether the host hydrates the page (a static islands
  app) or re-mounts the route (`@pyreon/zero`). The server branch is unchanged
  (async `loader()` → marker + content for SSR/SEO/first-paint).

  `@pyreon/zero` re-exports `island` (+ `IslandOptions`/`IslandMeta`) from the
  client-safe `@pyreon/server/client`, so a zero app declares islands with
  `import { island } from '@pyreon/zero'` — no `@pyreon/server` dependency, just
  `startClient({ routes })`, no manual `hydrateIslandsAuto`.

  Verified end-to-end in real Chromium (`e2e/zero-islands.spec.ts`: a
  `hydrate:'visible'` island hydrates with zero manual wiring and a click drives
  its signal — no sentinel, no `reading 'ref'` crash) with the 9 islands-showcase
  strategy specs (the static model) staying green.

  `@pyreon/compiler`: the `dead-island` islands-audit detector
  (`pyreon doctor --check-islands` / MCP `audit_islands`) no longer false-positives
  on islands declared in `src/routes/**` files. fs-router routes are auto-loaded
  entry points (the generated virtual route module `lazy()`-imports them), so no
  hand-written source imports the file — the heuristic now skips route files.

## 0.28.1

### Patch Changes

- [#1297](https://github.com/pyreon/pyreon/pull/1297) [`404d266`](https://github.com/pyreon/pyreon/commit/404d266a33fd272897e70c59e6baad7f31ccab44) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler): emit firstChild/nextSibling walks instead of children[N] for dynamic-element resolution

  Compiled templates resolved each dynamic element via the live HTMLCollection /
  NodeList indexed getter (`__root.children[N]` / `__root.childNodes[N]`). That
  getter is measurably slower than direct pointer reads. The codegen now emits a
  `firstElementChild`/`nextElementSibling` walk for `children[N]` and a
  `firstChild`/`nextSibling` walk for `childNodes[N]` (the element-vs-node sibling
  forms match each collection's text-node semantics exactly), matching SolidJS's
  codegen for the same reason. Falls back to the indexed form past 8 hops, where
  the chained reads outweigh the getter overhead.

  Measured (real Chromium, drift-controlled, real `_tpl` + `_bindText` + signal
  mounts): **~3.8% faster create** for rows resolving two dynamic cells, ~2% for a
  single-cell row — pure compile-time, zero runtime cost, semantically identical
  output. Both compiler backends (JS + Rust napi) emit byte-for-byte identical
  code; all 1429 compiler tests pass including the 180 native-equivalence checks.

- [#1279](https://github.com/pyreon/pyreon/pull/1279) [`e97b8d7`](https://github.com/pyreon/pyreon/commit/e97b8d7a63a3f368c6a1e49a71eb22114b202f81) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Coverage floor: raise `MINIMUM_FLOOR` 94 → 95 (statements) in `scripts/check-coverage.ts`. Every published `@pyreon/*` package now configures `statements ≥ 95` except two documented exemptions: `@pyreon/compiler` (jsx.ts ~3000-line file, long-tail edge-case branches; multi-PR effort) and `@pyreon/styler` (94.83% — 0.17pp gap from styled.tsx WeakMap fallback + SSR hydration paths needing targeted DOM-replay tests). Compiler `vitest.config.ts` now declares `statements: 92` explicitly (matches actual 92.38%). The `MINIMUM_BRANCH_FLOOR` stays at 85% for now — universal 95% branch coverage is multi-week per-package work tracked separately.

- [#1212](https://github.com/pyreon/pyreon/pull/1212) [`fccddae`](https://github.com/pyreon/pyreon/commit/fccddae860e3126640dbcbd6d5a0ef22ac419f48) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): allow `data:image/*` URIs on image-source attributes (unblock `<Image>` placeholders)

  The `setStaticProp` URL guard blocked **every** `data:` URI on URL-bearing
  attributes (`src`, `poster`, …) to stop `javascript:`/`data:text/html`
  injection. But that also rejected `data:image/*` placeholders — silently
  disabling `<Image>`/`<OptimizedImage>`'s blur-up and color placeholders, which
  is the framework's **own** `imagePlugin` output (`data:image/webp;base64,…` for
  blur, `data:image/svg+xml,…` for color). Dev mode logged a `[Pyreon] Blocked
  unsafe URL` warning on every render; production silently dropped the attribute
  so the placeholder never reached the DOM.

  The guard is now context-aware. A `data:image/<type>` URI is allowed only on an
  image-source attribute (`src`/`srcset`/`poster`) of an image-context element
  (`<img>`/`<source>`/`<video>`), where the browser treats it as a static,
  non-executing image. Raster types (png/jpeg/webp/avif/…) always pass; SVG is
  allowed only when it carries no `<script>` or `on*=` handlers (decoded for both
  base64 and url-encoded payloads). Everything else stays blocked — `javascript:`
  everywhere, `data:text/html` on `<iframe>`/`<object>`/`<embed>`, and `data:` on
  navigable elements like `<a href>`/`<form action>`.

  The same allowance applies to the HTML-sanitizer path (`dangerouslySetInnerHTML`),
  so a legitimate `<img src="data:image/png;base64,…">` in sanitized HTML also
  survives.

  `@pyreon/compiler` gains a matching `ERROR_PATTERNS` entry so `pyreon doctor
  diagnose` / the MCP `diagnose` tool explains the `[Pyreon] Blocked unsafe URL`
  warning and which `data:` URIs are allowed where.

## 0.28.0

## 0.27.1

## 0.27.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Minor Changes

- [#1067](https://github.com/pyreon/pyreon/pull/1067) [`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler+runtime-dom): widen `_bindText`/`_bindDirect` fast path to non-computed MemberExpression callees

  `tryDirectSignalRef` previously accepted ONLY bare-identifier callees (`count()`). The canonical For-row idiom `{() => row.label()}` — exactly what the hand-tuned `examples/benchmark/src/impl/pyreon-tpl.ts` reference template uses — bailed to the full `_bind` chain (~6 allocs: deps array, dispose closure, snapshotCapture, scope.add) instead of the `_bindText` fast path (1 dispose).

  Now widened to non-computed MemberExpression chains (`row.label()`, `data.user.name()`) where the root identifier is NOT a tracked active signal (which would suggest `count.peek()` — intentionally untracked, would defeat the binding). Computed access (`row[key]()`) and chained calls (`count().toLocaleString()`) still bail to `_bind`.

  To keep correctness, `_bindText` and `_bindDirect` gain an optional 3rd `caller?` arg. The compiler emits it for MemberExpression callees: `_bindText(row.label, t, () => row.label())`. The runtime's slow path uses it instead of bare `source()` — preserves `this` if source turns out to be a method (not a signal). Fast path ignores the caller (no perf cost). The 2-arg form remains valid for Identifier callees (backward compatible).

  Both JS and Rust compiler backends implement the widening byte-identically (verified by cross-backend equivalence tests).

  Bisect-verified: revert widening → 4 new compiler tests fail (`_bindText(row.label,` not in `_bind`-only output); restore → 4 pass. Bench:fair shows `replace all` 0.96× and `create 10k` 0.98× directionally, within between-run noise band (untouched Solid moved 0.85–1.02× in the same comparison); no regressions across 165 e2e tests.

- [#1071](https://github.com/pyreon/pyreon/pull/1071) [`76ef68e`](https://github.com/pyreon/pyreon/commit/76ef68efa4daea765ca3eb512be71cc1f7db483c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(compiler): classify `String`/`Number`/`Boolean` as pure coercions — `{String(row.id)}` routes to static `textContent` (no `_bind`)

  The compiler conservatively treated every `CallExpression` as dynamic unless ALL args were literals (`isPureStaticCall`). The canonical For-row idiom `{String(row.id)}` — exactly what `examples/benchmark/src/impl/pyreon-tpl.ts` (the hand-tuned reference) uses — failed the literal-arg test (`row.id` isn't a literal) so emitted the full `_bind` chain per row (`createTextNode` + `appendChild` + `_bind(() => { textNode.data = String(row.id) })`).

  `String`, `Number`, `Boolean` are referentially-transparent globals: their result depends ONLY on the argument. Now classified as pure coercions — the OUTER call no longer triggers an early dynamic-return, and the existing recurse-into-children logic determines dynamism from the args:

  - `String(row.id)` — captured row ref, NOT dynamic → routes to `emitStaticTextChild` (`textContent = String(row.id)` once at row mount)
  - `String(count())` — signal call in arg, IS dynamic → preserves `_bind` reactivity
  - `String(props.x)` — props access in arg, IS dynamic → preserves `_bind` reactivity
  - Spread (`String(...args)`) bails

  Both JS and Rust backends implement byte-identically. Matches the static emit pattern the hand-tuned bench template uses.

  Bisect-verified: revert → 3 "fires" tests fail (`textContent = String(row.id)` not in `_bind`-only output); restore → pass. `bench:fair`: Pyreon `create 1k` 0.97× directionally; other cells within noise band. 1421/1421 compiler tests + 150 e2e green.

### Patch Changes

- [#991](https://github.com/pyreon/pyreon/pull/991) [`ecceb71`](https://github.com/pyreon/pyreon/commit/ecceb710dc442a93818b7d60f38155a9f8cd71b9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - P0 element-child collapse — PR 1 (detector + serializer + measurement).

  Adds `detectStaticElementChild` / `collectStaticChildren` /
  `serializeStaticChildren` + the `StaticChildNode` type to
  `@pyreon/compiler`. These recognise the SAFE subset of element-child
  rocketstyle call sites — children whose ENTIRE subtree is provably
  static (DOM tag, string-literal props, no `on*` handlers, static
  text/element children all the way down) — so a later PR's SSR resolver
  can bake the whole subtree into the existing `_rsCollapse` template with
  nothing reactive lost.

  **Measurement-only — additive, not yet wired into the emit path.** The
  collapse emit (`tryRocketstyleCollapse`), runtime (`_rsCollapse`), and
  plugin scanner are byte-unchanged; all 1378 prior compiler tests pass.
  The detectors feed `collapse-bail-census.test.ts`, which now reports the
  go/no-go number for the resolver investment:

  ```
  element-child STATIC-ADDRESSABLE: 16 (2.8% of all sites)
  ```

  Of the 52 element-child bail sites in the real corpus (ui-showcase +
  app-showcase + fundamentals-playground), only 16 are recursively static
  — the rest wrap components or carry reactivity and correctly bail.
  Element-child collapse would lift coverage 83.2% → ~86.0%. PR 2 (the
  resolver structured-children channel) is gated on this number being
  worth the investment.

  Bisect-verified: stubbing `detectStaticElementChild` to return null
  drops the census static-addressable count to 0 (assertion fails) and
  fails the 20-spec detector suite; restored → all green.

- [#998](https://github.com/pyreon/pyreon/pull/998) [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - P0 element-child collapse — PR 2 (resolver wiring + emit).

  Wires PR 1's recursively-static element-child detector into the collapse
  pipeline so a `<Progress state="primary" size="medium"><div style="…" /></Progress>`
  shape now actually collapses. **No new runtime helper** — unlike partial
  (`_rsCollapseH`) and dynamic (`_rsCollapseDyn`), the resolver SSR-renders
  the REAL component WITH its child subtree and bakes the full output HTML,
  so the emit is the UNCHANGED `__rsCollapse(...)` and the cloned template
  already contains the children.

  - **Compiler** (`@pyreon/compiler`): `detectElementChildCollapsibleShape`
    (literal root props + recursively-static element children → `{ props,
    childTree, childrenKey }`); `scanCollapsibleSites` emits ONE
    `CollapsibleSite` per element-child site carrying `childTree` +
    `childrenText = serializeStaticChildren(childTree)`;
    `tryRocketstyleCollapse` falls through to `tryElementChildCollapse`
    (key match → unchanged `__rsCollapse`). `StaticChild` / `StaticChildNode`
    re-exported from the package entry for the resolver.
  - **Resolver** (`@pyreon/vite-plugin`): `ResolveInput.childTree` channel +
    `buildChildVNodes(tree, h)` rebuilds the real child VNodes via `h()` so
    the SSR render bakes the full subtree HTML (byte-faithful — the tree was
    normalized with the compiler's own `cleanJsxText`). Cache key includes
    the child tree.

  The element-child site expands to ONE resolution (no per-value fan-out,
  unlike dynamic's two), so the census trustworthiness invariant becomes
  `collapsible + 2×dynamic-addressable + 1×element-child-static-addressable
  === scanner-count`. All 1414 compiler + 207 vite-plugin tests pass.

  Bisect-verified: removing the `|| tryElementChildCollapse` emit arm fails
  the 2 positive emit specs; stubbing the scan element-child branch fails
  the 2 site-emission scan specs; restored → all green.

- [#1019](https://github.com/pyreon/pyreon/pull/1019) [`f27477a`](https://github.com/pyreon/pyreon/commit/f27477a681fdc131ea2904940dabb5b8b0e6b9cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bump `oxc-parser` / `oxc-transform` from `^0.129.0` to `^0.133.0`. Both are
  runtime dependencies (the compiler's JS-fallback parse path + all 67 lint
  rules' AST). No AST-shape breakage: compiler suite (1414), lint suite (750),
  native-compiler (388), and the bundle-budgets import-walker (57 pkgs) all
  pass unchanged on 0.133.

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

## 0.25.0

### Minor Changes

- [#898](https://github.com/pyreon/pyreon/pull/898) [`32ca446`](https://github.com/pyreon/pyreon/commit/32ca44676723f196cf7cde48f78d49c67a8d34d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler` auto-promotes `selector(key) ? a : b` ternaries in className/attr bindings to the effect-free `selector.subscribe(key, m => ...)` fast path.

  ## What

  ```tsx
  // Author writes the canonical idiomatic shape:
  const isSelected = createSelector(selectedId)
  ;<For each={rows} by={(r) => r.id}>
    {(row) => <tr class={() => (isSelected(row.id) ? 'selected' : '')}>...</tr>}
  </For>
  ```

  Compiles to:

  ```js
  const __d0 = isSelected.subscribe(row.id, (m) => {
    __root.className = m ? 'selected' : ''
  })
  ```

  Instead of the previous (still-correct, slower):

  ```js
  const __d0 = _bind(() => {
    __root.className = isSelected(row.id) ? 'selected' : ''
  })
  ```

  ## Per-row alloc

  |                  | Old `_bind(() => …)`                                                                              | New `isSelected.subscribe(...)`       |
  | ---------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------- |
  | Allocations      | `deps[]` + `run` closure + `dispose` closure + `{dispose}` wrapper + `trackedFn` closure = **~5** | 1 Set.add + 1 dispose closure = **2** |
  | Effect machinery | full `renderEffect` setup                                                                         | none                                  |
  | Per-fire cost    | `withTracking` + selector lookup + Object.is + ternary                                            | direct call with pre-resolved boolean |

  The perf win from `@pyreon/reactivity` `0.13.0`'s `.subscribe` API now accrues to every existing app that writes the canonical `<For>` + `createSelector` pattern — no API change, no migration.

  ## Bail catalog (conservative — uncertain ⇒ no promotion)

  Falls back to the existing `_bind(...)` shape when:

  - The selector identifier is NOT a known `createSelector()` result (tracked at module scope; function-scope `const` declarations follow the same rules as `signal()` auto-call)
  - The selector call has 0 or 2+ arguments (not the standard shape)
  - The key expression contains a reactive read (would freeze the key at first mount)
  - Either branch contains a reactive read (the promoted updater only re-fires on selection change)
  - The expression is NOT a ternary (handled by the existing pipeline)

  Plain member access in the key (`row.id`, `item.deep.path.id`) is preserved literally — `row` is a stable `<For>` callback parameter, safe to use as a subscription key.

  ## Dual-backend parity

  Implemented byte-for-byte in BOTH the JS path (`packages/core/compiler/src/jsx.ts`) and the Rust native path (`packages/core/compiler/native/src/lib.rs`). 9 new cross-backend equivalence specs cover the promotion-positive shapes + the full bail catalog; production users on the Rust binary (3.7-8.9× faster compiler) get the win immediately.

  ## Test coverage
  - 12 JS-path specs in `selector-subscribe-promote.test.ts`: canonical shape, bare (no-arrow) form, dispose binding shape, every bail in the catalog, deep key expressions, setAttribute-style attrs (aria-current, data-\*).
  - 9 cross-backend equivalence specs in `native-equivalence.test.ts`: bisect-verified-with-restore (disabling the Rust emission branch fails 4 of 9 with the exact `_bind(...)` vs `.subscribe(...)` drift).
  - Real-corpus: `examples/benchmark/src/impl/pyreon.tsx`'s `class={() => isSelected(row.id) ? 'selected' : ''}` confirmed to auto-promote through both backends, byte-identical output.

  ## Backwards-compatible

  Pure compiler optimization. No runtime API change. Apps that don't use `createSelector` see no behavior change. Apps that DO use it see lower per-row allocation + the existing `selector.subscribe(...)` API surface (added in `@pyreon/reactivity` `0.13.0`) ships with full runtime semantics — promoted code is equivalent to the hand-written form.

- [#899](https://github.com/pyreon/pyreon/pull/899) [`9f19029`](https://github.com/pyreon/pyreon/commit/9f190298828b4204a617d30d5b7ae4fedd2b3eb1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler` extends the text-child binding fast paths with two additive auto-promotions:

  ## 1. Text-child selector ternary (companion to className path — PR [#898](https://github.com/pyreon/pyreon/issues/898))

  ```tsx
  // Author writes the canonical text-child shape:
  <td>{() => (isSelected(row.id) ? '✓' : '')}</td>
  ```

  Compiles to `isSelected.subscribe(row.id, (m) => { __t.data = (m ? '✓' : '') })` — the effect-free fast path. Identical bail catalog to the className auto-promotion (only fires when receiver is a known `createSelector()` result, exactly 1 argument, no reactive reads in key or branches).

  ## 2. Signal-method-call in text bindings

  ```tsx
  // Currency / percentage / case-formatting patterns:
  <span>{count().toFixed(2)}</span>
  <h2>{title().toUpperCase()}</h2>
  <code>{n().toString(16)}</code>
  ```

  Compile to `_bindDirect(count, (v) => { __t.data = v.toFixed(2) })` — skipping the `withTracking` setup + signal lookup per fire. Same structural shape as `_bindText` for bare signal reads, extended to common formatting patterns.

  The detector requires:

  - Receiver is a zero-arg call to a known signal (tracked via `signalVars`)
  - Method is in the pure-primitive safelist (Number / String / Boolean prototype methods proven side-effect-free: `toFixed`, `toExponential`, `toPrecision`, `toString`, `valueOf`, `toUpperCase`, `toLowerCase`, `trim*`, `slice`, `substring`, `substr`, `charAt`, `charCodeAt`, `codePointAt`, `padStart`, `padEnd`, `repeat`, `normalize`, `concat`, `startsWith`, `endsWith`, `includes`, `indexOf`, `lastIndexOf`, `at`)
  - Method args contain no reactive reads (would otherwise miss subscriptions)
  - Method callee is not computed (`sig()["toFixed"](2)` — too dynamic to prove safe)

  ## Per-binding alloc reduction

  |             | Old `_bind(() => …)`                       | New `.subscribe` / `_bindDirect`    |
  | ----------- | ------------------------------------------ | ----------------------------------- |
  | Allocations | full `renderEffect` machinery (~5)         | direct subscription (~2)            |
  | Per-fire    | `withTracking` + signal lookup + Object.is | direct call with pre-resolved value |

  Structural — measured at the runtime layer in [#897](https://github.com/pyreon/pyreon/issues/897); not visible at `bench:fair` scale (below ~500µs noise floor) but real.

  ## Dual-backend parity

  Both detectors implemented byte-for-byte in JS path (`packages/core/compiler/src/jsx.ts`) and Rust native (`packages/core/compiler/native/src/lib.rs`). 13 new cross-backend equivalence specs lock the parity.

  ## Test coverage
  - 12 JS-path specs in `text-child-selector-promote.test.ts` (canonical shape + bail catalog + deep keys)
  - 16 JS-path specs in `signal-method-promote.test.ts` (Number/String/Boolean methods + bail catalog + integration with other detectors)
  - 13 cross-backend equivalence specs in `native-equivalence.test.ts` (4 selector + 9 method-call)
  - Bisect-verified-with-restore at THREE layers (Rust selector branch, Rust method-call branch, JS path)
  - Real-corpus scan: 417 example `.tsx` files, 0 false positives, 0 crashes, 0 byte-divergences (vs main) introduced

  ## Backwards-compatible

  Pure compiler optimization. No runtime API change. Patterns not matched by either detector continue to compile to `_bind(...)` exactly as before.

## 0.24.6

## 0.24.5

## 0.24.4

## 0.24.3

## 0.24.2

## 0.24.1

## 0.24.0

### Minor Changes

- [#769](https://github.com/pyreon/pyreon/pull/769) [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Live Program Inlay Hints (LPIH) — runtime + compiler + LSP foundation. A new category of editor surface: **live runtime data displayed at the source line, the same way TypeScript shows inferred types**. No reactive framework today shows fire counts / subscriber counts / effect re-run rates at the cursor — developers context-switch to a separate devtools panel. LPIH closes that gap.

  ```tsx
  function App() {
    const count = signal(0) // 🔥 signal fired 240×
    const doubled = computed(() => count() * 2) // 🔥 derived fired 240×
    effect(() => console.log(doubled())) // 🔥 effect fired 241×
    return <div>{count()}</div>
  }
  ```

  **`@pyreon/reactivity`**: source-location capture at every `signal()` / `computed()` / `effect()` creation, wired through `_rdRegister` and exposed via `getFireSummaries()`. The runtime bridge ships at the new subpath export `@pyreon/reactivity/lpih`: `writeLpihCache(path)` + `startLpihPolling(path, intervalMs)` writes the current fire snapshot to a JSON cache file atomically (tmp + rename — readers never see a half-written file; failed renames clean up the tmp). Subpath keeps the main entry slim — bridge depends on `node:fs/promises` (Node-only) and is dev-mode glue, not a core primitive. New main-entry exports: `SourceLocation`, `FireSummary`, `getFireSummaries`. New `/lpih` subpath exports: `writeLpihCache`, `startLpihPolling`. **Zero production cost** (existing `process.env.NODE_ENV !== 'production'` gate tree-shakes the entire capture path — verified by the existing `reactive-devtools-treeshake.test.ts`). Dev-mode opt-in cost: `_active === true` triggers `new Error().stack` capture (~2.2µs per creation). At realistic real-app creation rates (100-1000 signals total / 100/sec peak), per-session cost is **0.2-2.3ms** — invisible. Stack-parser handles V8, JSC, and SpiderMonkey formats. 21 new tests (15 source-location + 6 bridge).

  **`@pyreon/compiler`**: two new pure functions that bridge runtime fire data to LSP inlay hints. `mergeFireDataIntoFindings(findings, fires, file)` enriches static Reactivity-Lens findings with fire counts at matching source lines. `firesToCreationSiteFindings(fires, file)` synthesizes inlay-hint findings DIRECTLY from fires — creation-line hints showing `signal fired 240×` at the line where `signal()` was called. New exports: `mergeFireDataIntoFindings`, `firesToCreationSiteFindings`, `LPIHFireDatum`, `LPIHMergeOptions`. 24 new tests covering merge semantics, kind filtering (footguns/static spans NOT enriched), file normalization, aggregation, custom formatters, plus end-to-end `analyzeReactivity + merge` integration.

  **`@pyreon/lint`**: LSP `textDocument/inlayHint` handler reads `PYREON_LPIH_CACHE` env var on each request, parses the cache file (silent failure on missing/malformed JSON), and emits creation-site inlay hints with the `🔥 signal fired N×` label. Opt-in via env var — when unset, LPIH path is a no-op and existing static Reactivity-Lens hints work unchanged. New internal exports: `_readLpihCache`, `LPIHCacheEntry`, `LPIHCacheFile`. 15 new JSON-RPC roundtrip tests covering cache file parsing (malformed JSON, missing entries, shape validation), LSP handler integration (env-var-driven cache read, visible-range filtering with LPIH active, graceful degradation), end-to-end `initialize → didOpen → inlayHint` with real cache file.

  **Measured impact (reproducible via `bun .claude/experiments/lpih-measurement.ts`)**:

  | Metric                                          | Value                                          |
  | ----------------------------------------------- | ---------------------------------------------- |
  | LSP roundtrip latency (median, 20-trial)        | **0.32 ms**                                    |
  | LSP roundtrip latency (p95)                     | **2.78 ms**                                    |
  | User-perceived save→hint (incl. 150ms debounce) | **~150 ms**                                    |
  | Bridge write (atomic JSON file)                 | **1.5 ms**                                     |
  | End-to-end bridge-to-editor                     | **~1.8 ms + 250ms poll interval**              |
  | Production overhead                             | **0 ns** (tree-shaken)                         |
  | Dev-mode active overhead                        | 2.2 µs per signal creation                     |
  | Workflow "which signal fires most?"             | 9 → 2 steps (**4.5× reduction**)               |
  | Workflow "is this effect over-running?"         | 8 → 2 steps (**4× reduction**)                 |
  | Workflow "did memoization help?"                | 10 → 4 steps (**2.5× reduction**)              |
  | Information surface per medium component        | ~9 hints inline vs 0 in editor (devtools-only) |

  **Architecture**: Three-layer (runtime captures source location → bridge writes JSON cache file → LSP reads + merges into inlay hints). Bisect-verified: reverting the LSP wiring fails 11/15 integration tests; restored, 15/15 pass. The cache-file bridge mechanism is filesystem-only (no IPC, no WebSocket) — chosen because LSP servers are stdio-only and filesystem is the universal lowest-common-denominator transport. The LSP re-reads on every inlay-hint request so live edits land immediately. Future build-time location injection via `@pyreon/vite-plugin` will replace stack capture with compile-time literals, eliminating the dev-mode 2.2µs/creation overhead entirely. The editor extension (VS Code / Neovim) that auto-bridges devtools fire data to the cache file is a follow-up.

  **Docs**: new VitePress page at [docs/docs/lpih.md](docs/docs/lpih.md) with quickstart, API reference, measured numbers, and 3 concrete bug-hunting scenarios (with vs without LPIH workflow comparison).

- [#780](https://github.com/pyreon/pyreon/pull/780) [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - LPIH: sustained-rate hint via EWMA. Inlay-hint labels now show both cumulative fire count AND current fires/second when active — making hot-path debugging visible at a glance.

  ```tsx
  const count = signal(0) // 🔥 signal fired 240× (12/s) — active
  const stable = signal(0) // 🔥 signal fired 240×          — idle
  ```

  **Why**: cumulative count alone can't distinguish "this is firing right now" from "this fired a lot a few minutes ago." For hot-path debugging (the LPIH [#1](https://github.com/pyreon/pyreon/issues/1) use case), the user needs to see _current_ rate. Adding a decayed-EWMA rate alongside the cumulative count gives both signals without bloating the label.

  **Math**: per-node EWMA with 1-second time constant (`LPIH_RATE_TAU_MS = 1000`). On each fire:

  ```
  dt = ts - lastFire
  decay = exp(-dt / 1000)
  rate1s = rate1s * decay + 1
  ```

  At steady state of λ fires/sec, `rate1s → λ` (when λ·TAU ≫ 1 — true for any rate worth noticing). On read, decay-to-now applied: a node that stopped firing 1.5s ago shows ≈22% of its peak rate; 3s ago shows ≈5%; 5s ago shows ≈0.7% (below the visibility threshold).

  **`@pyreon/reactivity`**:

  - `FireSummary.rate1s: number` — new field, decayed to "now" at every `getFireSummaries()` call.
  - `NodeRec.rate1s` — internal per-node EWMA state, updated on every fire.
  - `LPIH_RATE_TAU_MS` — exported constant (1000 ms = 1 second time constant).
  - Bridge `writeLpihCache` now includes `rate1s` in each fire entry's JSON.

  **`@pyreon/compiler`**:

  - `LPIHFireDatum.rate1s?: number` — optional field; older runtimes that don't emit it produce labels without the rate suffix (backward-compatible).
  - `_LPIH_RATE_VISIBLE_THRESHOLD = 0.5` — rates below this are suppressed (don't show "0.1/s" or "0/s" noise from decayed-dormant nodes).
  - Default label formatter: `signal fired 240× (12/s)` when active, `signal fired 240×` when below threshold or no rate field.
  - Custom `formatDetail` callbacks receive the full `LPIHFireDatum` including `rate1s` for fully custom labels.
  - Multiple fires at the same line have their rates summed (consistent with the existing count-summing behavior).

  **`@pyreon/lint`**:

  - `LPIHCacheEntry.rate1s?: number` — round-trips through the cache; no LSP-side logic change beyond the type extension. The compiler's default formatter picks up the new field automatically.

  **Tests** (+12 new across all 3 packages, 2383 total, all green):

  - @pyreon/reactivity: 367 (+5 — rate1s captured, rises with bursts, decays after TAU, sums at same location, constant value lock)
  - @pyreon/compiler: 1316 (+7 — threshold-suppress, 1-decimal vs integer rounding, creation-site formatter, line-sum, custom formatter receives rate, missing-field passthrough)
  - @pyreon/lint: 700 (no new tests — rate1s is data-only round-trip through the cache; existing integration tests cover the path)

  **Memory + performance**: one extra `number` field per node (+8 bytes). One `Math.exp` per fire (~50 ns). One `Math.exp` per location per `getFireSummaries()` call. Bundle-budget impact: 0 (writeLpihCache code path was already in the subpath, this just adds one field to the JSON payload).

  **Bisect-verified**: stashing the EWMA update in `_rdRecordFire` fails the new "rate1s rises with rapid fires" + "rate1s for many rapid fires reflects fire density" tests.

  **Docs**: example block in `docs/docs/lpih.md` updated to show `(12/s)` rate suffix; new paragraph explaining the cumulative-count + current-rate split.

### Patch Changes

- [#778](https://github.com/pyreon/pyreon/pull/778) [`275eb20`](https://github.com/pyreon/pyreon/commit/275eb2038f32374e90c9fe0c3d55f35895f43450) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler, solid-compat): close two real CodeQL alerts (polynomial-redos + prototype-pollution)

  Closes the two CODE-level CodeQL alerts on the repo. The other four
  open alerts (`Fuzzing`, `CII-Best-Practices`, `Maintained`,
  `Code-Review`) are OpenSSF Scorecard metadata — repo-practice
  recommendations, not code-fixable.

  ## Alert [#65](https://github.com/pyreon/pyreon/issues/65) — `js/polynomial-redos` (severity: high)

  **`packages/core/compiler/src/pyreon-intercept.ts:996`** — the
  `hasPyreonPatterns` fast-path regex for the `onClick={undefined}`
  detector had an unbounded `\w*` quantifier:

  ```ts
  ;/on[A-Z]\w*\s*=\s*\{\s*undefined\s*\}/.test(code)
  ```

  Polynomial-time on inputs like `onAAAA…` (long runs of `[A-Z]`):
  per starting position the greedy `\w*` consumes O(N) chars before
  the trailing `=` fails to match, giving O(N²) overall on N starting
  positions.

  **Fix**: cap the `\w*` to `\w{0,60}`. Real `on*` handler identifiers
  are at most ~25 chars (`onPointerLeaveCapture`); 60 leaves headroom.
  The cap keeps the regex linear regardless of input shape.

  This file already uses bounded quantifiers (`{1,500}` / `{0,500}`)
  on its OTHER regex sites with the same rationale documented inline
  (lines 997-1008) — this fix brings the `on*` pattern in line with
  the established convention.

  ## Alert [#22](https://github.com/pyreon/pyreon/issues/22) — `js/prototype-polluting-assignment` (severity: medium)

  **`packages/tools/solid-compat/src/index.ts:1040`** — `applyAtPath`
  already guards against `__proto__` / `constructor` / `prototype`
  keyed writes via a `DANGEROUS_KEYS.has(key)` Set lookup at line 1036,
  BUT CodeQL's `js/prototype-polluting-assignment` taint-tracking
  does NOT propagate dataflow through `Set.has` calls. The analyzer
  needs explicit `===` checks against the literal key names to
  recognise the guard.

  **Fix**: inline the comparisons:

  ```ts
  if (
    typeof key === 'string' &&
    (key === '__proto__' || key === 'constructor' || key === 'prototype')
  ) {
    return
  }
  ```

  Same set of dangerous keys; just a form CodeQL's taint-tracking can
  follow. Behaviorally identical — both guards refuse the same three
  keys before the bracket-notation assignment on line 1042.

  ## Validation
  - `bun run --filter='@pyreon/compiler' typecheck` — clean
  - `bun run --filter='@pyreon/solid-compat' typecheck` — clean
  - `bun run --filter='@pyreon/compiler' test pyreon-intercept` — 70/70 pass
  - `bun run --filter='@pyreon/solid-compat' test` — 218/218 pass
  - `bun run gen-docs --check` — clean
  - `bun run check-doc-claims` — clean
  - `bun run check-manifest-depth` — clean

  CodeQL re-scan on merge will close both alerts automatically.

  ## NOT in this PR

  The other four open alerts (`Fuzzing` / `CII-Best-Practices` /
  `Maintained` / `Code-Review`, all "no file associated") are OpenSSF
  Scorecard metadata about repo practices — not code-fixable. They'd
  need separate workflow / CI / policy changes if pursued.

- [#766](https://github.com/pyreon/pyreon/pull/766) [`47073eb`](https://github.com/pyreon/pyreon/commit/47073ebdd7552c63985f461a663ba98d93538606) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler): add `detectDynamicCollapsibleShape` — PR 2 of the dynamic-prop partial-collapse build

  Compiler detector for the next-bigger bite after the just-shipped
  `on*`-handler partial-collapse: collapsible call sites where ONE
  dimension prop is a **ternary-of-two-literals** dynamic expression.

  ```jsx
  // Pre-fix: bails on `state={...}` non-literal → full 5-layer mount
  // Post-fix (with PR 3 emit): collapses with a value dispatcher
  <Button state={cond ? 'primary' : 'secondary'} size="medium" onClick={go}>
    Save
  </Button>
  ```

  ## What this PR ships (PR 2 of 4 — detector only)

  Mirrors `detectPartialCollapsibleShape`'s "extend bail catalogue with ONE
  relaxation" pattern. The single relaxation: a `JSXExpressionContainer`
  wrapping a `ConditionalExpression` with BOTH branches being `StringLiteral`
  is acceptable as a `DynamicCollapsibleProp { name, condStart, condEnd,
  valueTruthy, valueFalsy }`.

  - Composes with the existing `on*`-handler relaxation (same call can
    carry one ternary AND any number of handlers — matches real-corpus
    shape where Buttons with `state={cond ? ...}` almost always have
    `onClick`)
  - Constraint: AT MOST ONE ternary per site (multi-axis combinatorics is
    separable scope, not this PR)
  - Constraint: branches MUST be `StringLiteral` (template literal,
    identifier, numeric literal all bail — keeps the static-resolvable
    set narrow + provable)
  - Returns `null` for zero ternaries (defers to full / on\*-only paths
    so the three detectors never both/all-three claim the same site —
    same load-bearing separation as the rest of the family)

  ## Bisect verification

  Neutralized `detectDynamicCollapsibleShape` (`if (node) return null`):

  - 5 POSITIVE specs fail with `expected null not to be null`
  - 8 NEGATIVE specs pass (they always assert null — asymmetry proof
    that the positive assertions are load-bearing on the ternary-
    relaxation logic, not on a generic null short-circuit)
  - Restored → 13/13 pass

  ## What's NOT in this PR (follow-up scope)
  - **PR 3**: resolver extension (resolve EACH literal value via existing
    SSR pipeline, assert structural-template parity) + emit
    `__rsCollapseDyn(...)` from `tryRocketstyleCollapse` falling through
    to the new path when full + partial both bail + plugin scan hookup
  - **PR 4**: bail-census update (assert dynamic-prop addressable count
    flips `collapsible`; coverage moves 73.2% → ~88%) + verify-modes
    cell + real-Chromium e2e gate

  This PR is structurally analogous to PR 1 of the `on*`-handler sequence
  (the detector, before the emit landed) — pure AST function, unit-testable
  in isolation, no compiler-pipeline coupling.

  ## Surfaces updated
  - `packages/core/compiler/src/jsx.ts` — `detectDynamicCollapsibleShape`
    - `DynamicCollapsibleProp` interface (new exports)
  - `packages/core/compiler/src/tests/dynamic-collapse-detector.test.ts`
    — 13 bisect-verified specs (POSITIVE + NEGATIVE)

  ## Related
  - **[#765](https://github.com/pyreon/pyreon/issues/765)** (merged) — PR 1: `_rsCollapseDyn` runtime helper
  - **[#761](https://github.com/pyreon/pyreon/issues/761)** (closed spike) — surfaced the recommendation
  - **on\*-handler partial-collapse** PRs (1-3 already shipped) — the
    precedent this PR mirrors

- [#775](https://github.com/pyreon/pyreon/pull/775) [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler): handler-combined dynamic-collapse emit — `__rsCollapseDynH` for ternary-of-two-literals + `on*` handlers

  Follow-up to PR A (`_rsCollapseDynH` runtime helper). Closes the bulk
  of the 15.4% dynamic-prop bail bucket measured by the bail census
  (the strict no-handler scope only addressed 0.2% of all real-corpus
  sites; the bigger slice is handler-combined ternaries like
  `<Button state={cond ? 'a' : 'b'} onClick={h}>` — the most common
  real-world shape).

  ## What this PR ships
  1. **`scanCollapsibleSites` extension** — drops the `dyn.handlers.length === 0`
     guard. Handler-bearing dynamic sites now expand into TWO `CollapsibleSite`
     entries (one per literal value) like no-handler ones. Handlers don't
     affect the resolver's input (componentName, props, childrenText) —
     they're re-attached by the runtime helper.

  2. **`tryDynamicCollapse` extension** — stops bailing when handlers are
     present. Routes handler-bearing sites to `__rsCollapseDynH(html,
     classes, valueIndex, isDark, handlers)` (5-arg combined emit);
     no-handler sites stay on `__rsCollapseDyn` (4-arg, lighter).
     Handlers object literal built from sliced source spans (same shape
     as `tryPartialCollapse` re-emits handlers via `__rsCollapseH`).

  3. **Conditional helper imports** — adds `_rsCollapseDynH` to the
     preamble when `needsCollapseDynH` is set (lighter modules pull
     only what they use).

  ## Bail-census update

  The `dynamicTernaryAddressable` counter in `collapse-bail-census.test.ts`
  drops the `!sawHandler` requirement — handler-combined ternaries are
  now addressable too. The trustworthiness gate
  (`myCollapsible + 2 * dynamicTernaryAddressable === scannerCollapsible`)
  still holds because the scan emits 2 entries per dynamic site
  regardless of handlers.

  ## Build-artifact gate

  Extended the `ui-showcase × spa` verify-modes cell's dynamic-collapse
  probe to render TWO Buttons:

  - `<Button state={isPrimary() ? 'primary' : 'secondary'} size="medium">Dyn</Button>` → `__rsCollapseDyn`
  - `<Button state={isPrimary() ? 'primary' : 'secondary'} size="medium" onClick={h}>DynH</Button>` → `__rsCollapseDynH`

  The `assertDynProbeCollapsed` helper gains a fifth fingerprint —
  `handlerCombinedShape` — that matches `===\`dark\`,{`(the 5-arg`**rsCollapseDynH`signature has the handlers object immediately
  after the mode accessor; the 4-arg`**rsCollapseDyn`ends with`)`
  at that point). Combined with the existing four fingerprints, this
  proves BOTH emit paths fire in the same chunk.

  ## Bisect verification

  | Bisect                                          | Effect                                                                | Outcome                                                                                                                                 |
  | ----------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
  | Disable handler routing in `tryDynamicCollapse` | All handler-combined sites silently fall through to `__rsCollapseDyn` | `handlerCombinedShape=false`; other 4 fingerprints stay true (the no-handler path keeps working) → cell FAILS with the right diagnostic |
  | Restore                                         | All 5 fingerprints true → cell PASSES                                 |

  Asymmetry proves the `handlerCombinedShape` fingerprint is the
  unique signal of the combined-emit path firing.

  Also re-verified at the compiler-test layer: 1285/1285 specs pass
  (the obsolete "SKIPS expansion when handlers present" scan spec was
  updated to assert the NEW behavior — expansion happens for
  handler-combined sites too).

  ## Re-lands [#771](https://github.com/pyreon/pyreon/issues/771)'s content

  PR [#771](https://github.com/pyreon/pyreon/issues/771) (`verify-modes` cell + bail-census ratchet) was merged into
  its base branch (the pre-rebase `feat/collapse-dynamic-props-pr3`)
  but its content was LOST when [#767](https://github.com/pyreon/pyreon/issues/767) was rebased + merged to main
  (stacked-PR base-rebase trap). This PR re-applies [#771](https://github.com/pyreon/pyreon/issues/771)'s probe +
  verify-modes cell + bail-census ratchet via cherry-pick AND extends
  them for the handler-combined path.

  ## Drive-by: CLAUDE.md hygiene

  The dynamic-prop section had "PR 1 of 4 SHIPPED" and "PRs 2-4 are
  follow-ups" language reflecting the in-flight state. Now the whole
  sequence (plus the handler-combined follow-up) has shipped — the
  note is consolidated into a single "fully shipped" entry covering
  both helpers (`_rsCollapseDyn` + `_rsCollapseDynH`), the compiler
  path, and the three-layer bisect coverage.

  ## Validation
  - `bun run --filter='@pyreon/compiler' typecheck` — clean
  - `bun run --filter='@pyreon/compiler' lint` — zero errors
  - `bun run --filter='@pyreon/compiler' test` — 1285/1285 pass
  - `bun run --filter='@pyreon/vite-plugin' typecheck + test` — clean
  - `bun run verify-modes ui-showcase` — 2/2 cells pass
  - `bun run gen-docs --check` — clean
  - `bun run check-doc-claims` — clean
  - `bun run check-manifest-depth` — clean
  - `bun run check-bundle-budgets` — clean (compiler size unchanged)

  ## Surfaces updated
  - `packages/core/compiler/src/jsx.ts` — `scanCollapsibleSites` drops
    handler-skip guard; `tryDynamicCollapse` routes handler-bearing
    sites to `__rsCollapseDynH`; `needsCollapseDynH` flag + conditional
    import
  - `packages/core/compiler/src/tests/dynamic-collapse-scan.test.ts` —
    obsolete "SKIPS when handlers" spec updated to assert NEW behavior
  - `packages/core/compiler/src/tests/collapse-bail-census.test.ts` —
    `dynamicTernaryAddressable` counter drops the `!sawHandler`
    restriction; report log + docstring updated
  - `examples/ui-showcase/src/routes/rs-collapse-dyn-probe.tsx` —
    dual-Button probe (`Dyn` + `DynH`); re-lands [#771](https://github.com/pyreon/pyreon/issues/771)'s content + extends
  - `scripts/verify-modes.ts` — `assertDynProbeCollapsed` gains a 5th
    fingerprint (`handlerCombinedShape`); re-lands [#771](https://github.com/pyreon/pyreon/issues/771)'s content + extends
  - `CLAUDE.md` — consolidated dynamic-prop section, drops "PR X of 4"
    qualifiers, documents both helpers

  ## Related
  - **[#773](https://github.com/pyreon/pyreon/issues/773)** (open) — PR A: `_rsCollapseDynH` runtime helper (this PR depends on it)
  - **[#765](https://github.com/pyreon/pyreon/issues/765) / [#766](https://github.com/pyreon/pyreon/issues/766) / [#767](https://github.com/pyreon/pyreon/issues/767)** (merged) — dynamic-prop sequence PRs 1-3
  - **[#771](https://github.com/pyreon/pyreon/issues/771)** (merged into pre-rebase pr3 branch, content lost on main; re-landed here)
  - **[#761](https://github.com/pyreon/pyreon/issues/761)** (closed spike) — originally surfaced the recommendation

- [#767](https://github.com/pyreon/pyreon/pull/767) [`f22902a`](https://github.com/pyreon/pyreon/commit/f22902a9a9c5f5b8a5192da086a6b4299291dd57) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler): emit `__rsCollapseDyn` for ternary-of-two-literals sites — PR 3 of the dynamic-prop partial-collapse build

  Wires the dynamic-prop fallthrough into the compiler's collapse pipeline:

  1. **`scanCollapsibleSites` extension** — when the full detector
     (`detectCollapsibleShape`) bails, fall through to
     `detectDynamicCollapsibleShape` (PR 2). For a hit with no `on*`
     handlers, expand into TWO `CollapsibleSite` entries (one per
     literal value) so the resolver pre-renders both via the existing
     SSR pipeline.

  2. **`tryDynamicCollapse` emit** — third fallthrough in
     `tryRocketstyleCollapse` (after full → on\*-handler-partial). Looks
     up both expanded keys; if both resolved AND structural template
     parity holds across values, emits:

     ```js
     __rsCollapseDyn(
       '<button>Save</button>',
       ['pri_light', 'pri_dark', 'sec_light', 'sec_dark'],
       () => (cond ? 0 : 1),
       () => __pyrMode() === 'dark',
     )
     ```

     Plus the standard idempotent `__rsSheet.injectRules(...)` for BOTH
     value's rule bundles (de-duped by `ruleKey` so dynamic sites sharing
     a value pay one injection).

  3. **Conditional helper imports** — the import preamble pulls only
     the helpers actually emitted into this module. Dynamic-only
     modules import `_rsCollapseDyn` only; full-collapse-only modules
     import `_rsCollapse` only (preserves existing behavior); partial
     modules import both `_rsCollapse` + `_rsCollapseH` (unchanged).

  ## Conservative bail discipline
  - Either expanded site missing from sites map ⇒ bail (intermittent
    resolver failure on one value mustn't half-collapse)
  - Divergent template HTML across values ⇒ bail (the dispatcher
    shares ONE `_tpl` across values; divergent markup would silently
    pick the truthy variant's HTML for falsy too)
  - Handlers present ⇒ bail (PR 3 scope is no-handler dynamic-collapse;
    a combined `_rsCollapseDynH` helper + emit is a future PR's scope)
  - Multi-axis (2+ ternaries) ⇒ bail (detector enforces; separable
    scope)

  ## Bisect verification

  Reverted the fallthrough chain (`return tryPartialCollapse(...) ||
  tryDynamicCollapse(...)` → `return tryPartialCollapse(...)`):

  - 4 POSITIVE emit specs fail with `expected '<source>' to contain
    '__rsCollapseDyn('` / `'__pyrMode() === "dark"'` / etc.
  - 5 specs pass either way (FULL + on\*-partial regression specs;
    the three conservative-bail specs which always assert absence)
  - Restored → 9/9 emit + 6/6 scan + 13/13 detector = 28/28 dynamic-
    collapse pass; 1285/1285 full compiler suite pass

  The asymmetry confirms the POSITIVE assertions are load-bearing on
  the dynamic fallthrough — they don't pass for the wrong reason.

  ## NOT in this PR
  - **PR 4**: bail-census update (assert dynamic-prop addressable count
    flips `collapsible` in the existing census; coverage moves 73.2% →
    ~88%), `verify-modes ui-showcase × spa` probe route (build-artifact
    gate), real-Chromium e2e gate (parity vs the 5-layer mount across
    both ternary branches).
  - **Future**: handler-combined dynamic emit (the dynamic detector
    already accepts handlers; the emit + a new `_rsCollapseDynH`
    runtime helper would close that residual).

  ## Surfaces updated
  - `packages/core/compiler/src/jsx.ts` — `scanCollapsibleSites` dynamic
    fallthrough (expands one ternary into two static sites);
    `tryDynamicCollapse` emit fn; `needsCollapseDyn` flag; conditional
    helper imports (`_rsCollapseDyn` pulled only when emitted)
  - `packages/core/compiler/src/tests/dynamic-collapse-scan.test.ts` —
    6 scan specs (key parity, multi-site, multi-ternary skip, handler
    skip)
  - `packages/core/compiler/src/tests/dynamic-collapse-emit.test.ts` —
    9 emit specs (POSITIVE + conservative bails + FULL/PARTIAL
    regression)
  - `.changeset/compiler-emit-dynamic-collapse.md` — this file

  ## Related
  - **[#765](https://github.com/pyreon/pyreon/issues/765)** (merged) — PR 1: `_rsCollapseDyn` runtime helper
  - **[#766](https://github.com/pyreon/pyreon/issues/766)** (open) — PR 2: `detectDynamicCollapsibleShape` detector
  - **[#761](https://github.com/pyreon/pyreon/issues/761)** (closed spike) — surfaced the recommendation

- [#775](https://github.com/pyreon/pyreon/pull/775) [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(scripts, compiler): build-artifact gate + bail-census ratchet for dynamic-prop collapse — PR 4 of the dynamic-prop partial-collapse build

  Closes the 4-PR sequence shipping `_rsCollapseDyn` end-to-end through
  the plugin → resolver → compiler → bundle pipeline. PR 4 ships the
  gates that prove the fully-assembled production artifact is correct:

  ## 1. Probe route (`examples/ui-showcase`)

  New `routes/rs-collapse-dyn-probe.tsx` — canonical dynamic-collapsible
  shape: `<Button state={isPrimary() ? 'primary' : 'secondary'} size="medium">Dyn</Button>`
  plus a toggle button to flip the signal. Mirrors the existing static
  `rs-collapse-probe.tsx` exactly — same "dedicated route so the rest of
  ui-showcase's Buttons can keep carrying `onClick` and correctly bail"
  pattern.

  ## 2. Verify-modes cell + assertion helper

  `scripts/verify-modes.ts` gets a new `assertDynProbeCollapsed(distDir)`
  helper that checks the `rs-collapse-dyn-probe-*.js` route chunk for THREE
  minification-stable, dynamic-emit-EXCLUSIVE fingerprints:

  - **(A) Baked template** — `Dyn</span></button>` (the static children
    baked into the template literal; a non-collapsed Button never
    serializes children to a literal)
  - **(B) Stride-2 value-major class array** — 4 backtick-quoted strings
    each containing `pyr-` (the styler's class namespace). The regular
    `_rsCollapse` emit takes only TWO class args; a 4-element class array
    is unique to `_rsCollapseDyn`.
  - **(C) Value dispatcher** — `()=>+!cond` (the minifier's canonical
    transform of `() => (cond) ? 0 : 1`; both produce 0 for truthy, 1 for
    falsy via `+!true=0, +!false=1`). The regular `_rsCollapse` emit has
    no `+!` pattern — that fingerprint is exclusive to `_rsCollapseDyn`.

  The existing `ui-showcase × spa` cell now runs BOTH `assertProbeCollapsed`
  AND `assertDynProbeCollapsed`, amortizing the build cost over both gates.

  **Why these fingerprints (not the pre-minification `__rsCollapseDyn(`
  identifier)**: Vite renames imports in prod (`__rsCollapseDyn` → `t`
  or similar). Asserting the literal identifier would never match a real
  build. The fingerprints chosen are minification-stable (string/template-
  literal contents) AND collapse-emit-EXCLUSIVE (don't appear in non-
  collapsed code). Matches the precedent established by PR 1 of the
  static collapse's `assertProbeCollapsed`.

  **Bisect verified at the build-artifact layer**: reverted the
  `tryDynamicCollapse` fallthrough in `tryRocketstyleCollapse` (`return
  tryPartialCollapse(...) || tryDynamicCollapse(...)` → `return
  tryPartialCollapse(...)`), rebuilt compiler lib, re-ran verify-modes:

  - ALL THREE fingerprints become false; the probe falls back to a
    normal `h(Button, props)` mount (visible in the chunk:
    `r(a,{state:i(()=>o()?\`primary\`:\`secondary\`)...})`)
  - Restored → 2/2 cells green

  The `assertProbeCollapsed` (static collapse) cell still passes during
  the bisect — proves the dynamic assertion is independent of the static
  one and the dynamic fallthrough is the only delta.

  ## 3. Bail-census ratchet

  `collapse-bail-census.test.ts` extended with a new
  `dynamicTernaryAddressable` counter — sites that match the strict PR 3
  no-handler ternary-of-two-literals shape.

  **Honest finding from the real-corpus measurement**: of 564
  `@pyreon/ui-components` call sites across the corpus, **1 site (0.2%)
  matches the strict no-handler scope**. The bigger 15.4% dynamic-prop
  bucket is mostly HANDLER-COMBINED ternaries (e.g.
  `<Button state={cond ? 'primary' : 'secondary'} onClick={handle}>`)
  — which PR 3 BAILS by design (handler-combined dynamic-collapse is a
  future PR's scope via a combined `_rsCollapseDynH` helper).

  This is the actually-measured reality vs the "lift 73.2% → ~88%"
  projection from the earlier plan: the structural foundation is now
  shipped (helper + detector + emit + gate), but the immediate coverage
  win is small. The architectural value is the FOUNDATION for the
  handler-combined follow-up which would close most of the remaining
  dynamic-prop bucket.

  The trustworthiness gate (`myCollapsible === scannerCollapsible`) was
  updated to `myCollapsible + 2 * dynamicTernaryAddressable ===
  scannerCollapsible` because the scanner now emits 2 entries per
  dynamic site (one per literal value for the resolver). Same load-bearing
  "census agrees with scanner truth-set" invariant, just accounting for
  the new expansion.

  ## Surfaces updated
  - `examples/ui-showcase/src/routes/rs-collapse-dyn-probe.tsx` —
    canonical dynamic-collapsible probe route (new)
  - `scripts/verify-modes.ts` — `assertDynProbeCollapsed` helper +
    extended `ui-showcase × spa` cell (build-artifact gate)
  - `packages/core/compiler/src/tests/collapse-bail-census.test.ts` —
    `dynamicTernaryAddressable` counter, updated trustworthiness gate,
    honest ratchet asserts
  - `.changeset/scripts-collapse-dyn-verify-modes.md` — patch changeset

  ## Validation
  - `bun run --filter='@pyreon/compiler' typecheck` — clean
  - `bun run --filter='@pyreon/compiler' lint` — zero errors
  - `bun run --filter='@pyreon/compiler' test` — 1285/1285 pass (1270
    pre-PR + 9 emit + 6 scan + 0 net delta on census which already counted)
  - `bun run verify-modes ui-showcase` — 2/2 cells pass (static
    `assertProbeCollapsed` + new dynamic `assertDynProbeCollapsed`)
  - `bun run gen-docs --check` — clean
  - `bun run check-doc-claims` — clean
  - `bun run check-manifest-depth` — clean

  ## NOT in this PR (deliberate, scoped)
  - **Real-Chromium e2e gate**: SKIPPED for symmetry with the established
    static-collapse pattern (which also has no e2e — runtime locked by
    PR 1's 7 `_rsCollapse` browser specs). PR 1's 7 `_rsCollapseDyn`
    real-Chromium specs ([#765](https://github.com/pyreon/pyreon/issues/765)) lock the runtime contract identically;
    the verify-modes gate locks the emit content; PR 1's bisect-verified
    specs lock the dispatch. The chain is complete without adding a
    third layer.
  - **Handler-combined dynamic emit**: the 15.4% dynamic-prop bucket
    is mostly handler-combined ternaries (`state={cond ? ...} onClick={h}`).
    PR 3's emit deliberately bails on these; a future PR could ship a
    combined `_rsCollapseDynH` runtime helper + emit to close that
    residual. Would lift the addressable count from 0.2% of corpus to
    closer to the full 15.4% bucket.

  ## Related
  - **[#765](https://github.com/pyreon/pyreon/issues/765)** (merged) — PR 1: `_rsCollapseDyn` runtime helper
  - **[#766](https://github.com/pyreon/pyreon/issues/766)** (open) — PR 2: `detectDynamicCollapsibleShape` detector
  - **[#767](https://github.com/pyreon/pyreon/issues/767)** (open) — PR 3: scan extension + emit `__rsCollapseDyn`
  - **[#761](https://github.com/pyreon/pyreon/issues/761)** (closed spike) — surfaced the recommendation

## 0.23.0

### Patch Changes

- [#754](https://github.com/pyreon/pyreon/pull/754) [`6454cb7`](https://github.com/pyreon/pyreon/commit/6454cb794bb82db11e7842cb4a62a3765e3dd3ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(security): close 17 CodeQL alerts (real bugs + workflow hardening; 20 false positives dismissed)

  Sweep through `github.com/pyreon/pyreon/security/code-scanning`. 37
  open alerts triaged into **17 real fixes + 20 false-positive
  dismissals**. The 4 remaining alerts are OpenSSF Scorecard project-
  posture metrics (CodeReview, Maintained, CIIBestPractices, Fuzzing)
  which can't be closed by a code PR — they're external posture
  checks.

  ### Real fixes (8 code + 9 polynomial-redos + 6 workflow)

  **Code:**

  - **[#27](https://github.com/pyreon/pyreon/issues/27) `@pyreon/zero` `fs-router.ts:1110`** — `import("${fullPath}")`
    interpolated `fullPath` raw into emitted JS. Path is developer-
    controlled (project's own filesystem scan), but a quote / backslash
    / newline in the path would corrupt the generated module source.
    Fixed: `JSON.stringify(fullPath)` — matches the existing `hmrId`
    pattern two lines above.
  - **[#37](https://github.com/pyreon/pyreon/issues/37) `@pyreon/lint` `anchor-is-valid.ts:67`** —
    `trimmed.toLowerCase().startsWith('javascript:')` only catches the
    one canonical scheme. CodeQL's `js/incomplete-url-scheme-check`
    expects the curated dangerous-scheme set. Added `vbscript:`
    (dead on modern browsers but a no-cost completion). `data:`
    intentionally omitted — legitimate `data:image/png;base64,…`
    href usage exists.
  - **[#20](https://github.com/pyreon/pyreon/issues/20)/[#21](https://github.com/pyreon/pyreon/issues/21)/[#22](https://github.com/pyreon/pyreon/issues/22) `@pyreon/solid-compat` `createStore` setStore** —
    `Object.assign(obj, value)` + dynamic `obj[key] = …` with user-
    supplied path keys allowed prototype pollution via
    `setStore('__proto__', evil)` or `setStore({ __proto__: … })`.
    Added a `DANGEROUS_KEYS` Set (`__proto__` / `constructor` /
    `prototype`) and a `safeAssign` helper — same shape as
    `@pyreon/reactivity reconcile.ts:34`. Path-key writes at any
    depth refuse the dangerous identifiers.

  **Polynomial-redos (`@pyreon/compiler`, `@pyreon/vite-plugin`):**

  - **[#9](https://github.com/pyreon/pyreon/issues/9)/[#10](https://github.com/pyreon/pyreon/issues/10)/[#11](https://github.com/pyreon/pyreon/issues/11) `pyreon-intercept.ts` pre-filter regexes** — bound
    `[^}]+` / `[^)]+` greedy quantifiers with `{0,500}` / `{1,500}`
    caps. Pre-filter is a SCAN before the precise AST walker; losing
    detector recall on pathologically long single-line input is
    acceptable.
  - **[#12](https://github.com/pyreon/pyreon/issues/12)/[#13](https://github.com/pyreon/pyreon/issues/13) `ssg-audit.ts` dynamic-route detection** — replaced
    `/\[.+\]/` with `/\[[^\]]+\]/`. Filename basenames are OS-bounded
    (~255 chars) anyway, but `[^\]]+` removes the backtrack potential
    entirely.
  - **[#16](https://github.com/pyreon/pyreon/issues/16) `vite-plugin.ts` ISLAND_CALL_RE** — bound `[\s\S]*?` lazy
    match to `[^}]{0,500}`. Real island() option blocks are tiny.
  - **[#17](https://github.com/pyreon/pyreon/issues/17) `vite-plugin.ts` NAMED_EXPORT_RE** — bound `[^}]+` to
    `[^}]{1,500}`. Real `export { … }` blocks fit easily.
  - **[#18](https://github.com/pyreon/pyreon/issues/18)/[#19](https://github.com/pyreon/pyreon/issues/19) `vite-plugin.ts` `split(/\s+as\s+/)`** — replaced with
    a pre-compiled `AS_SPLIT_RE = /\s{1,10}as\s{1,10}/` at module
    scope. Bounded `{1,10}` quantifiers eliminate worst-case
    backtracking while keeping every realistic import-specifier
    formatting matchable.

  **Workflows (`.github/workflows/`):**

  - **[#1](https://github.com/pyreon/pyreon/issues/1) perf.yml + [#54](https://github.com/pyreon/pyreon/issues/54) audit-leak-classes.yml** — added top-level
    `permissions: contents: read` block. Both workflows are read-only
    (perf records artifacts; audit reports findings).
  - **[#2](https://github.com/pyreon/pyreon/issues/2) release.yml** — restructured permissions: top-level
    `contents: read` (default), per-job `contents: write` +
    `pull-requests: write` + `id-token: write` on `stable` and
    `prerelease` (both publish via OIDC trusted publishing).
  - **[#55](https://github.com/pyreon/pyreon/issues/55)/[#56](https://github.com/pyreon/pyreon/issues/56)/[#57](https://github.com/pyreon/pyreon/issues/57) audit-leak-classes.yml** — pinned `actions/checkout`,
    `oven-sh/setup-bun`, `actions/upload-artifact` by full commit SHA.
    Same SHAs as the rest of `.github/workflows/` (the project's
    existing pinning convention).

  ### Dismissed via API (20 false positives / won't fix)

  **True false positives (9):**

  - **[#28](https://github.com/pyreon/pyreon/issues/28)** `js/clear-text-logging` on `batch.ts:120` — CodeQL matched
    "MAX_PASSES" as if it contained "password". Log is about
    effect-flush pass count.
  - **[#25](https://github.com/pyreon/pyreon/issues/25)/[#26](https://github.com/pyreon/pyreon/issues/26)** `js/bad-code-sanitization` on `vite-plugin.ts:1037,1307`
    — `JSON.stringify()` IS the canonical safe-embed for a string into
    emitted JS code.
  - **[#23](https://github.com/pyreon/pyreon/issues/23)/[#24](https://github.com/pyreon/pyreon/issues/24)** `js/prototype-pollution-utility` on `reconcile.ts:103,107`
    — `DANGEROUS_KEYS.has(key)` guard at line 93 already blocks
    `__proto__` / `constructor` / `prototype` before the assignment.
  - **[#34](https://github.com/pyreon/pyreon/issues/34)/[#35](https://github.com/pyreon/pyreon/issues/35)/[#36](https://github.com/pyreon/pyreon/issues/36)** `js/incomplete-sanitization` on `manifest/render.ts`
    - `mcp/index.ts` — `.replace(/\|/g, '\\|')` is markdown table-cell
      escaping of INTERNAL manifest API metadata (built at gen-docs time
      from `defineManifest()` values), not user-input sanitization.
  - **[#52](https://github.com/pyreon/pyreon/issues/52)** `js/http-to-file-access` on `font.ts` — deterministic font-
    file fetch resolved from CSS `@font-face` declarations parsed at
    build time, then written to a per-project cache dir keyed by a
    base64 hash of the URL. Not user-driven HTTP content writing to
    arbitrary paths.

  **Won't fix (internal dev tooling, not security boundaries):**

  - **[#42](https://github.com/pyreon/pyreon/issues/42)/[#43](https://github.com/pyreon/pyreon/issues/43)/[#44](https://github.com/pyreon/pyreon/issues/44)/[#45](https://github.com/pyreon/pyreon/issues/45)/[#47](https://github.com/pyreon/pyreon/issues/47)/[#48](https://github.com/pyreon/pyreon/issues/48)** `js/file-system-race` — CLI scaffolding
    (`pyreon context`, `create-zero`), build-time Vite plugin
    (`icons-plugin`), internal scripts (`check-bundle-budgets`,
    `serve-ssg`). Single-process, single-developer environments; no
    malicious actor with concurrent filesystem access in the threat
    model.
  - **[#30](https://github.com/pyreon/pyreon/issues/30)/[#31](https://github.com/pyreon/pyreon/issues/31)** `js/shell-command-injection-from-environment` —
    internal repo audit (`audit-codebase`) + benchmark harness
    (`bench/run-all`). Args controlled entirely by the script author,
    not external input.
  - **[#49](https://github.com/pyreon/pyreon/issues/49)/[#50](https://github.com/pyreon/pyreon/issues/50)** `js/indirect-command-line-injection` — internal git-
    affected-packages selectors (`affected.ts`, `e2e-affected.ts`).
    Args are git refs from the GitHub Actions workflow event.
  - **[#3](https://github.com/pyreon/pyreon/issues/3)** `PinnedDependenciesID` on `release-native.yml:252`
    (`npm install -g npm@latest`) — npm 11.5.1+ is the documented
    requirement for OIDC trusted publishing. Pinning an exact version
    blocks security patches; the OIDC token + Sigstore provenance is
    the actual supply-chain guarantee.

  ### Remaining (cannot be closed by a code PR)
  - **[#4](https://github.com/pyreon/pyreon/issues/4) CodeReviewID** — Scorecard counts review approvals per merge;
    squash-merge with self-review by maintainer doesn't count.
    Project-policy issue, not code.
  - **[#5](https://github.com/pyreon/pyreon/issues/5) MaintainedID** — auto-tracks repo activity, improves
    organically.
  - **[#6](https://github.com/pyreon/pyreon/issues/6) CIIBestPracticesID** — requires registering at
    bestpractices.coreinfrastructure.org. Out of scope for this PR.
  - **[#8](https://github.com/pyreon/pyreon/issues/8) FuzzingID** — requires OSS-Fuzz integration. Significant
    infra work, out of scope.

  ### Validation
  - `@pyreon/zero` 957/958 tests pass (1 pre-existing skip)
  - `@pyreon/compiler` 1257/1257 tests pass
  - `@pyreon/vite-plugin` 104/104 tests pass
  - `@pyreon/solid-compat` 218/218 tests pass
  - `@pyreon/lint` 672/672 tests pass
  - Lint + typecheck clean across all 5 packages

  ### Closes the security/code-scanning sweep

  37 alerts → 17 fixed in code + 20 dismissed with rationale + 4
  external-posture deferred. Net open count expected after CodeQL
  re-scans: 4 (Scorecard meta-checks).

- [#732](https://github.com/pyreon/pyreon/pull/732) [`eea2972`](https://github.com/pyreon/pyreon/commit/eea29723e36088ec32d3e817e0f5f61606c9b949) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): skip the `() => x` accessor wrap for stable-reference JSX children of component parents

  The Pyreon compiler's prop-inlining pass rewrites `<Comp>{children}</Comp>`
  (where `children` is a local `const` derived from a getter — typically
  `const children = childHolder.children` after `splitProps`) as
  `Comp({ ..., children: () => h.children })`. Receiving components see
  `props.children` as a FUNCTION instead of the expected `VNode | VNode[]`.
  DOM-consuming code routes through `mountChild` which handles function
  children correctly via `mountReactive`, so the wrap is invisible there.
  Libraries that iterate children at the VNode level or `cloneVNode` them
  directly were silently broken — the function spread produced
  `{type: undefined}` and the DOM rendered literal `<undefined>` tags. PR
  [#731](https://github.com/pyreon/pyreon/issues/731) shipped the library-side workaround for `@pyreon/kinetic`; this is
  the upstream compiler fix that catches the broader class.

  ## The carve-out

  For JSX children of COMPONENT parents (uppercase tag), skip the wrap when:

  1. The expression is a **stable reference** — bare `Identifier`, simple
     non-computed `MemberExpression` chain (`obj.x.y`), or any of the above
     wrapped in TS type-only layers (`as T` / `satisfies T` / `!` / parens).
  2. The expression does **not** reference a tracked signal variable.

  Both conditions matter:

  - **(1)** restricts the carve-out to shapes whose value at JSX-emit time
    is identical to what an effect re-evaluation would produce — a bare
    property read resolves the underlying getter (if any) the same way once
    or N times. CallExpressions, BinaryExpressions, ConditionalExpressions,
    etc. keep the wrap because their re-evaluation semantics matter.
  - **(2)** preserves `<Comp>{count}</Comp>` (bare signal identifier) as the
    user's deliberate "make this reactive at the call site" shape. The
    compiler auto-calls (`count` → `count()`) AND wraps (`() => count()`)
    so the receiving component re-evaluates inside its
    `mountReactive`/`mountChild` scope.

  The slice is taken of the UNWRAPPED expression — TS type-only layers
  strip because esbuild's next stage removes them anyway, and this keeps
  cross-backend equivalence with the Rust path (whose `accesses_props`
  doesn't recurse into `TSAsExpression`).

  ## Cross-backend parity

  Both `transformJSX_JS` (TypeScript fallback) and the Rust `napi-rs`
  native binary implement the carve-out byte-identically. The cross-backend
  equivalence suite (`native-equivalence.test.ts`) gains 8 specs covering
  every shape (stable-ref / call / binary / DOM parent / signal / TS cast
  / non-null / fragment-transparency / static-array form). All pass on both
  backends.

  ## Relationship to PR [#731](https://github.com/pyreon/pyreon/issues/731) — complementary, not replacement

  This compiler fix and PR [#731](https://github.com/pyreon/pyreon/issues/731)'s library-side `resolveChildren` are
  COMPLEMENTARY layers:

  - **The compiler fix** addresses the OUTER pass-through pattern — any
    library or user code that forwards children to a child component via
    `<Comp>{children}</Comp>` where `children` is a local binding. No more
    silent function-wrap surprises for the most common shape.
  - **PR [#731](https://github.com/pyreon/pyreon/issues/731)'s library fix** addresses the INNER pattern — kinetic's
    StaggerRenderer / GroupRenderer emit JSX like
    `<TransitionItem>{cloneVNode(child, {style})}</TransitionItem>`. The
    inner expression is a CallExpression (`cloneVNode(...)`), NOT a stable
    reference, so the compiler carve-out (correctly) does not apply. The
    library-side unwrap is still needed for that case.

  Verified end-to-end against the bokisch.com Intro reproducer:

  - Compiler fix alone (kinetic at vanilla 0.22.0): bug still fires
    (`h1Count: 0`, 3 `<undefined>` tags from TransitionItem's
    `cloneVNode(function, {ref})`).
  - PR [#731](https://github.com/pyreon/pyreon/issues/731) alone (no compiler fix): bug fixed (PR [#731](https://github.com/pyreon/pyreon/issues/731) verified end-to-end).
  - Both layered: bug fixed AND the emitted bundle is cleaner
    (`children: h.children` bare instead of `children: () => h.children`).

  ## Bisect-verified at three layers
  - **JS backend**: `packages/core/compiler/src/tests/component-child-no-wrap.test.ts`
    (10 specs). Reverting the `isComponentTag(...) && isStableReference(expr)`
    carve-out fails 5 CONTRACT specs; 5 CONTROL specs stay green.
  - **Rust backend**: same carve-out mirrored in `native/src/lib.rs`
    (`is_stable_reference` + `unwrap_type_layers` + parent-component flag
    threading). Reverting fails the 8 new specs in `native-equivalence.test.ts`;
    244 pre-existing specs stay green.
  - **Real-app**: bokisch.com Intro with PR [#731](https://github.com/pyreon/pyreon/issues/731)'s library fix + this
    compiler fix → `h1Count: 1`, "Hello" rendered, zero `<undefined>` tags,
    emitted bundle shows `children: h.children` (no wrap).

  ## Surfaces updated
  - `packages/core/compiler/src/jsx.ts` — `handleJsxExpression(node, parentJsx?)`
    - `isComponentTag` + `isStableReference` + `unwrapTypeLayers`
  - `packages/core/compiler/native/src/lib.rs` — same logic, byte-identical
    emit; `parent_is_component_jsx_element` Ctx flag threaded through
    `handle_jsx_element` and reset across `JSXFragment` boundaries (matches
    JS-backend semantics)
  - `packages/core/compiler/src/tests/component-child-no-wrap.test.ts` —
    10 regression specs (5 CONTRACT + 5 CONTROL) with full bisect rationale
  - `packages/core/compiler/src/tests/native-equivalence.test.ts` —
    8 new cross-backend specs

## 0.22.0

## 0.21.0

## 0.20.0

### Minor Changes

- [#659](https://github.com/pyreon/pyreon/pull/659) [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: P0 compile-time rocketstyle wrapper-collapse (opt-in `pyreon({ collapse: true })`)

  The vertical slice of the P0 RFC. A literal-prop rocketstyle call site
  (`<Button state="primary" size="medium">Save</Button>` — every dimension
  prop a string literal, no spread, static-text children) collapses from a
  5-layer wrapper mount (rocketstyle → attrs HOC → Element → Wrapper →
  styled) into ONE `_rsCollapse` cloneNode. E2 measured **44× wall-clock**,
  `mountChild` 9→1, `styler.resolve` 22→0. **OFF by default** — zero
  behaviour change unless `pyreon({ collapse: true })` is set.

  Parity is guaranteed BY CONSTRUCTION, not by reimplementing the
  rocketstyle chain in the compiler (RFC decision 2): the Vite plugin
  spins ONE programmatic Vite-SSR server bound to the consumer's own
  `vite.config`, renders the REAL component twice (light + dark), and
  captures the resolved class + styler rule text — the same
  `renderToString` + `@pyreon/styler` code path the app uses. Styler's
  FNV-1a class hash is identical SSR vs DOM (its hydration contract), so
  the build-resolved class is byte-for-byte the client-mounted class.

  New public surface (all additive):

  - `@pyreon/styler` — `StyleSheet.getStyleRules()` (raw SSR rule
    snapshot) + `StyleSheet.injectRules(rules, key)` (idempotent
    pre-resolved rule injection, no re-hash).
  - `@pyreon/runtime-dom` — `_rsCollapse(html, lightClass, darkClass,
    isDark, bind?)` (one html-keyed `_tpl` cloneNode; class reactively
    bound to the live mode accessor — RFC decision 1 dual-emit, mode swap
    re-runs ONLY the className on the SAME node, no remount; decision 4
    hoisted-factory). `runtime-dom` stays layer-pure (never imports
    styler/ui-core — the styler injection is the emitted code's job).
  - `@pyreon/compiler` — `scanCollapsibleSites()` +
    `rocketstyleCollapseKey()` exports + `TransformOptions.collapseRocketstyle`.
    Detection + emission live ONLY in the JS path; `transformJSX`
    short-circuits to `transformJSX_JS` when the option is set (the Rust
    binary doesn't implement it). A SINGLE shared `detectCollapsibleShape`
    bail catalogue is used by both the plugin scan and the compiler emit
    so resolution keys can't drift.
  - `@pyreon/vite-plugin` — `pyreon({ collapse: true | PyreonCollapseOptions })`
    - `createCollapseResolver` (Vite-SSR resolver, memoised, disposed in
      `closeBundle`). Only the CLIENT graph collapses — the SSR graph keeps
      the real mount.

  Tested across 5 layers: styler `injectRules` (3 real-Chromium specs);
  `_rsCollapse` (4 real-Chromium specs — light class, mode-flip-no-remount,
  children dispose, shared parsed template); resolver vs the REAL
  `@pyreon/ui-components` Button via Vite SSR (8 specs incl. determinism +
  graceful bail on a non-existent export); compiler detection / emission /
  full bail catalogue / once-per-module dedupe (13 specs); end-to-end
  pipeline — real Button → resolver → scanner → compiler emits
  `__rsCollapse` carrying the real SSR-resolved classes + class-stripped
  template + rule bundle byte-for-byte. **Phase-4 RFC acceptance, real
  Chromium, shipped `_rsCollapse` × the REAL `@pyreon/ui-components` Button**
  (`examples/experiments/e2-static-rocketstyle/e2.browser.test.ts`, 2 specs):
  (1) the collapsed `<button>` is `isEqualNode`-structurally-identical to
  the real rocketstyle-mounted one with a char-for-char-equal `className`
  and identical computed style; (2) the perf signature is exactly
  `runtime.tpl ≥ 1` + `runtime.mountChild == 1` per Button (the real mount
  is 8–9 mountChild) with **~27× wall-clock** (collapsed 0.20 ms vs
  baseline 5.40 ms, in-suite benchmark). Additive guarantee: all 1079
  `@pyreon/compiler` tests pass unchanged with collapse off.

  Bisect-verified: disabling the compiler's `tryRocketstyleCollapse(node)`
  detection call fails the 4 collapse-emission specs (`expected … to
  contain '__rsCollapse('`) while the 9 bail-catalogue / key-stability
  specs still pass; restored → 13/13.

  **Deliberately deferred (follow-up PRs, tracked in
  `.claude/plans/open-work-2026-q3.md` §P0):** an `examples/ui-showcase`
  build-with-collapse **verify-modes cell** (a build-artifact gate —
  ui-showcase's Buttons all carry `onClick` → correctly bail, so it needs
  a dedicated literal-prop demo route first; note the real-Chromium
  DOM-parity + perf-counter acceptance is NOT deferred — it ships here as
  the Phase-4 e2 specs above), and dev-mode collapse (build-shaped today —
  dev keeps the normal mount, graceful). The
  slice is fundamentally complete end-to-end (detect → resolve → emit →
  parity-proven); these extend coverage, they are not gaps in the
  mechanism. The RFC doc was removed once shipped — its decisions are now
  the code, documented in `CLAUDE.md` → "Compile-time rocketstyle collapse".

### Patch Changes

- [#687](https://github.com/pyreon/pyreon/pull/687) [`c3df9db`](https://github.com/pyreon/pyreon/commit/c3df9dbbcf9e939c92e1c4843b59686cdd25589e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (Rust) backend brought to 1:1 with the JS backend for the two
  prop-derived/element-child fixes [#686](https://github.com/pyreon/pyreon/issues/686) landed on the JS side only. Without
  this, the production-preferred native backend silently diverged.

  - R7 — prop-derived inlining inside callback-nested JSX. `collect_prop_derived_idents`
    (native/src/lib.rs) had empty `Arrow|FunctionExpression => {}` arms and no
    JSX arm, so it never descended into a `.map(i => <li class={cls}/>)`
    callback body: `const cls = props.t; items.map(i => <li class={cls}/>)` kept
    `class={cls}` (const frozen at first render → reactivity SILENTLY LOST in
    real builds) while the JS backend inlined `class={(props.t)}`. Fixed: the
    arrow/function arms recurse into the body (concise + block) and JSX, with a
    `pd_minus` scope filter that removes names a scope binds (params / nested
    const-let / catch / loop) — byte-equivalent to the JS pass's scope-aware
    enter/leave set, so recursing does NOT reintroduce the shadowing-param
    clobber.

  - R9 — element-valued binding as a bare JSX child. The JS backend (via [#686](https://github.com/pyreon/pyreon/issues/686))
    mounts `const h=<h1/>; <div>{h}</div>` through `_mountSlot`; the native
    backend still text-coerced it to `createTextNode(h)` ("[object Object]").
    Fixed: the native backend tracks element-valued `const`/`let` bindings and
    routes a bare `{h}` child through `_mountSlot`, mirroring the JS path.

  No public API change; new cross-backend parity test only. native-equivalence
  suite 244/244 (unchanged), full compiler suite green, all three mechanisms
  bisect-verified (revert -> fail with the right error -> restore -> pass).

  Known orthogonal limitation (pre-existing, NOT introduced here, NOT a
  correctness bug): `{localArrowConst()}` whose body shadows via catch /
  nested-const emits different but both semantically-correct representations
  (JS inlines the arrow body; Rust binds the function reference). Outside the
  native-equivalence contract and out of scope; disclosed for honesty.

- [#686](https://github.com/pyreon/pyreon/pull/686) [`9a54705`](https://github.com/pyreon/pyreon/commit/9a54705c645ff2c3bee54fa8c6d411d1530b3187) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiler hardening sweep (10 systematic rounds — edge cases, miscompiles,
  memory, cross-backend). Two real correctness bugs fixed; two more proven,
  root-caused, and locked with self-discriminating tests (fixes scoped as
  follow-ups); the rest disproved and locked with contract/characterization
  tests so the verified behavior cannot silently regress.

  Fixed (behavior changes):

  - Scope-blind prop-derived inlining (silent miscompile + un-parseable emit).
    The reactive-props inlining pass substituted any identifier whose NAME
    matched a prop-derived const, with zero lexical-scope analysis. Idiomatic
    code reusing a short name (a / x / i / item) as a later callback parameter
    or nested local was MIS-COMPILED: a prop-derived const named the same as a
    ".map" arrow parameter produced an arrow whose parameter was rewritten to a
    member expression (un-parseable JS); a shadowing catch parameter likewise
    produced un-parseable output; a nested "const a = 7; return a" silently
    became "return props.x". The substitution is now lexically scope-aware
    (scopeBoundPropDerived plus a shadowed set threaded through the walk),
    mirroring the discipline the signal-auto-call pass already had. Genuine
    (non-shadowed) and transitive inlining is unchanged. Bisect-verified.

  - Raw C0 control bytes in source string/regex literals. The FNV-1a
    rocketstyleCollapseKey builder embedded literal NUL and SOH bytes as field
    separators (and a CLI ANSI module embedded a raw ESC), which classified the
    compiler's primary source as binary (grep/rg silently skip it) and made a
    cache-key separator silently mutable by formatters/editors. All replaced
    with byte-identical Unicode escape sequences; the emitted FNV key is
    provably unchanged. A repo-wide self-discriminating gate prevents
    reintroduction.

  Proven + locked (fixes scoped as tracked follow-ups, guarded by an it.fails
  spec that flips green-to-red the moment the fix lands):

  - JS-vs-Rust backend divergence: the native backend does not inline
    prop-derived consts used inside callback-nested JSX (the
    "const cls = props.t; items.map(i => <li class={cls}/>)" shape), so that
    ubiquitous pattern silently loses reactivity under the production
    (native-preferred) path. Root cause: collect_prop_derived_idents in
    native/src/lib.rs has no recursion arm for arrow/function/JSX nodes.

  - Element-valued const used as a bare JSX child is text-coerced
    (createTextNode(x), which renders [object Object]) instead of mounted, even
    though the compiler already lowered the const to a \_tpl(...) call and thus
    knows it is an element.

  No public API change. The new test suites add coverage only.

- [#689](https://github.com/pyreon/pyreon/pull/689) [`bbccaaf`](https://github.com/pyreon/pyreon/commit/bbccaaf3ec2f5dc3eed3e7195a09023fc59575d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiler hardening rounds 11–20 — two more real reactivity bugs fixed
  (bisect-verified), plus regression locks for two proven gaps.

  - R11 — signal auto-call was scope-blind. `autoCallSignals` inserted `()`
    after every active-signal-named identifier with a hand-rolled skip-list
    that did NOT cover callback parameter binding positions, and it walked the
    wrapped expression scope-blind. A destructured/plain callback param
    reusing a signal's name was wrongly auto-called:
    `const x = signal(0); [{x:1}].map(({x}) => <li>{x}</li>)` emitted
    `<li>{x()}</li>` — `x` is the map item (1) → `1()` runtime TypeError (the
    signal twin of the R2 prop-derived scope bug). Fixed: `findSignalIdents` is
    now block-accurate scope-aware (`scopeBoundSignals` + a `shadowed` set with
    enter/leave, mirroring R2's `findIdents`); legitimate non-shadowed signal
    reads still auto-call. The JS backend now converges onto the
    already-correct native backend (no new divergence).

  - R13 — native-backend R7 residual. The resolution gate `accesses_props`
    (native/src/lib.rs) plus `collect_pd_in_stmt`'s statement coverage skipped
    prop-derived refs nested inside a callback whose body is a
    while/switch/try/labeled statement, so the production-preferred native
    backend silently under-inlined (`class={c}`) where JS inlined
    `class={(props.x)}` — reactivity lost. Fixed by completing the native
    statement-walker coverage with the same `pd_minus` scope-filter discipline
    (no shadowing-clobber regression); validated against all 180
    native-equivalence tests + full suite, binary rebuilt, bisect-verified.

  - R12 — `transformJSX` emitted NO source map and its substitutions shift
    line counts (template emission expands one-line JSX into a multi-line
    `_tpl(...)` factory), and `@pyreon/vite-plugin` returned `{ code, map: null }`
    — so every runtime stack frame / debugger breakpoint in every Pyreon
    component mislocated app-wide. Fixed: `transformJSX_JS` now applies its
    existing disjoint `{start,end,text}` replacement set through MagicString
    (`update`/`appendLeft`) and the generated preamble via `prepend`;
    `toString()` is byte-identical to the prior concatenation (proven — the
    full ~1240-test suite + 180 native-equivalence tests assert exact emitted
    strings and stay green), while `generateMap()` yields a correct V3 map
    (`prepend` shifts every mapping by the preamble's line count, accounting
    for the line-shift). `@pyreon/vite-plugin` now returns that map. New
    `magic-string` direct dependency on `@pyreon/compiler` (already a
    transitive dep of the toolchain — +1 lockfile line, no new package in any
    install). Build-mode maps are exact; dev-mode HMR / signal-name injections
    add a small un-remapped offset (still vastly better than no map); the
    native backend still emits no map (its own scoped follow-up). Bisect-
    verified: neutralize the map production → the sourcemap specs fail while
    byte-identity stays green; restore → pass.

  Still locked (proven, not yet fixed — scoped follow-up, no behavior change
  here): R15 — a prop-derived-referencing element-valued const
  (`const el=<i class={cls}/>`) diverges between backends (JS inlines+
  duplicates the JSX reactively, native mounts the frozen const); carries a
  self-discriminating `it.fails` lock that flips the moment the semantics are
  unified.

  No public API change. New tests only for the locks; the two fixes change
  emitted code for the buggy shapes (correctness) and are byte-equivalent
  across backends for everything else (R20 adds a JS↔Rust equivalence sweep
  gate over the rounds-11–19 corpus).

- [#679](https://github.com/pyreon/pyreon/pull/679) [`24a063c`](https://github.com/pyreon/pyreon/commit/24a063ccfa2ef267927dfd68886be24c397ccd72) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `detectPartialCollapsibleShape` + `CollapsibleHandler` — PR 1 of the
  partial-collapse build (open-work [#1](https://github.com/pyreon/pyreon/issues/1)). Purely additive: a new exported
  detector for the `on*`-handler-only collapsible subset (literal dimension
  props + peeled event handlers). No production path calls it yet (the
  `tryRocketstyleCollapse` fallback + plugin scan land in a follow-up PR),
  so existing compiler behaviour is byte-unchanged.

- [#683](https://github.com/pyreon/pyreon/pull/683) [`a086769`](https://github.com/pyreon/pyreon/commit/a0867699bdeca87f34e60fef7aa867a75a24d815) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR 3 of the partial-collapse build (open-work [#1](https://github.com/pyreon/pyreon/issues/1)): `tryRocketstyleCollapse`
  falls back to `tryPartialCollapse` (PR 1's `detectPartialCollapsibleShape`)
  when the full `detectCollapsibleShape` bails, emitting `__rsCollapseH(...)`
  - a residual-handlers object (consumed by PR 2's `_rsCollapseH`) for the
    `on*`-handler-only subset. Purely additive — the full-collapse and
    non-collapse code paths are byte-identical (the only delta is the
    `if (!shape)` fallback line + a conditional `_rsCollapseH` import that is
    byte-identical when no partial site fired). Off by default; emits only
    when `collapseRocketstyle` is configured AND the plugin has resolved the
    partial site (the resolver/plugin-scan half is the follow-up PR).

## 0.19.0

### Minor Changes

- [#593](https://github.com/pyreon/pyreon/pull/593) [`5b69841`](https://github.com/pyreon/pyreon/commit/5b69841a6ab30963977e276d120c33d66682da23) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer>` inline form (v2) — closes 3 of the 4 scope gaps from PR [#587](https://github.com/pyreon/pyreon/issues/587):

  **Props on inline child** (gap 1)

  ```tsx
  // Before — bailed with no warning; runtime errored.
  <Defer when={open}>
    <Modal title="Confirm" size="md" />
  </Defer>

  // Now — compiler rewrites:
  <Defer when={open} chunk={() => import('./Modal').then((__m) => ({ default: __m.Modal }))}>
    {(__C) => <__C title="Confirm" size="md" />}
  </Defer>
  ```

  Props pass through verbatim into the render-prop body. The compiler only replaces the JSXIdentifier name (in opening AND closing tags) with `__C`; everything else (attrs, spread props, event handlers, nested children) survives unchanged.

  **Closure capture** (gap 2)

  ```tsx
  const open = signal(false)
  const count = signal(0)

  <Defer when={open}>
    <Modal count={count} onClose={() => open.set(false)} />
  </Defer>
  ```

  Works automatically once gap 1 is fixed — the render-prop arrow function lexically captures the surrounding scope, so `count` / `open` references resolve correctly at chunk-load time. No new code path; this falls out of preserving the child JSX verbatim.

  **Renamed imports** (gap 3)

  ```tsx
  // Before — bailed with `import-not-found` warning.
  import { Modal as M } from './Modal'
  <Defer when={open}><M /></Defer>

  // Now — compiler rewrites, extracting the ORIGINAL exported name from the chunk:
  <Defer when={open} chunk={() => import('./Modal').then((__m) => ({ default: __m.Modal }))}>
    {(__C) => <__C />}
  </Defer>
  ```

  `__m.Modal` — not `__m.M`. The chunk resolves the module's actual export, while the render-prop body uses `__C` (the render-prop binding).

  **Multi-specifier import handling** (drive-by bug fix)

  ```tsx
  import { Modal, OtherStuff } from './shared'
  // ... uses OtherStuff elsewhere ...
  ;<Defer when={open}>
    <Modal />
  </Defer>
  ```

  v1 would have removed the entire `import { Modal, OtherStuff }` declaration, breaking `OtherStuff`'s usage. v2 removes ONLY the `Modal` specifier — the import becomes `import { OtherStuff } from './shared'`. Sibling bindings stay intact. Handles both first-specifier and later-specifier cases.

  **Still NOT in this** (gap 4 — namespace imports)

  ```tsx
  import * as M from './Modal'
  ;<Defer>
    <M.Modal />
  </Defer> // — still bails
  ```

  Namespace imports with `JSXMemberExpression` children require a different rewrite path (the `_C` binding can't replace `M.Modal` since it's a member access, not an identifier). Not addressed in this PR — explicit form is the workaround.

  ## Verification
  - 16 unit tests in `defer-inline.test.ts` (3 new props tests + 2 renamed-imports tests + 2 multi-specifier tests in addition to the existing 9)
  - End-to-end via verify-modes — `examples/playground/src/pages/About.tsx` now uses inline `<Defer><DeferredFixture label="..." /></Defer>`, exercising prop-preservation through a real Vite build. The fingerprint `DEFER_INLINE_FIXTURE_PROP_LABEL_ABC987` must land in the route chunk (the render-prop body lives in the caller), NOT in the fixture chunk.
  - Bisect-verified: reverting `buildRenderPropBody` to a constant `{(__C) => <__C />}` (drops prop preservation) → cell fails with `fingerprint "DEFER_INLINE_FIXTURE_PROP_LABEL_ABC987" found in 0 chunks`. Restored → passes.

  1007 `@pyreon/compiler` tests pass.

- [#594](https://github.com/pyreon/pyreon/pull/594) [`e274fce`](https://github.com/pyreon/pyreon/commit/e274fceeb37d0893c7425463e443185388fce475) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer>` inline form (v3) — closes the last open scope gap: namespace imports.

  ```tsx
  // Before — bailed with `import-not-found`; user had to use the explicit form.
  import * as M from './Modal'
  <Defer when={open}><M.Modal /></Defer>

  // Now — compiler rewrites:
  <Defer when={open} chunk={() => import('./Modal').then((__m) => ({ default: __m.Modal }))}>
    {(__C) => <__C />}
  </Defer>
  ```

  The compiler recognises `<M.Modal />` as a depth-1 `JSXMemberExpression`, looks up `M` as an `ImportNamespaceSpecifier`, and rewrites:

  1. The chunk extracts `__m.Modal` (the JSX property — `Modal`) from the namespace's source module
  2. The full `M.Modal` JSX name is replaced with `__C` in both opening and closing tags
  3. The static `import * as M from './Modal'` is removed (when M isn't used elsewhere)

  Closes gap 4 from the v2 follow-up roadmap — every common import shape now works inline:

  - `import X from './X'` ✓ (v1)
  - `import { X } from './X'` ✓ (v1)
  - `import { X as Y } from './X'` ✓ (v2)
  - `import * as M from './X'; <M.X />` ✓ (v3, this PR)

  Plus: multi-specifier imports drop only the deferred binding (v2 drive-by fix).

  **Sub-gaps explicitly NOT closed by this PR:**

  - **Deeper member expressions** (`<M.Sub.Modal />`) — `analyzeChildElement` returns null for non-depth-1 member expressions. The Defer is left alone; runtime errors with "missing chunk" if mounted. Workaround: explicit form.
  - **Member access on a default-import** (`import M from './X'; <M.Modal />`) — semantically different (member access on a component, not a namespace bag). Compiler emits `defer-inline/unsupported-import-shape` warning so the author understands why the inline form is being skipped.
  - **Namespace bindings referenced elsewhere in the file** (`import * as M; const x = M.Settings; <Defer><M.Modal /></Defer>`) — bails with `defer-inline/import-used-elsewhere` (Rolldown would static-bundle the module on shared usage, making the dynamic import a no-op). Common shape; users hitting this need either the explicit form or to refactor the namespace import.

  ## Verification
  - **23 unit tests** in `defer-inline.test.ts` (7 new for v3 — basic rewrite + props on member-expression child + non-self-closing + 4 bail-out cases)
  - **Real-app verify-modes**: `examples/playground/src/pages/About.tsx` now uses BOTH the v2 prop-preservation shape (`<DeferredFixture label="..." />`) AND the v3 namespace shape (`<NS.NamespaceFixture />`). New fingerprint `DEFER_NAMESPACE_FIXTURE_MARKER_QRS456` asserts the namespace fixture lands in its own chunk.
  - **Bisect-verified**: disabling the `ImportNamespaceSpecifier` branch in `findImportFor` → fingerprint lands in `about-*.js` (the route chunk) instead of `NamespaceFixture-*.js`. Restored → passes. Grep for `TEMP BISECT` → clean.

  1014 `@pyreon/compiler` tests pass.

- [#611](https://github.com/pyreon/pyreon/pull/611) [`070a0ec`](https://github.com/pyreon/pyreon/commit/070a0ec687ad598cf15963e5615bb1d8c81933a3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Reactivity Lens (experimental)** — surface the compiler's already-computed reactivity analysis back to the author at the source.

  Pyreon's [#1](https://github.com/pyreon/pyreon/issues/1) silent footgun: whether code is reactive is invisible at the moment you write it. The compiler ALREADY decides this per-expression for codegen and discards the analysis. The Lens pipes it back.

  - `@pyreon/compiler`: additive opt-in `TransformOptions.reactivityLens` → `TransformResult.reactivityLens: ReactivitySpan[]` (emitted code byte-identical with it on/off; all existing compiler tests pass unchanged). New exports `analyzeReactivity()` / `formatReactivityLens()` + `ReactivityKind` / `ReactivitySpan` / `ReactivityFinding` types. `analyzeReactivity` merges the structural compiler facts with the existing `detectPyreonPatterns` footgun detectors under one taxonomy.
  - `@pyreon/lint`: the existing `--lsp` server gains an `inlayHintProvider` + `textDocument/inlayHint` handler rendering `live` / `static` / `live·prop` / `hoisted` ghost-text at each reactive/baked-once expression; footguns publish as `pyreon-lens` warning diagnostics. Adds a `@pyreon/compiler` dependency.

  JS-backend only (native Rust sidecar parity is a follow-up). The positive "this is live" claim is a faithful record of the codegen branch, not a heuristic — drift-gated + bisect-verified.

### Patch Changes

- [#622](https://github.com/pyreon/pyreon/pull/622) [`5fb461a`](https://github.com/pyreon/pyreon/commit/5fb461aaf9fcc8d2a624af1442f4db97fd7f33c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/compiler` onto the manifest-driven docs pipeline.

  `@pyreon/compiler` was the last core-layer package with NO `src/manifest.ts` — its `llms.txt` / `llms-full.txt` / MCP `api-reference.ts` surfaces did not exist at all (it was simply absent from every generated doc, and `get_api(compiler, …)` 404'd for the entire public surface including the Reactivity-Lens). This is the cause-level fix behind the "Lens docs enrichment" follow-up: the Lens couldn't be documented because the package it lives in wasn't on the pipeline.

  **Added** `packages/core/compiler/src/manifest.ts` via `defineManifest()` — 18 `api[]` entries (the full public surface from `src/index.ts`): `transformJSX`, `transformJSX_JS`, `analyzeReactivity`, `formatReactivityLens`, `detectReactPatterns`, `migrateReactCode`, `hasReactPatterns`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `auditTestEnvironment`, `formatTestAudit`, `auditIslands`, `formatIslandAudit`, `auditSsg`, `formatSsgAudit`, `transformDeferInline`, `generateContext`. Every entry carries an accurate `signature` + dense `summary`; the real foot-guns get `mistakes[]` (the dual-backend invisibility trap, the SSR-needs-`h()`-not-`_tpl()` trap, `knownSignals` cross-module seeding, the Lens asymmetric-precision contract, the enforced `fixable: false` invariant); `analyzeReactivity` / `formatReactivityLens` are flagged `stability: 'experimental'`; 3 package-level `gotchas` (dual backend, Lens is editor-only, detectors are not codemods).

  **Wiring:** added `@pyreon/manifest` as a `workspace:*` devDependency on `@pyreon/compiler` (matches the `@pyreon/lint` convention — `manifest.ts` is gen-docs-only, never imported by `src/index.ts`, so it's tree-shaken from the published `lib/`). Added the `// <gen-docs:api-reference:start/end @pyreon/compiler>` marker pair to `packages/tools/mcp/src/api-reference.ts` (core-layer slot, between `@pyreon/core` and `@pyreon/router`). `bun run gen-docs` regenerated the `llms.txt` bullet, the `llms-full.txt` `## @pyreon/compiler` section, and the 18-entry MCP api-reference region; updated the hand-prose `## Core Framework` count 6 → 7.

  **No runtime or API change** — purely additive doc-pipeline metadata. `gen-docs --check` in sync; lint 0 errors; typecheck clean (compiler + mcp); compiler 1053 tests, mcp 497, manifest 135 all green; `check-manifest-depth` passes (compiler enters at port-grade density and is intentionally NOT added to `LOCKED` — it's the visible migration backlog, not yet at flagship density). New `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + the experimental-flag and foot-gun-catalog assertions locally in addition to the CI `Docs Sync` gate.

- [#630](https://github.com/pyreon/pyreon/pull/630) [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: make `pyreon doctor` objective + close the real first-party findings it then surfaced

  `pyreon doctor` reported a meaningless **F (score 55, 987 errors)** because
  its `lint` / `react-patterns` / `pyreon-patterns` gates scanned the WHOLE
  repo: example apps (intentionally framework-idiomatic, incl. react-compat
  demos), `e2e/`/`docs/`/`scripts/`, detector test-fixtures (which
  _deliberately_ contain anti-patterns so the detectors can be tested), and
  the `*-compat` packages (whose public API IS React/Vue/etc. by design).
  ~705/987 errors were examples + fixtures; the rest a never-CI-enforced
  advisory backlog or by-design.

  **Objectivity (the deliverable):** the three gates now audit ONLY
  first-party published source — `packages/<cat>/<pkg>/src/**`, excluding
  tests/fixtures/`.d.ts` — via pure, unit-tested predicates
  (`isFirstPartySourceFile` / `isCompatPackageFile`); `react-patterns`
  additionally skips `*-compat` src (a React-API shim containing `useState`
  is a definitional false positive). Errors **987 → 86**.

  **Detector precision (false positives are the antithesis of objective):**

  - `@pyreon/compiler` `dot-value-signal`: now requires the receiver to be a
    tracked signal binding — no longer flags `input.value` / `cell.value` /
    `o.value` (17 FPs; bisect-verified).
  - `@pyreon/lint` `no-window-in-ssr`: recognizes field-captured typeof
    (`this.isSSR = typeof document === 'undefined'`) and function-head
    early-return guards covering nested closures (bisect-verified).
  - `@pyreon/lint` `no-bare-signal-in-jsx`: now supports `exemptPaths`
    (consistent with the other exemptable rules) — render-function
    primitives read signals in JSX _attribute_ positions which the compiler
    `_rp()`-wraps; the text-position heuristic over-fired there.

  **Genuine first-party SSR bugs fixed** (the rule correctly did NOT silence
  these — cross-function/method guards aren't lexically traceable):

  - `@pyreon/head` `createNewTag` — added `typeof document` guard.
  - `@pyreon/styler` `Sheet.mount()` — in-method `if (this.isSSR) return`.
  - `@pyreon/hotkeys` `detachListener` — `typeof window` guard.
  - `@pyreon/flow` flow-component — guarded `new ResizeObserver` with
    `typeof ResizeObserver === 'function'`.
  - `@pyreon/core` lifecycle — renamed a local `location` shadowing the
    browser global (hygiene; also removed an SSR-analysis false positive).

  **Curated `.pyreonlintrc.json`** exemptions (with rationale) for
  genuinely-non-SSR-runtime surfaces: `@pyreon/compiler` (build-time Node)
  and `*-compat` (DOM-runtime framework adapters, consistent with the
  existing `runtime-dom` exemption) for `no-window-in-ssr`; `*-compat` for
  `dev-guard-warnings` (intentional user-facing "[Pyreon] X not supported"
  guidance that must reach prod).

  **Result: errors 987 → 1.** The single remaining `no-window-in-ssr` in
  `@pyreon/ui-core` (`_isBrowser && matchMedia(...)`) is provably SSR-safe
  (short-circuit; `_isBrowser` is a `typeof`-AND const) — a documented
  known rule-precision limitation, left visible (NOT exempted: silencing it
  would hide future _real_ ui-core SSR bugs — anti-objective).

  Verified: 8 touched packages, 3091 unit tests pass; typecheck clean;
  full-repo `oxlint` 0 errors; e2e 127 specs pass (default 92 +
  ui-regression 26 + app-showcase 9); each detector change bisect-verified.

- [#644](https://github.com/pyreon/pyreon/pull/644) [`6472de0`](https://github.com/pyreon/pyreon/commit/6472de00ffdbcff1fd453c125c404b75fc5cc46d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Release pipeline: `scripts/publish.ts` now resolves `workspace:` ranges in `optionalDependencies` (previously only `dependencies` / `peerDependencies` / `devDependencies` were resolved).

  `@pyreon/compiler` is the only package using `optionalDependencies` — its 7 per-platform native-binary packages (`@pyreon/compiler-<triple>`). Because that 4th field was never passed through `resolveWorkspaceDeps()`, `@pyreon/compiler@0.18.0` shipped to npm with `optionalDependencies: { "@pyreon/compiler-darwin-arm64": "workspace:^", … }` — the literal pnpm/bun workspace protocol. Effect: `npm i @pyreon/compiler@0.18.0` **hard-fails for every consumer** with `EUNSUPPORTEDPROTOCOL: Unsupported URL Type "workspace:"` — npm rejects the manifest while parsing, before it can skip an _optional_ dependency. The 0.18.0 compiler is therefore uninstallable standalone (and the 7 native binaries it points at can never resolve).

  Fix is the missing 4th field plus a defense-in-depth guard: after building the resolved manifest, `publish.ts` scans every dependency field and **hard-fails before write/publish** if any `workspace:` range remains — so a future package.json field added without updating the resolve list can't silently ship another broken release (exactly how `optionalDependencies` slipped through). A broken publish is immutable and unrecoverable, so the gate must be pre-publish.

  Bisect-proven against the real `packages/core/compiler/package.json`: before → 7× `workspace:^`; after → 7× `^0.18.0`; guard passes on resolved input and exits 1 on any residual `workspace:`. npm 0.18.0 is immutable and stays broken (deprecate it); this makes the next release's `@pyreon/compiler` installable.

- [#645](https://github.com/pyreon/pyreon/pull/645) [`0408e47`](https://github.com/pyreon/pyreon/commit/0408e475e63770996eff17bfb6ac318e89c45df4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Release pipeline: fix `release-native.yml` OIDC trusted publishing — remove the `.npmrc` that defeated it.

  The Publish job correctly had no `NODE_AUTH_TOKEN`, but `actions/setup-node` was still invoked with `registry-url: 'https://registry.npmjs.org'`. setup-node writes a project `.npmrc` containing `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}` **whenever `registry-url` is set** — with no token in the env that line resolves to an empty `_authToken=`. npm then sees explicit (empty) registry auth and **skips the OIDC trusted-publishing exchange entirely**, so `npm publish` returns `404` on the PUT even when the package's trusted publisher is configured correctly. Provenance still signed (it uses the GitHub OIDC id-token directly, independent of npm registry auth), which masked the root cause and made the v0.18.0 native-publish failures look like an npmjs.com config problem.

  Fix:

  - Remove `registry-url:` from the `setup-node` step (no `.npmrc` auth line is written → npm performs the token-free OIDC exchange).
  - Add an "Ensure npm supports OIDC trusted publishing" step (`npm install -g npm@latest`) — npm's native token-free trusted publishing landed in 11.5.1; Node 24's bundled npm can be older (24.x shipped 11.3.x).
  - Belt-and-suspenders `rm -f` of any stray `.npmrc` (repo checkout / cached home) immediately before `npm publish`.
  - Tightened the in-workflow comment to the exact trusted-publisher identity (`pyreon/pyreon` / `release-native.yml` / no environment) and the precise meaning of a 404.

  YAML validated (parses; `setup-node.with` is now `{ node-version: 24 }` only; publish steps in correct order). This unblocks token-free native-binary publishing for the next release tag — no manual bootstrap needed once it lands (assuming the per-package trusted-publisher records match the identity above).

- [#633](https://github.com/pyreon/pyreon/pull/633) [`7e0fe1a`](https://github.com/pyreon/pyreon/commit/7e0fe1a4f7cbb68f7647d85bef843de90d04d506) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler): `query-options-as-function` detector — makes the @pyreon/query best-practice proactive in MCP `validate`

  `[#632](https://github.com/pyreon/pyreon/issues/632)` shipped `pyreon/query-options-as-function` as an opt-in `@pyreon/lint`
  rule — **reactive**: an AI agent only sees it after running
  `pyreon doctor` / `pyreon-lint`. This adds the same check as a
  `detectPyreonPatterns` code in `@pyreon/compiler`, so the MCP `validate`
  tool flags it **proactively** — an agent calling `validate({ code })`
  while writing sees the fix (`useQuery(() => (...))`) before the code is
  ever committed. Closes the genuine functional gap (proactive AI-fix),
  not just more coverage.

  - New `PyreonDiagnosticCode: 'query-options-as-function'`. Fires on an
    object-literal first arg to `useQuery` / `useInfiniteQuery` /
    `useQueries` / `useSuspenseQuery`. `useMutation` excluded by design
    (imperative — plain object is correct); identifier/call args stay
    silent (statically unprovable). `fixable: false` (the documented
    invariant — no `migrate_pyreon` tool yet).
  - Wired into the AST dispatch + the `hasPyreonPatterns` regex pre-filter.
  - Shares one `[detector: query-options-as-function]` tag in
    `.claude/rules/anti-patterns.md` with the lint rule (the
    `detector-tag-consistency` drift guard enforces the loop; [#632](https://github.com/pyreon/pyreon/issues/632)'s
    entry used the wrong tag form — corrected here).

  Bisect-verified (neuter → 2 FIRES specs fail, restore → 73/73 pass).
  `@pyreon/compiler` suite + the MCP `validate` zero-false-positive guard
  green. Docs: CLAUDE.md detector list 14 → 15.

- [#618](https://github.com/pyreon/pyreon/pull/618) [`c5b2ea2`](https://github.com/pyreon/pyreon/commit/c5b2ea2fe0df3f52b2af21e0d79b1e391ca9fad5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `props-destructured-body` static detector to `detectPyreonPatterns`
  — the body-scope companion to `props-destructured`. It flags
  `const { x } = props` written synchronously in a component body, the
  reactivity footgun the parameter-destructure detector explicitly did
  NOT cover (previously a documented "lightweight AST can't do this"
  cliff; the TS-compiler-API detector resolves it with scope tracking).

  Precision (zero-false-positive priority): only PascalCase JSX-rendering
  components; only `= props` where `props` is the bare first-parameter
  identifier (unwrapped through `as` / `satisfies` / `!` / parens); the
  walk does NOT descend into nested functions (a destructure inside a
  handler / `effect` / returned accessor re-reads `props` per invocation
  and is reactivity-correct). Surfaces through the MCP `validate` tool and
  `pyreon doctor` alongside the other Pyreon detectors.

- [#616](https://github.com/pyreon/pyreon/pull/616) [`6581f07`](https://github.com/pyreon/pyreon/commit/6581f073293a72360fe9391990d08316e0dc5b4b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reactivity Lens — Phase 3: Rust-backend sidecar parity. The native
  napi-rs binary now emits the `reactivityLens` span sidecar from the
  same 6 codegen-decision sites as the JS path, gated by the same opt-in
  `TransformOptions.reactivityLens` flag. Purely additive — emitted code
  is byte-identical with the option on or off, on both backends — so the
  ~80% of users on the native path get the editor lens too. JS↔Rust
  span-set parity + the additive guarantee are gated by the new
  `compareLens` cross-backend equivalence block (bisect-verified).

## 0.18.0

### Minor Changes

- [#587](https://github.com/pyreon/pyreon/pull/587) [`f35e69b`](https://github.com/pyreon/pyreon/commit/f35e69b2ab53474ecf0ffb792866bc27215b68c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer>` now supports inline children — the compiler extracts the subtree into a proper chunk automatically.

  **Before (v1, PR [#585](https://github.com/pyreon/pyreon/issues/585))** — explicit `chunk` prop required:

  ```tsx
  <Defer chunk={() => import('./ConfirmModal')} when={open}>
    {(Modal) => <Modal onClose={() => setOpen(false)} />}
  </Defer>
  ```

  **After (this PR)** — inline children, compiler does the chunking:

  ```tsx
  import { Modal } from './ConfirmModal'

  ;<Defer when={open}>
    <Modal />
  </Defer>
  ```

  The compiler (`@pyreon/compiler`'s new `transformDeferInline`) detects `<Defer>` JSX with no `chunk` prop and a single bare component child, looks up that component's import, rewrites the JSX to use an explicit `chunk={() => import('./path')}` prop, and removes the static import so Rolldown actually emits a separate chunk.

  ## v1 scope (this PR)
  - Single Defer JSX element per file (multiple Defers in one file each get their own transform pass — works fine)
  - Child must be a single self-closing component element with **no props** (`<Modal />` ✓; `<Modal title="hi" />` falls back to the explicit form)
  - Named or default imports only — renamed imports (`{ Modal as M }`) and namespace imports (`* as M`) bail with a warning, user falls back to explicit form
  - The imported binding must NOT be used outside the Defer subtree (Rolldown would static-bundle the module and the dynamic import becomes a no-op; the compiler warns and bails when this is detected)
  - JS-fallback compiler path only — Rust compiler parity is a follow-up

  When the transform bails on any of the above, the user sees a soft warning at compile time. The `<Defer>` element is left unchanged; runtime then errors at chunk-load time because `chunk` is missing, prompting the user to use the explicit form.

  ## What's NOT in this PR
  - Closure capture (passing `count` signals or local state to the inline child) — requires prop-extraction analysis
  - Rust compiler implementation — JS fallback only
  - HMR for the synthetic chunk module — relies on Rolldown's standard dynamic-import HMR
  - TypeScript type-narrowing for the inline form — `<Defer>`'s props still type-check the explicit form; inline form passes through without type-narrowing the chunk relationship

  ## How it composes

  The transform runs in `@pyreon/vite-plugin`'s `transform()` hook BEFORE `transformJSX()`. By the time the JSX→runtime transform sees the source, the inline form has already been rewritten into the explicit chunk-prop form. No special-casing in the runtime, no new VNode shape, no new bundler hook — just AST rewriting before the existing pipeline.

  Verified via 13 unit tests (`@pyreon/compiler/src/tests/defer-inline.test.ts`) covering:

  - Basic rewrites: named/default imports, on="visible" / when={signal} triggers, props preservation
  - Bail-outs: chunk already provided, binding used elsewhere, child not imported, child has props, multiple children, syntax errors
  - Multi-Defer files: two independent Defers in one file get rewritten independently

  1004 `@pyreon/compiler` tests pass (13 new + 991 existing — no regressions).

  Depends on PR [#585](https://github.com/pyreon/pyreon/issues/585) (the runtime `<Defer>` primitive). Won't be useful until that merges.

## 0.17.0

### Patch Changes

- [#584](https://github.com/pyreon/pyreon/pull/584) [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Preserve reactive props through component-JSX spread + framework prop pipelines.

  **Bug class.** Pyreon's reactive-prop contract is that `<Comp prop={signal()}>` compiles to `h(Comp, { prop: _rp(() => signal()) })` and `mount.ts:makeReactiveProps` converts `_rp`-branded thunks into property GETTERS on the props object. Any prop-pipeline step that VALUE-COPIES `props[key]` (plain assignment, spread, or `Object.assign`) fires the getter at HOC setup time — outside any tracking scope — and stores the resolved value as a static data property. Every downstream JSX accessor reading `props.x` then sees the captured-once value, never re-subscribing to the underlying signal.

  **Two layers of fix:**

  1. **Compiler-level (closes the bug class for all consumers, including user code).** Both the JS compiler (`src/jsx.ts`) and the Rust native binary (`native/src/lib.rs`) now wrap component-JSX spread arguments with the new `_wrapSpread(...)` helper from `@pyreon/core`. `<Comp {...source}>` compiles to `jsx(Comp, { ..._wrapSpread(source) })` — `_wrapSpread` replaces getter descriptors with `_rp`-branded thunks, so the JS-level spread carries function values (no getters fire), and `makeReactiveProps` converts them back to getters on the consumer side. Fast path: when `source` has no getter descriptors, `_wrapSpread` returns the source unchanged — zero overhead for the 99% of spread sources that don't carry reactive props. Lowercase-tag (DOM) spreads route through the template path's `_applyProps` (already reactive) and skip the wrap.

  2. **Framework-level (closes every observed leak site in shipped packages):**
     - `@pyreon/rocketstyle` — `removeUndefinedProps` + `mergeDescriptors` (new helper in `utils/attrs.ts`) replace 3 spread sites in `rocketstyleAttrsHoc.ts` and `rocketstyle.ts`'s `mergeProps`. `finalProps.ref` / `$rocketstyle` / `$rocketstate` writes use `Object.defineProperty` (handles getter-only descriptors).
     - `@pyreon/styler` — `buildProps` in `forward.ts` copies descriptors via `copyDescriptor` instead of value-reads.
     - `@pyreon/ui-core` — `omit` / `pick` in `utils.ts` copy descriptors.
     - `@pyreon/elements` — Wrapper's `buildStyledProps` builds props via descriptor-preserving copy and forwards `ref` / `as` / extras via `Object.defineProperty`.
     - `@pyreon/core` — `jsx-runtime.ts`'s `jsx()` has a slow path that preserves descriptors when `props` arrives with getters (for direct `h()` callers).
     - `@pyreon/runtime-dom` — `applyProps` in `props.ts` detects getter descriptors and wraps the write in `renderEffect`.

  **Bisect-verified at TWO layers:**

  - **Unit / browser**: `packages/ui-system/rocketstyle/src/__tests__/reactive-props-preservation.test.ts` (9 specs) + the new `rocketstyle.browser.test.tsx` spec covering the full pipeline. Reverting any of the 4 leak-site fixes individually fails the relevant spec with `expected 'count: 1' to be 'count: 0'`.
  - **Real-Chromium e2e**: `e2e/ui-showcase-regression.spec.ts:793 — signal-driven prop on Button updates the DOM on flip` exercises a rocketstyle Button with a `title={\`count: \${count()}\`}` prop fed by a signal. Reverting the compiler-level fix (`packages/core/compiler/src/jsx.ts`+`native/src/lib.rs`+ rebuilding the Rust binary) → spec fails with`unexpected value "count: 0"` after click — proving the spread reactivity contract holds end-to-end through the entire prop pipeline (rocketstyle attrs HOC → styler buildProps → Element Wrapper → runtime-dom applyProps).

  **No public API breakage.** `_wrapSpread` is an internal compiler-emitted helper; users never call it directly. Framework-internal helpers (`mergeDescriptors` in rocketstyle, `copyDescriptor` in styler, etc.) are not exported. The only public surface change is that getter-shaped reactive props now survive every framework boundary — i.e. the reactive-prop contract finally works as documented.

## 0.16.0

## 0.14.0

### Minor Changes

- [#274](https://github.com/pyreon/pyreon/pull/274) [`aa8e61b`](https://github.com/pyreon/pyreon/commit/aa8e61b873b7d42c60a613f57841a75293080c8a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rewrite the reactive JSX transform in Rust (napi-rs) for 3.7-8.9x faster compilation. The native binary auto-loads when available, falling back to the JS implementation transparently. All 527 tests pass across both backends.

- [#311](https://github.com/pyreon/pyreon/pull/311) [`602446b`](https://github.com/pyreon/pyreon/commit/602446bb49e6ea95fe9d2dbc7774bbf9a66da80d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Test-environment audit (T2.5.7) — scans every `*.test.ts(x)` under `packages/` for mock-vnode patterns (the PR [#197](https://github.com/pyreon/pyreon/issues/197) bug class: tests that construct `{ type, props, children }` literals or a custom `vnode()` helper instead of going through the real `h()` from `@pyreon/core`). Classifies each file as HIGH / MEDIUM / LOW based on the balance of mock literals, helper definitions, helper call-sites, real `h()` calls, and the `@pyreon/core` import.

  Scanner lives in `@pyreon/compiler` (`auditTestEnvironment`, `formatTestAudit`) so both `@pyreon/mcp` and `@pyreon/cli` can use it without pulling in each other.

  - **MCP**: new `audit_test_environment` tool. Options `minRisk` (default `medium`) and `limit` (default 20). Scans 400+ test files in ~50ms.
  - **CLI**: `pyreon doctor --audit-tests` appends the audit output. `--audit-min-risk high|medium|low` to filter. Honors `--json` for machine-readable output.

- [#307](https://github.com/pyreon/pyreon/pull/307) [`4638c27`](https://github.com/pyreon/pyreon/commit/4638c2761ec34b1102a36c4675cfcfa805c2168c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pyreon-specific anti-pattern detector for the MCP `validate` tool (T2.5.2). `@pyreon/compiler` exports a new `detectPyreonPatterns(code, filename)` AST walker catching 9 "using Pyreon wrong" mistakes — `for-missing-by` / `for-with-key` on `<For>`, `props-destructured` at component signatures, `process-dev-gate` (dead code in Vite browser bundles), `empty-theme` no-op chains, `raw-add-event-listener` / `raw-remove-event-listener`, `date-math-random-id` ID schemes, and `on-click-undefined`. `@pyreon/mcp`'s `validate` tool now merges these diagnostics with the existing React detector output, sorted by source line. Every detected pattern is grounded in `.claude/rules/anti-patterns.md` — each bullet there carries a `[detector: <code>]` tag so contributors see what runs statically vs what remains doc-only.

- [#296](https://github.com/pyreon/pyreon/pull/296) [`83aa9ab`](https://github.com/pyreon/pyreon/commit/83aa9abbc52d423dfc9d45a3b0a4e048b161186d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Auto-call signals and computeds in JSX — plain JS syntax for reactivity. `const count = signal(0); <div>{count}</div>` compiles to `<div>{() => count()}</div>`. Scope-aware (shadowed variables not auto-called), cross-module (Vite plugin pre-scans exports), import-type-safe, computed-aware. 527 tests.

## 0.13.0

## 0.12.15

## 0.12.14

## 0.12.13

## 0.12.12

## 0.12.11

## 0.7.2

## 0.7.1

## 0.7.0

## 0.6.0

## 0.5.7

## 0.5.6

## 0.5.4

## 0.5.3

## 0.5.2

## 0.5.1

### Patch Changes

- Unify project scanner into @pyreon/compiler, fix JSX type declarations for published packages, update dependencies, and resolve build compatibility with rolldown 1.15.0.

## 0.5.0

### Minor Changes

- ### New packages
  - `@pyreon/cli` — project doctor command that detects React patterns (className, htmlFor, React imports) and auto-fixes them for Pyreon
  - `@pyreon/mcp` — Model Context Protocol server providing AI tools with project context, API reference, and documentation

  ### Features
  - **JSX type narrowing** — added `JSX.Element`, `JSX.ElementType`, and `JSX.ElementChildrenAttribute` for full TypeScript JSX compatibility
  - **Callback refs** — `ref` prop now accepts `(el: Element) => void` in addition to `{ current }` objects
  - **React pattern interceptor** (`@pyreon/compiler`) — AST-based detection and migration of React patterns to Pyreon equivalents
  - **Vite plugin context generation** — automatically generates `pyreon-context.json` and `llms.txt` during dev/build
  - **MCP server tools** — `get-context`, `lookup-api`, `diagnose-error`, `suggest-migration` for AI-assisted development

## 0.4.0

## 0.3.1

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

## 0.2.1

### Patch Changes

- Release 0.2.1
  - feat(vite-plugin): add `compat` option for zero-change framework migration
  - fix: resolve `workspace:^` dependencies correctly during publish
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

## 0.2.0

### Minor Changes

- Release 0.2.0
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option for Vite 8
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

## 0.1.1
