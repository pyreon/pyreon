# @pyreon/auth

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/storage@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/storage@0.63.0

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

### Patch Changes

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/native-compiler@0.62.0
  - @pyreon/storage@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.61.1
  - @pyreon/storage@0.61.1

## 0.61.0

### Patch Changes

- [#5634](https://github.com/pyreon/pyreon/pull/5634) [`9626c27`](https://github.com/pyreon/pyreon/commit/9626c2749aabf404694d85ab9877d88db111ca50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `signOut()` ends the sign-ins of the tab that are still at the provider

  The provider can answer a sign-in after `signOut()`: from a popup or a hidden frame, or when the user goes "Back" to the app, signs out there and goes "Forward" again. `handleCallback()` refuses that answer with the error `unknown_flow` and sends no code. This holds with every `FlowStore`, and also for a page that loads later in the tab, unless the browser refuses `sessionStorage` or the app clears it. `signOut()` waits for no store. A sign-in that starts after the sign-out works as before.

- [#5653](https://github.com/pyreon/pyreon/pull/5653) [`8ab19ce`](https://github.com/pyreon/pyreon/commit/8ab19ce3b2bbbc3180dcd473a121731d99ec74f6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS and Android: `signOut()` ends the sign-ins of this client that are still at the provider

  - An answer that comes after the sign-out, for example a redirect that starts the app again, is not used. Through `handleCallback()` it is refused with the error `unknown_flow`.
  - The sign-out reaches the sign-ins of every live container over the same stored session, also of one that is not signed in yet. A client is its issuer and its client id, as on the web: a sign-in of another client stays, also at the same redirect URI.
  - A sign-out while a sign-in still waits for the provider's configuration opens no browser, and a restored session asks for no refresh after it.
  - The later of `signIn()` and `signOut()` counts, on iOS as on Android and the web.

  The pending sign-ins are stored in one entry of the Keychain or the Keystore now, so one that was started before the update is refused with `unknown_flow` and has to be started again.

- [#5694](https://github.com/pyreon/pyreon/pull/5694) [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

  - A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
  - When a guard refuses a step Back or Forward, the browser returns to the entry of the page on screen, also after two or three quick steps; it stopped one or more entries off. The entry gets the address of that page, if the browser had refused to write it before. What the app itself has added to the address (`?tab=2`) stays.
  - `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
  - A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

  Upgrade: none

- [#5617](https://github.com/pyreon/pyreon/pull/5617) [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A sign-out reaches the other open tabs in every app with `@pyreon/auth`

  A page with `createAuth` or `useOidc` starts over when the user signs out in another tab. The app needs neither `resetScope` nor `<UserScope>` for that. And an error on the page that is over by the time of `signOut()` does not make it fail.

- Updated dependencies [[`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02)]:
  - @pyreon/reactivity@0.61.0
  - @pyreon/storage@0.61.0
  - @pyreon/native-compiler@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.60.1
  - @pyreon/storage@0.60.1

## 0.60.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308)]:
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/storage@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stricter input checks. Nothing new to call. Values outside the limits below now throw.

  - **`createGuard`:** `session` and `allow` are synchronous. A Promise from either is a type error and throws `AuthError` `async_guard`: await the session first and return the result. A function from either, such as a signal that was not read, throws `invalid_option`. `allow`, when given, lets the user through only when it returns `true`; in development a warning names any other type it returns. A wrapper that is generic in the session type needs a bound: `<T extends object>(session: () => T | null) => createGuard<T>({ session, … })`.
  - **Flow binding cookie:** `readFlowBinding` and `createFlowBinding` compare the cookie name exactly; only spaces and tabs around it are skipped.
  - **Callback order (web and server):** `handleCallback` checks the binding and the pending flow before it makes a request to the provider. When the provider cannot be reached at that point, the flow is kept and the callback can be retried. The key a flow is stored under no longer depends on a trailing slash in the issuer; a sign-in that is in progress during the upgrade has to be started again if the configured issuer ends with one.
  - **Numeric options** are checked when they are set, and throw `AuthError` `invalid_option` for `NaN`, a non-number or a value out of range: `skew` (up to 600 seconds), `maxAge` and `now` of `verifyIdToken`; `max`, `windowMs` and `maxKeys` of `createAttemptLimiter`; `maxAgeMs` and `minRefreshMs` of the key cache; `window` (up to 10 steps), `now` and `lastUsedStep` of `verifyTotp`; `now` of `totp`; `maxAge` and `now` of `signSession`; `now` of `verifySession`; `signCount` of `verifyAssertion`. `Infinity` turns off `max`, `windowMs` and `maxKeys`. A stored `lastUsedStep` or `signCount` may be `null` or -1 for "none yet".
  - **Passkeys:** `verifyAssertion` and `verifyRegistration` refuse an expected challenge that is empty or not a string.
  - **`verifyIdToken`** accepts ID tokens only, on web, iOS and Android: a token whose header `typ` names another type (`at+jwt`, `logout+jwt`, …) or that carries an `events` object is `bad_token`.
  - **`handleCallback` on iOS and Android** acts on the answer to a pending sign-in only. For any other URL (an unknown, used or expired `state`, another provider or another address) a session or a sign-in in flight stays as it is, and a signed-out instance reports the reason in `error`. The same callback delivered twice completes one sign-in, and when the provider cannot be reached before the code is used, the sign-in stays pending.

- Updated dependencies [[`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/storage@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/native-compiler@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/storage@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/storage@0.58.0

## 0.57.0

### Patch Changes

- [#5082](https://github.com/pyreon/pyreon/pull/5082) [`7af9404`](https://github.com/pyreon/pyreon/commit/7af940401663c5b94d0bf395c4ededeb8d9f3b4c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - README: the provenance note now says that 0.54.0 was published by hand without provenance and that 0.55.0 and later carry npm provenance, instead of describing CI publishing as a future step.
- Updated dependencies [[`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/storage@0.57.0

## 0.56.0

### Minor Changes

- [#4941](https://github.com/pyreon/pyreon/pull/4941) [`b58a0f7`](https://github.com/pyreon/pyreon/commit/b58a0f7bfe2a530768dac006544b44728b6df485) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An OpenID Connect sign-in now requires an ID token, and every request to the identity provider has a deadline.

  **Behaviour change: a token response without `id_token` no longer signs in.** When `scope` includes `openid` (the default `openid profile email` and every preset do) and the provider publishes a `jwks_uri`, `createAuth().handleCallback()` and `useOidc` now fail the sign-in with `AuthError` `missing_id_token` (OIDC Core §3.1.3.3) and revoke the issued tokens. Before, such a response reported `signedIn` with no verified identity and the nonce check skipped. A deliberately plain OAuth 2.0 sign-in still works: a `scope` without `openid`, or explicit metadata without `jwks_uri` (`github`, `facebook`, `oauth2(…)`). If a provider you registered for OpenID Connect now fails with `missing_id_token`, the client is registered for plain OAuth there: fix the registration, or drop `openid` from `scope`. The iOS and Android containers apply the same rule.

  **Behaviour change: discovery requires `jwks_uri`.** A discovered provider is OpenID Connect, and OpenID Connect Discovery §3 makes `jwks_uri` required, so `discover()` (and `createAuth({ issuer })`, `useOidc`, the iOS and Android containers) now refuse a discovery document without it with `AuthError` `no_jwks`, before any redirect. Only explicit metadata can opt out of the ID token; configure a plain OAuth 2.0 provider with `createAuth({ metadata: oauth2(issuer, authorize, token) })`, not `issuer`; `useOidc` and the iOS / Android containers are discovery-only and support OpenID Connect providers only.

  **Behaviour change for existing iOS and Android installs.** A stored session with no verified subject under an `openid` scope (one the earlier versions accepted from a token response without `id_token`) is no longer restored on launch: the record is removed and the user signs in again. A refresh could never have added the missing identity. Sessions of a plain OAuth 2.0 scope (no `openid`) are restored as before.

  A refresh response may still omit the ID token (OIDC Core §12.2); the verified claims and the `id_token` logout hint are now kept across such a refresh on every target, whatever the status before it (the web dropped the hint always; iOS and Android dropped it after an earlier refresh error or a relaunch with an expired access token). A refresh can no longer attach an identity to a session that signed in without one: an ID token on such a refresh ends the session with `subject_changed`, on web, iOS and Android — checked before the token is verified, so an unreachable key set cannot turn it into a kept session.

  **New: `timeoutMs`.** Discovery, the JWKS fetch, the code exchange, refresh and revocation each fail with the new `AuthError` code `timeout` when the provider has not answered, response body included, within `timeoutMs`: default 30 000 ms, set with `createAuth({ timeoutMs })`, `useOidc({ timeoutMs })` (web only), `createJwksCache(meta, fetch, { timeoutMs })`, or the new `opts` argument of `discover`, `exchangeCode`, `refreshTokens` and `revokeToken` (`RequestOptions`, which also takes a `signal`); `0`, `Infinity` or a value above 2 147 483 647 ms (the largest timer delay, which runtimes would otherwise clamp to 1 ms) disables it, and a negative number, `NaN` or a non-number throws `AuthError` `invalid_timeout` (at construction for `createAuth`, `useOidc` and `createJwksCache`). A stalled refresh now fails with `timeout`, keeps the session (status `error`) and the next `refresh()` sends a new request, where before every later `refresh()` returned a promise that never settled. Caveat: a provider that rotates refresh tokens with reuse detection may have processed a refresh the client gave up on; the retry then presents the spent token and the provider ends the session — raise `timeoutMs` for a slow provider that rotates. On iOS and Android the default transports already time out after 30 s without data; that is now reported as `timeout` (was `network_error`), and `timeout` is a transient refresh failure on every target.

- [#4987](https://github.com/pyreon/pyreon/pull/4987) [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useSecureStorage` secrets stay on the device ([#4981](https://github.com/pyreon/pyreon/issues/4981)).

  On iOS, `KeychainSecureBackend` stored every item with `kSecAttrAccessibleAfterFirstUnlock`, so an encrypted backup or a device-to-device transfer moved session and refresh tokens to another phone. New writes now use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, which is still readable while the device is locked after the first unlock (background refresh and push handlers keep working) but is never restored onto another device and never synced to iCloud Keychain. This covers `useSecureStorage` and the `@pyreon/auth` session store.

  Items written by 0.55 and earlier are re-protected in place (`SecItemUpdate` of `kSecAttrAccessible`) the next time they are read or written. Nothing is deleted to change a class: an upgrade the Keychain refuses leaves the secret readable and is retried on the next access. A write now updates the item in place too, so a refused write no longer deletes the previous secret first.

  **Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` and `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`).

  **The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable. Such an app must choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.

  **A class the Keychain refuses** is never reported as applied: `read` still returns the value, `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (nothing is written; the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode, which includes most simulators.

  New options: `useOidc({ sessionAccessibility })` (`@pyreon/auth`, the native session store's class, same values) and `useSecureStorage({ accessibility })`, which takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

  Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.

### Patch Changes

- [#5039](https://github.com/pyreon/pyreon/pull/5039) [`d145d36`](https://github.com/pyreon/pyreon/commit/d145d36d02aae7c45980d19eafa540833bc3d888) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Development-only: the repository now builds and tests with bun 1.4.5, and the bun type packages (`@types/bun`, `bun-types`) move to 1.4.5 with it. Nothing these packages ship changes. A new monorepo scaffolded by `@pyreon/create-zero` declares `@types/bun` `^1.4.5` in its `types` and `ui` packages.
- Updated dependencies [[`d145d36`](https://github.com/pyreon/pyreon/commit/d145d36d02aae7c45980d19eafa540833bc3d888), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/storage@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0

## 0.55.0

### Minor Changes

- [#4773](https://github.com/pyreon/pyreon/pull/4773) [`dead4ba`](https://github.com/pyreon/pyreon/commit/dead4baacd979e6932ae40804d734e1ba0436768) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/auth` is public. Its first npm version, 0.54.0, was published by hand from the commit that made it public (after the `v0.54.0` tag), without provenance; from this release on it publishes through CI with provenance. It is **Experimental**: its API may change in a minor release.

  Security fixes and contract changes made before the first publish:

  - **Login CSRF in server-side sign-ins.** A pending flow was looked up by `state` alone, so an attacker could start a sign-in, finish it at the provider as themselves and send the callback URL to a victim, whose browser then signed in to the attacker's account. Every flow is now bound to the browser that started it. In the browser the tab's own storage does this. On a server, `createFlowBinding(cookieHeader)` sets a `__Host-` cookie when the sign-in starts and `readFlowBinding(cookieHeader)` reads it on the callback. `createAuth` takes the value as `binding` and refuses to start without one unless the store is tab-scoped. `beginAuthorization` and `parseCallback` take it as an argument.
  - **New `FlowStore` contract.**
    - `save(key, flow)` / `take(key)` store flows under an opaque key derived from the state, issuer, client id, redirect URI and browser binding.
    - Another provider's or client's instance, or another browser, never reads a flow, so a store cannot hand one to the wrong party.
    - `PendingFlow` gains `clientId` and `binding`.
    - `sessionStorageFlowStore` is `tabScoped`.
  - **OAuth mix-up (RFC 9700 §4.4), on the web, iOS and Android.**
    - Instances are registered process-wide by redirect URI. Two providers may share one only if both send RFC 9207 `iss`: a provider known not to is refused at construction (explicit metadata) or at sign-in (`redirect_shared`), and every callback on a shared redirect URI must carry `iss`.
    - The native compiler warns about two issuers on one `nativeRedirectUri` in a file. Use one per provider (`com.example.app:/oauth/google`).
    - `dispose()` releases an instance's claim: `useOidc` on unmount, the iOS container on deinit, `rememberPyreonOidcAuth` when it leaves the composition. A disposed instance that signs in again registers again.
    - The callback must arrive at the flow's own redirect URI (`redirect_mismatch`). The matching rule is now the same on all three targets: scheme and host lowercased, default ports dropped, dot segments resolved, the path otherwise as written; a backslash, whitespace, a percent-encoded dot or authority, or anything non-ASCII before the query is refused (write internationalised hosts in punycode).
    - A flow started for another issuer or client is refused (`issuer_mismatch`).
  - **Redirect URIs fail closed.** A callback whose URL, or a configured redirect URI, the matcher refuses never matches. A redirect URI the matcher refuses (non-ASCII host — use punycode —, a percent-encoded dot, backslash or whitespace) throws in `createAuth`, fails `beginAuthorization` with `invalid_redirect_uri`, starts the native container in `error`, and is refused by the native compiler.
  - **A failed refresh keeps the session when the provider is unreachable or unavailable** (`network_error`, `provider_unavailable` for 429 / 5xx, `discovery_failed`, `jwks_failed`): `status` is `error` with that code and `refresh()` retries; on iOS and Android the stored session is kept, so an offline launch no longer signs the user out. Any other refresh failure ends the session.
  - **A refresh that rotated the refresh token but could not verify the new ID token yet** (key set unreachable) keeps the new tokens, on the web, iOS and Android, so the retry never presents the spent refresh token.
  - **`accessToken` never returns an expired token** (`useOidc().accessToken()` on the web, `accessToken` natively). Kotlin `freshAccessToken()` throws on the Android main thread. Native instances adopt each other's stored session only when both subjects are known and equal. On iOS, reads of an expired token start at most one automatic refresh per 30 seconds.
  - **Native expired sessions.** A restored session whose access token has expired is `signingIn` until its refresh completes and never exposes the expired token. The refresh starts when the screen appears (iOS: the compiler emits `.onAppear { auth.start() }`; Android: when `rememberPyreonOidcAuth` enters the composition, which also takes the redirect-URI claim). `freshAccessToken()` returns a token refreshed first when needed. A refresh adopts another instance's stored session only for the same user, and never into a signed-out instance.
  - **Server callbacks behind a proxy.** `handleCallback` accepts the request's path and query (Node's `req.url`) and resolves it against the configured redirect URI's origin; forwarded headers are never read. A path passed to `parseCallback` fails with `invalid_callback` instead of a `TypeError`.
  - **`response_mode` is reserved** (`form_post` would drop the `SameSite=Lax` binding cookie on the cross-site POST).
  - **Refresh, on the web, iOS and Android.** Concurrent `refresh()` calls share one request, so an already-rotated refresh token is never presented again (providers with reuse detection revoked the session); natively this holds process-wide for every instance over one stored session, and a restored, expired session is refreshed on first use instead of in the initializer (SwiftUI and Activity recreation construct extra instances). A refresh no longer discards a sign-in in flight, never overwrites a newer session, and a call after a sign-out and new sign-in refreshes the new session.
  - **ID tokens, on all three targets:**
    - `azp` must be this client whenever it is present;
    - an `iat` in the future is refused;
    - a key whose `key_ops` excludes `verify` and RSA keys under 2048 bits are ignored.

    On the web, `verifyIdToken` also takes a `createJwksCache` cache. A token that fails against the cached keys (rotation, no `kid`) triggers one throttled re-fetch. A new `maxAge` option bounds `iat`.

  - **Strict inputs:**
    - `safeReturnTo` refuses paths that resolve or decode to `//host` (`/a/../..//evil`, `/%2F%2Fevil`, `;` path parameters, more than three layers of encoding);
    - passkey DER signatures must be canonical;
    - `sessionCookie` refuses names and values that would inject attributes;
    - `totp` and `verifyTotp` share `period` / `digits` options, and a secret under 128 bits throws. **Behaviour change:** existing 80-bit enrolments need `allowShortSecret: true`.
  - **Native:**
    - the stored session is keyed by client id and issuer;
    - `signOut({ endProviderSession: true })` after a relaunch now discovers the provider and ends its session.
  - **Smaller public surface.** `timingSafeEqual`, `derToRaw`, `base32Encode`, `base32Decode`, `base64url`, `decodeBase64url`, `randomToken`, `tokenKid`, `fetchJwks` and `isRedirectFor` are no longer exported. Every remaining export is documented in the API reference.
  - The npm tarball no longer ships the native test sources (`native/tests`).

- [#4878](https://github.com/pyreon/pyreon/pull/4878) [`112fff3`](https://github.com/pyreon/pyreon/commit/112fff373f162059105de697fb6cc9f58db5800f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sign-out revokes tokens, Android's redirect activity accepts only the answer to its own request, one callback-parsing rule on every target, and a way off legacy TOTP secrets.

  - **Token revocation (RFC 7009).** `createAuth().signOut()` (and `useOidc().signOut()`) clears the local session at once and, when the provider advertises a `revocation_endpoint`, revokes the refresh and access tokens there. It now returns `Promise<{ revoked, error }>` instead of `void`; a refused or unreachable revocation still signs out locally and is reported in `error`. `revokeTokens: false` skips it. With `endProviderSession` the provider-logout redirect waits for the revocation (at most 5 s), and is skipped when a new sign-in started meanwhile. A code exchange or refresh still in flight at sign-out has its token response revoked when it lands (and so does any token response that is discarded, e.g. on a bad ID token) instead of being dropped while still valid; `revoked` covers the tokens held at the call. New export `revokeToken(meta, client, token, { tokenTypeHint?, fetch?, signal? })`; `OidcMetadata.revocation_endpoint` is read from discovery and must be https.
  - **Native sign-out** (iOS and Android) revokes the same way when the provider advertises it, and signs out every other live `PyreonOidcAuth` over the same stored session (same client, issuer and secure store — a session is defined by where it is persisted; instances over different stores are separate sessions) in the process (they share the record the sign-out removes), revoking every token any of them or the stored record holds — so a sibling's rotated refresh token is revoked too. Token responses that land after a sign-out are revoked as on the web. On Android, where the exchange or refresh runs on a background thread and sign-out on the UI thread, a result's staleness check and its commit (state and stored record) are one step against the sign-out: it commits wholly before (and the sign-out revokes and removes it) or is revoked after, so a revoked session is never left in the store to be restored on the next launch. An empty secure-store `location` no longer matches every other empty one. New `signOutNow()` awaits / blocks on the provider work. The compiler reports `signOut({ revokeTokens })` in shared code, since native always revokes.
  - **Android redirect activity.** The exported `PyreonAuthRedirectActivity` now forwards a redirect only when it arrives at the pending request's redirect target with that request's `state` (`PyreonRedirect.answers`), so another app can no longer cancel or feed a sign-in by starting it. A provider error sent without `state` is now dropped, and the user's return to the app reports `cancelled`. The README documents verified App Links as the way to stop another app from claiming a custom scheme.
  - **Callback parameters** are read by one rule on the web, iOS and Android, held to shared vectors (`native/tests/callback-vectors.json`): the first value of a repeated parameter wins (Android read the last), `+` is a space (iOS kept it), an opaque callback such as `com.example.app:oauth?code=…` has a query on Android (it read none), and a bad `%` escape stays literal and invalid UTF-8 becomes U+FFFD on every target (natively one bad escape used to empty the whole query).
  - **TOTP migration.** `verifyTotpWithMigration(secret, code)` verifies a legacy 80-bit enrolment and returns a fresh 160-bit `reEnrol` secret to move the user to (null for a secret that is already 128 bits or more).

  Upgrade: code that relied on `signOut()` returning `undefined` gets a promise; nothing else changes for existing callers.

### Patch Changes

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`3d0295a`](https://github.com/pyreon/pyreon/commit/3d0295a4eeb4979150cf606284fbcf232786e1f4), [`112fff3`](https://github.com/pyreon/pyreon/commit/112fff373f162059105de697fb6cc9f58db5800f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/storage@0.55.0

## 0.54.0

### Minor Changes

- [#3950](https://github.com/pyreon/pyreon/pull/3950) [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/auth` now runs on iOS and Android from shared source.

  - **`useOidc({ issuer, clientId, redirectUri, nativeRedirectUri })`** is a reactive OIDC sign-in with the same surface on web, iOS and Android. Every member is read as a call (`status()`, `subject()`, `claim(name)`, `accessToken()`, `expiresAt()`, `error()`), and the status spellings and error codes are identical on all three targets.
    - On the web it is `createAuth` with browser defaults: pending sign-ins in `sessionStorage` (new `sessionStorageFlowStore`), and the callback completed automatically on the redirect page, with the code removed from the address bar and history first.
    - On iOS and Android the compiler lowers it to the native session container `PyreonOidcAuth` (the package now ships a native plugin, `@pyreon/auth/native-plugin`):
      - the system browser (`ASWebAuthenticationSession`, or an Android Custom Tab) with S256 PKCE, state and nonce;
      - the code exchange, and ID-token verification against the provider's keys (RS256 / ES256);
      - refresh, and provider logout;
      - the session kept in the Keychain / Keystore, so the app stays signed in across relaunches.
    - Android apps declare `PyreonAuthActivity` and `PyreonAuthRedirectActivity` in their manifest (see the README).
  - **Cross-target parity is enforced:** a shared set of signed test tokens (`native/tests/vectors.json`) must get the same verdict and error code from the web, Swift and Kotlin verifiers.
  - **Fixes found while building that parity:**
    - JWS segments are now decoded as strict, canonical base64url everywhere. `atob` accepted whitespace, `+`, `/` and `=`, so a token's signature segment could be re-encoded without invalidating it.
    - The web verifier imports only a key's material. A published key carrying `"alg": ""` was rejected on the web while the native verifiers accepted it.
    - A token's `kid` and `nonce` must be strings, one explicit rule on all targets rather than JavaScript truthiness.
    - A failed request is now reported as `network_error` on every target (it was `unknown` on the web).
  - **Native auth requests refuse redirects,** as the web's `redirect: 'error'` does.
  - **The web-only package list** in `@pyreon/native-compiler` no longer includes `@pyreon/auth`.

- [#3876](https://github.com/pyreon/pyreon/pull/3876) [`3ba6e9f`](https://github.com/pyreon/pyreon/commit/3ba6e9fe8a1cbf53d512112bc1eba26c1c0b129b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New package `@pyreon/auth`, providing web authentication primitives on Web Crypto + fetch, so the same code runs in the browser, Node, Bun and workerd. Interop-tested in-process against `oidc-provider`, a certified OpenID Provider.

  - **OIDC / OAuth2 sign-in:** `discover`, `beginAuthorization`, `parseCallback`, `exchangeCode`.
    - Authorization code flow with S256 PKCE, state and nonce, and the RFC 9207 `iss` check.
    - Discovery is https-only, and the returned `issuer` must equal the URL it was fetched from. Every advertised endpoint must be https as well (loopback http is allowed for local development, including for the key set).
    - `client.authorizationParams` adds provider parameters such as `prompt` or Google's `access_type`; it cannot override `state`, `nonce`, PKCE or `redirect_uri`.
    - `refreshTokens` and `endSessionUrl` (RP-initiated logout).
  - **Reactive state:** `createAuth` exposes `status`, `tokens`, `claims`, `expiresAt` and `error` as signals.
    - `refresh()` keeps the old refresh token when the provider does not rotate it, and refuses a refreshed ID token for a different `sub`.
    - `signOut({ endProviderSession: true })` also ends the session at the provider.
    - Signing keys come from a cached JWKS that is re-fetched (throttled) when a token names an unknown `kid`, so key rotation needs no restart.
    - When the provider returns an ID token, it is verified before the session counts as signed in: signature against the provider's JWKS, `iss`, `aud`, `exp`/`nbf` and this flow's nonce.
    - `claims` holds the verified payload.
  - **Flow storage:** `memoryFlowStore` deletes abandoned sign-ins after the 10-minute flow lifetime and caps how many it holds.
  - **ID tokens:** `verifyIdToken`, `fetchJwks` and `createJwksCache`.
    - RS256 and ES256 only; `none` and `HS*` are refused.
    - A token declaring `crit` header extensions is refused.
    - Malformed tokens and key sets fail with an `AuthError`.
  - **Sessions:** `signSession`, `verifySession` and `sessionCookie` (HMAC-SHA256 with rotatable secrets; `__Host-`, HttpOnly, Secure, SameSite=Lax). `verifySession({ isRevoked })` rejects a revoked session id.
  - **Attempt limiting:** `createAttemptLimiter`, a bounded per-process limiter for TOTP and passkey attempts.
  - **Second factor:** TOTP with `verifyTotp` (RFC 6238, with replay protection).
  - **Passkeys:** `verifyRegistration` and `verifyAssertion` (WebAuthn, ES256 and RS256 for Windows Hello, `none` attestation). The stored key's type picks the algorithm. A ceremony run in a cross-origin iframe is rejected unless `allowCrossOrigin` is set.
  - **Provider presets:** `google`, `keycloak`, `github`, `facebook`, `oauth2`.
  - **Passport bridge:** `@pyreon/auth/passport`.
  - **Route guard:** `createGuard` with `safeReturnTo`.
    - `safeReturnTo` rejects control characters and backslashes, then confirms the value resolves to the same origin under the URL parser.
    - Browsers strip tab, CR and LF before parsing, so `/\t/evil.example` would otherwise navigate off-site.
  - **Native cores:** `PyreonOidc.swift` / `.kt` are co-sourced. Their persistent flow stores now sweep abandoned flows.

### Patch Changes

- [#4044](https://github.com/pyreon/pyreon/pull/4044) [`38d3541`](https://github.com/pyreon/pyreon/commit/38d35410d4a07a29470f6db506a1e3e572a5e166) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Harden three auth edges found in the 0.54 pre-release audit.

  `createAttemptLimiter` can no longer be bypassed by flooding it with distinct keys. Previously a full table evicted the oldest window even when that key was blocked, handing it a fresh budget — an attacker could get `max` guesses per flood instead of `max` per window. A full table now drops an expired window, else the least-used active one, and never one at its limit; when every slot is at its limit the new key is refused until the oldest window ends.

  Explicit provider endpoints (`oauth2(...)`, `github`, `facebook`, or any metadata passed to `createAuth({ metadata })`) are now checked for https where they are used: `beginAuthorization` refuses an http authorization endpoint, and the code exchange and refresh refuse an http token endpoint before sending anything, with `insecure_url` — the same rule `discover` applies, including the loopback-http allowance for local development. The iOS and Android token exchange enforce it too.

  Documented that a web `useOidc` session does not survive a reload (tokens are kept in memory, deliberately not in web storage) while native restores from the Keychain / Keystore, with the two supported ways to stay signed in.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7cc8242`](https://github.com/pyreon/pyreon/commit/7cc82420e04dcd901a4a42102cb22cd71ca4229a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/storage@0.54.0
