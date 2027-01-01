# @pyreon/http

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/validation@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0
  - @pyreon/validation@0.63.0

## 0.62.0

### Minor Changes

- [#5798](https://github.com/pyreon/pyreon/pull/5798) [`8f0401b`](https://github.com/pyreon/pyreon/commit/8f0401b2ce3aa2c86f3d97376f95bb36e37cb4bb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - Two queries that send different bodies to one endpoint each keep their own answer. Before, `search.query({ json: { text: 'dogs' } })` could show the answer of `{ text: 'cats' }`. This holds for `json`, `form`, a `multipart` form of texts and a `body` that is a string, in clients that Lathe generates too. On iOS and Android the key is still the method and the URL.
  - On the web, a search whose body reads a signal is sent again when the signal changes. Before, it kept the first answer.
  - The body is in the key as it is, beside `params` and `query`. `endpoint.key.prefix`, and the key of a query without a body, are the same as before.
  - A file, a stream or bytes cannot be compared, so they are not in the key. In development, `.query()` warns and asks for `{ key: (base) => [...base, { file: id }] }`.

  **To change in your app**, only if you use `.query()` or `.key()` with a body:

  - A key goes where the answer goes: into the devtools, a persisted cache and the HTML of a page from the server. Send secrets with a mutation, or give the key yourself: `search.query(args, { key: () => [...search.key.prefix, { text }] })`. Do the same for a very large body.
  - The body has a value that is new each time, such as `Date.now()` or a random id: every request has its own key now, so no stored answer is found, and the data of a page from the server is loaded once more in the browser. Send the value as a header, or give the key yourself as above.
  - You write such a key by hand, or compare it: use `search.key({ json })`. `search.key.prefix` still matches every search.
  - Answers that the browser keeps between visits: those of queries with a body are loaded once more.
  - You use a client that Lathe generated: generate it again.

### Patch Changes

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

- Updated dependencies [[`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe)]:
  - @pyreon/validation@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761)]:
  - @pyreon/native-compiler@0.61.0
  - @pyreon/validation@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.60.1

## 0.60.0

### Minor Changes

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An endpoint imported from another file whose `createHttp` client has `use: [bearer(() => store.token())]` lowers on iOS and Android ([#5162](https://github.com/pyreon/pyreon/issues/5162)). The importing file used to decline every request of that client with a warning, yet its view still read the dropped query (swiftc "cannot find 'list' in scope") and the mutation's handler became empty, while `check` exited 0. The bearer token is now rebuilt where the request is sent, reading the same store. These shapes work:

  - `useSession().store.token()` from a `defineStore` in a third file;
  - the store imported under an alias in the client's file;
  - a screen that also imports the store itself;
  - a client re-exported through a barrel;
  - several `use` entries.

  A `use` entry that still cannot lower in the importing file is named with its reason ([#5283](https://github.com/pyreon/pyreon/issues/5283)): a custom middleware function, a token that reads a binding of the client's file, a store name the importer shadows or imports under an alias.

  **Breaking: `pyreon-native check` now fails (exit non-zero) where it used to warn and exit 0, on emits that could not build.** Each of these is a compile error naming the read, the declaration and every reason, raised only when the native build for that platform reaches it:

  - a declaration that does not lower (any plugin, same file or imported) and that the component still reads;
  - a `mutate`, `upload` or endpoint call that cannot build its request (it used to become a handler that did nothing natively);
  - an app import native code cannot reach (an aliased import, a module the build does not compile, one not found) that the file still reads;
  - a plain (non-`use*`) function that calls a hook such as `useQuery`, or a function a plugin lowers only as a declaration (`rx.filter(…)`), when the emitted code calls it, in its own file or in one that imports it.

  Code the native build does not emit is not refused: a read inside `<Web>`, inside the other platform's escape hatch (`<NativeAndroid>` refuses only the Android compile, `<NativeIOS>` only the iOS one), or in a helper or module closure nothing emitted calls. Such a helper or closure is left out of that platform's build, with a warning. A declined declaration that nothing reads stays a warning. The match is by scope: a closure parameter of the same name is another binding.

  Migration: for each error, either make the construct lower, or stop reading it in the native build. To make it lower, follow the reason listed under the error: use a middleware entry or a URL that lowers, import the declaration under its declared name, or rename a helper that calls a hook to `use*`. To stop reading it, move that read into `<Web>` (or the other platform's escape hatch), or move the component out of the files the native build compiles.

  Plugins can refuse a compile the same way through the new `ParseContext.fail` / `ModuleParseContext.fail`.

  Swift no longer emits a `??` on a non-optional left side after a narrowing. With a required `items`, `data !== undefined && !(data?.items ?? []).some(…)` lowered to `data.map { data in !((data.items ?? []))… }`, which swiftc warns about ("left side of nil coalescing operator '??' has non-optional type"). The dead fallback is now dropped when every link of the chain is declared non-optional, and kept when any link is optional. The same fix removes the warning from the ternary and `guard` forms. Values are unchanged.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. Its fields are read-only: code that wrote to an issue gets a type error (build a new one).

  From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it):

  - `toFieldIssues(issues)` maps Standard Schema issues your own process produced, keeping `code` / `key` / primitive `params`.
  - `fieldIssuesOf(value)` reads the issues of a CARRIER: a value implementing the global `Symbol.for('pyreon.fieldIssues')` protocol (`FIELD_ISSUES`). Nothing else counts; a plain `{ issues }` object is data. The list is checked as a whole and bounded (`MAX_FIELD_ISSUES` 1000, `MAX_ISSUE_PATH_DEPTH` 32, `MAX_ISSUE_PATH_SEGMENT` 256, `MAX_ISSUE_MESSAGE` 2000); one entry out of shape or over a bound rejects the whole list.

  - **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`. The codemod keeps a library's public API: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }` (and is listed by hand, to be renamed on purpose).
  - `@pyreon/http`: new `carryFieldIssues()` (`@pyreon/http/schema`), opt-in and called once: from then on a `ClientError` for a 400 or 422 whose body is `{ issues: [...] }` is a field-issue carrier; 401 / 403 / 404 / 409, any other body and a 5xx are not. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
  - `@pyreon/validate`: a thrown `ValidationError` is not a carrier (a `parseOrThrow` that failed on response data must not land on a form's fields; convert with `toFieldIssues(err.issues)`). `.refine()` / `.serverCheck()` take `publicParams: true`, which lets a server action send that issue's `params` to the client.

  Upgrade: codemod validation-field-issue-names

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: `dispose()`, `by`, `serialize`, `enabled`, `supported`, and one options object

  - An object ends with `dispose()`: `scope.stop()`, `blocker.remove()` and `doc.destroy()` (sync) were three names for it. A router still ends with `destroy()`.
  - The identity of an item is `by`: `itemKey` of `<List>` and `<Iterator>`, `keyFn` of `<TransitionGroup>`.
  - storage: `serializer` and `deserializer` are `serialize` and `deserialize`; a call that still passes one of the former names throws. Command ranker: `cacheSize` is `maxCacheSize`.
  - hooks: `active` of `useFocusTrap` and `useInertOthers` is `enabled`; `isAvailable()` and `available()` of the device hooks are `supported()`.
  - http: `getRequest()` is `getAmbientRequest()`.
  - Settings are one object after the required arguments: `useIdle({ timeoutMs })`, `useWindowResize({ debounceMs })`, `useEventListener(event, handler, { target })`, `useIsActive(path, { exact })`, and `fetch`, `now` and `maxAge` of the functions of @pyreon/auth, which throw `invalid_option` for a function or a number in place of the object.

  The codemod `one-name-per-concept` makes these edits.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a time in milliseconds ends in `Ms`

  `timeout` is `timeoutMs` (http, upload, kinetic, `useClipboard`), `delay` and `maxDelay` are `delayMs` and `maxDelayMs` (retry, reconnect and mock routes of http), `debounce` is `debounceMs` (command palette), `hoverDelay` and `throttleDelay` are `hoverDelayMs` and `throttleMs` (overlays), `interval` is `intervalMs` (kinetic stagger, `useTimeAgo`), `reconnectDelay` and `maxReconnectDelay` are `reconnectDelayMs` and `maxReconnectDelayMs` (`useSSE`, `useSubscription`), `maxBackoffMs` of the sync transport is `maxReconnectDelayMs`, `clearAfter` is `clearAfterMs` (`announce`, `RouteAnnouncer`), and in uploads `maxAge` of the resume store is `maxAgeMs`, `retryAfter` of an `UploadError` is `retryAfterMs` and `file.remaining()` is `file.remainingMs()`. The numbers stay the same.

  `createResumeStore` throws when it gets `maxAge`: under that name the lifetime would not apply.

  A name from a web standard stays: `timeout` of `useGeolocation`, `maxAge` of a cookie, `duration` of an animation.

  The codemod `one-name-per-concept` renames them. By hand: the mock file that `lathe` generates takes `delayMs` instead of `delay`; generate it again and rename the option where you pass it.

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

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One process runs one Pyreon server. A second copy of `@pyreon/runtime-server` does not load on a server, whatever `PYREON_SINGLE_INSTANCE` says, and in production also when both servers are bundled into one file or when one bundle contains the package twice. The variable works as before for every other package, and in development and tests.

  Copies of `@pyreon/http/server` in one process use one request store.

  Upgrade: manual — if one process starts two Pyreon servers, start each in a process of its own, or give them one copy of `@pyreon/runtime-server`, in the bundle or in `node_modules`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The example of `runWithRequest` is an API route that answers with a `Response`.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/native-compiler@0.60.0
  - @pyreon/validation@0.60.0

## 0.59.1

### Patch Changes

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An effect, or a listener of a signal or a store, created while a page renders on the server never runs in another request.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `webVitalsEndpoint` stops reading a body once it passes 4 KiB and answers `413`. It uses the same reader as server actions, so the limit counts bytes and also holds for a body without a `Content-Length`. The answer no longer waits for the rest of the body to be given up.

  `cacheMiddleware` rules and `routeRules` are matched by one wildcard matcher that compares the pattern directly instead of building a regular expression, so matching a path takes time proportional to its length however many wildcards a pattern has. What a cache rule and a route rule match is unchanged.

  In the `revalidate` values a build records, a page with its own static route always has that route's value: `/` next to `[...rest].tsx` used to get the catch-all's. A parameter is a whole path segment, as in the router, so a route such as `[2fa].tsx` gets its value too.

  On the Node adapter, an answer sent before the request body has arrived (a refusal, a body over its limit) no longer blocks the connection. The rest of a body nobody reads is received and dropped, so the client gets the whole answer and its next request on that connection is answered. A client that goes on sending is cut off within about 3 seconds. A body the handler still reads after its answer, such as a `202` with the work in the background, is left to it, also when the connection ends with the answer; such work should start reading before the answer goes out, and has a second to do so unless the answer is an error (status 400 or higher).

  In `@pyreon/http`, `bearer()` and `forwardHeaders()` compare the resolved origin of the request with the resolved origin of the `baseUrl` (or of the inbound request). With a root `baseUrl` such as `/`, that is the page's own origin, in the browser and on the server. For a custom scheme (`app://local`, `capacitor://localhost`, `http+unix://…`) the scheme and host are compared.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A module-level `computed` that reads something of the current request (context, a store, the request, the query cache) has one value per request on the server.

- [#5331](https://github.com/pyreon/pyreon/pull/5331) [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema v1 interfaces (`StandardSchemaV1`, and now also `StandardTypedV1`) are defined in `@pyreon/validation` instead of coming from the third-party `@standard-schema/spec` package. They are types only and structurally identical to the spec, so every schema library that implements Standard Schema (zod, valibot, arktype, Effect Schema, `@pyreon/validate`'s `s`) type-checks against them exactly as before; a type test locks them against the upstream package. `@pyreon/http`, `@pyreon/zero` and `@pyreon/zero-content` import the types from `@pyreon/validation` and no longer depend on `@standard-schema/spec`. `@pyreon/http` now lists `@pyreon/validation` as a regular dependency instead of an optional peer, because its published declarations name the type; its core still imports nothing from it at runtime.
- Updated dependencies [[`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d)]:
  - @pyreon/validation@0.59.1

## 0.59.0

### Patch Changes

- [#5222](https://github.com/pyreon/pyreon/pull/5222) [`b4f1511`](https://github.com/pyreon/pyreon/commit/b4f1511a86bf5856fbe1d542677768b936320c66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error a custom `fetcher` (or any injected `fetch` implementation) throws that the app typed now reaches the caller unchanged, and `retry()` never replays it. `createFetchTransport` used to wrap every rejection as `NetworkError: failed before a response was received`, even a typed error a fetcher threw after reading a 409. Only a transport failure becomes a `NetworkError` and is retried: a `TypeError` whose constructor is exactly `TypeError`, an error named `FetchError` or `NetworkError`, a Node network `code` (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_*`), a `DOMException` named `NetworkError` or `TimeoutError`, a plain `Error` whose message is a platform transport message (case-insensitive: "network connection lost", "fetch failed", "failed to fetch", "load failed", "NetworkError…", "socket hang up", "terminated"), `status: 0`, or a thrown non-object. Every other error, a plain `Error('name_taken')` included, passes through unchanged and is never retried, on every engine. Throw `new NetworkError(cause)` to mark a transport failure yourself.

  `defineFeature` takes four optional settings for APIs that don't follow its conventions exactly: `updateMethod: 'PATCH'`, `mapError(response)` to build the thrown error from the status and parsed body, `unwrapList(body)` for list envelopes such as `{ items: [...] }`, and `keyScope`, a static key or an accessor, which is put in front of every query key the feature builds (the name `@pyreon/http` uses for the same idea). Every write (`useCreate()`, `useUpdate()`, `useDelete()`, a `useForm()` submit) resolves its keys when it starts, so a scope that changes mid-request never has its cache rolled back or invalidated by a write that started in another. Native lowering refuses a feature that sets any of them by name.

  Behaviour change in `retry()`: it replays only transport failures. Any other error a middleware below `retry()` throws (a `ParseError`, a custom error class, a plain `Error('name_taken')`) is no longer replayed. Before, every thrown error without a numeric `status` was retried.

- [#5257](https://github.com/pyreon/pyreon/pull/5257) [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, an `@pyreon/http` endpoint imported from another file now lowers. `useQuery(() => listItems.query())` with `listItems` exported from `./data` used to warn "useQuery options function must return an object literal" and emit no `PyreonQuery`, while the same code in one file lowered.

  - An endpoint or client exported from a `.tsx` or `.ts` module lowers in the file that imports it, through barrel re-exports and renamed imports, for every reader of a request (`useQuery`, `useFetch`, mutations, `useStream`).
  - An endpoint declared on a client imported from another file lowers too, including the three-file layout (client, endpoints, screen).
  - A client whose `bearer` token is read in the declaring file stays web in an importing file, and `check` says why, instead of sending the request without the token.
  - Plugins can read another module's scan through the new `ModuleScan.importedBindings`.
  - Three files that each declare a client by the same name (`users/api.tsx`, `posts/api.tsx`, `tags/api.tsx`, each with `const http = createHttp(...)`) keep three clients: each imported endpoint calls its own base URL with its own middleware.
  - `mutation({ invalidates: [list, one] })` on imported endpoints invalidates the same `GET:` roots as in one file, with or without client middleware, instead of warning that `list` is not a `GET` endpoint.
  - A `response` schema types the decode struct wherever the schema, the type, the endpoint and the call live. In the Lathe layout (types, schema and endpoints in one file, the screen in another) and with the schema or the type in a third file, `price: s.number()` is now `Double` in the one struct the build declares, as in a single file; before, it was an integer with no warning. A schema imported into the endpoint's own file was likewise ignored and is now read.
  - A decode of a type declared in another file now gets the integer-field warning when no schema proves its number fields (before, neither file warned).
  - A request name is read through scope, in one file and across files: inside a component, `const listItems = other` requests `other`'s URL, a local `listItems` that is not an endpoint is not lowered as the module-level one, and a nested callback's parameter named like an endpoint (`(listItems) => listItems()`) is that parameter, not a request.
  - An alias of an endpoint declares nothing natively, like the endpoint itself: `const listItems = other` and `const send = ping` in a component used to emit `let listItems = other`, which did not compile (with no warning). The alias now emits no declaration, and its calls lower, `send()` in a handler included.
  - An endpoint read as a value (`run(other)`, `[other].forEach(...)`, `<Child fetcher={other} />`) is now named with a warning, "the request `other` used as a value", instead of emitting a dangling reference to a declaration that does not exist.
  - Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `RequestSource.identity(name, ctx)` and `ParseContext.requests.identity(name)` return an endpoint's declared method and path parameters (`RequestIdentity`); `ResolvedRequest.response` is a `ResponseSchemaRef`, whose optional `home` names the module that declares the schema.

- [#5234](https://github.com/pyreon/pyreon/pull/5234) [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, `endpoint.mutation({ invalidates: [listX] })` now refreshes its targets when the client has middleware (`createHttp({ use: [bearer(…)] })`). The invalidation used to be dropped with a "does not resolve to a native request" warning, so a list never refetched after the mutation; the same file without `use` worked. An invalidation sends nothing and only needs the target's method and URL, so the client's middleware no longer decides it.

  For native plugin authors: `RequestOptions` gains `identityOnly`. Pass it to `ctx.requests.resolve(…)` when only the request's method and URL are read; the source then neither applies nor refuses for client middleware.

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0)]:
  - @pyreon/native-compiler@0.59.0
  - @pyreon/validation@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/validation@0.58.0

## 0.57.0

### Patch Changes

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, `@pyreon/http`'s `timeout` now covers the whole call, as on the web ([#4978](https://github.com/pyreon/pyreon/issues/4978)): one deadline around the client's whole middleware chain, so every attempt `retry` makes and every backoff wait count against it. When it passes, the attempt in flight is cancelled and the call fails with `PyreonHttpTimeoutError`, which carries the web `TimeoutError`'s name and message. `retry` never replays it. `timeout: false` turns the deadline off.

  - Swift (`PyreonHttpPipeline.run`, which `PyreonHttp.send` / `call` now always go through): a timer task races the chain, and whichever settles first cancels the other, so the timer never outlives the call.
  - Kotlin (`PyreonHttpPipeline.run`, likewise always used by `PyreonHttp.send`): no timer of its own. Each attempt reaches the executor with `timeoutMs` set to the time LEFT (OkHttp's `callTimeout` then cuts the attempt in flight at the deadline), and a backoff wait that would end past the deadline waits only until it.

  **What changes for existing native apps (why minor):**

  - **iOS: every lowered request now has a hard 30-second deadline by default, the web's.** A lowered endpoint call that never sets `timeout` carries the web client's default, 30 000 ms. On iOS that value used to be `URLRequest.timeoutInterval`, Apple's IDLE timeout: an upload or download that kept transferring could run for minutes. It is now the deadline for the whole call, so a transfer that takes longer than 30 seconds fails with `PyreonHttpTimeoutError`, exactly as it does on the web. Give long transfers their own `timeout` (on the call, the endpoint declaration or the client, e.g. `timeout: 300_000`), or `timeout: false` for none. Android is unaffected by this part: OkHttp's `callTimeout` already ended each attempt at the same value.
  - A request that is retried (or waits for a backoff) can now fail sooner than before: it fails when the call's total time reaches `timeout`, where before each attempt had the full `timeout` of its own. The error a timed-out call rejects with is now `PyreonHttpTimeoutError` (Swift: it was `URLError.timedOut`; Kotlin: OkHttp's `InterruptedIOException`, which `PyreonHttpTimeoutError` extends). Kotlin measures the deadline on a monotonic clock (`PyreonHttpPipelineEnv.clock`, `System.nanoTime()`), and an `InterruptedIOException` that arrives before the deadline (a thread interrupt) is rethrown as it is, not reported as the timeout. `@pyreon/http`'s docs and manifest no longer describe the native deadline as per attempt.

- Updated dependencies [[`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07)]:
  - @pyreon/native-compiler@0.57.0
  - @pyreon/validation@0.57.0

## 0.56.0

### Minor Changes

- [#4947](https://github.com/pyreon/pyreon/pull/4947) [`e6b9c0d`](https://github.com/pyreon/pyreon/commit/e6b9c0d5530019184a4e15e2935b65ca4ac1146a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A middleware can now tell a client timeout from a cancellation ([#4936](https://github.com/pyreon/pyreon/issues/4936)). The client's `timeout` aborts the request signal with the request's own `TimeoutError`, the default transport rejects with that same object, and the caller receives it, so a middleware sees `req.signal.reason` and the error as a `TimeoutError` and can map it to the app's own error. A caller's `abort(reason)` keeps `reason` on the signal unchanged and settles as an `AbortError`.

  A timeout on the caller's own signal is now a timeout too: an abort whose reason is named `TimeoutError` (what `AbortSignal.timeout(ms)` produces) settles as a `TimeoutError` with `timeout: undefined` and the reason as `cause`. Through the default transport it used to end as a `NetworkError` (`fetch` rejects with the reason itself, which was read as a network failure). Through a mock route or a custom transport that rejects with an abort-shaped error it ended as an `AbortError`, which consumers are told never to report, so there the platform timeout went silent.

  What changes for existing code:
  - a middleware's `catch` receives a `TimeoutError` (not an `AbortError`) when the request times out, and `req.signal.reason` is that `TimeoutError` instead of a `DOMException` named `AbortError`. A custom middleware that used `isAbortError(e)` to detect "the request's own signal ended it" should also check `e instanceof TimeoutError`;
  - a request ended by the caller's `AbortSignal.timeout()` rejects with a `TimeoutError`, not a `NetworkError` (default transport) or an `AbortError` (mock or custom transport);
  - `TimeoutError.timeout` is typed `number | undefined` (`undefined` for a timeout on the caller's signal), and the constructor takes an optional `{ cause }`.

  The rule every layer follows: decide by the signal, but re-label only the failure the abort itself caused (the signal's reason, or an abort-shaped rejection). An error a middleware mapped the abort to passes through unchanged, and so does a custom transport's own error.
  - `createFetchTransport` classifies a rejection by the signal, not its shape: it never reports an abort as a `NetworkError` (a cancellation with a custom reason used to become one). A custom transport that rejects with its own error while the signal is aborted is passed through unchanged;
  - `retry()` never replays a cancellation or a timeout, reports a timeout that fires during the backoff as the `TimeoutError` (it reported the earlier network error), and rethrows an error a middleware below it mapped the abort to, unchanged;
  - `dedupe()` aborts its shared request with an `AbortError` reason, and a caller whose timeout fired leaves with a `TimeoutError`. A mapper must sit above `dedupe()`: dedupe settles each caller itself, so a mapper below it never sees a caller's timeout or cancellation (documented);
  - a mock route's `delay` rejects like the transport does; an error body cut off by an abort reports the abort, not an unreadable body;
  - a stream's `ctx.signal` aborts with an `AbortError` on `close()` / `break` and with the external signal's own reason when `options.signal` aborts; an `options.signal` that times out ends the stream in `error` with a `TimeoutError` instead of closing it quietly, also when it fires while the consumer is still inside its loop body (the next pull throws);
  - the native `retry` (Swift and Kotlin runtimes) no longer replays a timeout: `URLError.timedOut` on iOS, and on Android any `InterruptedIOException`, which is OkHttp's call deadline and also its connect and read timeouts (`SocketTimeoutException`). A connect or read timeout was retried before. The native deadline still applies per attempt, not to the whole call.

  `@pyreon/upload`:
  - `xhrHttpTransport` classifies an abort the way the fetch transport does: a timeout rejects with its reason, so a middleware above sees a timeout as a timeout; any other reason, the upload queue's own cancel included, rejects with a `DOMException` named `AbortError`, so `isAbortError(e)` holds and a user cancel is never reported as a failure;
  - `toUploadError` maps a `TimeoutError` (from `@pyreon/http` or `AbortSignal.timeout()`) to a retryable `timeout` error, as the `xhrTransport` docs promise; it was a non-retryable `network` error.

### Patch Changes

- [#5032](https://github.com/pyreon/pyreon/pull/5032) [`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency floors raised to the current patch/minor releases so fresh installs pick up upstream fixes: `@codemirror/commands` ^6.11.2, `@codemirror/merge` ^6.13.0, `@codemirror/search` ^6.7.3, `@codemirror/view` ^6.44.2 (code); `@tanstack/query-*` ^5.108.6 (query, http); `@tanstack/store` ^0.11.3 (table); `@tanstack/virtual-core` ^3.19.17 (virtual); `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit` ^3.35.2 (rich-text); `@capsizecss/metrics` ^4.5.0 (zero); `hast-util-to-html` ^9.0.7 and `shiki` ^4.6.1 (zero-content). `create-zero` scaffolds `@tanstack/query-core` ^5.108.6 and `@tanstack/virtual-core` ^3.19.17 to match. No API changes.

- [#4994](https://github.com/pyreon/pyreon/pull/4994) [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native builds now resolve what each file's imports point to across the whole app, through one module index per build that every cross-file pass shares. A project that compiled before still compiles.

  - An imported component receives its `on*` callbacks, spreads, render props and children like a same-file one (Swift arguments in declaration order, its inline prop structs by their own names).
  - An exported `const`, `let` or view helper that another compiled file imports is declared module-visible (Swift `let`, Kotlin `internal val`) and typed in the importer. Every other export stays file-private, so two files exporting a common name (`TITLE`, `styles`, `config`) still build.
  - A store imported from the `.tsx` file that defines it reads that file's singleton, inline or bound, including inside a `bearer(() => …)` token.
  - A type imported from another file is declared once per build. A type from a module the build does not compile (a shared `types.ts`) is declared by the first compiled file that uses that type, so files importing different types of one module each declare their own.
  - Imports through `tsconfig.json` / `jsconfig.json` `paths` and `baseUrl` resolve like relative imports, as TypeScript resolves them (`extends`, and a `references` layout such as Vite's `tsconfig.app.json`).
  - A call of a module function or closure const keeps its call exactly where TypeScript's lexical scope resolves the name to it: a closer signal, computed, const, destructured prop, callback or loop parameter, handler local or `catch` parameter of that name is read instead, and a prop read as `props.fmt` shadows nothing (the function is then called through a file-private alias, since natively the prop is a bare name). A computed named like a helper was emitted as a call of the helper; a Swift `props.fmt + fmt()` did not compile.
  - A `use*` function that does not return JSX is always treated as a hook, never as a component. A hook that no component inlines (in its own file or another compiled file of the build) is named instead of emitted as an uncompilable View.
  - The Android nested-scroller check judges a component imported from another compiled file by the frames it really puts around its children, slots and render props, like a same-file one: a `<For>` passed into an imported wrapper that adds no bound inside a kept `<Scroll>`, a `<For>` row, a conditional or a render-prop callback (the [#4970](https://github.com/pyreon/pyreon/issues/4970) screen with its data component in another file) is named, and one passed into an imported wrapper that caps its height (`maxHeight`) is no longer named. A component from a package or a plugin is judged as before.
  - `pyreon-native check --source=<file or subdirectory>` knows the whole app source tree (`--app-source`, else the package's `src/` or the top-level folder holding the file, such as `app/`) and reports only on what `--source` names.
  - Named instead of emitted as uncompilable code: an import under another name, a namespace import read as `UI.Panel`, a value from a `.ts` module or a file outside the build, an alias that resolves to no file, a hook call that no compiled file declares, and (in `build` and `check`) a name or type that two files declare.
  - `pyreon-native check --typecheck` typechecks the app's whole Swift module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK, falls back to the macOS SDK and says so when the simulator SDK is missing, and reports a compiler timeout as a named result.
  - The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`4904017`](https://github.com/pyreon/pyreon/commit/4904017c99da3d2fc3eabbf4c2f7de40a8820b9d), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59)]:
  - @pyreon/native-compiler@0.56.0
  - @pyreon/validation@0.56.0

## 0.55.0

### Minor Changes

- [#4879](https://github.com/pyreon/pyreon/pull/4879) [`7270be8`](https://github.com/pyreon/pyreon/commit/7270be81c1c2db7bb27c74f4f9c1016eb9fc0382) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `endpoint.query(args, { key })`: `key` receives the endpoint's cache key and returns the one to cache under, for example `(base) => [...base, { tenant }]` when headers or the caller change the result. Start from `base`, so invalidating the endpoint still matches. A loader that prefetches with the same `key` hits the hook's cache. The new type is `EndpointQueryOptions`.

  `EndpointInput` lists `headers` and `cookies`; before, they were call options only. This fixes a type error on an endpoint whose declared input is only typed headers or cookies, such as `api.endpoint<S, V, { headers: { 'x-api-key': string } }>(…)`. That is what `@pyreon/lathe` generates for an operation whose one parameter is a required header, and it used to fail with "has no properties in common with type `EndpointInput`".

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: `_`-prefixed test and internal helpers are no longer exported from the public entries. Each of these packages now has an `./internal` subpath that holds them. `./internal` is not public API and carries no semver promise (see "What counts as public API" on the stability page).

  Moved exports, with their new specifier:

  - `@pyreon/primitives`: `_resetNativeModules` → `@pyreon/primitives/internal`
  - `@pyreon/solid-compat`: `_STORE_SIGNAL_CACHE` → `@pyreon/solid-compat/internal`
  - `@pyreon/vite-plugin`: `_collectImportedNames`, `_compatAliasTable`, `_computeLineStarts`, `_extractBalancedArgs`, `_getCompatTarget`, `_handleSsrRequest`, `_isPyreonWorkspaceFile`, `_isTruthyEnv`, `_isUnaliasedFrameworkImport`, `_maskComments`, `_maskCommentsAndStrings`, `_maskStringsAndComments`, `_offsetToLineCol`, `_reactiveCalleeStarts`, `_requestUrlFromTarget`, `_skipStringLiteral`, `_unaliasedImportWarning` → `@pyreon/vite-plugin/internal`
  - `@pyreon/lint`: `_workerEntry` → `@pyreon/lint/internal` (the parallel driver still finds its worker through the `./lint-worker` export)
  - `@pyreon/store`: `__clearStoreHydrationForTesting` → `@pyreon/store/internal`
  - `@pyreon/store/devtools`: `_notifyChange` → `@pyreon/store/internal`
  - `@pyreon/i18n/devtools`: `_resetDevtools` → `@pyreon/i18n/internal`
  - `@pyreon/state-tree/devtools`: `_resetDevtools` → `@pyreon/state-tree/internal`
  - `@pyreon/command`: `_resetDefaultCommands` → `@pyreon/command/internal`
  - `@pyreon/http/server`: `_resetRequestSource` → `@pyreon/http/internal`
  - `@pyreon/http/json`: `_setSourceTextSupport` → `@pyreon/http/internal`
  - `@pyreon/storage`: `_resetDBCache`, `_resetRegistry`, `_resetStorageListener` → `@pyreon/storage/internal`
  - `@pyreon/document`: `_resetRenderers` → `@pyreon/document/internal`
  - `@pyreon/hotkeys`: `_resetHotkeys` → `@pyreon/hotkeys/internal`
  - `@pyreon/toast`: `_reset`, `_toasts` → `@pyreon/toast/internal`. App code that read `_toasts()` uses the new public `toast.list()` (a reactive, read-only view of the live queue); the codemod does not rewrite `_toasts`, so the type checker points at each use. In tests, use `clearToasts`, `getToasts`, `expectToast` and `findToast` from `@pyreon/testing/toast`.
  - `@pyreon/ambient/testing`: `_fireAll`, `_tickerStats` → `@pyreon/ambient/internal`

  `@pyreon/ambient/testing` stays the supported test kit, and its two documented hooks lose the underscore: `_resetClockState` → `resetClockState` and `_resetLocaleState` → `resetLocaleState`, both still from `@pyreon/ambient/testing`. This is a clean rename with no alias: rename the imports and calls by hand (the codemod does not).

  `@pyreon/testing/toast` now reads the toast store through `@pyreon/toast/internal`; its own API is unchanged. `@pyreon/format` follows the ambient rename internally; its API is unchanged.

  `@pyreon/toast` gains `toast.list()`, a reactive read of the live toast queue (`readonly Readonly<Toast>[]`, oldest first), documented in the README and manifest.

  Upgrade: codemod internal-exports-subpath

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`, `@pyreon/http` and `useFetch` now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web's error. Every lowered `@pyreon/http` endpoint request (`useFetch`, `useQuery`, `useMutation`, an awaited or fired call) runs through the client's `throwHttpErrors` check, a new outermost `PyreonHttpMiddleware` layer (`.throwHttpErrors` / `ThrowHttpErrors`), so `error.message` is `[Pyreon] <METHOD> <url> — HTTP <status>` with the URL redacted, named `ClientError` / `ServerError` / `HttpError`. `useFetch(url)` rejects with `[Pyreon] useFetch <url>: HTTP <status>`; its plain GET now goes through `PyreonHttp` on both targets (it used to read any status as data on iOS). `PyreonHttpMessageError` gains `name`, and `PyreonHttpResponse` gains `httpError(method:url:)`, `fetchError(url:)` and `isNoContent`. An awaited endpoint call or a mutation on a client with `use: [...]` middleware now lowers instead of staying web.
  - An answer without JSON follows the web path by path. On an endpoint `useQuery`, and on `@pyreon/feature`'s `useList` / `useById`, a 204 FAILS the query with TanStack's `<queryHash> data is undefined` (`PyreonQueryDataUndefined`), the hash emitted from the web key. On `useFetch(endpoint(…))` it settles with no data (the harness registers the request through the new `PyreonFetch.runAllowingEmpty`, whose fetcher returns no value for such an answer, so `refetch()` keeps working), and on a `useMutation` over an endpoint it succeeds with none (204 / 205 / 304 / empty body, as `.json()` resolves `undefined`).
  - `useQueryClient()` lowers: `qc.invalidateQueries({ queryKey, exact })`, the filterless `invalidateQueries()`, and `useMutation({ invalidates: [...] })` invalidate through `PyreonQueryCache` (new `invalidateQueries(_:exact:)` and `invalidateAllQueries()`) with the web's prefix semantics over the colon-joined native key: `exact: false` matches the key or a key continuing it with `:`, while the one-argument `invalidateQueries(root)` keeps its URL-root rule for endpoint invalidation. A key part the join cannot hold, another filter, and every other client method are refused by name; so is the wait for the refetches that an awaited or returned invalidation has on the web.
  - `q.error()?.message` on a `useQuery` now lowers to the error's message on both targets.

### Patch Changes

- [#4844](https://github.com/pyreon/pyreon/pull/4844) [`0ce0db7`](https://github.com/pyreon/pyreon/commit/0ce0db79430645ce8ab7f5a7422e924dc9bdd787) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `:name` placeholders are read in the path only ([#4816](https://github.com/pyreon/pyreon/issues/4816)). The substitution scanned the whole string, so a request whose literal query string or fragment held a colon followed by a letter threw before it was sent (`api.get('/search?tag=a:b')`, `/search#x:y`: "needs the parameter "b""). Everything from the first `?` or `#` is now sent as written, on every target: `applyPathParams`, the type-level `PathParamNames` (which no longer asks for `params: { b }` on such an endpoint) and the native lowering for Swift and Kotlin all cut at the same point. The `\:` escape still reads as a literal colon after the cut, so a path built with every colon escaped produces the same URL as before.

  Also fixed: a `query` option combined with a `#fragment` written in the path template was appended AFTER the fragment (`/doc#x?a=1`), so the query was part of the fragment and never reached the server. URLs are now built as path + query + fragment (`/doc?a=1#x`, `/doc?v=2&a=1#x`) on the web and in the Swift / Kotlin URLs the native lowering emits; a `?` inside the fragment is no longer mistaken for an existing query.

  The authority is never read for placeholders either: `http://[2001:db8::1]/x`, `http://[fe80::abcd]/x/:id` and `https://user:secret@host/x` no longer throw "needs the parameter" (the runtime, `PathParamNames` and the native lowering cut after `scheme://authority`; the cut points are exported as `pathPartStart` / `pathPartEnd`). In development, a `:name` in the query or fragment whose name was also passed in `params` warns, since that value is not substituted. The native lowering now joins `createHttp({ baseUrl })` and the endpoint path exactly like the web's `joinUrl` (one `/` between them, an absolute endpoint URL ignores the base) instead of concatenating them (`…/v1/` + `/users` was `…/v1//users`; `…/v1` + `users` was `…/v1users`).

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/http`'s `timeout` lowers to iOS and Android. An endpoint request carries the deadline the web gives it (the call's `timeout`, else the endpoint declaration's, else the client's, else the 30 s default; `false` for none), and a request that runs past it ends in the error state. Before, `timeout` was named and ignored, so native requests waited for the platform default.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/native-compiler@0.55.0
  - @pyreon/validation@0.55.0

## 0.54.0

### Minor Changes

- [#4065](https://github.com/pyreon/pyreon/pull/4065) [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createHttp({ use: [...] })` middleware now crosses to iOS and Android.

  Until now the client's `use` array was never read by the native compiler, so an endpoint call on a `use: [bearer(...)]` client lowered to a native request with no `Authorization` header, and a `retry()` client to one that never retried — on both targets, with no warning.

  A literal `use` array now lowers when its entries are statically readable: `bearer(() => useSession().store.token(), { crossOrigin })`, `retry({ limit, methods, statuses, network, respectRetryAfter, maxDelay })` and `logger({ production })` become a `PyreonHttpMiddleware` list that the `useFetch` and `useQuery` harnesses pass to `PyreonHttp.send(…, middleware:)`. Both runtimes apply it as an onion with the web's semantics — array order, the same full-jitter backoff and `Retry-After` handling, the same header replacement and `baseUrl` origin boundary — and a differential test runs the web middleware and both native runtimes on 28 shared scenarios. `forwardHeaders` lowers to nothing, as it does in a browser.

  Anything that cannot lower — `refresh`, `dedupe`, a custom middleware function, a `backoff` or `log` callback, a non-literal option, a token that reads a file-scope `signal()` — now keeps every call on that client on the web, with a warning naming the entry, instead of producing a request the web would never send. `useStream` refuses a client with middleware by name.

  On Android, `logger()` cannot see the app's `BuildConfig`; set `PyreonHttpPipelineEnv.debugBuild = BuildConfig.DEBUG` at startup to silence it in release builds.

- [#4061](https://github.com/pyreon/pyreon/pull/4061) [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native apps can upload picked images and files ([#3979](https://github.com/pyreon/pyreon/issues/3979)).

  - New `fileFromUri(uri, { name, type })` in `@pyreon/hooks` turns the URI a picker or the camera returned into a file a request can send. On the web it returns the picker's own `File`, with its real name and type, or reads the URI through `fetch`. On iOS and Android it becomes a `PyreonUploadFile`. Android reads `content://` URIs through the app's `ContentResolver`. The file is streamed from disk when the request is sent, so a large video is never held in memory.
  - An endpoint call's `multipart` body lowers to the new `PyreonMultipartBody`. Parts keep source order. A struct value is sent as a `JSON.stringify` text part, and an array sends one part per element. Names, filenames and text values are normalized and escaped the way `FormData` does it. An executed test checks the runtime writer byte for byte against the web's `FormData` on both targets.
  - `body: file` sends the file's bytes as the whole body, typed by the file. A string `body` is a text body.
  - A `form` body is encoded by the web's own `encodeForm` at compile time when every value is a literal. When a value is only known at runtime, `PyreonURL.query` encodes it when the request is sent.
  - A `data:` URI is decoded the way `fetch` decodes it: percent escapes become raw bytes, `;base64` matches in any case, and a URI with no type defaults to `text/plain;charset=US-ASCII`.
  - Named warnings: an unawaited `fileFromUri`, two body encodings in one call, a runtime array of objects in `multipart`, and a nested object in `form`.
  - `useImagePicker().pick()`, `useFilePicker().pick()` and `useCamera().capture()` are now typed as `String?` natively. `if (uri === null) return` therefore narrows the URI for the code after it on iOS. Before, every later read was an optional and failed to compile.
  - Fixed: an early `return` inside an event handler did not compile on Android. Kotlin forbids a bare `return` in a lambda. An async handler now emits `return@launch`, and a plain handler is labelled.
  - Fixed: on iOS, a value of a type declared at file scope, such as `interface Meta { … }`, was not recognized as a struct inside a request. iOS and Android could therefore encode the same field differently.

- [#4061](https://github.com/pyreon/pyreon/pull/4061) [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native requests can now carry what the user entered ([#3978](https://github.com/pyreon/pyreon/issues/3978)).

  - `useMutation` lowers on iOS and Android. `useMutation<T>(endpoint.mutation())` and `useMutation({ mutationFn: (vars) => endpoint({ json: vars }) })` become a `PyreonMutation` container with `mutate`, `mutateAsync`, `reset` and `data` / `error` / `status` / `isPending` / `isSuccess` / `isError` / `isIdle`. Each request is built where `mutate` is called, so it carries the values of that moment. The latest call owns the state, and `onSuccess` / `onError` / `onSettled` run in TanStack Query's order at both layers. When the view goes away nothing is written and no callback runs; the request itself is not aborted. `invalidates`, `onMutate` and `retry` produce a named warning.
  - An endpoint awaited in an `async` event handler (`await signIn({ json: { email: email() } })`) lowers to the new `PyreonHttp.call`. A non-2xx rejects and ends the handler there; the failure is reported to the log instead of crashing the app on Android. A call that is not awaited is sent fire-and-forget. Reading the awaited value has no decode type natively and gets a warning pointing at `useMutation<T>`.
  - Endpoint calls accept runtime values: a `json` body (serialized byte for byte like the web's `JSON.stringify`), header values, and query values. Query values are serialized at request time by the new `PyreonURL.query`, which matches the web's `buildQuery`.
  - `useFetch` and a `useQuery` `fetch` accept a runtime `body` (`JSON.stringify(draft)`).
  - Per-call headers now merge over an endpoint's declared headers, as the web does. Before, they replaced them. A number or boolean header value is sent as its string, and a `null` one removes the header.
  - A string body sent without a content type now gets `text/plain;charset=UTF-8`, the Fetch standard default. Before, iOS, Android and the web each sent something different.

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema type is now defined once: `StandardSchemaV1` from the official, types-only `@standard-schema/spec` package (zero runtime code), which `@pyreon/validation` and `@pyreon/http` now depend on. `@pyreon/validation` and `@pyreon/validate` re-export it; the issue and result shapes are its namespace members, `StandardSchemaV1.Issue` and `StandardSchemaV1.Result<T>`.

  Removed: `StandardSchemaShape`, `StandardSchemaLike`, `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validation`; `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validate` (including its `/mini` and `/v1` entries); `StandardSchemaShape` from `@pyreon/http`. `isStandardSchema` now narrows to `StandardSchemaV1`, and `standardSchemaToValidator` / `wrapStandardSchema` take it. `useForm({ schema })` and `@pyreon/http`'s `Validator<T>` accept `StandardSchemaV1<unknown, T>`, so a hand-written schema object must declare `version: 1` and `vendor` (zod, valibot, arktype and `@pyreon/validate`'s `s` already do). `ParseResult<T>` from `@pyreon/validate` is built from the spec result types and still reads `result.value` as `T | undefined` without narrowing.

  Migration: import `StandardSchemaV1` (from `@pyreon/validation`, `@pyreon/validate` or `@standard-schema/spec`) instead of `StandardSchemaShape` / `StandardSchemaLike`, and write `StandardSchemaV1.Issue` / `StandardSchemaV1.Result<T>` instead of `StandardSchemaIssue` / `StandardSchemaResult`.

### Patch Changes

- [#3916](https://github.com/pyreon/pyreon/pull/3916) [`84d95f8`](https://github.com/pyreon/pyreon/commit/84d95f86cd0239bb77ce96c2108e05bcbf02c4b6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A request with a timeout or a caller `signal` no longer registers and removes an `abort` event listener for each body read. The client watches its own abort link with a plain callback instead, since every abort of that signal goes through the client (the timer or the forwarded caller abort). This saves ~190 ns per read: the `GET with 5s timeout` benchmark row went from 1.72–1.94 µs to 1.57–1.58 µs, which ties ofetch where it was 1.1–1.2× ahead.

- [#4120](https://github.com/pyreon/pyreon/pull/4120) [`6fb55c8`](https://github.com/pyreon/pyreon/commit/6fb55c8db6efa0882ca1cb5ab5959ac409c0ac71) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createHttp()` and `extend()` are ~20% faster: the header-source list is copied with `slice()` instead of spreading a fallback empty array.

- [#3909](https://github.com/pyreon/pyreon/pull/3909) [`d8cacf8`](https://github.com/pyreon/pyreon/commit/d8cacf879dd4a61fe0cd4f46141e6d511a6b27cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Creating a client without `use` or `meta` no longer allocates an empty middleware array and meta object for it; those are shared, read-only values. `createHttp({ baseUrl, headers })` measured ~153 → ~118 ns, level with ofetch.

- [#4207](https://github.com/pyreon/pyreon/pull/4207) [`606d713`](https://github.com/pyreon/pyreon/commit/606d713f5265a250b078fb7481fec9c6262cca40) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A path parameter whose value is exactly `.` or `..` is now encoded as `%252E` / `%252E%252E`. `encodeURIComponent` left it intact and the URL parser (fetch, OkHttp) resolves it — and `%2E` — as a dot segment, so the request, credentials included, reached a different endpoint. Applied identically by `@pyreon/http` (new export `encodePathParam`, used by `applyPathParams` and the native compile-time literal path), the iOS/Android `PyreonURL.encodePathParam`, and lathe's generated client runtime. Every other value is unchanged.

- [#4206](https://github.com/pyreon/pyreon/pull/4206) [`da471a3`](https://github.com/pyreon/pyreon/commit/da471a3fa017f6f3864a6b0a6ddb28c21c7e52d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Less per-request work: the body-kind check counts booleans instead of building and filtering an array on every request, and the path-placeholder RegExp is one shared instance instead of a new one per call.

- [#4110](https://github.com/pyreon/pyreon/pull/4110) [`52c9d4b`](https://github.com/pyreon/pyreon/commit/52c9d4bcde30760e12790f24c934083efcc575a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs only: the `retry` middleware's default backoff is EQUAL jitter (a delay drawn uniformly from half to all of the exponential step), not "full jitter" as the comments, manifest and docs said. The algorithm is unchanged.

- [#4226](https://github.com/pyreon/pyreon/pull/4226) [`8182134`](https://github.com/pyreon/pyreon/commit/81821344259518cbb058e305dd871dab94497b17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A body read on a response that the platform `fetch` returned for a signalled request no longer races a separate promise against the abort signal. `fetch` already ties that body to the same signal, so an abort or timeout errors the read by itself, and the error is still reported as `TimeoutError` / `AbortError`. Every request on the default client carries the 30 s timeout signal, so this is the default path. A body that is not wired that way (a dedupe clone, a mock or a custom transport) keeps the race.

- [#4009](https://github.com/pyreon/pyreon/pull/4009) [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation only, corrected from the docs accuracy audit. These texts feed `llms.txt`, the MCP reference and the generated docs:

  - `@pyreon/validation`: the native-tier note spelled the ArkType adapter `arkTypeSchema`; the export is `arktypeSchema`.
  - `@pyreon/http`: the native note said `useQuery` over an endpoint lowers with literal params only. A runtime path param now lowers too, encoded at request time and keying the cache; only `useFetch` needs literal params.
  - `@pyreon/feature`: the `schema` doc comment said a runtime schema must have `safeParseAsync`. Any Standard Schema validator (Zod, Valibot, ArkType) is detected through `~standard`.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a `Record` lists its keys in the web's own-property order, and a decoded JSON object keeps the web's rule for a repeated key.

  - `Object.keys(record)`, `Object.values(record)` and `JSON.stringify(record)` list array-index keys (`"0"`, `"7"`, `"42"`) first in ascending order, then the other keys in insertion order. This now holds on iOS and Android for a literal, an assignment or a decode. A `Map` keeps plain insertion order.
  - On iOS, a repeated key in decoded JSON keeps its last value at its first position, as `JSON.parse` does. Before, iOS kept the first value. This applies to records and to struct fields.
  - On iOS, `useStream` payloads and `@PyreonAppStorage` / `PyreonStorage` values now decode in document order instead of hash order. Storage now writes the web's `JSON.stringify` bytes.
  - On Swift, `const r: Record<…> = {}; r[k] = v` now compiles. The local is declared `var`.

- [#3973](https://github.com/pyreon/pyreon/pull/3973) [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native output that failed to compile with no warning now warns. A documented-example sweep (`scripts/native-example-sweep.ts`: every package's `api[].example` through the real compiler, then swiftc and kotlinc) found 134 such cases; this takes the count that names a Pyreon export to 4, all of them documentation fragments or Kotlin-specific. The "has NO native lowering" check is now decided per export instead of per module, so a module with a hand-kept `unsupported` list (`@pyreon/reactivity`, `@pyreon/core`) no longer lets `isClient`, `getCurrentScope`, `createRef<T>()` and similar through; it also covers generic calls, bare references, and a Pyreon type used as an annotation (`(s: TransitionStage) => …`). `@pyreon/http` names an imperative call on a `createHttp` client (`api.get(…)`) with the endpoint → `useFetch` alternative, and a `createHttp` declared inside a component body.

  The native compile-validation cache no longer stores a killed compiler as a real rejection (`kotlinc`'s wrapper script exits 137 when its JVM is OOM-killed; the swiftc driver exits 1 with `compile command failed due to signal N`), and evicts such entries already stored, so one loaded run can no longer turn a passing compile into a permanent red test.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4286](https://github.com/pyreon/pyreon/pull/4286) [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The node, bun and deno runners read `ORIGIN` (e.g. `https://example.com`) and use it as the origin of every request, so the client's `Host` header no longer decides where server-side code that resolves against the request origin (a relative SSR fetch under `runWithRequest`, `new URL('/api', ctx.url)`, the action origin check) sends its requests. An invalid `ORIGIN` stops the server at startup. The bun and deno runners answer a `Host` they cannot build a URL from with 400 instead of 500. Without `ORIGIN` the behaviour is unchanged; the deployment guide and the `@pyreon/http` SSR docs now say to set it.
- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/validation@0.54.0

## 0.53.0

### Minor Changes

- [#3844](https://github.com/pyreon/pyreon/pull/3844) [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/http` and `@pyreon/query` native lowering moves out of `@pyreon/native-compiler` into the packages themselves (`@pyreon/http/native-plugin`, `@pyreon/query/native-plugin`). The compiler no longer names `@pyreon/http` anywhere in its source (the boundary count goes 5 → 0; hook-name literals 142 → 136). `@pyreon/http` owns the endpoint DSL's compile-time half (the `createHttp` / `.endpoint()` scan, request resolution, the "metadata emits nothing" skip); `@pyreon/query` owns `useQuery`, `useStream`, `new QueryClient()` and `<QueryClientProvider>`, their harnesses, typing and compile-gate stubs. Emitted Swift and Kotlin are byte-identical for every golden entry (920; 192 are http / query / validate fixtures recorded from the parent compiler before the code moved; none updated).

  `@pyreon/native-compiler` gains the file-level seams a library with shared facts needs, each library-agnostic and exported through `@pyreon/native-compiler/plugin-api`: `CompilerPlugin.scanModule` (a per-file pre-pass with plugin-owned `fileState`, a `skipTopLevel` predicate for metadata-only declarations and `lowered(module, name)` for imports consumed by lowering), `requestSources` (a call of a plugin-recorded binding resolved to a concrete request, read by the core's `useFetch` and by other plugins through `ParseContext.requests` — no package edge between the plugins), `destructureCalls`, and a `null` recognizer verdict (claim a call without declaring anything, so it never falls to the generic value-const emit). `ParseContext` gains `requests`, `recordDecode`, `staticString`, `statements`, `typeArgOf` and `fileState`; `CallSite.construct` lets a recognizer claim `new Name(…)`; `DeclEmitter` gains `typing.callRead` and `asyncState` (what `<Suspense>` / `<ErrorBoundary>` read), `DeclLifecycle` gains `tailOrder` (the fetch → query → stream modifier grouping), and `EmitContext` gains `statements`. The pure AST readers the parser used (`topLevelDeclarators`, `readObjectProp`, `propName`, `staticPropKey`, `hasDynamicKey`, `literalScalar`, `readJsonLiteral`, …) are now exported for plugins. The `query`, `stream` and `query-client` declaration kinds are gone from `DeclIR` (they are `ext` declarations owned by the query plugin).

  Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers `@pyreon/query` or the `@pyreon/http` endpoint DSL (load `@pyreon/query/native-plugin` / `@pyreon/http/native-plugin` yourself; `pyreon-native` discovers them from the app's dependencies and `--no-plugins` turns them off); `<QueryClientProvider>` is claimed through the import guard (it must come from `@pyreon/query`) instead of by tag name alone. `@pyreon/lathe`'s native verifier loads the project's own `@pyreon/http` / `@pyreon/query` plugins before compiling generated output.

### Patch Changes

- [#3868](https://github.com/pyreon/pyreon/pull/3868) [`199f2e5`](https://github.com/pyreon/pyreon/commit/199f2e59125a310c60ae289c2e1b6baf5343489a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep concurrent requests with different headers or credentials modes isolated during deduplication, and bypass default sharing for request bodies. Add the fetch half-duplex option for ReadableStream uploads on Node and supporting browsers.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/validation@0.53.0

## 0.52.0

### Minor Changes

- [#3647](https://github.com/pyreon/pyreon/pull/3647) [`d2abd90`](https://github.com/pyreon/pyreon/commit/d2abd907e169567321e8033039d8a3467593beb9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security and cancellation hardening.

  - **`dedupe()` no longer shares a response across users.** The default key now includes the `authorization` and `cookie` headers, so two concurrent requests to the same URL with different credentials (the SSR `forwardHeaders` / per-request `bearer` shape) each get their own response. When credentials are attached by middleware placed _after_ `dedupe()`, a joiner detects it and issues its own request instead of taking the leader's (with a one-time dev warning to reorder). A custom `key` takes over this responsibility.
  - **`dedupe()`: one caller aborting no longer cancels everyone.** The shared request runs on its own controller; each caller races its own signal, and the shared request is aborted only once every caller has left.
  - **Abort and timeout now cover the body read.** `.json()` / `.text()` / `.blob()` / `.arrayBuffer()` / `.formData()` / `.void()` keep the request's abort link alive until the body is consumed, so aborting during `.json()` rejects with `AbortError` and cancels the transfer, and a slow body surfaces as `TimeoutError`. Behaviour change: the default 30s `timeout` now bounds the whole request including the body, not just the headers.
  - **`retry()` / `refresh()` release discarded responses.** The body of a response being replayed (503, 401) is cancelled first, instead of holding its connection until GC (undici pool exhaustion under a burst of retries).
  - **`retry()` / `refresh()` never replay a `ReadableStream` request body.** A one-shot body cannot be sent twice; the original response is returned instead of an unrelated "body already used" error. Behaviour change for requests with stream bodies.
  - **`refresh()` works whichever side of `bearer()` it sits on.** With `use: [bearer(), refresh()]` the re-issued request now carries the refreshed token.
  - **`bearer()` keeps the token on the `baseUrl` origin.** A path that is itself an absolute URL on another origin no longer receives `Authorization`. Opt back in with `bearer(token, { crossOrigin: true })`. No change when the client has no `baseUrl`. Behaviour change. `HttpRequest` gains an optional `baseUrl` field.
  - **Error messages no longer include the query string**, fragment or userinfo of the URL (`HttpError`, `TimeoutError`, `AbortError`, `NetworkError`, `ParseError`, `ResponseValidationError`, the `validate: 'warn'` warning and `logger()` lines). The full URL remains on `error.request.url`.

- [#3680](https://github.com/pyreon/pyreon/pull/3680) [`f74c37c`](https://github.com/pyreon/pyreon/commit/f74c37cac8b162012b6bcb8494eef3bd5c3be85b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Request bodies beyond JSON. `form` sends `application/x-www-form-urlencoded` (per-field OpenAPI `style`/`explode` via `formEncoding`, including `deepObject` brackets — what Stripe and Twilio require), `multipart` sends `FormData` (a `Blob`/`File` becomes a file part), `body` is now accepted by endpoints, and `cookies` writes a `Cookie` header (server-side/native). `json`, `form`, `multipart` and `body` are mutually exclusive and passing two throws. A header record may carry numbers, booleans and `undefined` (omitted, instead of the literal text `"undefined"`). An endpoint's declared `headers` now MERGE with per-call `headers` instead of being replaced by them, and `formEncoding` can be declared on the endpoint. `encodeForm`, `encodeMultipart` and `encodeCookies` are exported.

- [#3689](https://github.com/pyreon/pyreon/pull/3689) [`2a85027`](https://github.com/pyreon/pyreon/commit/2a85027c190335e782bd581b5856ae2ef783207d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Typed error bodies. An `HttpError` now carries its decoded `body` (read from a clone, so `response.raw` stays readable), and an endpoint or request can declare `errors` schemas keyed by status, range (`'4XX'`) or `default`. The thrown error's body is validated against the most specific match under the client's `validate` mode and `matched` names the key it passed; a body that fails its schema stays the same HTTP failure with `matched` undefined. New types `HttpErrorOf<E>`, `EndpointError<EP>`, `RequestFailure` and `ErrorSchemas`; `Endpoint` gains an optional fourth type parameter and an `errors` property.

  Reading that error body is covered by the request's abort signal and `timeout`: a caller abort or timeout during the read surfaces as `AbortError` / `TimeoutError`, and the `validate: 'warn'` mismatch warning names the request without its query string.

- [#3735](https://github.com/pyreon/pyreon/pull/3735) [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An int64 id can be passed back as a parameter without converting it. `@pyreon/http` accepts a `bigint` for a path, query (scalar, array or object), header and cookie parameter and writes its exact decimal digits. A query key holding one now hashes: `endpoint.key()` / `endpoint.query()` / `toQueryOptions` store its digits, because `JSON.stringify` (and so `@pyreon/query`'s key hash) throws on a bigint, which used to make the whole query fail before it fetched.

  Under `int64: 'bigint'`, `@pyreon/lathe` types every int64 path / query / header / cookie parameter `bigint | number` (it was `string | number` for a path parameter and `string` for the rest). This covers the `pyreon`, `fetch`, `axios` and `ky` clients. The `fetch` / `axios` / `ky` runtimes widen their parameter types the same way and emit the same key normalisation. In default mode the output is unchanged.

  The `@pyreon/http` browser suite can now run in WebKit and Firefox as well as Chromium (`test:browser:engines`), and it compares every lossless-JSON layer an engine supports against the others.

- [#3684](https://github.com/pyreon/pyreon/pull/3684) [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/lathe`: a public plugin API and author control over the output.

  - `definePlugin({ name, requires?, setup?, transformDocument?, emit? })` — third-party emitters and IR transforms, listed in `plugins` beside the built-in names. Hook failures name the plugin and the hook; the document a hook receives is frozen (return a modified copy; a copy with dangling model references is refused); each hook runs twice and must agree with itself, so a plugin cannot break byte-identical regeneration; plugin files are listed in `lathe-manifest.json` (pruned when dropped), compared by `lathe check`, passed to `format`, and refused on a path collision. The IR types, the `SourceFile` writer and the identifier helpers are exported for plugin authors.
  - `filters` — generate a subset: `include` / `exclude` matchers by tag (every tag), path glob, operationId glob (spec id or generated name) and method. Unreached models and their notes are dropped (`models: 'all'` keeps them). A matcher that selects nothing is an error with a suggestion.
  - `patches` — RFC 6902 `add` / `replace` / `remove` at RFC 6901 pointers, applied before the spec is read. A patch whose target moved fails the run.
  - `operations` — per operation, keyed by endpoint name or spec `operationId`: `hook` (a name, or `false` for no hook, preview or native component), `responseValidation`, and `pagination` (the same entry the top-level `pagination` takes).
  - `naming` — `operation` / `model` / `file` / `hook` functions receiving Lathe's own choice as `default`; results are validated and collision-checked (file names case-insensitively). `hook` may return `false`.
  - `format` — `(code, path) => string | Promise<string>`, applied before a file is written and before `lathe check` (and the Vite plugin's `checkOnBuild`) compares. `formatFiles` is exported for programmatic use.
  - New note code `plugin` (severity `loss`) for losses a plugin reports through `ctx.note`.

  Behaviour changes: `runPass` from `@pyreon/lathe/vite` is now async (it may run an async formatter). With the `queries` plugin on, generated hook names are now checked for collisions (with each other, with endpoint names and with `@pyreon/query`'s exports) and a collision is an error naming both sides — previously it produced a module that did not compile.

  `@pyreon/http`: a per-request `validate` option and a per-endpoint `validate` in `api.endpoint(spec, { validate })` override the client's response-validation mode (static or accessor) for that request or endpoint.

  `@pyreon/config`: `LatheSection` gains `operations`, `filters`, `patches`, `naming` and `format`, and `plugins` accepts `definePlugin` plugins (`LathePluginObject`), kept in parity with `@pyreon/lathe` by its compile-time test.

- [#3710](https://github.com/pyreon/pyreon/pull/3710) [`592c07b`](https://github.com/pyreon/pyreon/commit/592c07b848cb92cb1c0e5222b706f3c80c7c23ff) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lathe reads the spec constructs it used to leave behind. An `examples` entry that is a `$ref` (to `components.examples`, or to another file) is resolved before it becomes the `@example` and the preview argument; the bundler now treats an `examples` map as structure and only an example's `value` as data. A path item written as a `$ref` (3.1 `components.pathItems`, or shared between paths, webhooks and callbacks) is followed, with local fields winning. A `default` response with no 2xx beside it is carried through as the typed error body as well as the success type. A JSON spec's duplicate keys are reported (`duplicate-key`) with a pointer to each; `JSON.parse` still keeps the last, as every JSON reader does. A `trace` operation is reported (`unsupported-method`) rather than dropped silently: the Fetch standard forbids the method. Swagger 2: per-operation `schemes` that exclude the client's scheme become that operation's own servers on the document's host, and a query or form `collectionFormat: tsv` is carried as a new `tabDelimited` style.

  `@pyreon/http`: `QueryStyle` and `FormFieldEncoding` accept `tabDelimited`, which joins an array with a tab (Swagger 2's `collectionFormat: tsv`).

- [#3688](https://github.com/pyreon/pyreon/pull/3688) [`c41314d`](https://github.com/pyreon/pyreon/commit/c41314da54f7217a4a63cd0d6ec07583fd431001) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streams, contract diffs and MCP for generated API clients.

  - `@pyreon/http/stream` — Server-Sent Events and NDJSON over any transport: `openEventStream` / `openNdjsonStream` (typed, validated events; `Last-Event-ID` reconnection with backoff; cancellation that closes the socket; POST bodies and auth headers, which `EventSource` cannot send), the bare `readEventStream` / `readNdjson` parsers, and `streamHeaders`.
  - `@pyreon/query` — `useStream(source, options)`: any async-iterable stream as signals (`events` / `latest` / `status` / `error`, `abort` / `restart`), re-opened when a tracked input changes, aborted on unmount.
  - `@pyreon/lathe` — operations that stream (`text/event-stream`, NDJSON, or the new `streams` config) generate `<op>Stream` and `use<Op>Stream` for every client; `lathe diff <before> <after>` renders the client-contract diff of two specs, surfaces or git revisions as text, a Markdown PR comment, GitHub annotations or JSON, naming the generated symbols each change reaches; the new `mcp` plugin emits every operation as an MCP tool definition. `api-surface.json` now records each operation's stream, module, summary and generated symbols (non-diffed metadata). Fixes: `application/stream+json` was parsed as one JSON document; axios `responseType: 'stream'` returned a Node `Readable` (now uses axios's fetch adapter); the axios client emitted an unused `devResponse` (TS6133 under `noUnusedLocals`); a stream-only operation no longer gets a `useQuery` over a one-shot body.
  - `@pyreon/mcp` — `get_api_client`, `get_api_operation` and `explain_api_diff` serve the project's generated API client to assistants.
  - `@pyreon/config` — `lathe.streams` and the `mcp` plugin name.
  - Stream mocks: a generated mock for a streaming operation answers with a real SSE / NDJSON body (three fixture events with ids; an SSE mock resumes after `Last-Event-ID`), and an operation offering JSON and a stream is mocked by `Accept`. `@pyreon/http/mock` routes gain `accept` and a computed `body: (call) => string`.

- [#3719](https://github.com/pyreon/pyreon/pull/3719) [`cf780e1`](https://github.com/pyreon/pyreon/commit/cf780e15f31bc55119be29482a0adf706cae6c54) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `webhooks.ts` now carries the receiving side as well as types and schemas.

  - `validateWebhook(name, body)` runs a payload's schema on its own.
  - `webhookHandler(handlers, { verify, event })` is framework-agnostic: a `Request` or `{ request }` in, a `Response` out, so a zero API route can use it as-is. It verifies over the exact bytes received, parses the body by its declared media type, picks the event, checks the method, validates, and dispatches. It answers `401`, `400`, `404`, `405` (with `Allow`), `422` (with the issues) or `204`. Signature checking is a pluggable `verify` hook; no vendor scheme is guessed.
  - `callbackUrl(name, ctx)` / `expandCallbackUrl` / `evaluateRuntimeExpression` implement the full OpenAPI runtime-expression grammar for callback URLs: `$url`, `$method`, `$statusCode`, and `$request.` / `$response.` with `header.`, `query.`, `path.` and `body#/pointer`.

  Stream mocks can simulate a lost connection. `mockOperation(id, { dropAfter: n })` delivers `n` events per connection and then errors the body, so a GET SSE stream's reconnect and `Last-Event-ID` resume run against the mocks. The generated adapters' dev transport accepts a streamed body.

  `@pyreon/http`: a `MockRoute` `body` may be a `ReadableStream`, or a function that returns one. The stream is delivered as it is read and may error mid-body.

- [#3684](https://github.com/pyreon/pyreon/pull/3684) [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Endpoint paths: `\:` now writes a LITERAL colon, for paths such as Google-style custom verbs (`'POST /v1/:name\\:cancel'`). Without it an unescaped `:cancel` read as a second parameter the caller could never supply. The type-level `PathParamNames` now mirrors the runtime matcher exactly: it honours the escape, stops a parameter name at the first non-identifier character (`/f/:name.json`, `/f/:a-:b`), and finds parameters that do not start their segment (`/f/file:id`) — all shapes where the type and the runtime used to disagree.

  Query parameters: an OBJECT value is now serialized with bracket keys (`filter[status]=open`) instead of `filter=[object Object]`, and its type is accepted (`QueryObject`). Endpoints can declare OpenAPI's serialization per key with `queryStyle` (`form` / `spaceDelimited` / `pipeDelimited` / `deepObject`, `explode`), e.g. `api.endpoint('GET /search', { queryStyle: { ids: { style: 'form', explode: false } } })` sends `ids=1,2`. `buildQuery` / `buildUrl` take the styles as an optional last argument. New exported types: `QueryStyle`, `QueryObject`, `QueryScalar`.

  Endpoints: `responseType` (`'text' | 'blob' | 'arrayBuffer' | 'stream' | 'void'`, default `'json'`) decodes non-JSON bodies and types the resolved value accordingly (`BodyOf`). A third generic narrows what a call sends — `api.endpoint<'POST /pets', typeof Pet, { json: NewPet }>(…)` makes a direct call as strictly typed as a hook (new `EndpointInput` / `EndpointCallOptions` types; `EndpointArgs` is their intersection, unchanged). `keyScope` (on `createHttp` or per endpoint) namespaces cache keys as `[keyScope, method, path, …]`, so two clients sharing a `QueryClient` no longer share `GET /users`.

  `createHttp({ baseUrl, validate })` accept ACCESSORS (`baseUrl: () => settings.apiUrl()`, `validate: () => mode()`), read per request — the seam for an environment switch or a runtime-configured client. `extend()` inherits an accessor `validate` and a static value replaces it.

- [#3735](https://github.com/pyreon/pyreon/pull/3735) [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lossless JSON for 64-bit integers. `JSON.parse` rounds an integer past 2^53 - 1 before any schema sees it (`9007199254740993` arrives as `9007199254740992`). The new `@pyreon/http/json` subpath exports `losslessJson` (plus `parseJsonLossless` / `stringifyJsonLossless`): such an integer decodes as a `bigint`, and a `bigint` in a request body is written as JSON number text instead of throwing. Everything else is byte-identical to `JSON.parse` / `JSON.stringify`.

  - `createHttp({ json })` takes any `{ parse, stringify }` codec; response bodies, error bodies (`HttpError.body`) and request `json` bodies all go through it, and an extended client inherits it. Default unchanged.
  - Streams take `parseJson` (`openEventStream` / `openNdjsonStream` options, `readNdjson`'s second argument).
  - `@pyreon/http/mock` writes a `bigint` fixture as JSON number text (it threw before).
  - `FormScalar` admits `bigint` — a form / multipart / cookie value is sent as its digits (the runtime already stringified it; only the type refused it).

  The decoder reads digits from the source text portably: plain `JSON.parse` when no 16-digit run is present, the reviver's `context.source` where the engine passes it, and an own strict parser wherever the engine lacks it that rejects exactly what `JSON.parse` rejects.

- [#2842](https://github.com/pyreon/pyreon/pull/2842) [`d873013`](https://github.com/pyreon/pyreon/commit/d873013b7c3ba8f4e2bc5984b974e684009a287d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC now lowers `@pyreon/http`'s endpoint DSL onto the existing PyreonFetch machinery: a same-file `const api = createHttp({ baseUrl })` + `const getUser = api.endpoint('GET /users/:id')` lets `useFetch<T>(getUser({ params: { id: '1' } }))` resolve at compile time to a concrete templated URL + method, emitting identically to `useFetch<T>('/api/users/1', { method: 'GET' })` on both targets. Literal params only — reactive params, a computed baseUrl, and the `.query()` fetcher form warn and stay web. No new emit/IR/stub; `createHttp`/`.endpoint` are metadata and emit nothing. `@pyreon/http`'s manifest declares the `nativeFrontend` (partial crossing).

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Finish the Kotlin `Int` to `Long` move for the runtime APIs emitted code reaches. `PyreonToast.maxToasts`, `PyreonSortable.moveIndex`, `PyreonRateLimit` delays and scheduler, `PyreonSizedMap` (`maxEntries`, `size`), `PyreonScreenOrientation.angle`, `PyreonStream` (`maxEvents`, reconnect `attempts`) and the chart web-view selection indices now use `Long`, and the emit adds the `L` suffix to the literals it passes them. `PyreonChartPoints` takes `Long` counts, which fixes a real `gradle assembleDebug` failure in every chart-bearing Android example. `syncedSignal` and `PyreonCrdtMap.set` now accept `Long` (a `Long` signal previously threw `unsupported value type`).

- [#3732](https://github.com/pyreon/pyreon/pull/3732) [`7c69228`](https://github.com/pyreon/pyreon/commit/7c6922838c8c05695b320c62d5758e3379840560) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useStream`'s `enabled` and `onEvent` options, and a runtime `json` body, now lower to iOS and Android.

  - `@pyreon/native-compiler`: `enabled` (a boolean, an expression, a bare signal, or an accessor) joins the stream harness key — a flip stops or re-opens the stream, and `false` reads `idle` while keeping the events already received, the web hook's disabled branch. An inline `onEvent: (event) => …` runs after each event lands, with the event typed as the stream's item; one that reads its second (QueryClient) argument keeps the stream web by name, since native queries have no shared client. A RUNTIME `json` body (`json: { prompt: prompt() }`) is serialized per run through the `JSON.stringify` lowering with `content-type: application/json` and is part of the key, so a new value re-opens the stream as the web's tracked source does — an explicitly triggered POST stream is `enabled: () => sent()`. Before, the endpoint resolver sent such a request with NO body.
  - `@pyreon/http` native runtime: `PyreonStream.idle()` (both targets) and an `onEvent` parameter on `runSse` / `runNdjson` (Swift) and `startSse` / `startNdjson` (Kotlin). On Kotlin it runs on the stream's own thread, in wire order.
  - `@pyreon/lathe`: a stream-only non-GET operation's reach reason now names the real gap — the generated native components open on mount with params as their only props, so there is no generated trigger/body surface — instead of blaming the mutation lowering.
  - `@pyreon/query`: the `useStream` manifest entry documents the native lowering of the new options.

- [#3720](https://github.com/pyreon/pyreon/pull/3720) [`45a04fb`](https://github.com/pyreon/pyreon/commit/45a04fb6e95af5b6d0dad9d3e76d5d756a218f02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming operations now reach iOS and Android.

  - `@pyreon/http` ships a co-located native stream runtime (`native/swift/PyreonStream.swift`, `native/kotlin/.../PyreonStream.kt`, declared in `pyreon.native`): SSE and NDJSON parsers that agree with `@pyreon/http/stream` byte-for-byte, and a `useStream` container with the web's reconnect semantics — exponential backoff, a server `retry:` replacing the base delay, `Last-Event-ID` on every reconnect, 408/429/5xx/network retried and other 4xx / decode failures final — cancelled when the view goes away. Kotlin uses the JDK's `HttpURLConnection` (no new dependency); Swift uses `URLSession.bytes(for:)` over raw bytes, because `AsyncBytes.lines` drops the empty lines that dispatch SSE events.
  - `@pyreon/http/stream` web fix: the line reader stripped TWO leading BOMs (the `TextDecoder` consumed one, the reader another) where the spec strips one, and an empty chunk between the CR and LF of one CRLF reset the pending-CR state, so the LF read as a blank line and split one SSE event into two. Both found by the new cross-platform differential test.
  - `@pyreon/native-compiler` lowers `useStream<SseEvent<T>>((ctx) => openEventStream((c) => endpoint({ …, signal: c.signal, headers: c.headers }), { signal: ctx.signal, onStatus: ctx.onStatus }))` (and `openNdjsonStream` + `useStream<T>`) over a same-file endpoint to that runtime on both targets — keyed on the request URL and a restart tick, so a runtime `:param` reopens the stream and `restart()` works. `events`, `lastEventId`, `reconnect`, `data: 'text'`, `maxEvents` and a non-default `accept` lower; `parse` is ignored with a named warning; `enabled` / `onEvent` keep the stream web. A `responseType: 'stream'` endpoint consumed by `useFetch` / `useQuery` is now refused by name instead of lowering to a JSON decode of a byte stream.
  - `@pyreon/lathe`: a stream-only `GET` with a typed event (or SSE read as text) gets a `<Op>Stream` component in its tag's native module, and the reach report names it `web+native` (the report and the emitter ask one predicate). An untyped stream stays `web-only` and says which event type is missing. The verifier recognises the `PyreonStream<` marker, and a stream-only tag module no longer imports an unused validator binding (which PMTC warned on by name).

  Known limit, disclosed: URLSession reports a chunked body cut off by a graceful close as a clean end, where `fetch` and `HttpURLConnection` report an error. The Swift runtime reads an event left half-built at EOF as a dropped connection; a cut landing exactly on an event boundary still reads as a clean end on iOS.

### Patch Changes

- [#3396](https://github.com/pyreon/pyreon/pull/3396) [`ed98e38`](https://github.com/pyreon/pyreon/commit/ed98e380716dacea266b65e25394b5157265a415) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three correctness residuals from the pre-release audit:

  - **`@pyreon/state-tree` — a cyclic parent chain is now LOUD instead of a wrong answer.** `getRoot` / `getPath` bound their ancestor walk with a depth counter (the allocation win over a per-call `Set` is real and is kept), but reaching the bound exited SILENTLY: `getRoot` returned whatever node it was holding — a wrong root, on every call of the hot `reference()` resolve path — and `getPath` returned a 600,000-character garbage string built by 100,000 `unshift`s (~700ms per call). A cycle is reachable through the public API (`a.child.set(b)` then `b.child.set(a)` makes each the other's parent), so this was not hypothetical. Hitting the bound means the acyclicity invariant these walks rest on is already broken and there is no correct answer left to return, so both now throw a `[Pyreon]`-prefixed error naming the node and the fix. `getPath` also collects leaf-to-root and reverses instead of `unshift`ing, which was what made the failure O(n²).

  - **`@pyreon/styler` — prop forwarding iterated the prototype chain but copied own descriptors.** `filterProps` and `buildProps` (4 loops) enumerated with `for...in` while `keep`/`copyDescriptor` read an OWN descriptor, so an INHERITED enumerable prop was iterated and then silently dropped. They now iterate own keys, which makes the two halves agree by construction and matches the rest of the layer (`@pyreon/ui-core`'s `omit`/`pick` and `@pyreon/core`'s `mergeProps`/`splitProps` are all own-key operations). Output is unchanged — the drop was already happening; what changes is that it can no longer be "fixed" the other way, since copying an inherited accessor onto the target would sever the prototype link and rebind its `this`. Measured: `Object.keys` costs the same as `for...in` here (983 ns/call both), so the clarity is free. **Behaviour change:** both helpers now force `configurable: true` on copied descriptors, mirroring `mergeProps`. A source getter defined via `Object.defineProperty` without an explicit flag is non-configurable, and copying it verbatim made the key impossible to redefine downstream (`TypeError: Cannot redefine property`).

  - **`@pyreon/http` — the static-header semantic is now stated and pinned.** The client folds its leading run of static header sources once and memoizes it, so a caller passing a mutable record sees the value captured at the first request rather than the current one. That is the intended semantic — it is this module's immutability rule, and a function source is the supported seam for a per-request value — but it shipped with no test in either direction and no mention in the prop's docs. Both are now explicit. No behaviour change.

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

- [#3752](https://github.com/pyreon/pyreon/pull/3752) [`fe29937`](https://github.com/pyreon/pyreon/commit/fe2993738a67840e666aa083497b524318d9a8e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - No user-facing behavior change. `@pyreon/http`'s node test-coverage margin had thinned to 98.19% against its configured 98% statement floor (0.19%, roughly two statements) — thin enough that ordinary run-to-run variance (test scheduling, coverage-instrumentation load) could tip a CI run below the gate. Added real tests for a dozen genuinely-uncovered code paths (SSE-abort timing, form-encoding of a scalar object property, URL redaction of a fragment with no query string, an abort-aware mock delay completing normally, an already-aborted signal reaching `retry`'s backoff wait, a refresh that succeeds while the caller aborts mid-refresh, `forwardHeaders`' relative-URL fast path, `_resetRequestSource()`, and several error-body-read shapes: no signal, a genuinely unreadable body, a bodyless 304, and `.void()` draining a failing body) — statements now sit at 100%, branches at 97.17% (was 95.55%), comfortably clear of the 98%/95% floors.

  Also deflaked `stream.test.ts`'s "an external signal aborted mid-stream" spec: it asserted an EXACT event count against a 5ms-interval SSE endpoint, which is a timing race under scheduler load (observed failing once locally under a slower Node build) — relaxed to the same `>=1` shape its sibling spec already uses; the actual contract (the loop ends, without throwing) is unchanged and still asserted.

  Two lines in `src/schema.ts` and two in `src/middleware/dedupe.ts` are marked `/* v8 ignore */` with an in-code rationale rather than tested: they are defensive idempotency/fail-loud guards that the current call graph cannot reach (documented at each site). The `schema.ts` one is a real, small cross-package inconsistency — `@pyreon/validation`'s `isPyreonAdapter` requires `typeof value.parse === 'function'` at the door, so an adapter that fails ITS OWN documented "optional `parse`" contract can never reach this package's dedicated error message for that case. Fixing the guard belongs in `@pyreon/validation` as its own change (it has its own consumers — store, state-tree, form, feature); left as a follow-up rather than folded in here.

- [#2753](https://github.com/pyreon/pyreon/pull/2753) [`0f18357`](https://github.com/pyreon/pyreon/commit/0f183572631e53e5ca4a283f663bd64800810845) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-request hot path made ~37% faster (measured — the new `bench:http` head-to-head vs ky/ofetch/redaxios/axios now shows fastest-or-tied on every row; the headline `GET → decoded JSON` flipped from an outright loss to ofetch into a 1.4× win):

  - Static header sources are folded once (lazily, at first request) and cloned per request via one native `new Headers(folded)` instead of re-merging every source through intermediate `Headers` allocations (~360ns/request). Sources from the first function source onward stay dynamic, so accessor headers (rotating tokens) still re-evaluate per request and later sources still override earlier keys. Behavior note: mutating a plain static headers OBJECT after client creation is no longer picked up by later requests — that was never the documented dynamic mechanism; use the function-source form (`headers: () => ({...})`), which is unchanged.
  - `HttpResponsePromise` is now a prototype-based thenable class instead of `Object.assign`ing decoders onto the live promise (a measured ~260ns/request shape-transition penalty). `await`, `.then`/`.catch`/`.finally` chaining, and `Promise.all` behave identically; the one observable difference is `p instanceof Promise` → `false` (never part of the documented contract — the contract is the `HttpResponsePromise` interface, and `.then()` still returns a real native promise).
  - The no-signal/no-timeout request path reuses one frozen linked-signal constant, and the no-meta case allocates a bare `{}` instead of double-spreading empty objects.

- [#3772](https://github.com/pyreon/pyreon/pull/3772) [`164c48a`](https://github.com/pyreon/pyreon/commit/164c48a564656bc0aec9e94fc20b44c28aad28e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Settle stream cancellation even when transports or asynchronous parsers ignore abort, release unused signal listeners and late response bodies, and scan chunked rows in linear work. Correct SSE control-only IDs, empty-ID resets, retry fields, filtered-event retry recovery, and terminal no-body responses on web, Swift and Kotlin.

- [#3061](https://github.com/pyreon/pyreon/pull/3061) [`b81dc7c`](https://github.com/pyreon/pyreon/commit/b81dc7cade1eca1fd0e5673e27587b72680fc2c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update the benchmark's `ky` comparison arm from 1.x to 2.0.2 (devDependency
  only — `ky` is a head-to-head competitor in `bench/http-bench.ts`, not a runtime
  dependency of `@pyreon/http`).

  v2 renames `prefixUrl` → `prefix` and unifies every hook around a single state
  object, so the bench's `afterResponse` moves from `(request, options, response)`
  to `({ response })`.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#3740](https://github.com/pyreon/pyreon/pull/3740) [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native streams behave like the web in three more places.

  - `@pyreon/http` native runtime (Kotlin): the stream loop reads on its own thread but no longer writes from it. Every state write (`events`, `latest`, `status`, `error`) and every `onEvent` call is handed to a main executor — the emit passes `PyreonStreamMain`, the Android main looper (new `PyreonStreamAndroid.kt`) — so `onEvent` code touching main-bound state behaves as it does on the web, where the whole hook runs on one thread. Each queued write re-checks that its stream is still the live one, so a write queued before `stop()` / `idle()` / `abort()` can no longer land after it. On Swift the loop already ran on the main actor; the loop parity test now asserts it.
  - `@pyreon/native-runtime-swift` / `@pyreon/native-runtime-kotlin`: `PyreonJSON.stringify` / `PyreonJson.stringify` write exactly the bytes the web's `JSON.stringify` writes for the same value — keys in source order (Swift's `JSONEncoder` did not keep it), numbers laid out by ECMAScript's `Number::toString` (`1`, not `1.0`; `1e+21`; `-0` → `0`; `NaN` → `null`), and strings escaped as `JSON.stringify` escapes them (no `\/`).
  - `@pyreon/native-compiler`: `JSON.stringify(x)` lowers to those, so a stream's runtime `json` body (and every other stringified value) is byte-identical across web, iOS and Android. The Kotlin `useStream` emit passes `main = PyreonStreamMain`.
  - `@pyreon/lathe`: a stream-only non-GET operation with a JSON body (or none) now reaches native as a TRIGGERED `<Op>Stream` component — `enabled: boolean` opens the stream while true, the body is the `json` prop — the `useStream(src, { enabled })` + runtime `json` shape the native compiler lowers. A form / multipart / text / binary body, or a path parameter named `enabled` / `json` / `children`, stays web and the reach report says which.
  - `@pyreon/query`: the `useStream` manifest entry records the main-thread `onEvent` and the byte-identical body.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- Updated dependencies [[`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513), [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17)]:
  - @pyreon/validation@0.52.0

## 0.51.0

### Minor Changes

- New `@pyreon/http` package — the transport layer beneath `@pyreon/query`. (663ac5a)

  It owns how a request is made (URL building, path params, query encoding, headers, body, cancellation, typed errors, optional response validation) and deliberately owns no cache, no dedup-by-key and no reactive container, because `@pyreon/query`, `useFetch` and `createResource` already do. That split mirrors the one the native runtime already made, where `PyreonFetch` is the reactive result container and `PyreonHttp` the request/response layer beneath it.

  The core has zero dependencies. Each capability lives behind its own entry so an unused one costs nothing: `@pyreon/http/middleware` (`retry`, `dedupe`, `bearer`, `refresh`, `logger`, `forwardHeaders`), `@pyreon/http/schema` (Standard Schema validation), `@pyreon/http/query` (TanStack adapters), `@pyreon/http/mock` (network-free mocking) and `@pyreon/http/server` (per-request SSR context, the only `node:async_hooks` import).

  Middleware is onion-shaped — `(request, next) => response` — because that is the only form in which retry, auth-refresh and short-circuiting are ordinary middleware; an axios-style interceptor pair cannot re-enter the chain. Clients are immutable: `extend()` returns a new instance, so no mutable shared default can leak across concurrent SSR requests. Response validation is three tiers, and only the third costs a dependency: an unchecked cast, any `(raw: unknown) => T` parse function, or any Standard Schema (zod, valibot, arktype, `@pyreon/validate`'s `s`, and `@pyreon/validation`'s typed adapters). `endpoint('GET /users/:id', { response })` derives the callable, a stable cache key and the response type from one declaration, so `queryKey` and URL cannot drift; `.query()` forwards TanStack's `AbortSignal`.

  Defaults are chosen against real failure modes: a 30s timeout is ON because `fetch` has none and a hung request otherwise never settles, while retry is OFF because it compounds with query's own retry into nine requests per logical query.

  `@pyreon/lint` gains three opt-in, dependency-gated rules and a new `http` category: `pyreon/query-fn-must-forward-signal` (a `queryFn` that performs a request but drops the `AbortSignal`, which silently disables cancellation), `pyreon/no-unencoded-path-interpolation` (interpolating into a path skips URL encoding, so a value containing `/` escapes its segment) and `pyreon/no-untimed-raw-fetch` (a raw `fetch` with no signal has no deadline).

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

- Updated dependencies:
  - @pyreon/validation@0.51.0
