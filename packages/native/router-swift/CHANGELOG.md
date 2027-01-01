# @pyreon/native-router-swift

## 0.64.0

No changes in this release.

## 0.63.0

No changes in this release.

## 0.62.0

No changes in this release.

## 0.61.1

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.1

No changes in this release.

## 0.60.0

### Patch Changes

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The global guards of `createRouter({ beforeEach })` cover the page an app opens on, on iOS and Android: the link that launches it and its start page (`/`, or a tab's first page).

  **What to check in your app:** if a global guard refuses `/`, the app opens on the refused view (your `*` page, or an "access denied" text) until it navigates. Send a signed-out user to the login page when the app mounts: `onMount(() => { if (!signedIn()) router.replace('/login') })`. The guide has the whole pattern: https://pyreon.dev/docs/multiplatform.

  - Guards, `beforeEnter` and `afterEach` receive the path the page is chosen by, without the query, the fragment and empty segments: `/admin` for `/admin?x=1` and `/admin/`.
  - A guard that throws refuses the navigation.
  - A page opened over a refused start page has no back button on iOS, and the system Back leaves the app on Android.
  - `router.replace(…)` and a change of tabs ask about the start page of the stack again.
  - On iOS, a link to the running app opens in the router that is on screen.
  - Two files of one app may each have an inline guard.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README example passes its routes to `createRouter`.

## 0.59.1

No changes in this release.

## 0.59.0

No changes in this release.

## 0.58.0

### Minor Changes

- [#5143](https://github.com/pyreon/pyreon/pull/5143) [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A repeated query key keeps its FIRST value, as `URLSearchParams.get()` does.

  `parseQuery`, and with it `route.query`, `to.query` in guards, `useRoute().query`, the loader context's `query` and `validateSearch`'s input, used to keep the LAST value of a repeated key. A server loader that reads its `request.url` with `URLSearchParams` gets the FIRST, so a guard and a loader could disagree on one URL: with `/t?role=admin&role=x` a guard that refuses `role === 'admin'` read `x` and approved, while the loader read `admin`. Now both read `admin`. The Swift and Kotlin routers' `parseQuery` change the same way, so a URL gives the same `query` on web and on device; the Swift router also skips a pair with an empty key (`=x`), as the web does (it read it as the key `x`).

  Upgrade: an app that relied on the last value of a repeated key now gets the first. Use `parseQueryMulti` (or `URLSearchParams.getAll()`) to read every value.

## 0.57.0

No changes in this release.

## 0.56.0

No changes in this release.

## 0.55.0

### Minor Changes

- [#4833](https://github.com/pyreon/pyreon/pull/4833) [`d324e3a`](https://github.com/pyreon/pyreon/commit/d324e3a785f02455852fc0b8388a525798159400) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A navigation that changes only the query keeps the screen. On iOS, every `useUrlState` write (`setQueryParam`) and every same-route `replace('/search?q=…')` rewrote the visible `NavigationStack` path element. SwiftUI treated that as a new destination, rebuilt the screen and dropped its `@State`. On both targets, route loaders and `useLoaderData()` were keyed by the full URL, so the same write hid a loader-bearing route's content and re-ran its loader.

  - **Same stack shape on both platforms.** Each `router.path` and `tabPaths` element is now the route WITHOUT its query or fragment (`/search`, not `/search?q=cat#top`). Each entry's tail (`?query#fragment`) is kept beside it, and back, forward, tab switches and SwiftUI's swipe-back keep it in sync. A direct write to `path` / `tabPaths` whose element carries a query or fragment is normalised the same way. `currentPath` still returns the full URL, fragment included. The new `routePath` returns the route alone.
  - **Query-only changes leave the stack element alone.** `setQueryParam` and a same-route `replace` change only the entry's query; the fragment is kept. On the root view the query is now reflected in `currentPath`, and a same-route `replace` there no longer pushes a second copy of the root.
  - **Loader key.** `loaderData` is keyed by the route with the query dropped (`PyreonRouter.loaderKey(url)`), matching the web's default loader key.
  - **Swift only.** The single-stack `NavigationStack` binds through the new `stackBinding()`, so a swipe-back re-resolves `params` / `query`. On both targets, `reset()` now re-resolves them too.

  Migration:

  - Code that read `router.path` / `tabPaths` (Swift and Kotlin) expecting the query or fragment inside an element should read `router.currentPath` / `router.query` (or Kotlin's `tabTop(name)`) instead.
  - Code that read `loaderData[fullUrl]` directly should use `loaderData[PyreonRouter.loaderKey(fullUrl)]` (Swift also has `loaderData(for:)`).

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Package.swift` declares iOS 17 / macOS 14, like `@pyreon/native-runtime-swift`. It declared iOS 16 / macOS 13, but every public type of the router already required iOS 17 (`@available(iOS 17.0, macOS 14.0, *)`, for `@Observable`), so nothing ran below 17. An app whose deployment target is below iOS 17 now gets a SwiftPM resolution error instead of availability errors in the router's types: raise the target to 17.0, the floor of Pyreon's support matrix.

### Patch Changes

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native routers: a deep link keeps its query string, so `myapp://search?q=cat` opens the page with `useUrlState('q')` set, as the web link does. On iOS a system pop (the back button or the swipe) keeps the popped pages for `forward()`, as `back()` does. On Android the system Back pops the router's stack instead of leaving the app.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4885](https://github.com/pyreon/pyreon/pull/4885) [`7c73a3c`](https://github.com/pyreon/pyreon/commit/7c73a3c68226aba0ac1d9e3509d49d7fd72cdfad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `build`, `test` and `typecheck` scripts run SwiftPM through the repo's `scripts/swift-package.ts`, which gives each `swift` run a private `TMPDIR` and deletes it afterwards, so a workspace install no longer leaves `TemporaryDirectory.*` folders in the shared temp directory. No change to the shipped Swift sources.

## 0.54.0

### Minor Changes

- [#3994](https://github.com/pyreon/pyreon/pull/3994) [`7c3272f`](https://github.com/pyreon/pyreon/commit/7c3272f02ad33482300c744f72ec7b7b34ab2ae3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A custom-scheme deep link now keeps its host as the first route segment: `myapp://item/42` opens `/item/42` (it used to open `/42`, because the host was folded in only when the path was empty). A web link is unchanged: `https://example.com/item/42` still opens `/item/42`, since its host is the domain. This is a breaking change for an app that relied on a placeholder host, such as `pyreon://app/users/42` opening `/users/42`: that link now opens `/app/users/42`, so drop the placeholder (`pyreon://users/42`). Found by running a real link on a simulator; neither runtime had a test for the URL-to-path step, and both now do.

- [#4059](https://github.com/pyreon/pyreon/pull/4059) [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add top-level navigation primitives: `<Tabs>` / `<Tab>` and `<Split>` ([#3983](https://github.com/pyreon/pyreon/issues/3983)).

  `<Tabs value onChange>` with literal `<Tab value label icon>` entries is a tab bar that keeps every visited tab mounted, so a tab's local state, typed text and scroll position survive switching away and back. On the web it is the WAI-ARIA tabs pattern (tablist, roving tabindex, arrow keys / Home / End) as a bottom bar below 600px and a side rail at 600px and wider. On iOS it lowers to `TabView(selection:)`, using the iOS 18 `Tab` API with `.sidebarAdaptable` where available. On Android it lowers to Material `BottomNavigation` below 600dp of window width and `NavigationRail` at 600dp and wider, the `useSizeClass()` breakpoint. A selection signal typed by a string-literal union lowers to the native enum.

  `<Split sidebar showDetail onBack>` is a list/detail layout: two panes on a wide window, one pane on a narrow one. On iOS that is `NavigationSplitView`, or on a compact width the detail pushed onto a navigation stack. Inside a `RouterProvider` it reuses the router's stack rather than nesting a second one. On Android, `BackHandler` routes the system back gesture to `onBack`.

  Both primitives are router-agnostic, like `<Link>`: the selection and the visible pane are your signals. The native tab bar is built at compile time, so a `<Tab>` produced by `<For>`, or one with a computed `value`, is dropped with a named warning.

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

### Patch Changes

- [#4038](https://github.com/pyreon/pyreon/pull/4038) [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLoaderData<T>()` works on iOS and Android: field reads compile, and the destructured form lowers.

  On the web a route's loader runs before its component renders, so `useLoaderData()` always has the data. Natively the loader runs when the route appears, and the compiled read was optional: `data.title` failed to compile on both targets with no warning, and `const { title } = useLoaderData<T>()` was not lowered at all. Now:

  - Reads are non-optional, as on the web. The component renders only once its loader data exists: Kotlin returns early until then, and Swift gates the body. `PyreonRouteLoader` on iOS holds the route's component back until the loader has run, so `onMount` sees the data, the web's order.
  - `const { title, views: count } = useLoaderData<T>()` lowers to one accessor per field. A field `T` does not declare, a rest element, a nested pattern or a default is reported by name.
  - An inline type (`useLoaderData<{ x: string }>()`) names the same struct the route loader's object literal builds, which the runtime's cast needs.

  Also fixes a Swift emitter gap the destructure exposed: field lookups on a struct declared in the file (`type X = { … }`) came back empty, unlike Kotlin. That also corrects `@pyreon/table` columns over such a struct on iOS, which stringified number columns, so they sorted as text.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native routers: a router with a nested layout route no longer drops its redirects (the path fell through to the 404 page) or its route loaders, and the wildcard is only the fallback branch. A parameterless `beforeEach` / `afterEach` function compiles on iOS and Android. `useRouter()` lowers to a handle with `push`, `replace`, `back` and `forward`.

- [#4015](https://github.com/pyreon/pyreon/pull/4015) [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `useUrlState('tags', ['a', 'b'])` now lowers on iOS and Android. An array default of string, number or boolean literals of one type becomes a list binding over the web's comma format, element type taken from the literals the way the web takes it from the first element (an empty array stays strings). The codec matches the web's byte for byte, including the `,` / `%` escaping, a blank or malformed element resetting the whole list to the default, and `?tags=` reading as the empty list; it is asserted by executing the shipped Swift and Kotlin against `inferSerializer`. An Int list holds whole numbers only, like the scalar Int binding. A mixed array, a non-literal element and an object default still stay web, each with a named warning.

  To make a method chained onto the binding lower correctly (`tags().slice()` was emitted verbatim, which neither target accepts), a callable declaration can now type its bare call (`DeclEmitter.typing.value`).

  Also: a whole `Double` above 1e15 now serializes as its digits (`9007199254740991`, not `9.007199254740991E15` / `9007199254740991.0`), and Swift prints `Infinity` / `-Infinity` / `NaN` like JS rather than `inf`. Fractional values and exponent forms (below 1e-6, from 1e21) still use each target's own spelling.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4210](https://github.com/pyreon/pyreon/pull/4210) [`0154988`](https://github.com/pyreon/pyreon/commit/015498818a7f7875463abd585e663800a2988625) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A cold-launch deep link (the default `initialPath`, from `PyreonDeepLink.takePendingPath()`) now runs the matched route chain's `beforeEnter` before it is committed, matching the Swift router. A refused initial path falls back to the root with no params; a tab router opens on its first tab. Previously only `push`/`replace` were gated, so a link that launched the app could open a route whose guard refuses it.

  Swift: a refused initial path no longer leaves the refused route's params in `params`, and a tab router now opens on its first tab instead of the target's tab — which, when the refused path was that tab's root, rendered the guarded page anyway. Kotlin gets the same two rules.

## 0.53.0

### Patch Changes

- [#3790](https://github.com/pyreon/pyreon/pull/3790) [`320c0cd`](https://github.com/pyreon/pyreon/commit/320c0cda95ece1d9d0f20a3e8d5c134b63e43f11) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship the `Tests/` directory in the npm tarball. Both packages' `Package.swift` declare a `.testTarget`, but `files` omitted `Tests`, so SwiftPM aborted with `target 'PyreonRuntimeTests' has overlapping sources` and consumer Xcode package resolution failed ([#3787](https://github.com/pyreon/pyreon/issues/3787)). The published manifest is now valid as shipped; a new `check-native-tarballs` gate packs the real tarballs and runs `swift package describe` against them.

## 0.52.0

### Minor Changes

- [#2798](https://github.com/pyreon/pyreon/pull/2798) [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Derive the native compiler's web-only warning set from the package manifests

  Importing a web-only `@pyreon/*` package into shared source is meant to warn at
  parse time, naming the `<Web>` escape hatch. Four packages — `@pyreon/url-state`,
  `@pyreon/head`, `@pyreon/hotkeys` and `@pyreon/feature` — declared
  `multiplatform: { tier: 'web-only' }` but were absent from the compiler's
  hand-written `WEB_ONLY_PACKAGES` literal, so importing one produced **no
  diagnostic at all**: the call emitted verbatim and the native build failed with
  `cannot find 'x' in scope`, pointing nowhere near the cause.

  The set is now derived from the manifests (`tier === 'web-only'` and no
  `nativeFrontend`) and regenerated by `check-multiplatform-tier`, which gates that
  it stays in sync. The hand-written list had already been repaired twice by hand —
  `@pyreon/sync` and `@pyreon/rich-text` were missing, `@pyreon/toast` went stale
  the other way once its core lowered — each time with a comment recording the
  incident rather than closing the class.

  A cross-check test existed but ran in one direction only (every compiler entry
  must declare web-only), and its comment waved the other direction through as
  acceptable. That was the direction that shipped the bug; it now asserts equality.

  Two supporting changes:

  - `multiplatform` gains an optional `nativeFrontend` field for packages that
    lower part of their surface. The three-value tier vocabulary could not express
    partial crossing, which is what made `@pyreon/toast` go stale. `toast`, `a11y`,
    `query` and `validation` now declare it.
  - The blanket warning defers to `UNLOWERED_PYREON_MODULES`, the finer per-symbol
    mechanism, so packages covered there (`validate`, `validation`, `http`, `rx`)
    warn exactly once with their specific advice instead of twice.

  `@pyreon/query` and `@pyreon/validation` also had factually stale rationales:
  query's said native fetching is `useFetch/PyreonFetch` although `PyreonQuery`
  shipped and `useQuery` is lowered, and validation's said per-validator lowering
  was "not shipped" although the Gap-4 schema forms emit native validators.

  ## Lower `@pyreon/validate`'s `s` DSL to native validators

  A top-level `const X = s.object({ … })` declaration now emits a Swift `Codable`
  struct and a Kotlin `data class`, each with `parse` / `safeParse` and real
  constraint enforcement — from the same source, on both targets. Before this,
  `@pyreon/validate` had no native story at all: a native app could not validate
  data, and the schema emitted verbatim.

  It reuses the existing Gap-4 schema pipeline (recognizer → IR → per-target
  emit) rather than adding a second one. The only structural difference from
  zod / valibot / arktype is that `s.object({ … })` arrives with no wrapper call —
  it already IS a Standard Schema — so the shared walker's `schemaFn` became
  nullable instead of being copied.

  Scope, stated plainly: the DECLARATION form lowers. Inline uses
  (`s.string().parse(x)`), the JIT, JSON-schema export and the v1/mini compat
  surfaces stay web, and still warn.

  The recognizer gates on the IMPORT, not the bare name: `zodSchema(...)` is a
  distinctive wrapper but a lone `s` is not, and claiming it would silently
  rewrite a user's own binding.

  ## Native router: implement the `query` it has always advertised

  `PyreonRouter`'s header has listed `query` (typed search params) since the C1
  scaffold on BOTH platforms, and neither implemented it. Worse than missing: a
  path carrying `?…` was handed to `matchPath` whole, so `/users/42?tab=a`
  captured `id == "42?tab=a"` and a static route stopped matching altogether.
  Every deep link with a query string — an OAuth callback, a shared link — hit
  that, on iOS and Android alike.

  Both routers now parse the query alongside `params`, in the same step, so the
  two always describe one navigation. New surface, identical on each side:
  `query`, `setQueryParam(key, value)` (replace semantics — changing a filter must
  not add a back-stack entry per keystroke), plus `splitPathAndQuery` /
  `parseQuery` / `serializeQuery`. `parseQuery` follows `URLSearchParams`: a bare
  key is present-with-empty-value, a repeated key keeps the last. `serializeQuery`
  sorts, so the rewritten URL is stable. The query survives an unmatched path — a
  404 page usually needs the parameters it was called with.

  ## `useUrlState` lowers to the native router's search parameters

  `const q = useUrlState('q', 'all')` now binds one search parameter on iOS and
  Android, from the same source: `q()` reads and `q.set(v)` writes, exactly as on
  the web. Built on the router `query` support above.

  The helper type is emitted INLINE rather than shipped as a co-located runtime,
  because it needs the ACTIVE router — a standalone runtime would have to import
  PyreonRouter and stop being self-contained. Same reasoning as `PyreonSchemaError`.

  Scope: string-valued keys with literal arguments. A non-string default declines
  WITH a reason rather than coercing silently, and a non-literal key declines
  because it cannot be baked into the emit — the conservative rule `useFetch`
  applies to its URL and `useStorage` to its key. History entries, `popstate`,
  `batchUrlUpdates` and the pluggable serializers stay web.

  ## `<Transition name>` resolves to a native transition instead of always fading

  The native `<Transition>` emit ignored `name` and animated every show/hide as a
  fade. An author who wrote a slide-up got a fade on device — and because an
  animation still played, nothing looked broken enough to investigate.

  `name` is the Vue-style prop `@pyreon/runtime-dom`'s Transition already honours
  on the web, and `@pyreon/kinetic` ships its presets under the same vocabulary,
  so it is the one shape an author writes once. `fade` · `scale-in` · `slide-up` ·
  `slide-down` · `slide-left` · `slide-right` now map to SwiftUI transitions and
  Compose enter/exit pairs respectively. An unknown name still falls back to a
  fade — a custom CSS animation has no native translation, and a fade beats
  refusing to compile — and a `<Transition>` with NO name emits byte-identically
  to before.

  `kinetic()` itself stays web: the chainable class/style factory has no native
  model. What crosses is the preset vocabulary.

  ## An unlowered package's diagnostic names ITS alternative

  `@pyreon/table` was told it "renders via the DOM / a browser-only library".
  TanStack Table is HEADLESS — that claim is simply false — and the message
  stopped short of naming the native answer this package's own manifest states.

  It now says the real thing: the row model (`getRowModel` / `getVisibleCells` /
  `flexRender`) is a WEB render surface with no native analogue, while sort and
  filter state is ordinary logic to hold in signals and render with
  `<For each={rows}>` + `@pyreon/primitives`.

  The hook arc now reads the same per-package advice, so this improves every
  package that has an entry (rx, validate, permissions, storage, http, table) —
  not just the one that surfaced it.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3694](https://github.com/pyreon/pyreon/pull/3694) [`6250032`](https://github.com/pyreon/pyreon/commit/6250032a88299dbf1208904ac7596afa0cd0be83) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rewrote all six READMEs against current source. Every one still described a Phase-0/A4/C1/C2 implementation state and claimed `PRIVATE / EXPERIMENTAL, not published to npm` — false since the native stack was made publishable. No runtime changes.

- [#2727](https://github.com/pyreon/pyreon/pull/2727) [`2b5be05`](https://github.com/pyreon/pyreon/commit/2b5be059737e000aa8ccd7d481242816f235075e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `repository` field npm provenance requires. All six packages were
  rejected from the 0.51.0 release with a 422 (`"repository.url" is "",
  expected to match "https://github.com/pyreon/pyreon"`) — `--provenance`
  publishing validates the field against the OIDC attestation, so its absence
  is a publish blocker, not cosmetic metadata.

- [#3168](https://github.com/pyreon/pyreon/pull/3168) [`ddd9586`](https://github.com/pyreon/pyreon/commit/ddd95868e9a865face6c204559df037c2eadcf41) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Five defects in the native runtimes — a guard bypass, two crashes, and two threading faults

  The Swift/Kotlin sources that ship to devices had never been audited. Four of these five are the same shape: **the correct idiom already exists in this repo and one sibling did not adopt it.**

  **A COLD deep link bypassed every navigation guard.** `PyreonRouter.init` assigned the inbound path straight to `path`, and `allowNavigation` runs only from `push`/`replace` — so an app launched BY a URL arrived at that route with no guard run, while a warm link to the same route was gated. A visited web page doing `location.href = "myapp://admin/billing"` opened the app at `/admin/billing` with the auth guard never executed; this repo's own reference host is `exported` + `BROWSABLE`. The asymmetry is what hid it: an app tested by driving links into an already-running app looks correctly gated. A route's `beforeEnter` now runs on the initial path, falling back to root when refused.

  **The Swift crash reporter replaced the app's existing handler instead of chaining to it.** `NSSetUncaughtExceptionHandler` replaces, so an app that configures Crashlytics or Sentry first stopped receiving NSException reports the moment a view called `useCrashReporter()` — the dashboard goes quiet and nothing says why, and which handler won was a coin flip on initialisation order. The Kotlin twin has always chained, and its header states the rule: "a crash reporter that swallows the crash changes app behavior".

  **`openUrl` terminated the process on Android** for any URL nothing could handle. `startActivity` throws `ActivityNotFoundException`; the call was unguarded, so a `zoommtg://` link on a device without Zoom killed the app. The Swift half degraded gracefully, so one shared source crashed on exactly one target. It returns whether the URL opened, rather than swallowing — a caller that wants to fall back needs to know.

  **The debounce/throttle scheduler ran the user's callback off the main thread, on both targets.** `TimerTask.run` executes on the Timer's thread and an unstructured Swift `Task` does not inherit MainActor, so a debounced body — which writes signals — was an off-main Compose state write: `IllegalArgumentException: Detected multithreaded access to SnapshotStateObserver`, the exact crash two neighbouring files each document and each already fix by hopping to the main looper. This one is reachable through the default emit with no unusual host code. Both targets hop now, both guard the task map they were racing, and Kotlin shares one daemon timer instead of starting a thread per debounced callback and never cancelling it.

  **The deep-link listener released by position, not identity** (leak class A, both targets). A router that registered earlier and deallocated later cleared the slot belonging to the router that had replaced it — warm deep links then died silently for the session, and the next link was stashed for a router that might never be constructed.

  One thing was tried and reverted: re-validating the standing path when a global guard is registered. It closes the cold-link hole for global guards, but it makes adding a guard NAVIGATE — so `beforeEach { false }`, the ordinary "block navigation while saving" pattern, would eject the user from the page they are on. The package's own `testBeforeEachBlocksReplace` caught it. A guard is about transitions; applying it retroactively to the current location is a different and worse semantic. So a guard that must cover a cold deep link belongs on the route's `beforeEnter`, which is now said in the public doc rather than left to be discovered.

- [#2778](https://github.com/pyreon/pyreon/pull/2778) [`ff73c97`](https://github.com/pyreon/pyreon/commit/ff73c97c74a8d668acc7b6a8ad74aa2484c77c49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native-source resolve-and-scan toolchain — the monorepo Gap-1 fix, and the keystone for per-package native co-location.

  The scaffold hard-coded the native runtime location into the app build (iOS `project.yml` `packages:` and Android Gradle `srcDir` both pointed at a fixed `../node_modules/@pyreon/native-runtime-*` path). npm/yarn HOISTING and pnpm's symlinked store both break that: in a monorepo the runtime is usually installed at the workspace root, not the app's local `node_modules`, so the fixed path dangles and the build cannot find the runtime sources.

  `@pyreon/native-cli` gains a `wire` command and a resolver:

  - `resolveNativeSources(appDir)` walks the app's declared `@pyreon/*` deps and resolves each one's install location by walking `node_modules` upward — the same algorithm Node's resolver uses, so it is hoisting- and pnpm-symlink-safe.
  - Each package declares its native sources via a `pyreon.native` field in `package.json`, or the zero-config default dirs `native/swift/` and `native/kotlin/`. The four base runtime/router packages now declare the field pointing at their existing `Sources/PyreonRuntime` / `Sources/PyreonRouter` / `src/main/kotlin` layout, so they resolve through the SAME convention as a co-located feature package — no name-based special-casing. This is what makes per-package native co-location possible: a feature package can ship `native/{swift,kotlin}/` and it aggregates into the app build with zero config, and a third-party package opts in by declaring the field.
  - `pyreon-native wire [--app=<dir>] [--android-out=<file>] [--json]` emits the resolved build wiring: the Gradle srcDirs list (base runtime/router + every co-located feature `native/kotlin/`, deduped, absolute), the iOS SwiftPM package paths (resolved absolute), and the co-located Swift target sources grouped by module. A DECLARED-but-missing native dir is surfaced as a broken declaration (exit 2).

  Scaffolded Android apps now resolve their Kotlin source roots through this: `scripts/build-android.sh` runs `pyreon-native wire --android-out=android/app/pyreon-native.srcdirs` after the emit (before Gradle configures), and `build.gradle.kts` prefers that resolved list, falling back to the legacy fixed `node_modules` paths for a flat layout. Existing flat apps are unaffected; monorepo apps now build.

  iOS co-location target wiring (compiling co-located feature `native/swift/` into the runtime target) is a follow-up that pairs with relocating the first feature runtime; the base Swift packages already resolve through `wire` today.

- [#3750](https://github.com/pyreon/pyreon/pull/3750) [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC no longer emits per-file helper declarations that collide when two files share a Swift module or Kotlin package. `PyreonUrlState`, the number-string helper and the permissions environment key/CompositionLocal moved into the runtimes (stubs mirrored, parity-tested); synthesized `__ObjN` structs carry a per-module suffix. A `<PermissionsProvider>` with no readers in its file now compiles, and a bare `usePermissions()` no longer warns per file since the provider is app-wide.

- [#2755](https://github.com/pyreon/pyreon/pull/2755) [`b0761a2`](https://github.com/pyreon/pyreon/commit/b0761a24e1a27e66eb7daed9bb53aeed693bd30b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fixed three README examples that imported symbols which do not exist.

  - **`@pyreon/native-router-swift` / `-kotlin`** taught `import { RouterProvider, RouterView, Link, useNavigate } from '@pyreon/router'`. `Link` has never existed — the export is `RouterLink`. Both blocks also used `createRouter` without importing it.
  - **`@pyreon/server`** taught `import { pyreon } from '@pyreon/vite-plugin'`, which is a **default** export. Every other README in the repo had it right.
  - **`@pyreon/zero-content`** taught `import { registerExamples } from '@pyreon/zero/client'` — it lives in `@pyreon/zero-content`, and the block imported it from both, aliasing the real one to dodge a clash with the import that does not exist.

  None was reachable by an existing gate (native packages are manifest-exempt; none of the blocks was opted into `check-doc-examples`). A new `check-readme-imports` gate now compiles every `@pyreon/*` symbol a package README tells you to import — 603 symbols across 119 packages — and fails on `TS2305`/`TS2724`/`TS2614`.

## 0.51.0

### Minor Changes

- Add inbound deep links — the path an app is opened at, and the paths it is sent while already running. (d85bbf7)

  `useLinking()` was outbound only (`openUrl`), so nothing carried a URL the other way and an app could not be opened at a route. That rules out universal links, app links, notification taps and share targets — the ordinary reasons a URL reaches an app.

  Both routers already accepted an `initialPath`; the only missing piece was a channel from the platform's URL callback to the router. `PyreonDeepLink` is that channel, and the integration is **runtime-only**: `PyreonRouter.init` consumes it through a _default argument_, so no compiler change and no change to emitted code is needed. A host forwards one line (`onOpenURL` on iOS, the launch intent plus `onNewIntent` on Android) and deep links work.

  Both arrival shapes are handled, because they take different paths through the runtime: a **cold** launch (no router exists yet, so the path is held and consumed by the first router constructed) and a **warm** hand-off (a router exists, so the link is delivered straight to it).

  The listener is a single slot rather than a list — deliberately. An append-only listener list on a global is the classic unbounded-growth shape, where every screen that ever built a router leaks a closure and stale routers keep navigating. One slot encodes "the newest live router owns inbound links", which is also the correct semantic.

### Patch Changes

- Make the native stack publishable — it was `private: true` while `pyreon new --native` shipped and advertised it. (6378982)

  A scaffolded multiplatform app declares five `@pyreon/native-*` packages and
  resolves the Swift/Kotlin runtimes **out of `node_modules`** — XcodeGen consumes
  `../node_modules/@pyreon/native-runtime-swift` as a local SPM package, Gradle
  adds `../../node_modules/@pyreon/native-runtime-kotlin/src/main/kotlin` as a
  source set. So npm is not an incidental channel, it is the required one. With
  every package private, `npm install` could never fetch them: the paths did not
  exist and the native build could not run. That is why multiplatform was
  unusable outside a workspace checkout, regardless of compiler capability.

  Two of the six needed real work, not just a manifest flag:

  **`@pyreon/native-cli` shipped a `.ts` bin.** `bin` pointed at `./src/cli.ts`,
  and the scaffolded builds invoke it as `npx pyreon-native build …` — i.e. under
  **node**. Measured: node cannot execute it even on v26's type-stripping path,
  because the source uses extensionless relative imports (`./build`) that bun
  accepts and node's ESM resolver rejects. Now builds to `lib/` and ships a
  hand-written `bin/pyreon-native.js` that calls `main()` **explicitly** rather
  than relying on `cli.ts`'s `import.meta.main` guard — that guard is Bun-only
  (undefined on Node < 24.2) _and_ is dropped by the bundler, the exact
  combination that shipped `pyreon-lint` as a silent no-op in every published
  version.

  **`@pyreon/native-compiler` had no build at all** — its exports pointed straight
  at `src/index.ts`, so publishing would have shipped raw TypeScript to a
  consumer resolving `import`. Now builds to `lib/` with proper types.

  The four runtime/router packages ship SOURCE by design (Swift files for SPM,
  Kotlin for Gradle) and needed only `publishConfig.access` + `sideEffects`;
  tarball contents verified (Package.swift + Sources; 65 `.kt` files).

  Also fixes `--help`, which exited **1** and printed to **stderr**. For a
  published CLI that breaks any script or CI step checking exit codes, and hides
  usage from a plain `| grep`. Now exit 0 on stdout; error paths unchanged.

  Verified end to end: the built bin runs under **both node and bun**, produces
  byte-identical Swift and Kotlin for both targets, and `check-bin-liveness` now
  covers it — the gate caught the new bin as uncovered and failed closed, which is
  what it exists to do. `publish.ts --dry-run` completes with all six included.

  Nothing is published by this change; it only makes publishing possible.
