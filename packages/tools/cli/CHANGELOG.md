# @pyreon/cli

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/lint@0.64.0
  - @pyreon/compiler@0.64.0

## 0.63.0

### Minor Changes

- [#5886](https://github.com/pyreon/pyreon/pull/5886) [`389a6ed`](https://github.com/pyreon/pyreon/commit/389a6ed807396cd027ab2050a353ad4b868ddafb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The sides of a border and the corners of a radius have one name each, the one of CSS. 0.62 takes both names for most of them:

  | Before                                                                     | Now                                                  |
  | -------------------------------------------------------------------------- | ---------------------------------------------------- |
  | `borderWidthTop`, `borderStyleTop`, `borderColorTop` (and the other sides) | `borderTopWidth`, `borderTopStyle`, `borderTopColor` |
  | `borderWidthX`, `borderWidthY` (and style, colour)                         | `borderXWidth`, `borderYWidth`                       |
  | `borderRadiusTopLeft` (and the other corners)                              | `borderTopLeftRadius`                                |
  | `borderRadiusTop` (and the other sides)                                    | `borderTopRadius`                                    |

  The old names draw nothing. They are a type error that names the right key, also in the base look of a component, where a key of your own is still fine, and in development the console says the same.

  **A side wins over the whole in any order,** as `paddingTop` does with `padding`:

  ```ts
  .theme({ borderTopWidth: 0, borderWidth: 1 })
  // 0.62: a line on all four sides, because `borderWidth` comes later
  // now:  no line on top, in both orders
  ```

  **Every key writes its own declaration** where it stands. Of a whole and its sides one value was made, for `padding`, `margin`, `inset`, `borderWidth`, `borderRadius` and the others. So these work now, and the browser no longer drops the whole declaration:

  ```ts
  .theme({ padding: '4px 8px', paddingTop: 2 })
  .theme({ borderColor: 'red', borderBottomColor: 'inherit' })
  .theme({ borderRadius: 32, borderTopLeftRadius: '30% 35%' })
  ```

  **Changed:** between a physical side and a logical one the later key wins, as for all other keys. `{ paddingTop: 1, paddingInlineStart: 5, paddingLeft: 8 }` has 8 on the left. It had 5, because `paddingLeft` was written with `paddingTop`.

  `cpseStyled` gives a component another class when its rules change, for a side that comes and goes or another CSS variable: `styles={() => ({ padding: 8, paddingTop: open() ? 16 : undefined })}`.

  In `cpseStyled` a side stays on top of a whole that changes at the next breakpoint: `{ padding: [8, 16], paddingTop: 2 }` has 2 on top at every width.

  About 55 more CSS properties have a key, among them `pageBreakBefore`, `strokeColor`, `hangingPunctuation`, `maskBorder`, `columnWrap` and `caretShape`.

  **Changed:** a value that a component keeps in its theme for its own styles is written as CSS too if its name is one of the new keys. These are: `animationTrigger`, `borderShape`, `borderBlockStartRadius`, `borderBlockEndRadius`, `borderInlineStartRadius`, `borderInlineEndRadius`, `caretAnimation`, `caretShape`, `colorRendering`, `columnHeight`, `columnWrap`, `flexLineCount`, `fontSynthesisPosition`, `frameSizing`, `hangingPunctuation`, `interactivity`, `interestDelay` with `Start` and `End`, `linkParameters`, `maskBorder` with `Outset`, `Repeat`, `Slice`, `Source` and `Width`, `pageBreakBefore`, `pageBreakAfter`, `pageBreakInside`, `readingFlow`, `readingOrder`, `scrollAxisLock`, `scrollInitialTarget`, `scrollMarkerGroup`, `scrollTargetGroup`, `speakAs`, `strokeColor`, `textFit`, `textSpacingTrim`, `timelineTrigger` with `Name`, `Source` and the ranges, `triggerScope`, `viewTransitionScope`, `windowDrag`, and the names for more than one side: `borderXWidth` and `borderYWidth`, the same for style and colour, `borderTopRadius`, `borderBottomRadius`, `borderLeftRadius` and `borderRightRadius`. Use a name of your own, such as `markerStrokeColor`.

  `WebkitLineClamp`, `MozAppearance`, `lineClamp`, `boxOrient` and `fontSmooth` never drew anything. They are a type error now. In development the console names a key that draws nothing and says what to write, here `'-webkit-line-clamp'`.

  Upgrade: codemod unistyle-css-names — it renames the keys in the styles of your components and lists what may be something else, a style with both names, and a side written before the whole. Rename a value of your own that has one of the new names by hand.

### Patch Changes

- [#5848](https://github.com/pyreon/pyreon/pull/5848) [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon check --fix` and `pyreon doctor --fix` no longer rewrite React code to signals in an app with `pyreon({ compat })`. React is what such an app is written in, so its hooks, `className` and `onChange` are no findings there either. The commands read the option in the Vite config. A package without one goes by the compat package in its `package.json`.

  A file that begins with `/** @jsxImportSource @pyreon/core */` is still checked and migrated. One that begins with `/** @jsxImportSource @pyreon/react-compat */` stays as it is in any project.

- [#5888](https://github.com/pyreon/pyreon/pull/5888) [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page hydrates in the colour mode the server used. `useColorMode()`, `<PyreonUI mode="system">` and zero's `resolvedColorMode()` give the server's mode while the page hydrates and the mode of the browser before the next paint, so on a dark system the first render agrees with the HTML: elements stay, with their focus and what was typed in them. The same holds for a part that hydrates later, for example an island. On a system with the mode of the server nothing runs twice, and a page that is only mounted in the browser has the mode of the browser from the start.

  On a server the whole framework follows zero's theme of the request: with `setColorMode('dark')` or `setSSRColorModeDefault('dark')`, `useColorMode()` and `<PyreonUI mode="system">` render dark too. A page that is not light says so with `<meta name="pyreon-color-mode" content="dark">` in its head. There is no new script, so a content security policy needs no change.

  Upgrade: manual — read the mode where it can follow, and in a zero app without dark styles set it to light.

  A read of the mode in the body of a component runs once. It has the mode of the browser, as before, and can differ from the HTML of the server. This holds for `mode()` itself and not for a `computed` over it: such a value has the server's mode until the page has hydrated. Read the mode where it can follow:

  ```tsx
  const mode = useColorMode()

  // once, when the component is created
  const icon = mode() === 'dark' ? 'moon' : 'sun'

  // follows
  const icon = () => (mode() === 'dark' ? 'moon' : 'sun')
  ```

  In a zero app `resolvedColorMode()` follows the system without `initColorMode()` or a `<ColorModeToggle>` too; it was `light` there. An app without dark styles calls `colorMode.set('light')` when it starts.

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

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`78109be`](https://github.com/pyreon/pyreon/commit/78109be587eff3fea42b61eac84cada8b20450ce), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`389a6ed`](https://github.com/pyreon/pyreon/commit/389a6ed807396cd027ab2050a353ad4b868ddafb), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/compiler@0.63.0
  - @pyreon/lint@0.63.0
  - @pyreon/native-compiler@0.63.0

## 0.62.0

### Minor Changes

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

- [#5805](https://github.com/pyreon/pyreon/pull/5805) [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onUpdate()` and `onErrorCaptured()` leave `@pyreon/core`. An `effect()` and an `<ErrorBoundary>` do what they were for, and every app gets smaller.

  `onUpdate()` ran only when an `effect()` of the component had run again, not when only the page changed. The `effect()` itself can do the work. What needs the page as it is after the change starts in `onMount()` and waits for `nextTick()`:

  ```tsx
  onMount(() => {
    effect(() => {
      messages()
      nextTick().then(() => list.current?.lastElementChild?.scrollIntoView())
    })
  })
  ```

  `onErrorCaptured()` heard only of errors while a component was created. An `<ErrorBoundary>` also takes the errors of an update:

  ```tsx
  <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Try again</button>}>
    <Chart />
  </ErrorBoundary>
  ```

  - To report errors and show nothing, use `registerErrorHandler()`.
  - `onUpdated()` and `onErrorCaptured()` of `@pyreon/vue-compat` stay. `onUpdated()` outside the `setup()` of a component now says so in development and does nothing; there it used to follow the effects of a Pyreon component.
  - A scope of `effectScope()` no longer has `addUpdateHook()` and `notifyEffectRan()`, and the type `LifecycleHooks` has only `mount` and `unmount`.

  Upgrade: codemod core-update-hooks — it lists each use of `onUpdate` and `onErrorCaptured` with what takes its place, and rewrites nothing. The type checker names a use of `addUpdateHook`, `notifyEffectRan` or the two fields of `LifecycleHooks`: use an `effect()` in the scope.

- [#5731](https://github.com/pyreon/pyreon/pull/5731) [`28dbe37`](https://github.com/pyreon/pyreon/commit/28dbe3725f925018aeab19d1968f41bfb4ad44fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` works in a workspace with a version catalog. With `"@pyreon/core": "catalog:"` in the packages, one run in the root raises the versions in the catalog and migrates the code of every package:

  ```bash
  npx @pyreon/cli@latest upgrade --to 0.62.0          # dry run
  npx @pyreon/cli@latest upgrade --to 0.62.0 --write
  ```

  - It reads the catalogs of Bun (root `package.json`) and pnpm (`pnpm-workspace.yaml`), also named ones (`catalog:next`). In the YAML file only the versions change; comments and quotes stay.
  - Packages with versions of their own are raised in the same run. Each package is migrated from the version it is on, and the report says which one that is.
  - In the folder of one package, the command prints the one to run in the root.

  With `--json`, each entry of `changes` now also has the `file` it is in.

  A workspace without a catalog works as before: the command raises one package, and names the others.

  Upgrade: none

### Patch Changes

- [#5779](https://github.com/pyreon/pyreon/pull/5779) [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - "X is not installed" is said only when X is not installed. Before, every failure to load an optional package gave this message and an install command that did not help. Now the real error is shown, for example for a `sharp` whose binary is for another platform, a `docx` chunk that is gone after a deployment, or a package that Vite needs. When the package is missing, the original error is in `cause`.

  In `zero`, a picture that `sharp` cannot draw was reported as "sharp not installed" too. A damaged favicon source or a wrong background of an OG image is now named together with the reason. The build goes on as before.

  Upgrade: none

- [#5728](https://github.com/pyreon/pyreon/pull/5728) [`b684a7a`](https://github.com/pyreon/pyreon/commit/b684a7aa8cb7309b50f5e2a4556df065f49d305f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` lists a change that you make in one place once. The codemod `one-name-per-concept` printed a line for each place an object with an old name goes to, so one helper function could fill the list with hundreds of lines. It now prints the line of the member to rename, with the number of places and the first three of them:

  ```text
  src/http.ts:2: `timeout` of `via()` is `timeoutMs` where it goes: rename it here, and what else reads it. Seen in 187 places: src/venues.ts:12, src/venues.ts:31, src/week.ts:8 … (one-name-per-concept)
  ```

  The same holds for a type of your own that a renamed result goes into.

  Upgrade: none

- Updated dependencies [[`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/compiler@0.62.0
  - @pyreon/native-compiler@0.62.0
  - @pyreon/lint@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.61.1
  - @pyreon/native-compiler@0.61.1
  - @pyreon/lint@0.61.1

## 0.61.0

### Patch Changes

- [#5652](https://github.com/pyreon/pyreon/pull/5652) [`d8f7019`](https://github.com/pyreon/pyreon/commit/d8f701916a45d22657401f3458e847c804650a5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon add` finds the right version in two more projects:

  - In a pnpm workspace it takes the version of the packages your app declares itself. It took the one of a `@pyreon/core` in the root before.
  - After a `git pull` that changed the lockfile, it stops and asks for the install first. It added the package in the version that was still in `node_modules`. With npm it says:

    > the lockfile has @pyreon/core 0.60.2, and 0.60.1 is installed: there is no one version to add to.
    > run `npm install` first, then this command again

    With Bun, pnpm and Yarn it names their install. `pyreon add query@0.60.1`, with the version written out, goes on as before.

  It also reads the `package.json` of your app when you run it in a folder below, such as `src/`.

- [#5639](https://github.com/pyreon/pyreon/pull/5639) [`497839c`](https://github.com/pyreon/pyreon/commit/497839c9d789bdcec4b5b3d2222589b472adc32a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` counts documentation pages without the Markdown files in a build folder such as `dist-scheduled`.

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5629](https://github.com/pyreon/pyreon/pull/5629) [`6dde9b4`](https://github.com/pyreon/pyreon/commit/6dde9b4bc65dd77ef0d2e8cccad546a9b2b6beb7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` and `pyreon add` share their order of versions with the MCP server now. Nothing changes in what they do.

- [#5699](https://github.com/pyreon/pyreon/pull/5699) [`dbf607b`](https://github.com/pyreon/pyreon/commit/dbf607b50ec136745883e67eb741401b5275410f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` keeps the form of each version: a pin stays a pin (`0.59.1` becomes `0.60.0`), and `^` and `~` stay. It wrote `^` for all of them. `--exact` pins every one, as before.

  With npm, the step after the upgrade now says that `npm install` can stop with `ERESOLVE` where `npm update` works.

  Upgrade: none

- [#5638](https://github.com/pyreon/pyreon/pull/5638) [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Where `pyreon check --fix` and `pyreon-lint --fix` go by a name such as `signal`, `For` or `useQuery`, they change your code only when the file imports it from a `@pyreon/*` package. A `<For key>` of Chakra UI, a `<p>{count}</p>` with a signal of Preact or a `useQuery` of TanStack Query stays as it is, in every project. Where the file does not say where a name is from, for example for a `<For>` out of `./ui` or from an auto-import, the finding stays and the code too.

  `pyreon check --fix` leaves four more shapes alone that it changed into something else: a computed that is called with a value (it has no `.set`), another variable with the name of a signal, `count((n) => n + 1)` and other calls whose result is used or that mean `update`, and the `key` of a `<For>` that is itself in a list (`key={group.id}`). Both tools leave `count(next)` alone where `next` is a function, or can be one: it is from another file, its type has a name, or the variable can change. It also respects a `// pyreon-lint-ignore` comment above the line.

  `migratePyreonCode()`, `detectPyreonPatterns()` and `analyzeReactivity()` take `{ isExcerpt: true }` for code that can come without its imports, as the MCP server gets it. Without it, code that does not import `signal`, `For` or `VNodeChild` is reported and not changed. The `fixable` of a finding is now true exactly when `migratePyreonCode()` changes it; it was true for every finding of its three codes.

- Updated dependencies [[`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`13d46f4`](https://github.com/pyreon/pyreon/commit/13d46f46fe4a45f42942ede9114198b810ec1554), [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33)]:
  - @pyreon/compiler@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/lint@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.60.1
  - @pyreon/native-compiler@0.60.1
  - @pyreon/lint@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose "<message>"` explains a Pyreon error: the cause, the fix and an example, the same text as the MCP `diagnose` tool. Without a message it reads standard input, so a log can be piped in. `--json` prints the answer as JSON. The exit code is 0 when the cause is known and 1 when it is not. Earlier release notes and docs already named this command, but the CLI did not have it.

  `@pyreon/compiler/diagnose` exports `formatDiagnosis`, which prints a diagnosis as Markdown.

  A log with a very long line, such as the crash of a minified bundle, is answered at once: `diagnoseError`, the command and the MCP tool read the first 1000 characters of each line.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `useMode()` is removed from `@pyreon/ui-core` and `@pyreon/meta`: use `useColorMode()` from `@pyreon/core`, which returns an accessor, so get it in setup and call it where you need the mode; `pyreon upgrade` rewrites the calls directly in a component's body, its JSX or its `effect` and `onMount`, and lists every other use of it, and each `export *` of the two packages, for you to change by hand (codemod `ui-core-use-color-mode`). Without a provider the mode now follows the page and the system, where `useMode()` always said `'light'`, so on a dark system the first render in the browser can differ from the server's HTML ([#5425](https://github.com/pyreon/pyreon/issues/5425), [#5474](https://github.com/pyreon/pyreon/issues/5474)).
  - `PyreonUI` without a `mode` takes the mode of a `ColorModeProvider` above it, not only of another `PyreonUI`.
  - `useColorMode()` warns once in development when it is called while no component is active.
  - **Breaking:** the vite plugin's `collapse.mode` is gone, and the plugin warns when a config still has it; the compiler's `collapseRocketstyle.mode` is replaced by `modeContext`, the context to read the mode from. A collapsed component reads the same mode as the component itself, now also below rocketstyle's own `Provider`.
  - `pyreon upgrade` lists code that a codemod found and did not change, with file, line and what to write, and prints a note when a result changes.
  - `pyreon upgrade` does not write a file whose result would not parse, and lists it. The codemod `zero-remove-vite-option` no longer comments out what stands behind the `vite` option on the same line, which broke a config on one line.
  - `pyreon upgrade` runs its codemods on `src/lib/` too. It skipped every folder with the name `lib` or `dist`; now it skips `lib`, `dist` and `build` only beside a `package.json` or a `src` folder, where they are build output.
  - The compiler refuses a `collapseRocketstyle` without a complete `modeContext`, with a message that says what is missing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. Its fields are read-only: code that wrote to an issue gets a type error (build a new one).

  From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it):

  - `toFieldIssues(issues)` maps Standard Schema issues your own process produced, keeping `code` / `key` / primitive `params`.
  - `fieldIssuesOf(value)` reads the issues of a CARRIER: a value implementing the global `Symbol.for('pyreon.fieldIssues')` protocol (`FIELD_ISSUES`). Nothing else counts; a plain `{ issues }` object is data. The list is checked as a whole and bounded (`MAX_FIELD_ISSUES` 1000, `MAX_ISSUE_PATH_DEPTH` 32, `MAX_ISSUE_PATH_SEGMENT` 256, `MAX_ISSUE_MESSAGE` 2000); one entry out of shape or over a bound rejects the whole list.

  - **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`. The codemod keeps a library's public API: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }` (and is listed by hand, to be renamed on purpose).
  - `@pyreon/http`: new `carryFieldIssues()` (`@pyreon/http/schema`), opt-in and called once: from then on a `ClientError` for a 400 or 422 whose body is `{ issues: [...] }` is a field-issue carrier; 401 / 403 / 404 / 409, any other body and a 5xx are not. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
  - `@pyreon/validate`: a thrown `ValidationError` is not a carrier (a `parseOrThrow` that failed on response data must not land on a form's fields; convert with `toFieldIssues(err.issues)`). `.refine()` / `.serverCheck()` take `publicParams: true`, which lets a server action send that issue's `params` to the client.

  Upgrade: codemod validation-field-issue-names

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - URL cells: `useUrlState` gives writable signals that read and write the address of the router above the component, on the server too.

  - A cell is a `Signal<T>`, so it fits wherever a signal fits: a form field, a query key, a table.
  - `useUrlState(search, options)` gives one cell per key of a route's `search`. The other two forms, a key with a default and an object of defaults, stay.
  - The cell finds `@pyreon/router` by itself. On the server it shows what the address of the request says: `?page=3` renders page 3. Make it in the component that needs it, or in a store: a cell made in a module belongs to no request, so on the server it shows its default and a write to it is ignored.
  - All writes of one tick are one navigation and one history entry, and Back and Forward bring all of them back. `resets: 'page'` takes the page number out in the same entry.
  - A value longer than 8192 characters, or JSON deeper than 32 levels, gives the default.
  - `setUrlRouter`, `batchUrlUpdates`, `UrlRouter` and `UrlNavigateOptions` are gone. New types: `UrlCells`, `UrlWriteOptions`.

  Upgrade: codemod url-state-own-router

  What changes for a router object of your own is in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#url-cells-find-the-router

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **BREAKING (`@pyreon/zero`): security headers and compression are on by default.** Every answer of a Zero app (pages, streamed pages, API routes, redirects, errors, the data endpoint) and every static file the deploy serves carries `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy: camera=(self), microphone=(self), geolocation=(self)`, `X-Frame-Options: DENY` and a baseline CSP (`object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'`), which restricts no script and no style. Production answers to https requests add `Strict-Transport-Security`. The server compresses its answers with br, zstd or gzip, and the node and bun builds write `.br` / `.gz` siblings of static files.

  - New config: `zero({ security: { frame, csp, hsts, headers }, compression: { threshold, encodings } })`; `false` turns one off. `routeRules[glob].frame` changes who may frame some paths, and always writes `X-Frame-Options` and `frame-ancestors` together.
  - Static hosts get the headers through their own file: `_headers` (Cloudflare Pages, Netlify and others), the Vercel output, or the nginx and Caddy lines the `static` build prints. Where your own host file sets a header, that value is sent. A `frame` with a list of origins needs `frame-ancestors`, so if that file has its own `Content-Security-Policy` without it, the build stops and prints the lines to add.
  - `securityHeaders()` and `compressionMiddleware()` in the `middleware` list of `createServer` throw in development, naming the config key. An app whose own middleware calls one of them gets the same error, and `pyreon upgrade` lists such a call with file and line: remove it and put its options in the zero config, or set `compression: false` (`security: false`) to keep it. They stay for a plain `createHandler`; `securityHeaders(config?)` takes the same options as `zero({ security })`.
  - `Cross-Origin-Opener-Policy` is a setting, `security.headers`, and not sent by default: it cuts a sign-in popup that returns to a page of the app from the page that opened it.
  - `cspMiddleware` and `buildCspHeader` throw for a directive name they do not know (`'script-src'` instead of `scriptSrc`), and the message names the right one.
  - A form post to a server action that has no `Sec-Fetch-Site`, `Origin` and `Referer` header is answered with `403`. Current browsers always send one of them, and JSON calls are accepted without. For a client that posts forms and cannot send `Origin`: `createServer({ actions: { allowMissingOrigin: true } })`. `Sec-Fetch-Site` is read before `Origin`, so an app behind a proxy that ends TLS accepts its own pages' posts.
  - A page that carries a CSP nonce is always `private`, also when a `cacheMiddleware` rule asks for shared caching.

  An app needs a setting if it

  - is shown in a frame on another page, or shows its own pages or files in a frame;
  - posts a form to another origin, or answers a form post with a redirect to another origin (a payment page, a sign-in without JavaScript);
  - shows a PDF with `<object>` or `<embed>`, or has a `<base href>` with another origin;
  - embeds a page of another origin that uses the camera, the microphone or the location;
  - cannot promise https for a year, or sits behind a proxy that compresses or sends these headers itself;
  - has answers that must not be compressed (`compression.filter`);
  - receives form posts from something that is not a browser;
  - passes header names (`'script-src'`) as keys to `cspMiddleware` or `buildCspHeader`.

  The setting for each is in the upgrade guide, "Upgrading from 0.59.1 to 0.60".

  `@pyreon/create-zero`: new apps no longer list `securityHeaders()` and `varyEncoding()` in their server entry. `@pyreon/cli`: `pyreon upgrade` gets the codemod `zero-security-defaults`. `@pyreon/atlas`: the workbench stays embeddable in a frame on another site (`?embed`).

  Upgrade: codemod zero-security-defaults

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero`: the routed locale is the app's one locale source, and `setLocale(locale, config)` is `switchLocale(locale)`.

  - `switchLocale(tag)` replaces `setLocale(tag, config)`: it reads the config `zero({ i18n })` registered, so the second argument is gone, and it returns a `Promise` that settles with the navigation. The old name collided with `@pyreon/ambient`'s `setLocale(tag)`.
  - Only a configured locale is written. The promise of `switchLocale` rejects with a `[Pyreon]` error for any other tag, and when no `zero({ i18n })` is configured. It never throws from the call. A navigation that is refused or fails resolves, and stores nothing: the choice is stored once the page in the new locale is there, also when a click on a link in that locale replaced the navigation. If the tag comes from a form or a URL, check it first or handle the rejection.
  - On the server `switchLocale` does nothing (with a development warning): the request URL decides the locale. `setLocale` used to write the fallback `localeSignal`; write that with `localeSignal.set(tag)` if you relied on it.
  - With `zero({ i18n })`, every page is wrapped in a provider of the routed locale: `routeLocale`, a new export, is that locale as a `Signal<string>` (read: `useLocale()`; `set`/`update`: `switchLocale`). `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow the URL, and `createI18n({ locale: routeLocale, messages })` binds an i18n instance to it (also at module level on a server: every read while a page renders is that request's URL). Reading it runs an effect again only when the locale changes, not on every navigation. This replaces the `effect(() => i18n.locale.set(useLocale()))` recipe.
  - With `zero({ i18n })`, zero writes `<html lang dir>` from the routed locale (only ever a configured locale, as a canonical tag: `pt_BR` is `pt-BR`; an unknown URL prefix is the default locale). A `useHead({ htmlAttrs: { lang } })` of your own still wins. Both come from zero's `createApp`; a server entry of your own that renders without it must provide them (recipe in the zero docs, 'The routed locale is the app's locale').
  - In a route loader, take the locale from `ctx.path`: `extractLocaleFromPath(path)` now works with only a path and uses the `zero({ i18n })` config. `useLocale()`, `routeLocale` and a bound `t()` do not answer for the page a loader runs for; reading them there warns in development, as do `formatNumber()` and `locale()` (in a browser up to the loader's first `await`).
  - `switchLocale` and `extractLocaleFromPath` keep a trailing slash (`/de/about/` → `/cs/about/`).
  - `switchLocale` on a page with no router (an islands-only page) loads the localized page; `setLocale` changed only the address bar.
  - `<Meta origin>` generates the hreflang alternates from the registered `zero({ i18n })` config when no `i18n` prop is passed. It writes none when `alternateLocales` is passed, when the canonical is on another site, or when `autoCanonical` is off. Without an `origin` nothing changes (search engines ignore relative hreflang). A trailing slash on `origin` no longer gives a double slash.

  `@pyreon/i18n` exports `localeDirection(tag)` from its main and `/core` entries: the writing direction of a locale tag (`'rtl'` for Arabic, Hebrew, Persian, Urdu and the other right-to-left scripts).

  `@pyreon/cli`: `pyreon upgrade` gains the `zero-switch-locale` and `zero-remove-i18n-routing` codemods.

  Upgrade: codemod zero-switch-locale

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon add` and `pyreon upgrade` compare versions by the rules of semver, and `pyreon add` checks the whole project before it picks a version.

  - `1.0.0-rc.10` comes after `1.0.0-rc.9`, so `pyreon upgrade` takes the last candidate as its target. A prerelease such as `0.61.0-next-20261124` is read whole.
  - `pyreon add` stops when any `@pyreon/*` range in `package.json` does not take the installed version, whichever of the two is newer, and names the step to run first. For a project whose `overrides` or `resolutions` hold another version, it also prints the command with that version. When two ranges exclude each other, it names `pyreon upgrade --write`. `workspace:`, `catalog:` and tags such as `latest` do not stop it.
  - When there is a lockfile and a package is not installed, it asks for the install first, with the command of your package manager.
  - A name that no npm package can have, or a version with characters that no version has, is refused. The printed command, also in `--json`, has quotes around everything a shell would read in another way.
  - `packageManager` in `package.json` decides on the package manager, before the lockfile beside it. The nearest folder that has one of the two counts.
  - When the install fails, the message says that a package newer than your version comes with `pyreon upgrade`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon add query` installs the version your other `@pyreon/*` packages are on. It used to install the newest one: in a project that is one release behind, npm stopped with `ERESOLVE`, and Bun put the new version beside the old ones, for some packages with a second copy of what they need.

  - The version comes from the installed `@pyreon/core`, or from another installed `@pyreon/*` package when the core is not linked (pnpm). Before the first install the range in `package.json` counts. The output says which one it took, and `--json` has it as `version`.
  - The dev dependencies a recipe lists, and the package `pyreon doctor` asks for in a multiplatform project, are named in the same version.
  - `pyreon add query@0.60.1` installs the version you wrote, and now finds the setup recipe too.
  - A project without a `@pyreon/*` package gets the newest, as before.
  - Right after `pyreon upgrade --write`, when `package.json` is ahead of what is installed, `pyreon add` stops and names the step to run first.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/cli` installs and runs in a project on TypeScript 7. It no longer has a `typescript` peer dependency, which made npm refuse the install, and the `pyreon upgrade` codemods and `pyreon doctor` parse with the copy `@pyreon/compiler` already installs.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `pyreon upgrade` codemod `form-register-name-last`: it moves a `name` written before a `register()` spread behind it, because `register()` returns a `name` of its own from 0.60. A form it cannot follow in the file is listed under "by hand".

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` codemods are safer on real code:

  - They no longer delete comments. `internal-exports-subpath` dropped every comment inside an import list it split; each comment now moves with the name it is written next to.
  - `zero-remove-vite-option` no longer comments out the options that follow `vite` on the same line.
  - `router-server-loader-functions` no longer adds its import above a shebang, a `@ts-check` header or a directive, or in the middle of a line.
  - A file with CRLF line endings keeps them on the lines a codemod adds.
  - What a codemod leaves to you is listed under "by hand", with file, line and what to do (`byHand` in `--json`). A file is left as it is and listed there when the rewrite would delete a comment, would not parse, or would split an import below a line directive such as `@ts-expect-error`, or when the codemod fails on it. When the reason is one import, the others of that file that have to move are listed too. The other files are still migrated, and `pyreon upgrade` then exits with code 2.
  - Code that no codemod read is named: build folders such as `lib/`, and files that git tracks but ignores (`skipped` in `--json`). Your own `src/lib/` is read now.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Elements and events of a React or Preact app are React's, so component libraries that merge props work.

  - An element keeps its props as written. `child.props.className` and `cloneElement` find `className`, `htmlFor`, `onChange` and `children`. Before, they were renamed when the element was made, and a parent that merged its class or handler with its child's lost one of them.
  - `@pyreon/react-compat`: a handler gets React's event, with `nativeEvent`, `persist()`, `isDefaultPrevented()`, `isPropagationStopped()` and React's `type`. The types `SyntheticEvent`, `ChangeEvent`, `MouseEvent`, `KeyboardEvent` and the others are exported, and JSX handlers are typed with them.
  - `onClickCapture` and the other capture handlers run on the way down. `onFocus` and `onBlur` bubble. `onDoubleClick` works.
  - SVG attributes have their names in React (`strokeWidth`, `xlinkHref`). `data-x={true}` writes `"true"`. `autoFocus` works in something that opens later. `<select defaultValue>` chooses its option, and `<select multiple>` takes a list.
  - `@pyreon/react-compat`: a text field or a `<select>` with a `value` goes back to it when `onChange` does not take the change.
  - A number field with the value 1 keeps the text `1.0` while it is typed. A form that is reset shows the last value of its fields. An error in a handler no longer stops the handlers further up.
  - `useState<T>()` needs no start value in the types either.

  What to check when you update:

  - React: the event is no longer the browser's own object. Use `e.nativeEvent` for `instanceof` checks and for fields you added yourself.
  - Code that read `element.props.class`, `.for` or `.onInput` because the layer had renamed them reads `className`, `htmlFor` and `onChange`.
  - `mapCompatDomProps` of `@pyreon/core/compat` is gone. Nothing replaces it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` finds duplicate `@pyreon/*` versions in a project installed with Bun. The `check-dedup` gate could not read a real `bun.lock` and reported no duplicates.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`: the `doc-claims` check also reports `npm create` / `init` commands, `bun x`, `npm exec` and versioned names (`npx name@latest`) that leave out the `@pyreon` scope, and it reads the example docs and the site's JSON.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking:** the functions that run `swiftc` and `kotlinc` over emitted code moved from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer carries the Swift and Kotlin stubs they compile against, which makes it about a fifth smaller. `pyreon-native` and Lathe import from the new entry.

  `validateSwift`, which only parsed the source, is removed: use `validateSwiftWithStubs`. `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

  Lathe reports a compile it could not run as not compiled, with the reason, when the installed `@pyreon/native-compiler` has no validators entry.

  Upgrade: codemod `native-compiler-validators` (`pyreon upgrade --write`) moves the static imports. By hand: namespace and dynamic imports, `export * from`, `require()`, and `vi.mock('@pyreon/native-compiler', …)`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A server has one page cache, and its purges are on the server.** `createServer` returns a server with `revalidateNow(key)`, `revalidateTag(tag)` and `revalidateAll()`, for `mode: 'isr'` and for single pages with `export const renderMode = 'isr'` alike. ([#5386](https://github.com/pyreon/pyreon/issues/5386))

  ```ts
  // src/entry-server.ts
  export const server = createServer({
    routes,
    routeMiddleware,
    apiRoutes,
    config: {
      isr: {
        tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/blog') ? ['posts'] : []),
      },
    },
  })
  export default server

  // src/routes/api/posts-changed.ts
  import { server } from '../../entry-server'
  export const POST = async () => Response.json(await server.revalidateTag('posts'))
  ```

  **`createISRHandler` around `createServer` is an error**, at build when the entry spells it out, else when the server starts. The two kept pages apart from each other, so a purge of the outer one could leave the old page in the inner one. The message shows the lines to write. The same goes for a `createISRHandler` around another one. `createISRHandler` stays for a `createHandler` of `@pyreon/server` and for a function of your own. When such a function calls a server with a page cache, the handler logs an error once, and its purges reject with what to write.

  **`wrapServer(server, fn)` in `@pyreon/server`** puts a function of your own around the whole server, for example an error tracker. The result has everything the server has: its middleware, which `zero dev` runs, and its purges. It replaces `keepCacheFront(fn, server)`. `zero dev` now says when the default export of the server entry hides its middleware, and loads the entry before the API routes, so an API route can import the server from it. ([#5389](https://github.com/pyreon/pyreon/issues/5389))

  **One answer to "how long is a page fresh"**: a page behind a route guard is never kept; else the `revalidate` of the page or of the nearest layout decides, then `isr.revalidate`, then 60 seconds. `isr.revalidate` is optional now, so `isr: { cacheKey }` needs nothing else.

  Containers that share the folder of `createFsStore(dir)` can write the same page at the same time.

  **How to upgrade:** run `pyreon upgrade`. It moves the options into `createServer({ config: { mode: 'isr', isr } })` where the entry spells them out, and renames `keepCacheFront`. Elsewhere the build stops and prints the lines. A page with `export const renderMode = 'ssr'` of its own is then rendered for every request; the outer handler kept it too.

  Upgrade: codemod zero-one-page-cache

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev server: `const x = signal()` without a value works inside a component; it was a syntax error in dev.

  The debug name and source location of a `signal()`, `computed()` or `effect()` call always go to that call. The plugin now reads the end of the arguments from the syntax tree, so an apostrophe, bracket or comma in a comment, a string, a template literal, a regex literal or JSX text cannot move them into another call, where they arrived as an extra argument or, after a trailing comma, were a syntax error.

  Module-scope signals keep their value across a hot reload whatever comes before them in the file, and example code inside a template literal stays as written. Calls with a trailing comma, or with a comma inside their argument, now show their name in devtools. A module that does not parse is left untouched. Production builds never had these edits.

  `@pyreon/vite-plugin/internal` no longer exports `_extractBalancedArgs`, `_reactiveCalleeStarts` and `_skipStringLiteral`, and the `internal-exports-subpath` codemod does not list them any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A primitive used without an import (`<Text>`, `<Stack>`, `<For>`, …) gets its import whatever the text around it looks like. A URL or an apostrophe in JSX text, as in `<div>See https://pyreon.dev <Text>docs</Text></div>`, hid the tags behind it, and the built page ended in "Text is not defined". `<For<Row> …>` with a type argument is found as well.

  A parameter, a loop variable, an enum or a second name in one `const` that is called like a primitive keeps its meaning; the import used to be added next to it. A name declared inside one function no longer hides the primitive from the rest of the file.

  A commented-out `export const count = signal(0)`, or one in a template literal, no longer counts as an exported signal. Modules that import a plain function `count` pass it on instead of calling it.

  Dev server: a signal with a type argument, `signal<User | null>(null)`, shows its name in devtools.

  A module that does not parse is left as it is, and the build reports its syntax error. `@pyreon/vite-plugin/internal` no longer exports `_collectImportedNames`, `_maskComments`, `_maskCommentsAndStrings`, `_maskStringsAndComments` and `plainMarkerLocalNames`; the `internal-exports-subpath` codemod does not list the first four any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` to 0.60 lists more of what it cannot change, with file and line: `createLink`, `prefetchRoute`, `LinkRenderProps` and `<zero.Link href>`; a `createISRHandler` it cannot take apart; `i18nRouting` outside the plugins array; and `setLocale` taken out of `@pyreon/zero` by destructuring. Notes say what changed in the options of `revalidateHandler`, and which links are not followed.

  `url-state-own-router` keeps the statement after a removed `setUrlRouter(router)` where it was: `if (dev) log(); else setUrlRouter(router)` keeps an empty `else {}`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` prints the step that installs the new versions for the package manager of your project. With npm that is `npm update`: the `npm install` it named before stops with `ERESOLVE`, because the `@pyreon/*` packages in the lockfile ask for each other in the old version. `npm update` also raises your other packages within their ranges, and the output says so.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` works on one package at a time, and says what it left out:

  - In the root of a workspace it no longer changes the code of the packages below without raising their versions. It names those packages, prints the command to run in each (`notRaised` and `noVersion` in `--json`), and exits with code 1 until they are raised.
  - A range is read as npm reads it: `^0.59` and `0.59.x` start at 0.59.0, and for `latest` and `*` the installed version counts.
  - "already on" is printed only when a version was compared. With only `catalog:` or `workspace:` ranges, or without a `@pyreon/*` dependency, it says what it found and exits with code 1.
  - The sources are written before the versions, also with `--json`. When a file cannot be written, the places left to you are still listed, and the next run does the rest.
  - The printed command keeps `--to` and `--exact`.
  - A file that does not parse, for example with a merge conflict in it, stays as it is and is listed under "by hand". One side of the conflict used to be migrated.
  - The report ends with what it covers: the type checker and the upgrade guide show the rest.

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

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/native-compiler@0.60.0
  - @pyreon/compiler@0.60.0
  - @pyreon/lint@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`de6b4d5`](https://github.com/pyreon/pyreon/commit/de6b4d5448ec85b31d2831b374348178e91b4abb), [`85efcf4`](https://github.com/pyreon/pyreon/commit/85efcf4d0f4e310933c55a7b0ecfa2d4c99a00bb), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e)]:
  - @pyreon/compiler@0.59.1
  - @pyreon/lint@0.59.1
  - @pyreon/native-compiler@0.59.1

## 0.59.0

### Patch Changes

- [#5223](https://github.com/pyreon/pyreon/pull/5223) [`9d9eccf`](https://github.com/pyreon/pyreon/commit/9d9eccfa4498ef3db02ed9ac41b0f0ef3fe5c527) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - rx: every operator accepts `readonly T[]` and `Signal<readonly T[]>`. None of them mutates its input, and the results are still new `T[]` arrays. The API reference now documents `sortBy`'s `direction` argument (`'asc' | 'desc'`).
  - lint: `no-window-in-ssr` no longer reports browser globals in files whose name marks them client-only (a file named `entry-client.<ext>`, any file under an `entry-client/` directory, and `*.client.<ext>`). A `*-client.ts` file such as `api-client.ts` or `query-client.ts` is still checked, because the server often runs it.
  - loom: a `loom.ignore` entry on a finding that is already `info` (such as `unused-dep`) now marks it: the message ends with `(ignored: <reason>)` and the JSON carries `ignored`.
  - cli: `pyreon doctor`'s `dependency-fabric` gate leaves findings suppressed by `loom.ignore` out of the score and shows their count on a `Suppressed` line.
- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641), [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858), [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`9d9eccf`](https://github.com/pyreon/pyreon/commit/9d9eccfa4498ef3db02ed9ac41b0f0ef3fe5c527), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b)]:
  - @pyreon/compiler@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/lint@0.59.0

## 0.58.0

### Patch Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New check for an element that spreads the `register(…)` of a `@pyreon/form` binding (`useForm`, `useFormContext`, `useField`) and also sets `id` (`<input id="email" {...form.register('email')} />`). `register()` returns its own `id`, which `labelProps()` and focus-on-error use: with the spread last a `<label for>` points at nothing; with `id` last, `labelProps().for` and `focusFirstError` miss the field. Another library's `register` (react-hook-form's, in a compat project) is not reported. `detectPyreonPatterns` (MCP `validate`, `pyreon doctor`, `pyreon check`) reports it as `register-spread-with-id`, and `@pyreon/lint` adds `pyreon/no-id-with-register-spread` to `recommended` (145 rules). Both suggest `<label {...form.labelProps('email')}>` (`field.labelProps()` for a `useField` binding). The `register()` API is unchanged.
- Updated dependencies [[`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a), [`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a)]:
  - @pyreon/compiler@0.58.0
  - @pyreon/native-compiler@0.58.0
  - @pyreon/lint@0.58.0

## 0.57.0

### Patch Changes

- [#5094](https://github.com/pyreon/pyreon/pull/5094) [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The production server negotiates the visitor's locale like `zero dev` does ([#5086](https://github.com/pyreon/pyreon/issues/5086)).

  `zero({ i18n })` now drives request-time locale negotiation through the shared request pipeline that `createServer` and the dev server both run: a GET/HEAD of the site root (`/`, base-aware) is redirected (302, query kept) to `/<locale>/` when the locale cookie (`cookieName`, it wins) or `Accept-Language` picks a locale that is not served at the root. Before, only `vite dev` did this (through `i18nRouting()`'s dev-server middleware), so production served every visitor the default-locale page. Behaviour change: apps with `zero({ i18n })` and `detectLocale` left at its default now redirect in production (and in dev without `i18nRouting()`); set `detectLocale: false` to keep the old production behaviour.

  - No redirect for anything but a document request for the root (deep links, assets, `/_pyreon/*` even when its target page is `/`, API routes, form posts); a prefetch of the root is redirected like the navigation it stands for; under `prefix-except-default` the default locale stays at `/`, so it cannot loop; crawlers without `Accept-Language` get the default locale.
  - No shared cache can pin one visitor's locale: the redirect is `Cache-Control: private, no-store` with `Vary: Accept-Language, Cookie`, and the root page served without a redirect leaves with no shared-cache permission (`x-pyreon-per-visitor: locale`) and the same `Vary`. The in-process ISR cache sits after the negotiation, so it still caches the root for the visitors who stay there and never answers one who must be redirected.
  - Static deploys have no server to negotiate; `/` serves the default locale (documented; no host redirect rules are emitted because none can express cookie-over-header).
  - `i18nRouting()` is deprecated and does nothing but warn once; its per-request `AsyncLocalStorage` locale store is removed (`useLocale()` reads the URL prefix, in dev as in production). Removed with it: the `LocaleStore` type export of `@pyreon/zero` (and `@pyreon/zero/i18n-routing`) and `_setLocaleStoreReader` from `@pyreon/zero/internal`; the `@pyreon/cli` codemod `internal-exports-subpath` no longer rewrites imports to that name.
  - `aiPlugin()` emits `/.well-known/openapi.yaml` at build (dev served it, production 404'd); dev and build now publish one list of files.
  - Every zero plugin with a dev-server hook declares its production counterpart, and a test fails any that does not.

  `@pyreon/runtime-server`: `_privateHeaders(headers, reason)` takes the `x-pyreon-per-visitor` value (`'locals'` by default, `'locale'` for the negotiated root). `@pyreon/zero-content`: its plugin declares its dev hook's build counterpart. `@pyreon/i18n`: docs point at `zero({ i18n })` instead of `i18nRouting`.

  Upgrade: manual — remove `i18nRouting(...)` from `vite.config` and move its `detectLocale` / `cookieName` / `strategy` into `zero({ i18n })`; set `detectLocale: false` if production must keep serving `/` to every visitor without a redirect; drop any import of the `LocaleStore` type or `_setLocaleStoreReader`.

- Updated dependencies [[`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc), [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7)]:
  - @pyreon/compiler@0.57.0
  - @pyreon/lint@0.57.0
  - @pyreon/native-compiler@0.57.0

## 0.56.0

### Patch Changes

- [#5000](https://github.com/pyreon/pyreon/pull/5000) [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Security: a `QueryClient` is now request-scoped on the server, so one visitor's query data can no longer reach another ([#4998](https://github.com/pyreon/pyreon/issues/4998)).**

  **What was unsafe.** A `QueryClient` created at module scope in an app the server renders (SSR, streaming, ISR, SSG). The `create-zero` scaffold and the docs both showed this. A server evaluates a module once for every request, so that client was one cache for every visitor, and the server does query work: `useQuery` runs its `queryFn` during the render, loaders call the client, and `dehydrate(client)` serialises the whole cache.

  - **Rendered HTML**: a query whose key does not name the user (`['me']`) and whose `queryFn` authenticates on the server (a forwarded cookie or session) fetched one visitor's data, and a later request rendered it. A route loader calling `client.ensureQueryData(['me'])` returned it too.
  - **Dehydrated state**: `dehydrate(moduleClient)` serialised every query in the cache, so the state embedded in one visitor's page could carry other visitors' queries **whatever their keys were**, and the browser hydrated them.
  - **ISR**: a signed-in request is never cached, but its queries still filled the shared client. The next anonymous request for a public page rendered (or dehydrated) that data, and ISR cached the page and served it to every visitor until it revalidated.
  - **SSG**: a page could carry data fetched for an earlier page of the same build.
  - **Memory**: the cache grew for the life of the process.

  **What upgrading changes.** `QueryClient`, `QueryCache` and `MutationCache` exported by `@pyreon/query` are now subclasses of TanStack's (`instanceof` still holds; same methods and options, plus the `shareAcrossRequests` option on the client). While a server request is active, every method call on the client runs on **that request's own client**, cleared when the request ends, whether it rendered, threw or was aborted. That client is built from yours without running your constructors again, and it **starts empty**: the same default options, query and mutation defaults (read through to yours), your subclass's overrides (they run on your own instance, so `#private` fields and fields you set at any time work; inside them `super.fetchQuery()` reaches the request's client), and caches with your `config` callbacks whose events reach your caches (their listeners, and a `notify` override). A request is its render, its route loaders and everything they await, identified by the request itself (exposed as `_requestOwner()` from `@pyreon/reactivity/internal`), not `typeof document`, so a server that registers DOM globals is covered.

  - **Everything inside a request is isolated**: hooks, `useQueryClient()`, `useContext(QueryClientContext)`, `HydrationBoundary`, `QueryDevtools`, a loader calling the module client, and `dehydrate` / `hydrate`. An existing app whose client is constructed from `@pyreon/query` stops leaking in its renders and loaders by upgrading, in production too, with no code change.
  - **The caches are request-scoped too.** A `QueryClient`'s default caches are now `@pyreon/query`'s `QueryCache` / `MutationCache`, and `client.getQueryCache()` / `getMutationCache()` return that same object inside and outside a request (as in TanStack), so a cache kept at module scope, or obtained during a request and kept (for example at the top level of a route module first loaded during a request), reads and writes the current request's cache. The `client` TanStack passes to a `queryFn` / `mutationFn` is your own instance too, so keeping it is safe. A plain `@tanstack/query-core` cache passed in is left untouched: each request gets its own cache built from it (its `config`, events forwarded to its listeners), but a reference to that object used directly is not request-scoped, and inside a request `getQueryCache()` returns that request's own copy (dev mode warns once on a server). A Pyreon cache is either request-scoped or shared: giving one to a request-scoped client and to a `shareAcrossRequests` client throws a `[Pyreon]` error.
  - **What code outside a request writes is never rendered by a request.** An API route's `fetchQuery`, a server action's `setQueryData`, middleware's `prefetchQuery`, startup code, jobs: what they write to the module client is never rendered by a request, nor dehydrated inside one.
  - **Changed: `dehydrate` from `@pyreon/query` is now request-aware** (on main it was TanStack's re-export). On a server, called OUTSIDE any request (for example after `renderToString` returned) for a request-scoped client, it returns an empty state and dev mode warns, because there the client is shared by every caller and may hold another visitor's data. Call it inside the same `runWithRequestContext` as the render (or during the render). Inside a request, in a browser, and for a `shareAcrossRequests` client it is TanStack's.
  - A loader and the render of one request share that request's cache, so `loader: () => client.ensureQueryData(q)` followed by `useQuery(q)` renders the data with one fetch.
  - **Changed for custom servers:** TanStack's bare recipe (`prefetchQuery` outside any request, then `renderToString`, then `dehydrate`) now renders the loading state and dehydrates an empty state, because the prefetch and the `dehydrate` happened outside the request. Run the prefetch, the render and `dehydrate` inside one `runWithRequestContext` from `@pyreon/runtime-server` (the query docs show the recipe). Dev mode warns in both cases.
  - **Public data shared by every request** has two supported forms: a memoised `queryFn` (a module-level cache of the public value, so each request's query resolves from memory without a network call), or a second client created with `shareAcrossRequests: true` and used only for public data. Never put per-visitor data in either.
  - **Defaults are shared configuration.** `defaultOptions` / `setQueryDefaults` / `setMutationDefaults` set outside a request apply in every request (set inside one, they stay in it). Dev mode warns once per client when a request uses defaults that carry data (`initialData` / `placeholderData`).
  - A client that deliberately caches only public data for everyone can still opt out entirely with `new QueryClient({ shareAcrossRequests: true })`.
  - Outside a server request (a browser, a script, a test) every call runs on the instance, as TanStack's client, with two differences: `getQueryCache()` / `getMutationCache()` return `@pyreon/query`'s cache classes (subclasses of TanStack's) unless you pass your own, and on a server `dehydrate` from `@pyreon/query` returns an empty state for a request-scoped client.
  - New: `defineQueryClient(create)`, a convenience that returns a getter for one lazily created client (the scaffold uses it).
  - Size: the request-scoping code ships to browsers too (the package has no server-only entry yet): `@pyreon/query` grows from 4295 B to 5965 B gzipped (about +1.7 KB). A follow-up will move the server-only request scoping out of the browser entry through export conditions.

  **What is still not covered, and what to do.**

  - **Code outside a request sharing data among itself.** API routes, server actions and middleware run before the render, outside a request (until [#5012](https://github.com/pyreon/pyreon/issues/5012) lands), as do custom-server routes and jobs. There a module-level client is one cache shared by every such caller: a query one of them writes for one visitor is returned to the next caller that reads the same key there, and whatever that code sends (a JSON response, a page string it builds after a request ended) carries it. A request never renders it. Create a client per call there, or wrap the code in `runWithRequestContext` from `@pyreon/runtime-server`. Dev mode warns the first time each method is used this way on a client (configuration calls and removals never warn).
  - **A lost async context, and callbacks invoked by another request.** A callback that loses the request's `AsyncLocalStorage` context reads and writes the shared client. A callback registered by one request and called synchronously by another request's code (a listener on a module-level `EventEmitter`) runs in that other request's context and writes into **that** visitor's client.
  - **Observers and queries are request objects.** A `QueryObserver` (or another observer, or a `Query`) created at module scope returns the data of the code outside a request that created it when read inside a request, and one rebound inside a request carries that request's data into the next. Create them inside the request (the hooks do). Dev mode warns when such a query is subscribed to or refetched inside a request; a plain `getCurrentResult()` cannot be detected. A `getQueryCache()` reference to a Pyreon cache is safe; **a plain `@tanstack/query-core` cache passed to the client and captured at module scope is not** (see above).
  - **Objects obtained inside a request and kept past it.** Your client, its Pyreon caches and the `client` in a `queryFn` context are safe to keep. Everything else a request hands out is that request's own: a `Query` or `Mutation`, an observer built there, the per-request copy of a plain `@tanstack/query-core` cache, and `useQueryClient()`'s result when the app's client is TanStack's own. Kept past the request (a module variable, a `??=` cache, the top level of a route module first loaded during a request), later requests reach what that request wrote. Keep only your client and its Pyreon caches.
  - **Two copies of `@pyreon/reactivity` in one server process** turn request isolation off silently (the request scope set by `@pyreon/runtime-server` is invisible to `@pyreon/query`). The packages pin one version, which makes this unlikely; check `npm ls @pyreon/reactivity` if requests appear to share data.
  - **Defaults are shared configuration: data or credentials in them** (`setQueryDefaults(key, { initialData })`, a default `queryFn` that closes over a token) apply in every request; dev mode warns only for `initialData` / `placeholderData`.
  - **`dehydrate` imported from `@tanstack/query-core`** (and `getQueryCache().getAll()`) outside a request reads the shared client. Import `dehydrate` from `@pyreon/query`.
  - **Subclass instance fields are shared.** An override runs on your one instance, so a mutable object in one of its fields (a `Map` you write to) is shared by every request.
  - **A client constructed with `QueryClient` from `@tanstack/query-core`** is not request-scoped. Hooks get a per-request copy of it (dev mode warns), but loaders and `dehydrate(client)` still share its cache. Import `QueryClient` from `@pyreon/query`. A cache subclass of `@tanstack/query-core`'s own `QueryCache` / `MutationCache` keeps only its `config` and `notify` override inside a request (dev mode warns at construction); extend the classes from `@pyreon/query`.

  If you cannot upgrade yet, create the client inside the root component, so every server render gets its own (`const client = new QueryClient()` in the component body, passed to `QueryClientProvider`), and never call a module-level client from a route loader or dehydrate it on the server.

  The `create-zero` templates, the `pyreon add @pyreon/query` recipe and the query docs are updated.

- Updated dependencies [[`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59)]:
  - @pyreon/compiler@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/lint@0.56.0

## 0.55.0

### Minor Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` gains two codemods for the 0.55 API freeze: `form-use-form-fields` rewrites the removed `useForm({ fields: [field(…)] })` shape to `useForm({ initialValues, validators })`, and `internal-exports-subpath` moves imports of every export that left a public entry to its new `./internal`, `./internal-server` or `@pyreon/core/compat` subpath. A codemod can now name more than one package it migrates (`alsoMigrates`).

### Patch Changes

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon add @pyreon/atlas` and `pyreon add @pyreon/loom` print the dev dependencies their `dev` and `build` commands need (`vite`, `@pyreon/vite-plugin`, `@pyreon/zero`) as an install line for the project's own package manager.

- [#4863](https://github.com/pyreon/pyreon/pull/4863) [`b802fce`](https://github.com/pyreon/pyreon/commit/b802fce509cfffc92bc0f6c47390bc61350deddd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade`'s `form-use-form-fields` codemod no longer leaves a now-unused `{ field }` binding behind on an import that also has a default binding: `import Form, { field } from '@pyreon/form'` becomes `import Form from '@pyreon/form'`. The eight codemods also share one TypeScript loader, so a project without `typescript` gets the same "install it" error naming the codemod that needed it.

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4787](https://github.com/pyreon/pyreon/pull/4787) [`a984938`](https://github.com/pyreon/pyreon/commit/a98493856906aad17c4300dad785047ba8cae090) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s doc-claims gate parses only the source files that can hold a package-runner command (`npx`, `bunx`, `dlx`) instead of all of them, and without parent pointers. Same findings; the whole-repo scan is about ten times cheaper.

- [#4874](https://github.com/pyreon/pyreon/pull/4874) [`11b766d`](https://github.com/pyreon/pyreon/commit/11b766dc2f86e2a64d302618b562462998ec71aa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs drift fixes ([#4307](https://github.com/pyreon/pyreon/issues/4307)), plus a new `pyreon doctor` doc-claims check.

  - cli: the doc-claims gate reports `doc-claims/unknown-document-format`: a `render(x, '<format>')` example in a docs page, README or package manifest whose format `@pyreon/document` does not register (neither an `OutputFormat` literal nor registered with `registerRenderer` in the same example).
  - connector-document: the README and manifest quick start render Markdown with `'md'` (`'markdown'` rejects with "No renderer registered").
  - document: the docs no longer describe the renderers as vendored into a ~14 MB `lib/`. Since 0.52 the four engines are optional peers, and the default PDF font comes from the installed `pdfmake`.
  - testing: the `expectSignal` JSDoc example and the testing guide count the first computation (`toHaveRecomputedTimes(2)` after one write).
  - flow / meta: the layout engine is built in. The docs no longer say elkjs lazy-loads, or that "ELK" ignores options.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95), [`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78), [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/lint@0.55.0
  - @pyreon/compiler@0.55.0
  - @pyreon/native-compiler@0.55.0

## 0.54.0

### Minor Changes

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` drops the deprecated `--audit-tests`, `--check-islands`, `--check-ssg`, `--check-content` and `--check-native` flags (and the matching `DoctorOptions` fields). It now rejects any unknown argument with a usage error (exit 1), because an ignored selector silently widened the run to every gate.

  An unknown argument that names a gate gets its replacement in the error (`--check-ssg is not a flag; select that gate with --only ssg-audit`), as does a `=`-joined value (`--format=json` → `--format json`).

  Migration: replace `--audit-tests` / `--check-islands` / `--check-ssg` / `--check-content` / `--check-native` with `--only audit-tests` / `--only islands-audit` / `--only ssg-audit` / `--only content-audit` / `--only native-audit` (combine with commas, e.g. `--only islands-audit,ssg-audit`).

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

### Patch Changes

- [#4492](https://github.com/pyreon/pyreon/pull/4492) [`7e4f5e9`](https://github.com/pyreon/pyreon/commit/7e4f5e9c94c05128ebde507d850368945bd6ff00) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade`'s `zero-remove-vite-option` codemod now also removes a `vite` option written as a shorthand property or a quoted key (`zero({ 'vite': ... })`). Its pre-check only looked for an unquoted `vite:`, so those two forms were skipped even though the rewrite handled them.

- [#4575](https://github.com/pyreon/pyreon/pull/4575) [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` gains the `runtime-dom-render-to-mount` codemod: it switches the removed `render` (an alias of `mount`) to `mount` in imports from `@pyreon/runtime-dom`, renaming the references. When a file declares another `render` or `mount`, it imports `mount as render` instead and leaves the body untouched.

- [#4581](https://github.com/pyreon/pyreon/pull/4581) [`d4fe3bc`](https://github.com/pyreon/pyreon/commit/d4fe3bc0b7aaa46e934354edcba8ec4de970c18e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` gains the `url-state-debounce-ms` codemod: it renames the removed `useUrlState` option `debounce` to `debounceMs` (same value) in the options literal of calls imported from `@pyreon/url-state`.

- [#4554](https://github.com/pyreon/pyreon/pull/4554) [`6788072`](https://github.com/pyreon/pyreon/commit/6788072ca16c81c31048bcfdc33945bec59f0c61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` gains the `zero-placeholder-color` codemod: it rewrites the removed image option `placeholder: 'dominant-color'` to the identical `placeholder: 'color'`.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The doc-claims gate module exports `countRepo(repoRoot)`, the counts its claims are checked against (published packages, manifests, lint rules and categories, MCP tools, docs pages, hook exports, detector codes), so a page that displays them reads the same definition the gate enforces.

- [#4156](https://github.com/pyreon/pyreon/pull/4156) [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s doc-claims gate no longer counts blog posts (`docs/src/content/blog/`) as documentation pages, so a weekly post no longer breaks the "N doc pages" claim.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`, `pyreon-lint` and the `zero build` summary now share one terminal look: one palette in truecolor (dark and light terminals) and 16 colours, plain under `NO_COLOR`, `TERM=dumb` or a pipe, with ASCII symbols when the locale is not UTF-8. `PYREON_CLI_THEME=light|dark` or `COLORFGBG` picks the light palette; `FORCE_COLOR=3` forces truecolor.

  - doctor: findings read `✗ gate/rule · message`, then `↳ path:line:col`, then `fix:`; long messages wrap at 100 columns; skipped gates list one per line; the footer says `1 gate`, not `1 gates`.
  - lint: file paths are shown relative to the working directory, messages wrap at 100 columns with the rule id kept, rule-option (config) diagnostics are printed instead of being dropped from text output, and a CLI run ends with the fixable count, file count and elapsed time (a clean CLI run prints `✓ no problems`). The watch-mode clear-screen sequence is no longer written to a pipe.
  - zero build: the summary header names the mode and adapter, asset paths are never truncated, sizes are right-aligned, and the last line is the verdict (`✓ built in 1.5 s · 82 assets · 13 prerendered pages`). `zero build` no longer prints a separate `Build completed in Nms` after it. The route-mode table is coloured when the terminal supports it.

  `--json`, `--gha` and lint's `compact` output are unchanged byte for byte.

- [#4654](https://github.com/pyreon/pyreon/pull/4654) [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `detectPyreonPatterns` code `css-prop-on-component` (24 codes): `css` passed to a component in JSX. The message and the suggestion point at a named `.multiple()` modifier applied by name (`multiple="look"`). Not fixable. The detector knows no library, so it also reports `css` on a `@pyreon/coolgrid` component; the lint rules skip those. `pyreon doctor` leaves the code to the lint gate (`pyreon/prefer-style-modifier`, `pyreon/no-raw-css-string`), which only runs in a project that declares `@pyreon/elements`, so an Emotion `css` prop is not reported.

- [#4159](https://github.com/pyreon/pyreon/pull/4159) [`11d628e`](https://github.com/pyreon/pyreon/commit/11d628ed61551323d638acd0f80a5bb87af26cf4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Starter-app fixes in `create-pyreon-app`:

  - The code samples on the app starter's home, counter, posts and dashboard pages kept their line breaks only in source. JSX drops a line break between children (in every JSX implementation, `<pre>` included), so they rendered as `state(0)const doubled = …`. Each line now ends with an explicit `{"\n"}`.
  - The next-steps note uses the package manager the scaffolder was invoked with (`npm_config_user_agent`): `npm install` / `npm run dev` after `npm create`, `pnpm dev` after `pnpm create`, and so on. The monorepo template keeps bun, because its root scripts call `bun run --filter`.
  - The lint prompt said "59 Pyreon-specific rules"; the registry has 133. The prompt is now a `lint-rule-count` claim surface of the doc-claims gate (`@pyreon/cli`), so CI fails when it drifts again.
  - The starter footer reads "signal-based, fine-grained" instead of "blazing fast".
  - `pyreon/no-secret-in-shared-module` treats `npm_config_user_agent` as environment plumbing, not a secret. Package managers set it to name themselves.

- [#4291](https://github.com/pyreon/pyreon/pull/4291) [`92cdc7d`](https://github.com/pyreon/pyreon/commit/92cdc7d7d192c61b7f1141c3c947e7cd83a6f579) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s doc-claims gate now checks every count of the canonical primitives in the files that carry it, however the count is phrased. It used to check only exact phrases such as "the N canonical primitives", so "21 primitives plus Transition…" on the primitives page and "all N canonical primitives" in the multiplatform guide went unchecked, and both were stale.

- [#4574](https://github.com/pyreon/pyreon/pull/4574) [`99410d7`](https://github.com/pyreon/pyreon/commit/99410d778d109177cbd368cbb9ef8042cfbd5881) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` doc-claims now counts only published packages when it compares the "N of M published packages have a manifest" claim, so an unpublished (private) package with a manifest no longer skews the derived exempt count.

- [#4479](https://github.com/pyreon/pyreon/pull/4479) [`e195518`](https://github.com/pyreon/pyreon/commit/e195518d5ac7384a0c6cafbfc3b4b4f3c1f3a1c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s doc-claims gate (in the Pyreon repository) now also checks the lint rule and category counts on the marketing site's content files, its blog posts and the share-image alt text, so a rule addition fails the gate until the site copy says the new number.

- [#4756](https://github.com/pyreon/pyreon/pull/4756) [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - User-facing commands are scoped: `pyreon add @pyreon/loom` / `@pyreon/atlas` print `npx @pyreon/loom …` / `npx @pyreon/atlas …`, the compiler's diagnostics say `npx @pyreon/cli upgrade`, and the MCP missing-catalog message says `bunx @pyreon/atlas scan`. An unscoped `npx loom` / `npx pyreon` runs whatever npm package has that name when ours is not installed locally. The doctor's `doc-claims` gate now checks the string text of published source for such commands, not only docs pages and READMEs.

- [#4628](https://github.com/pyreon/pyreon/pull/4628) [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs now state the real count of `@pyreon/document` output formats (20) everywhere, and the native compiler's `Date` notes match what it does.

  The `@pyreon/document-primitives` description and README still said "14+ formats". The doctor's doc-claims gate now refuses the "N+" form of every count claim it checks, not only the claims that listed a hedge pattern, and it reads the document-primitives README and `llms-full.txt` too. The native compiler's warning for an unsupported `Date.*` static now names `Date.parse` and `Date.UTC` as supported, since both lower.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4639](https://github.com/pyreon/pyreon/pull/4639) [`d647a70`](https://github.com/pyreon/pyreon/commit/d647a702943d0779f56dddd05fa2801de3aa794a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor --fix` now reports what it changed, and only what is still wrong.

  - `lint({ fix: true })` moves the diagnostics whose fix it wrote to the new `LintFileResult.fixed` field instead of discarding them. A fixable diagnostic whose fix was deferred because it overlapped another fix now stays in `diagnostics` (it used to vanish unfixed), so a second `--fix` pass applies it.
  - The doctor `lint` gate lists every applied fix as an `info` finding (`lint/auto-fixed-<rule>`), the way the react-patterns gate already listed its migrations. Before, a fix such as `no-autofocus` removing an `autoFocus` attribute appeared nowhere in the report.
  - Under `--fix` the two gates that write (react-patterns, then lint) run first and in sequence, and the read-only gates run after them. Before, all gates ran together, so `pyreon-patterns` read the pre-fix source and reported findings the same run had already fixed.
  - The `pyreon/no-autofocus` fix removes an attribute that is alone on its line together with that line, instead of leaving a whitespace-only line.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` (doc-claims) now keeps the marketing site's counts from going stale by construction: the site content carries `{{@key}}` placeholders for counts that are facts about the repository (anti-patterns, products, lint rules and categories, MCP tools, hooks, packages), resolved from their sources when the site is built, and the gate refuses a count written in digits in those sentences and a placeholder it cannot resolve. The package count stays one named constant in the content set (`_counts.json`), which holds the maintainer's decision instead of the repository's published count.

- [#4558](https://github.com/pyreon/pyreon/pull/4558) [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Input that does not parse no longer gets a clean verdict.

  The detectors parse with an error-recovering parser, so on code they cannot read they found nothing, and "nothing" was reported as a pass. MCP `validate` answered `✓ No issues found` for an unclosed `<div>`, stray tokens, prose, empty input and, most often, code still wrapped in a markdown fence (the backticks parse as template literals, so the code became a string the detectors skipped).

  - `@pyreon/mcp`: `validate`, `explain_reactivity`, `migrate_react`, `migrate_pyreon` and the `componentSource` of `diagnose` / `explain_error` check the input first. A syntax error is the verdict (`✗ Syntax error at line L, column C: <message>`), with any findings from the part that parsed listed under it. A single surrounding markdown fence is stripped, the code inside is checked, and the result says so. Several fences or prose around the code, empty input, and `.vue` / `.svelte` filenames are reported as such. Output for valid input is unchanged.
  - `@pyreon/compiler`: new `findSyntaxErrors(code, filename)` in `@pyreon/compiler/analyze`, the shared "did this parse?" check, in the parse mode the filename names. `auditIslands` lists files that do not parse in `summary.unparseableFiles` and no longer reports a clean audit while there are any.
  - `@pyreon/cli`: `pyreon check` reports a file that does not parse as a `syntax-error` finding (non-zero exit), and `--fix` leaves it untouched.
  - `@pyreon/lint`: a file that does not parse gets one `pyreon-lint/parse-error` error and no rules run on it (it used to come back as "no problems").

- [#4289](https://github.com/pyreon/pyreon/pull/4289) [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `migrateReactCode` (MCP `migrate_react`, `pyreon check --fix`, `pyreon doctor --fix`) now produces Pyreon that updates. Reads of `useState` / `useMemo` values become `count()`. Setter calls become `count.set(v)` / `count.update(fn)`, and a setter passed as a value becomes a value-or-updater function. `useReducer` becomes a signal plus a `dispatch`. A body-level `const` derived from state becomes a `computed`, and a `return` that reads state outside JSX becomes an accessor. `memo` / `forwardRef` are really unwrapped, and the ref arrives as `props.ref`. `useRef(value)` becomes `{ current: value }`, not a signal. `createRoot(el).render(app)` becomes `mount(app, el)`, `<Fragment>` becomes `<>`, and `useNavigate` / `useParams` / `Link` / `Outlet` map to `@pyreon/router`. `dangerouslySetInnerHTML` and `onChange` on selects and checkboxes are left alone. References are resolved lexically, so shadowing locals are untouched. What cannot be converted safely stays in place with its React import and is listed in the new `MigrationResult.manual` (line and column in the migrated code, reason, suggestion). `migrate_react` lists those notes together with whatever `validate` still finds in the output, and `pyreon check --fix` / `doctor --fix` report them as `not-migrated` findings.

  When two planned rewrites overlap, `migrateReactCode` now throws `[Pyreon] migrateReactCode: two rewrites overlap at offset N` instead of silently dropping one, and `diagnoseError` (MCP `diagnose` / `explain_error`) explains that error: find the construct at that offset, convert it by hand, migrate the rest, and report the input.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon check` and doctor's react-patterns gate no longer skip files whose only React habit is `.map()` in JSX, `onChange` on an input, a compound `.value +=` on a signal, a bare `memo(...)`, or `useLayoutEffect`. `hasReactPatterns` is now derived from one trigger per detector code (`REACT_PATTERN_TRIGGERS`, typed over `ReactDiagnosticCode`), so it cannot drift from the detectors. `hasPyreonPatterns` now also passes Plain Mode modules, so `plain-mode` findings reach `pyreon check` and doctor.

  Breaking (types): five `ReactDiagnosticCode` members that no detector ever emitted are removed — `use-layout-effect` (reported under `use-effect-*`), `dangerously-set-inner-html` (a supported Pyreon prop), `key-on-for-child`, `create-context-import` and `use-context-import` (reported under `react-import`).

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

- [#4490](https://github.com/pyreon/pyreon/pull/4490) [`01da8e9`](https://github.com/pyreon/pyreon/commit/01da8e984c9e4812a579e7ffccfba0796d69100c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor --full`: the `bundle-budgets` gate reads each package's size ceiling from `scripts/size-budgets/packages/` (one file per package) instead of the single `scripts/bundle-budgets.json`, and its fix hint names the scoped `--update=<package>` command.

- [#4477](https://github.com/pyreon/pyreon/pull/4477) [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `<For>` row that reads a field of an item replaced under the same key is now caught before it ships.

  On the web, `<For each={todos} by={(t) => t.id}>` runs a row once per key. An update such as `todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))` keeps the key, so the row is kept and `{t.done ? …}`, `class={t.done ? …}` or `<Row todo={t} />` with `props.todo.done` keep showing the first value. iOS and Android redraw the row, so the same source was right on two targets and stale on the web.

  - `detectPyreonPatterns` has a new code, `for-stale-item-field`, so `pyreon check`, the MCP `validate` tool and the Reactivity Lens report it. It fires only when the file also replaces items under their key and the read field is one that update overrides. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so it is skipped.
  - `@pyreon/lint` has the matching rule, `pyreon/no-stale-for-item-field` (error in `recommended`, accepts `exemptPaths`). There are now 134 rules.
  - The `diagnoseError` catalog (the MCP `diagnose` tool) recognises the symptom ("my <For> row does not update").
  - The fix in each message: read the live value by key through a call (`isDone(t.id)`), which stays reactive on the web and lowers to a plain lookup on native, or give the field its own signal.
  - The `@pyreon/primitives` docs example now reads `done` by id.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d), [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6), [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e), [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60), [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5), [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6), [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c), [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69), [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`11d628e`](https://github.com/pyreon/pyreon/commit/11d628ed61551323d638acd0f80a5bb87af26cf4), [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`d647a70`](https://github.com/pyreon/pyreon/commit/d647a702943d0779f56dddd05fa2801de3aa794a), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989), [`ce9bc6e`](https://github.com/pyreon/pyreon/commit/ce9bc6eb2d2bd3f568f178285a398c6e80ba1a30), [`5ab63c0`](https://github.com/pyreon/pyreon/commit/5ab63c0446a68b3cf9e1e570f01a3b214d4e54f9), [`ed64a88`](https://github.com/pyreon/pyreon/commit/ed64a888f24d7123b85dda6992a6d641287945f8), [`8597765`](https://github.com/pyreon/pyreon/commit/8597765db1c4bd1f45029eb12aeb49325609622f), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`28e40ff`](https://github.com/pyreon/pyreon/commit/28e40ff64dbc6e880302258d3705a885feed5f41), [`e195518`](https://github.com/pyreon/pyreon/commit/e195518d5ac7384a0c6cafbfc3b4b4f3c1f3a1c6), [`d5edb24`](https://github.com/pyreon/pyreon/commit/d5edb24fd7e9e1aefd23372bac54b13e29769009), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1), [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`1a82dcc`](https://github.com/pyreon/pyreon/commit/1a82dcc99c3e4fe9e1b3ba071373003e983befa5), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/compiler@0.54.0
  - @pyreon/lint@0.54.0

## 0.53.0

### Minor Changes

- [#3797](https://github.com/pyreon/pyreon/pull/3797) [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler`'s main entry is now TypeScript-free. Everything that parses with the TypeScript compiler API moved behind three new subpaths, so consumers that only need `transformJSX` (the Vite plugin's static graph, test harnesses, bundler integrations) no longer load `typescript`. **Breaking for direct importers — migrate the import path:**

  - `@pyreon/compiler/analyze`: `detectReactPatterns`, `hasReactPatterns`, `migrateReactCode`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `migratePyreonCode`, `AUTO_FIXABLE_PYREON_CODES`, `analyzeReactivity`, `formatReactivityLens`, `firesToCreationSiteFindings`, `mergeFireDataIntoFindings` (+ types)
  - `@pyreon/compiler/audits`: `auditTestEnvironment`, `auditIslands`, `auditSsg`, `auditNative`, `detectNativePatterns`, `auditContent` and the content-audit helpers, their `format*` helpers, `generateContext` (+ types)
  - `@pyreon/compiler/validate`: `analyzeValidate`, `emitSchemaSource`, `emitValidator`, `isEmittable` (+ types)

  The main entry keeps `transformJSX`, `transformJSX_JS`, `rocketstyleCollapseKey`, `scanCollapsibleSites`, `TPL_HOLE_ATTR`, `transformDeferInline`, the Plain Mode functions, the fs-route convention and island naming. `@pyreon/compiler/diagnose`, `/plain` and `/fs-route-convention` are unchanged.

  `transformClientDirectives` (`hydrate="…"` attribute lowering) is removed: nothing in the repo used it. `@pyreon/vite-plugin` now loads its validator rewriting, the islands doctor-lite and the `.pyreon/context.json` scanner lazily, only when those features run. `@pyreon/cli`, `@pyreon/mcp`, `@pyreon/lint` and `@pyreon/atlas` import from the new subpaths.

### Patch Changes

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Return usage and gate names for `pyreon doctor --help` and `-h` before
  validating options or running project audits. Help previously ran the full
  audit, making a quick documentation command slow and CI checks unreliable.

- [#3824](https://github.com/pyreon/pyreon/pull/3824) [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the multiplatform (PMTC) project audit out of the web compiler and into the native one, and make the web-only package map exist exactly once.

  **Breaking (`@pyreon/compiler`, 0.x minor):** `auditNative`, `detectNativePatterns` and the `Native*` types are no longer exported from `@pyreon/compiler/audits`. Import them from the new `@pyreon/native-compiler/audit` subpath instead. The web compiler no longer carries a second generated copy of the web-only package map; `@pyreon/native-compiler` owns it (`src/web-only-packages.ts`) and the parser's import warning and the audit both read that one set. The diagnose catalog gained an entry that names the new location when an importer hits the old one.

  **`@pyreon/native-compiler`:** new `./audit` subpath exporting `auditNative` and `detectNativePatterns`. It is deliberately a separate, light entry: it needs only `oxc-parser` and the package map, so it does not pull the Swift/Kotlin emitters. It parses with oxc (what PMTC itself uses); a file oxc cannot parse is skipped, where the previous TypeScript-API parser recovered from syntax errors.

  **`@pyreon/cli`:** `pyreon doctor` `native-audit` gate now loads the audit lazily from the optional peer `@pyreon/native-compiler`. When it is not installed the gate SKIPS with an install hint (never a crash, and its category is excluded from the score rather than counted as 100).

  **`@pyreon/mcp`:** `validate` loads the native detector lazily from the optional peer. When absent, a snippet that imports `@pyreon/primitives` still gets the React and Pyreon checks, and the response says the native checks were skipped and how to install them.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5), [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424), [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4), [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/compiler@0.53.0
  - @pyreon/lint@0.53.0

## 0.52.0

### Minor Changes

- [#2741](https://github.com/pyreon/pyreon/pull/2741) [`019d5d1`](https://github.com/pyreon/pyreon/commit/019d5d1118d172c333b885122bb5ad286c1bcb50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`atlas verify <Component>` — the write → verify → fix loop, and a scan that says WHICH check failed.**

  A scan reported `41 verified, 2 failing`. That counts _scenarios_, and it withholds the finding: six checks run per scenario, and the one that failed is the whole content of the message. Answering "which check?" meant opening `atlas-catalog.json` and walking it by hand.

  - **Every run now prints a per-check tally** — `checks: a11y 18/20 ✗ · interaction 43/43 · ssrParity 43/43 · leak 43/43` — plus `not run:` lines naming the checks that were unavailable and why. This is not cosmetic: on a package where `@pyreon/runtime-server` does not resolve, the scan reports **1090 of 1090 scenarios verified** having run two of the six checks. True, and completely misleading without the tally.
  - **A failing scan now prints the failing CHECK and its findings**, not a bare list of scenario ids. Capped at 20 rows on a whole-catalog scan, and the cap reports itself.
  - **New `atlas verify [Component] [--cwd <dir>] [--json]`.** Discovery still walks the project — a component's file is not known until it does — but decoration and verification run only for the match. Measured on `@pyreon/ui-components` (108 components, 1090 scenarios): 1.35s full scan against 0.90s scoped to one component's 60 scenarios; the verify work drops ~18× while discovery dominates the residual, so it is a focus tool first and a speed tool second. Failing scenarios print uncapped. `--json` emits the report as data for an agent to branch on.

  Three refusals in `atlas verify` are deliberate. It **never writes `atlas-catalog.json`** — a one-component catalog would replace the real one and silently break the agent guide, the MCP tools and `atlas check` for everything else. An **unmatched name exits non-zero** with suggestions, because filtering to nothing otherwise reports "0 scenarios, 0 failing", which reads as a pass. And a run where **nothing could be verified exits non-zero** too: zero failures is not a pass when zero checks ran.

  **Load errors are classified instead of blanket-blamed.** `virtual:zero/routes` is a module a build plugin synthesises; the import is correct and unresolvable only because Atlas does not run that plugin. Every scan of every zero app printed "fix the import and re-run" for it. Those are now reported separately, as "nothing to fix" — while still stating that a component defined in such a file would be absent, which is the half that remains true. A genuinely broken import keeps the loud, actionable message.

  **Fixes a pre-existing arg-parsing bug**: `--cwd` was missing from the value-flag set, so any command reading a positional alongside it took the _path_ as that positional. `atlas check Button --cwd ./ui` parsed `./ui` as the component's args JSON and reported "could not parse the args" for a command line that is entirely correct.

  `CHECK_KEYS` and `CheckKey` are now exported from the plugin registry as the single owner of the check list, so a seventh check cannot be merged into verdicts while going uncounted in the report.

  `pyreon atlas --help` lists the new `verify` subcommand (`@pyreon/cli` passes every argument through, so the command itself already worked — the help text was the gap).

- [#3665](https://github.com/pyreon/pyreon/pull/3665) [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon upgrade` now runs versioned codemods for the breaking changes an upgrade crosses: every codemod introduced after the project's lowest declared `@pyreon/*` version and at or before the target, oldest first. A dry run lists the files each would change; `--write` applies them; `--json` reports them under `codemods`. The first codemod, `zero-remove-vite-option` (0.52.0), removes the never-read `vite` option from `zero({...})` and keeps its value as a comment.

- [#3116](https://github.com/pyreon/pyreon/pull/3116) [`1dcfb39`](https://github.com/pyreon/pyreon/commit/1dcfb3984d41b01f36104a6e06ed9d655965e2e5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s distribution gate now names an unbuilt checkout correctly when
  the package ships an ambient declaration under `src/`.

  The gate discriminates two causes of "no source maps in the tarball" — a real
  `files`-array defect, and a checkout that was simply never built — because they
  need opposite fixes. It decided by asking whether the tarball contained any
  `.js`/`.d.ts`, but a `.d.ts` is indistinguishable by extension from hand-written
  source, and 19 published packages ship exactly that (`src/env.d.ts`,
  `src/sharp.d.ts`, `src/vite-raw.d.ts`) while listing `src` in `files`. One
  authored file answered "yes, this was built", so an unbuilt checkout got the
  files-array message the discriminator exists to stop printing.

  Built output is now JS, plus declarations outside `src/` — so a types-only build
  (`lib/index.d.ts`) still reports as a real defect.

- [#2751](https://github.com/pyreon/pyreon/pull/2751) [`c000667`](https://github.com/pyreon/pyreon/commit/c0006673ffb70e9a23ca08076a94a5760526f2df) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`get_api` now answers for `@pyreon/a11y` and `@pyreon/rich-text`.** Both had manifests and ZERO api-reference entries, so an agent asking about them got nothing — 53 packages were served, not 56. A manifest is the docs pipeline's INPUT; an api-reference entry is what an agent can retrieve, and nothing connected the two. Adding their marker pairs generates 7 and 3 symbols respectively from the manifests they already had.

  `check-mcp-docs` now gates that: a package with a manifest that `get_api` cannot answer for is a failure, with the marker-pair fix printed. It checks reachable KEYS rather than markers, because a package may legitimately be served by hand-written entries (`@pyreon/i18n` is) and demanding a marker would force a migration the pipeline makes optional.

  **`check-doc-claims` gained 7 claim sites (23 → 30)**, covering counts that had rotted precisely because nothing watched them: the MCP tool count (CLAUDE.md said 18, actual 19), manifest coverage ("52 of 65 published packages", actual 56 of 75), the manifest-exempt count (13, actual 19 — the six `native-*` packages joined the list), and three claims in `@pyreon/primitives`' README.

- [#3077](https://github.com/pyreon/pyreon/pull/3077) [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `@pyreon/lathe` — spec-to-client code generation for the Pyreon stack.

  Reads an OpenAPI 3.x document and emits `@pyreon/validate` schemas,
  `@pyreon/http` endpoints, `@pyreon/query` hooks, deterministic mock fixtures and
  `@pyreon/atlas` scenarios. Available as `pyreon lathe generate` alongside
  `pyreon atlas` and `pyreon loom`, and configured from a `lathe` section in
  `pyreon.config.*`.

  The `multiplatform` target is the part without a direct analogue elsewhere. The
  native compiler lowers only a subset of TypeScript and has no module graph — it
  recognises a client, a schema and a call only when they share one file's top
  level — so Lathe emits an additional self-contained module per tag, a layout no
  human would maintain and exactly the one the compiler wants. It then runs the
  real compiler over its own output and checks for the POSITIVE marker, because
  zero warnings is not evidence of lowering: a standalone hook wrapping `useQuery`
  produces no warnings and emits Swift that cannot find the symbol.

  Spec parsing is first-party, including a YAML reader scoped to the OpenAPI
  subset that refuses anchors, merge keys, explicit tags and tab indentation with
  a line number rather than mis-reading them.

- [#3121](https://github.com/pyreon/pyreon/pull/3121) [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Role-aware rule tiers — one config now covers server, client, isomorphic and
  multiplatform code, with no glob `overrides`.

  A general-purpose linter splits backend from frontend with hand-written globs
  the user keeps in sync. A framework does not have to guess: an fs-router API
  route, a `node:` import, an `island()` call and an entry file each PROVE where
  a file runs. `resolveFileRole()` reads them, strongest signal first, and
  defaults to `shared` — the strict answer, because an isomorphic file must
  satisfy both sides and guessing either one silently disables the other's rules.

  **This was already happening, badly.** Two rules classified server files with
  `filePath.includes('server')`, and `observer` contains `server` — so
  `use-intersection-observer.ts`, a client hook, was treated as a server file by
  both. Reproduced against `lintFile`, then fixed. A third rule re-implemented
  `isTestFile` inline, omitting `/__tests__/`.

  **Eleven new rules across five new groups** (113 rules, 25 categories,
  10 groups). Every one gated by the RUNNER via `appliesTo`, never by the rule —
  `exemptPaths` was opt-in per rule and 55 of 102 silently ignored it, and a role
  gate written rule-by-rule would repeat that exactly.

  - **`isomorphic`** — `no-locale-dependent-format`, `no-timezone-dependent-date`,
    `no-unstable-render-id`, `no-node-builtin-in-component`. Hydration mismatches
    that are correct in every unit test and wrong for some users in production.
  - **`backend`** — `no-sync-fs-in-request-path`, `no-floating-promise-in-handler`.
  - **`web-perf`** — `prefer-passive-listener`, `no-unbounded-raf-loop`.
  - **`portable`** — `no-out-of-subset-construct`, `no-platform-branch-without-fallback`.
    PMTC warns about these too, but only for files a native app's entry graph
    reaches; the catalog names that gap directly ("a feature no example uses is
    one no gate ever compiles"). These fire at authoring time instead.
  - **`js`** — `require-error-cause`.

  **Precision came from measurement, not taste.** Run unscoped against this repo
  the first cut produced **over 5,000 findings**; reading them produced five
  narrowings, and the final count is **11**:

  | finding              | cause                                                            | narrowing                                                |
  | -------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
  | 4,388 subset         | web-only internals are entitled to the whole language            | fires only where `portablePaths` says a file must travel |
  | 469 floating promise | a shared util is not a request handler                           | the file must EXPORT a handler                           |
  | 149 sync fs          | Vite plugins and the compiler are server-role, not request paths | same handler gate                                        |
  | 14 raf               | a one-shot frame is ordinary                                     | must schedule ITSELF                                     |
  | 1 raf                | a double-rAF terminates                                          | self-REFERENCE, not merely nested                        |
  | 11 locale            | benches print to a console                                       | `bench/` and `e2e/` are build role                       |
  | 2 timezone           | `new Date(y, m, d).getDate()` is timezone-independent arithmetic | only Dates representing an INSTANT                       |
  | 2 error-cause        | a custom error class has no options slot                         | built-in error constructors only                         |

  **Two real bugs found and fixed by the new rules.** The scaffolded dashboard
  template formatted money and dates with no locale in 14 places — every
  generated app shipped a hydration mismatch on its own front page. Fixed with a
  `lib/format.ts` that pins locale AND timezone, which is also the pattern users
  should copy. And five `throw new Error(msg)` sites inside `catch` now pass
  `{ cause }`, so the stack points at what actually broke.

  Also closes the review finding on `no-unsanitized-inner-html`: a dead
  assignment was a half-written hop loop, and finishing it fixed a real
  false positive — a sanitized value that had been renamed once
  (`const body = clean`) was flagged.

- [#3121](https://github.com/pyreon/pyreon/pull/3121) [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every rule now runs on this monorepo, and every rule is proven to fire.

  Three silent holes, each the same shape — a capability that worked for a
  hand-maintained subset, where being outside the subset was indistinguishable
  from being inside it.

  **Two rules could never fire.** `pyreon doctor`'s lint gate scans each
  package's shipped `src/**` minus tests, fixtures and `.d.ts`. Two rules'
  subject is exactly what that removes: `no-query-selector-cast-in-test` and
  `vitest-config-uses-shared`. Both were configured `error`; 2,159 test files
  and 115 vitest configs existed and **none were in scope**. A rule now declares
  its surface via `RuleMeta.scanTarget` (`'source'` | `'test'` |
  `'packageConfig'`) and the gate collects what the enabled rules need, each
  extra target as its own pass with every other rule off — running the full set
  over tests would reintroduce the fixture noise the exclusions exist to prevent.

  Turning them on found **280 `querySelector(…) as HTMLX` sites across 92
  files** — the exact class `no-query-selector-cast-in-test` exists to prevent,
  re-accumulated since PR [#963](https://github.com/pyreon/pyreon/issues/963) eliminated 122 of them. They are routed to the
  advisory ratchet at a seeded baseline of 280, which can only shrink. That is
  strictly more enforcement than the zero they had, and the burn-down is a
  follow-up.

  **`exemptPaths` was honoured per rule** — a rule had to call `isPathExempt`
  itself and **55 of 101 did not**, so an exemption configured for one of those
  parsed, validated, and did nothing. It is now applied centrally in the runner,
  before `rule.create()`, so it means the same thing for every rule by
  construction.

  Because it is now a runner-level option rather than a per-rule one, option
  validation recognises it on every rule — configuring it on a rule whose schema
  omits it used to warn `unknown option "exemptPaths"` about an exemption that
  demonstrably works. The 46 per-rule `isPathExempt` bails are deleted: the
  central skip runs before `rule.create()`, so they were unreachable.

  **A config key naming nothing was silently ignored.** This repo shipped
  `pyreon/dangerously-set-inner-html` — with an `exemptPaths` list — for a rule
  that has never existed. Unknown `rules` / `groups` keys are now config
  diagnostics with a did-you-mean.

  **Verification:** a new fires-invariant asserts all 101 rules produce their
  diagnostic on a defect fixture and stay silent on the corrected one, with only
  that rule enabled, and asserts the fixture map is total over the registry.
  Building it found 13 fixtures wrong and **zero broken rules** — and it then caught the new rule below before it had a fixture, which is the case it exists for.

  **New rule — `pyreon/no-unsanitized-inner-html`** (opt-in, `warn`). Pyreon
  assigns `dangerouslySetInnerHTML`'s `__html` **raw** by design — React parity,
  the developer owns sanitization, and unlike the sibling `innerHTML` prop no
  sanitizer applies. That is the most direct XSS vector a Pyreon app has, and it
  was caught by nothing. The gap was recorded but not closed: the ghost config
  entry above was `pyreon/dangerously-set-inner-html`, complete with an exemption
  for the one file that legitimately uses it.

  It stays quiet on everything it cannot prove — a string literal, a
  substitution-free template literal, a sanitizer call, and one hop through a
  same-file `const`, so the idiomatic `const clean = DOMPurify.sanitize(dirty)`
  is recognised. Opt-in because it is a judgement call about a prop that is
  legitimately used with your own sanitizer.

  It found **4 raw sinks** in this repo, ratcheted alongside the others. One is
  worth a look on its own: `<Icon svg={…}>` renders caller-supplied markup raw,
  so an app passing untrusted SVG through it has an XSS hole. The other three
  are library output (mermaid, katex) and an `aria-hidden` gutter built from
  line numbers.

  **Also fixed:** the code editor's gutter line numbers failed WCAG AA — 2.45:1
  (light) and 2.63:1 (dark) against a 4.5:1 requirement. Now 4.55:1 and 4.75:1,
  one palette step each.

  The repo's config runs all 101 rules: non-opt-in at `error`, opt-in at
  advisory severity so the ratchet locks them at zero. Four rules stay off with
  stated reasons — `no-ternary-conditional` and `no-and-conditional` are style
  preferences whose own docstrings say they are not correctness rules, and
  gating CI on them would fail correct code.

- [#2833](https://github.com/pyreon/pyreon/pull/2833) [`2e12add`](https://github.com/pyreon/pyreon/commit/2e12addb54586212dce479699d7ea70f084d1a7e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship co-located native ports, and gate that they always do.

  - **`@pyreon/table`**: its `PyreonTableState` Swift/Kotlin ports (added in [#2828](https://github.com/pyreon/pyreon/issues/2828))
    were declared via `pyreon.native` and compiled by the co-source gate, but the
    package's `files` array did not include `native/swift` / `native/kotlin` — so
    the ports never reached the published tarball. A native app installing
    `@pyreon/table` could not resolve them. Added the two `files` entries.

  - **`@pyreon/cli`** (`runDistributionGate`, i.e. `pyreon doctor` + the
    `check-distribution` CI gate): a new rule, `distribution/native-source-not-
    shipped`, fails any package that declares `pyreon.native` but omits the
    declared native source dirs from `files`. This is the class of bug above —
    a co-located port that builds in-repo but is absent from npm. It surfaced two
    real instances (`@pyreon/sync`, `@pyreon/table`), both fixed here.

- [#3122](https://github.com/pyreon/pyreon/pull/3122) [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode follow-up tier: deep state, the classic→plain codemod, readiness report, Lens verdicts, and native-target support.

  - **Deep state** — `let user = state({ … })` / `state([ … ])` (a literal object/array initializer) now lowers to `signal(createStore(...))`: member writes (`user.name = x`) and array mutations (`todos.push(t)`) notify with per-key granularity, whole reassignment replaces the store, and every JSX position stays live through the existing signal machinery. `state.raw(v)` opts a literal out to a shallow signal (replace-the-value semantics); non-literal initializers stay shallow — the split is static. Total tracking hoists conditional static member paths (`void (user().name);`), never a write target.
  - **Codemod + readiness** — `pyreon plain [paths] [--write] [--json]`: per-binding classic→plain migration (`migrateToPlain` in `@pyreon/compiler`) whose dry-run is the readiness report with a declined-shape histogram. Object-literal signals convert to `state.raw(...)` — the codemod never changes semantics. A seeded round-trip fuzz oracle (classic → codemod → compile → behavioral DOM diff) locks both directions.
  - **Reactivity Lens** — plain pre-pass warnings surface as `plain-mode` footgun findings in `analyzeReactivity`, at their source locations.
  - **Native targets** — the PMTC compiler runs the same pre-pass via the new light `@pyreon/compiler/plain` subpath; a plain shared-source file emits byte-identical Swift/Compose to its classic twin.
  - **Cross-module** — the vite-plugin signal-export registry now recognizes `state.raw(...)` exports; imported-state member-write warnings give conditional (deep vs shallow) guidance.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3677](https://github.com/pyreon/pyreon/pull/3677) [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` is now a member of the compiler's canonical primitive set. It was lowered on both targets but missing from `CANONICAL_PRIMITIVES`, so an `<Audio>` the emitter could not read (a non-literal `src`) fell through to generic emit with no warning, while the same `<Video>` warned. A new test checks that the set matches `@pyreon/primitives`' exports, and the per-primitive typecheck suite now compiles `<Audio>` and `<Video>` too (it had pinned the count at 15).

  Docs: the primitive count, which had drifted to 15, 16 and 18 in different places while the package exports 17, is corrected everywhere and now checked by `check-doc-claims`. The primitives manifest fixes `<Scroll>`'s prop name (`axis`, not `direction`) and the `<Link>`, `<Layer>` and `<Modal>` descriptions, and notes that `justify`/`wrap` and `<Link external>` are ignored on iOS and Android. The `prefer-canonical-primitive` lint message no longer quotes a count.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3691](https://github.com/pyreon/pyreon/pull/3691) [`99ed841`](https://github.com/pyreon/pyreon/commit/99ed8417ee2541158b92ff6c105ce96d9a959524) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation accuracy pass over the five CLI packages — no runtime changes. `@pyreon/cli`'s README was missing the `check`/`plain`/`add`/`new`/`mcp`/`atlas`/`loom`/`lathe` commands entirely and undercounted `doctor`'s gates (8/10 instead of 13/15); rewritten against the current source, and the docs site gained `pyreon plain`/`pyreon loom`/`pyreon lathe` sections plus the `dependency-fabric` gate that two reference tables had dropped. `@pyreon/zero-cli`'s docs described `zero create` as a broken, prompt-less "copy the default template" shortcut (its actual pre-fix behavior, per the source's own history comment) instead of the full `@pyreon/create-zero` delegate it is today, and were missing `zero doctor --full` / `zero dev --routes`. `@pyreon/create-zero`'s README was missing the `monorepo` template, the `isr` render mode, `--preset`, the `--with-<feature>`/`--no-<feature>` flags, and `--typed-routes`. `@pyreon/create-multiplatform`'s docs never mentioned `--dir`/`--help`, the kebab-case project-name validation, the non-empty-target-dir refusal, or the generated `lint`/`release:keystore`/`release:android` scripts. `@pyreon/native-cli`'s README still claimed `"private": true` and "not published to npm", which stopped being true when the package started publishing; rewritten to document its full `build`/`check`/`assets`/`stage-web`/`wire` command surface.

- [#3109](https://github.com/pyreon/pyreon/pull/3109) [`a1ccd9b`](https://github.com/pyreon/pyreon/commit/a1ccd9ba5016141ea836e255f376063980a91a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`'s distribution gate now distinguishes "this checkout was never
  built" from "the `files` array excludes source maps".

  Both produce a tarball with no `.map` files, and the gate blamed the second for
  both. In a fresh worktree — where `lib/` does not exist yet — that sent people
  to read a `files` array that was never wrong. The tarball's own file list
  answers it: no `.js`/`.d.ts` at all means there was no built output to carry
  maps, and the fix is `bun scripts/bootstrap.ts`.

  Still an error either way; only the message and the finding code change
  (`distribution/unbuilt-checkout` for the new case).

  `check-native-srcdirs-drift` gets the same treatment. It resolves through the
  example's `node_modules`, so an under-installed checkout makes the resolver
  return a subset and the report inverts — "the app no longer declares these; drop
  the srcDir" is the opposite of the truth, and following it would delete working
  wiring. It now recognises the case and says to install. Its pure logic also gets
  its first tests.

- [#3675](https://github.com/pyreon/pyreon/pull/3675) [`153bb4b`](https://github.com/pyreon/pyreon/commit/153bb4b7da3d3b13d61aa588c6302d4ca7650948) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Accuracy fixes found by a docs audit:

  - `@pyreon/zero-content`: a directive opener with bare text after the name (`:::caution Title`, `:::details Label`, `:::math inline`) now warns for ANY name, not only the five callout types — an unknown name never became a directive, so it shipped as literal `:::caution …` text with no diagnostic. `:::math`, `:::mermaid` and `:::details` no longer emit a spurious "Unknown callout directive" warning.
  - `@pyreon/loom`: `loom --help` now lists `dev` (it was missing) and files `--json` under `scan`, where it applies.
  - `@pyreon/cli`: `pyreon loom` help and docstring name all three loom commands (`scan`, `dev`, `build`).
  - `@pyreon/lint`: `prefer-canonical-primitive` no longer cites a stale primitive count; `prefer-isserver`'s JSDoc no longer claims the rule is not auto-fixable.

- [#3696](https://github.com/pyreon/pyreon/pull/3696) [`96371fc`](https://github.com/pyreon/pyreon/commit/96371fc37676131db59e15c34f8c783c80835211) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Treat Loom's empty-workspace refusals as skipped dependency-fabric scans instead of reporting a false architecture warning.

- [#3392](https://github.com/pyreon/pyreon/pull/3392) [`e5567e3`](https://github.com/pyreon/pyreon/commit/e5567e3bf20fbf8d12e04a61747863a4a4e01fa2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three confirmed pre-release defects in the tools layer, each a case of a guard
  that recognised one SHAPE of its class and stopped there.

  **`@pyreon/lathe` — a `pattern` carrying a line terminator killed the whole
  generated schemas module.** `portableRegex` refused a `pattern` containing `/`,
  and its own comment says why: the emit writes `/${pattern}/`, so an
  unescaped `/` ends the literal. A regex literal is ALSO ended by all four
  JavaScript line terminators — `RegularExpressionChar` is built from
  `RegularExpressionNonTerminator`, "SourceCharacter but not LineTerminator", so
  LF, CR, U+2028 and U+2029 are illegal anywhere in one, character class
  included. `{"pattern": "a\nb"}` is legal OpenAPI, so this needed no bad faith
  to reach, and the damage is not a dropped constraint: `.regex(/a<LF>b/)` is
  `Unterminated regular expression literal '/a'`, which takes every model in
  `schemas.ts` with it — one spec field is a build-time failure for the whole
  generated client. All four are now refused alongside `/`. A raw CONTROL
  character is NOT a terminator and stays legal, which is the discriminating case
  and has its own spec, so the guard cannot quietly widen into "anything unusual".

  This is the FIFTH lexical context a spec-controlled string reaches in this
  package, after the line comment, the block comment, the string literal and the
  JSON literal — the other four already handle line terminators
  (`safeLineComment`, `q`, `jsonLiteral`), and the regex literal simply never
  joined them. The `injection.test.ts` suite gains it as a fifth context and keeps
  that file's discipline: the spec EXECUTES the emitted module, because
  arbitrary-code injection is not reachable through a regex literal while `/`
  stays refused, so "does this still parse" is the assertion that catches it and a
  string-level check is not.

  **`@pyreon/lint` — `no-query-selector-cast-in-test` missed three ordinary
  shapes.** Measured firing ZERO times on each, against a rule configured `error`:

  ```ts
  c?.querySelector('a') as HTMLAnchorElement // ChainExpression
  el.querySelector('x') as HTMLElement & { _x } // TSIntersectionType
  el.querySelectorAll('x') as NodeListOf<HTMLDivElement>
  ```

  The third is the sharpest: the rule's own docblock advertised `queryAll` for
  `querySelectorAll` while the callee test only ever accepted `querySelector`, so
  the advice named a case the matcher could not see. The guard listed two AST
  node types over a bare `MemberExpression` callee; the class is "a
  `querySelector` / `querySelectorAll` call, HOWEVER REACHED, cast to a type that
  MENTIONS an HTML element type". It now peels the wrappers that can sit between
  a cast and its call (`ChainExpression`, a second `as`, `!`) and WALKS the
  annotation (union, intersection, parenthesised, array, and type ARGUMENTS,
  which is where `NodeListOf<…>` hides the element type), so a spelling nobody
  has written yet is covered by construction. The angle-bracket cast
  (`<HTMLY>expr`) is the same defect and is handled too. Eleven real sites in the
  repo were reporting nothing and are now fixed with the typed helpers.

  **`@pyreon/lint` — `no-require-in-esm` flagged the escape hatch it recommends,
  and never looked at test files.** `const require = createRequire(import.meta.url)`
  is the one legitimate way to load a CJS-only artifact (a napi `.node` addon, a
  built CJS bundle) from an ES module, and the rule's shadow detection covered a
  parameter and an import but not a variable binding — so `vite-plugin`'s
  `plain-build.test.ts`, already correct and with a comment saying why, read as a
  finding. The binding is now counted like a parameter: released when its
  enclosing function exits, file-wide at module scope, so one `createRequire`
  cannot mute the rule for the file.

  Separately, the rule declared no `scanTarget` and therefore got the `source`
  default — but a `.test.ts` in a `"type": "module"` package throws
  `require is not defined` under real Node exactly as `src/` does. This repo was
  carrying 47 such calls across ten test files, all green, because bun defines
  `require` in ESM, which is this rule's entire premise. `RuleMeta.scanTarget`
  now accepts a LIST and the rule declares `['source', 'test']`. Resolve it
  through the new `scanTargetsOf` / `targetsScan` helpers rather than comparing
  with `===`, which silently matches nothing against a list — the same shape of
  silent hole the field exists to close.

  **`@pyreon/cli` — the doctor lint gate's extra `scanTarget` passes evaporated
  silently.** The PRIMARY scan already refuses to read an empty file list as a
  clean pass (`emptyScanResult` skips loudly, because a gate that inspected
  nothing must not score like one that inspected everything). The two
  `scanTarget` passes were added beside that guard and `continue`d on an empty
  match, so a pass that reached zero files left the gate green while every rule
  it exists to run reported nothing — the same class as its own neighbour's
  comment, one level down. An empty extra pass is now a `warning` finding that
  names the rules which did not run and cannot have passed.

  ***

  **One budget moved, and it is a gate finding rather than a size change.**
  `@pyreon/lint`'s bundle budget was **512 bytes** — for a linter shipping 513 KB
  of built chunks. `check-bundle-budgets` builds the main entry with
  `splitting: true` and measures only the entry OUTPUT; `lib/index.js` was a pure
  re-export barrel over `_chunks/`, the package declares `sideEffects: false`, and
  nothing inside the bundle consumes those exports — so Bun tree-shook the entire
  package away and the gate measured a **730-byte empty bundle**. It was not
  measuring `@pyreon/lint` at all.

  Exporting `scanTargetsOf` / `targetsScan` puts a live declaration in the entry,
  which defeats the drop-everything outcome and reveals the real figure: 65,807
  bytes gzipped. The budget is bumped BY HAND to 67,840 (+3.1%, above the measured
  local-vs-CI gzip delta) — never `--update`, which would rewrite all 71 entries
  from this machine.

  **The shipped bytes did not change.** Both `_chunks/` files are byte-identical
  across the change (content-addressed names unchanged: `cli-DAVSZa6Z.js` 68,485 B
  and `runner-B-C7XePv.js` 440,848 B), and the built barrel is 2,214 B either way.
  A consumer importing `{ lint }` gets exactly what they got before.

  Two sibling packages have the same shape and are still measuring empty bundles:
  `@pyreon/charts` (256 B budget, 570 KB of lib) and `@pyreon/lathe` (512 B, 170 KB).
  Making the gate REFUSE a near-empty measurement is the right fix and is the same
  class as the doctor change above — but it requires honest re-baselines for both,
  so it is called out here as an immediate follow-up rather than folded in.

- [#3126](https://github.com/pyreon/pyreon/pull/3126) [`5af46e1`](https://github.com/pyreon/pyreon/commit/5af46e10c79669e25660bada33324400445db0eb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `doctor --only doc-claims` went blind on JSON claim files.

  The claim patterns are written against what a reader SEES, but the gate matched
  them against raw file BYTES — and JSON has more than one legal text
  representation of the same string. A manifest storing its em dash as the literal
  escape `—` made a pattern containing the real character match nothing, so
  the claim degraded to a `pattern-miss`, which is ADVISORY. A stale count then
  sits behind a passing gate.

  Worse, the verdict depended on which tool last wrote the file: `changeset
  version` parses and re-serialises every manifest, so the same claim passed on one
  branch and hard-failed on another. `.json` claim files now have their escapes
  decoded before matching, which makes `@pyreon/lint`'s published npm description
  — the real instance — checked rather than skipped.

- [#3089](https://github.com/pyreon/pyreon/pull/3089) [`c58917d`](https://github.com/pyreon/pyreon/commit/c58917db33297788b87d3f011354af79d033ed58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rule-set restructure: remove a duplicate rule that reported every defect twice, stop shipping this repo's own conventions to consumers, and make "why isn't this rule firing?" answerable.

  **A duplicate rule shipped.** `pyreon/no-large-for-without-by` and `pyreon/no-missing-for-by` had byte-identical implementations — same visitor, same condition, same message string — under different ids, categories and severities. Both fired, so one `<For>` without a `by` prop produced two diagnostics at the same span with the same text, one `warning` and one `error`, disagreeing about how bad it is. The `performance` copy is deleted; `no-missing-for-by` survives and is promoted `warn` → `error`, which is the severity the deleted rule carried — keeping `warn` would have silently weakened the gate. Verified zero violations across `packages/`, `examples/` and `docs/`.

  **Breaking (lint config):**

  - `pyreon/no-large-for-without-by` no longer exists — remove it from `.pyreonlintrc.json`. Not aliased, per the pre-1.0 no-shims policy.
  - `pyreon/no-missing-for-by` is now `error`.
  - `pyreon/no-querySelector-cast-in-test` → `pyreon/no-query-selector-cast-in-test` (camelCase inside a kebab id is malformed, not a style choice).
  - Six rules no longer ship on. See below.
  - Rule count 99 → 98; `performance` category 6 → 5.

  **Monorepo-scoped rules stop shipping to consumers.** Six rules encode the Pyreon _repository_ rather than Pyreon the framework, and all six were on — several at `error` — in the presets a consumer selects. The split is drawn by measurement: these are exactly the rules whose source hardcodes an `@pyreon/*` specifier or a `packages/<layer>/` path — `no-circular-import`, `no-cross-layer-import`, `no-error-without-prefix`, `no-query-selector-cast-in-test`, `require-browser-smoke-test`, `vitest-config-uses-shared`. `dev-guard-warnings` hardcodes neither and is a genuine library-author rule, so it stays. New `RuleMeta.scope: 'framework' | 'monorepo'`; every shipped preset forces monorepo rules off, `best-practices` included, and `lib` stops promoting four of them to `error`. The Pyreon repo re-enables them by id in its own config, which makes that dependency visible instead of hidden in a shared preset.

  **`pyreon-lint --why-off <rule>`.** A rule can be silently inert for four independent reasons, three of them invisible in config: `severity-off`, `opt-in`, `monorepo-scope`, `dependency-missing`. They compose, so a rule is often off for several at once and fixing one changes nothing. `--why-off` reports every reason that applies with the specific edit that lifts it, takes a bare or namespaced id, exits non-zero on an unknown rule with a did-you-mean, and surfaces configured `exemptPaths`. Exported programmatically as `explainRuleState` / `formatRuleState`. New `RuleMeta.requiresDependency` declares the dependency gate that previously lived only inside each rule body, with a test asserting the declaration matches the call the source makes.

  **AST walks no longer follow `parent`.** Six rules hand-rolled a recursive walk that descends into anything holding a `.type` — including a `parent` back-reference, which climbs back up the tree and recurses until the stack blows. New `walkSubtree` helper driven by oxc's exported `visitorKeys`; measured across 2,994,091 nodes of this repo it reaches every typed child link except `Program.hashbang`, which has no children, and a test pins that premise. Two stateless walkers migrate onto it; the two that thread state through the recursion keep their own walk and gain the `parent` exclusion, since restructuring them to fit a generic helper would risk changing what they detect.

  **A gate hole (`@pyreon/cli`).** `doc-claims` checked the rule count against CLAUDE.md, both READMEs, `docs/lint.md` and the manifest — but not `packages/tools/lint/package.json`, the published npm description and the first count a consumer sees. It had drifted to "56 rules" against an actual 98. That file and `.agents/rules/code-style.md` (stale at 97) are now covered; 33 claim sites, up from 30.

  **Rule groups.** Every rule now belongs to one of four groups — the axis the 19 categories don't capture, _what knowledge does this rule require and does it ship?_: `pyreon` (50), `pkg` (27, per-library and dependency-gated), `a11y` (15), `internal` (6, never on in a shipped preset). Categories live underneath, so a query rule is group `pkg`, category `query`. New `groups` config key sets a whole group in one line — `{ "groups": { "a11y": "off" } }` — applied after the preset and before per-rule entries, so an explicit rule always wins. `--list` groups its output the same way. `CATEGORY_GROUP` is a total `Record<RuleCategory, RuleGroup>`, so a new category fails to compile until classified. There is deliberately no `js`/`ts` group: this package has no general JS/TS rules and an empty group would advertise coverage that doesn't exist.

  **The fix engine had two defects.** Overlapping fixes were applied blind in reverse order, so two diagnostics touching the same range both got written and the later landed _inside_ the earlier one's replacement — `const x = window.innerWidth` could become `const x = globalThis`, matching neither intent. The first fix in source order now wins and overlapping ones are deferred, as ESLint does. And a fix could only carry ONE edit, so any fix needing an import insertion plus a call-site edit was inexpressible — a large part of why the fixable ratio was 11%.

  **Breaking (programmatic):** `Diagnostic.fix` is now `Fix | readonly Fix[]`. Normalize with the exported `fixEdits(d.fix)`; TypeScript flags every site that assumed one edit. A multi-edit fix is applied whole or not at all.

  **Two new autofixes.** `no-signal-call-write` fixes `count(5)` to `count.set(5)`, gated on exactly one non-function argument — `sig(prev => …)` reads as update intent and `.set(fn)` would store the function as the value. `prefer-isserver` rewrites `typeof window !== 'undefined'` to `isClient` _and_ adds the import as one fix, extending an existing `@pyreon/reactivity` import or inserting a statement, and refusing to fix through a namespace or type-only import where a specifier would not compile. `no-peek-in-tracked` deliberately gets no fixer: `.peek()` in a tracked scope is often intentional loop-prevention. Fixable ratio 11.2% to 13.3%.

  **Accessibility is on by default.** Twelve of fifteen a11y rules were `optIn` — `require-img-alt` among them, at `error` severity and still silent — so a fresh Pyreon app had no accessibility checking at all. Six are promoted, chosen empirically: running oxlint's jsx-a11y plugin at its `correctness` tier over a fixture carrying each defect fires exactly `alt-text`, `anchor-is-valid`, `no-autofocus`, `no-redundant-roles` and `tabindex-no-positive`. Those plus `primitive-media-needs-label` (the primitives analogue, dependency-gated so it stays silent elsewhere) are now on in every standard preset. Layout-shift, heuristic and zero-specific rules stay opt-in. Measured zero findings across `packages/`, `examples/` and `docs/` first.

  **Turning `no-redundant-role` on found a false positive in it.** It flagged `<a href={href} role="link">`, contradicting its own docstring — its helper was named `getStaticAttr` but matched the attribute by NAME and ignored the value. That matters because `applyProp` removes a nullish attribute: a dynamic href resolving to `undefined` renders no href, so the element has no implicit `link` role and the explicit one is meaningful. Split into `getAttr` and `getStaticStringAttr`. The bail-out spec for that branch had been passing vacuously, because the rule was off.

  **Parallel linting.** Runs above 200 files are split across a worker pool instead of walking one core. Config is resolved once on the main thread and shipped as data; results are re-sorted by path so CI diffs are stable; config diagnostics are deduped; small runs stay sequential; a worker that fails to start falls back rather than reporting a partial result. `lint()` stays synchronous for the LSP and watch mode — `lintAsync()` is the parallel driver, and a test locks that the two produce an identical diagnostic stream. **Breaking:** `runCli` is now async.

  Two micro-optimizations were measured and rejected rather than shipped: pre-filtering dependency-gated rules avoids 2.8% of `create()` calls, and a rule's unbounded backward character scan costs ~1% of a run. No speedup figure is quoted — the machine was under heavy load throughout, where timing measures the load.

  **`pyreon-lint --init`.** Adoption previously meant hand-writing `.pyreonlintrc.json` against documentation. `--init` picks the preset from the project (a package with an entry point gets `lib`, anything else `app`), points `$schema` at the installed schema so editors complete rule ids, and refuses to overwrite an existing config. The file it writes is deliberately minimal — scaffolding every rule at its current severity would freeze today's defaults into the user's file, so later improvements to `recommended` would never reach them.

  **Prevents recurrence.** `rule-registry.test.ts` lints a corpus with every rule enabled and fails if two rule ids ever emit an identical message at an identical span, so a future duplicate cannot land quietly. It also asserts id uniqueness, that no rule object is registered twice, strict kebab-case with no allowlist, that monorepo-scoped rules stay off in every shipped preset, and that ids matching an upstream ESLint name (`anchor-is-valid`, `no-autofocus`) are never renamed away from it.

- [#3456](https://github.com/pyreon/pyreon/pull/3456) [`3383952`](https://github.com/pyreon/pyreon/commit/3383952c34a3c0ba3f1961f6e60976697c3599fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon plain --json` now emits JSON on the empty branch.

  When no source file matched, the command printed the prose line
  `No source files matched.` regardless of `--json` — so the one consumer the
  flag exists for got something it cannot parse, and threw
  `SyntaxError: Unexpected token 'N'`. "No files matched" is exactly the moment
  a script is deciding whether to proceed, which makes it the worst branch to
  lose the machine-readable shape on.

  It now prints `{ "files": [], "declined": {}, "matched": 0 }` and keeps the
  human line for a run without the flag.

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

- [#3515](https://github.com/pyreon/pyreon/pull/3515) [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: closes five README/manifest gaps against shipped 0.52-cycle APIs, found by auditing every package README against its real exports.

  - **`@pyreon/core`** — `<Async>`, `use()` (already in the manifest but undocumented in the README) and `elementRef()` (missing from BOTH the README and the manifest) are now documented. `elementRef` gets a new manifest `api[]` entry with a real `mistakes` catalog, and the package `longExample` now demonstrates all three primitives so they surface in `llms-full.txt` / the MCP `api-reference` (the manifest's `longExample`, not `api[].example`, is what drives that section).
  - **`@pyreon/sync`** — the multiplatform pure-TS CRDT engine (`pyreonAdapter`, `PyreonCrdtAdapter`, `PyreonCrdtDoc`, `createActorId`, `connectPyreonSync`, `webSocketChannel`, `createNativeSyncHost`) shipped via [#2824](https://github.com/pyreon/pyreon/issues/2824)/[#3207](https://github.com/pyreon/pyreon/issues/3207) and was undocumented everywhere — the README's own roadmap table still implied only the Yjs engine had landed. Adds a "Multiplatform engine" README section, 7 new manifest `api[]` entries, and a roadmap row.
  - **`@pyreon/table`** — `createTableState` (the dependency-free, PMTC-lowerable table-state core) was documented in the manifest but absent from the README, which reads as TanStack-only. Adds a full section + a comparison table + a gotcha distinguishing it from `useTable`.
  - **`@pyreon/router`** — `safeRedirectLocation` / `classifyRedirectTarget` (public open-redirect-guard exports) get a short "Redirect-target security" subsection under `notFound() / redirect()`.
  - **`@pyreon/hooks`** — the README's "full surface" table-count line said "55 hooks across 7 categories" against a real 65 (the prose line three lines above it was correct and already guarded by `check-doc-claims`; this second, unguarded restatement of the same number silently drifted on its own). The table itself listed three hooks that do not exist (`useRootSize`, `useSpacing`, `useThemeValue`) and was missing 19 real ones across Interaction/Data (`useBluetooth`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useDeviceInfo`, `useCamera`, `useAudioRecorder`, `useWakeLock`, `useAppState`, `useCrashReporter`, `useAuth`, `useDatabase`, `useGeolocation`, `useMap`, `useWebSocket`, `useSecureStorage`, `usePush`, `usePayments`). The table is now a verified 1:1 match against `src/index.ts`'s real exports (programmatically diffed).
  - **`@pyreon/cli`** — `check-doc-claims` gains a guarded claim site for the hooks README's table-count line, closing the exact gap that let it drift silently: `packages/tools/cli/src/doctor/gates/doc-claims.ts`'s `hook export count` check previously only watched the prose line in that file, not this second restatement a few lines below it. Bisect-verified: reverting the new claim spec makes the new regression test fail with `expected +0 to be 1` (drift undetected); restored, it passes.
  - **`@pyreon/mcp`** — `api-reference.ts` regenerated (`bun run gen-docs`) from the `@pyreon/core` / `@pyreon/sync` manifest edits above; no hand edits.

  No runtime behavior changes in any package.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- Updated dependencies [[`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404), [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`61e0482`](https://github.com/pyreon/pyreon/commit/61e0482b7fa532d439af670066b8928fe121a53c), [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123), [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d), [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd), [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`153bb4b`](https://github.com/pyreon/pyreon/commit/153bb4b7da3d3b13d61aa588c6302d4ca7650948), [`c95ea09`](https://github.com/pyreon/pyreon/commit/c95ea0941a5a09cd9b14e817b09c857ce64b1112), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`e5567e3`](https://github.com/pyreon/pyreon/commit/e5567e3bf20fbf8d12e04a61747863a4a4e01fa2), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`ad918cd`](https://github.com/pyreon/pyreon/commit/ad918cd3ee5c72e73ed6575e7fb233886a721dfd), [`33388e8`](https://github.com/pyreon/pyreon/commit/33388e8ded998f953e864ed863e0bff42de2ac8f), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`41df05a`](https://github.com/pyreon/pyreon/commit/41df05a6eba6a474ef8f57cdfb973c2402c3c2ee), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`72edfc6`](https://github.com/pyreon/pyreon/commit/72edfc6548ab7a2ad543676cf6ab439da784667d), [`c58917d`](https://github.com/pyreon/pyreon/commit/c58917db33297788b87d3f011354af79d033ed58), [`41df05a`](https://github.com/pyreon/pyreon/commit/41df05a6eba6a474ef8f57cdfb973c2402c3c2ee), [`437d110`](https://github.com/pyreon/pyreon/commit/437d11092ec59066ee82644bb3e5a66855a2231b), [`4a38216`](https://github.com/pyreon/pyreon/commit/4a382169d1b7bfee0489ca0840798fe0b8f94615), [`bb2dc02`](https://github.com/pyreon/pyreon/commit/bb2dc025bf0f3712f36f76499916884a5de045ac), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`d47ce14`](https://github.com/pyreon/pyreon/commit/d47ce140634c602f91508058ab2550b756f04a52), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`47ef812`](https://github.com/pyreon/pyreon/commit/47ef8126011c4985d4cd4957d1145ae221c5e1d5), [`bb2dc02`](https://github.com/pyreon/pyreon/commit/bb2dc025bf0f3712f36f76499916884a5de045ac), [`c041c1b`](https://github.com/pyreon/pyreon/commit/c041c1b2714ed7e54277d68f55206938f8c813c9), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`9517985`](https://github.com/pyreon/pyreon/commit/95179851cb681ae503815d09f17367f926257eb4), [`eddd3eb`](https://github.com/pyreon/pyreon/commit/eddd3eb05f75166ce2de6503459d91e967d82fc6), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9), [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2), [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`c467178`](https://github.com/pyreon/pyreon/commit/c4671782cdef6b0f7df4a836f027beb7006598a4), [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`72edfc6`](https://github.com/pyreon/pyreon/commit/72edfc6548ab7a2ad543676cf6ab439da784667d), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733), [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc)]:
  - @pyreon/compiler@0.52.0
  - @pyreon/lint@0.52.0

## 0.51.0

### Minor Changes

- `pyreon doctor` gains a `dependency-fabric` gate, reporting the workspace's own dependency health from `@pyreon/loom`. (2908ca9)

  The gate adds no dependency. `@pyreon/cli` keeps its two runtime deps and reaches loom the way `pyreon loom` already does — by resolving whatever the project has installed — with one deliberate difference: `pyreon loom` uses `npx --yes`, which fetches when the package is absent (correct, the user typed `loom`), while doctor did not ask for it, so a surprise mid-audit install would be wrong. It resolves the project's own `node_modules` instead and SKIPS when there is none.

  Skipping is the honest outcome rather than a convenience: a skipped gate's category is excluded from doctor's mean instead of being scored 100, so a project without loom is never awarded dependency health that was never measured. The skip names the fix (`pyreon add @pyreon/loom`) and says so explicitly.

  The scan runs with `--no-write`, so an audit leaves no `loom-report.json` behind in the audited repo, and loom's own severities are carried through unchanged — `unused-dep` stays `info` because it is lexical evidence rather than proof, and promoting it here would turn "verify before removing" into an actionable defect. A scan that fails becomes one `dependency-fabric/scan-failed` warning rather than a crashed audit or a silent clean pass.

- `pyreon add` gains recipes for the three tool packages — `@pyreon/loom`, (a961be8)
  `@pyreon/atlas` and `@pyreon/config`.

  They are deliberately shaped differently from the library recipes: a dev tool
  has nothing to wire into app code, so `usage` is the command you actually run
  and the config surface it reads. Handing someone a provider-shaped recipe for a
  CLI would waste their afternoon.

- `@pyreon/loom` is now published: the monorepo dependency observatory. (19ee507)
  `loom scan` turns a workspace's dependency fabric into data — the internal
  graph (depths, runtime cycles, blast radius), the external version-usage map,
  and seven detectors with honest severities — with a red exit that gates CI.
  `loom dev` serves the five-view observatory UI. `pyreon loom` joins the CLI
  front door.
- `pyreon atlas [args]` — the Atlas component workbench from the CLI front door. (e6ff11f)
  A dependency-free delegator to `@pyreon/atlas` (scan / dev / verify-browser);
  prefers the project-local install so the derived catalog matches your
  installed Pyreon version.

### Patch Changes

- `pyreon.config.ts`, `atlas init`, and a detector that finds the components people actually write. (f7835ed)

  **One config for the ecosystem.** New `@pyreon/config` package: a single
  `pyreon.config.ts` with a typed section per package, instead of a file per tool.

  ```ts
  import { defineConfig } from '@pyreon/config'

  export default defineConfig({
    atlas: { title: 'Acme Design System' },
  })
  ```

  A key appears in the type ONLY when a package actually reads it — a config
  surface advertising options nothing consumes is the typed-but-unimplemented
  class `audit-types` gates against. `atlas` is wired; others land as they are.
  Per-tool files (`atlas.config.ts`) keep working and win where both exist, so a
  half-finished migration never has the general file silently override the
  specific one.

  **Render extensions.** A single `wrapper` could hold one provider — a second
  silently won, so two packages could not both contribute and no package could
  ship its own setup at all. `extensions: [{ name, wrap?, setup? }]` composes:
  `wrap` layers around every scenario (first listed outermost, the order the JSX
  would be written by hand), `setup` runs once at boot for document-level work a
  wrapper cannot reach — a font link, a global stylesheet. Each setup is isolated
  and reported by name on failure, rather than taking the workbench down before
  first paint. `wrapper` still works, composing as the innermost layer.

  **`atlas init`** reads the workspace's own `workspaces` / `pnpm-workspace.yaml`
  declaration, probes each package for components, and writes the config —
  refusing to overwrite an existing one without `--force`, because that file is
  hand-edited the moment it exists. It writes no story files and has no flag to:
  components, controls and scenarios are DERIVED from source.

  **Zero-config monorepos.** When nothing is configured AND the default root has
  no components — today a dead end that prints "no components found" — the
  workspace's packages are detected automatically, and the scan says so rather
  than producing a catalog from nowhere.

  **`atlas check` — the catalog as a guardrail.** Atlas already knew `state`
  accepts exactly three values; that knowledge could only be READ, and reading is
  not checking. The most common failure when an AI writes UI code is a plausible
  prop value that does not exist — `state="primry"` typechecks in a JS file,
  renders without throwing, and silently does nothing. `atlas check Button
  '{"state":"primry"}'` catches it and suggests `primary`, plus unknown props,
  wrong types (including a non-function event handler) and missing required props.
  Exits non-zero, so it works in a hook or a CI step. Reads the catalog rather
  than rescanning, so it cannot disagree with the guide an agent was just handed.

  **The props table now documents the CONTRACT, not just the shape.** It showed
  NAME / TYPE / DEFAULT — so an enum read as the word `enum` and you had to open
  the control dropdown to learn what it accepts, and nothing said which props were
  required. Those are the two facts that decide whether a usage is correct, and
  exactly what `atlas check` validates against. Allowed values now render in place
  of the type (`solid | outline`), required props are marked, and a missing
  default renders as `—` rather than the literal text `undefined`.

  **Discovery is no longer silent.** A component the scanner does not recognise
  was pure absence — the catalog quietly one smaller, with nothing distinguishing
  "you have 12 components" from "you have 14 and I found 12". `atlas scan` now
  reports files that export something PascalCase and produced no component, with
  a reason where the shape is a known gap (a class, a re-export, a `styled()`
  call, a member-call chain). Framed as a list to look at, not a failure — a
  provider or a schema belongs there too. Silent on a healthy full scan of the
  workshop example: zero false positives.

  **Skips now say why.** A bare `skip` was three situations wearing one label:
  cannot run here, needs a different command, or nothing looked. `reactivityCoverage`
  and `snapshot` carry `browser-only — run atlas verify-browser`; the static a11y
  check explains that a component with no required name-like prop has nothing it
  can check statically. "2 of 5 skipped" read as a hole in the tool when it was a
  command the user had not run.

  **Imported prop types now resolve** — the largest remaining gap between
  "works" and "usable on a real design system". `import type { ButtonProps } from
  './types'` is what most projects do, and it produced ZERO controls: the
  component was found, its whole contract was not — no knobs, no variant axes, no
  scenarios past the edge cases. Relative imports are followed to the file,
  through barrel re-exports (`export type { X } from './y'`, `export *`) and
  aliased imports. Measured on a fixture: a component went from 0 controls / 2
  edge-case scenarios to a full contract with its variant axis and 6 scenarios.

  Not a type checker, deliberately: `node_modules` is not followed, because
  resolving it needs the real module-resolution algorithm and guessing produces
  confident wrong answers — worse than the honest `unknown` it replaces. Depth-
  bounded and cycle-guarded, so a barrel cycle cannot hang a scan.

  **Detector widened**, each of these previously a silent absence:

  - `export default function Button()`, and anonymous defaults (named after the file)
  - `const Button: ComponentFn<Props> = …` and `nativeCompat(…)` wrappers, plus
    parenthesised and cast forms
  - `.jsx` and `.ts` files — a rocketstyle component is a call chain with no JSX
    in it, so it legitimately lives in a `.ts` file the scanner never opened

  Caught while widening: the first cut unwrapped ANY call expression, which
  matched rocketstyle chains (`chipBase.theme((t) => …)`) and read the theme
  callback as the component's props — cataloguing fabricated props AND suppressing
  the rocketstyle pass that would have found the real axes. Measured on the
  workshop example: 43 scenarios silently became 29. Unwrapping is now restricted
  to bare-identifier callees, and the regression is locked by a test.

  Also fixed: `lazy(() => import('./Heavy'))` catalogued the lazy BOUNDARY as a
  propless component — a zero-parameter function is a component at the top level
  but a thunk when it is an argument.

  Also fixed: the workspace probe counted FILES, so once `.ts` joined the scanned
  extensions a package of `math.ts` utilities read as "has components" and earned
  an empty sidebar group. It parses now.

- `pyreon doctor`'s doc-claims gate no longer checks CLAUDE.md for the hook count or the document output-format count. Both claims lived in the package table, which was slimmed away, so the gate reported "pattern not found" for text that had been deleted on purpose — a finding nobody could act on, failing for every contributor. Both numbers are still guarded at the sites that carry them (the package READMEs, the hooks manifest, the docs index, the root README), and those still fail on drift; 23 claim sites remain checked. (a26f5f0)
- `pyreon doctor --help` no longer boots the entire gates graph to print a usage string. The CLI's eager `FAST_GATES`/`SLOW_GATES` import rode the orchestrator's `./gates` module — every gate implementation, the compiler, the TypeScript API — measuring 45.8s wall for `--help`. The gate NAME registry now lives in a dependency-free `gate-names.ts` (orchestrator re-exports it, so existing imports keep working), and the three tests the Coverage (Full) diagnostic named on main carry derived budgets instead of defaults (the mcp audit specs get coverage-aware arms — the instrumented server pays a 2-5x multiplier the uninstrumented Test cells never see). (7ce09ad)
- `useAuth` had no web half — the fourth hook in this arc with that gap, after (3b2893e)
  `useGeolocation`, `useDatabase`, and `useWebSocket`.

  PMTC lowers `useAuth<User>()` to `PyreonAuth<User>` on both native targets
  (device-proven including session rehydration), so the hook was fully real on
  iOS and Android and did not exist on web: no implementation, no export, no
  type anywhere outside `packages/native/`. Because PMTC matches hook NAMES and
  never resolves imports, the flagship finance real app's
  `import { useAuth } from '@pyreon/hooks'` compiled natively while being an
  unresolvable import in any web build — and the compiler's own
  `lowered-hooks-typecheck` fixture writes exactly that import.

  The web half mirrors `PyreonAuth` exactly, because one component body reads
  the same members on three targets: `status` renders the cross-target
  spellings (`'signedOut' | 'signingIn' | 'signedIn' | 'error'` — Swift's
  camelCase enum rendering and Kotlin's `toString()` override), `error` is a
  `string | null` (the shared-source type the compiler's
  SERVICE_OPTIONAL_FIELDS declares), and the transition edge cases match
  line-for-line: `beginSignIn` and `signInFailed` both KEEP the existing `user`
  (a token refresh must not blank the UI; a failed refresh keeps the prior
  session visible). Members are live getters over signals — a component body
  runs once, and plain values would freeze at the mount state — and every
  transition batches its multi-signal write so subscribers never observe a torn
  intermediate state the native `@Observable` container could not produce.

  Pure state machine, no platform edge, so it is SSR-safe with no environment
  guard. Session persistence composes with `useSecureStorage` exactly as the
  native finance gate device-proves.

  Also revives a DEAD doc-claims check found while wiring the hook counts
  (`@pyreon/cli` doctor gate): the "published package count" patterns expected
  "across 5 categories" but the repo has had 6 since `packages/native/` — the
  pattern could never match, so the claim was warned-and-skipped on every run.
  The patterns now match reality and the count is verified again (23 claim
  sites checked, 0 misses).

- Updated dependencies:
  - @pyreon/lint@0.51.0
  - @pyreon/compiler@0.51.0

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

- Updated dependencies [[`6029da4`](https://github.com/pyreon/pyreon/commit/6029da41bae4a4f52140cba939d778e079c89fee), [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7)]:
  - @pyreon/compiler@0.50.0
  - @pyreon/lint@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d)]:
  - @pyreon/compiler@0.49.0
  - @pyreon/lint@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`9b3fda4`](https://github.com/pyreon/pyreon/commit/9b3fda40b3c1e107475d3f15020f8ac73ba5977d), [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789), [`bf97dfa`](https://github.com/pyreon/pyreon/commit/bf97dfa0f6f0f7f341625a4a4d14bf100e869163)]:
  - @pyreon/compiler@0.48.0
  - @pyreon/lint@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec)]:
  - @pyreon/compiler@0.47.0
  - @pyreon/lint@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [[`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`1d73037`](https://github.com/pyreon/pyreon/commit/1d730373c9adcbeef3a6575e7af199f27e69c7bd), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728)]:
  - @pyreon/compiler@0.46.0
  - @pyreon/lint@0.46.0

## 0.45.0

### Patch Changes

- [#2187](https://github.com/pyreon/pyreon/pull/2187) [`23dcb8d`](https://github.com/pyreon/pyreon/commit/23dcb8d5d36db664aba437abf792f1949530c746) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Canonicalize `repository.url` to npm's `git+https://…` form across every
  published package, and add a `distribution/non-canonical-repository-url`
  invariant to the distribution gate (`pyreon doctor` / `check-distribution`)
  so it can't regress.

  This removes the `npm warn publish "repository.url" was normalized to
  "git+https://github.com/pyreon/pyreon.git"` line npm printed once per
  package on every release (69 lines of publish-log noise). The published
  metadata is byte-identical to what npm was already auto-correcting to —
  there is no runtime or API change.

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`14a78e6`](https://github.com/pyreon/pyreon/commit/14a78e6a28139c4b2af62f338a5e8533f73a96a8), [`f40448a`](https://github.com/pyreon/pyreon/commit/f40448a4743fbced6938e11d603c9124a4ff3c65), [`44dfab8`](https://github.com/pyreon/pyreon/commit/44dfab88fe302d41c19ced373c97e0eba5025378)]:
  - @pyreon/compiler@0.45.0
  - @pyreon/lint@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`38deec0`](https://github.com/pyreon/pyreon/commit/38deec0695ae616960966766e530e1b42d138ed1), [`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`57808e6`](https://github.com/pyreon/pyreon/commit/57808e65d9b2d9823b0b054d0af0371cde078e85), [`e857e7b`](https://github.com/pyreon/pyreon/commit/e857e7be71601bcded333045182b13fb8814a8e5), [`bc4870c`](https://github.com/pyreon/pyreon/commit/bc4870c318abfa12bd037cde428ad7cf182dd4ba), [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95)]:
  - @pyreon/lint@0.44.0
  - @pyreon/compiler@0.44.0

## 0.43.1

### Patch Changes

- [#2142](https://github.com/pyreon/pyreon/pull/2142) [`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cap the `typescript` dependency range to `>=5.0.0 <7.0.0` so a fresh install no longer resolves TypeScript 7.

  **The bug this fixes:** `@pyreon/compiler`'s detectors, audits, and migrators parse with the classic Compiler API (`ts.createSourceFile(f, code, ts.ScriptTarget.ESNext, …)`). TypeScript 7 ("tsgo", the native preview now published as `latest` on npm) REMOVED that API — `ts.ScriptTarget` is `undefined` there, so parsing throws the cryptic `Cannot read properties of undefined (reading 'ESNext')`. Because `@pyreon/mcp`/`@pyreon/compiler`/`@pyreon/cli` declared `typescript` with an uncapped `>=5.0.0` range, a fresh `bunx @pyreon/mcp` (or any clean install) pulled TS7 and every TS-backed tool (`validate` / migrate / audit) crashed, while a project pinned to 5.x/6.x worked. Capping `<7` keeps installs on the working classic-API 6.x line (the project's supported TypeScript).

  Also:

  - `@pyreon/compiler` now declares `typescript` as a real **dependency** (was a peer) — its shipped `lib` unconditionally imports it and calls the classic Compiler API, so consumers (including `bunx`/`npx` runs of `@pyreon/mcp`) get a working TypeScript without relying on peer auto-install.
  - Added a self-diagnosing guard (`assertClassicTs()`, `@pyreon/compiler`): if a project force-pins TypeScript 7 anyway, parse paths now fail with an actionable `[Pyreon]` message ("needs TypeScript 5.x or 6.x … pin `>=5.0.0 <7.0.0`") instead of the mystifying `undefined.ESNext`. It's a plain function (not an import-time check), so importing `@pyreon/compiler` never throws and the MCP server + non-parsing tools stay up.

- Updated dependencies [[`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64)]:
  - @pyreon/compiler@0.43.1
  - @pyreon/lint@0.43.1

## 0.43.0

### Patch Changes

- [#2138](https://github.com/pyreon/pyreon/pull/2138) [`e8bfb5c`](https://github.com/pyreon/pyreon/commit/e8bfb5c8ad930f22b2ab3ede6812040079324c56) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `pyreon doctor` scoring a consumer app a misleading `C` (75/100). The `doc-claims` gate (the "documentation" category) validates the Pyreon **monorepo's own** doc-claim numbers (hook counts, lint-rule counts, …) against framework-internal source files — meaningless in a downstream consumer, where those paths don't exist, so it flooded the category with `file-missing` errors and dragged an otherwise-clean project's grade. It now detects it's outside the monorepo (via the absence of `scripts/check-doc-claims.ts`) and returns **N/A (skipped, excluded from the composite score)** instead of 0. In-monorepo behavior is unchanged.

- Updated dependencies []:
  - @pyreon/compiler@0.43.0
  - @pyreon/lint@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`35139f6`](https://github.com/pyreon/pyreon/commit/35139f6e6bf68cac5a268fd5fa148144f4c397d3), [`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/compiler@0.42.0
  - @pyreon/lint@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies [[`93ee46b`](https://github.com/pyreon/pyreon/commit/93ee46b03f7c13a55abd018ec27376b2b722dbea), [`72770bb`](https://github.com/pyreon/pyreon/commit/72770bbf4453be41332f595a1aa6fa191315199e)]:
  - @pyreon/lint@0.41.2
  - @pyreon/compiler@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.41.1
  - @pyreon/lint@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies [[`2ade7a9`](https://github.com/pyreon/pyreon/commit/2ade7a9896859abe19739d1b5c02c41ed91f42fa)]:
  - @pyreon/lint@0.41.0
  - @pyreon/compiler@0.41.0

## 0.40.0

### Minor Changes

- [#2049](https://github.com/pyreon/pyreon/pull/2049) [`78048c1`](https://github.com/pyreon/pyreon/commit/78048c1e6563388bdd6d5e28d2e56481c43cb3c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `pyreon add <pkg...>` — install one or more `@pyreon/*` packages and print exactly how to wire each one in. It auto-detects the project's package manager from the lockfile (bun / pnpm / yarn / npm, walking up from the current directory), accepts bare names (`pyreon add query` == `@pyreon/query`), and prints a tailored, verified setup recipe per package: the root provider to add (e.g. `<QueryClientProvider>`), a usage snippet, and a docs link. `--dry-run` shows the plan without installing; `--json` emits it machine-readably.

  Curated recipes ship for the flagship packages (query, toast, i18n, permissions, form, store, router, head); any other `@pyreon/*` package still installs with a generic docs pointer. Recipes are hand-authored in the CLI (verified against each package's real public API) rather than generated from manifests — published packages don't ship their manifests.

- [#2045](https://github.com/pyreon/pyreon/pull/2045) [`798a385`](https://github.com/pyreon/pyreon/commit/798a38572f4cf5657f67b28e5ef5b8291ba11d3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `pyreon check [paths]` — a fast, file-scoped anti-pattern scan that runs the compiler's static detectors (`detectPyreonPatterns` + `detectReactPatterns`) over source files and prints each finding with its inline fix. With no path args it scans the git-changed `.ts`/`.tsx` files (the pre-commit inner loop); pass explicit files/dirs to scope it anywhere. Exits non-zero on findings, so it doubles as a pre-commit / CI gate. `--fix` applies the mechanically-safe auto-fixes (`migratePyreonCode` + `migrateReactCode`) in place; `--json` emits machine-readable findings.

  It's the terminal-native twin of the MCP `validate` tool — distinct from `pyreon doctor` (whole-project health + gates, slower) and `pyreon lint` (the `@pyreon/lint` rule set).

- [#2051](https://github.com/pyreon/pyreon/pull/2051) [`6650d81`](https://github.com/pyreon/pyreon/commit/6650d815118968b6dd7f565b0e9424c0cfff50e3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `pyreon mcp` — launch the Pyreon MCP server from the unified CLI. A thin, dependency-free delegator that `npx`-runs `@pyreon/mcp` (the stdio Model-Context-Protocol server serving Pyreon's API reference / patterns / `validate` / `diagnose` to AI coding assistants). Deliberately **not** pinned to `@latest`: it prefers the project-local `@pyreon/mcp` when installed, so the served API reference matches your installed Pyreon version, fetching on demand only when absent. Extra args and `--dry-run` pass through; it inherits stdio so the spawning AI client talks to the server directly.

- [#2050](https://github.com/pyreon/pyreon/pull/2050) [`2012730`](https://github.com/pyreon/pyreon/commit/2012730a58b462955e54629c9afebfc61095690a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `pyreon new [name] [--native]` — scaffold a new Pyreon project from the unified `pyreon` CLI instead of a separately-remembered `npm create @pyreon/zero`. A thin, dependency-free delegator: it `npx`-runs `@pyreon/create-zero@latest` (or `@pyreon/create-multiplatform@latest` with `--native`), passing the project name and any other flags straight through to the scaffolder's interactive flow. Pinned to `@latest` so a new project always starts on the freshest templates regardless of the installed cli version. `--dry-run` prints the npx command without running it.

### Patch Changes

- Updated dependencies [[`ee8cd71`](https://github.com/pyreon/pyreon/commit/ee8cd7184fa439b3fe5bc60cf45d783439707a5c), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`80c19ac`](https://github.com/pyreon/pyreon/commit/80c19ac234888ab08b0aea198c87548debebcf18), [`32e1c66`](https://github.com/pyreon/pyreon/commit/32e1c660b4d1da33c592ef5165774981843f8180), [`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d)]:
  - @pyreon/compiler@0.40.0
  - @pyreon/lint@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`514f28d`](https://github.com/pyreon/pyreon/commit/514f28da2c442e9fffd694a88a2b8fd8c9a48088), [`0b3e65c`](https://github.com/pyreon/pyreon/commit/0b3e65c49ff2d6245d4e9e56d49140d4abe87773), [`2444405`](https://github.com/pyreon/pyreon/commit/244440585f0066759a0f1bc4aec087e44b131466), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31), [`74bbc94`](https://github.com/pyreon/pyreon/commit/74bbc9423245e0596872c9a7fb230bacdc411cca)]:
  - @pyreon/compiler@0.39.0
  - @pyreon/lint@0.39.0

## 0.38.0

### Minor Changes

- [#1867](https://github.com/pyreon/pyreon/pull/1867) [`3ba1276`](https://github.com/pyreon/pyreon/commit/3ba1276d2be734a7b9e9ebd09d00b643a4b80396) Thanks [@vitbokisch](https://github.com/vitbokisch)! - cli: add `pyreon info` — environment + installed `@pyreon/*` versions + version-skew detection

  `pyreon info` reports the CLI version, runtime (node/bun/platform), the project
  name (and whether it's a `@pyreon/zero` app), and every `@pyreon/*` package
  installed in `node_modules` with its version. Because Pyreon ships its packages
  on one synced version trajectory, `info` flags **version skew** when the
  installed set spans more than one version — the condition that can trip the
  `registerSingleton` duplicate-instance guard (`[Pyreon] Duplicate @pyreon/X
  detected`) and split context/reactivity across instances at runtime.

  ```bash
  pyreon info          # env + installed @pyreon versions + skew check
  pyreon info --json   # machine-readable report
  ```

  Self-contained — reads only the project's `package.json` + `node_modules/@pyreon/*`,
  so it works in any project (or none) with no framework packages required. The pure
  core (`collectInfo` / `scanInstalledPyreon` / `detectSkew` / `formatInfo`) is
  exported for programmatic use.

  Also fixes `pyreon --version`, which was hardcoded to `0.4.0` and now reads the
  package's real version.

- [#1867](https://github.com/pyreon/pyreon/pull/1867) [`3ba1276`](https://github.com/pyreon/pyreon/commit/3ba1276d2be734a7b9e9ebd09d00b643a4b80396) Thanks [@vitbokisch](https://github.com/vitbokisch)! - cli: add `pyreon lint` — a unified front door to `@pyreon/lint`

  `pyreon lint [paths]` forwards every `pyreon-lint` flag verbatim (`--preset`,
  `--fix`, `--format`, `--quiet`, `--rule`, `--config`, `--ignore`, `--watch`,
  `--lsp`). It exits non-zero on lint errors, just like the standalone binary.

  To keep one implementation, `@pyreon/lint` now exports **`runCli(argv): number
  | null`** (extracted from its bin's `main()`): returns the exit code, or `null`
  for the long-running `--watch` / `--lsp` modes. Both the `pyreon-lint` bin and
  `pyreon lint` call it, so the two CLIs can never drift. Lazy-loaded in the
  `pyreon` dispatch — no main-entry bundle growth.

- [#1867](https://github.com/pyreon/pyreon/pull/1867) [`3ba1276`](https://github.com/pyreon/pyreon/commit/3ba1276d2be734a7b9e9ebd09d00b643a4b80396) Thanks [@vitbokisch](https://github.com/vitbokisch)! - cli: add `pyreon upgrade` — align every `@pyreon/*` dependency to one version

  The fix for the skew `pyreon info` detects. `pyreon upgrade` rewrites every
  `@pyreon/*` range in `package.json` to a single target — by default the highest
  version present (aligning laggards up), or an explicit `--to <version>`.

  ```bash
  pyreon upgrade              # dry-run: print the alignment plan
  pyreon upgrade --write      # apply (rewrite package.json), then install
  pyreon upgrade --to 0.37.0  # target a specific version
  pyreon upgrade --exact      # pin without the caret
  ```

  Dry-run by default (applies nothing until `--write`). `workspace:` / `link:` /
  `file:` / git specifiers and non-`@pyreon` deps are left untouched. The pure
  core (`resolveTarget` / `computeUpgradePlan` / `rewriteDeps`) is exported for
  programmatic use. Lazy-loaded in the CLI dispatch (no main-entry bundle growth).

### Patch Changes

- [#1926](https://github.com/pyreon/pyreon/pull/1926) [`fae2a7f`](https://github.com/pyreon/pyreon/commit/fae2a7fb36be92194f2d08d0e32de0dbd77d17da) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Consolidate the `doc-claims` gate's CLAUDE.md claim sites to one per count.

  CLAUDE.md was compressed from a per-PR engineering changelog (~2000 lines) down to a lean reference (~330 lines), keeping every durable contract/convention/gotcha + the package tables but cutting per-PR narratives, bisect details, and Phase sagas. As part of that, each gated numeric claim (hook count, lint rule count, lint category count, document output-format count) now lives in ONE CLAUDE.md site — the package-overview table rows + the summary line — instead of being re-quoted in 2–3 redundant per-category bullets / API-description sentences. The `doc-claims` gate's stale claim patterns for those removed sentences are dropped (the table-row patterns still verify each count); the gate now scans 25 claim sites (was 31), still drift-free. No consumer impact — the gate's `actual` functions read Pyreon-monorepo paths that don't exist in a consumer project.

- Updated dependencies [[`8071b15`](https://github.com/pyreon/pyreon/commit/8071b15a6d353f550e7a499a5ace0baa9d7bc564), [`4cfd22f`](https://github.com/pyreon/pyreon/commit/4cfd22f68088f937535064e0a01a42aaf957f3e2), [`a71dfa2`](https://github.com/pyreon/pyreon/commit/a71dfa2a359b278bee6a38fa7a8a41b454adca28), [`a615f46`](https://github.com/pyreon/pyreon/commit/a615f46237685a1bf4a96f535b9375655cde2c79), [`3ba1276`](https://github.com/pyreon/pyreon/commit/3ba1276d2be734a7b9e9ebd09d00b643a4b80396)]:
  - @pyreon/lint@0.38.0
  - @pyreon/compiler@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies:
  - @pyreon/compiler@0.37.1
  - @pyreon/lint@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.37.0
  - @pyreon/lint@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies:
  - @pyreon/compiler@0.36.0
  - @pyreon/lint@0.36.0

## 0.35.0

### Minor Changes

- [#1636](https://github.com/pyreon/pyreon/pull/1636) [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (multiplatform / PMTC) build-hazard detection across the doctor + MCP surfaces, so an AI/dev catches code that compiles for web but silently breaks the iOS/Android build.

  - **`pyreon doctor --check-native`** (new `native-audit` gate, also in the default fast set) scans `.tsx` files importing `@pyreon/primitives` for two hazards the `swiftc -parse` / `kotlinc`-stub gate can't catch: **web-only-package imports** (`@pyreon/charts`/`flow`/`code`/`dnd`/`document`/`query`/`table`/`virtual` + the CSS-in-JS UI stack — fix: host in `<WebView>` or use `@pyreon/primitives`) and **native-dropped top-level `interface`/`enum`/`class`** (fix: `type X = {…}` / string-literal union / functions). Scoped to multiplatform projects (skips gracefully otherwise); warnings only.
  - **MCP `validate`** now runs the same native detector per-snippet (the AI's per-keystroke feedback loop), firing only when the snippet imports `@pyreon/primitives`.
  - **`@pyreon/compiler`** exports `auditNative(cwd)` (project scan) + `detectNativePatterns(code, filename)` (snippet) + their types.

  Pairs with `get_pattern({ name: "multiplatform" })` and the `@pyreon/primitives` `get_api` entries so an AI has both the reference and the feedback to build a correct multiplatform app one-shot.

### Patch Changes

- [#1667](https://github.com/pyreon/pyreon/pull/1667) [`36fc915`](https://github.com/pyreon/pyreon/commit/36fc915ae8dcd85e5e50e2c41e43b56285991665) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` doc-claims gate: add two new drift counters — **document output-format count** (source of truth: `@pyreon/document`'s `OutputFormat` union) and **published-package count** (non-private `package.json` under `packages/<category>/`) — and wire the root `README.md` in as a claim site for the existing hook-count and lint-rule/category counters. These are the three numbers that had silently drifted in the README ("55+ packages", "33+ hooks", "14+ output formats", "55 lint rules") because nothing gated them. The gate now scans 31 claim sites (was 19); any future drift in these counts fails CI.

- [#1632](https://github.com/pyreon/pyreon/pull/1632) [`d3945ea`](https://github.com/pyreon/pyreon/commit/d3945ea93e4aaf6362a01e1ff4cd4ee168b34f15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` no longer surfaces a scary `Module not found` error when run in a user project. The three monorepo-internal gates — `audit-leak-classes` (default run), `audit-types` and `bundle-budgets` (`--full`) — shell out to scripts that only exist in the Pyreon framework repo; they now **skip gracefully with a clear reason** when those scripts aren't present (any project that isn't the Pyreon monorepo), matching how the `doc-claims` gate already handles its monorepo-only claim sites. Previously every `pyreon doctor` run on a user app reported a spurious `audit-leak-classes/gate-failed` ERROR with a raw `Module not found` message.

- Updated dependencies [[`b3957fa`](https://github.com/pyreon/pyreon/commit/b3957fa6f913410e90f917ebce560a1bf85c2dd8), [`f1e46fb`](https://github.com/pyreon/pyreon/commit/f1e46fb08da6a0fdf03f1eab8abc95ad0643def1), [`62f1191`](https://github.com/pyreon/pyreon/commit/62f119168078711ad4056c576805c71cff127c12), [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50), [`d2d3cb4`](https://github.com/pyreon/pyreon/commit/d2d3cb4a6f585a59333ef5c28c1ba4eefa10e4ea), [`7209861`](https://github.com/pyreon/pyreon/commit/7209861f602d3bdef6bc0ab9de1ea58c4acaa970), [`7209861`](https://github.com/pyreon/pyreon/commit/7209861f602d3bdef6bc0ab9de1ea58c4acaa970), [`0a23659`](https://github.com/pyreon/pyreon/commit/0a23659f71a57a043390936bc88acd249bbdfbe4), [`544c425`](https://github.com/pyreon/pyreon/commit/544c425b6bcf95f772ea04a5e740fb27fa6938d1), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0), [`e8d945f`](https://github.com/pyreon/pyreon/commit/e8d945fe7a7c23307b0b7d88eeb4cc060224b3a5), [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de), [`a8a8b41`](https://github.com/pyreon/pyreon/commit/a8a8b41ae001883710cd6cd4e4c367987dd6312d)]:
  - @pyreon/compiler@0.35.0
  - @pyreon/lint@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`ec41abf`](https://github.com/pyreon/pyreon/commit/ec41abf8c6aaf8dbf442fb6c8e194ab607238e77), [`10bdb4a`](https://github.com/pyreon/pyreon/commit/10bdb4a449151a70ae2d1ffc1bf4a30f303c5bf0), [`9335e1f`](https://github.com/pyreon/pyreon/commit/9335e1fe75df850ffa6434d3a8f956c4c3e46646), [`3ad3247`](https://github.com/pyreon/pyreon/commit/3ad32475b881b19792c010872fc31024b71b7acb), [`a9788cd`](https://github.com/pyreon/pyreon/commit/a9788cdfbebee4ea7468356c3fcea31a6857f11b)]:
  - @pyreon/compiler@0.34.0
  - @pyreon/lint@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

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

- [#1550](https://github.com/pyreon/pyreon/pull/1550) [`4795d0b`](https://github.com/pyreon/pyreon/commit/4795d0be414b89a0f557641bacaeda9c36a0eb69) Thanks [@vitbokisch](https://github.com/vitbokisch)! - doc-claims gate: the hook-count CLAUDE.md anchor no longer hardcodes the category count (`across 6 categories` → `across \d+ categories`). The category number is anchor text, not the asserted value — bumping hook categories (6 → 7) broke the COUNT gate with a confusing `pattern-not-found` instead of a count mismatch.

- [#1491](https://github.com/pyreon/pyreon/pull/1491) [`25ddda0`](https://github.com/pyreon/pyreon/commit/25ddda0d540199a7177cf0ccd4b0cab78912986a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Path updates in `pyreon doctor`'s doc-claims gate + the MCP `get_pattern` tool: the docs site moved from `docs/docs/<topic>.md` to `docs/src/content/docs/<topic>.md` (legacy VitePress → Pyreon-native cutover). The doc-claims gate now reads from the new location; the MCP `get_pattern` candidate paths list includes the new `docs/src/content/docs/patterns/` location while keeping legacy locations as fallbacks for downstream consumers on older repo layouts.

- [#1549](https://github.com/pyreon/pyreon/pull/1549) [`bfb813b`](https://github.com/pyreon/pyreon/commit/bfb813ba5a883c791a8df22c46fa82cf370c6ebe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` correctness + accuracy fixes (deep audit follow-up).

  **Robustness** — a gate that throws no longer crashes the whole run. The orchestrator isolates each gate in a try/catch and records a `<gate>/gate-failed` ERROR finding instead of rejecting `Promise.all` and losing every other gate's findings + the score.

  **False positives** (the gates flagged correct code):

  - `pyreon-patterns` now **defers to the `lint` gate** for codes a configured lint rule fully owns (`process-dev-gate`, `raw-add-event-listener`, `query-options-as-function`) — eliminating double-reporting at a wrong hardcoded `'warning'` severity AND the FPs on framework code the lint rule exempts. The kept codes (e.g. `raw-remove-event-listener`, which the add-only lint rule can't catch) honor the project's `.pyreonlintrc.json` exemptPaths.
  - `ssg-audit`'s `dynamic-route-missing-get-static-paths` is now **scoped to `mode: 'ssg'` apps** (resolved from the nearest `vite.config`). SPA/SSR/ISR apps never prerender, so a missing `getStaticPaths` there was a false positive.

  **Scoring** — `audit-leak-classes` findings now route to the advisory `best-practices` category. They were `info` "to keep the grade honest", but `info` still costs 1pt each, so ~45 advisory findings tanked the architecture grade to F. Advisory = VISIBLE but excluded from the grade + `--ci`, which is what the gate's stated intent actually requires.

  **CLI** — `check-dedup` was rejected by `--only`/`--skip` (the CLI's `VALID_GATES` was a hand-kept duplicate that dropped it) even though it runs by default. `VALID_GATES` is now derived from the orchestrator's `[...FAST_GATES, ...SLOW_GATES]`, so it can never drift again; the help text derives its counts the same way.

  **GHA renderer** — annotation property values (`file=`, `title=`) now URL-encode `,` and `:` per the workflow-command spec (a comma in a path previously ended the property early).

  Bisect-verified per fix. Docs (CLAUDE.md, `docs/src/content/docs/cli.md`, orchestrator header) corrected: the gate count (13 total / 11 fast, not 10/8), the 3 gates missing from every table (`content-audit`, `check-dedup`, `audit-leak-classes`), the "single entry point for every gate" overclaim (doctor is the health-gate entry point, not a runner for CI-pipeline gates), `--check-content`, and the stale non-CI-exit claim (`pyreon doctor` is informational and always exits 0; `--ci` gates).

- Updated dependencies [[`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`04525e1`](https://github.com/pyreon/pyreon/commit/04525e1dfc92ff4d7182818c3e9ddaddd8648cbc), [`edaea04`](https://github.com/pyreon/pyreon/commit/edaea04231fc33b585e785bda61e63c14663c045), [`f6f54a2`](https://github.com/pyreon/pyreon/commit/f6f54a254e43f3b36a4c55581381ab582322990e), [`73436e7`](https://github.com/pyreon/pyreon/commit/73436e782319940abde41200299489a809de70d5), [`bfb813b`](https://github.com/pyreon/pyreon/commit/bfb813ba5a883c791a8df22c46fa82cf370c6ebe), [`b9fbb9c`](https://github.com/pyreon/pyreon/commit/b9fbb9cca02295d7db77ae5525b8f5d188848e35), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59)]:
  - @pyreon/lint@0.33.0
  - @pyreon/compiler@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

## 0.29.0

### Patch Changes

- [#1312](https://github.com/pyreon/pyreon/pull/1312) [`00a6d70`](https://github.com/pyreon/pyreon/commit/00a6d70fac25baf38c90d582cff3c59110bd9aad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(cli): add 17 real tests for doctor render + check-dedup gates

  17 new tests in `branch-coverage-real.test.ts` covering:

  - `renderText` finding-location branch matrix (no location / path only / line only / line+column / relPath / relatedLocations / fix suggestion)
  - severity icon rendering (error/warning/info)
  - clean state (no findings) + multiple-gates rendering
  - `runDocClaimsGate` graceful handling of missing CLAUDE.md
  - `runCheckDedupGate` graceful handling of missing lockfiles
  - `_parseBunLock`/`_parseNpmLock`/`_parsePnpmLock` minimal-lockfile parsing
  - `_detectDuplicates` find vs empty matrix

  Branches lifted 85.28% → 86.28%. Incremental real-test coverage on the doctor render layer and check-dedup gate.

- Updated dependencies [[`8524e24`](https://github.com/pyreon/pyreon/commit/8524e24651184d275d5bf7520d65caade2ef25b8), [`3ab6d0d`](https://github.com/pyreon/pyreon/commit/3ab6d0d3e645b65c73bef9ec353dc1526ea840c5), [`0ef3f45`](https://github.com/pyreon/pyreon/commit/0ef3f4591fdd7339a0dd597dabc27295eeb09669)]:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

## 0.28.1

### Patch Changes

- [#1261](https://github.com/pyreon/pyreon/pull/1261) [`de422bc`](https://github.com/pyreon/pyreon/commit/de422bc24ef8d9f434781160f5d1062b8644d5ec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift node-side coverage to ≥95% statements / ≥85% branches. Export `_mapLintSeverity` from `doctor/gates/lint.ts` for unit testing; add 8 targeted tests covering severity mapping, distribution gate package-discovery edge cases (no packages/ dir, malformed package.json, non-string name, private packages), and doctor's `--check-islands` + `--check-ssg` legacy flag mapping + non-`ci` exit code path. Bump thresholds: statements 94 → 95, branches 80 → 85, functions 94 → 95, lines 94 → 95. **Removes** the BELOW_FLOOR_EXEMPTIONS entry — package now meets all floors.

- Updated dependencies [[`404d266`](https://github.com/pyreon/pyreon/commit/404d266a33fd272897e70c59e6baad7f31ccab44), [`d4a76a0`](https://github.com/pyreon/pyreon/commit/d4a76a0ca8fa2468c05e96aacc6a8690496e3e8c), [`e97b8d7`](https://github.com/pyreon/pyreon/commit/e97b8d7a63a3f368c6a1e49a71eb22114b202f81), [`fc2da1c`](https://github.com/pyreon/pyreon/commit/fc2da1cbbae059b5e473735e590c21a1efd90d49), [`fccddae`](https://github.com/pyreon/pyreon/commit/fccddae860e3126640dbcbd6d5a0ef22ac419f48)]:
  - @pyreon/compiler@0.28.1
  - @pyreon/lint@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [[`7f446f2`](https://github.com/pyreon/pyreon/commit/7f446f279e344b7db68eaf7c91ddd1a255f89a1f), [`cc4b6b6`](https://github.com/pyreon/pyreon/commit/cc4b6b683e1c1450432f97fc708abda067818e2e), [`889cf5a`](https://github.com/pyreon/pyreon/commit/889cf5aec04dd41a37dd4d47edcdad358e23f3a2)]:
  - @pyreon/lint@0.33.0
  - @pyreon/compiler@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies [[`0fae784`](https://github.com/pyreon/pyreon/commit/0fae784fdb1bd1ef0c41ffc2f58472c4392ce781)]:
  - @pyreon/lint@0.27.1
  - @pyreon/compiler@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.3
  - @pyreon/lint@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.2
  - @pyreon/lint@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.1
  - @pyreon/lint@0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`ecceb71`](https://github.com/pyreon/pyreon/commit/ecceb710dc442a93818b7d60f38155a9f8cd71b9), [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e), [`619834c`](https://github.com/pyreon/pyreon/commit/619834ca66940731d85fc8ef0c76898b37d4f8b3), [`4beab18`](https://github.com/pyreon/pyreon/commit/4beab1809566bc642184775ac19717abdeee316e), [`f27477a`](https://github.com/pyreon/pyreon/commit/f27477a681fdc131ea2904940dabb5b8b0e6b9cb), [`76ef68e`](https://github.com/pyreon/pyreon/commit/76ef68efa4daea765ca3eb512be71cc1f7db483c), [`3ebd25f`](https://github.com/pyreon/pyreon/commit/3ebd25fbdd06f8d9f473e8a9281bce27effca209)]:
  - @pyreon/compiler@0.33.0
  - @pyreon/lint@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/compiler@0.25.1
  - @pyreon/lint@0.25.1

## 0.25.0

### Minor Changes

- [#889](https://github.com/pyreon/pyreon/pull/889) [`4d5d5ec`](https://github.com/pyreon/pyreon/commit/4d5d5ec334b0916e42cfe73d2100596920478024) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor --check-dedup` audit (PR E of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  New gate that walks `bun.lock` / `package-lock.json` / `pnpm-lock.yaml` for any `@pyreon/*` package with more than one resolved version installed. Emits an `error`-severity finding per duplicated package naming every version + the concrete fix (lockfile rewrite, reinstall, `PYREON_SINGLE_INSTANCE=warn` mitigation).

  **Defense-in-depth Layer 3.** Pairs with:

  - Layer 1 (PR B / [#884](https://github.com/pyreon/pyreon/issues/884)): `@pyreon/vite-plugin` injects `resolve.dedupe` — BUNDLER prevention
  - Layer 2 (PR A / [#883](https://github.com/pyreon/pyreon/issues/883)): every `@pyreon/*` calls `registerSingleton` — RUNTIME detection
  - **Layer 3 (THIS PR): static lockfile scan — CI gate, catches duplicate installs before deploy**

  Three pure parsers exported as `_internal` for unit-testability without filesystem dependencies:

  - `_parseBunLock(raw)` — bun.lock JSON format (`lockfileVersion: 1`); skips `workspace:*` resolutions
  - `_parseNpmLock(raw)` — package-lock.json v2/v3 format (matches nested `node_modules/.../@pyreon/<name>` paths)
  - `_parsePnpmLock(raw)` — pnpm-lock.yaml v6 + v9+ formats via keyed-line regex

  Wired into the doctor orchestrator as a fast-set gate (runs by default). Gate count: 10 fast + 2 slow = 12 with `--full`.

  CLI: `pyreon doctor --check-dedup [--json]` (via the `--only <gate>` shortcut convention).

  Test coverage: 20 specs covering each parser, the duplicate detector, and the full `runCheckDedupGate` integration against temp-dir fixtures. Bisect-verified — neutralizing the detection loop fails 5 detection tests; restored passes 20/20. Also includes a regression spec that runs the gate against the actual workspace `bun.lock` and asserts zero findings (every `@pyreon/*` is `workspace:*`).

### Patch Changes

- [#895](https://github.com/pyreon/pyreon/pull/895) [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Post-audit fixes for the bullet-proof cross-module-instance architecture (PRs [#883](https://github.com/pyreon/pyreon/issues/883)/[#884](https://github.com/pyreon/pyreon/issues/884)/[#886](https://github.com/pyreon/pyreon/issues/886)/[#889](https://github.com/pyreon/pyreon/issues/889)). Closes 1 HIGH-severity race condition + 2 correctness bugs surfaced by the deep release-readiness audit.

  **1. HIGH — race condition in sentinel opt-out under concurrent `Promise.all`** (`@pyreon/reactivity` + `@pyreon/zero` + `@pyreon/vite-plugin`).

  The env-var dance pattern (`process.env.PYREON_SINGLE_INSTANCE = 'silent'` / capture+restore) used by `ssrLoadModuleQuiet`, SSG-plugin's built-handler import, and rocketstyle-collapse's nested-SSR resolver was race-prone under `Promise.all` of N opt-out scopes:

  1. Call A: captures `prev=undefined`, sets `'silent'`
  2. Call B: captures `prev='silent'` (post-A's write), sets `'silent'`
  3. A's `finally` deletes env (prev was undefined)
  4. B's `finally` restores `'silent'` ← **leaked permanently**

  Effect: the sentinel was silently disabled for the entire dev / SSG / collapse-resolver process lifetime. Bisect-verified with a focused reproducer; the leak fires with 5 concurrent scopes in `renderSsr`.

  **Fix**: `@pyreon/reactivity` ships two new exports:

  - `withSilent(fn): Promise<T>` — async refcount-based scope. Increments `silentDepth` on the sentinel state, awaits the fn, decrements in `finally`. Order-independent under concurrency.
  - `withSilentSync(fn): T` — sync variant.

  All three call sites updated to use `withSilent` instead of the env-var dance. The env-var (`PYREON_SINGLE_INSTANCE`) is preserved as the documented user-facing escape hatch for browser extensions / micro-frontends.

  `@pyreon/vite-plugin` gains a runtime dep on `@pyreon/reactivity` (rocketstyle-collapse).

  **2. BUG — pnpm v9 peer-suffix false-positive duplicate** (`@pyreon/cli`).

  `pyreon doctor --check-dedup`'s `_parsePnpmLock` regex parsed `/@pyreon/core@1.0.0(react@19.0.0):` keys with the peer suffix INCLUDED in the version. Two installs sharing the same `1.0.0` but resolved against different peers were counted as TWO distinct versions → false-positive `multiple-versions` finding.

  **Fix**: strip the `(...)` suffix when adding to the version set. Build-metadata versions (`1.0.0+build.42` — no `(`) round-trip unchanged. Genuine multi-version dups remain detectable. 3 new regression specs.

  **3. BUG — `PYREON_DISABLE_DEDUPE` only triggered on literal `'1'`** (`@pyreon/vite-plugin`).

  Users reaching for an escape-hatch env var under stress reach for `true` / `yes` / `on` first. The strict `=== '1'` check silently no-op'd those alternatives — worst-of-both-worlds (escape hatch present but doesn't fire).

  **Fix**: `_isTruthyEnv(v)` accepts `1` / `true` / `yes` / `on` case-insensitively. 11 new specs covering both positive (truthy) and negative (falsy / unrecognized) values.

  All three fixes are bisect-verified — neutralizing each fails its dedicated test(s); restored passes. Full repo validation: 3,978 tests pass across 10 affected packages (`reactivity` 444, `core` 531, `router` 521, `runtime-dom` 681, `runtime-server` 150, `head` 115, `server` 168, `cli` 177, `vite-plugin` 193, `zero` 998). `pyreon doctor` clean on all changed files. Bundle budgets clean.

- Updated dependencies [[`32ca446`](https://github.com/pyreon/pyreon/commit/32ca44676723f196cf7cde48f78d49c67a8d34d0), [`9f19029`](https://github.com/pyreon/pyreon/commit/9f190298828b4204a617d30d5b7ae4fedd2b3eb1)]:
  - @pyreon/compiler@0.25.0
  - @pyreon/lint@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.6
  - @pyreon/lint@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.5
  - @pyreon/lint@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.4
  - @pyreon/lint@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.3
  - @pyreon/lint@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.2
  - @pyreon/lint@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.1
  - @pyreon/lint@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`275eb20`](https://github.com/pyreon/pyreon/commit/275eb2038f32374e90c9fe0c3d55f35895f43450), [`47073eb`](https://github.com/pyreon/pyreon/commit/47073ebdd7552c63985f461a663ba98d93538606), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1), [`f22902a`](https://github.com/pyreon/pyreon/commit/f22902a9a9c5f5b8a5192da086a6b4299291dd57), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`cc536f0`](https://github.com/pyreon/pyreon/commit/cc536f071244c0a5f791da899e1bc52b20819f1b), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1)]:
  - @pyreon/compiler@0.24.0
  - @pyreon/lint@0.24.0

## 0.23.0

### Patch Changes

- [#750](https://github.com/pyreon/pyreon/pull/750) [`8e81b4a`](https://github.com/pyreon/pyreon/commit/8e81b4a268507b9c9981ba47087c70b7f36a4fc1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(cli): wire audit-leak-classes into `pyreon doctor` + CI nightly + CONTRIBUTING pointer

  Closes the 3 remaining gaps from the post-[#748](https://github.com/pyreon/pyreon/issues/748) review of the
  leak-class sweep:

  ### 1. `pyreon doctor` integration

  `audit-leak-classes` is now a fast gate in `pyreon doctor` (runs by
  default alongside `audit-tests`, `islands-audit`, `ssg-audit`). Maps
  every finding to severity `'info'` — the audit is advisory by design;
  mapping to error/warning would push the score down for known-bounded
  patterns (Chrome extension scripts, framework-owned lifecycles,
  enum-keyed caches) which the script deliberately flags. The `'info'`
  mapping keeps the doctor's grade honest while making the catalog
  discoverable through the existing doctor surface every user runs.

  Available via:

  - `pyreon doctor` — runs alongside the 8 other fast gates
  - `pyreon doctor --only audit-leak-classes` — just this gate
  - `pyreon doctor --json` — machine-readable per existing convention

  ### 2. CI nightly run

  `.github/workflows/audit-leak-classes.yml` — nightly `schedule: '23 4 * * *'`

  - manual `workflow_dispatch` + opt-in via `leak-audit` PR label. Uploads
    both `findings.json` (machine-readable, 30-day retention) and
    `findings.txt` (human-readable summary) as artifacts. Posts a summary
    to the workflow output with collapsed full report.

  **Soft ceiling** at 40 findings — fails the job if total exceeds 40
  (current baseline ~21, 2x headroom). This catches a sudden spike from
  a recent merge without gating individual PRs. Tunable as the leak-hunt
  sweep matures.

  ### 3. CONTRIBUTING.md pointer

  New "Memory-Leak Avoidance" section between Code Style and Commit
  Messages. Documents the 3 preventative layers (lint rules + static
  audit + anti-patterns catalog) and the 3-question defensive check
  when adding module-level state. Cross-references the canonical
  catalog in `.claude/rules/anti-patterns.md`.

  ### Validation
  - `@pyreon/cli` 147/147 tests pass (+1 new test suite for the gate
    adapter with 3 specs covering parse-output mapping, path
    relativization, and empty-findings edge case)
  - Lint + typecheck clean
  - `bun run check-doc-claims` clean (19/19 claim sites)
  - `pyreon doctor --only audit-leak-classes` end-to-end smoke verified
    — produces 21 findings (the script's current baseline)

  ### Closes the post-[#748](https://github.com/pyreon/pyreon/issues/748) review

  This finishes the leak-class sweep at the discoverability layer.
  The 11-PR sweep total now covers: 8 fix PRs ([#725](https://github.com/pyreon/pyreon/issues/725)-[#741](https://github.com/pyreon/pyreon/issues/741)) + 2
  preventative lint rules ([#743](https://github.com/pyreon/pyreon/issues/743)) + documentation ([#746](https://github.com/pyreon/pyreon/issues/746)) + monitoring
  ([#747](https://github.com/pyreon/pyreon/issues/747)) + audit script + 2 more fixes ([#748](https://github.com/pyreon/pyreon/issues/748)) + integration (this PR).

- Updated dependencies [[`5c9e45b`](https://github.com/pyreon/pyreon/commit/5c9e45b4797bfc3043d6be9e0d5c022e49639f54), [`6454cb7`](https://github.com/pyreon/pyreon/commit/6454cb794bb82db11e7842cb4a62a3765e3dd3ac), [`eea2972`](https://github.com/pyreon/pyreon/commit/eea29723e36088ec32d3e817e0f5f61606c9b949), [`9be148b`](https://github.com/pyreon/pyreon/commit/9be148b21ef6a31a5e5c98ead363f5f532ee0399), [`c19084c`](https://github.com/pyreon/pyreon/commit/c19084c6a57ca6651f62acdd584f17ad3a81aaab), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/lint@0.23.0
  - @pyreon/compiler@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.22.0
  - @pyreon/lint@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.21.0
  - @pyreon/lint@0.21.0

## 0.20.0

### Patch Changes

- [#656](https://github.com/pyreon/pyreon/pull/656) [`abda63c`](https://github.com/pyreon/pyreon/commit/abda63c541343cfe967a5c70ce223a6675ceaa8e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` text output now follows the Pyreon brand handoff ([#651](https://github.com/pyreon/pyreon/issues/651)) — CLI spec §6.5 / `pyr doctor` §6.6.

  `render/ansi.ts` maps every brand token to its nearest **xterm-256** index and emits 8-bit SGR (`38;5;N`). The handoff is explicit — _"256-color terminal palette must survive (no truecolor-only colors)"_ — so there is no `38;2;r;g;b`; the codes render identically on truecolor terminals and remain correct on 256-only ones. Mapping: `red`→ember-core `#FF5E1A` (202, errors / fail grade / `✗`), `yellow`→ember-warm `#FFC83D` (220, warnings · hints · `!`), `green`→ok-green `#4ADE80` (78, pass / grade A), `cyan`→brand cyan `#22D3EE` (45, info · links), `gray`→muted-2 `#8A8696` (245, separators · headings · skipped), `magenta`→ember-plasma (198). Severity glyphs aligned to §6.5: `✗` error, `!` warning (`ℹ` kept for info — the findings list only renders problems, never passes, so the brand `✓` would mislead).

  Ember stays scarce by construction, as the brand mandates — it only colors error/fail states and the worst grade, never decoration. No structural/output-shape change; `NO_COLOR` / `FORCE_COLOR` / TTY logic and OSC-8 hyperlinks untouched, so `--json` / `--gha` / `--ci` and all snapshots are unaffected (render tests run `FORCE_COLOR=0`).

  Verified: dependency-free assertion that the emitted codes are exactly `38;5;{202,220,78,45,245,198}` with zero `38;2` (truecolor) sequences; `@pyreon/cli` render tests 14/14 pass; oxlint clean.

- Updated dependencies [[`c3df9db`](https://github.com/pyreon/pyreon/commit/c3df9dbbcf9e939c92e1c4843b59686cdd25589e), [`9a54705`](https://github.com/pyreon/pyreon/commit/9a54705c645ff2c3bee54fa8c6d411d1530b3187), [`bbccaaf`](https://github.com/pyreon/pyreon/commit/bbccaaf3ec2f5dc3eed3e7195a09023fc59575d1), [`abda63c`](https://github.com/pyreon/pyreon/commit/abda63c541343cfe967a5c70ce223a6675ceaa8e), [`24a063c`](https://github.com/pyreon/pyreon/commit/24a063ccfa2ef267927dfd68886be24c397ccd72), [`a086769`](https://github.com/pyreon/pyreon/commit/a0867699bdeca87f34e60fef7aa867a75a24d815), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7)]:
  - @pyreon/compiler@0.20.0
  - @pyreon/lint@0.20.0

## 0.19.0

### Minor Changes

- [#638](https://github.com/pyreon/pyreon/pull/638) [`dcd2136`](https://github.com/pyreon/pyreon/commit/dcd21360cca7528cbfe87020428394a11aa30ea0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(cli): doc-claims gate covers lint-rule / lint-category / detector-code counts

  Extends the `doc-claims` gate (consumed by `pyreon doctor` AND
  `scripts/check-doc-claims.ts`) from 2 to 5 source-of-truth counters,
  7 → 19 claim sites:

  - **lint rule count** — the `allRules` array in
    `packages/tools/lint/src/rules/index.ts`. Claim sites: CLAUDE.md (×3),
    the package README, `docs/docs/lint.md`, `lint/src/manifest.ts` (6×).
  - **lint category count** — distinct `category:` literals across the
    rule files. Claim sites: CLAUDE.md (×2), README, manifest.
  - **detector-code count** — the `PyreonDiagnosticCode` union in
    `packages/core/compiler/src/pyreon-intercept.ts`. Claim sites:
    `.claude/rules/anti-patterns.md`, CLAUDE.md.

  New `ClaimSpec.all` flag asserts EVERY occurrence of a pattern in a file
  agrees (not just the first) — `manifest.ts` carries the rule count 6×;
  bumping 5 of 6 would otherwise pass silently.

  **Counters TEXT-PARSE in-repo source via `repoRoot`, never
  `import { allRules }`.** A dynamic import resolves via bun's module
  cache to a STALE published snapshot (observed: 0.18.0 cache → 66 rules
  while the working tree had 76); asserting against that is worse than no
  gate. Same `repoRoot`-relative approach the existing hook/doc-page
  counters already use.

  Fixes the live drift this gate immediately surfaced on `main`:
  `lint/src/manifest.ts` (`62`/`67`/`13` → `76`/`76`/`17` across 3
  occurrences) and `.claude/rules/anti-patterns.md` ("flags 12" → 15).
  The `@pyreon/lint` manifest correction regenerates `llms-full.txt` +
  the MCP `api-reference.ts` region (`bun run gen-docs`).

  Bisect-verified: stubbing `countLintRules → 0` fails the real-repo
  shape + 2 new specs; restored → all 27 cli gate tests pass. Gate green
  (19/19); `gen-docs --check`, lint manifest-snapshot, oxlint, cli +
  lint typecheck all clean.

- [#635](https://github.com/pyreon/pyreon/pull/635) [`c8d6f27`](https://github.com/pyreon/pyreon/commit/c8d6f27b8d207b25a2f378eedc21af11adfe3653) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(cli): non-grade-gating `best-practices` advisory category for `pyreon doctor`

  Follow-up [#4](https://github.com/pyreon/pyreon/issues/4). Resolves the objectivity tension from the doctor-objective
  work ([#630](https://github.com/pyreon/pyreon/issues/630)): enabling the opt-in `@pyreon/lint` best-practice rules
  ([#632](https://github.com/pyreon/pyreon/issues/632)/[#634](https://github.com/pyreon/pyreon/issues/634) — `frontend`/`query`/`rx`/`i18n` + form/router opt-in) used
  to fold into `correctness`/`architecture`, tanking the objective health
  grade and failing `--ci` — punishing projects for adopting opinionated
  best practices (opinionated ≠ broken).

  New advisory `FindingCategory: 'best-practices'`. The lint gate routes
  every `meta.optIn` rule's findings here regardless of its lint category
  (`gates/lint.ts`). It is **scored + displayed** (own breakdown, labeled
  `advisory — excluded from grade & --ci` in the text renderer; never
  shown as "skipped") but **always `included: false`** so it never enters
  the overall mean/grade, and `doctor.ts` excludes advisory errors from
  the `--ci` exit code. `isAdvisoryCategory()` exported from `doctor/score`.

  Verified: `@pyreon/cli` 141 tests pass (+3 advisory specs: always-
  excluded-from-mean, scored-for-visibility, 10 advisory errors don't move
  the grade); typecheck clean; full-repo oxlint 0 errors. Self-run proof:
  doctor grade/score/errors **byte-identical** to baseline with the
  category added (zero regression), advisory row renders correctly.
  Doctor/CLI-only — runtime-inert (no e2e impact, same class as [#632](https://github.com/pyreon/pyreon/issues/632)/[#634](https://github.com/pyreon/pyreon/issues/634)).

  NOTE — deferred (honest scope): [#4](https://github.com/pyreon/pyreon/issues/4)'s "more frontend a11y rules" half is
  deliberately NOT in this PR. Adding lint rules off `main` while [#632](https://github.com/pyreon/pyreon/issues/632)'s
  rule-count manifest claims and [#634](https://github.com/pyreon/pyreon/issues/634)'s are still unmerged would create
  manifest/count-claim merge conflicts across the stack. Those a11y rules
  land cleanly in a follow-up once [#632](https://github.com/pyreon/pyreon/issues/632)/[#634](https://github.com/pyreon/pyreon/issues/634) merge (rebased onto the real
  76-rule baseline) — not faked into this PR.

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

### Patch Changes

- Updated dependencies [[`bcc3cd5`](https://github.com/pyreon/pyreon/commit/bcc3cd50d3cc19b486a8169fbe941848edd793c7), [`82d78b4`](https://github.com/pyreon/pyreon/commit/82d78b4889344bad26175d4adf07c682d639dfa3), [`5fb461a`](https://github.com/pyreon/pyreon/commit/5fb461aaf9fcc8d2a624af1442f4db97fd7f33c9), [`5b69841`](https://github.com/pyreon/pyreon/commit/5b69841a6ab30963977e276d120c33d66682da23), [`e274fce`](https://github.com/pyreon/pyreon/commit/e274fceeb37d0893c7425463e443185388fce475), [`dcd2136`](https://github.com/pyreon/pyreon/commit/dcd21360cca7528cbfe87020428394a11aa30ea0), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`6472de0`](https://github.com/pyreon/pyreon/commit/6472de00ffdbcff1fd453c125c404b75fc5cc46d), [`0408e47`](https://github.com/pyreon/pyreon/commit/0408e475e63770996eff17bfb6ac318e89c45df4), [`8f1aad3`](https://github.com/pyreon/pyreon/commit/8f1aad3cc44d86f9248cfd4b7def10c914748bb0), [`7e0fe1a`](https://github.com/pyreon/pyreon/commit/7e0fe1a4f7cbb68f7647d85bef843de90d04d506), [`9de49da`](https://github.com/pyreon/pyreon/commit/9de49dab97c91c8707decd10ce89085d8d6942e0), [`c5b2ea2`](https://github.com/pyreon/pyreon/commit/c5b2ea2fe0df3f52b2af21e0d79b1e391ca9fad5), [`6581f07`](https://github.com/pyreon/pyreon/commit/6581f073293a72360fe9391990d08316e0dc5b4b), [`070a0ec`](https://github.com/pyreon/pyreon/commit/070a0ec687ad598cf15963e5615bb1d8c81933a3)]:
  - @pyreon/lint@0.19.0
  - @pyreon/compiler@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`f35e69b`](https://github.com/pyreon/pyreon/commit/f35e69b2ab53474ecf0ffb792866bc27215b68c3)]:
  - @pyreon/compiler@0.18.0
  - @pyreon/lint@0.18.0

## 0.17.0

### Minor Changes

- [#570](https://github.com/pyreon/pyreon/pull/570) [`c79ade7`](https://github.com/pyreon/pyreon/commit/c79ade7d8384ff7a0afe1a972db2db8c8fd18c88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Foundation for `pyreon doctor` v2 — unified gate API + 4 programmatic gates.

  Introduces a shared `Finding` + `GateResult` shape (`packages/tools/cli/src/doctor/types.ts`) every doctor gate emits, and extracts four standalone-script gates as programmatic functions so the follow-up aggregator can produce a unified `DoctorReport` with per-category subscores + an overall 0-100 health score:

  - `runDistributionGate({ cwd })` — pure-function port of `scripts/check-distribution.ts`. Emits `distribution/missing-sideEffects`, `distribution/missing-map-exclusion`, `distribution/tarball-contains-map` findings under `category: 'architecture'`.
  - `runDocClaimsGate({ cwd })` — pure-function port of `scripts/check-doc-claims.ts`. Emits `doc-claims/<check>-drift` / `-hedged` / `-pattern-miss` / `-file-missing` findings under `category: 'documentation'`.
  - `runAuditTypesGate({ cwd })` — subprocess adapter over `scripts/audit-types.ts --json --all`. Maps HIGH/MEDIUM/LOW script severities onto `error`/`warning`/`info` and emits `audit-types/typed-but-unimplemented-<severity>` under `category: 'architecture'`. The script is 476 lines of mature AST-walking logic; the adapter shape keeps this PR tractable while letting the aggregator consume the same `Finding[]` as the other gates.
  - `runBundleBudgetsGate({ cwd })` — subprocess adapter over `scripts/check-bundle-budgets.ts --json`. Emits `bundle-budgets/over-budget`, `bundle-budgets/missing-budget`, `bundle-budgets/bundle-failed` under `category: 'performance'`. Slowest gate by a wide margin (~15-30s); doctor's follow-up `--full` flag is what enables it.

  The standalone scripts (`scripts/check-distribution.ts`, `scripts/check-doc-claims.ts`) are now thin CLI wrappers that delegate to the gate functions and preserve their historical JSON output shape (`{ violations, totalPackages }` / `{ drifts }`) for backward compat with any CI consumers parsing the output.

  No behavior change for CI gates or end users in this PR — this is foundation work for the upcoming `pyreon doctor` v2 aggregation + scoring + beautiful CLI output.

- [#575](https://github.com/pyreon/pyreon/pull/575) [`6960087`](https://github.com/pyreon/pyreon/commit/6960087fe09f984636c0ab0ef440280744f19a67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` v2 — feature-complete project health audit with a 0-100 score
  and beautiful CLI output (after [react.doctor](https://www.react.doctor/)).

  **What's new** (on top of PR 1's foundation):

  - **6 new gates** wired into the unified `GateResult` API:
    `react-patterns`, `pyreon-patterns`, `lint` (all 66 `@pyreon/lint` rules),
    `audit-tests`, `islands-audit`, `ssg-audit`.
  - **Score module** — pure per-category 0-100 subscores + overall weighted
    mean. Severity weights: `error=10 / warning=3 / info=1`. Letter grades
    A/B/C/D/F. Categories with no gate coverage are excluded from the mean
    rather than counted as perfect-100 (would inflate the score).
  - **DoctorReport aggregator** — `buildReport(gates) → { score, grade,
    categories[], findings[], gates[], totals, elapsedMs, timestamp }`.
    Pure-function: gate results in, report out. Findings sorted errors →
    warnings → infos, then by category.
  - **Beautiful CLI output** — big-score banner with letter grade,
    per-category bar chart (12-cell ░/█ fill), severity-iconed top-N
    findings with code + clickable file:line:col location (OSC-8
    hyperlinks for iTerm2 / WezTerm / kitty / VSCode), fix hints, skipped-
    gates footer. ANSI colors respect `NO_COLOR` / `FORCE_COLOR`.
  - **`--json`** — full `DoctorReport` for AI agents + dashboards.
  - **`--gha`** — GitHub Actions annotation lines (`::error file=X,
    line=Y,col=Z::msg`) for inline PR annotations.
  - **Modes** — `--full` (enable slow gates: audit-types, bundle-budgets),
    `--only <gates>`, `--skip <gates>`, `--fix` (lint + react-patterns),
    `--ci` (exit nonzero on error findings only). `--only` precedence
    over `--full`; `--skip` applies after `--only` (intersection).
  - **Parallel execution** — `Promise.all` over selected gates cuts
    wall-clock from ~5s sequential to ~1-2s for the fast set.
  - **Legacy flag compat** — `--audit-tests`, `--check-islands`,
    `--check-ssg` still work; they map to `--only <gate>` shortcuts so
    existing CI scripts continue to function unchanged.

  **Output sample** (text mode):

  ```text
    pyreon doctor · project health audit

    Score:  92/100   Grade: A

    Per category:

    correctness    █████████░░░  87 · 1E 1W
    performance    ████████████ 100 · clean
    architecture   ████████████ 100 · clean
    testing        ████████████ 100 · clean
    documentation  ████████████ 100 · clean

    Top findings (2 of 2):

    ✖ useState imported from React. Use signal() from @pyreon/reactivity.
       src/App.tsx:1:9
       fix: import { signal } from "@pyreon/reactivity"

    ⚠ className → class (HTML standard attribute).
       src/App.tsx:3:18

    1 error · 1 warning · 8 gates · 1.4s
  ```

  No breaking changes — all existing flags (`--audit-tests`,
  `--check-islands`, `--check-ssg`, `--fix`, `--json`, `--ci`) keep
  working.

### Patch Changes

- [#578](https://github.com/pyreon/pyreon/pull/578) [`acaa216`](https://github.com/pyreon/pyreon/commit/acaa216fb312e8da8f87125b9961834195c8e970) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor` v2 — two rough-edge fixes surfaced by real-app testing.

  **lint gate emitted absolute paths.** Every lint finding's `location.relPath`
  held the full absolute path from `fileResult.filePath` instead of a path
  relative to the doctor's `cwd`. Reports rendered as
  `/Users/.../packages/tools/react-compat/src/index.ts:830:4` instead of
  `packages/tools/react-compat/src/index.ts:830:4` — long, leaked the user's
  home directory, broke OSC-8 hyperlink alignment. Fix: route through
  `path.relative(opts.cwd, fileResult.filePath)`.

  **doc-claims gate flooded non-Pyreon projects with spurious errors.** The
  gate hardcodes Pyreon-monorepo-specific claim sites
  (`packages/fundamentals/hooks/README.md`, `CLAUDE.md`,
  `docs/docs/index.md`, etc.) — none of which exist in a downstream consumer
  app. Running `pyreon doctor` against a clean project produced 7
  `file-missing` errors that blamed the user for paths the gate had no
  business asserting. Fix: pre-check whether ANY of the gate's claim files
  exist; if zero do, return `meta.skipped: true` with
  `skipReason: 'no claim sites found in this project (gate targets Pyreon
  monorepo paths)'`. The aggregator then excludes documentation from the
  score mean rather than counting it as 0/100.

  Test coverage: the original "emits file-missing when claim file absent"
  test was tightened to plant one claim file first (so the gate doesn't
  skip), and a new "skips gate when no claim files exist" test locks the
  non-Pyreon-project behavior. 102 tests pass.

- Updated dependencies [[`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/compiler@0.17.0
  - @pyreon/lint@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.16.0

## 0.14.0

### Minor Changes

- [#311](https://github.com/pyreon/pyreon/pull/311) [`602446b`](https://github.com/pyreon/pyreon/commit/602446bb49e6ea95fe9d2dbc7774bbf9a66da80d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Test-environment audit (T2.5.7) — scans every `*.test.ts(x)` under `packages/` for mock-vnode patterns (the PR [#197](https://github.com/pyreon/pyreon/issues/197) bug class: tests that construct `{ type, props, children }` literals or a custom `vnode()` helper instead of going through the real `h()` from `@pyreon/core`). Classifies each file as HIGH / MEDIUM / LOW based on the balance of mock literals, helper definitions, helper call-sites, real `h()` calls, and the `@pyreon/core` import.

  Scanner lives in `@pyreon/compiler` (`auditTestEnvironment`, `formatTestAudit`) so both `@pyreon/mcp` and `@pyreon/cli` can use it without pulling in each other.

  - **MCP**: new `audit_test_environment` tool. Options `minRisk` (default `medium`) and `limit` (default 20). Scans 400+ test files in ~50ms.
  - **CLI**: `pyreon doctor --audit-tests` appends the audit output. `--audit-min-risk high|medium|low` to filter. Honors `--json` for machine-readable output.

### Patch Changes

- Updated dependencies [[`aa8e61b`](https://github.com/pyreon/pyreon/commit/aa8e61b873b7d42c60a613f57841a75293080c8a), [`602446b`](https://github.com/pyreon/pyreon/commit/602446bb49e6ea95fe9d2dbc7774bbf9a66da80d), [`4638c27`](https://github.com/pyreon/pyreon/commit/4638c2761ec34b1102a36c4675cfcfa805c2168c), [`83aa9ab`](https://github.com/pyreon/pyreon/commit/83aa9abbc52d423dfc9d45a3b0a4e048b161186d)]:
  - @pyreon/compiler@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.7

## 0.5.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.6

## 0.5.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.2

## 0.5.1

### Patch Changes

- Unify project scanner into @pyreon/compiler, fix JSX type declarations for published packages, update dependencies, and resolve build compatibility with rolldown 1.15.0.

- Updated dependencies []:
  - @pyreon/compiler@0.5.1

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

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.0
