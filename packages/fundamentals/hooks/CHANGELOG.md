# @pyreon/hooks

## 0.64.0

### Minor Changes

- [#5910](https://github.com/pyreon/pyreon/pull/5910) [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `openUrl` can open another app through its own scheme

  `useLinking().openUrl` opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs. One call can now name more schemes:

  ```ts
  const { openUrl } = useLinking()

  openUrl('myapp://orders/42', { schemes: ['myapp'] })
  ```

  - The names count for that call only. Write them without the colon; upper and lower case do not matter.
  - The web, iOS and Android give the same result.
  - `javascript:`, `data:`, `file:`, `content:` and `intent:` URLs are never opened, even when a call names them.
  - The type of the options is exported as `PyreonOpenUrlOptions`.

  **Native compiler**

  - A plugin can declare a method parameter that a call may leave out: `optional: true` in `methodParams`.
  - `useLinking().openUrl(url)` in one expression is now a compile error that says what to write. Before, it gave code that did not build. Keep `const linking = useLinking()` in the component and call `linking.openUrl(url)`. The hint for `<Link external>` now says so too.

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/core@0.64.0
  - @pyreon/native-compiler@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/storage@0.64.0

## 0.63.0

### Minor Changes

- [#5865](https://github.com/pyreon/pyreon/pull/5865) [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The options of `useGeolocation`, `useMap`, `useWebSocket` and `useClipboard` work on iOS and Android.

  ```tsx
  const geo = useGeolocation({ enableHighAccuracy: true, timeout: 5_000, maximumAge: 60_000 })
  const socket = useWebSocket('wss://example.com/feed', { maxMessages: 200 })
  const map = useMap({ camera: { latitude: 50, longitude: 14, zoom: 9 } })
  const { copy, copied } = useClipboard({ timeoutMs: 800 })
  ```

  A value is written in the call, is a constant of the file, or is a prop. `autoConnect` of `useWebSocket` can be a prop too. Later, `map.setCamera({ ...map.camera(), zoom: 3 })` changes one value of the camera.

  The options of these hooks and of `useFetch`, `useCounter`, `useKeyboard` and `useSecureStorage` can also be a constant of the file, and you can spread one: `useFetch(url, { ...POST, body })`.

  **This changes requests that iOS and Android send.** A `method`, `headers` or `body` that `useFetch` takes from a constant of the file is now sent as you wrote it. Until 0.62, `useFetch(url, POST)` and `{ method: VERB }` were sent as a `GET`, headers from a constant were left out, both with a warning, and what a spread added was left out without one.

  An option that you leave out keeps the behaviour of the platform: `useGeolocation()` has no timeout on iOS and Android and does not check how old a position is. `start()` clears the `error` of the time before, as in a browser.

  If a native build cannot keep an option, it stops and names the hook and the option:

  - a name that the hook does not have, or a spread of anything but a constant of the file;
  - a signal, and a camera or markers that are not written out;
  - in `useFetch`, a `method`, `headers` or a whole options object that is only known while the app runs, a header value or a `body` that is no string, and a method other than `GET`, `POST`, `PUT`, `PATCH` and `DELETE`. Before, the request was sent without it, with a warning;
  - in `useSecureStorage`, an `accessibility` that is only known while the app runs. Before, the secret was stored with the default class, with a warning;
  - `perUser` of `useDatabase`, unless it is `false`;
  - a constant of the file that uses a name which the component has for something else.

  Two things still only give a warning: `useKeyboard` leaves out a shortcut with `event: 'keyup'` or a `target`, and `useFetch` ignores what only a browser has, like `credentials`.

  Upgrade: manual. Check the requests of `useFetch` that take their `method` or `headers` from a constant: iOS and Android send them now. If the native build stops at an option, write it in the call, as a constant or as a prop.

### Patch Changes

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/core@0.63.0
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

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

- [#5737](https://github.com/pyreon/pyreon/pull/5737) [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents. Before, it ran when the elements of the component existed, often before a parent had put them into the page. There an element cannot take the focus, and its size is 0. Now both work directly:

  ```tsx
  onMount(() => {
    input.current?.focus()
    width.set(box.current!.getBoundingClientRect().width)
  })
  ```

  This holds for `mount()` and `hydrateRoot()`, for content that appears later (a condition, `<Show>`, a row of a list, a text that becomes an element), and for async and lazy components.

  - Content that is removed before its hooks have run gets no `onMount`, and its `onUnmount` runs. Content whose setup throws gets no `onMount` either.
  - In `<Suspense>`, the hooks of the content run once, when the content is shown, and not while the fallback is there.
  - When you mount into an element that is not in the document yet, the hooks run when the content is in that element.
  - A fallback of `<Suspense>` that loads something itself does not hold back content that is ready. A `<Suspense>` around it waits for what loads in the fallback.
  - An `onUnmount` that unmounts the page runs once, also when an update was ending its content.

  Upgrade: manual — all components of the new content are set up before the first hook runs. The body of a component that reads what a component before it, or inside it, sets in `onMount` does not see it any more:

  ```tsx
  const names: string[] = []

  function Field(props: { name: string }) {
    onMount(() => {
      names.push(props.name)
    })

    return <input name={props.name} />
  }

  function Summary() {
    return <p>{names.length} fields</p> // it was 2 below two fields, and it is 0 now
  }
  ```

  Do it in the body of `Field` (`names.push(props.name)`), or keep the value in a signal and read it in the JSX. A `queueMicrotask` in `onMount` that waited for the page can go, but it does no harm.

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/native-compiler@0.62.0
  - @pyreon/storage@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/storage@0.61.1

## 0.61.0

### Minor Changes

- [#5669](https://github.com/pyreon/pyreon/pull/5669) [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a hook started ends with its component, no matter when it was started. `usePush()` disconnects when the component is removed: the function that `register` returned runs once, then or at an earlier `push.stop()`. Before, the push service stayed connected until the app called `push.stop()`. A call that comes after the component is removed, for example behind an `await`, starts nothing: `start()` of `usePush`, `useCrashReporter`, `useGeolocation`, `useDeviceMotion` and `useAudioRecorder`, `speak()` of `useSpeech`, `request()` of `useWakeLock`, `connect()` of `useWebSocket`, `scan()` of `useBluetooth`, `schedule()` and `schedulePeriodic()` of `useBackgroundTasks`, `lock()` of `useScrollLock`.

  Upgrade: manual — if push, a recording or a socket should go on when a page or a dialog closes, call the hook in the top component and pass the result down. Everything else needs no change.

- [#5669](https://github.com/pyreon/pyreon/pull/5669) [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three hooks do what they promise. `useElementSize` gives the content box from the first value on, and the whole element with `{ box: 'border-box' }`. Before, the first value was the border box and later ones the content box, so with padding the number changed although the element did not. `useInertOthers` disables what is added to the page while the panel is open, too. Live regions stay active wherever they are, so a toast is announced and can be closed, and so do the portals of the panel, such as the menu of a select in it. The new option `keep` names other elements that stay usable, with a CSS selector. `useInfiniteScroll` reports a load that fails to `registerErrorHandler`, once, and tries again on the next scroll, also when the load drives the option `pending`. Before, the error was lost.

  Upgrade: manual — where the size of the whole element is needed, pass `{ box: 'border-box' }` to `useElementSize`. The popup of another library that adds itself to `<body>`, such as a date picker in a dialog with `useInertOthers`, has to be named: `{ keep: '.flatpickr-calendar' }`. A warning in development names the element.

### Patch Changes

- [#5633](https://github.com/pyreon/pyreon/pull/5633) [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A stored value and a hook that reads the browser are no longer reported as a hydration mismatch where the JSX reads them. This is about `useStorage` and `useSessionStorage`; `useWindowResize`, `useBreakpoint`, `useWindowScroll`, `useOnline`, `useDocumentVisibility`, `useAppState`, `useScreenOrientation`, `useSafeArea` and `useDeviceInfo`; and `supported()` / `canShare()` of the hooks that have it. A server cannot know these values, so a page that shows one differs from the HTML, and nobody made a mistake. In dev, the hydration overlay covered the page for every visitor with a stored value.

  What the page shows is the same as before: the real value, as soon as it is hydrated. A mistake next to such a value is still reported. One inside the content that the value picks, such as the children of `<Show when={() => online()}>`, is not, as long as the value differs from the server's.

  Still reported too: showing a value that was read once, by a `const` in the body, by a `computed` that something read before, or by the body of a React or Preact component. Read the signal in the JSX, or through a function.

- [#5684](https://github.com/pyreon/pyreon/pull/5684) [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In an open `Overlay` with `type="modal"`, Tab and Shift+Tab end inside the dialog also after a click on its text: Tab goes to the first control, Shift+Tab to the last. The same from a control of the page behind, and with `useFocusTrap` ([#5473](https://github.com/pyreon/pyreon/issues/5473)).

  - Two dialogs on top of each other, of `Overlay` and `useFocusTrap` in any order: only the one on top answers Tab. An `Overlay` over a dialog with `useFocusTrap` takes the focus and keeps it.
  - A dropdown that was opened in a dialog keeps its own Tab order. At its ends Tab goes on from the button that opened it.
  - Tab does not leave an `Overlay` dialog whose last control is hidden, `inert` or disabled by its `<fieldset>`: it goes round at the last one that can be reached.
  - A group of radio buttons at an end of the dialog counts as one control, as Tab does in the browser.
  - A Tab that a control uses itself, as a code editor does to indent, moves nothing.

  Upgrade: none

- [#5633](https://github.com/pyreon/pyreon/pull/5633) [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useWindowResize` and `useBreakpoint` no longer miss a window that is resized between the setup of a component and its mount. They read the window again when they start to listen.
- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/core@0.61.0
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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useTimeAgo` writes its text in the language of the nearest locale source (an `<I18nProvider>`, `provideLocale`, zero's locale routing) and follows a switch. Without a source it stays English, and your own `formatter` still wins.

  Upgrade: manual — under a locale source other than English the default text is no longer English. Pass a `formatter` to keep your own wording.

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

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An early `return` in a callback ends that callback and nothing else on iOS and Android, as it does on web. A value it returns (`if (!ok) return error.set('…')`) is allowed when nobody reads it, and kept when somebody does: a component gets the result of its own callback prop unless the prop's type says `void`. This holds for press handlers, `onMount`, `effect`, `forEach`, `setTimeout`, `setInterval`, `useInterval`, `useTimeout`, `useDebouncedCallback`, `useThrottledCallback`, `useHotkey`, `useKeyboard`, `onSubmit`, `onReorder`, the callbacks of `useDroppable`, `onEvent` of a stream and the callbacks of a mutation. A `useUpdateEffect` callback may leave with a bare `return`.

  A cleanup that `onMount` or `effect` returns works however it is written: a closure, a function by its name, a prop (`props.stop!`), an element of a list, one of two values, a value behind a condition (`ready() && stop`), the call of a function that gives one (`onMount(() => subscribe(…))`), an action of a store or a model, a computed, a call inside `untrack`, a subscription (`flow.onConnect(…)`). It runs only when the callback returned it. When the compiler cannot see whether a returned call gives a cleanup, it says so.

  A parameter that is changed (`x = x + 1`) is named: a native parameter is a constant, so the build failed without a word from the compiler.

  An interval on iOS goes on with its next tick after an early `return`.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugin API: `ctx.component().reads(body, params)` gives the component values an expression reads besides its own parameters (props, body-level declarations), by the name the author wrote and each with its owner, by scope. A declaration emitter sets `snapshot: true` when Compose reads its binding as a plain value (`useParams()`, `useColorScheme()`), so that a lowering knows it cannot follow it. A lowering that moves a callback out of the component's body uses it to refuse one that would no longer see the component's current values.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An event handler runs on iOS and Android whatever expression names it: a method (`onPress={auth.signOut}`), a member of an object (`onPress={actions.save}`), a name bound to one (`const { signOut } = auth`, `const add = cart.store.add`), a prop with a fallback (`onPress={props.onGo ?? close}`) and a choice (`onPress={isNew ? create : update}`). The generated closure held the function without calling it. A handler chosen by an expression that reads a signal has a warning, because the web makes that choice once, when the component is created.

  The parts of a store or a service can be named: `const { store } = useCart()`, `const { items, add } = cart.store`, `const copied = clipboard.copied`, and the same inside a handler. Each name reads the native object where it is used, and a second name for it (`const first = copied`) reads the same. A null check holds: `const user = auth.user` with `if (user !== null) show(user.name)` builds on both, on iOS also when `auth.user` is checked directly. A second check asks again: after `if (auth.user === null) return; await save()` another `if (auth.user === null) return` sees a sign-out, and what follows it reads the user of that moment. After an `await`, ask again before you read: without a second check the read gives the user of the first one. The same holds for a signal. A parameter, a loop variable, a `catch` or a declaration of the same name further in is that one.

  A store or a model can call a function of the file that takes no arguments (`const save = () => { note() }`), and a store can give its own action as a value on Android (`run(clear)`); neither built before. What else the setup of a store declares, such as a constant or `const other = useOther()`, has a warning that names it: the native store leaves it out, so what reads it does not build, or reads what the file has under that name. A signal of a store hides a signal of the file with the same name; an action of the store wrote the one of the file.

  A function written as a value builds on Android: in an object field, a list, a `Record`, a branch of `? :`, a spread override or a returned value (`{ id: 'name', format: label }`). A function with a default parameter, or with fewer parameters than the type it is given to, still needs an arrow function there (`format: (row) => label(row)`). A local with the name of a function is that local.

  A function that returns a function without a stated result type (`function pick() { return add }`) has a warning where it does not build: on iOS always, on Android when it has more than the `return`. State the type: `function pick(): () => void`.

  A type that holds a function further down, through another type or a `Record`, no longer claims `Codable` / `@Serializable`, which stopped the build. Such a type that is stored, fetched or parsed as JSON has a warning that names the field.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A native plugin service can declare its methods' parameters (`ServiceDescriptor.methodParams`) and the runtime structs they take (`ServiceDescriptor.structs`). The new types `ServiceParam` and `RuntimeStruct` are exported from `@pyreon/native-compiler/plugin-api`.

  - **Object literals.** An object literal argument is built as the declared struct. This covers the literal on its own, what a closure argument returns, and a `const` passed in its place. Typed bindings work too: an annotated `const x: Struct = { … }`, an un-annotated `const` holding an object literal, and a component function whose result is that literal.
  - **Evaluation order.** The literal's values run in the order written, as on the web:
    - Kotlin passes named arguments in that order;
    - Swift binds effectful values first when the initialiser order would move them.
  - **Numbers.** A whole number passed for a `Double` parameter is a `Double` on both targets, so Kotlin no longer gets a `Long`. A fractional number for an integer parameter is a compile error.
  - **Handlers.** A handler may be a module function or a store action (`purchase: cart.store.buy`), and may take fewer parameters than it is given (`() => …`). Each is passed as a closure with every declared parameter.
  - **Other errors.** An argument shape that cannot be built is a compile error that names the call ([#5306](https://github.com/pyreon/pyreon/issues/5306)): a wrong argument count, a spread, an unknown or missing field, the method read as a value, or a method called on a fresh hook result.

  Method shorthand (`{ purchase(p) { … } }`) and function expressions (`function (p) { … }`) that use neither `this` nor `arguments` now lower to closures everywhere, where they used to be dropped with a warning. A getter or setter in an object literal is named in a warning and left out.

  `@pyreon/hooks` declares `usePayments().connect`. `pay.connect(() => ({ purchase, restore }))` now builds on iOS and Android as `connect(register: { PyreonPaymentActions(…) })`. Before, the literal lowered to a tuple and built on neither target ([#5105](https://github.com/pyreon/pyreon/issues/5105)). A handler that waits on a Promise does not build natively yet ([#5487](https://github.com/pyreon/pyreon/issues/5487)); the `usePayments` example now says so.

  The Swift stubs of a plugin (`StubAugmentation.swift`) may use `@Observable`: their file gets its own `import Observation`, which Linux needs. When the toolchain has no Observation module, such a check is skipped, or fails if validation is required.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README names the options of `useInfiniteScroll` as they are: `loading` and `hasMore`.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README and the reference say what `useIsomorphicLayoutEffect` is, another name for `onMount`, and show the two ways to read a value of a hook.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/storage@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLinking().openUrl` opens the same URLs on the web, iOS and Android: `http:`, `https:`, `mailto:`, `tel:` and `sms:`. Any other scheme, such as another app's own (`myapp://…`), is refused with a warning. On Android, `openUrl` returns `false` when the system cannot open the URL, and a link in a `<WebView>` page that cannot be opened is logged.

  On Android, `usePush` receives broadcasts from the app itself on every API level, and logs a failed registration.

- Updated dependencies [[`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/storage@0.59.1

## 0.59.0

### Minor Changes

- [#5250](https://github.com/pyreon/pyreon/pull/5250) [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which used to ship in `@pyreon/hooks`, a package such an app does not install, so the build failed with "cannot find 'PyreonWebView' in scope".

  `@pyreon/primitives` now ships those hosts itself, and each one is compiled only into an app that uses it: `native/swift-webview` and `native/kotlin-webview-host` for `<WebView>` (and the Flow, Code and RichText web views), `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`. The `androidx.webkit` document-start opt-in moved with them. An app that renders only text and layout compiles exactly the same Swift and Kotlin files as before. `@pyreon/primitives` does not depend on `@pyreon/hooks`, so a primitives app does not compile the hooks native code (Bluetooth, location, purchases and the rest) either.

  **Breaking: `@pyreon/hooks` no longer ships these sources.** Migration:

  - An app that wires native sources BY PATH (an Xcode `project.yml` source list or a Gradle `srcDir` list, as the native examples in this repo do) must add the new `@pyreon/primitives` dirs for what it uses: `native/swift-webview` + `native/kotlin-webview-host` + `native/kotlin-webview` for `<WebView>` (and Flow, Code and RichText web views), `native/swift-audio` + `native/kotlin-audio` for `<Audio>`, `native/swift-video` + `native/kotlin-video` for `<Video>`. Drop `@pyreon/hooks/native/kotlin-webview`, which no longer exists. Without this the build fails with "cannot find 'PyreonWebView' in scope" (Swift) or "unresolved reference 'PyreonWebView'" (Kotlin).
  - Upgrade `@pyreon/hooks`, `@pyreon/primitives` and `@pyreon/native-cli` together. The Swift hosts are wired through the new `swiftOptIn`, which an older `pyreon-native` does not read, and an older `@pyreon/primitives` ships no hosts at all.
  - An app built with `pyreon-native wire` (the `create-multiplatform` scaffold) needs no change beyond the upgrade. An app that added `@pyreon/hooks` only to make a WebView, Video or Audio build can remove it.
  - The Swift and Kotlin type names (`PyreonWebView`, `PyreonVideoPlayer`, `PyreonAudioPlayer`, the `com.pyreon.runtime` package) are unchanged; only the package and directory that ship them moved.

  `@pyreon/native-cli`: a package can declare use-gated Swift with `pyreon.native.swiftOptIn` (`{ dir, whenUses, module? }`), the Swift counterpart of `kotlinOptIn`. `pyreon-native wire` and `pyreon-native check --typecheck` include such a dir only when the app source uses one of its `whenUses` names, and `check --typecheck` now resolves co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/storage@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/storage@0.58.0

## 0.57.0

### Minor Changes

- [#5096](https://github.com/pyreon/pyreon/pull/5096) [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePayments` / `PyreonPayments` (web, iOS, Android): every store result names the operation it reports on, so a late result never overwrites a newer one ([#5080](https://github.com/pyreon/pyreon/issues/5080)). On iOS the connect-time entitlement read cleared `error`, so a purchase that failed while it was still running (an unknown product, a cancelled sheet) ended with `purchasing == nil` and no error; an older purchase's late failure also ended a newer purchase, and a restore failure reported through `purchaseFailed` ended a purchase in flight.

  A purchase, a restore and a catalog load each start with a token (`purchaseStarted(id)` → `PyreonPurchase`, `restoreStarted()` → `PyreonRestore`, `productsStarted()` → `PyreonProductsLoad`), and their results are reported with it. One rule for the three kinds: a result of an operation that a newer operation of the same kind superseded is dropped, except the ownership a success grants. `error` is cleared by a new purchase, by the latest restore when no failure was recorded after it began, by the latest catalog when the error is a catalog failure, and by a purchase success for the same product as the failed purchase (an Ask to Buy approval now clears its `pending` error). A token another container issued (on the web also a hand-built object: the token types are nominal) is ignored with a `[Pyreon] usePayments.<method>` warning: in development on the web, in debug builds on iOS, on stderr on Android. New: `productsStarted()`, `restoreStarted()`, `restoreFailed(restore, failure)` and `entitled(ids)` (ownership no user asked for). The native runtimes also take a failure as a message, as shared source reports it. Kotlin's transitions are synchronized, so a Billing callback thread may call them.

  Upgrade: an app that wires its own store through `connect` reports results with the operation its action receives:

  ```ts
  pay.connect(() => ({
    purchase: (p) =>
      store.buy(p.productId).then(
        () => pay.purchaseSucceeded(p),
        (e) => pay.purchaseFailed(p, String(e)),
      ),
    restore: (r) =>
      store.restorePurchases().then(
        (ids) => pay.restored(r, ids),
        (e) => pay.restoreFailed(r, String(e)),
      ),
  }))
  const load = pay.productsStarted()
  fetchProducts().then(
    (ps) => pay.productsLoaded(load, ps),
    (e) => pay.productsFailed(load, String(e)),
  )
  ```

  `purchaseSucceeded(id)` → `purchaseSucceeded(p)`; `purchaseFailed(failure)` → `purchaseFailed(p, failure)` (a restore failure → `restoreFailed(r, failure)`); `restored(ids)` → `restored(r, ids)` for a restore the user started, `entitled(ids)` for ownership nobody asked for; `productsLoaded(products)` → `productsLoaded(load, products)`. Swift and Kotlin take the same shapes (`PyreonPaymentActions(purchase: (PyreonPurchase) -> Void, restore: (PyreonRestore) -> Void)`). On iOS and Android, lowering an object literal passed to `connect` is not supported yet ([#5105](https://github.com/pyreon/pyreon/issues/5105)).

  `@pyreon/native-compiler`: the Swift and Kotlin stubs declare `connect`, `PyreonPaymentActions` and the payments transitions (the narrow-stub list loses six members per target), and the generated Swift reserved-name list includes the new payments types. `@pyreon/mcp`: the generated API reference carries the new contract.

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/storage@0.57.0

## 0.56.0

### Minor Changes

- [#4987](https://github.com/pyreon/pyreon/pull/4987) [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useSecureStorage` secrets stay on the device ([#4981](https://github.com/pyreon/pyreon/issues/4981)).

  On iOS, `KeychainSecureBackend` stored every item with `kSecAttrAccessibleAfterFirstUnlock`, so an encrypted backup or a device-to-device transfer moved session and refresh tokens to another phone. New writes now use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, which is still readable while the device is locked after the first unlock (background refresh and push handlers keep working) but is never restored onto another device and never synced to iCloud Keychain. This covers `useSecureStorage` and the `@pyreon/auth` session store.

  Items written by 0.55 and earlier are re-protected in place (`SecItemUpdate` of `kSecAttrAccessible`) the next time they are read or written. Nothing is deleted to change a class: an upgrade the Keychain refuses leaves the secret readable and is retried on the next access. A write now updates the item in place too, so a refused write no longer deletes the previous secret first.

  **Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` and `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`).

  **The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable. Such an app must choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.

  **A class the Keychain refuses** is never reported as applied: `read` still returns the value, `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (nothing is written; the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode, which includes most simulators.

  New options: `useOidc({ sessionAccessibility })` (`@pyreon/auth`, the native session store's class, same values) and `useSecureStorage({ accessibility })`, which takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

  Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.

### Patch Changes

- [#4957](https://github.com/pyreon/pyreon/pull/4957) [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` downloads a `blob:` export on Android under a page Content-Security-Policy of `connect-src 'self'`, and a download that cannot be saved is never silent. The Android host used to read a `blob:` URL with `fetch` from inside the page, which that policy refuses (`blob:` is its own scheme), so the download was dropped with only a log line. The host's page script now keeps the Blob the page passes to `URL.createObjectURL` (until the page revokes it, at most 32 Blobs and 256 MB, oldest first) and reads it with `FileReader`, which no CSP directive governs; a `data:` URL is decoded by the host instead of being fetched by the page (its `#fragment` dropped first, as the Fetch standard does). A blob URL the host does not hold (minted before its script reached the page, in another frame or a worker, or evicted) still has to be fetched; under such a policy that fails and the reason says so.

  New `onDownloadError` prop (native; ignored on the web, where the browser downloads from the `<iframe>` with its own UI): every download the host allowed that then fails, on Android and iOS, calls it with `{ url, filename, message, reason }`, `reason` being `'csp'`, `'unreadable'`, `'too-large'`, `'fetch'`, `'storage'`, `'save'` or `'navigated'`. On Android that includes an `http(s)` download that fails after `DownloadManager` queued it (a 404, the network, a full disk), which the host now watches to its end. Without the prop the failure is still logged as a `[Pyreon] <WebView>` warning. `onError` is unchanged: it reports only the page's own load outcome. Dismissing the share sheet or the "save as" picker is not an error.

- [#4962](https://github.com/pyreon/pyreon/pull/4962) [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load ([#4958](https://github.com/pyreon/pyreon/issues/4958)).

  - Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has; a message from a page the host has replaced (for example from its `pagehide` handler) is dropped.
  - **No existing build changes.** androidx.webkit is a use-gated, degradable opt-in: `pyreon-native wire` adds the `native/kotlin-webview` sources, `androidx.webkit:webkit:1.18.0` and an R8 keep rule (through `pyreon-native.dependencies` and `pyreon-native-rules.pro`) only to an app whose source uses `<WebView>` (an import, a JSX element or a call, not a word in a comment or string), and only when its app module will have the artifact. An app module from create-multiplatform 0.54 or earlier, which does not read `pyreon-native.dependencies`, keeps building exactly as before: `wire` leaves the sources out, exits 0, and prints a warning with the lines that bring the document-start bridge in (`implementation("androidx.webkit:webkit:1.18.0")` in `dependencies { }`, `proguardFile("pyreon-native-rules.pro")` in the release build type; androidx.webkit 1.18 needs compileSdk 33 and minSdk 24, which every create-multiplatform app exceeds). Without them the bridge is defined after the page started and announced with `pyreonready`.
  - `pyreon-native wire` decides whether an opt-in capability is used from the app's code (oxc parse), not from the word appearing anywhere in `src/`. A Gradle artifact the app module declares itself now counts as present.
  - The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script inserted at the start of its `srcdoc` (after the doctype), so the iframe's `srcdoc` attribute is no longer equal to the `html` prop. Under an app Content-Security-Policy without `'unsafe-inline'` that script is blocked like the page's own inline scripts; the bridge then arrives on load and is announced with `pyreonready`.
  - Where it can only appear after the page started, every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
  - `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (the last 256) and send them in order on `pyreonready`, or, for a host from before that event, on the page's DOMContentLoaded / load or the next `emit`. The new `onReady(callback)` runs `callback` right after. `WEB_HOST_READY_EVENT` exports the event name.

- Updated dependencies [[`d145d36`](https://github.com/pyreon/pyreon/commit/d145d36d02aae7c45980d19eafa540833bc3d888), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/storage@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Minor Changes

- [#4904](https://github.com/pyreon/pyreon/pull/4904) [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useBackgroundTasks()`: named deferred work from one shared source, run by each platform's own mechanism. `schedule(name, run)` runs a task once as soon as the platform allows, `schedulePeriodic(name, everyMinutes, run)` repeats it (clamped to 15 minutes on every target), `cancel(name)` unschedules, and `isScheduled(name)`, `runs` and `lastRun` are reactive. Scheduling a name again replaces the earlier task.

  - Android: WorkManager (unique one-off and periodic work per name). The task survives the app leaving the foreground; a run whose screen is not mounted is retried. The WorkManager edge is USE-gated: it lives in `native/kotlin-background`, declared under the new `pyreon.native.kotlinOptIn` field, and `pyreon-native wire` wires it, its artifact (`androidx.work:work-runtime`) and its R8 rule (keep the Room database constructor WorkManager opens by reflection) only into an app whose source uses `useBackgroundTasks`. An app that never calls the hook gets no WorkManager, no startup initializer and no keep rule.

  `pyreon-native wire --android-out=<dir>/pyreon-native.srcdirs` now also writes `pyreon-native.dependencies` (Maven artifacts) and `pyreon-native-rules.pro` (R8 rules) beside it, for the opt-in capabilities the app's source (`--app-source`, default `<app>/src`) uses. When the app uses one and its `build.gradle.kts` reads neither file, `wire` exits 2 and names the two blocks to add.

  Upgrade: nothing changes for an app that does not use `useBackgroundTasks`. An existing Android app (scaffolded before this release) that starts using it must add the two blocks a new app has in `android/app/build.gradle.kts`: in `dependencies { }`, read `pyreon-native.dependencies` and call `implementation(it)` for each line; in the release build type, `proguardFile("pyreon-native-rules.pro")` when the file exists. `wire` refuses the build with that instruction until it does.
  - iOS: tasks run in-process (the main queue, a run-loop timer) while the screen is shown and are cancelled when it goes away. BGTaskScheduler is not used, and the compiler says so with a named warning.
  - Web: idle time and an interval while the page is open, with a one-time development warning that the web has no background execution.

  The native compiler's Swift and Kotlin type-gate stubs gain `PyreonBackgroundTasks` and `PyreonPayments.connectStore`, and the Swift reserved-name list is regenerated for the new runtime types.

- [#4904](https://github.com/pyreon/pyreon/pull/4904) [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePayments()` gains `connectStore(productIds)`, which connects the platform store with no app code. On iOS it is StoreKit 2: products load in the order given (`displayPrice` as the price), `purchase(id)` runs `Product.purchase()` and finishes the verified transaction, ownership is read from the store's current entitlements at connect and on `restore()`, and transaction updates are listened to while the container lives. Failures land in `error` as a `PyreonPaymentsError` (unknown product, cancelled, pending, unverified, store). Android has no Google Play Billing edge yet, because testing Billing needs a Play Console account: `connectStore` sets `error` to `PyreonPaymentsStoreUnavailable` and the compiler warns when the call is lowered for Android. The web has no platform store: `connectStore` sets `error` and warns once in development. `connect(actions)` is unchanged and remains the way to wire any other provider.

- [#4886](https://github.com/pyreon/pyreon/pull/4886) [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` reports how its page loaded, can retry, and lets a full-screen web view go back in its own history ([#4827](https://github.com/pyreon/pyreon/issues/4827), [#4829](https://github.com/pyreon/pyreon/issues/4829)).

  - `onLoad` runs each time the main frame finishes loading a document (iOS `didFinish`, Android `onPageFinished`, the web `<iframe>`'s `load` event).
  - `onError(error: WebViewError)` runs when the main frame fails to load, on iOS and Android: `kind: 'load'` (offline, DNS, refused, TLS), `'http'` (a status of 400 or more; `code` is the status) or `'crash'` (the content process kept dying and the host stopped reloading it). A failed image or XHR and a cancelled navigation are not reported. The web never calls it, because a browser does not tell the parent document that an `<iframe>` failed.
  - A changed `reloadKey` loads `html` / `src` again on every target. Setting the same `src` again is not a change, so this is how a failed page is retried.
  - `backNavigation` (native) sends Android system Back into the page's history while it has one (a `BackHandler` enabled only while `canGoBack()`, so at the first page Back still pops the route or finishes the activity) and turns on iOS `allowsBackForwardNavigationGestures`. It defaults to `true` for a `grow` view and `false` otherwise.

  - A new `html`, `src` or `reloadKey` starts a new history (Android clears it when the new page commits; iOS creates a new WKWebView), so Back never returns to a page the app replaced. `onLoad` runs once per document on both platforms (not for an in-page `#hash` or `pushState` navigation), and iOS no longer reports WebKit 204 (a media URL handed to the player) as an error.
  - iOS loads `html` with `loadSimulatedRequest` at the same bundle `file://` URL instead of `loadHTMLString`. WebKit gives a document loaded from a string no history for its in-page navigations (a followed `#two` link replaced the only entry, so `canGoBack` stayed false), so the edge swipe had nothing to go back to in an `html` page. Android's `loadDataWithBaseURL` already kept that history.
  - `WebViewError` is declared in both native runtimes (an alias of `PyreonWebViewError`), so a named handler annotated with it compiles.

  `@pyreon/native-runtime-kotlin`: content that `<Tabs>` and `<Split>` keep composed while hidden no longer receives system Back. A hidden tab's web view, or its split view's handler, used to take Back from the visible tab's route stack. The hidden content gets both a detached `OnBackPressedDispatcher` and a disabled child `NavigationEventDispatcher`, because since activity-compose 1.12 `BackHandler` registers with the navigation-event dispatcher.

  Behaviour change: a `<WebView grow>` now takes Android Back and the iOS edge swipe for its page history by default. Pass `backNavigation={false}` to keep the old behaviour.

  `PyreonWebView` (Swift and Kotlin) gains the `onLoad`, `onError`, `reloadKey` and `backNavigation` parameters, all optional and after `onDownload` / `saveDownloads`, and the `PyreonWebViewError` type. On iOS a main-frame response with a status of 400 or more is reported as `kind: 'http'` and is never treated as a download.

- [#4880](https://github.com/pyreon/pyreon/pull/4880) [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` handles downloads on iOS and Android. Before, both native hosts dropped them silently: an `<a download>` link (including the `blob:` / `data:` URL a page builds for an export), a `Content-Disposition: attachment` response and a file type the engine cannot display all did nothing.

  Two new props:

  - `onDownload={(d) => …}` receives `{ url, filename, mimeType }` (`WebViewDownload`) once the download is ready to hand to the user (a download that cannot be fetched or read is not reported). The file name comes from the link's `download` attribute, the `Content-Disposition` header or the URL, reduced to one safe path component of at most 255 UTF-8 bytes with bidi controls removed.
  - `saveDownloads` (default `true`, a literal) saves the file where the user can find it. On iOS that is a `WKDownload` followed by the share sheet (Save to Files, AirDrop, …). On Android an `http(s)` URL goes to `DownloadManager` with its notification and the page's cookies (sent only to the page's own origin; redirects are resolved first), and a `blob:` / `data:` URL is streamed from the page in chunks (up to 256 MB) and offered to the system "save as" picker. `saveDownloads={false}` reports each download as it starts and leaves it to the app.

  Downloads are scoped like the message bridge: only the main frame on the page the app loaded, after a tap or key press there (one download per gesture), and one at a time. A download from an iframe, without a gesture, or while another is in flight is refused with a `[Pyreon] <WebView>` log and does not reach `onDownload`.

  On the web the browser handles downloads in the `<iframe>` itself, and both props are ignored. The usual export snippet (`a.click(); URL.revokeObjectURL(a.href)`) works on Android too: the host starts reading a `blob:` link as it is clicked.

### Patch Changes

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useFocusTrap`'s `initialFocus` with a named target (selector, element or getter) now also moves focus when focus is already inside the trapped container, if this is the first activation or the activation ran inside a user event at the focused element: a menu button inside the header it traps is focused by its own click, and the old container check meant the named target was never focused there ([#4355](https://github.com/pyreon/pyreon/issues/4355)). A trap that re-arms while the user works inside (for example `active: () => open() && !saving()`) still leaves focus alone, and focus already inside the target is never moved. `initialFocus: true` keeps the old rule.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS, `useNotifications().notify(title, body)` is now shown when it fires while the app is in the foreground, which is the usual case one second after the tap that posted it. Without a notification-center delegate, iOS presented nothing for a foreground app and did not keep the notification in Notification Center. On Android the notification is posted, and on the web it is shown. The runtime now installs a presenter (banner, list, sound) only when the app has no `UNUserNotificationCenter` delegate of its own, so an app that sets one keeps full control.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `<MapView map={map} height={…}>`, the renderer for a `useMap()` state.

  - **iOS:** a SwiftUI `Map` (MapKit, iOS 17, no API key) with one pin per marker. The selection is bound both ways.
  - **Web:** an OpenStreetMap embed centred on the camera (no key), with the markers listed as buttons that select.
  - **Android:** no renderer yet. The compiler names it and lowers it to an empty box of the same height.

  Also fixed in the `useMap` lowering:
  - `map.setCamera({ … })`, `map.addMarker({ … })` and `map.setMarkers([{ … }])` lowered their object literals to an anonymous synthesized struct instead of the runtime's `PyreonMapCamera` / `PyreonMapMarker`, so they compiled on neither target. The compiler gave no warning.
  - On Android, `map.moveTo(lat, lng, 12)` passed the zoom as a `Long` to a `Double` parameter.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/http`'s `timeout` lowers to iOS and Android. An endpoint request carries the deadline the web gives it (the call's `timeout`, else the endpoint declaration's, else the client's, else the 30 s default; `false` for none), and a request that runs past it ends in the error state. Before, `timeout` was named and ignored, so native requests waited for the platform default.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`, `@pyreon/http` and `useFetch` now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web's error. Every lowered `@pyreon/http` endpoint request (`useFetch`, `useQuery`, `useMutation`, an awaited or fired call) runs through the client's `throwHttpErrors` check, a new outermost `PyreonHttpMiddleware` layer (`.throwHttpErrors` / `ThrowHttpErrors`), so `error.message` is `[Pyreon] <METHOD> <url> — HTTP <status>` with the URL redacted, named `ClientError` / `ServerError` / `HttpError`. `useFetch(url)` rejects with `[Pyreon] useFetch <url>: HTTP <status>`; its plain GET now goes through `PyreonHttp` on both targets (it used to read any status as data on iOS). `PyreonHttpMessageError` gains `name`, and `PyreonHttpResponse` gains `httpError(method:url:)`, `fetchError(url:)` and `isNoContent`. An awaited endpoint call or a mutation on a client with `use: [...]` middleware now lowers instead of staying web.
  - An answer without JSON follows the web path by path. On an endpoint `useQuery`, and on `@pyreon/feature`'s `useList` / `useById`, a 204 FAILS the query with TanStack's `<queryHash> data is undefined` (`PyreonQueryDataUndefined`), the hash emitted from the web key. On `useFetch(endpoint(…))` it settles with no data (the harness registers the request through the new `PyreonFetch.runAllowingEmpty`, whose fetcher returns no value for such an answer, so `refetch()` keeps working), and on a `useMutation` over an endpoint it succeeds with none (204 / 205 / 304 / empty body, as `.json()` resolves `undefined`).
  - `useQueryClient()` lowers: `qc.invalidateQueries({ queryKey, exact })`, the filterless `invalidateQueries()`, and `useMutation({ invalidates: [...] })` invalidate through `PyreonQueryCache` (new `invalidateQueries(_:exact:)` and `invalidateAllQueries()`) with the web's prefix semantics over the colon-joined native key: `exact: false` matches the key or a key continuing it with `:`, while the one-argument `invalidateQueries(root)` keeps its URL-root rule for endpoint invalidation. A key part the join cannot hold, another filter, and every other client method are refused by name; so is the wait for the refetches that an awaited or returned invalidation has on the web.
  - `q.error()?.message` on a `useQuery` now lowers to the error's message on both targets.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A field read through a string-keyed record (`rec.fields.title` on a `useDatabase` record, or any `Record<string, string | number | boolean>`) lowers to a subscript on iOS and Android, with the value type's empty value for an absent key. It was emitted verbatim and failed both native builds with no warning. A record whose values have no empty value, and a component binding or prop named `body` (which collides with SwiftUI's `View.body`), are now named.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4772](https://github.com/pyreon/pyreon/pull/4772) [`ca334d6`](https://github.com/pyreon/pyreon/commit/ca334d6862e42aa9dc9d115e9829340bb6ba322b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` recovers when its page's process dies. On Android, a renderer process that crashes or that the system reclaims no longer takes the whole app down: every WebView the runtime creates (including the throwaway view behind `window.open`, which is now destroyed with its host instead of leaking when the page never names a URL) handles `onRenderProcessGone`, and the host replaces the dead view and loads the page again. On iOS, a terminated web content process no longer leaves the view blank for good: the host loads the page again. On both, losses less than 60 s apart back off (1 s doubling to 30 s), and after the third crash in a row the view stays empty until its `html` / `src` changes (a new one starts a fresh count), with a `[Pyreon] <WebView>` warning.
- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`3d0295a`](https://github.com/pyreon/pyreon/commit/3d0295a4eeb4979150cf606284fbcf232786e1f4), [`112fff3`](https://github.com/pyreon/pyreon/commit/112fff373f162059105de697fb6cc9f58db5800f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/storage@0.55.0

## 0.54.0

### Minor Changes

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useBiometrics` on Android now shows a real BiometricPrompt. Before, the Android runtime returned false from `authenticate` and `isAvailable` whatever the device could do. It now checks `BiometricManager` for an enrolled strong biometric and resolves true only when the user authenticates.

  Breaking for existing Android apps: the build needs `implementation("androidx.biometric:biometric:1.1.0")`, and for the prompt to show, `MainActivity` must extend `androidx.fragment.app.FragmentActivity` (a `ComponentActivity` subclass). New apps from `create-multiplatform` get both.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Crash reports now say which build crashed, so a release stack can be made readable.

  `useCrashReporter()` writes one report shape on every platform, exported as the `CrashReport` type: `platform`, `message`, `stack`, `breadcrumbs`, `timestamp`. Native reports add the build identity: `build` (app id, version, build number), and on Android `build.mappingId`, the R8 map id that the minified frames name. On iOS they add `image` (the executable's LC_UUID, load address and arch) and the raw return `addresses`. `pyreon-native symbolicate` uses these fields to pick the matching R8 mapping or dSYM.

  Breaking: web and Android used to persist `[message, stack, breadcrumbs]` as a JSON array. `lastCrash` and the transport payload are now the JSON object above, as iOS already wrote. Code that parsed the array must read `report.message` / `report.stack` / `report.breadcrumbs` (now an array) instead.

- [#4036](https://github.com/pyreon/pyreon/pull/4036) [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useFilePicker().pick(accept)` limits which files can be chosen, on the web, iOS and Android.

  `accept` uses the `<input accept>` vocabulary: MIME types (`'application/pdf'`), wildcards (`'image/*'`) and extensions (`'.csv'`). On the web it sets the file input's `accept` attribute. On iOS each entry maps to a UTType: MIME types and extensions through UTType's own tables, wildcards to `.image` / `.movie` / `.audio` / `.text`. On Android it becomes the MIME types the system document picker takes. An entry a platform cannot resolve widens that pick to any file rather than hiding the file the user is looking for. Calling `pick()` with no argument is unchanged.

  Native pickers previously always opened with "any file", whatever the app asked for, and `pick([...])` did not compile on iOS or Android.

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

- [#4149](https://github.com/pyreon/pyreon/pull/4149) [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useDocumentVisibility()` now lowers to SwiftUI and Compose instead of failing the native build. It reads a new `visibility` getter on the same lifecycle container `useAppState()` uses: `"hidden"` once the app is backgrounded and `"visible"` otherwise, including while merely inactive, as an unfocused browser tab is still visible. The container is started on appear on iOS and installed by `rememberPyreonAppState()` on Android, so the value no longer sits at its initial state.

- [#4166](https://github.com/pyreon/pyreon/pull/4166) [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useKeyboard(key, handler)` now lowers to SwiftUI and Compose instead of failing the native build. It becomes the same hardware-keyboard binding `useHotkey` produces: a hidden zero-size button with `.keyboardShortcut` on iOS, and a focusable `onPreviewKeyEvent` handler on Android. The key must be a literal, the handler inline, and a native binding fires only when the key is pressed with no modifier. `event: 'keyup'`, `target`, a handler that reads the event, and an uppercase letter (Shift+letter on the web) are named warnings that drop the binding, not silent differences.

  The key-name maps, the event-suppression rule and the SwiftUI/Compose emit now live in the compiler (`keyBindingDecl`, exported from the plugin API) and are shared by `@pyreon/hotkeys` and `@pyreon/hooks`, so the two cannot disagree about what a key is. The `useHotkey` output is unchanged.

- [#4168](https://github.com/pyreon/pyreon/pull/4168) [`32ea199`](https://github.com/pyreon/pyreon/commit/32ea199473b1454c80c62b739a8c1b095edf9ff1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLatest(literal)` now lowers to iOS and Android as a `PyreonLatest<T>` reference box (not view state, so writing `.current` never re-renders, as on the web). A non-literal initial value is a named warning that drops the hook.

- [#4171](https://github.com/pyreon/pyreon/pull/4171) [`f83783d`](https://github.com/pyreon/pyreon/commit/f83783d045742eb636e7cbf9264a4eace58150a0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useMediaQuery('(prefers-color-scheme: dark)')` and its `light` twin now lower to iOS and Android as a boolean read of the system appearance. Any other query (width, orientation, `prefers-reduced-motion`, a computed query) is a named warning that drops the hook, because natively those questions are answered in window size classes, not CSS pixels; use `useSizeClass()` or `useReducedMotion()`.

- [#4158](https://github.com/pyreon/pyreon/pull/4158) [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePrevious()` and `useUpdateEffect()` now lower to SwiftUI and Compose instead of failing the native build.

  `usePrevious(() => x)` becomes an optional state that starts empty and takes the old value on every change of `x`, through SwiftUI's two-argument `.onChange(of:)` on iOS and a keyed `LaunchedEffect` plus a remembered snapshot on Android. `useUpdateEffect(() => x, (next, prev) => …)` uses the same observers and, like the web hook, skips the first run. The source must be an expression-body getter and the callback inline; a callback that returns a cleanup function is a named warning that drops the hook, not a silent drop.

- [#4165](https://github.com/pyreon/pyreon/pull/4165) [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useReducedMotion()` now lowers to SwiftUI and Compose instead of failing the native build. iOS reads `UIAccessibility.isReduceMotionEnabled` and observes its change notification; Android reads the "Remove animations" (animator duration scale) setting and observes it through a `ContentObserver` delivered on the main looper. Both seed from the current setting, so a screen opened while it is already on does not render motion first.

  A bare call of a service container now has a declared value type (`callReadType`), so `'Online: ' + net()` and `'Reduced: ' + motion()` convert the Bool/String correctly instead of emitting a raw `String + Bool` that swiftc rejects. This also fixes the same latent defect for `useOnline`, `useAppState` and `useDocumentVisibility`.

  The Kotlin smoke test for `PyreonAppState.visibility` (added with `useDocumentVisibility`) was never called from `main()`, so it type-checked but did not run; it is wired in now and verified to fail when the runtime is wrong.

- [#4215](https://github.com/pyreon/pyreon/pull/4215) [`d6e6abe`](https://github.com/pyreon/pyreon/commit/d6e6abed57089ca38125928ab254534915e37eaf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `<WebView>` hosts scope `data` and the message bridge to the page the app loaded. iOS and Android pin the origin the host's own load lands on (after redirects); the main frame stays on it (a tapped link elsewhere opens in the system browser, any other off-origin navigation is cancelled), and `data` pushes, host-group relays and `onMessage` traffic reach only the main frame of that origin, never an iframe. Android turns off file, content and file-URL universal access, its bridge requires a per-view token that only the main-frame shim holds, and a bundled `src` with a `..` segment, a scheme or a backslash is refused on both platforms (any other `src` must be `http(s)`). Behaviour change: a hosted page can no longer navigate its main frame to another origin after it loads.

- [#4052](https://github.com/pyreon/pyreon/pull/4052) [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` now hosts a whole web flow on iOS and Android: the page gets the browser chrome it would get in a browser, and the view can fill the screen.

  Browser chrome ([#3982](https://github.com/pyreon/pyreon/issues/3982)). The Android host had no `WebChromeClient`, so a hosted page's `<input type="file">` never opened a picker, `navigator.geolocation` was never answered, `alert()` / `confirm()` / `prompt()` showed nothing, and `getUserMedia` was denied. The iOS host had no `WKUIDelegate`, so the dialogs were dropped and `window.open` / `target="_blank"` did nothing. Both now answer all of them: the system file chooser (on Android the document picker, or the camera for `capture`), native dialogs titled with the page's host, a per-site prompt for location / camera / microphone followed by the runtime permission, and `http(s)` / `mailto` / `tel` / `sms` links from `window.open` / `target="_blank"` handed to the system browser instead of replacing the hosted page. Location, camera and microphone are only granted when the app declares them (Info.plist usage string, AndroidManifest permission); an undeclared one is refused, and Android logs the entry to add. The `create-multiplatform` scaffold now declares the FileProvider the camera writes through, and lists the permissions and usage strings commented out.

  Sizing ([#3956](https://github.com/pyreon/pyreon/issues/3956), item 5). An unsized `<WebView>` is now the `<iframe>` default on every target: full width and 150 high. iOS used to fill whatever a stack offered while Android was 150dp, and the web filled a sized container. The new `grow` prop takes the free main-axis space of the parent `<Stack>` / `<Inline>` (Compose `Modifier.weight(1f)`, a greedy SwiftUI frame, `flex: 1 1 150px` on the web) and fills a non-stack parent. Inside a `<Scroll>` there is no free space, so the compiler drops `grow` with a named warning. `<CodeWebView>`, `<RichTextWebView>` and `<FlowWebView>` forward `grow` too.

  Breaking for apps that relied on the old defaults: on iOS an unsized `<WebView>` in a stack is no longer stretched to fill it, and on the web the iframe no longer has `height: 100%`. Add `grow` where a web view should fill its parent.

### Patch Changes

- [#3954](https://github.com/pyreon/pyreon/pull/3954) [`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android: `useFetch` and `useQuery` requests with a method, headers or a body now work with no setup. They used to throw `NoExecutor` in any app that did not call `PyreonHttp.install(PyreonHttpOkHttp)` itself, and a scaffolded app does not. The generated code now passes the bundled OkHttp executor as a fallback (`PyreonHttp.send(request, fallback = PyreonHttpOkHttp)`); an installed executor still wins. The fallback is a direct reference rather than reflection, so R8 keeps it in minified release builds.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useDatabase().delete(collection, id)` now returns false on iOS and Android when no record has that id, as it already did on the web. Both native runtimes returned true for every delete, so `if (db.delete(…))` took a different branch on a device than in the browser.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4622](https://github.com/pyreon/pyreon/pull/4622) [`f6e6ca8`](https://github.com/pyreon/pyreon/commit/f6e6ca8315fa061c274e831c64a791ad2270a31b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useFocusTrap`'s `initialFocus` now lands on content revealed by the same update that activates the trap (`hidden={!open()}`, a `<Show>`). Focus is placed one microtask after activation instead of synchronously, so it no longer depends on whether the content's binding subscribed before the trap. A pending initial focus is dropped when the trap deactivates or unmounts first.

- [#4181](https://github.com/pyreon/pyreon/pull/4181) [`9e8449e`](https://github.com/pyreon/pyreon/commit/9e8449ed4dd5838f8b3ae1fe37105a7f1f8c6dda) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Document, in the manifest, which responsive and props hooks stay web-only on native and why: `useControllableState`, `useBreakpoint` and width/orientation `useMediaQuery` are named compile warnings that drop the hook (use `useSizeClass()` / an explicit prop plus local state). No behaviour change.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - useTimeAgo, useInterval, useTimeout and useDebouncedValue no longer start timers during server rendering.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native JSON decodes now accept what the web accepts:
  - A quoted member name in a type (`'content-type': string`) is no longer dropped from the struct.
  - Android accepts `3.0` for a field typed as an integer.
  - iOS decodes and encodes `Record<number, T>` as a JSON object.

  `@pyreon/validation`'s `number()` is a Double natively, so a fraction such as `1.5` passes, as it does on the web. Only `number().int()` is an integer.

- [#4514](https://github.com/pyreon/pyreon/pull/4514) [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments point at the native counter, finance and router-demo examples in their new one-directory layout (`examples/native-<app>/{src,ios,android}`). No runtime change.

- [#4032](https://github.com/pyreon/pyreon/pull/4032) [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS and Android: the compiler now warns when a `useFetch` / `useQuery` response type has a `number` field that lowers to an integer (Swift `Int` / Kotlin `Long`). TypeScript's `number` does not say whether a value can be fractional, so `type Place = { name: string; km: number }` decoded `km` as an integer, and a payload carrying `1.2` failed to decode the whole response, leaving `data` empty with no diagnostic. The warning names the type and the field and gives the fix: declare `type Double = number` and type the field `km: Double`. Ids and counts can stay `number`. Array elements, optional fields and nested types are covered. Generated code is unchanged, and a request whose `@pyreon/http` endpoint has a response schema is not warned, because the schema already decides each field.

- [#3976](https://github.com/pyreon/pyreon/pull/3976) [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native emit: an integer literal in a position that expects a `Double` is now emitted as a `Double` (`0.0`), on both targets ([#3956](https://github.com/pyreon/pyreon/issues/3956)). Kotlin does not coerce an integer literal into a `Double`, so `const ZERO: Double = 0`, a `Double[]` of whole numbers, a `Double` function that returns `0`, an argument to a `Double` parameter, and the `0` in `half(geo.latitude ?? 0)` all failed `gradle` while building on the web and iOS; Swift lost the annotation on a local (`const x: Double = 0` emitted `let x = 0`, an Int). One expected-type pass now types every one of those positions, and an Int context is never touched. Also silences the Swift 6 concurrency warning in the staged `PyreonClipboard` runtime (the reset task now runs on the main actor instead of capturing a weak `self` var in a concurrently-executing closure).

- [#4541](https://github.com/pyreon/pyreon/pull/4541) [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS: a `Map` / `Record` iterates in insertion order everywhere. A seeded `new Map([[k, v], …])` or a `Record` literal in an unannotated local was emitted as a Swift `Dictionary` (hash order, different on every launch; a repeated key crashed), and a `Record` decoded from JSON (`JSON.parse`, a fetch / query body) lost the document's key order. Map literals are now typed `PyreonMap` by themselves, and every emitted decode goes through `PyreonJSON.decode`, which keeps each object's key order.

- [#3959](https://github.com/pyreon/pyreon/pull/3959) [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a request header value may now be any string expression, not just a literal, in `useQuery`'s `queryFn` fetch and in `useFetch`'s `init.headers`. It is evaluated each time the request is built, which is what lets a signed-in iOS / Android app send `Authorization: Bearer <token>`. In `useQuery` that is inside the harness on every run; with the user in the `queryKey`, a sign-in refetches with the new token, exactly as on the web.

  A value typed as possibly `null` is refused with a warning naming the fix (`?? ''`): native headers cannot be optional, and the web would send the literal text `null`. A non-string value is refused the same way. `useQuery` used to drop any non-literal header value with no warning at all; every value that does not cross is now named. The plugin API gains `classifyHeaderValue`, `headerValueProblem` and `sendableHeaderExprs`, so the two hooks share one rule.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `useFetch(...).refetch()` now re-runs the request on iOS and Android. The emitted harness fetched inline (`begin()` … `resolve(…)`) and never handed the request to the runtime, so `PyreonFetch.refetch()` had nothing to re-run and a compiled refresh button silently did nothing — the same shape as `useQuery`'s [#4504](https://github.com/pyreon/pyreon/issues/4504). The harness now registers the request through the new `PyreonFetch.run` (Swift `await f.run { … }`, Kotlin `f.run(launch = …) { … }`), which keeps it for `refetch()`; a slow first response can no longer overwrite a newer refetch's result.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `useWebSocket` and `useGeolocation` follow the web hooks' lifecycle. A socket now connects on mount even when the component also calls `ws.connect()` (for example, a reconnect button); before, that call turned the mount connect off. `{ autoConnect: false }` is honoured, and the socket closes when the component unmounts. A geolocation watch the app started stops on unmount on iOS (`.onDisappear`) and on Android (the `rememberPyreonGeolocation()` factory disposes it); it kept the GPS on before.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `<WebView>`: a form POST could still move the main frame to another origin after the first load, because Android never asks `shouldOverrideUrlLoading` about a POST. Every http(s) main-frame request now passes the same origin check (an off-origin one is answered with an empty 204 and the page stays). A bundled `src` containing a tab, CR, LF or other control character, or a leading or trailing space, is now refused: the URL parser deletes or trims those characters, so `.\t./x` loaded as `../x`. iOS refuses the same names so both hosts apply one rule.

- [#4663](https://github.com/pyreon/pyreon/pull/4663) [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Overlay type="modal">` / `useOverlay({ type: 'modal' })` now locks page scrolling only while the modal is open (it locked when the overlay mounted, so a closed modal blocked scrolling for as long as its trigger was on the page) and releases on close and on unmount, restoring the page's previous value instead of writing `''`. `parentContainer` is locked the same way. The lock is the new `lockScroll()` in `@pyreon/core`, which `@pyreon/hooks` `useScrollLock` now uses too, so an Overlay modal and a `ModalBase` dialog share one counter and never unlock the page under each other.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7cc8242`](https://github.com/pyreon/pyreon/commit/7cc82420e04dcd901a4a42102cb22cd71ca4229a), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/storage@0.54.0

## 0.53.0

### Minor Changes

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/hooks` now owns its native lowering: the 23 platform-service hooks' descriptors live in `@pyreon/hooks/native-plugin` (declared via `pyreon.native.plugin`), importing only the plugin type from `@pyreon/native-compiler`. The compiler keeps a generated copy (`built-in-services.generated.ts`, freshness- and type-gated) so a zero-config `transform()` is unchanged and emits byte-identical output, and an app with a newer installed `@pyreon/hooks` has its plugin discovered and replacing the built-in by name. Observable change: the built-in service plugin and the registry owner of those hooks are now named `@pyreon/hooks` (was `native-compiler`), in `BUILT_IN_SERVICE_OWNER`, `pyreon-native plugins`/`explain` output and duplicate-claim errors.

- [#3854](https://github.com/pyreon/pyreon/pull/3854) [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native lowering for permissions, storage, url-state, sized-map, kinetic, elements, coolgrid, rx, feature and `useFetch` moves out of the compiler into package-owned plugins, and `@pyreon/hooks` is discovered like every other library: the compiler no longer carries a generated copy of the hooks service table, ships no built-in plugin, and `SERVICES` / `BUILT_IN_SERVICE_OWNER` are removed. A bare `transform()` / `createCompiler()` with no plugins now lowers only the core's own contract; a plugin package that fails to load is a hard error (the CLI's built-in fallback is gone) and `pyreon-native plugins` no longer prints a built-in section. New library-agnostic plugin members: `declCalls` (with `{ computed }` / `{ signal }` verdicts), `tier2Calls`, `persistence`, `rewriteElement`, `DeclEmitter.typing.member`, `ExprEmitter.reduce`, `typing.type(e, infer)`, and the `declarations` item slot. `@pyreon/native-compiler` is an optional peer of each plugin-bearing package.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

### Patch Changes

- [#3848](https://github.com/pyreon/pyreon/pull/3848) [`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `PyreonWebView` now enables `WebSettings.domStorageEnabled` by default, so `localStorage`/`sessionStorage` work in hosted pages (they threw a `TypeError` before; iOS WKWebView already had them). New `<WebView domStorage={false}>` opt-out (native only, literal value): Android leaves DOM storage disabled, iOS uses a non-persistent data store. Default emit is unchanged; a non-literal `domStorage` warns and keeps the default.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/storage@0.53.0

## 0.52.0

### Minor Changes

- [#2766](https://github.com/pyreon/pyreon/pull/2766) [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useCrashReporter()` — cross-platform crash capture, persistence, and rehydration. Captures uncaught errors (web `window.onerror`/`unhandledrejection`, iOS `NSSetUncaughtExceptionHandler`, Android `Thread.setDefaultUncaughtExceptionHandler` chaining to the previous handler), persists the report (localStorage / Application Support / app files dir), and rehydrates the previous session's report on the next launch — the credential-free half of crash reporting. The vendor transport (Sentry, a custom endpoint) is app-wired via `setCrashTransport` / `PyreonCrashTransportRegistry`, so the framework never fakes an upload. `useCrashReporter()` lowers to both native targets (SwiftUI + Compose); the Android factory self-installs a file-backed backend so the report survives the crash it reports. Signal crashes (iOS) and NDK crashes (Android) are disclosed out of v1 scope.

- [#3652](https://github.com/pyreon/pyreon/pull/3652) [`a156c40`](https://github.com/pyreon/pyreon/commit/a156c4069ad6882d9e402efa552566dd5714b94d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hardening pass across five fundamentals packages. Behaviour changes are marked **(behaviour)**.

  **@pyreon/hooks**

  - **(behaviour)** Hook teardown is now owned by the component. Every hook registered its cleanup with `onCleanup` from `@pyreon/reactivity`, which only registers inside an effect run: a root-mounted component never cleaned up (the GPS watch, socket, window listeners and speech kept running after unmount), and a component inside a `<For>` / `<Show>` / routed page had its cleanup tied to that boundary's effect — adding one `<For>` row tore down the resources of every row that stayed. Teardown now runs exactly when the component unmounts.
  - `useGeolocation`: a TIMEOUT / POSITION_UNAVAILABLE error no longer drops the watch id (which left GPS on after unmount and let a retry open a second watch). Only a permission denial ends the watch, and it is cleared explicitly.
  - **(behaviour)** `useEventListener`: a `target` that is `null` at setup (a ref) is resolved at mount instead of silently falling back to `window`; if it is still `null`, nothing is bound and a dev warning fires. `target` may also be an `EventTarget` directly.
  - `useTimeAgo`: a reactive date getter is tracked, so a change re-renders immediately and restarts the timer. **(behaviour)** The "just now" bucket goes through a custom `formatter` as `(0, 'second', isPast)`.
  - `useSpeech`: only the hook's own current utterance drives `speaking()` (a replaced utterance's late `onend` no longer flips it off mid-speech), and **(behaviour)** `stop()` / unmount only cancel speech this hook started.
  - `useNotifications`: when the `Notification` constructor throws (Android Chrome), falls back to the service-worker registration's `showNotification`; `notify()` on a platform without the API warns in dev.
  - **(behaviour)** `useClickOutside`: listens for a single `pointerdown` instead of `mousedown` + `touchstart`, which fired the handler twice per touch tap.
  - `useInfiniteScroll`: keeps loading while the sentinel stays visible after a page lands (a first page that does not fill the container no longer stalls), and does not start a second load while one is in flight.
  - **(behaviour)** `useLinking().openUrl` refuses `javascript:` / `data:` and any scheme other than http(s), mailto and tel (relative URLs allowed), with a dev warning.
  - `useIntersection` / `useElementSize`: the element getter is tracked from mount, so an element that appears after mount is observed.
  - `useMediaQuery` accepts a query getter and re-subscribes when it changes. `useKeyboard` gains `ignoreInputs`. `useWebSocket` gains `maxMessages`. `useScrollLock` compensates for the removed scrollbar and also locks `<html>` (iOS Safari).
  - **(behaviour)** `useFetch`: `isPending` starts `true` on the server as well, matching the client's first render (was a hydration mismatch).

  **@pyreon/a11y**

  - **(behaviour)** `announce()`: both regions are created on the first call and messages are written ~100ms later, so the first announcement lands in a region the screen reader has already seen; messages announced together are joined instead of overwriting each other.
  - `<LiveRegion>`, `<VisuallyHidden>` and `<SkipLink>` no longer freeze reactive props at setup. `<LiveRegion>` accepts accessors for `politeness` / `atomic` / `role` / `visible`, and toggling `visible` restyles the region instead of remounting it.
  - **(behaviour)** `<SkipLink>` handles the jump itself (focus + scrollIntoView) and cancels the default hash navigation, which a hash-mode router read as a route.
  - `<RouteAnnouncer>` warns in dev when `<RouterView>`'s built-in announcer is also active. `createA11yId`'s docs no longer claim server/client ids always match.

  **@pyreon/toast**

  - **(behaviour)** A duration a timer cannot hold (`Infinity`, above 2^31-1 ms, `NaN`, negative) is treated as persistent — it used to overflow and dismiss the toast after ~1ms.
  - **(behaviour)** `toast()` is a no-op on the server (dev warning): the store is process-wide, so a server-side toast leaked into other requests.
  - **(behaviour)** An action's `onClick` receives `{ id, dismiss }`.
  - A second mounted `<Toaster>` warns in dev; a Toaster's `duration` default is restored on unmount; the Toaster now removes its portal host and visibility listener on unmount. Animations respect `prefers-reduced-motion`.

  **@pyreon/hotkeys**

  - A keydown without a `key` (Chrome autofill) no longer throws out of the shared listener; IME composition keystrokes never fire shortcuts; input detection uses `composedPath()[0]` so inputs inside a shadow root are recognised; `alt+<letter/digit>` matches on macOS via `event.code`.
  - `useHotkey`'s `target` may be a ref / getter, resolved at mount and tracked afterwards.

  **@pyreon/virtual**

  - **(behaviour)** Options are read once per pass and REPLACE the previous options, so a key you stop returning falls back to TanStack's default instead of lingering. `useVirtualizer` warns in dev when `getScrollElement()` is still `null` after mount.

- [#2845](https://github.com/pyreon/pyreon/pull/2845) [`1275e17`](https://github.com/pyreon/pyreon/commit/1275e1726fed67b467377db956fda44827161589) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useDeviceInfo` — describe the device from one call on web, iOS and Android.

  `platform` needs no runtime on native: it lowers to a compile-time constant
  per target. `model`, `osVersion`, `isTouch` and `screen` come from a
  `PyreonDeviceInfo` runtime co-located in `@pyreon/hooks`, with the platform
  queries behind an injected probe so the shape is testable with no UIKit, no
  Android SDK and no device.

  Two deliberate contracts:

  **`model` and `osVersion` are empty strings on the web.** The browser cannot
  answer them reliably — `navigator.platform` is deprecated, User-Agent Client
  Hints are Chromium-only, and parsing the UA string is a well-known source of
  answers that look right and rot as browsers change their strings. These are
  the fields that end up in analytics and support tickets, where a plausible
  wrong answer costs more than a missing one, so empty means "not knowable
  here" rather than a guess. Branch on `platform()` before reading them.

  **`screen` reads through on every access** instead of caching at
  construction. A fold, a rotation or a Stage Manager resize moves it while the
  app is live, and a value captured once would silently describe the old
  geometry. Both native suites assert this by mutating the probe after
  construction.

- [#2827](https://github.com/pyreon/pyreon/pull/2827) [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useBluetooth` — BLE discovery on web, iOS and Android from one source

  `@pyreon/hooks` had no Bluetooth surface at all. This adds one that crosses:
  a web implementation over `navigator.bluetooth`, a CoreBluetooth runtime, an
  Android BLE runtime, and the lowering that connects them.

  **Discovery only, deliberately.** GATT — services, characteristics, notify —
  is where the three platforms stop resembling each other: Web Bluetooth
  requires a user gesture per device and exposes no free-running scan at all,
  while CoreBluetooth and Android BLE both scan continuously and model
  connection state differently. Shipping discovery as a real 1:1 surface and
  leaving connection to a native escape hatch is honest; pretending the whole
  stack crosses would not be.

  The one interaction difference that remains is documented rather than papered
  over: on web, `scan()` opens the browser's chooser and resolves with a single
  device, so `scanning` is true only while it is open. The reactive SHAPE is
  identical on all three; the interaction model is the platform's.

  **The contract both runtimes reproduce is first-seen order, deduped by id.**
  BLE peripherals advertise continuously, so a duplicate sighting is the common
  case rather than an edge one — a runtime that appended unconditionally would
  flood the list while still passing a one-shot test. Asserted on all three
  sides, and the FIRST sighting's name is the one kept.

  Errors are state, not exceptions: a denied permission or a cancelled chooser
  lands in `error()` and ends the scan, matching every other permission-shaped
  hook here.

  The runtimes take an injected scanner, so their ordering and state logic
  compiles and RUNS with no radio and no SDK — both native test programs
  execute in the co-source gate. The real `CoreBluetoothScanner` /
  `AndroidBluetoothScanner` are device-verified rather than stub-verified,
  because an approximated stub of a radio proves nothing.

  `bt.scanning()` reads correctly on every target: Swift drops the parens (the
  member is a stored property) and Kotlin resolves `.value`, so the web-correct
  spelling compiles everywhere — the read-inversion `model()`'s state fields had.

- [#2795](https://github.com/pyreon/pyreon/pull/2795) [`84e7444`](https://github.com/pyreon/pyreon/commit/84e7444cbde8b3f0259a1bdc91674d893d19d26c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate the @pyreon/hooks native runtimes (Batch 3).

  Moves 21 hook service runtimes (AppState, Auth, Biometrics, Clipboard,
  CrashReporter, Database, Fetch, FilePicker, Geolocation, Haptics, ImagePicker,
  Linking, MapState, NetworkStatus, Notifications, Payments, PushNotifications,
  Share, VideoPlayer, WebSocket, WebView + their Android/OkHttp variants — 28
  Kotlin, 21 Swift files) out of the monolith into @pyreon/hooks/native, using the
  per-service-group gate from the storage batch: 20 kotlinServices groups (each
  under its own --service stub bundle; the 6 hooks with base dependencies —
  Auth→PyreonHttp, CrashReporter→StorageBackends+Json, Database/Fetch/WebView→Json,
  Geolocation→StorageBackends — reference the retained monolith primitives via
  @base/ companions). WebView's Kotlin is device-only (android.webkit was never
  stub-covered in the monolith).

  The monolith now holds ONLY the framework-base runtimes (Reactivity, Tokens,
  ViewModifier, Json, Assets, Http/OkHttp, StorageBackends). All 10 native example
  apps gain the @pyreon/hooks/native source root.

  Follow-up: the monolith's Swift hook-logic tests are removed here (the Kotlin
  tests moved with their runtimes and run in the co-source gate; the Swift side is
  typecheck + device-verified) — relocating them as co-located @main programs is a
  tracked follow-up.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Finish the Kotlin `Int` to `Long` move for the runtime APIs emitted code reaches. `PyreonToast.maxToasts`, `PyreonSortable.moveIndex`, `PyreonRateLimit` delays and scheduler, `PyreonSizedMap` (`maxEntries`, `size`), `PyreonScreenOrientation.angle`, `PyreonStream` (`maxEvents`, reconnect `attempts`) and the chart web-view selection indices now use `Long`, and the emit adds the `L` suffix to the literals it passes them. `PyreonChartPoints` takes `Long` counts, which fixes a real `gradle assembleDebug` failure in every chart-bearing Android example. `syncedSignal` and `PyreonCrdtMap.set` now accept `Long` (a `Long` signal previously threw `unsupported value type`).

- [#2836](https://github.com/pyreon/pyreon/pull/2836) [`290a386`](https://github.com/pyreon/pyreon/commit/290a38675f6363ac6f8f8d24cab47a70ca081af9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `useDebouncedCallback` and `useThrottledCallback`

  Both emitted verbatim, so a debounced save or a throttled scroll handler
  compiled clean and never fired on device.

  Unlike `useDebouncedValue`, these need a **runtime**: they return a callable
  carrying `.cancel()` / `.flush()`, so there is a handle a caller reaches and a
  latest-args slot to hold. A `.task(id:)` has no identity to offer. This adds
  `PyreonRateLimit` — co-located in `@pyreon/hooks/native`, on both platforms.

  **The edges are the contract, and were measured on the web before either port
  existed** — two native ports would otherwise agree with each other on the
  wrong ones:

  - debounce → **no** leading edge; nothing fires until the caller goes quiet
  - throttle → leading edge **and** a trailing one, carrying the latest args

  Three design decisions worth stating:

  - **Throttle is modelled as a WINDOW, not a clock.** The web compares
    `Date.now()` against the last invocation; porting that would make the
    runtime either untestable without real waiting or dependent on a fake clock
    whose advance rate is its own source of divergence. A window is observably
    identical and needs neither.
  - **The scheduler is injected**, so both state machines are exercised
    synchronously with no real clock. Both native test programs RUN in the
    co-source gate. A timing test that actually sleeps is a timing test that
    eventually flakes on a loaded runner.
  - **Swift attaches the action post-init.** A `@State` initializer runs before
    `self` exists, so a closure capturing sibling state cannot be passed to
    `init` — the emit binds it in `.onAppear`, the same late attachment
    `PyreonForm`'s `onSubmit` already uses.

  Kotlin's default scheduler is a `java.util.Timer` task rather than a
  `CoroutineScope`: a scope handed to a long-lived limiter either outlives the
  composable that made it or is cancelled under it, and a Timer task is
  cancellable by token with neither hazard.

  A multi-argument callback declines BY NAME — the runtime carries one, and
  silently dropping the rest would produce a callback that runs with the wrong
  data rather than one that visibly does not run.

- [#2851](https://github.com/pyreon/pyreon/pull/2851) [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `<Audio>` — sound playback on web, iOS and Android.

  Mirrors `<Video>` in shape: same `src` dispatch (a bare name is a bundled
  asset), the same three-value `onStatusChange` vocabulary
  (`waiting`/`playing`/`paused`), and a declarative prop surface rather than a
  player-controller hook.

  **It is deliberately NON-VISUAL, which is the one place it does not mirror
  `<Video>`.** Audio has no view on the native targets — `AVAudioPlayer` and
  Media3 are objects, not views — so there is no `controls` prop. The web's
  browser-styled control bar has no cross-platform counterpart, and a prop that
  silently no-ops on two of three targets is the failure this API family
  refuses; `useScreenOrientation` omits `lock()` for exactly the same reason.
  Compose a transport from Pyreon primitives and drive it with these props.

  `volume` is **clamped** to 0..1 rather than rejected — on all three arms, and
  at emit time too, so `volume={1.7}` bakes as `1` and the generated native
  source is honest about what will actually play. An out-of-range value is a
  caller slip, and refusing to play is a worse answer than the nearest legal
  level.

  The native host is a concrete zero-size view rather than `EmptyView`: a
  modifier attached to `EmptyView` is silently inert, which is how a `<Modal>`
  sheet once shipped that never presented. The playback engine is injected on
  both targets, so the status machine and the clamp are testable with no
  AVFoundation, no Android SDK and no device.

  Adds `useAudioRecorder` alongside it — the input half of the same concept.
  `start()` resolves `false` on a denied microphone permission rather than
  throwing: that is the most likely outcome of the call and an ordinary branch
  in any UI that uses it, so callers get an `if` rather than a `try`, matching
  `useWakeLock.request()`. `stop()` resolves a URL — an object URL on the web,
  a file URL natively — because that is the one representation all three targets
  produce and every consumer can use; a zero-length capture resolves `null`
  rather than an empty URL that plays nothing. Disposal releases the microphone
  tracks, which is what turns the OS recording indicator off.

  And `useCamera` — take a photo through the SYSTEM capture UI on every target.
  It mirrors `useImagePicker` exactly, because the two differ only in which
  system flow they open: `capture()` resolves a URI or `null` and never
  rejects, since a cancel and an unavailable camera are the same outcome to a
  caller. The system UI owns the permission prompt, so there is no permission
  plumbing to get subtly different per platform.

  A CUSTOM in-app viewfinder is deliberately out of scope. An AVCaptureSession
  layer, a CameraX PreviewView and a `<video>` element are not one thing
  wearing three hats, and a surface that only half-crosses is worse than one
  that says what it covers — `useNativeModule` is the escape hatch there, as it
  is for Bluetooth GATT.

  Plus `useSpeech` and `useDeviceMotion`, the last two Tier-1 crossers.

  `useSpeech` CANCELS before each `speak()` — queueing is the platform default
  on all three, so without it a second press talks over the first instead of
  replacing it. Rate, pitch and voice are deliberately out of scope: the
  platforms disagree on ranges and on how voices are identified, so one name
  would mean three different things.

  `useDeviceMotion` has an explicit `start()` rather than listening on mount,
  because an always-on hook would be wrong on all three targets: iOS Safari
  gates the event behind a gesture-triggered prompt, and both native targets
  want start/stop so the sensor is not draining battery for a screen nobody is
  looking at. Where `requestPermission` does not exist (everything but iOS
  Safari) its ABSENCE is a grant, not a failure.

- [#2847](https://github.com/pyreon/pyreon/pull/2847) [`1025315`](https://github.com/pyreon/pyreon/commit/1025315701d7eb0a2bea2958252c3a0efda34b29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useSafeArea` and `useScreenOrientation` — the display-environment pair,
  across web, iOS and Android.

  **`useSafeArea`** returns the insets content must avoid: notch / Dynamic
  Island, home indicator, gesture bar, rounded corners. This is the one device
  fact a multiplatform app cannot work around at the app level — without it,
  content draws under the notch, or every screen pads by a hard-coded guess that
  is wrong on the next device.

  It returns ONE accessor rather than four, because the values move together on
  rotation and separate accessors invite a torn read. On the web the numbers
  come from `env(safe-area-inset-*)` read off an inert probe element, since CSS
  environment variables are not exposed to script any other way; that needs
  `viewport-fit=cover` in the viewport meta, and reports zeros without it —
  which is correct (nothing is obscured) rather than broken. Natively they come
  from `safeAreaInsets` and `WindowInsets`.

  **`useScreenOrientation`** is deliberately read-only. Locking does not cross:
  `screen.orientation.lock()` is Chromium-only and fullscreen-gated on the web,
  and on iOS orientation is an app-level declaration
  (`supportedInterfaceOrientations`), not something a view can request. A
  `lock()` that silently no-ops on two of three targets is worse than a surface
  that states what it covers. `type` is normalised to `'portrait' | 'landscape'`
  — the part true everywhere — and the primary/secondary distinction the web
  exposes lives in `angle`, so nothing is lost.

  Both runtimes read THROUGH on every access rather than caching at
  construction: a rotation, fold or Stage Manager resize moves them while the
  app is live, and a captured value would silently describe the old display.
  Both native suites assert that by mutating the probe after construction.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` now builds. It emitted `AVFoundationAudioEngine()` on iOS and
  `Media3AudioEngine(…)` on Android, and both types — along with Android's
  `PyreonAudioPlayer` composable — existed ONLY in the validation stubs. The
  primitive had never compiled on either platform while both stub gates were
  green.

  Both engines now ship for real (AVPlayer and ExoPlayer, so remote `src` works
  and the audio and video halves share one dependency).

  A new gate asserts that every Pyreon-owned type a stub declares AND an emitter
  emits is also declared in that language's real runtime — the class that hid all
  three.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` now has a Compose implementation. It emitted `PyreonAudioPlayer(…)`
  on Android, and the only definition of that name anywhere was the kotlinc
  validation stub — so the emit passed the gate and referenced nothing in the real
  runtime. Swift has had one all along, so `<Audio>` built on iOS and could not
  have built on Android. No example uses it, which is why no device gate said so.

  `<Transition>` and `<Audio>` now also carry `data-testid` and the accessibility
  props, like every other primitive; both returned before the generic modifier
  tail.

  The completeness matrix that covers this now derives its list from the type
  files rather than hardcoding it — it listed 15 primitives where the types
  declare 18, which is how these two were missed.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Video controls={false}>` now hides the transport controls on iOS and Android.
  The prop was typed and documented on all three targets and honoured on none:
  neither native runtime took the parameter, and the Kotlin one hardcoded
  `useController = true`.

  Compose needed a parameter passed through to `PlayerView.useController`. AVKit's
  `VideoPlayer` always draws controls with no way to turn them off, so the Swift
  runtime gained an `AVPlayerLayer`-backed representable for the chrome-less case
  — same player, same lifecycle, no chrome.

- [#2840](https://github.com/pyreon/pyreon/pull/2840) [`e506bcf`](https://github.com/pyreon/pyreon/commit/e506bcf796a930094e5f5665b72e7efa4967a62c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useWakeLock` — keep the screen awake on web, iOS and Android from one call.

  Lowers to `isIdleTimerDisabled` on iOS and `FLAG_KEEP_SCREEN_ON` on Android,
  with `PyreonWakeLock` runtimes co-located in `@pyreon/hooks`.

  The web arm carries a normalization the native ones do not need. A
  `WakeLockSentinel` is released by the browser whenever the document hides and
  is **not** reacquired, while the native flag survives backgrounding — so the
  same call would leave the screen sleeping on web and lit on native. The hook
  listens for the sentinel's `release` event and re-acquires on
  `visibilitychange` unless the caller explicitly released, which is what makes
  it 1:1 rather than merely mirrored.

  Also closes a gap in `check-native-cosource`: it failed on a _declared_ Kotlin
  runtime file that did not exist, but never on a file that exists and is
  declared nowhere — so such a file was silently never verified.
  `PyreonWebView.kt` had been in that state. The gate now requires every runtime
  `.kt` to sit in a service group or in a new `pyreon.native.kotlinSdkOnly` list
  (files importing the real Android SDK, which the device gate covers), so a
  deliberate omission and a forgotten one are no longer indistinguishable.

- [#3063](https://github.com/pyreon/pyreon/pull/3063) [`0cc9209`](https://github.com/pyreon/pyreon/commit/0cc9209a35e4ab9e73e849dd092ed654c2a56ed4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useFetch` accepts a promise source, so the documented multiplatform shape works on the web

  `@pyreon/native-compiler` documents `useFetch<T>(getUser({ params: { id: '1' } }))`
  as the crossing surface for `@pyreon/http` — it lowers to a native fetch of the
  templated URL, and the coverage registry lists it by name.

  An `@pyreon/http` endpoint CALL fires the request and returns a promise, while
  this hook took `url: string`. So on the web the documented shape did
  `fetch(String(promise))` — a request for the literal `[object Promise]`, which
  Chromium rejects with `InvalidStateError: Unknown request object` — and the
  endpoint's own rejection went unhandled, surfacing as an uncaught page error on
  every failed request.

  `useFetch` now adopts a promise source: the value lands in `data()`, a rejection
  lands in `error()`, and both settle in one batch like the URL path.
  `refetch()` warns rather than silently doing nothing, because a settled promise
  cannot be re-issued and the hook never held the URL that produced it.

### Patch Changes

- [#3759](https://github.com/pyreon/pyreon/pull/3759) [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useScreenOrientation()` / `useSafeArea()` compiled to `AndroidOrientationProbe(ctx)` / `AndroidSafeAreaProbe(ctx)` (Kotlin) and `UIKitOrientationProbe()` / `UIKitSafeAreaProbe()` (Swift), but no runtime file defined any of the four — they existed only in the validation stubs, so any app using either hook failed to build against the real SDK while every stub gate stayed green. The real probes now ship in `@pyreon/hooks` native (`PyreonSafeAreaAndroid.kt`, `PyreonSafeAreaUIKit.swift`): read-through, dp/points, orientation angle matching `screen.orientation.angle`, and on Android reactive via a `RememberObserver` (config callback + layout listener) so no emit change was needed. The Kotlin stubs now mirror the real constructor type. `emitted-runtime-types-exist` now also checks `Android*`/`UIKit*` probe names; nine other phantom probes it surfaced are pinned in a ratchet list that can only shrink.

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

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The framework-wide colour mode now reaches the rest of the framework.

  - **`@pyreon/core`:** `useProvidedColorMode()` returns the mode an app explicitly set (`<PyreonUI mode>` / `<ColorModeProvider mode>`), or `undefined` when none did. It is for components whose own default is not "follow the system", so adopting the shared mode never flips them on a page that never asked.
  - **`@pyreon/flow`:** with no `colorMode`, a flow takes the app's colour mode, and is still light when the app set none. An explicit `colorMode` still wins.
  - **`@pyreon/code`:** an editor created without a `theme` follows the app's colour mode once mounted in `<CodeEditor>`, live. An explicit `theme` still wins, and with no app mode the default is still light.
  - **`@pyreon/zero`:** the theme now also declares the CSS `color-scheme` on `<html>`, beside `data-theme`, in `setTheme`, on setup and in the pre-paint script. Native form controls and scrollbars follow it, and so does the shared colour mode, so a zero theme toggle reaches flow and the code editor with no wiring. **`themeScriptCspHash` changed with the script:** an app that pinned the old hash in its own `Content-Security-Policy` header must take the new value.
  - **`@pyreon/native-compiler`:** `useColorMode()` lowers to the platform scheme read, exactly as `useColorScheme()` does.
  - **`@pyreon/hooks`:** `useColorScheme()`'s docs point to `useColorMode()` for theming; it reads the OS only.

- [#2799](https://github.com/pyreon/pyreon/pull/2799) [`215768a`](https://github.com/pyreon/pyreon/commit/215768ae52a01c22d4c6a428b5e62c8a6e83a6eb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - restore `@pyreon/hooks` to its coverage thresholds (source changes are comments only)

  `Coverage (Full)` had been red on every push to main. `@pyreon/hooks` measured
  98.95% statements / 96.29% branches against configured 99 / 98 — thresholds set
  in [#1611](https://github.com/pyreon/pyreon/issues/1611) and never lowered, so the coverage had drifted down as the
  native-colocation hooks landed without matching tests.

  The real gap was that `useFetch` had **no test file at all**, including for the
  contract its own JSDoc documents: "each `refetch()` aborts the previous in-flight
  request, so a slow stale response can never clobber a fresh one" — leak class F,
  untested. Now covered, along with a server-initiated `useWebSocket` close (the
  fake's `close()` never fired `onclose`, so a dropped connection was untested
  while the fake looked faithful) and a `useDatabase` cold read in a
  blocked-storage context.

  One `v8 ignore` was factually wrong and is corrected: it claimed
  "happy-dom has no checkVisibility" and sat on `useFocusTrap`'s
  `checkVisibility` branch. happy-dom reports
  `typeof el.checkVisibility === 'function'` (measured), so the ignore was
  excluding covered code while the genuinely-unreachable fallback counted against
  coverage. The ignore now sits on the fallback.

  Remaining ignores are the `isServer` / `isClient` module-load env guards, whose
  false side cannot be reached without mocking `@pyreon/reactivity` — the same
  justification the package already used for `useDatabase`'s server arm.

  No runtime behaviour changes: every source edit in this changeset is a comment.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `PyreonWebView` (Swift + Kotlin) speaks the `<WebView>` host-group protocol: reserved join/leave/relay messages are consumed before `onMessage`, and a relay is evaluated into every sibling WebView of the same group. Members are held weakly and removed by identity on leave, dismantle/release and deinit.

- [#3382](https://github.com/pyreon/pyreon/pull/3382) [`9b1b20a`](https://github.com/pyreon/pyreon/commit/9b1b20ad8b5deb842079927bba39068749757cc6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useWakeLock`, `useAudioRecorder` and `useDeviceMotion` now release what they acquired when the acquisition settles AFTER the owning scope disposed (or after `release()`/`stop()` ran). Previously an unmount during the permission prompt left the screen lock held, the microphone stream live (OS recording indicator on) or the motion listener attached, with nothing able to release it.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#2830](https://github.com/pyreon/pyreon/pull/2830) [`39db4ce`](https://github.com/pyreon/pyreon/commit/39db4ce30422821ac781e72d7cc27f43ac523e17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useClipboard`'s reads were 1:1-inverted, and `text` was missing natively

  Two findings, both in the same hook.

  **The reads.** On the web `copied` and `text` are accessors (`copied: () => boolean`), and the hook's own documented example is
  `{() => copied() ? 'Copied!' : 'Copy'}`. Natively they are stored properties, so that documented spelling failed with
  `cannot call value of non-function type 'Bool'` — while the spelling that DID compile natively (`c.copied`) renders the accessor function on the web. Reads now drop their parens on both targets; a real method (`copy(text)`) keeps its parens and arguments.

  This is the third instance of the class, after `model()`'s state fields and the one `useBluetooth` avoided by construction: **a hook whose web surface is accessors and whose native surface is fields needs a use-site rewrite, or the two spellings are mutually exclusive.**

  **The missing member.** `text` — "the last successfully copied text" — has been in the web hook since inception and existed on neither native runtime, so a component reading it compiled on the web and failed with `has no member 'text'`. Both runtimes now expose it, set on the successful-copy path.

  Found by taking each lowered hook's web-correct spelling and compiling it. Worth noting what that same sweep did NOT find: `useOnline` returns an accessor directly rather than an object, and `useCrashReporter` exposes getter-backed plain properties that already match — both were spellings I had guessed wrong, not bugs.

  ## The Swift stubs were narrower than the runtimes

  Sweeping every lowered hook's web-correct spelling through the compiler
  surfaced a second class: the **type gate was rejecting correct emits**,
  because several Swift stubs carried a fraction of their runtime's surface.

  - `PyreonShare` — stub had `url`; the runtime has `text` / `url` / `textUrl` / `canShare`
  - `PyreonHaptics` — stub had `impact`; the runtime has three
  - `PyreonNotifications` — stub had `notify`; the runtime also has `requestPermission`

  Every one of those members is reachable from the web hook, so a component
  using them compiled on the web and was refused here. This is the mirror of
  the documented superset-stub trap and just as costly: a stub NARROWER than
  reality fails working code.

  `useBiometrics.isAvailable` was the one real product gap in the sweep — it
  has been in the web hook since inception and existed on neither runtime.
  Swift now answers it with `canEvaluatePolicy` (honest: no sensor or no
  enrolment reports false); Kotlin returns `false` alongside its v1
  `authenticate` scaffold, because a hardcoded `true` would send a caller down
  a path that cannot authenticate.

  A new suite compiles the web-correct spelling of each lowered hook's surface,
  so this class cannot recur silently.

- [#3759](https://github.com/pyreon/pyreon/pull/3759) [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useWakeLock`, `useDeviceInfo`, `useDeviceMotion`, `useSpeech`, `useAudioRecorder`, `useBluetooth` and `useCamera` compiled to engines named by the emit (Kotlin `AndroidScreenKeeper`, `AndroidDeviceProbe`, `AndroidMotionSource`, `AndroidSpeechSynth`, `AndroidRecordingEngine`, `AndroidBluetoothScanner`; Swift `UIKitIdleTimer`, `UIKitDeviceProbe`, `UIKitCameraPresenter`, `CoreMotionSource`, `AVSpeechSynth`, `AVFoundationRecordingEngine`, `CoreBluetoothScanner`) that existed only in the validation stubs — an app using any of the hooks could not build against the real SDK while every stub gate stayed green. The real engines now ship in `@pyreon/hooks` native (`PyreonDeviceProbesAndroid.kt`, `PyreonDeviceProbesUIKit.swift`) with the web arm's semantics: motion is m/s² including gravity with the W3C sign and rotation in deg/s, a recording returns a `file://` URI, a wake lock is the window / idle-timer flag, BLE discovery is first-seen and permission denial lands in `error`. Microphone / BLE-scan permission is requested at call time and the call reports the ordinary "denied" outcome; the next call succeeds. On Android the hook state classes are now `RememberObserver`s, so a recording, scan, sensor or wake lock is released when its screen leaves composition (the iOS twin does this in `deinit`). The Android display probes no longer depend on `RememberObserver` — the emit remembers the wrapper, not the probe, so Compose never notified it — and instead attach their layout watch lazily on first read. The `emitted-runtime-types-exist` ratchet list is now empty and its owned-name pattern covers the Apple-flavoured engine names.

- [#3168](https://github.com/pyreon/pyreon/pull/3168) [`ddd9586`](https://github.com/pyreon/pyreon/commit/ddd95868e9a865face6c204559df037c2eadcf41) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Five defects in the native runtimes — a guard bypass, two crashes, and two threading faults

  The Swift/Kotlin sources that ship to devices had never been audited. Four of these five are the same shape: **the correct idiom already exists in this repo and one sibling did not adopt it.**

  **A COLD deep link bypassed every navigation guard.** `PyreonRouter.init` assigned the inbound path straight to `path`, and `allowNavigation` runs only from `push`/`replace` — so an app launched BY a URL arrived at that route with no guard run, while a warm link to the same route was gated. A visited web page doing `location.href = "myapp://admin/billing"` opened the app at `/admin/billing` with the auth guard never executed; this repo's own reference host is `exported` + `BROWSABLE`. The asymmetry is what hid it: an app tested by driving links into an already-running app looks correctly gated. A route's `beforeEnter` now runs on the initial path, falling back to root when refused.

  **The Swift crash reporter replaced the app's existing handler instead of chaining to it.** `NSSetUncaughtExceptionHandler` replaces, so an app that configures Crashlytics or Sentry first stopped receiving NSException reports the moment a view called `useCrashReporter()` — the dashboard goes quiet and nothing says why, and which handler won was a coin flip on initialisation order. The Kotlin twin has always chained, and its header states the rule: "a crash reporter that swallows the crash changes app behavior".

  **`openUrl` terminated the process on Android** for any URL nothing could handle. `startActivity` throws `ActivityNotFoundException`; the call was unguarded, so a `zoommtg://` link on a device without Zoom killed the app. The Swift half degraded gracefully, so one shared source crashed on exactly one target. It returns whether the URL opened, rather than swallowing — a caller that wants to fall back needs to know.

  **The debounce/throttle scheduler ran the user's callback off the main thread, on both targets.** `TimerTask.run` executes on the Timer's thread and an unstructured Swift `Task` does not inherit MainActor, so a debounced body — which writes signals — was an off-main Compose state write: `IllegalArgumentException: Detected multithreaded access to SnapshotStateObserver`, the exact crash two neighbouring files each document and each already fix by hopping to the main looper. This one is reachable through the default emit with no unusual host code. Both targets hop now, both guard the task map they were racing, and Kotlin shares one daemon timer instead of starting a thread per debounced callback and never cancelling it.

  **The deep-link listener released by position, not identity** (leak class A, both targets). A router that registered earlier and deallocated later cleared the slot belonging to the router that had replaced it — warm deep links then died silently for the session, and the next link was stashed for a router that might never be constructed.

  One thing was tried and reverted: re-validating the standing path when a global guard is registered. It closes the cold-link hole for global guards, but it makes adding a guard NAVIGATE — so `beforeEach { false }`, the ordinary "block navigation while saving" pattern, would eject the user from the page they are on. The package's own `testBeforeEachBlocksReplace` caught it. A guard is about transitions; applying it retroactively to the current location is a different and worse semantic. So a guard that must cover a cold deep link belongs on the route's `beforeEnter`, which is now said in the public doc rather than left to be discovered.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An unsized native `<WebView>` now defaults to 150 points tall on iOS and Android, matching the CSS default the web `<iframe>` falls back to. Before, it measured to its content. For a hosted chart or flow page whose body is `height: 100%`, that came out around 18dp inside a scrolling page, so the page had no room to lay out and taps landed on nothing. An explicit height still takes precedence.

- [#2752](https://github.com/pyreon/pyreon/pull/2752) [`e0e0dc0`](https://github.com/pyreon/pyreon/commit/e0e0dc066470e92066652ccbd739ae0d6e518c58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Eight README examples are now typechecked in CI.

  `check-doc-examples` only ever looked at `docs/src/content/docs/**`; package READMEs carry ~550 `ts`/`tsx` blocks and nothing verified any of them. The gate now walks package READMEs too, and each of these packages has one verified-clean example opted in with the `// @check` marker.

  Each was compiled before being marked, not marked and then debugged. No content changed — the marker is a comment inside the fence.

- [#3515](https://github.com/pyreon/pyreon/pull/3515) [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: closes five README/manifest gaps against shipped 0.52-cycle APIs, found by auditing every package README against its real exports.

  - **`@pyreon/core`** — `<Async>`, `use()` (already in the manifest but undocumented in the README) and `elementRef()` (missing from BOTH the README and the manifest) are now documented. `elementRef` gets a new manifest `api[]` entry with a real `mistakes` catalog, and the package `longExample` now demonstrates all three primitives so they surface in `llms-full.txt` / the MCP `api-reference` (the manifest's `longExample`, not `api[].example`, is what drives that section).
  - **`@pyreon/sync`** — the multiplatform pure-TS CRDT engine (`pyreonAdapter`, `PyreonCrdtAdapter`, `PyreonCrdtDoc`, `createActorId`, `connectPyreonSync`, `webSocketChannel`, `createNativeSyncHost`) shipped via [#2824](https://github.com/pyreon/pyreon/issues/2824)/[#3207](https://github.com/pyreon/pyreon/issues/3207) and was undocumented everywhere — the README's own roadmap table still implied only the Yjs engine had landed. Adds a "Multiplatform engine" README section, 7 new manifest `api[]` entries, and a roadmap row.
  - **`@pyreon/table`** — `createTableState` (the dependency-free, PMTC-lowerable table-state core) was documented in the manifest but absent from the README, which reads as TanStack-only. Adds a full section + a comparison table + a gotcha distinguishing it from `useTable`.
  - **`@pyreon/router`** — `safeRedirectLocation` / `classifyRedirectTarget` (public open-redirect-guard exports) get a short "Redirect-target security" subsection under `notFound() / redirect()`.
  - **`@pyreon/hooks`** — the README's "full surface" table-count line said "55 hooks across 7 categories" against a real 65 (the prose line three lines above it was correct and already guarded by `check-doc-claims`; this second, unguarded restatement of the same number silently drifted on its own). The table itself listed three hooks that do not exist (`useRootSize`, `useSpacing`, `useThemeValue`) and was missing 19 real ones across Interaction/Data (`useBluetooth`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useDeviceInfo`, `useCamera`, `useAudioRecorder`, `useWakeLock`, `useAppState`, `useCrashReporter`, `useAuth`, `useDatabase`, `useGeolocation`, `useMap`, `useWebSocket`, `useSecureStorage`, `usePush`, `usePayments`). The table is now a verified 1:1 match against `src/index.ts`'s real exports (programmatically diffed).
  - **`@pyreon/cli`** — `check-doc-claims` gains a guarded claim site for the hooks README's table-count line, closing the exact gap that let it drift silently: `packages/tools/cli/src/doctor/gates/doc-claims.ts`'s `hook export count` check previously only watched the prose line in that file, not this second restatement a few lines below it. Bisect-verified: reverting the new claim spec makes the new regression test fail with `expected +0 to be 1` (drift undetected); restored, it passes.
  - **`@pyreon/mcp`** — `api-reference.ts` regenerated (`bun run gen-docs`) from the `@pyreon/core` / `@pyreon/sync` manifest edits above; no hand edits.

  No runtime behavior changes in any package.

- [#2931](https://github.com/pyreon/pyreon/pull/2931) [`f904416`](https://github.com/pyreon/pyreon/commit/f9044167f2716c658cc8b68fa2c1bde763ce328e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Wire the secure-context diagnostic into every gated hook, and correct which hooks are gated.

  `https()` shipped with the diagnostic wired into three hooks — `useGeolocation`, `useShare`, `useWakeLock` — while the docs and changeset said "hooks that need a secure context now explain why they are unavailable", which reads as all of them. Five were silent: `useDeviceMotion`, `useAudioRecorder`, `useBluetooth`, `useClipboard`, `useNotifications`. All eight now report the cause.

  The list itself was also wrong in the other direction. Three hooks were described as secure-context-gated and are not: `useCamera` uses an `<input type="file" capture>` picker, which works over plain HTTP; `useSpeech` uses `speechSynthesis`, which is not gated (only SpeechRecognition is); and `usePush` is host-driven, with the app owning the PushManager flow. Warning for those would send someone to configure TLS for a problem TLS cannot fix, so they are deliberately excluded.

  A new static test (`secure-context-coverage.test.ts`) asserts the coverage in both directions: every hook that accesses a gated API must call `warnIfInsecureContext` with its own name, and the check is keyed on the API ACCESS rather than a hook-name list, so a mention in a comment does not count. It has to be static — the diagnostic fires only when `isSecureContext === false`, and a happy-dom suite is always a secure context, so no behavioural test can distinguish a wired hook from an unwired one.

- [#2940](https://github.com/pyreon/pyreon/pull/2940) [`b047088`](https://github.com/pyreon/pyreon/commit/b047088bb852d53f740802a3dd388890b03cc7f9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The secure-context diagnostic now also fires from a hook's capability accessor, not only when you try to use the API.

  It was wired at the bail paths — `acquire()`, `start()`, `copy()`. But the idiomatic shape branches on the capability instead:

  ```tsx
  <Show when={() => lock.supported()} fallback={<Unsupported />}>
  ```

  An app written that way is correct, degrades gracefully, and never reaches a bail path — so it never learned that the only thing wrong was the origin. That is the same silent dead end the diagnostic exists to remove. The four gated hooks exposing a capability accessor (`useDeviceMotion`, `useAudioRecorder`, `useBluetooth`, `useWakeLock`) now report from there too.

  Safe from an accessor because the warning is memoized per hook: a `supported()` read inside a render loop still produces exactly one line.

- [#3192](https://github.com/pyreon/pyreon/pull/3192) [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`useSecureStorage` and `useDatabase` shared their store across requests on the
  server.** Both back their web arm with a module-level `Map`, under comments that
  reason correctly about a browser — "the secret store is app-wide, like the
  Keychain it mirrors"; "module-scoped so reads and writes within one page agree".
  In a browser one process serves one user, so app-wide and page-wide are the same
  scope. On a server one process serves everyone, and both hooks reached that map
  under SSR: `useDatabase` mirrored into it _before_ its `isServer` early return
  and read from it, while `useSecureStorage` had no server branch at all.

  Verified by running the modules with no `document` — the real SSR arm, not a
  mock: a record inserted by one render came back to the next, and a session token
  written by one render was returned to the next verbatim.

  Both now have an inert server arm — reads empty, `write` returns `false`,
  nothing stored. That is chosen over a per-call map, which removes the leak but
  makes two components in one render disagree; inert is consistent for every
  caller and carries nothing across a request. It is also the honest answer: a
  localStorage/Keychain mirror has nothing to mirror on a server, and secrets
  needed there belong in the request context or the environment.

  Also repairs a security docblock in `@pyreon/server`: the server-island fragment
  renderer's SECURITY CONTRACT paragraph had been spliced into the middle of the
  preceding sentence, leaving both halves reading as fragments.

- [#3745](https://github.com/pyreon/pyreon/pull/3745) [`b735e04`](https://github.com/pyreon/pyreon/commit/b735e040674de13d31aa30913ff5a3896c2f8b90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `PyreonWebView`: a new opt-in `PyreonWebViewRendering.softwareLayer`
  flag. When set, it draws hosted WebViews on a software layer. The default is
  unchanged (hardware). It exists for GPU-less emulators. On the SwiftShader
  emulator, hardware WebViews intermittently leave the whole window unpainted,
  and instrumented tests set the flag in `@Before`.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native wire` never followed a re-export chain

  `resolveNativeSources` has a `transitiveScope: 'first-party'` option, documented
  as the thing that makes a re-export chain aggregate. **No caller ever passed
  it**, so the transitive walk never ran — a declared, dead option.

  The consequence is a consumer-facing build failure. `useSecureStorage` is
  exported by `@pyreon/hooks`, but its Kotlin runtime `PyreonSecureStorage` lives
  in `@pyreon/storage`. An app that declares hooks (and not storage) wired only
  hooks and failed a real `gradle assembleDebug` with
  `Unresolved reference 'PyreonSecureStorage'`.

  `wireApp` now passes it, which fixes the class rather than that one pair. It
  immediately resolved two more genuinely-missing wirings in the repo's own
  examples.

  `@pyreon/hooks` also now declares `@pyreon/storage`, which is the honest
  dependency: it re-exports a hook whose native runtime lives there.

- [#2863](https://github.com/pyreon/pyreon/pull/2863) [`2cf6f2a`](https://github.com/pyreon/pyreon/commit/2cf6f2a15fe3d07ba78669b79f3a5385a60b6088) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `https()` plugin — HTTPS for the dev server, so secure-context browser APIs can be tested on a real device.

  ```ts
  import { https } from '@pyreon/zero/server'
  plugins: [zero(), https({ lan: true })]
  ```

  **Not for localhost.** `http://localhost` is already a secure context. It exists because a phone reaches your dev server at `http://192.168.1.24:3000`, which is not — so `useCamera`, `useGeolocation`, `useDeviceMotion`, `useAudioRecorder`, `useSpeech`, `useBluetooth`, `useClipboard`, `useNotifications`, `usePush`, `useShare`, `useWakeLock`, service workers and `crypto.subtle` are all unavailable exactly where they most need testing. A laptop has no accelerometer.

  `lan: true` certifies this machine's network address **and** binds the server to it; certifying an address the server never binds to would produce a certificate nothing can reach.

  Certificates come from three tiers: `{ cert, key }` if supplied; a local `mkcert` CA if one is already installed and trusted (no browser warning); otherwise a self-signed certificate generated with zero dependencies, which works immediately behind a one-time interstitial. **Pyreon never installs a certificate authority** — a local CA key can mint a valid certificate for any domain, so trusting one is a deliberate user action (`mkcert -install`), not a side effect of adding a plugin. Custom hosts are supported; `*.localhost` resolves natively, and anything else has its `/etc/hosts` lines printed rather than written.

  Dev and preview only, HTTP/1.1 (Vite's dev server has not offered HTTP/2 since v3). The certificate is cached under `node_modules/.pyreon-https` and reissued when the host list changes or expiry approaches.

  `@pyreon/hooks` gains the matching diagnostic: hooks that need a secure context now explain why they are unavailable instead of silently reporting "unsupported". It fires only when `isSecureContext` is actually `false`, so it never blames TLS for an API the browser genuinely does not implement.

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`24178cc`](https://github.com/pyreon/pyreon/commit/24178cce182d38a6c58d4165222627a008d63976), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`8aeffe0`](https://github.com/pyreon/pyreon/commit/8aeffe09bf62ea08af1278c45ecdaf26d1a04cb6), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`dfdb7f4`](https://github.com/pyreon/pyreon/commit/dfdb7f4952d6f61dfe22fadab1e7bc31175d619f), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5a52b2b`](https://github.com/pyreon/pyreon/commit/5a52b2be1759fbb4fc5f2fb368217adf5ac6070a), [`073a94f`](https://github.com/pyreon/pyreon/commit/073a94f64f84da0d391a47d4fb3b769368455c0b), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/core@0.52.0
  - @pyreon/storage@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Minor Changes

- `usePush` and `usePayments` had no web halves — the fifth and sixth hooks (6c05ef0)
  with the resolvability gap `useGeolocation` / `useDatabase` / `useWebSocket`
  / `useAuth` had. With these two, **every hook in the compiler's
  `NATIVE_LOWERED_HOOKS` registry now has a web implementation** — the "one
  source, three targets" import contract holds for the full lowered surface.

  Both mirror their native containers (`PyreonPushNotifications` /
  `PyreonPayments`, Swift + Kotlin verified line-for-line): pure reactive state
  machines with an injected platform edge, which on these two services is not a
  convenience but the only correct shape — a push token arrives through the
  app's AppDelegate / FCM service natively and a service-worker subscription
  flow on web; a purchase resolves through StoreKit / Play Billing natively and
  Stripe / Payment Request on web. `start(register)` / `connect(register)` hand
  the app handler thunks that drive the pure transitions, exactly as native.

  The subtle native semantics are matched exactly and each has a test:
  `push.fail` keeps the prior token + notifications (stale-while-error) and
  only `tokenReceived` clears `error`; `push.start` never invokes `register`
  twice; `pay.purchase(id)` is a TOTAL no-op when not connected (it does not
  even enter the purchasing state — native guards before `purchaseStarted`);
  `pay.purchaseSucceeded` deliberately does NOT clear `error`. Members are live
  getters over signals with batched transitions; `error` narrows to
  `string | null` per the compiler's SERVICE_OPTIONAL_FIELDS contract.

  Bisect-verified: mutating the stale-while-error and unconnected-purchase
  guards fails exactly the specs that document them. Hook count 53 → 55 across
  every gated claim site.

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

- `useSecureStorage` is real on all three targets — the encrypted secret store (9590027)
  (iOS Keychain / Android Keystore AES-GCM / web in-memory), device-proven.

  The sub-capability was three-quarters missing: the PMTC emit was a warn-drop
  ("deferred v1"), the Kotlin runtime shipped no real backend (in-memory only,
  behind an app-injection requirement the compiler could not satisfy), and the
  web half did not exist, so the shared import resolved on neither web app.

  - **`@pyreon/native-runtime-kotlin`**: `KeystoreSecureBackend(context)` —
    AndroidKeyStore AES-256-GCM over app-private SharedPreferences (no new
    gradle dependency; androidx security-crypto is deprecated and wrapped
    exactly this surface) + a `PyreonSecureStorage(context)` factory, the
    `PyreonDatabase(context)` shape. Fail-closed reads (tampered/undecryptable
    → null).
  - **`@pyreon/native-runtime-swift` + `-kotlin` (BREAKING, pre-1.0)**:
    `write` is now KEY-FIRST — `write(key:value:)` / `write(key, value)`. The
    old `write(value, key)` order was a live hazard: both parameters are
    String, so a positional lowering of the natural TS call
    `sec.write('auth', token)` would have compiled with the arguments crossed
    and stored the secret under the wrong key.
  - **`@pyreon/native-compiler`**: `useSecureStorage()` lowers on both targets
    (Swift `PyreonSecureStorage()` Keychain default; Kotlin Context-threaded
    Keystore default); method calls emit with Swift labels
    (`write(key:value:)`), making a crossed positional call uncompilable.
    Validate stubs mirror the real key-first surface on both toolchains.
  - **`@pyreon/hooks`**: the web `useSecureStorage()` — a module-scoped
    in-memory store (the web has no OS secret store; persisting secrets to
    localStorage would be the exact bug the hook prevents), same key-first
    surface.

  Device-proven in router-demo and bisect-verified on both platforms by
  swapping the defaults to the in-memory backend: iOS's secret survives a
  genuine terminate+relaunch only with the real Keychain; Android's cold
  `PyreonSecureStorage(context)` decrypts the UI's write and the raw prefs
  value is asserted to be ciphertext, not plaintext (encryption at rest).

- `useDatabase` had no web half — and the kitchen-sink example imported it from a package that never exported it. (2334088)

  PMTC lowers `useDatabase()` to `PyreonDatabase` on both native targets and it is
  device-proven (file-backed, survives relaunch). There was no web
  implementation, no export, and no type anywhere in `packages/`.

  That is not hypothetical. `examples/native-counter-ios/src/Counter.tsx` — 19
  passing XCUITests — imported `useDatabase` from `@pyreon/primitives`, which does
  not export it. PMTC matches hook NAMES and never resolves imports, and that
  example is one of four with **no typechecked web sibling**, so nothing caught
  it. The flagship device-proven example was source no TypeScript build would
  accept. The import now points at `@pyreon/hooks`, where the implementation
  lives; the emit is byte-identical before and after on both targets, so the 19
  device tests provably cannot regress from the change.

  The API is SYNCHRONOUS because the native one is (`get` returns
  `PyreonRecord?`, not a promise). That rules out IndexedDB: its async API would
  force `await` into source compiling for three targets — the same shared-code
  break that made `@pyreon/form` non-shared. `localStorage` is the faithful
  analogue: synchronous, persistent across reloads, same read-modify-write
  semantics.

  A real bug surfaced during testing and is worth recording, because it is a
  storage failure a user would experience as data resurrection: the in-memory
  mirror (which exists so records still round-trip when persistence is blocked)
  was also consulted on a `localStorage` MISS. So after a user cleared site data,
  deleted records came back for the rest of the session. A miss is authoritative;
  the mirror is now used only when storage is genuinely unavailable.

  HONEST LIMITS, stated because a storage layer that quietly stops persisting is
  worse than one that never claimed to: ~5 MB per origin; values are strings on
  every target (the native `fields` is `[String: String]`), so callers serialise
  numbers and dates themselves; `find` is a linear scan, as it is natively.

- `useGeolocation` had no web half — the import did not resolve at all. (e610e59)

  PMTC has lowered `useGeolocation()` to `PyreonGeolocation` on both native
  targets since Phase 5, and the compiler's lowered-hook allowlist lists it. But
  there was no web implementation, no export, and no type anywhere in
  `packages/`, so `import { useGeolocation } from '@pyreon/hooks'` did not
  resolve and an app using it could not build for web.

  That made it native-only in practice while sitting alongside hooks that are
  genuinely shared — `useHaptics`, `useShare`, `useClipboard` and `useAppState`
  all ship web implementations. `useMap`, `usePush` and `usePayments` remain in
  that state; this closes the one with a straightforward browser equivalent
  (`navigator.geolocation.watchPosition`).

  The returned SHAPE is the contract, and it is not arbitrary: PMTC reads
  `geo.latitude` / `geo.start()` as MEMBERS on the native container, so the web
  object exposes exactly those names as getters over signals. Returning bare
  signals would force `geo.latitude()` on web and diverge from the native member
  read — the exact mismatch that made `@pyreon/form` non-shared. Verified by
  emitting this source through the native compiler and confirming the Swift and
  Kotlin output reads the right fields.

  HONEST SCOPE — the reactive reads (`latitude`/`longitude`/`accuracy`/`error`/
  `isTracking`) are shared on all three targets, but **`start()` is web + iOS
  only**. Kotlin's `PyreonGeolocation.start` takes a host closure because it has
  no default location transport, while Swift's is 0-arg — the same
  OkHttp-for-WebSocket asymmetry already tracked for `usePush`/`usePayments`. The
  API documents that on the member itself rather than burying it in a note.

  A position fix is delivered as ONE batched update: four bare `.set()` calls
  would fire up to four reactive passes per fix, and a consumer reading lat+lng
  could observe a TORN pair — a new latitude against the previous longitude, a
  coordinate that was never real. The `no-unbatched-updates` ratchet caught this.

  The watch is stopped on unmount; a leaked watch keeps GPS active and holds its
  callback closure alive, which the user cannot see.

- `useMap` had no web half, `map.moveTo(…)` did not compile on iOS, and the compiler advertised a field the runtime does not have. (f7541e0)

  Three defects, found by writing the component an author would write and checking
  BOTH targets.

  **1. No web half (`@pyreon/hooks`).** PMTC lowers `useMap()` to
  `PyreonMapState` on both native targets. The web half did not exist, so
  `import { useMap } from '@pyreon/hooks'` compiled for two targets and was
  unresolvable on the third — the fourth hook in this arc with that gap, after
  `useGeolocation`, `useDatabase` and `useWebSocket`. The compiler's own
  `lowered-hooks-typecheck` fixture already writes that import.

  The web half is STATE, not a renderer, exactly as `PyreonMapState` is: camera,
  markers, selection, nothing else. So it needs no mapping library and imposes no
  choice of one — feed `map.camera` / `map.markers` to Leaflet, MapLibre, Google
  Maps or an `<svg>`. Semantics are copied from the native container including the
  parts easy to get subtly wrong, each locked by a test: `addMarker` upserts by id
  and PRESERVES list position; `removeMarker` clears a selection pointing at it;
  `moveTo` keeps the current zoom when omitted (via `??`, since `||` would drop a
  legitimate zoom of 0); `selectedMarker` is DERIVED, never stored.

  **2. `map.moveTo(…)` and `map.removeMarker(…)` did not compile on Swift**
  (`@pyreon/native-compiler`). Swift labels arguments, the shared TS surface is
  positional, and the generic emit is positional — so the primary map API failed
  with `missing argument labels 'latitude:longitude:' in call`. Kotlin accepted
  the identical source, since named arguments are optional there.

  This is the SAME defect #2514 fixed for `PyreonDatabase`, which was fixed in a
  database-shaped way and so left every other service exposed. Rather than add a
  second special case, the table is now per-service-kind with full-positional
  labels — the database table's "labels after a leading unlabelled argument" shape
  cannot express `moveTo`, whose FIRST argument is labelled.

  Scope was ENUMERATED, not guessed: every `public func` in runtime-swift with a
  labelled parameter was listed, then each probed for reachability from the hook
  surface. `PyreonGeolocation.update` and the `PyreonWebSocket` internals are not
  on it, `selectMarker(_ id:)` is unlabelled natively, and `PyreonSecureStorage`
  is not lowered at all — so map was the only remaining reachable gap.

  **3. The service-optional table was wrong in BOTH directions.**

  A PHANTOM entry and a MISSING one, from the same mistake seen from opposite
  sides: the table was written from a pattern rather than from the runtimes.
  `{map.error}` failed swiftc with `value of type 'PyreonMapState' has no member
  'error'`. That entry was added in #2566 by generalising "every service container
  has an optional `error`" across the services without checking each runtime —
  my own over-generalisation, the same mistake documented for `@pyreon/rx`.
  `PyreonMapState` holds camera/markers/selection, performs no I/O and cannot
  fail. The entry is removed rather than the field added: an always-nil `error` on
  a container that cannot fail is dead surface, and if map gains I/O the field
  should arrive with the failure it reports. The web half has no `error` either,
  for the same reason.

  Bisect-verified: reverting the label path fails the three map specs while all
  four guards — unlabelled `selectMarker`, the over-long-call fallthrough, the
  unchanged database output, and Kotlin — stay green, proving they do not pass
  merely because of the fix. Verified end to end: the natural component compiles
  clean on both targets with zero warnings.

  The hooks manifest enumeration was also stale — bumped to 48 for
  `useGeolocation` without naming it — so both data hooks are now named.

  The MISSING half, found while auditing `useAuth`: `PyreonAuth` declares
  `error: Error?` (Swift) / `Throwable?` (Kotlin), and `auth` had no entry — so
  `{auth.error}` COMPILED and rendered `Optional("boom")` at runtime. Silent, and
  invisible to a typecheck gate by construction, which is why #2566 missed it
  while claiming to have covered "every optional field of every service
  container". That claim is corrected in the test file rather than quietly
  dropped.

  Sharp edge worth recording: before this fix the bare read rendered wrongly AND
  the workaround an author reaches for first, `{auth.error ?? ''}`, does not
  compile — Swift's `Error?` cannot be coalesced with a String. So both the
  natural form and its obvious repair were broken.

  Two residuals, stated rather than left to be discovered: `{auth.error ?? ''}`
  still fails (loudly — the coalesce path does not consult the field table), and
  `{auth.user?.name}` still renders `Optional(…)` because a nested optional CHAIN
  is not a direct service-field read. `{auth.user?.name ?? ''}` works. Neither is
  silent-and-wrong in the way `{auth.error}` was.

- `useWebSocket` had no web half — the third hook in this arc with that gap. (834523b)

  PMTC lowers `useWebSocket(url)` to `PyreonWebSocket` on BOTH native targets, and
  the emitters synthesize an implicit auto-connect on mount, so the hook was fully
  real on iOS and Android. On web it did not exist: no implementation, no export,
  no type anywhere outside `packages/native/`.

  That is the same failure `useGeolocation` and `useDatabase` had, for the same
  reason — PMTC matches hook NAMES and never resolves imports, so
  `import { useWebSocket } from '@pyreon/hooks'` compiles for two targets and is
  unresolvable on the third. The compiler's own `lowered-hooks-typecheck` fixture
  already writes exactly that import.

  Found by a systematic sweep rather than by stumbling into it: every hook in
  `NATIVE_LOWERED_HOOKS` was checked for a non-native implementation. `useAuth`,
  `useMap`, `useSecureStorage`, `usePayments` and `usePush` remain without one and
  are NOT fixed here.

  The surface mirrors `PyreonWebSocket` member for member — `lastMessage`,
  `messages`, `isConnected`, `error`, `connect`/`send`/`close` — because the point
  is that one component body reads the same fields on three targets. Verified, not
  assumed: the natural component compiles clean on both native targets with zero
  warnings, and `{ws.lastMessage}` emits
  `(ws.lastMessage).map { "\($0)" } ?? ""` rather than rendering
  `Optional("hi")` — the trap that bit `useGeolocation`'s `Double?`.

  `error` is a STRING, not an `Error`, to match what the native side can render
  and what the compiler's `SERVICE_OPTIONAL_FIELDS` types it as. Keeping the web
  type narrower than JS allows is what keeps one source valid everywhere.

  Fields are GETTERS over signals. A component body runs once, so returning
  resolved values would freeze every field at its mount value — the native
  `@Observable` / `mutableStateOf` fields do not behave that way.

  Three real bugs were written and then caught while building it, each locked by a
  test: a synchronous `new WebSocket(bad)` throw left the lifecycle flag stuck
  true so no later `connect()` could ever open (invalid URLs throw from the
  constructor rather than firing `onerror`); a frame arriving between `close()`
  and teardown could write into a disposed component's signals, so handlers are
  dropped BEFORE closing; and `send` guards on `readyState`, since a frame sent
  before `onopen` throws `InvalidStateError`.

  HONEST LIMITS, matching the native half rather than exceeding it: TEXT frames
  only (a binary frame is ignored, not stringified into data the native side
  could never produce); no automatic reconnect or backoff; and `messages` grows
  unbounded, exactly as `[String]` does natively.

  The hooks manifest enumeration was also stale — it had been bumped to 48 for
  `useGeolocation` without ever naming it, so the list no longer summed to its own
  count. Both data hooks are now named.

### Patch Changes

- `@pyreon/hooks`: add the missing SSR-guard coverage annotations to the native (3017511)
  hooks (`useAppState`, `useBiometrics`, `useDatabase`, `useFilePicker`,
  `useGeolocation`, `useImagePicker`). Comment-only — no runtime change. The arms
  they mark are unreachable from a node+happy-dom run, so they were counted
  against a threshold they could never satisfy in that environment; marking them
  is what lets the package hold a real 99% bar instead of quietly sitting under
  it. Ships alongside genuine new tests for the same hooks: the `useAppState`
  listener cleanup (leak class D), `useDatabase`'s persistence-degradation
  contracts, `useBiometrics`, and `useMap.setCamera`.

  `@pyreon/meta`: run its tests on vitest instead of `bun test`. All 149 tests
  already passed under vitest and the package already had a `vitest.config.ts` —
  only the `test` script was never switched, which meant it emitted Bun's coverage
  format and the coverage gate could not read it at all.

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

- `useFetch(url, { method, headers, body })` now reaches the wire on iOS and (25b5f5a)
  Android. Every field of that init object was previously read by nobody — the
  native parser only looked at the first argument — so both targets emitted a
  plain GET and an app asking for a POST silently performed the wrong verb with
  no diagnostic anywhere.

  Requests carrying a verb, headers or a body now lower to `PyreonHttp`, which
  had shipped on both runtimes with full verb support and nothing calling it:
  Swift had a live `URLSession` edge no emit reached, and Android had an executor
  interface whose real OkHttp implementation did not exist (`PyreonHttpOkHttp`,
  new here). A non-2xx now rejects rather than being handed to the JSON decoder,
  where it read as "the server sent bad JSON" instead of a 404. Values the
  compiler cannot bake — a computed method, a `JSON.stringify(...)` body — now
  WARN loudly instead of degrading to a GET.

  Two pre-existing breaks in the same container, both fixed here and both hidden
  by the fact that every existing example fetches an array and reads
  `data() ?? []`:

  - a single-object `data()?.field` read emitted `data.field` on Swift, which
    does not compile — the inference reported the container's `data` as
    non-optional even though the web hook, Swift and Kotlin all declare it
    optional, so the member emit stripped the `?.` the author wrote;
  - `error()` in call form inferred `unknown`, so `{f.error() ? … }` emitted a
    bare `Throwable?` as a Kotlin condition ("condition type mismatch").

  `@pyreon/hooks`: `useFetch` takes an optional second argument (`UseFetchInit` —
  `method` / `headers` / `body`), matching the native lowering.

  **`useFetch` decoding on Android now matches iOS.** kotlinx.serialization's
  default `Json` THROWS on a JSON key the target type does not declare; Swift's
  `JSONDecoder` silently ignores it. The emit used the bare default, so the same
  shared `useFetch<T>(url)` against the same server decoded fine on iOS and threw
  on Android the moment the response carried one extra field — i.e. against
  essentially every real API, since a server returning exactly the fields one
  client declares is the exception. Decoding now goes through
  `PyreonFetchJson` (`Json { ignoreUnknownKeys = true }`).

  This was PRE-EXISTING and is not limited to the new verb path — the plain GET
  path decoded the same way. It stayed invisible because the only device-proven
  fetch fixture is a hand-written `quotes.json` whose shape matches its type
  exactly; measured on a real emulator, a 200 response with one extra field
  raised `JsonDecodingException: Encountered an unknown key 'contentType'` while
  the identical iOS run passed.

  Deliberately scoped: `ignoreUnknownKeys` only. NOT `isLenient` (malformed JSON
  is a real error worth surfacing) and NOT `explicitNulls = false`.

- Updated dependencies:
  - @pyreon/reactivity@0.51.0
  - @pyreon/core@0.51.0

## 0.50.0

### Minor Changes

- [#2458](https://github.com/pyreon/pyreon/pull/2458) [`24df62e`](https://github.com/pyreon/pyreon/commit/24df62ee3e27d1cc624f627c1277fbed4866e91e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Focus-management hardening (audited a11y gaps):

  - **`useFocusTrap` upgraded to focus-scope quality.** Concurrent traps now form a scope STACK — one shared pair of document listeners, only the most recently activated trap whose container exists handles events, and deactivating/unmounting it reactivates the trap beneath (stacked modals no longer fight over the same Tab event). NEW focusin containment: a programmatic `.focus()` or mouse click that lands focus outside the container is recaptured back in (Tab-only trapping missed those escapes); the recapture is microtask-deferred and re-checked so a close flow that restores focus + unmounts in the same flush is never fought. `initialFocus: true` now prefers a `[data-autofocus]` descendant over the first tabbable. Existing call shapes (`useFocusTrap(getEl)`, positional `active`, options object) are unchanged.
  - **New `useInertOthers(getEl, options?)` hook** — applies the native `inert` attribute to every sibling subtree outside the given element (walking up to `document.body`), making `aria-modal="true"` actually true for sighted keyboard users AND assistive tech. Exact-restore on cleanup (elements that were already `inert` stay inert), per-element refcount so stacked overlays never un-inert what an outer overlay still needs, live regions (`[aria-live]`) skipped so announcements keep working, reactive application via a signal-backed getter.
  - `@pyreon/ui-primitives` `ModalBase` (private) now wires `useInertOthers` behind its open lifecycle and arms its focus trap in OPEN order.
  - `@pyreon/a11y` README: documents the shipped `<LiveRegion>` + `<SkipLink>` (previously absent) and the `<RouteAnnouncer>` ↔ `RouterView announceRouteChanges` double-announcement overlap.

- [#2413](https://github.com/pyreon/pyreon/pull/2413) [`c41e4f3`](https://github.com/pyreon/pyreon/commit/c41e4f3cc4084a2b7abbf2af92e9df1ef05791b6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - refactor(hooks,ui-core): make @pyreon/hooks independent of the ui-system layer

  `@pyreon/hooks` is a **fundamentals** package but depended on the **ui-system**
  layer (`@pyreon/styler` + `@pyreon/ui-core`), which inverted the layer order and
  dragged the whole styling layer into every hooks consumer. It is now fully
  independent — its only `@pyreon/*` deps are the `core` + `reactivity` peers.

  **Breaking** — three theme-reader hooks moved from `@pyreon/hooks` to
  `@pyreon/ui-core` (their natural home: they read the styler theme, and the
  ui-system now owns its theme hooks):

  - `useThemeValue` — import from `@pyreon/ui-core` instead of `@pyreon/hooks`
  - `useRootSize` — import from `@pyreon/ui-core`
  - `useSpacing` — import from `@pyreon/ui-core`

  `useThrottledCallback` stays in `@pyreon/hooks` (its `throttle` util is now
  inlined — identical leading+trailing behavior, no ui-core import). All other
  hooks are unchanged.

  This severs the last `fundamentals → ui-system` runtime dependency edge, a step
  toward making the ui-system and fundamentals layers mutually independent.

- [#2419](https://github.com/pyreon/pyreon/pull/2419) [`5bf6bfc`](https://github.com/pyreon/pyreon/commit/5bf6bfcc2ce0cc2749bc8fd5f8927d122aee6264) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useFilePicker()` — pick a document/file from the device.

  `pick()` returns a `Promise<string | null>` you `await`: a URI string for the
  picked file, or `null` when the user cancels (it never rejects). This is the
  document sibling of `useImagePicker` (any file — a PDF, a `.csv`, a `.zip` — not
  just photos) and the third async-result hook.

  ```tsx
  const files = useFilePicker()
  const status = signal<'idle' | 'picked' | 'cancelled'>('idle')

  <button onClick={async () => {
    const uri = await files.pick()
    status.set(uri === null ? 'cancelled' : 'picked')
  }}>Pick a file</button>
  ```

  Compare the result to `null` explicitly rather than testing it for truthiness —
  that is also the shape the multi-target compiler lowers to a native optional
  test.

  Web uses a hidden `<input type="file">` (no `accept` filter, so any file type)
  and resolves an object URL; the input is always detached once the pick settles.
  Under PMTC it lowers to `UIDocumentPickerViewController` (iOS) and the Storage
  Access Framework `OpenDocument` (Android).

  No storage permission is required on either native platform: both system pickers
  run out of process and hand back only the document the user chose, so there is no
  iOS entitlement and no Android runtime permission to request.

  The returned URI is an opaque, ephemeral, platform-shaped handle (`file://` temp
  copy on iOS, `content://` on Android, `blob:` on the web) — read it or upload it
  promptly rather than persisting it.

  Saving/exporting a file is a separate native flow on every platform and is
  intentionally out of scope here (a tracked follow-up).

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- [#2401](https://github.com/pyreon/pyreon/pull/2401) [`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move `useControllableState` to `@pyreon/core`, where it belongs.

  It is a PROPS primitive, not a hook: it reads a props accessor, owns no
  lifecycle, and is used in the same breath as core's `splitProps` — every
  consumer already wrote both imports side by side. It imports nothing but
  `signal`.

  Its previous home in `@pyreon/hooks` meant any package wanting the
  controlled/uncontrolled pattern had to depend on hooks — and hooks depends on
  `@pyreon/styler` + `@pyreon/ui-core`. That dragged the entire UI-system styling
  layer plus 40+ unrelated hooks (`useFetch`/`useHaptics`/`useShare`/…) into the
  consumer for ~20 lines. `@pyreon/elements` needs the pattern and sits BELOW
  those packages, so the edge would also have inverted the layering.

  `@pyreon/hooks` re-exports it, so its public API is unchanged — the same
  cross-layer idiom `@pyreon/core` already uses for reactivity's
  `isClient`/`isServer`. No consumer needs to change an import.

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/styler@0.49.0
  - @pyreon/ui-core@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Minor Changes

- [#2381](https://github.com/pyreon/pyreon/pull/2381) [`134e241`](https://github.com/pyreon/pyreon/commit/134e24118665ef44a7e4b7f030e02fbcde4f59fc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useImagePicker()` — pick an image from the device's photo library.

  `pick()` returns a `Promise<string | null>` you `await`: a URI string for the
  picked image, or `null` when the user cancels (it never rejects). This is the
  second async-result hook after `useBiometrics`.

  ```tsx
  const picker = useImagePicker()
  const status = signal<'idle' | 'picked' | 'cancelled'>('idle')

  <button onClick={async () => {
    const uri = await picker.pick()
    status.set(uri === null ? 'cancelled' : 'picked')
  }}>Pick a photo</button>
  ```

  Compare the result to `null` explicitly rather than testing it for truthiness —
  that is also the shape the multi-target compiler lowers to a native optional
  test.

  Web uses a hidden `<input type="file" accept="image/*">` and resolves an object
  URL; the input is always detached once the pick settles. Under PMTC it lowers to
  `PHPickerViewController` (iOS) and the Android Photo Picker (`PickVisualMedia`).

  No photo-library permission is required on either native platform: both system
  pickers run out of process and hand back only the asset the user chose, so there
  is no `Info.plist` usage description and no Android runtime permission to
  request.

  The returned URI is an opaque, ephemeral, platform-shaped handle (`file://` temp
  copy on iOS, `content://` on Android, `blob:` on the web) — hand it to an image
  view or an upload rather than persisting it.

### Patch Changes

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/styler@0.48.0
  - @pyreon/ui-core@0.48.0

## 0.47.0

### Minor Changes

- [#2344](https://github.com/pyreon/pyreon/pull/2344) [`ea704c5`](https://github.com/pyreon/pyreon/commit/ea704c55e23818dc187b703f072ffa1d60e000d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useBiometrics()` — a biometric authentication gate (Face ID / Touch ID on iOS `LAContext`, BiometricPrompt on Android, feature-detected on the web). The FIRST hook with an ASYNC RESULT: `authenticate(reason)` returns a `Promise<boolean>` you `await`. Under PMTC it lowers to the native biometric APIs and the async-await lowering wraps the awaiting handler in a Swift `Task { … }` / Kotlin `pyreonAsyncScope.launch { … }`. On the web v1 a real assertion is a WebAuthn ceremony (needs a server-issued challenge + a registered credential), so `authenticate` resolves `false` and `isAvailable()` feature-detects `window.PublicKeyCredential` — native is the primary target.

- [#2325](https://github.com/pyreon/pyreon/pull/2325) [`8820d2f`](https://github.com/pyreon/pyreon/commit/8820d2ffe144a60e4df3db9e15e6228ea714ac1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useAppState()` — a reactive app-lifecycle phase hook (`'active'` | `'inactive'` | `'background'`).

  On the web it tracks `document` visibility + focus; it also compiles to native via the Pyreon Multi-Target Compiler — `const state = useAppState()` lowers to a `PyreonAppState` container (SwiftUI `@Observable` on iOS via `UIApplication` lifecycle notifications, Compose `MutableState` on Android via an app-injected `ProcessLifecycleOwner` source), read as `state()` from one shared source. Use it to pause a live poll while backgrounded or dim UI while inactive.

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715)]:
  - @pyreon/core@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/styler@0.47.0
  - @pyreon/ui-core@0.47.0

## 0.46.0

### Minor Changes

- [#2257](https://github.com/pyreon/pyreon/pull/2257) [`182bcd2`](https://github.com/pyreon/pyreon/commit/182bcd29a6fcbebbd8a7b171da0d7e03a74d01a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(hooks): `useFocusTrap` gains an optional second argument — `active` (arm/disarm the trap reactively without unmounting, via a getter or the positional shorthand `useFocusTrap(getEl, () => isOpen())`) and `initialFocus` (move focus into the container on activation: `true` for the first tabbable, or a selector / element / getter; default off, backward-compatible). The focusable query is now spec-grade: it includes `contenteditable`, `audio`/`video[controls]`, and `details > summary`; filters `display:none` / `visibility:hidden` / `[hidden]` / `inert` / disabled / zero-size nodes (via `Element.checkVisibility` in real browsers); and orders positive-`tabindex` first. The trap now only acts while focus is inside its container, so nested traps no longer fight. Fully backward-compatible — the existing single-argument call is unchanged. Adds a real-Chromium browser test for the focus / Tab-cycling / visibility semantics happy-dom can't verify.

### Patch Changes

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2268](https://github.com/pyreon/pyreon/pull/2268) [`4a41603`](https://github.com/pyreon/pyreon/commit/4a41603158b79fb1303711aab4b2220e52d532b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(hooks): document the 25 hooks missing from the manifest api[] (20 → 45 — every
  public export is now documented). Each entry has a source-verified signature +
  summary + real foot-guns, read from the hook bodies: the reactive accessors
  (useMediaQuery / useColorScheme / useSizeClass / useReducedMotion / useOnline /
  useIntersection / usePrevious / useWindowResize / useToggle / useHover / useFocus)
  that must be CALLED and seed a pre-mount default (SSR first-render caveat); the
  theme-derived hooks (useRootSize / useSpacing / useThemeValue) that capture a
  NON-reactive snapshot; the callback hooks (useDebouncedCallback /
  useThrottledCallback / useInterval / useTimeout) that capture the callback ONCE
  despite "always latest" JSDoc; useScrollLock's module-level refcount; useToggle's
  object (not tuple) shape; and the imperative native hooks (useHaptics / useShare /
  useLinking / useNotifications) that no-op off-target. Does NOT change the hook COUNT
  (these exports already existed) — check-doc-claims 36 unaffected. Regenerates the
  MCP api-reference hooks region + snapshot (count 20 → 45). Docs/manifest only.
- Updated dependencies [[`3471a7f`](https://github.com/pyreon/pyreon/commit/3471a7fd609fc47c318aa06d206a6ed122f3c7fc), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/styler@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0
  - @pyreon/ui-core@0.46.0

## 0.45.0

### Minor Changes

- [#2191](https://github.com/pyreon/pyreon/pull/2191) [`8bd4301`](https://github.com/pyreon/pyreon/commit/8bd4301f104e4cf9e02f64fdef75194dfc9b35ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useLinking()` — open an external URL in the platform browser (`openUrl`). On the web it uses `window.open`; the PMTC native compiler lowers it to `PyreonLinking` on iOS (`UIApplication.shared.open`) and Android (`Intent.ACTION_VIEW`).

  The third imperative platform-API hook in the multiplatform (M3) track, reusing the recognition → emit → runtime pipeline from `useShare` (same Context + `startActivity` shape on Android). Behavioral R4: the counter example's iOS XCUITest asserts the app leaves the foreground when the Open button hands a URL to the OS.

- [#2196](https://github.com/pyreon/pyreon/pull/2196) [`428587b`](https://github.com/pyreon/pyreon/commit/428587b0379b286542e0f043c36a3b4901c391d3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useNotifications()` — post a LOCAL notification (`notify` / `requestPermission`). On the web it uses the Notification API; the PMTC native compiler lowers it to `PyreonNotifications` on iOS (`UNUserNotificationCenter`) and Android (`NotificationManager` + a channel; requires the `POST_NOTIFICATIONS` runtime permission on API 33+, which `NotificationManagerCompat` degrades gracefully without).

  The fourth imperative platform-API hook in the multiplatform (M3) track (distinct from `usePush`, which RECEIVES remote push). Reuses the recognition → emit → runtime pipeline from `useShare`. R4 is non-behavioral (the counter's iOS XCUITest asserts the Notify tap fires the call without crashing — a notification's permission prompt + auto-dismissing banner make a reliable behavioral springboard assert infeasible).

- [#2206](https://github.com/pyreon/pyreon/pull/2206) [`5f71146`](https://github.com/pyreon/pyreon/commit/5f711460bef5b6da84d19e0728e4297641a7b8e1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useSizeClass()` — the horizontal size-class read as `'compact' | 'regular'`, the cross-platform analog of SwiftUI's `horizontalSizeClass` and Android's width-based `WindowSizeClass`. `'regular'` is an expanded (tablet / landscape / split-view) width; `'compact'` is a phone-width column.

  On the web it tracks a `(min-width: 600px)` media query and updates reactively on resize / rotation. The PMTC native compiler lowers it to a pure environment read with **no runtime port** (same shape as `useColorScheme`): iOS `@Environment(\.horizontalSizeClass)`, Android `LocalConfiguration.current.screenWidthDp >= 600`.

  This is the M2.2 adaptive/tablet-layout foundation — the size-class READ; the size-class-driven layout primitive (Stack↔Inline) is a follow-up. R4 is behavioral and differentiating: the counter's iOS XCUITest asserts `Size: compact` on an iPhone Simulator, and the same suite asserts `Size: regular` on an iPad Simulator, proving the read reflects the real device environment.

### Patch Changes

- [#2185](https://github.com/pyreon/pyreon/pull/2185) [`d9b8af4`](https://github.com/pyreon/pyreon/commit/d9b8af4450615f0f6ed0ac58abcd4dca2f36ab97) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct 3 drifted `@pyreon/hooks` manifest `@example` blocks so they typecheck against the shipped export types, and gate-enforce them.

  - **`useFocusReturn`**: the sibling `useFocusTrap` call in the example passed 2 args but `useFocusTrap` takes one `(getEl)` — dropped the extra arg.
  - **`useBreakpoint`**: the signature + example claimed a flags object (`Signal<{ xs, sm, md, lg, xl }>` / `bp().md`), but the shipped hook returns `() => string` (the active breakpoint NAME accessor). Rewrote both (and the longExample comment) to compare `bp()` against a name.
  - **`useUpdateEffect`**: the signature + example used React's `(effect, deps)` shape, but the shipped hook is watch-style `(source, callback)`. Rewrote the api example and the longExample line to the real shape.

  `@pyreon/hooks` is removed from the `check-manifest-examples` gate's `NON_ENFORCED` list, so every hooks manifest example is now typecheck-enforced against the live exports (regenerated `@pyreon/mcp`'s api-reference accordingly). No runtime change.

- Updated dependencies []:
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/styler@0.45.0
  - @pyreon/ui-core@0.45.0

## 0.44.0

### Minor Changes

- [#2176](https://github.com/pyreon/pyreon/pull/2176) [`0288b44`](https://github.com/pyreon/pyreon/commit/0288b44f9a46e9d99c8fdece0e79ab9192976ec1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/hooks` excellence pass — 4 new hooks (36 → 40) + doc/impl drift eliminated.

  **New hooks** (each SSR-safe, self-cleaning, tested — happy-dom + true-node SSR arms):

  - **`useCounter(initial?, { min?, max? })`** — reactive numeric counter (`inc`/`dec`/`set`/`reset`), min/max clamping. The numeric companion to `useToggle`. Zero wrapper overhead over a raw signal, and the fastest counter primitive measured (1.36–1.62× vs Solid `createSignal` / Preact signals — see the new `bench:hooks`).
  - **`useWindowScroll()`** — reactive `{ x, y }` scroll offset (passive listener) + SSR-safe `scrollTo`.
  - **`useDocumentVisibility()`** — reactive Page Visibility (`'visible' | 'hidden'`) to pause work when the tab is hidden.
  - **`useIdle(timeoutMs?, opts?)`** — reactive user-idle detection; flips back on the next activity event.

  **Drift eliminated** — the shipped implementations were correct and consumer-validated, but the README + manifest + generated MCP `api-reference` had drifted to an aspirational, runtime-broken API. Docs now match the code:

  - `useControllableState` — `defaultValue` is a PLAIN value (was documented as a getter, which wouldn't typecheck).
  - `useEventListener` — signature is `(event, handler, options?, target?)` (was documented target-first); `target` is resolved once at setup (the "re-binds reactively" claim was false).
  - `useFocusTrap` — signature is `(getEl)`; it is ref-gated (inert while `getEl()` is null), with no `active` flag and no focus-return (that is the separate `useFocusReturn`).
  - `useInfiniteScroll` — returns `{ ref, triggered }` with `{ threshold, loading, hasMore, direction }` options (was documented as `{ sentinelRef, isLoading }` / `{ rootMargin, enabled }`).
  - `useClipboard` / `useDialog` — corrected return shapes (`copy` resolves `boolean`; `useDialog.open` is the state signal, openers are `show`/`showModal`).
  - Stale "(planned)" lint-rule caveat replaced with the shipped `pyreon/no-raw-addeventlistener` / `pyreon/no-raw-setinterval` rules.

  `useIsomorphicLayoutEffect` simplified (removed a no-op `isClient ? onMount : onMount` ternary — `onMount` is already isomorphic).

- [#2177](https://github.com/pyreon/pyreon/pull/2177) [`063e809`](https://github.com/pyreon/pyreon/commit/063e80999e7ec067fcd8b417d18e4c7c032da752) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useHaptics()` — a fire-and-forget haptic-feedback hook (`impact` / `notification` / `selection`). On the web it maps to `navigator.vibrate`; the PMTC native compiler lowers it to `PyreonHaptics` on iOS (UIImpactFeedbackGenerator / UINotificationFeedbackGenerator / UISelectionFeedbackGenerator) and Android (Compose `LocalHapticFeedback`). Web and Android are coarser than iOS — a documented platform difference.

  This is the first imperative platform-API hook in the multiplatform (M3) track, establishing the recognition → emit → runtime pipeline the remaining platform hooks reuse. Device-proven on an iOS Simulator (the counter's increment tap fires `impact("light")` without crashing) and the Android device gate.

- [#2183](https://github.com/pyreon/pyreon/pull/2183) [`922d3c2`](https://github.com/pyreon/pyreon/commit/922d3c28200c547239b13139cc1ad00c752896d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useShare()` — invoke the platform share sheet (`text` / `url` / `textUrl` / `canShare`). On the web it uses the Web Share API (`navigator.share`); the PMTC native compiler lowers it to `PyreonShare` on iOS (`UIActivityViewController` presented from the key window) and Android (`Intent.createChooser(ACTION_SEND)`). Android shares URLs as text (its basic share intent is text-based) — a documented platform difference from iOS's typed URL items.

  The second imperative platform-API hook in the multiplatform (M3) track, reusing the recognition → emit → runtime pipeline from `useHaptics`. Unlike haptics, sharing is OBSERVABLE — the counter example's iOS XCUITest asserts the system share sheet appears when the Share button is tapped (a behavioral R4).

### Patch Changes

- Updated dependencies [[`8527892`](https://github.com/pyreon/pyreon/commit/85278924ecba5059e3aadcca10fc63752dfa3f90), [`da1f628`](https://github.com/pyreon/pyreon/commit/da1f6282c42e42018aa15c92337df1badc185143), [`d0bd1d8`](https://github.com/pyreon/pyreon/commit/d0bd1d8a771fd8442e242f4e089440e606f88d6f), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/styler@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/ui-core@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/styler@0.43.1
  - @pyreon/ui-core@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/styler@0.43.0
  - @pyreon/ui-core@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0
  - @pyreon/styler@0.42.0
  - @pyreon/ui-core@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies [[`3ebf924`](https://github.com/pyreon/pyreon/commit/3ebf924cff00ed5bfeb0a099f66f578409fe4c18)]:
  - @pyreon/styler@0.41.2
  - @pyreon/ui-core@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies [[`12ce8e7`](https://github.com/pyreon/pyreon/commit/12ce8e72ffeff8b692db698301431674f7f87c40)]:
  - @pyreon/styler@0.41.1
  - @pyreon/ui-core@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/styler@0.41.0
  - @pyreon/ui-core@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0
  - @pyreon/styler@0.40.0
  - @pyreon/ui-core@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0
  - @pyreon/styler@0.39.0
  - @pyreon/ui-core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668), [`448b689`](https://github.com/pyreon/pyreon/commit/448b689cfd0a9346c13aa1f836a2467bb12d4fcb)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/styler@0.38.0
  - @pyreon/core@0.38.0
  - @pyreon/ui-core@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/styler@0.37.1
  - @pyreon/ui-core@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/styler@0.37.0
  - @pyreon/ui-core@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/styler@0.36.0
  - @pyreon/ui-core@0.36.0

## 0.35.0

### Minor Changes

- [#1801](https://github.com/pyreon/pyreon/pull/1801) [`bb024a2`](https://github.com/pyreon/pyreon/commit/bb024a277b488b915cb982d99b76e7853e62c7b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useFocusReturn(isOpen, options?)` — the companion to `useFocusTrap`. It captures the focused element (the trigger) when `isOpen()` flips true and restores focus to it when `isOpen()` flips false, so keyboard and screen-reader users return to where they were when an overlay closes instead of the top of the page. Pass `options.returnTo` to override the restore target (useful when the trigger may have unmounted). SSR-safe (no-op on the server) and self-cleaning.

### Patch Changes

- Updated dependencies [[`97fa631`](https://github.com/pyreon/pyreon/commit/97fa6312304951e8cfd24fb8f0f405f94dc609db), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`3d47b98`](https://github.com/pyreon/pyreon/commit/3d47b987d244be4ad6b5453cd07ed39be85427bf)]:
  - @pyreon/styler@0.35.0
  - @pyreon/ui-core@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- [#1611](https://github.com/pyreon/pyreon/pull/1611) [`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal coverage hardening — documented `v8 ignore`s for genuinely-unreachable
  defensive guards (deepMerge's non-plain-input safety net, the plain-mode
  `config.state ?? {}` fallback that `model()` rejects upstream, the
  `snapshotValue` meta-guard already gated by `isModelInstance`, the nested-walk
  `applyPatch` non-instance guard) + a test for the `onValidationError`-suppressed
  patch path. No behavior change. Branches → 98.85%, S/F/L → 100%.
- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65), [`3c6b8fd`](https://github.com/pyreon/pyreon/commit/3c6b8fd19805f2e41b9aa19929845ae9e3262f74)]:
  - @pyreon/reactivity@0.34.0
  - @pyreon/core@0.34.0
  - @pyreon/styler@0.34.0
  - @pyreon/ui-core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.32.0

### Minor Changes

- [#1526](https://github.com/pyreon/pyreon/pull/1526) [`099f574`](https://github.com/pyreon/pyreon/commit/099f5746a8069326e9dccf5c46c405afa2220e46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Multiplatform `useFetch` lands end-to-end. `@pyreon/hooks` gains the web half — a thin reactive JSON fetch (`{ data, error, isPending, refetch }` signals) matching the contract PMTC compiles to native `PyreonFetch` containers; abort-safe on refetch/unmount (stale responses can never clobber fresh ones). Native compiler: `??` nullish coalescing lowers to Swift `??` / Kotlin Elvis `?:`; fetch-field call reads (`quotes.data()`) rewrite to property/`.value` reads; computeds over fetch data infer the decoded type (was `Any`); synthesized Kotlin data classes carry `@Serializable` (inline object types in fetch generics previously failed real kotlinx-serialization builds); `<Text>`/`<Heading>` thread `data-testid` to `.accessibilityIdentifier` / `Modifier.testTag` on BOTH targets (third instance of the device-found tag-drop class — the Android tasks Espresso failure's root cause).

### Patch Changes

- [#1503](https://github.com/pyreon/pyreon/pull/1503) [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add canonical runtime environment flags `isServer` / `isClient` to `@pyreon/reactivity` (re-exported from `@pyreon/core`).

  `isServer` is `typeof document === 'undefined'` — the most reliable "is there a DOM" discriminator (more correct than `typeof window`, which misreports Deno and polyfilled Node). Plain runtime constants, evaluated once at module load: correct in every runtime with zero bundler configuration. Use them for small environment guards (module-level singletons, lazy globals, render output that differs server vs client); for heavy server-only code prefer a `/server` subpath export, and for DOM access inside a component prefer `onMount` / `effect` (which never run during SSR).

  Internally, this replaces seven hand-rolled `typeof window` / `typeof document` env consts across `router`, `hooks`, `url-state`, `elements`, `ui-core`, and `styler` with the single primitive — removing the drift (the copies disagreed on `window` vs `document`) and the inconsistency. Behavior is unchanged in browsers and Node; the `window` → `document` switch is a strict improvement for Deno / Web Workers.

  `@pyreon/lint`'s `no-window-in-ssr` rule now recognises an imported `isClient` / `isServer` (or `isBrowser` / `isSSR`) as an SSR guard — but only when imported from `@pyreon/reactivity` or `@pyreon/core`, so `if (isClient) window.x` / `if (isServer) return` / `if (!isClient) return` are clean while a same-named local `const isBrowser = true` or a foreign-source import stays flagged.

- [#1534](https://github.com/pyreon/pyreon/pull/1534) [`3f551b5`](https://github.com/pyreon/pyreon/commit/3f551b5187511a3325d426fcad7696d2cc530e09) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: replace hand-rolled `typeof window/document` environment checks with the canonical `isServer` / `isClient` primitives from `@pyreon/reactivity`.

  - **@pyreon/hooks** (7 sites): `useWindowResize`, `useBreakpoint`, `useScrollLock`, `useIsomorphicLayoutEffect`, `useInfiniteScroll`.
  - **@pyreon/dnd** (5 sites): the SSR-guard early-returns in `useDraggable`, `useDroppable`, `useSortable`, `useFileDrop`, `useDragMonitor`.

  Behavior is identical — `isServer`/`isClient` are defined as `typeof document {===,!==} 'undefined'` — but the framework now uses its own primitive instead of dogfooding the pattern its own lint rule (`pyreon/prefer-isserver`) flags. No public API change.

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`ae3c3fd`](https://github.com/pyreon/pyreon/commit/ae3c3fd529250e7211657e4283fb5e6c3246bf00)]:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/styler@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.29.0

### Patch Changes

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

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`f4ea1a1`](https://github.com/pyreon/pyreon/commit/f4ea1a1e5af38b37b4eb2feb14f4594e3c3c3482), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.28.1

### Patch Changes

- [#1214](https://github.com/pyreon/pyreon/pull/1214) [`b6ad934`](https://github.com/pyreon/pyreon/commit/b6ad934a63fc481b7662ba67925e1bbb0d9aed79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(hooks): cover onUnmount cleanup paths across 7 hooks — 94.9 → 96.39

  Adds `cleanup-paths-coverage.test.ts` that captures `onUnmount` callbacks
  via a vitest mock, runs each hook, manually invokes the captured cleanup,
  and asserts the cleanup side-effect (event listener removed, timer
  cleared, throttle/debounce cancelled, effect stopped) actually happened.

  Covers previously-uncovered cleanup bodies in `useEventListener`,
  `useThrottledCallback`, `useDebouncedCallback`, `useTimeout`,
  `useUpdateEffect`, plus the `useThemeValue` no-theme guard and
  `useDebouncedValue` timer-clear path.

  Hooks 94.9% → 96.39%; threshold bumped 94 → 95.

- [#1265](https://github.com/pyreon/pyreon/pull/1265) [`599e184`](https://github.com/pyreon/pyreon/commit/599e184941d6251affa85946a54bd1d5fce65bb3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift branches coverage 83.25% → 85.16%. Add 5 SSR-fallback tests (useThemeValue no-context, useOnline SSR, useEventListener SSR no-op, useClipboard SSR + clipboard-rejection). Bump `branches` threshold 75 → 85, `lines` 94 → 95. **Removes** the BELOW_FLOOR_EXEMPTIONS entry — package now meets all floors.

- [#1291](https://github.com/pyreon/pyreon/pull/1291) [`aa74128`](https://github.com/pyreon/pyreon/commit/aa741283b2d6e971aff9be8361bb9e632188855e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift branch coverage 85.16% → 96.49%. Annotated structurally-unreachable defensive paths with `/* v8 ignore */`: SSR/`typeof window/document` guards across `useBreakpoint` / `useScrollLock` / `useWindowResize` / `useIsomorphicLayoutEffect`; `Intl` fallback in `useTimeAgo.defaultFormatter`; defensive timer/cleanup state checks in `useClipboard` / `useDialog` / `useDebouncedValue`; theme-falsy guard in `useThemeValue`. Bumped vitest `branches: 85 → 95`.

- Updated dependencies [[`ad5bd29`](https://github.com/pyreon/pyreon/commit/ad5bd29dbed3ee0517bddf63ff839c427bfd7edf), [`e975f3a`](https://github.com/pyreon/pyreon/commit/e975f3aa9a5ca0fa7983c8f4fa47c412cea7d735), [`4058727`](https://github.com/pyreon/pyreon/commit/40587271deeb30f968dcf297ee7781e2993ca1e8), [`cb4e2e6`](https://github.com/pyreon/pyreon/commit/cb4e2e6e96de147089fd80ba782152865ec6695a)]:
  - @pyreon/ui-core@0.28.1
  - @pyreon/styler@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/styler@0.27.1
  - @pyreon/ui-core@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/styler@0.26.3
  - @pyreon/ui-core@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/styler@0.26.2
  - @pyreon/ui-core@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies [[`487f1aa`](https://github.com/pyreon/pyreon/commit/487f1aa56e3b10746366f17deff2f4ba4cae827b), [`5af2864`](https://github.com/pyreon/pyreon/commit/5af28641ab1ad31a0c3feaf1c6a95163e83935d3)]:
  - @pyreon/styler@0.26.1
  - @pyreon/ui-core@0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [[`448073c`](https://github.com/pyreon/pyreon/commit/448073c3066bda0e54c71d85cf6bcfebc148a6f0), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/styler@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/ui-core@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf), [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/reactivity@0.25.1
  - @pyreon/core@0.25.1
  - @pyreon/styler@0.25.1
  - @pyreon/ui-core@0.25.1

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
  - @pyreon/ui-core@0.25.0
  - @pyreon/styler@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/reactivity@0.24.6
  - @pyreon/styler@0.24.6
  - @pyreon/ui-core@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/reactivity@0.24.5
  - @pyreon/styler@0.24.5
  - @pyreon/ui-core@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/styler@0.24.4
  - @pyreon/ui-core@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies [[`b5b87ab`](https://github.com/pyreon/pyreon/commit/b5b87abd2dcdf315260595b3f0b6d3908789c1fb)]:
  - @pyreon/ui-core@0.24.3
  - @pyreon/core@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/styler@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/reactivity@0.24.2
  - @pyreon/styler@0.24.2
  - @pyreon/ui-core@0.24.2

## 0.24.1

### Patch Changes

- [#793](https://github.com/pyreon/pyreon/pull/793) [`e39d2c2`](https://github.com/pyreon/pyreon/commit/e39d2c2699ea5108bec76188ff66819a507ebab9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(ui-system): port vitus-labs perf cleanups — measured net wins only

  Mirror the structural cleanups from vitus-labs/ui-system PRs [#244](https://github.com/pyreon/pyreon/issues/244) → [#254](https://github.com/pyreon/pyreon/issues/254)
  across Pyreon's ui-system. Each port carries an inline comment naming the
  source commit + the upstream-measured delta.

  **Policy: only ports that show measurably better under Pyreon's runtime
  were kept.** Two upstream changes were measured neutral/worse here and
  deliberately reverted:

  - `styler.hashUpdate` 4-char unroll — measured +1.6% short / +2.1% long
    under Bun (both inside the ±2% JIT noise band). Reverted to the simple
    single-char loop.
  - `elements.Iterator` filterValidItems + detectKind fusion — measured
    -16.3% on a 20-item all-valid complex list (V8's `.filter()` is
    hyper-optimized for arrays with primitive predicates; manual fusion
    loses for small all-valid inputs). Reverted to the two-pass shape.

  **Measured wins** (paired before/after micro-bench via
  `bun scripts/perf/port-vitus-labs-bench.ts`, Bun 1.3.13, 3 warmup + 7
  timed runs, report median):

  - `styler.CSSResult._staticResolved` cache (8 repeats): **+85.3%**
  - `attrs.removeUndefinedProps` (10-prop input): **+77.4%**
  - `unistyle.shouldNormalize` (5-key static): **+66.0%**
  - `rocketstyle.pickStyledAttrs` (10-prop input): **+64.4%**
  - `hooks.useBreakpoint buildSortedBpTuples` (5-bp): **+46.5%**
  - `unistyle.createMediaQueries` (5-bp theme): **+31.7%**
  - `unistyle.alignContent isReverted` (mixed): **+30.0%**
  - `unistyle.shallowEqual` (5-key equal): **+27.4%**
  - `elements.Overlay click-close check`: **+20.5%**
  - `styler.HTML_PROPS Set→null-proto-obj` (5-key mix): **+8.3%**
  - `styler.splitRules charCodeAt vs str[i]`: **+8.0%**

  Plus 6 structural cleanups (no perf claim, allocation reductions only):

  - `styler.globalStyle` length-check vs `.trim()`
  - `unistyle.normalizeTheme` / `transformTheme` for-in (drops
    Object.entries tuple-array allocations)
  - `rocketstyle` `PSEUDO_AND_META_KEYS` module-scope hoist (per-definition
    allocation removed)
  - `rocketstyle.getThemeByMode` recursive for-in
  - `coolgrid.useGridContext` direct prop access (drops `pickThemeProps`
    wrapper — 2 `get()` calls saved per render)
  - `elements.Text` ternary tag assignment (drops `renderContent` closure)

  **Behavioural lock-in tests** (ported from vitus-labs `60fc25c1`, 8 new
  specs in `@pyreon/styler`):

  - `CSSResult._isDynamic` memoization: populate-on-first / cache-on-
    subsequent (values-mutation sentinel) / nested-propagation.
  - `CSSResult._staticResolved` cache: populate-on-first / cache-hit-via-
    sentinel / no-cache-for-dynamic / fallthrough-when-unclassified.
  - LRU-2 cacheRef test was React-specific and not ported (Pyreon uses
    signals, not React refs).

  **Bisect-verified-with-restore**:

  - Disabled `_isDynamic` cache → `× returns cached result on subsequent
    calls without rescanning values` fires; restored → 425/425 pass.
  - Disabled `_staticResolved` cache → 2 lock-in specs fire; restored →
    425/425 pass.

  **Honest framing**: micro-benches isolate ONE hot path under tight loops;
  real-app aggregate deltas are smaller because each path is 1-10% of
  per-component mount-time, not 100%. Real-app benchmark
  (`examples/benchmark/`) NOT re-run for this PR — the proof here is
  per-function structural wins, not a real-app headline number.

  **Verification**:

  - 1832 tests pass: styler 425 (+8 lock-ins) + unistyle 240 + rocketstyle
    290 + attrs 89 + coolgrid 106 + elements 463 + hooks 219.
  - Browser smokes: elements 16, styler 12, rocketstyle 12, unistyle 6,
    coolgrid 7 — all pass.
  - lint, typecheck, gen-docs --check, check-doc-claims, check-manifest-
    depth, check-distribution, check-bundle-budgets: all green.

- Updated dependencies [[`e39d2c2`](https://github.com/pyreon/pyreon/commit/e39d2c2699ea5108bec76188ff66819a507ebab9)]:
  - @pyreon/styler@0.24.1
  - @pyreon/core@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/ui-core@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd)]:
  - @pyreon/core@0.24.0
  - @pyreon/reactivity@0.24.0
  - @pyreon/styler@0.24.0
  - @pyreon/ui-core@0.24.0

## 0.23.0

### Patch Changes

- [#730](https://github.com/pyreon/pyreon/pull/730) [`053c0a8`](https://github.com/pyreon/pyreon/commit/053c0a86d36b538489f1a0dd29561317eaa78c2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(fundamentals): three correctness/leak bugs surfaced by the post-[#725](https://github.com/pyreon/pyreon/issues/725)/[#729](https://github.com/pyreon/pyreon/issues/729) leak-class sweep

  Audit pass across all 22 `@pyreon/*` fundamentals packages for the same patterns that drove [#725](https://github.com/pyreon/pyreon/issues/725) (position-based pop on a shared module-level stack) and [#729](https://github.com/pyreon/pyreon/issues/729) (sibling-unmount LIFO violation). Found 3 verified bugs in 2 packages (`@pyreon/hooks`, `@pyreon/storage`) plus one Class-F adjacent in `@pyreon/charts`. Each is bisect-verified or code-verified at source; each ships with an honest test or a clear in-source rationale.

  ### 1. `@pyreon/hooks` — `useDialog` crashes on unmount

  The ref callback typed its parameter as `(el: HTMLDialogElement) => void`. Pyreon's `RefCallback<T>` contract: refs fire with the element on mount AND with `null` on unmount. The pre-fix body unconditionally called `el.addEventListener('close', handler)` after assigning `dialogEl = el`, so when the ref fired with `null` on unmount, `null.addEventListener` threw `TypeError: Cannot read properties of null (reading 'addEventListener')`. Every consumer of `useDialog` crashed on unmount.

  Fix: ref param typed `HTMLDialogElement | null`; null path cleans up the previous binding and early-returns before the addEventListener call. Regression test in `useDialog.test.ts` bisect-verified: revert → `expected [Function] to not throw an error but 'TypeError: Cannot read properties of null'` was thrown; restored → pass.

  ### 2. `@pyreon/storage` — cross-tab listener detached when one consumer of N calls `.remove()`

  The `useStorage` cross-tab listener was retained ONCE per unique-key signal creation, NOT per consumer. Same-key cached returns skipped the retain. `.remove()` always released — driving the refcount below the actual consumer count.

  Real-app symptom: N components each call `useStorage('theme', 'light')`. They all share the same cached signal (correct). One component calls `.remove()` (clear storage, reset to default). The cross-tab listener is detached AND the registry entry is deleted. Now cross-tab `storage` events for 'theme' don't reach the surviving N-1 consumers — they're silently orphaned from the cross-tab pipeline.

  Fix:

  - Same-key cached returns ALSO retain the cross-tab listener (refcount now matches consumer count).
  - `.remove()` no longer deletes the registry entry — keeps it so the listener's dispatch table remains intact for surviving consumers. The registry entry is small (one Map entry per key); the residual cost is negligible vs silently breaking cross-tab sync.

  Regression test in new `cross-tab-refcount.test.ts` — bisect-verified: revert → `Expected: "dark", Received: "light"` (surviving consumer never received the cross-tab event); restored → pass.

  NOT fixed in this PR (deliberate scope): `.remove()` idempotency from the same consumer. Currently `t.remove(); t.remove()` double-releases the refcount. The fix requires per-consumer disposal state (separate wrapper per `useStorage` call), which is a larger refactor.

  ### 3. `@pyreon/charts` + `@pyreon/storage` — rejected dynamic-import / IndexedDB-open cached forever (Class F)

  Both `@pyreon/charts/src/loader.ts:loadAndRegister` and `@pyreon/storage/src/indexed-db.ts:openDB` cached `loader().then(...)` (resp. `new Promise(...)`) in a module-level `Map<string, Promise<...>>` keyed by module name / db key. Without a `.catch` clearing the entry on rejection, a single transient failure (CDN blip during initial chart render, IndexedDB quota exceeded) cached the rejected promise FOREVER — every subsequent retry of the same key returned the same cached rejection until page reload.

  Memory cost: bounded by ~50 module keys (charts) or unique `(dbName, storeName)` pairs (storage). Functional cost: the affected feature is permanently broken until reload.

  Fix: `.catch(err => { inflight.delete(key); throw err })` (same shape in both files). The `.catch` re-throws so this attempt's caller still sees the original error; subsequent retries get a fresh import / open attempt.

  Code-verified at source; no dedicated regression test in this PR (requires either mocked dynamic-import infra for charts, or a fake-indexeddb harness for storage — separable follow-ups).

  ### Audit byproducts (NOT fixed in this PR)
  - `@pyreon/code` `<CodeEditor>` component does not call `instance.dispose()` on unmount. Could be a design choice (user owns lifecycle since `instance` is an external prop) OR a documentation gap. Worth deciding deliberately, not bundled here.
  - `@pyreon/state-tree` `_hookRegistry` accepts dynamic IDs without bound — would leak if app generates IDs at runtime (uncommon — typical usage is static IDs).
  - `@pyreon/url-state` per-instance popstate listeners (no shared registry like storage has) — inefficient at scale but not a leak.
  - `@pyreon/rx` `distinct` / `scan` effects do not expose `dispose` while `debounce` / `throttle` do — minor API inconsistency only matters in out-of-component usage.

  All separately filed-worthy; deliberately scoped out of this PR.

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/reactivity@0.23.0
  - @pyreon/styler@0.23.0
  - @pyreon/ui-core@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/styler@0.22.0
  - @pyreon/ui-core@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/styler@0.21.0
  - @pyreon/ui-core@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/styler@0.20.0
  - @pyreon/core@0.20.0
  - @pyreon/ui-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838), [`5431467`](https://github.com/pyreon/pyreon/commit/5431467ac41ccd1374359120b3e71f4af5d6745e)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/core@0.19.0
  - @pyreon/styler@0.19.0
  - @pyreon/ui-core@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.18.0
  - @pyreon/reactivity@0.18.0
  - @pyreon/styler@0.18.0
  - @pyreon/ui-core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/styler@0.17.0
  - @pyreon/ui-core@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8), [`53b230c`](https://github.com/pyreon/pyreon/commit/53b230cc9715129af0088da516f572e6572a2117), [`3b61ea9`](https://github.com/pyreon/pyreon/commit/3b61ea986e45fa5c4560d766532123276033abb8)]:
  - @pyreon/core@0.16.0
  - @pyreon/styler@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/ui-core@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.14.0
  - @pyreon/reactivity@0.14.0
  - @pyreon/styler@0.14.0
  - @pyreon/ui-core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/styler@0.13.0
  - @pyreon/ui-core@0.13.0
  - @pyreon/core@0.13.0
  - @pyreon/reactivity@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.15
  - @pyreon/reactivity@0.12.15
  - @pyreon/styler@0.12.15
  - @pyreon/ui-core@0.12.15

## 0.12.14

### Patch Changes

- [#234](https://github.com/pyreon/pyreon/pull/234) [`a8ab19d`](https://github.com/pyreon/pyreon/commit/a8ab19d2db8b764f3643f2fa50f721727b8ba0d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks anti-pattern cleanup + lint rule precision improvements

  `@pyreon/hooks`:

  - `useClipboard`: batch `text.set()` + `copied.set()` in the success branch so
    subscribers reading both see one update, not two. Added
    `typeof navigator === 'undefined'` early-return in `copy()` for SSR safety.
  - `useBreakpoint`, `useFocusTrap`, `useWindowResize`: listeners moved INSIDE
    `onMount` (co-located with their `window`/`document` registration) and
    cleanup returned from `onMount` instead of using a separate `onUnmount`
    call. Matches the Pyreon convention that `onMount` accepts a cleanup
    return value.
  - `useInfiniteScroll.setup()` and `useScrollLock.lock()/unlock()`: added
    `typeof document === 'undefined'` early-returns to make the SSR-safety
    contract explicit at the callsite (previously relied on ref-callbacks never
    firing on the server — brittle).

  `@pyreon/lint` — `no-window-in-ssr` rule precision (fewer false positives,
  fewer silent false negatives):

  - Track `typeof X` expressions via `UnaryExpression` enter/exit depth instead
    of the inert `parent.operator === 'typeof'` check (oxc's visitor does NOT
    pass `parent`).
  - Skip member-expression property names (`x.addEventListener`),
    object-property keys (`{ document: 1 }`), and import-specifier names via
    WeakSet pre-marking, for the same reason.
  - Skip TypeScript type-position nodes (`let x: Window`, `type T = Document`,
    etc.) via `TSTypeAnnotation`/`TSTypeReference`/`TSTypeAliasDeclaration`/
    `TSInterfaceDeclaration`/`TSTypeParameter` depth counter — type refs are
    erased at compile time, not runtime accesses.
  - Recognise `const isBrowser = typeof window !== 'undefined'` idiom: `if
    (isBrowser) { … }` is now treated the same as `if (typeof window !==
    'undefined') { … }`.
  - Recognise early-return-on-typeof guards: `if (typeof X === 'undefined')
    return …` makes the rest of the function body implicitly typeof-guarded.
    Supports OR-chained form (`typeof X === 'undefined' || typeof Y ===
    'undefined'`) for features needing multiple browser APIs.
  - Treat `onUnmount`, `onCleanup`, `effect`, `renderEffect` as safe contexts
    (same as `onMount`) — these only run after mount in the browser.
  - Ternary `typeof X !== 'undefined' ? safe : fallback` now tracked via
    `ConditionalExpression` enter/exit.

  `@pyreon/lint` — other rules fixed for the same oxc-no-parent root cause:

  - `no-props-destructure`: pre-mark `CallExpression` arguments via WeakSet so
    HOC factory args (`createLink(({ href }) => <a />)`) are correctly skipped
    — previously the `parent?.type === 'CallExpression'` check was inert.
  - `no-unbatched-updates`: added `schema: { exemptPaths: 'string[]' }` option
    so test files can be exempted from the rule (tests often need deliberate
    sequential `.set()` calls to observe intermediate debounce/throttle state).

  `@pyreon/lint` — type hygiene:

  - `VisitorCallback` signature narrowed to `(node: any) => void`. The earlier
    `parent?: any` second parameter was a false promise — oxc's walker never
    passes `parent`, and rules silently depended on an `undefined` value.

- Updated dependencies [[`10a4e3b`](https://github.com/pyreon/pyreon/commit/10a4e3b53eb38b401f65f8436b94809ec4f1ee13)]:
  - @pyreon/styler@0.12.14
  - @pyreon/core@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/ui-core@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/reactivity@0.12.13
  - @pyreon/styler@0.12.13
  - @pyreon/ui-core@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/reactivity@0.12.12
  - @pyreon/styler@0.12.12
  - @pyreon/ui-core@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/reactivity@0.12.11
  - @pyreon/styler@0.12.11
  - @pyreon/ui-core@0.12.11

## 0.1.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/ui-core@0.1.2
  - @pyreon/styler@0.1.2

## 0.1.1

### Patch Changes

- [#25](https://github.com/pyreon/ui-system/pull/25) [`d1d941b`](https://github.com/pyreon/ui-system/commit/d1d941b2e676c4bec7e0d5c67dba47c222cfe756) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Replace workspace:^ peer dependencies with explicit version ranges to prevent unresolved workspace references in published packages

- Updated dependencies [[`d1d941b`](https://github.com/pyreon/ui-system/commit/d1d941b2e676c4bec7e0d5c67dba47c222cfe756)]:
  - @pyreon/ui-core@0.1.1
  - @pyreon/styler@0.1.1

## 0.0.3

### Patch Changes

- Update pyreon framework peer dependencies to >=0.4.0 <1.0.0, fix Element Wrapper children type for multi-child JSX patterns, add publish script improvements (--no-provenance, --otp support).

- Updated dependencies []:
  - @pyreon/ui-core@0.0.3
  - @pyreon/styler@0.0.3

## 0.0.2

### Patch Changes

- [#17](https://github.com/pyreon/ui-system/pull/17) [`d3c1e6e`](https://github.com/pyreon/ui-system/commit/d3c1e6e64e221e01a747e24ad93f7cfc1cf3b4ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Initial release of Pyreon UI System packages

- Updated dependencies [[`d3c1e6e`](https://github.com/pyreon/ui-system/commit/d3c1e6e64e221e01a747e24ad93f7cfc1cf3b4ef)]:
  - @pyreon/ui-core@0.0.2
  - @pyreon/styler@0.0.2
