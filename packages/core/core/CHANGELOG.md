# @pyreon/core

## 0.64.0

### Patch Changes

- [#5913](https://github.com/pyreon/pyreon/pull/5913) [`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error in a request that nothing waits for yet is reported, and the server goes on.

  `void save()` or a forgotten `await` can fail after the answer. The servers that zero writes for Node, Bun and Deno, and `zero dev`, write the error with its stack to the log. `onError` of `createServer` and `createHandler` hears it with the new phase `'unhandled'`.

  - It is reported after a second, or before the process ends, and not at all if some code has waited for the promise by then.
  - Each error is reported once, also when several promises fail with it, and not again when a request has failed with it.
  - Only until the server listens does such an error end the process, with code 1. That is a few milliseconds after `src/entry-server.ts` has run.
  - A listener of the app for `unhandledRejection`, or else for `uncaughtException`, gets the error instead.
  - An uncaught exception ends the process as before.

  Upgrade: manual — `request` is `undefined` for the phase `'unhandled'`: an `onError` that reads `request.url` reads `request?.url`, or checks `phase` first. A connection that is started with `void connect()` fails after the server listens: the error is reported and the server goes on without it. Write `await connect()` if it cannot work without it. An app that relies on the process ending at such an error adds `process.on('unhandledRejection', (error) => { throw error })` to `src/entry-server.ts`.

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Minor Changes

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

### Patch Changes

- [#5871](https://github.com/pyreon/pyreon/pull/5871) [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The rows of a keyed `.map()` that the server has sent stay in the page at hydration, with what a visitor typed into them, the focus and the listeners ([#5533](https://github.com/pyreon/pyreon/issues/5533)). Until now the browser built such a list again.

  Each row is found by its key. When the browser has the rows in another order, a new row or one less, only a new row is built. `<For>` follows the same rule now: when one row differs, the other rows stay and keep their input and focus. Before, the whole list was replaced. In a browser without `moveBefore`, a row that moves to another place loses the focus, as in every keyed list; its text stays.

  For this the server writes the keys of `{items().map((item) => <li key={item.id}>…</li>)}` into the HTML, as it does for a `<For>`. Everybody who gets the page can read them, so use an id and nothing private. The expression in `key` runs on the server now, too. A list with a key that is neither a string nor a number, or with a row without a key, is written without keys and built in the browser, as before.

  Upgrade: none for an app. A test that compares the exact HTML of such a list sees two more comments around its rows.

- [#5874](https://github.com/pyreon/pyreon/pull/5874) [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When a head goes, the values it covered are back. A page with a title and a description opens a dialog with a head of its own (`<HeadProvider context={createHeadContext()}>`, a second provider beside the first one, or another app) that sets them too: the later head is shown, and after it is gone the title and the description of the page are there again. Before, the description was gone and the title of the dialog stayed. It is the same for the attributes of `<html>` and `<body>`, and class names of several heads add up. When two apps on one page both set a title, the one that started later has the tab, also when the other one goes to another page. Two heads that start on one page of the server each take over their own tags, so an inline script does not run twice.

  A component that throws after its `useHead()` leaves nothing behind: its title and its tags go, and those of the page are back.

  What something else changes on the page stays until `useHead()` has another value for it: a class name that a theme switcher swaps on `<html>`, the title and the `lang` of a page that the browser translates, the `media` of a stylesheet. Before, each change of a head wrote all of its values again.

  A value of a tag that is not text, such as a number from JSON, becomes text in the component that says it. One that throws there costs only what that component says, not the head of the whole page.

  In a test, unmount each app at the end. A test that only removes the `[data-pyreon-head]` elements finds them again at the next change, as long as their app is still mounted.

  A part of a server-rendered page whose code still loads keeps its class names on `<html>` and `<body>` when the page around it sets one too, such as the class of a theme.

  Upgrade: manual — only for a page with two apps that both set a title: before, the tab showed the title that was written last, now it shows the one of the app that started later. Nothing to do for everybody else.

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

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

### Patch Changes

- [#5824](https://github.com/pyreon/pyreon/pull/5824) [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Content that leaves with an animation rests: from the start of the leave to its end, nothing in it runs, no text, no attribute, no condition and no `effect()`. This holds for `<Transition>`, for the items of a `<TransitionGroup>`, and for all modes of `kinetic()`.

  ```tsx
  <Transition name="fade" show={() => user() !== null}>
    <div class="card">{user().name}</div>
  </Transition>
  ```

  After `user.set(null)` the card fades out with the name on it.

  - When a leave is cancelled, everything in the content that has missed a change runs once, with the values of that moment.
  - When a leave ends, the content is unmounted and its cleanups run, as before.
  - The class and the style of the element rest too. Event handlers in it still work, and the rest of the page goes on.
  - `<Transition>` and `<TransitionGroup>` read `name` and the other class props when an enter, a leave or a move starts. So `name={isForward() ? 'slide-left' : 'slide-right'}` works, also when it changes together with `show`.
  - Content that stays on the page while it is hidden does not rest: a `<KeepAlive>`, and kinetic content that was hidden at the start.
  - In one update, parents now run before a plain text too, as they already did before an attribute. So an effect may see the new page a moment earlier than before.

  Upgrade: manual — an `effect()` in content that leaves waits until the leave is cancelled, and does not run when it ends. Move an effect that has to run in between out of that content, or use `onBeforeLeave` (`onLeave` in kinetic). A reactive class on the child that sets the direction of the animation belongs in `name`.

- [#5782](https://github.com/pyreon/pyreon/pull/5782) [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript accepts code that already worked at run time:

  - `mergeProps(defaults, props)` when `props` is an `interface`, or has props that are not in the defaults. The result has the props of all sources, and a prop with a default is not `undefined` in it. `mergeProps<TagProps>(defaults, props)` takes defaults for some of the props.
  - `lazy(() => import('./charts').then((m) => ({ default: m.Chart })))`, and the lazy component keeps the props of `Chart`.
  - `<div ref={box.set}>` with `box = signal<HTMLDivElement | null>(null)`: `ref` and the events of every HTML tag have the class of that element.
  - `<input type="file" webkitdirectory>`, which lets the user pick a folder, and `onCancel` of an `<input>`, for a file picker that was closed.
  - The events of single tags: `onFormData` of a form, `onSlotChange`, `onCueChange`, `onContextLost` and `onContextRestored` of a canvas, `onEnterPictureInPicture` and `onLeavePictureInPicture` of a video, `onEncrypted` and `onWaitingForKey` of a video or an audio. `onAnimationCancel` and `onBeforeMatch` are on every tag.

- [#5765](https://github.com/pyreon/pyreon/pull/5765) [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island with a `HeadProvider` of its own no longer empties the head of a page that is static around it. The description, the canonical link, and the attributes and class names on `<html>` and `<body>` that the server wrote for the page stay when the island starts and when it goes. The island adds, changes and removes only what it sets itself, and so does each of several islands on one page.

  Upgrade: none

- [#5814](https://github.com/pyreon/pyreon/pull/5814) [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links the stylesheets of the islands that it shows, so an island has its styles from the first paint and without JavaScript, also one with `hydrate: 'never'`. Islands that the code of the page only imports are not among them. The stylesheet of a `lazy()` component is linked where its script may never load: anywhere on a page with `hydrate = 'islands'`, in its layouts too, and in an island that waits for an interaction or a media query, or never starts. The build finds `island()` and `lazy()` also under another name (`import { lazy as onDemand }`), and gives an island its name there.

  In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded, or has failed to.

  They come after the stylesheets of the page, where the browser added them until now, so the same rule wins as before.

  For your own server, `clientStyles` of `createHandler` and `renderPage` takes `islands`: the stylesheets of each island, by its name, and `lazy`: what `lazy()` loads in the layouts and the routes. `renderToStream` takes `beforePart`, which writes markup, as it is, in front of each part that the stream waited for.

  Upgrade: none

- [#5800](https://github.com/pyreon/pyreon/pull/5800) [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A part of a server-rendered page keeps its styles while its code loads. The HTML of a `lazy()` component or an async component stayed on the page during hydration, but the stylesheets, the other tags and the attributes of `<html>` and `<body>` that it had set with `useHead` were removed, and came back as new elements when the code arrived. They now stay until the part has taken them over, has failed or has left the page.

  Upgrade: none

- [#5764](https://github.com/pyreon/pyreon/pull/5764) [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<Suspense>` fallback that loads something itself, such as a `lazy` spinner, is built once. When the direct child of `<Suspense>` was lazy, the fallback was built twice and one of the two was unmounted. What it loads now waits for the `<Suspense>` around, as it does when the lazy component stands deeper in the content.
- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.61.1

## 0.61.0

### Minor Changes

- [#5676](https://github.com/pyreon/pyreon/pull/5676) [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that hands its child on hands a render function on with its arguments: `<Async of={props.user}>{props.children}</Async>`, also in `<For>`, in the components of `@pyreon/ui-primitives` and in your own. Before, the function was called without arguments, and what it returned was missing or `undefined`.

  It works for the only child of a component when it is a name or a member (`{props.row}`, `{own.children}`) or a choice of such (`{props.row ?? defaultRow}`). The result of a call is still read as content. When it is the function to hand on, use the prop: `children={props.makeRow()}`.

  A child that a component only places is followed as before.

  Upgrade: none

### Patch Changes

- [#5671](https://github.com/pyreon/pyreon/pull/5671) [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onMount` and `onUnmount` of an async component run when it is mounted in the browser, for example after a client navigation. They ran only after hydration, and there `onMount` ran before the content was ready, so a ref was still `null`. The tags of `useHead` now go when you leave a content page or a blog post, and a timer or a listener that the component stops in `onUnmount` stops.

  `onMount` runs when the promise has answered and the elements exist. When the component is removed before that, only `onUnmount` runs. Call hooks before the first `await`; the warning for a hook that is called later says so now.

  An async component that fails in the browser, in its body or while its content is built, now goes to the handlers of `registerErrorHandler` once, with the name and the props of the component, also when an `<ErrorBoundary>` takes the error. When nothing took it, a production app showed no trace of the failure: no report and nothing in the console. Now it is reported, and the console shows it with the same text as for other components, `[Pyreon] <Name> threw during setup:`. In development this text replaces `async render rejected`. All this holds for hydration too.

  A page that is gone is no longer kept in memory by an async component whose promise never settles, or while the page hydrates by a `lazy()` component whose chunk never arrives. An `onMount` that throws while the page hydrates is now shown in the console, as it is after a mount.

- [#5671](https://github.com/pyreon/pyreon/pull/5671) [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `redirect()` and `notFound()` from `@pyreon/router` no longer go to the handlers of `registerErrorHandler`. They are answers of a page and not errors, but in the browser a handler got each one that a component, a lifecycle hook, an effect or the `chunk` of a `<Defer>` threw, also when a `NotFoundBoundary` showed its page. On the server they were already left out. One that nothing takes is still printed in the console.

  When a page hydrates, a `notFound()` that a `NotFoundBoundary` shows is no longer printed as an error either.

- [#5669](https://github.com/pyreon/pyreon/pull/5669) [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three hooks do what they promise. `useElementSize` gives the content box from the first value on, and the whole element with `{ box: 'border-box' }`. Before, the first value was the border box and later ones the content box, so with padding the number changed although the element did not. `useInertOthers` disables what is added to the page while the panel is open, too. Live regions stay active wherever they are, so a toast is announced and can be closed, and so do the portals of the panel, such as the menu of a select in it. The new option `keep` names other elements that stay usable, with a CSS selector. `useInfiniteScroll` reports a load that fails to `registerErrorHandler`, once, and tries again on the next scroll, also when the load drives the option `pending`. Before, the error was lost.

  Upgrade: manual — where the size of the whole element is needed, pass `{ box: 'border-box' }` to `useElementSize`. The popup of another library that adds itself to `<body>`, such as a date picker in a dialog with `useInertOthers`, has to be named: `{ keep: '.flatpickr-calendar' }`. A warning in development names the element.

- [#5684](https://github.com/pyreon/pyreon/pull/5684) [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In an open `Overlay` with `type="modal"`, Tab and Shift+Tab end inside the dialog also after a click on its text: Tab goes to the first control, Shift+Tab to the last. The same from a control of the page behind, and with `useFocusTrap` ([#5473](https://github.com/pyreon/pyreon/issues/5473)).

  - Two dialogs on top of each other, of `Overlay` and `useFocusTrap` in any order: only the one on top answers Tab. An `Overlay` over a dialog with `useFocusTrap` takes the focus and keeps it.
  - A dropdown that was opened in a dialog keeps its own Tab order. At its ends Tab goes on from the button that opened it.
  - Tab does not leave an `Overlay` dialog whose last control is hidden, `inert` or disabled by its `<fieldset>`: it goes round at the last one that can be reached.
  - A group of radio buttons at an end of the dialog counts as one control, as Tab does in the browser.
  - A Tab that a control uses itself, as a code editor does to indent, moves nothing.

  Upgrade: none

- [#5697](https://github.com/pyreon/pyreon/pull/5697) [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: a prop or state can be a JSX tag. `function Box({ as: Tag = 'div', ...rest }) { return <Tag {...rest} /> }` stopped with `ReferenceError: Tag is not defined`; it now renders the element or component that `as` names, and another one when `as` changes. The same holds for a member (`<ui.Row>` of a prop `ui`), a state (`let View = state.raw(Home)`, `<View />`) and a `derived`. Only the code chooses the tag, never a spread. For Swift and Kotlin, where a tag cannot be chosen at runtime, the compiler says so.

  `<Dynamic component={views[tab().kind]}>` keeps what is on the page when `tab` changes and `component` is still the same: an input in it keeps its focus and its text. It was built anew each time.

  Upgrade: none

- [#5656](https://github.com/pyreon/pyreon/pull/5656) [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The types of `style` take what a condition gives, and custom properties.

  - A property, the whole `style` and a function that gives it can be `null`, `undefined` or `false`: `style={{ background: active() ? 'red' : null }}`, `style={open() && { color: 'red' }}`. `true` stays an error.
  - `style={{ '--progress': '40%' }}` is typed on every element. A misspelled name such as `colour` is still an error.

- [#5658](https://github.com/pyreon/pyreon/pull/5658) [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Switch>` finds a `<Match>` that comes from a list, a fragment or a condition: `{tabs().map((tab) => <Match …>)}` and `{isAdmin() && <Match …>}` work, in the browser, on the server and at hydration. The first one in the order of the page wins. Before, `<Switch>` showed its fallback without a word. A `<Match>` inside another element or component, such as `<For>`, is still not found. In development a warning names it now, and `pyreon doctor diagnose` explains it. In an app with components of another framework (`@pyreon/react-compat` and the other compat packages), such a branch keeps its state when the component around the `<Switch>` renders again, as a `<Match>` directly in the `<Switch>` does.

  Upgrade: none

- Updated dependencies [[`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02)]:
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.60.1

## 0.60.0

### Minor Changes

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The server writes a name that is in no standard as the browser does: in lower case. `<my-upload acceptTypes="image/*" />` is `accepttypes` everywhere, and `dataTestId` is no longer `data-test-id` in server HTML only. Write a data attribute with its dashes, as JSX types it. SVG's presentation attributes (`strokeWidth`) still get their dashes.

  `EVENT_HANDLER_ATTRS` is no longer exported from `@pyreon/core`. Call `isEventHandlerAttr(name)`: whether a name is an event handler follows from its form, and the list was not used any more.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One source for the active locale and time zone: `provideLocaleSource` and `useLocaleSource` in `@pyreon/core`.

  A `LocaleSource` is a set of optional, read-only accessors (`locale`, `timeZone`). The package that owns the locale provides it; every reader treats each field as optional and keeps its own default when it is absent, so each package still works alone and no package depends on a sibling. Owner-based on the client, request-scoped on a server.

  - `provideLocaleSource(source)` merges over the nearest outer source. An absent field is inherited.
  - The provided values are checked once, in core. Tags are canonical (`de_DE` reads as `de-DE`); a malformed tag, or one over 100 characters, reads as `en`, and an unknown or empty zone as `UTC`, with a development warning. `@pyreon/calendar` used to throw a `RangeError` on a bad tag.
  - `@pyreon/ambient`'s `provideLocale` and `provideTimeZone` are now providers of that source, and `locale()` and `timeZone()` read it, so `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow whichever package provides it. `provideLocale(string)` and `provideTimeZone(string)` no longer throw on a bad value.

  `@pyreon/calendar` captures the locale source when a calendar is created, so its range, week start and title follow the source even when read from an event handler, outside any component scope.

  Error messages of `@pyreon/ambient` and `@pyreon/format` cut a quoted bad value to 40 characters.

  Upgrade: manual — `provideLocale` and `provideTimeZone` no longer throw on a bad string, and an empty provided zone reads as `UTC` instead of the runtime's zone.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JSX accepts every attribute in the spelling of the standards: `tabindex`, `autocomplete`, `readonly`, `maxlength`, `popovertarget` and all others in HTML, and every attribute of SVG 2. The camelCase spelling (`tabIndex`) keeps working.

  `<foreignObject>`, `<animate>`, `<animateMotion>`, `<animateTransform>`, `<mpath>` and `<set>` are typed as SVG elements, and the HTML attributes `autocorrect`, `writingsuggestions`, `headingoffset`, `headingreset` and a few for single elements are new.

  Attributes with a fixed set of values take all values of the standard, among them `hidden="until-found"`, `popover="hint"`, `autocapitalize="none"`, `<form method="dialog">` and `crossorigin=""`.

  SVG attributes with a dash, such as `marker-end` and `stroke-dasharray`, take a function that reads signals, and `null` or `false` for no attribute.

  A custom element (a tag with a dash) takes any attribute, property and event. Before, everything that the element defines itself was a type error.

  The global HTML attributes keep their types on it, and an app can still declare an element in `JSX.IntrinsicElements` to have its own attributes checked.

  Four things no longer compile:

  - **Your own declaration of a name that was missing**, when it has another type: an attribute such as `readonly` in `InputAttributes`, or a tag such as `animate` in `JSX.IntrinsicElements`. Delete the declaration.
  - **A component whose props extend these types and give one of the new names another type**, for example `side?: 'top' | 'bottom'` on top of `SvgAttributes`. Leave the attribute out: `interface TipProps extends Omit<SvgAttributes, 'side'>`.
  - **An object you spread into an element, with another type for one of the new names**, for example `{...{ tabindex: '-1' }}`. Write `tabindex={-1}`.
  - **Reading an attribute into a type that is narrower than it**, for example `const size: string | number | undefined = props['font-size']`, or `hidden` as a plain boolean. Use the type of the attribute, `SvgAttributes['font-size']`: the value can also be a function.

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking (types):** `defaultValue` is not an attribute of `<select>` in JSX any more. It compiled and did nothing. A plain `value` is where the select starts: `<select value="b">`.

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component can end with `return () => props.children`: the type of an accessor child (`VNodeChildAccessor`) covers an accessor that returns another one, as the renderers mount it. Code that calls an accessor child itself gets the type `VNodeChild` back.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript accepts an async Pyreon component as a JSX tag: `async function Page() { … }` and `<Page />`. In an app that uses a compat layer (`@pyreon/react-compat` and the others), an async component renders on the server only.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onChange` of a controlled checkbox or radio runs when React runs it.

  A checkbox or radio with a `checked` prop did not call `onChange` when an `onClick` on the way up the page had updated the state first: the render that followed put the box back before its `change` event. Now `onChange` comes from the click, after every `onClick` and before the render they cause.

  A controlled box also shows what the state says after each click, together with the radios of its group. One whose `onChange` does not update the state goes back to what it was.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `disabled={error}` with an empty text, `0` or `NaN` is off in the React, Preact, Solid and Svelte layers, also in the HTML that a server writes. The same holds for `checked`, `readOnly`, `required`, `hidden` and the other boolean attributes. Before, the server wrote `disabled=""`, and the button worked only once the page was hydrated.

  - In Pyreon's own JSX and in `@pyreon/vue-compat` nothing changes: an empty text still means that the attribute is there, as in HTML and in Vue.
  - Preact's and Svelte's own servers write the attribute, and their client takes it away again. The layers write what the client shows. `hidden=""` hides in Svelte, and does so in the layer.
  - In the Solid and Svelte layers a literal `disabled=""` in JSX is off too, because it looks the same as an expression that gives an empty text. Write `disabled` instead.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Types: the React and the Preact layer follow the types of React and Preact for components, props, refs, hooks and events. At run time only one warning in development goes away in the two layers.

  - A handler that names its event fits where React's and Preact's own types take it: `(e: MouseEvent<HTMLDivElement>) => …` on a `<div>`. One for another element or another event does not.
  - `forwardRef<HTMLButtonElement, Props>`, `memo` with props that are an `interface`, `lazy` of a class, `createElement` with a tag in a variable, and a dependency list that is `readonly`.
  - `HTMLAttributes`, `ButtonHTMLAttributes` and the types like them have the attributes of the element. `ComponentProps`, `ComponentPropsWithoutRef`, `ComponentType`, `ElementType`, `ComponentRef`, `ErrorInfo`, `Reducer`, `Key` and more are exported, `ReactElement<Props>` knows its props, and `Context<T>` is what `createContext()` returns.
  - `@pyreon/react-compat`: `e.target` of a focus event is the element, `e.dataTransfer` and `e.clipboardData` are never `null`, `InputEvent`, `SubmitEvent`, `ToggleEvent` and `CompositionEvent` are there, and every event has the type of its handler, such as `ChangeEventHandler`.
  - `@pyreon/preact-compat` exports `ComponentChildren`, `ComponentProps`, `FunctionalComponent`, `HTMLAttributes`, `RenderableProps`, `VNode`, `JSX`, `TargetedEvent` and the types of the handlers. `@pyreon/preact-compat/compat` exports React's names for them.
  - The names that libraries use in their own types are there too. A name that is missing makes such a type `any` without an error. React: `Provider`, `Consumer`, `MemoExoticComponent`, `NamedExoticComponent`, `LazyExoticComponent`, `ForwardRefRenderFunction`, `SuspenseProps`, `LegacyRef`, `AriaAttributes`, `DOMAttributes`, `BaseSyntheticEvent`, `ReducerState` and more, and the attributes of every element, such as `ScriptHTMLAttributes`. Preact: `Provider`, `Consumer`, `AnyComponent`, `CSSProperties`, `AriaAttributes`, `ClassAttributes`, the types of `preact/hooks`, and the names that Preact 10 has under `JSX`, such as `JSX.HTMLAttributes` and `JSX.TargetedEvent`.
  - `MouseEvent<HTMLButtonElement, MouseEvent>`, `FocusEvent`, `ChangeEvent` and `UIEvent` take their second type, `Component<Props, State, Snapshot>` its third, and `ComponentClass` and `ElementType` a second one, as in React.
  - `<Suspense>` may leave out its `fallback`, as in React and Preact.
  - `@pyreon/core`: JSX knows the events of `<video>` and `<audio>` such as `onEnded` and `onTimeUpdate`, those of an input method such as `onCompositionEnd`, and `onScrollEnd`, `onBeforeToggle`, `onAuxClick`, `onDrag`, `onTouchCancel`, `onGotPointerCapture`, `onLostPointerCapture`, `onTransitionStart`, `onTransitionRun` and `onTransitionCancel`. A `<textarea>` takes `wrap="off"`.
  - `@pyreon/core`: a `<select>`, a `<textarea>` and a `<button>` take a number as their `value`. `onError` of an element gets its event, so `event.currentTarget.src = '/fallback.png'` needs no check, and `onToggle` knows `newState`.
  - `@pyreon/core`: a style takes the names with a prefix, such as `WebkitLineClamp`, `WebkitFontSmoothing` and `MozOsxFontSmoothing`. `webkitLineClamp` and the others in lower case are an error now: they had no effect.

  Some things that React's types take are refused, because the layers do not do them: a function as the `action` of a form (use `onSubmit`), `suppressHydrationWarning`, and an iterable that is no array as a child (write `[...names]`). `AllHTMLAttributes` is not there: use the type of the element, such as `InputHTMLAttributes`.

  **What no longer compiles**

  `HTMLAttributes` and the types like it took any name. Now a name that is no attribute is an error. Declare it in the props of your component:

  ```tsx
  interface CardProps extends HTMLAttributes<HTMLDivElement> {
    tone?: 'plain' | 'loud'
  }
  ```

  The same holds for `ComponentProps<'button'>`.

  `forwardRef` with one type took the props. As in React the first type is what the ref holds, and the props come second: `forwardRef<HTMLInputElement, Props>(…)`. `FC` and `ComponentType` without a type have no props of their own: write `FC<{ title: string }>`.

  In the React layer `cloneElement` adds only props that the element is known to have: write `child: ReactElement<{ className?: string }>`. Preact takes any.

  Set `"jsxImportSource": "@pyreon/react-compat"` (or `preact-compat`) in `tsconfig.json`. Without it JSX has Pyreon's own types. An app that keeps its imports of `react` or `preact` also needs `src/compat.d.ts`, which declares them: see "TypeScript" on the page of the layer.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript accepts `<Fragment key={id}>`. `Fragment` is still a symbol at runtime and fits everywhere a symbol did; its type now also says that it takes `key` and `children`.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README examples pass props on with the spread last, so the props of the caller win. All examples compile: `cx()` gets its classes as one array, `Portal` has a `target`, and `Defer` names what it waits for. The reference of `onMount` says when to focus and measure: one microtask later, because the parent may not have put the element into the page yet.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript writes the declarations of a component without a written return type, also in a library that imports nothing from `@pyreon/core`.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error that an `<ErrorBoundary>` takes reaches `registerErrorHandler()` once: before, an error in a first render came twice, and so did one that the fallback threw on to the boundary above.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The published `@pyreon/*` packages name each other in their exact version. Raise all `@pyreon/*` packages together, for example with `pyreon upgrade --write`.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async component works after hydration wherever it stands. When it was the root of another component, or stood behind a component that renders nothing, its content from the server stayed on the page but did not follow its signals, and its event handlers did not run. The same goes for a component that is async on the server only, such as an `island()`.

  An element in the setup of such a component now reads its values once more when the page is hydrated, as it does in a component without `async`. When a variable changes below the JSX, `const el = <p>{format(n)}</p>; n = 7`, the element shows 7 after that. To keep the value of its line, work it out above the JSX, `const text = format(n)`, and show `{text}`.

  The comment in front of an async component's HTML now carries a number when other components were rendered at the same place before it (`<!--$pas2-->`). HTML without the number, for example from a cache, hydrates as before, with one exception: a page that an older version rendered from a function (`renderToString(() => <App />)`). Render such cached pages again after the upgrade: hydration builds them new instead of using their nodes, and async content on such a page can be missing.

  `hydrateRoot(el, () => <App />)`, a function around the page, hydrates everything in it too. With a `<Suspense>` as the root of the page and an async component in it, that component stayed as the server sent it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `lazy()` loads its chunk outside the server request that shows it first, as the router already does for lazy routes. A `computed()` or `effect()` at the top level of that chunk keeps following its signals after the request. The same holds for `lazy()` in the Solid layer and `defineAsyncComponent()` in the Vue layer.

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute is written the same way by compiled templates, by `h()` and on the server, for every attribute of the HTML and SVG standards.

  - **`true` and `false` are words on the attributes that take them**: `aria-*`, `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` and SVG's `preserveAlpha`. `<span aria-hidden>` writes `aria-hidden="true"`, `<button aria-expanded={false}>` writes `aria-expanded="false"`, `<img draggable={false}>` writes `draggable="false"`. On every other attribute a boolean still means present or missing ([#5441](https://github.com/pyreon/pyreon/issues/5441), [#5443](https://github.com/pyreon/pyreon/issues/5443)).
  - **A text is written as given.** `translate="no"`, `autocorrect="off"`, `draggable="false"` and `<img width="100%">` reach the page unchanged through `h()` and in an element with a spread. An empty text makes a boolean attribute present: `disabled=""` disables, `muted=""` mutes ([#5440](https://github.com/pyreon/pyreon/issues/5440)).
  - **`value` in templates.** `undefined` or `null` as the `value` of `<progress>`, `<meter>`, `<li>`, `<option>`, `<button>` or `<data>` is no value. Before, `<progress value={undefined}>` threw, and `<option>` got the text "undefined". A boolean `value` is the text "true" or "false" everywhere, which it was in templates only.
  - **`checked` and `selected` are the live state, and their first value is the default** that `form.reset()` returns to, in templates and through `h()`. A signal moves `selected` also after the user has changed the `<select>`.
  - **Custom elements** follow the same rules for the attributes that every element has. `<my-card translate="no">` turned translation on, `title={undefined}` wrote the text "undefined", and `hidden=""` did not hide. A property that the element's class defines itself still gets the value as it is.
  - **Names.** The server writes `accesskey`, `closedby`, `commandfor`, the `shadowroot…` attributes, `srcdoc` and SVG's `refX`, `refY`, `primitiveUnits` and `preserveAlpha` under the name of the standard, also when JSX spells them in camelCase. ARIA's property names work everywhere: `ariaExpanded` is `aria-expanded`. `acceptCharset`, `httpEquiv` and `htmlFor` are removed again when their value becomes `undefined`. `className` takes arrays and objects on the server too, as `class` does.
  - `popover` accepts a boolean in JSX: `<div popover>`.

  `filterRes`, which SVG 2 removed, gets no special treatment on the server any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `useMode()` is removed from `@pyreon/ui-core` and `@pyreon/meta`: use `useColorMode()` from `@pyreon/core`, which returns an accessor, so get it in setup and call it where you need the mode; `pyreon upgrade` rewrites the calls directly in a component's body, its JSX or its `effect` and `onMount`, and lists every other use of it, and each `export *` of the two packages, for you to change by hand (codemod `ui-core-use-color-mode`). Without a provider the mode now follows the page and the system, where `useMode()` always said `'light'`, so on a dark system the first render in the browser can differ from the server's HTML ([#5425](https://github.com/pyreon/pyreon/issues/5425), [#5474](https://github.com/pyreon/pyreon/issues/5474)).
  - `PyreonUI` without a `mode` takes the mode of a `ColorModeProvider` above it, not only of another `PyreonUI`.
  - `useColorMode()` warns once in development when it is called while no component is active.
  - **Breaking:** the vite plugin's `collapse.mode` is gone, and the plugin warns when a config still has it; the compiler's `collapseRocketstyle.mode` is replaced by `modeContext`, the context to read the mode from. A collapsed component reads the same mode as the component itself, now also below rocketstyle's own `Provider`.
  - `pyreon upgrade` lists code that a codemod found and did not change, with file, line and what to write, and prints a note when a result changes.
  - `pyreon upgrade` does not write a file whose result would not parse, and lists it. The codemod `zero-remove-vite-option` no longer comments out what stands behind the `vite` option on the same line, which broke a config on one line.
  - `pyreon upgrade` runs its codemods on `src/lib/` too. It skipped every folder with the name `lib` or `dist`; now it skips `lib`, `dist` and `build` only beside a `package.json` or a `src` folder, where they are build output.
  - The compiler refuses a `collapseRocketstyle` without a complete `modeContext`, with a message that says what is missing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Children of a provider switch. In `<QueryClientProvider client={client}>{user() ? <App /> : <Login />}</QueryClientProvider>` the page stayed at the first answer for ever, also after signing in or out. The same was true below `<FormProvider>`, `<I18nProvider>`, `<HeadProvider>`, `<HydrationBoundary>`, `<IsRestoringProvider>`, `<PersistQueryClientProvider>` and `<QueryErrorResetBoundary>`.

  `<HydrationBoundary>` also takes a new `state`: when a loader ran again, its data goes into the client, and data the page has fetched since stays when it is newer. Paused mutations go in once, with the first `state` that is not empty. After `resetScope('user')`, a `state` object that was in a client before is left out.

  **Breaking:** a function child of these providers is followed like every other function child, so it runs again and has no mount and no unmount. Hooks that were called straight in it belong in a component; development warns where they are not.

  ```tsx
  // before
  ;<QueryClientProvider client={client}>
    {() => {
      const user = useQuery(options)
      return <p>{user.data()}</p>
    }}
  </QueryClientProvider>
  // after
  const User = () => {
    const user = useQuery(options)
    return <p>{user.data()}</p>
  }
  ;<QueryClientProvider client={client}>
    <User />
  </QueryClientProvider>
  ```

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a provider of Pyreon (`RouterProvider`, `PyreonUI`, `QueryClientProvider`, `HeadProvider` and the others) is set up once and stays when its parent renders again. Its children change in place, whatever they are: an element, a text or nothing. So a router no longer ends when `{user ? <App /> : null}` changes below it.

  A component you mark with `nativeCompat()` that reads `props.children` once, while it sets up, is mounted again when they change from or to a text, a number or nothing. To keep its state, read them in a function: `{() => props.children}`. One case is not followed: a component that reads them in an effect or a `computed()`, and shows what it read once inside an element of its own.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page now carries its query data to the browser. When a component reads a query while the page renders (Zero, `createHandler`, `renderPage`; string and streamed), the browser's `QueryClient` starts with that data. `staleTime` counts from when the server fetched it, so with a `staleTime` set, fresh data is not fetched a second time; with the default of `0` it is shown at once and then refetched. There is nothing to wire up.

  - Only what the page shows is sent: a succeeded query of a request-scoped client whose hook is called, and its data read, by components that also run in the browser (not in a `hydrate: 'never'` island, in the route of a page that loads only islands, or in a `renderToString` of your own such as an e-mail), on a page that answered 200 with no error or timed-out fallback. Never an error, a query of a `shareAcrossRequests` or plain TanStack client, or a key or data JSON would change.
  - `transfer: true` on a query also sends it when only a loader fetched it; `transfer: false` keeps it on the server. Hooks, the client's fetch methods, `defaultOptions.queries` and `setQueryDefaults` take it.
  - `transferKey` on `QueryClient` tells an app's clients apart, and `transferKey: false` sends and receives nothing.

  **To change in your app:** delete a hand-written `dehydrate` script and `hydrate` call if you use Zero or `createHandler`. If a loader returns a query's data (`loader: () => client.ensureQueryData(q)`), await it and return nothing (`loader: async () => { await client.query({ ...q, staleTime: 'static' }) }`), or the page carries the data twice; dev mode warns. Query keys travel with the data: put no token or cookie value in one.

  The server sends what the `queryFn` returned, not what `select` keeps. If a `queryFn` can read more on the server than the visitor may see, check access inside it or set `transfer: false`.

  `renderToStream`: the `interleave` hook gets `last` (`true` for the final call), and a page with a `<Suspense>` boundary that timed out counts as a page that showed a fallback, so ISR does not store it.

  A `renderToString` or `renderToStream` started inside a request's render or loader now has a context stack of its own, with everything provided so far. Two of them at once keep their own providers, and one in a loader no longer moves the page's `createUniqueId()` numbers, which did not match the browser's then. An effect or a signal listener runs with the context of the render that created it, and a module-level `computed` over a context has a value of its own in a render that starts while another one of the request is open.

  `defineStore` / `defineSchemaStore`: in untyped code, an `ssr` that is falsy but not `false` (`null`, `0`) now keeps the store on the server too.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error in something that reads a signal no longer throws at the code that writes the signal. When a DOM binding, a `renderEffect()`, a `subscribe()` listener, a direct updater or the `equals` of a computed throws during an update, the error goes to the error handler, as an error in an `effect()` always did, and `count.set(1)` returns. Every other reader still updates. Before, the write threw the first such error, so a form reported a submit that had worked as failed, a stream ended, and a machine dropped its queued events, because a text on the page could not render.

  Two things still throw at the writer: the code inside `batch()`, and an error handler that throws itself. The first run of a binding throws where it is mounted, as before.

  In a browser, such an error is now reported with `reportError()` when no `setErrorHandler()` takes it, so `window.onerror`, error monitoring and test runners see it. That is new for an error in an `effect()`, which was only printed: your monitoring may show errors that were always there. With the setup file `@pyreon/testing/vitest`, such an error fails the test run in happy-dom too. A server and an old browser print, as before. `registerErrorHandler()` hears of these errors and does not take them, so `window.onerror` gets them as well. An error that ends a mount, with no boundary around it, is printed and given to `registerErrorHandler()`, as before.

  A `redirect()` or `notFound()` that nothing takes is no error of the page: it is printed, as before, and never reported.

  `bindRichTextToSignal`'s `onError` gets the errors of the conversion and the editor, no longer those of other readers of your signal.

  Upgrade: manual — a `try`/`catch` around a write, and a test with `expect(() => count.set(1)).toThrow()`, no longer get the error of a reader. Use `setErrorHandler()` or `registerErrorHandler()`.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mount()`, `hydrateRoot()` and `<Portal target>` work with a shadow root.

  - What goes away directly inside it is removed: a `<Show>` that closes, a removed row, the whole page at `unmount()`. It stayed there.
  - A click in a `<Portal>` whose target is a shadow root reaches its handler.
  - The types accept a `ShadowRoot`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A Solid component whose element ref writes a signal it shows (`<p ref={setNode}>{node() ? …}</p>`) no longer re-renders without end. It renders once more when its element appears, and after that only for other changes. A ref is called with the element only, as in Solid: it no longer gets `null` when the element goes, so `ref={(el) => el.focus()}` does not throw then.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createResource` works with `<Suspense>`. The docs list what still differs from Solid.

  - **Breaking:** a resource that is still loading is `undefined` when you read it. It threw its promise before. Write `user()?.name`, not `user().name`.
  - Inside `<Suspense>` the boundary shows its fallback until the data is there. Without a boundary the content shows without the value and updates when the data arrives.
  - When a resource asks again, the boundary shows its fallback again, unless you read `user.latest` or ask inside `startTransition`.
  - A memo that reads a resource makes the boundary wait too. An effect or `onMount` does not.
  - What reads a memo gets the error of that memo, so an `<ErrorBoundary>` can show it. It was only reported before.
  - The source of `createResource` may give `false`, `null` or `undefined`, also in its type.
  - On a server the content of a `<Suspense>` waits for its data, in `renderToString` and in a stream.
  - While a page is hydrated, the content the server sent stays until the browser has the data. The browser asks for it again: the page does not carry the data. Solid's does. Until then the content reacts to no click or key.
  - An error in a later render of a component goes to the nearest `<ErrorBoundary>`.
  - `@pyreon/runtime-server`: a component in a streamed `<Suspense>` finds the boundary with `useContext(SuspenseBoundaryContext)`, as it does in `renderToString`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two names of a vendor in a style object work, in the browser and in the HTML of a server.

  - `WebkitLineClamp: 2` stays `2`. It became `2px`, which browsers refuse, so the text was not cut.
  - `msOverflowStyle` becomes `-ms-overflow-style`, with the first dash, as in React. The same holds for every name that starts with `ms` and a capital letter, also in `toKebabCase()`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Content of a `<Suspense>` that changes while the fallback is shown is on the page once when the load ends. A replaced part, for example the other branch of a `<Show>`, stayed next to its replacement. An SVG element created meanwhile is an SVG element.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` waits only for components that are on the page. When a `lazy()` component, an async component or one that calls `use(promise)` leaves before it is ready (a route, a `<Show>`, a sign-out), the boundary shows its content as soon as nobody else waits in it. So does a component of the React or Preact layer whose body no longer asks for the promise. `SuspenseBoundary.register()` takes the scope that waits, and returns a function that ends the wait.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A Svelte component whose element ref writes a store it shows (`<p ref={(node) => box.set(node)}>`) no longer re-renders without end. It renders once more when its element appears or goes, and otherwise only for other changes.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled element whose root tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) is now built in the namespace of the parent it goes into, as `h()` builds it and as the browser reads the server markup. Before, it was always HTML. An SVG tooltip component that returns `<title>` and is used in a `<circle>` showed no tooltip, a link component in an `<svg>` was not drawn, and hydration reported a `title` mismatch and built the node again.

  - One component can now be used in a `<div>` and in an `<svg>`. This holds for components, child functions, `<For>` rows, keyed `.map()` rows, conditions, fragments, `<Show>` content that is shown again, collapsed rocketstyle links, and for hydration.
  - A link or a `<title>` that you hand over in a prop or keep in a `const`, and that shows a value, from props for example, is still built where its JSX stands: outside an `<svg>`, or when every use of that `const` is in a `<foreignObject>`, it is an HTML element, and the development build warns when it goes into an `<svg>`. Pass a function: `<Icon title={() => <title>{props.label}</title>} />`.
  - An element with content that cannot be in SVG (`<a><span>`) is HTML.
  - `<svg><a href="#"><span>x</span></a></svg>` no longer loses the `<span>`.
  - Content that is mounted in an `<svg>` while a `<Suspense>` holds it off the screen is SVG.
  - The development build warns when a component is called as a function, kept in a variable and then put under a parent of the other kind. It also warns when a template with a literal `<svg>` or `<math>` root lost an element to the parser.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `cssVariablesPrePaintScript({ fallback })`: the fallback counts only in a browser without `matchMedia`. A device that is set to light gets light. The script also follows the system when the storage is blocked.
  - Removed `useStableValue` and `isEqual`. A component runs once, so `useStableValue(value)` always returned `value`: write `value`, or `computed(() => …, { equals })` for a derived object that should keep its identity while its content is the same. `isEqual` had no other use, and it called two different dates, maps, sets or regular expressions equal: compare the fields that matter, or use a library such as `fast-deep-equal`.
  - With `init({ cssVariables: true })`, the theme of a nested `PyreonUI` holds only in its own part of the page. It used to replace the theme of the whole page. The server writes no inline style for it any more, so it works under a strict Content Security Policy. Modals, overlays and other portals opened from inside a nested provider take its theme and its mode.
  - `@pyreon/ui-core` now asks for exactly its own version of `@pyreon/core`, because it shares an internal context with it. Update both together, as `pyreon upgrade` does.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `onErrorCaptured()` is called: for an error in the setup, render function, lifecycle hooks, watchers and event handlers of a component below, and for an async component that does not load. The nearest component is asked first, `false` stops the error, and a component whose error was stopped shows nothing until its next render succeeds. It was stored and never called.
  - An error in an update of a component reaches the `<ErrorBoundary>` around it. It was only logged, and the old content stayed.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - A component with a template ref (`const input = ref(null)`, `<input ref={input} />`) rendered without end, because each render stores a new element and each write asked for a render. Now an element that stores itself in a ref asks for one only when a render has read that ref, directly or through a `computed`, and only when the element appears or goes. Reading it in `onMounted`, a handler or a watcher is fine.
  - Writing the number, string, boolean or `null` that a `ref` already holds renders nothing. So an element, a watcher or `onUpdated` may measure a number into a `ref`.
  - Still without end: a watcher that copies the element into a second ref the component shows, and a watcher or `onUpdated` that stores a new object on every update. The vue-compat page says what to write instead.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Image>`, `<OptimizedImage>` and components made with `createImage()` follow their props: a changed `src`, `alt`, `width`, `height`, `srcset`, `sizes`, `formats`, `placeholder`, `priority`, `loading`, `class`, `style`, `fit` or `decoding` now changes the image, where it kept the values of its first render. A new `src` shows its placeholder until it has loaded. `raw` and `optimize` choose the elements and are still read once, when the image is mounted. An image with `raw` and `priority` is now loaded eagerly (it had `loading="lazy"`).

  The types of `<img>` take a function for `loading` and `fetchpriority`, as for `src` and `sizes`: `loading={() => img.loading}` with the values of `useImage()`.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308)]:
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0

## 0.59.1

### Patch Changes

- [#5567](https://github.com/pyreon/pyreon/pull/5567) [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute name that starts with `on` is treated as an event handler everywhere, in the browser, on the server and in compiled templates; ordinary words such as `once` or `online` are written as before.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `lazy()` component that fails to load shows its error in every place that renders it, also while a page hydrates, and is loaded again only when one of them asks for it: an `<ErrorBoundary>` reset, a later mount or `preload()`. The same holds for a core `lazy()` used through the Solid and Svelte layers, and for `defineAsyncComponent` in `@pyreon/vue-compat` when a `<Suspense>` shows its loading state (the default, not `suspensible: false`).

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island with `hydrate: 'never'`, and any island inside it, writes no props to the page.

  Pages kept in an ISR store or a CDN stay as they are until they are rendered again: purge cached HTML after the upgrade.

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

- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/reactivity@0.59.1

## 0.59.0

### Minor Changes

- [#5206](https://github.com/pyreon/pyreon/pull/5206) [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `lazy()` retries a failed load and starts loading on first use.

  - **A failed load is retried.** The render that meets the failure still throws it, so an `ErrorBoundary` shows its fallback. The next use (the boundary's `reset()`, a later mount, the next server request) calls the loader again. Before, the first rejection was kept forever and the component stayed broken until a full reload, or on the server until a restart. A retry does not recover a chunk a deploy removed: its hashed URL keeps failing until the page reloads.
  - **Behaviour change: the loader is no longer called by `lazy()` itself.** The chunk is requested on first use: the first render, a `Suspense` or SSR/hydration loading check, or the new `preload()` method. A module-level `lazy()` for a component that never renders no longer downloads its chunk. To start a download early, call `Component.preload()`. A lazy first rendered inside another lazy's chunk now starts loading after that chunk renders; call its `preload()` early to fetch both at once.
  - `lazy` from `@pyreon/react-compat` and `@pyreon/preact-compat` wraps this one, so it also loads on first use and retries.
  - The API reference no longer shows an `options` parameter. `lazy` never took one; `@pyreon/router`'s route `lazy(loader, { loading, error })` is a different function.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

### Patch Changes

- [#5274](https://github.com/pyreon/pyreon/pull/5274) [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed `<ErrorBoundary>` whose children fail after its content went out now shows its fallback ([#5185](https://github.com/pyreon/pyreon/issues/5185)). Before, the failing component was left out and the content already sent stayed.

  Once the children finish, the boundary writes the fallback as markup in a `<template>`, and an inline script that replaces its whole range with it. The script carries the stream nonce. The browser's parser builds the fallback, so the swap needs no Trusted Types policy. The document ends up as string mode renders it, so hydration adopts the fallback. The error is reported once, as a caught error.

  - A boundary inside a `<table>` (rows straight in a `<table>` too, where the parser inserts the `<tbody>`), a `<select>`, an `<svg>` or a `<math>` gets the same nodes and namespaces as in string mode. In `<svg>`/`<math>` the fallback is parsed inside that root.
  - Inside `<svg>` or `<math>` the template and the script wait until the stream is back in HTML content: after the foreign root closes, or when the shell ends.
  - Nothing is removed before the replacement is in hand. A range the script cannot find is left as it is.
  - A fallback whose raw HTML (`dangerouslySetInnerHTML`) holds a `</template` end tag travels as a script string with every `<` escaped instead. Under Trusted Types that swap is refused (one CSP report) and the page keeps the partial content.

  A throw from an expression inside elements that already went out now closes what it opened: the elements, the accessor ranges, a `<For>` list and a compiled template's static tags. This also keeps the shell balanced when a component is left out there. An async template hole that the stream never reached is no longer an unhandled rejection.

  The status and headers that already went out cannot change. A route's error page that renders after the headers answers 200 with the app's cache header; this limit is documented.

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/native-compiler@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- [#5131](https://github.com/pyreon/pyreon/pull/5131) [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - API reference only: the core manifest documents the `@pyreon/core/plain` markers (`state`, `state.raw`, `state.from`, `derived`, `derived.from`, `signalOf`) with signatures, examples and the usual mistakes, so MCP `get_api({ package: 'core/plain', symbol: 'state' })` answers. The zero manifest's theme entry also names `themeScript`, `themeScriptCspHash` and `setSSRThemeDefault`, so `get_api` finds them. `@pyreon/mcp` ships the regenerated API reference with these entries.
- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/reactivity@0.58.0

## 0.57.0

### Patch Changes

- [#5041](https://github.com/pyreon/pyreon/pull/5041) [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled conditional child is now kept while its condition's truthiness is unchanged: `{T ? A : B}`, `{T && A}` and `{() => (T ? A : B)}`, when building each branch makes no read the compiler can see (lowered to the new `_cond` helper, both backends). Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7.

  The proof is conservative. A value the compiler defers (a reactive prop, a `() =>` child or attribute, a template binding) is fine. A value evaluated while the branch is built (an attribute or child the compiler leaves bare, `key` / `ref` / `on*`, a static component prop) may only be a literal, a template literal or an operator over those, a local / parameter / import used as a value, a function, array or object literal of such parts, or JSX that passes the same rule. Any member access (`store.label`, `row.id`, a getter), call, `new`, `await`, tagged template, optional chain, spread, `in` / `instanceof`, or a member tag (`<ui.Panel/>`) in such a position keeps the previous `_mountSlot` emit, because the compiler cannot see whether it reads a signal through a store proxy or a getter. The compiler refuses every SYNTACTIC read in those positions; a read hidden behind coercion of a user object is not detected: an operator, a template literal or a text child converting an object whose `toString` / `valueOf` / `Symbol.toPrimitive` reads a signal (`title={'$' + p}`, `{`${p}`}`) is evaluated once, so the kept branch does not update where `_mountSlot` re-ran. Workaround: make the read a call (`{String(p)}` is a call, so the branch is not lowered) or read a signal.

  **What lowers:** a branch lowers when everything evaluated while it is built is a literal, a plain identifier (a local, a parameter, an import), a function / array / object literal of those, or JSX that passes the same test. Signal calls in props and children (`label={row.label()}`, `{count()}`) are wrapped by the compiler and are fine. **What does not:** an eager member read such as `id={row.id}` or `title={store.label}`, a call or `new` in `key` / `ref` / `on*`, or a member tag such as `<ui.Panel/>` keeps today's `_mountSlot` behaviour (the branch is rebuilt on every re-run).

  Any other shape also keeps the previous `_mountSlot` emit and still rebuilds on every re-run of anything the expression reads: `||` and `??` arms, nested ternaries, branches that are a call or an identifier, an `async` arrow child, conditionals inside SVG/MathML content, and accessors written by hand with `h()` (`h('div', null, () => c() ? h(A) : h(B))` rebuilds, while the same arrow written in compiled JSX keeps its branch). Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

  The boundary subscribes to the test before any binding of the branch it builds, on a client mount and after hydration, so a flip tears the branch down before its own bindings see the new value: `{user() ? <b>{user().name}</b> : <i>none</i>}` no longer throws reading `null.name` when `user` goes to `null`. (Main's `_mountSlot` threw on this shape on a client mount.) User code in a branch that writes the condition while the branch is being mounted or adopted (a `ref`, a component's setup or `onMount`, a binding) settles on the written branch, with one branch in the DOM, on a client mount and after hydration alike.

  `<Show>` / `<Switch>` are unchanged: on a same-truthiness re-run `<Show>` keeps one or several compiled-template children and rebuilds a component child, an `h()` child (a self-closing `<input />`) and several children that include one; `<Switch>` rebuilds its picked branch, a templated one included. (The `@pyreon/core` change is documentation only: the `<Show>` reference no longer says a ternary is less efficient. The `@pyreon/lint` change is the description of the opt-in `no-ternary-conditional` / `no-and-conditional` rules, which said a ternary and `<Show>` lower to the same accessor.)

  A branch that throws while it is BUILT (its template's bindings throw) is retried on every re-run of the condition, as before. A throw while the built branch is MOUNTED (a component's setup) is reported by the mount, and the branch is retried when the condition flips, not on a change that keeps the same truthiness.

  Who this can affect: a component in a lowered branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup.

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends ([#5070](https://github.com/pyreon/pyreon/issues/5070)). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

  The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

  A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

  The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.

- Updated dependencies [[`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0

## 0.55.0

### Minor Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: the core packages' `_`-prefixed internals and `@pyreon/core`'s compat-layer plumbing are no longer exported from the public entries. They moved to subpaths that carry no semver promise (see "What counts as public API" on the stability page). The compiler-emitted helpers (`_rp`, `_pp`, `_tpl`, `_bind`, `_ssr*`, …) are the compiler ABI and stay where they were.

  - `@pyreon/core` → `@pyreon/core/internal`: `_IslandIds`, `_childText`, `_copyProp`, `_devMarkOwnerAlias`, `_isStructuralChild`, `_isVNodeLike`, `_mergePropsExcept`, `_mergePropsOmit`, `_nextIslandIdPrefix`, `_pickProps`, `_requestIdFrame`, `_resetAsyncWarning`, `_resetIdCounter`, `_runHooked`, `_setSuspenseHydrating`, `_takeHooks`, and the non-`_` internals `dispatchToErrorBoundary`, `propagateError`, `runWithHooks`, `setContextStackProvider`, `getContextStackLength`, `removeContextFrame`, `REACTIVE_PROP`, `isSafeImageDataUri` (no codemod rewrites these; move the import by hand). `pushContext` / `popContext` stay public: the core and runtime-server docs present them as the SSR / test escape hatch for seeding context outside component setup.
  - `@pyreon/core` → `@pyreon/core/compat` (new subpath for the compat layers): `isNativeCompat`, `NATIVE_COMPAT_MARKER`, `mapCompatDomProps`, `shallowEqualProps`, `_compatProps`. `nativeCompat()` stays public on `@pyreon/core`.
  - `@pyreon/reactivity` → `@pyreon/reactivity/internal`: `__resetReactiveDevtoolsForTesting`, `_abortOwnerFrame`, `_captureRun`, `_claimContextOwner`, `_closeOwnerFrame`, `_currentScope`, `_devOwner`, `_enterCleanupFrame`, `_exitCleanupFrame`, `_frameReads`, `_hasSubscribers`, `_noopDispose`, `_openOwnerFrame`, `_rdCloseBindingFrame`, `_rdDropBinding`, `_rdLabelBinding`, `_rdLabelDirect`, `_rdLabelSubscribers`, `_rdNodeId`, `_rdNoteTarget`, `_rdOpenBindingFrame`, `_rdPreview`, `_rdRegistrySize`, `_rdScopeNodes`, `_releaseRun`, `_renderBind`, `_replayReads`, `_resetSentinel`, `_resumeSoleSubscriber`, `_resumeSubscriber`, `_sampleReads`, `_setRequestOwnerReader`, `_suspendSoleSubscriber`, `_suspendSubscriber`, `_swapPendingOwner` (the `CleanupFrameToken`, `RunCapture` and `SoleSubscriberToken` types are also exported there)
  - `@pyreon/runtime-dom` → `@pyreon/runtime-dom/internal`: `_declareRootDecoration`
  - `@pyreon/runtime-server` → `@pyreon/runtime-server/internal`: `_setStreamFlushBytes`
  - `@pyreon/server` → `@pyreon/server/internal`: `_resetServerIslands`

  The compat layers, `@pyreon/elements`, `@pyreon/rocketstyle`, `@pyreon/styler`, `@pyreon/kinetic` and `@pyreon/atlas` now import these from the new subpaths; their own APIs are unchanged.

  Upgrade: codemod internal-exports-subpath

- [#4777](https://github.com/pyreon/pyreon/pull/4777) [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that registers nothing no longer keeps its `EffectScope` alive. On the 2,047-component deep tree, retained heap drops from about 532 KB to about 354 KB (Solid 1.9: about 206 KB on the same pages; the ratio goes from 2.6× to 1.7×).

  - A component becomes its children's context owner on its FIRST `provide()`. A component that provides nothing is not in the owner chain, and its children link straight to the nearest provider.
  - At the end of its mount (or hydration), a component whose scope has no effects, computeds, cleanups or `onUpdate` hooks, never provided and was never handed out by `getCurrentScope()` keeps no scope. Its unmount is just its subtree's cleanup.
  - **Behaviour change:** a `provide()` that runs AFTER the component already mounted a child is no longer visible to that child. That covers `provide()` late in the setup body after a child component was built, and `provide()` in `onMount` or in an effect. Before, the child could see it through a later lookup by accident of the owner chain. Dev mode warns on such a late call. Call `provide()` before building or returning children.
  - `getCurrentScope()` now keeps the scope it returns alive for the component's lifetime, so a caller can still register into that scope later (`runWithOwner`, a deferred `scope.add`). Framework internals read the scope through a non-pinning internal reader.
  - svelte-compat claims context ownership in its component wrapper, because a Svelte body runs inside the wrapper's render effect. Without that, `setContext` would land on the parent's owner.
  - `mount()` and `hydrateRoot()` install a contextless root context owner when none is current, so code inside a mounted tree always runs under a non-null owner and an effect re-run restores it. `runWithContextOwner()` runs its callback with no component pending, so a `provide()` in a re-run writes onto the restored owner instead of claiming a component that is mid-setup.
  - Fixed: a component whose subtree threw while hydrating (contained, reported to the error boundary) left its owner frame open, and every owned binding built afterwards outside a mount was retained forever.
  - Fixed: a component whose props could not be built (a props object that throws while its keys are read) escaped `mount` / hydration and left the current scope, the context owner and the pending owner set. It is now contained and reported like a throwing setup.

### Patch Changes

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

- [#4842](https://github.com/pyreon/pyreon/pull/4842) [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JSX types: `<fieldset>` accepts `disabled` (a value or an accessor), `form` and `name`, and `<optgroup>` accepts `label` and `disabled` ([#4823](https://github.com/pyreon/pyreon/issues/4823)). An audit of the intrinsic-elements table against the HTML spec added the other missing element-specific attributes: `<output for form name>`, `<li value>`, `<colgroup span>`, `<base href target>`, `<style media>`, `<meta media>`, `<link sizes hreflang imageSrcSet imageSizes fetchPriority>`, `<script fetchPriority>`, `<img useMap isMap>`, `<source width height>`, `<track>`, `<embed>`, `<object>`, `<param>`, `<map>`, `<area>`, `<slot name>`, `<template shadowRootMode>`, `<details name>`, `<dialog closedBy>`, the `<input>` form-submission overrides and `dirName`, `autoComplete` on `<select>`/`<textarea>`, and `command`/`commandFor` on `<button>`. The global attributes `accessKey`, `autoFocus`, `nonce` and the microdata `item*` attributes are accepted on every element.

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every edge to another package's internals exactly. A package whose shipped code imports `@pyreon/x/internal`, `@pyreon/x/internal-server` or `@pyreon/core/compat` now declares `@pyreon/x` as `workspace:*`, which publishes as the exact version (`"@pyreon/core": "0.55.0"`) instead of a caret range, so an install can never pair it with a different version of those internals. `check-stability-tier` (rule 10) enforces this. The edges: runtime-dom, runtime-server, server, head, elements, rocketstyle, styler, kinetic, store, testing and the five compat layers → `@pyreon/core` / `@pyreon/reactivity` / `@pyreon/runtime-dom` / `@pyreon/toast`; ui-core → `@pyreon/styler`; unistyle and rocketstyle → `@pyreon/ui-core`; core → `@pyreon/reactivity`.

  `@pyreon/zero`'s dev SSR alias for `@pyreon/runtime-server` is now an exact-match pattern, so it no longer rewrites `@pyreon/runtime-server/internal` to a path inside the package directory.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0

## 0.54.0

### Minor Changes

- [#4123](https://github.com/pyreon/pyreon/pull/4123) [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Mount: components that receive a reactive prop are cheaper to set up. `makeReactiveProps` now builds the converted props object with a null prototype. On a plain `{}`, each per-instance getter forced V8 to mint a new hidden class per component; a null-prototype object skips that. The 2,047-component deep-tree mount went from 3.70–3.72 ms to 3.57–3.59 ms (two runs, interleaved arms, disjoint CIs).

  **Breaking:** a component that receives ANY reactive (compiler-wrapped) prop now gets a props object with no prototype, so `props.hasOwnProperty(…)`, `props.toString()` and `` `${props}` `` throw or misbehave there. This is inconsistent by design: a component whose props are all static still receives the plain object it was passed, so the same code can work at one call site and fail at another. Use `Object.hasOwn(props, key)` or `key in props`, and `String(props.x)`. Spread, `Object.keys`, `in`, JSON and descriptor copying (`mergeProps` / `splitProps`) are unchanged.

  The react, preact and vue compat layers restore `Object.prototype` on the props object once per component instance (in place, so reactive getters stay live), so third-party code written for those frameworks is unaffected. solid- and svelte-compat already pass the component a plain copy. `nativeCompat` components keep the Pyreon semantics.

- [#4199](https://github.com/pyreon/pyreon/pull/4199) [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component props built from constant parent props are no longer re-evaluated through a getter chain. Inside a component, `<Child depth={props.depth - 1} />` now evaluates once when `props.depth` is a plain value (and stays a live getter when it is reactive), and `<Child x={props.x} />` forwards the parent's own getter instead of wrapping it, so a prop threaded through many levels costs one call instead of one per level. Adds the compiler helpers `_pk` and `_pp` to `@pyreon/core` (a newer compiler needs a matching core).

### Patch Changes

- [#4560](https://github.com/pyreon/pyreon/pull/4560) [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A child value now renders the same text on every path: the `h()` mount, compiled JSX, `renderToString`, `renderToStream` and hydration. An array of strings renders its items concatenated (`['a', 'b']` is `ab`; compiled text bindings used to render `a,b`). `true` renders nothing, as documented and as the compiler already did for a literal `{true}` (the server and the runtime used to render the word "true"). `false` at a mixed-content position no longer renders "false". A bigint or a `Date` renders its text on the server instead of throwing. Behaviour change: a child that is exactly `true` used to show "true" outside compiled literals and now shows nothing.

- [#4565](https://github.com/pyreon/pyreon/pull/4565) [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Components that decorate their child element now handle compiled literal children on every side. An initially-hidden kinetic stagger item whose children are literal markup is prerendered with its hidden class and style (it rendered visible and flashed before hydration), and hydration adopts it. `<Transition>` from `@pyreon/runtime-dom` animates a literal element child (it warned "Transition child is a component" and removed the element without a leave transition). The SSR template compile keeps a keyed root element on the `h()` path, as the client compile already did, so a component sees the same child keys on the server and the client. A child's own string `style` is kept when kinetic adds its per-item style, and a numeric CSS custom property (`--i: 2`) renders without a `px` unit.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<a>` accepts the standard `type` attribute (the MIME type of the linked resource, e.g. `type="application/rss+xml"` on a feed link). It was a type error.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The event-handler attribute guard also covers `oninstallresult`, an event-handler property that Chromium 159 added. Writing it as an attribute is refused like every other handler name.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `jsx()` copies props in one pass instead of building the whole `Object.getOwnPropertyDescriptors` map and rest-destructuring. About 4x cheaper per call for ordinary elements and components; getter, setter, non-enumerable and symbol-keyed props still take the previous descriptor-preserving copy. `_wrapSpread` scans for getters the same way.

- [#4156](https://github.com/pyreon/pyreon/pull/4156) [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JSX types: `<time datetime>`, `<blockquote cite>`, `<q cite>`, `<del>` and `<ins>` (`cite`, `datetime`), and `<data value>` now type-check. Before, these standard attributes were type errors.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4320](https://github.com/pyreon/pyreon/pull/4320) [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For each>` accepts a readonly array: `each` is typed `readonly T[] | (() => readonly T[])`, so `as const` data, `readonly X[]` props and accessors returning a readonly array typecheck instead of failing with "The type 'readonly X[]' is 'readonly' and cannot be assigned to the mutable type 'X[]'". Mutable arrays are still accepted. Runtime behaviour is unchanged; runtime-dom's internal `mountFor` source is typed readonly to match.

  Upgrade: none

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` without `by` now fails with `[Pyreon] <For> requires a \`by\` prop`, naming the fix, on the client, the server and in hydration, instead of `getKey is not a function`deep inside the list.`by`was already required by the type and the docs; the compiler's`missing-key-on-for`warning and the`for-missing-by` detector no longer promise an index-based fallback.

- [#4203](https://github.com/pyreon/pyreon/pull/4203) [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Head serialisation of script and title text.

  - `@pyreon/head`: a JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) now escapes every `<` as `<`. The generic rewrite turned `<!--` into `<\!--`, and `\!` is not a JSON escape, so JSON-LD whose data contained `<!--` stopped parsing and its structured data was dropped. A `%s` title template now inserts the title literally on the server and the client: `$&`, `` $` ``, `$'` and `$$` in a title were expanded as replacement patterns.
  - `@pyreon/core`: new `escapeJsonForScript(json)`, the one inline-script JSON recipe `@pyreon/head` and `@pyreon/zero` share.
  - `@pyreon/zero`: `jsonLd()` uses the shared helper, and `render404Page` inserts the rendered body into the template literally.
  - `@pyreon/compiler`: `diagnoseError` explains the `JSON.parse` invalid-escape error (V8, Firefox and JavaScriptCore wordings) that a JSON `<script>` body given the `<\!--` script-code escape produces, and points at `escapeJsonForScript`.

- [#4615](https://github.com/pyreon/pyreon/pull/4615) [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three JSX type gaps are closed. The runtime already handled all of them; only the types rejected the code.

  - `<dialog>` accepts `onClose` and `onCancel`, typed to `HTMLDialogElement`.
  - `<iframe>` accepts `srcdoc`, as a value or an accessor.
  - Every `aria-*` attribute accepts an accessor, including one that returns `undefined`. `aria-sort={() => dir()}` and 24 others were type errors; eight attributes such as `aria-label` already allowed it.

- [#4228](https://github.com/pyreon/pyreon/pull/4228) [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Mounted components retain less memory. A component that registers no lifecycle hook shares one frozen hooks object instead of allocating its own, a component with no unmount work returns a small unmount closure instead of keeping its whole mount context alive, and render bindings register their disposer with the scope directly instead of through a `{ dispose }` wrapper. On a 2,047-component tree this is about 74 bytes less retained per component (−14 to −17%).

- [#4045](https://github.com/pyreon/pyreon/pull/4045) [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mergeProps` no longer throws when an earlier source is frozen or has a read-only key (`mergeProps(Object.freeze({ size: 'md' }), { size: 'lg' })`). The later value now overrides it, as in 0.53. The same fix covers rocketstyle and `Element`, which merge props through the same helper.

- [#4663](https://github.com/pyreon/pyreon/pull/4663) [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Overlay type="modal">` / `useOverlay({ type: 'modal' })` now locks page scrolling only while the modal is open (it locked when the overlay mounted, so a closed modal blocked scrolling for as long as its trigger was on the page) and releases on close and on unmount, restoring the page's previous value instead of writing `''`. `parentContainer` is locked the same way. The lock is the new `lockScroll()` in `@pyreon/core`, which `@pyreon/hooks` `useScrollLock` now uses too, so an Overlay modal and a `ModalBase` dialog share one counter and never unlock the page under each other.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#3943](https://github.com/pyreon/pyreon/pull/3943) [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Prop pipelines copy plain values by assignment instead of `Object.defineProperty`. `splitProps`, `mergeProps`, `removeUndefinedProps`, ui-core's `omit`/`pick` and the styler's prop forwarding copy property descriptors so getter-backed reactive props survive, but almost every prop is a plain value, and defining it costs about twice an assignment. An assignment produces the identical property, so it is now used whenever the source is a plain writable, enumerable value; getters and unusual descriptors keep the old path. Server-rendering `@pyreon/ui-components` gets 43% faster per component on Node (12.8 → 7.3 µs) and 15–24% faster on Bun, with byte-identical HTML.

- [#4598](https://github.com/pyreon/pyreon/pull/4598) [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts a compiled element whose fixed (non-reactive) child sits between siblings, for example `<span>{flag ? <b>{flag}</b> : null}<i /></span>` or a `<For>` row `<li><b />{row.name}<i /></li>`. The server rendered such a child without a range, so the client could not find where it ended and re-created the whole element with identical content and no report. The SSR compile now brackets every child the client template gives a placeholder (`_slot` from `@pyreon/core` on the h() path, baked markers on the `_ssr` path), and `_setChildAt` adopts that range. Server HTML grows by 17 bytes (`<!--$-->` and `<!--/$-->`) per such child. A static `false` child of a compiled element no longer renders the text "false".

- [#3920](https://github.com/pyreon/pyreon/pull/3920) [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` is now pay-per-use in the browser bundle. Its DOM boundary handler moved from `@pyreon/runtime-dom` into `@pyreon/core`, where `<Suspense>` carries it under a `Symbol.for('pyreon:suspense-attach')` key, so runtime-dom reads it off the component instead of importing it. An app that never renders a `<Suspense>` no longer bundles the component or its handler: the keyed-table benchmark app shrinks from 17,308 to 16,926 B gzipped. No API change.

- [#4160](https://github.com/pyreon/pyreon/pull/4160) [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createUniqueId()` now returns the same id on the server and after hydration. It used to be one process-wide counter that nothing reset, so a server-rendered `id` and the id the hydrated component held were different strings, and a later `aria-controls` could point at an element that did not exist.

  The server now counts per request (every request restarts at 1, and concurrent renders no longer share a counter). Each island gets an id namespace of its own (`pyreon-i1-…`), written to `data-id-prefix` on the island marker and restored when the island hydrates. It holds while the components that call it render in the same order on both sides; a streamed Suspense boundary that resolves out of order is the exception.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The URL-attribute guard (`isUnsafeUrl` / `UNSAFE_URL_RE`, shared by the client, compiled-template and SSR renderers) now also blocks `vbscript:` URLs, matching the `pyreon/no-script-url` lint rule and the router's redirect guard.
- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/reactivity@0.54.0

## 0.53.0

### Minor Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

### Patch Changes

- [#3866](https://github.com/pyreon/pyreon/pull/3866) [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apply compiled static mixed-checkbox props as live DOM state. Expose indeterminate in input JSX types. Apply mixed-checkbox and media-muted props to their live DOM properties. Preserve media attribute defaults and add diagnosis guidance for live boolean state and serialized form defaults.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#2884](https://github.com/pyreon/pyreon/pull/2884) [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `<Async>` and `use()` — two primitives that remove the two most-repeated shapes in Pyreon app code.

  **`<Async>`** renders one of pending / error / empty / data from any async-shaped source, replacing the hand-written guard chain at every data boundary (38 such chains across the repo's own example apps). The `of` prop is structural rather than a dependency — anything exposing `isPending` / `isError` / `error` / `data` accessors satisfies `AsyncLike<T>`, so `@pyreon/query` results, `@pyreon/http` resources and hand-rolled sources all work without `@pyreon/core` importing any of them.

  Two deliberate semantics, both regression-locked:

  - **There is no rethrowing default for errors.** An error thrown from a reactive re-run is NOT caught by `<ErrorBoundary>` — only a throw during the initial mount is — so rethrowing would escape unhandled on exactly the common case, a request that fails after mount. Omitting `error` renders nothing and warns once in development.
  - **An empty array with no `empty` prop is passed to `children`**, so a list that renders its own empty state keeps working instead of silently vanishing. Only `null`/`undefined` renders nothing, because there is no value to hand to `children`.

  **`use()`** composes element behaviours into a single ref. A `Directive` is a plain `(el) => cleanup | void`, so attaching N behaviours costs one attribute instead of a ref declaration, N hook calls and a ref attach. Nothing is special-cased by the compiler or renderer — `use()` returns an ordinary `RefCallback`, which the runtime already invokes with the element on mount and `null` on unmount. Cleanups run in reverse attach order; falsy entries are skipped so a directive can be applied conditionally inline; and a re-attach without an intervening detach tears the previous registration down first, so listeners cannot pile up.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The framework-wide colour mode now reaches the rest of the framework.

  - **`@pyreon/core`:** `useProvidedColorMode()` returns the mode an app explicitly set (`<PyreonUI mode>` / `<ColorModeProvider mode>`), or `undefined` when none did. It is for components whose own default is not "follow the system", so adopting the shared mode never flips them on a page that never asked.
  - **`@pyreon/flow`:** with no `colorMode`, a flow takes the app's colour mode, and is still light when the app set none. An explicit `colorMode` still wins.
  - **`@pyreon/code`:** an editor created without a `theme` follows the app's colour mode once mounted in `<CodeEditor>`, live. An explicit `theme` still wins, and with no app mode the default is still light.
  - **`@pyreon/zero`:** the theme now also declares the CSS `color-scheme` on `<html>`, beside `data-theme`, in `setTheme`, on setup and in the pre-paint script. Native form controls and scrollbars follow it, and so does the shared colour mode, so a zero theme toggle reaches flow and the code editor with no wiring. **`themeScriptCspHash` changed with the script:** an app that pinned the old hash in its own `Content-Security-Policy` header must take the new value.
  - **`@pyreon/native-compiler`:** `useColorMode()` lowers to the platform scheme read, exactly as `useColorScheme()` does.
  - **`@pyreon/hooks`:** `useColorScheme()`'s docs point to `useColorMode()` for theming; it reads the OS only.

- [#2879](https://github.com/pyreon/pyreon/pull/2879) [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `elementRef()` — one value that is both the ref and the element accessor

  Eleven hooks across `@pyreon/hooks` and `@pyreon/dnd` take their target as
  `() => HTMLElement | null`. That forced three touchpoints for one concept:
  declare a `let`, hand-write the thunk, wire the ref back. Repo-wide that is
  50 declarations and 194 thunk sites; a single kanban card writes the same
  thunk twice because it uses two hooks on one element.

  ```tsx
  const panel = elementRef<HTMLDivElement>()
  useClickOutside(panel, close)   // it IS () => T | null
  useElementSize(panel)           // …and N hooks share it
  <div ref={panel}>               // …and it IS a ref
  ```

  Purely additive: every existing hook takes it unchanged, because it already
  has the accessor shape they declare. `.current` is kept so it drops into code
  written against `createRef`.

- [#2916](https://github.com/pyreon/pyreon/pull/2916) [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lazy component children — a component's sole JSX child is now built when the component READS `props.children`, not when the `jsx(Comp, …)` argument is evaluated.

  `<Provider><div>{useCtx()}</div></Provider>` lowers to `jsx(Provider, { children: _tpl(html, bind) })`, and `_tpl(…)` is an argument: it ran before `Provider`'s body, so every binding in that child snapshotted the context owner from BEFORE `provide()` and resolved to the default value. Measured on the previous release: the client rendered `DEFAULT`, plain SSR rendered `PROVIDED`, and SSR with `ssrTemplate` (default-on via the vite-plugin) rendered `DEFAULT` — wrong on the client and disagreeing with itself across the flag. The accessor form `{() => useCtx()}` was equally affected, because deferring the read does not move the effect's construction.

  Both compiler backends now emit `{_lc(() => _tpl(…))}` (and `{_lc(() => _ssr(…))}`) for a component's sole child. `_lc` is a memoized, untracked thunk branded as a reactive prop, so the existing `makeReactiveProps` step turns it into a property getter — `props.children` still yields the same VALUE it always did, leaving every structural children consumer untouched. A component that never reads its children now builds nothing at all, which also removes an orphaned, undisposable binding those children used to leave behind.

  Components with two or more children keep the previous eager behaviour: there `props.children` is an array, and deferring it would change what that array contains.

- [#3731](https://github.com/pyreon/pyreon/pull/3731) [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydrating a `lazy()` whose client chunk has not landed no longer rebuilds its server-rendered region. The server's nodes stay in place (no fallback, no empty gap) and are hydrated once the chunk loads, inside the context owner of the hydration point — so node identity, focus and typed input survive. Covers core `lazy()`, the react/preact/solid-compat `lazy` and vue-compat's `defineAsyncComponent` (including `suspensible: false`, as Vue's hydration awaits every async wrapper).

  `lazy()` now renders through an accessor, which also fixes a lazy mounted while its chunk was loading and NOT inside a `<Suspense>` rendering nothing forever. Its server output gains a `<!--$-->…<!--/$-->` range, like any reactive child. solid-compat's `lazy` now starts loading on first render, as Solid does. `pyreon doctor diagnose` explains a failed code-split chunk.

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

- [#3653](https://github.com/pyreon/pyreon/pull/3653) [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onCleanup()` called synchronously in a component body now belongs to that component: it runs exactly once, when the component unmounts. Previously it only registered while an effect run was open, so a root-mounted component's setup-time cleanups never ran (listeners, sockets and watches leaked), and a component mounted inside `<For>` / `<Show>` / a routed page handed its cleanups to that boundary's effect, whose re-runs fired them while the component was still mounted (adding a `<For>` row tore down the listeners of every existing row).

  `EffectScope.runInScope(fn)` now owns `onCleanup()` calls made in `fn` the same way, running them on `stop()`. This also makes `onCleanup()` inside `onMount()` run on unmount (it was silently dropped), and keeps a store first created inside a component from handing its setup cleanups to that component.

  Behaviour change: code that relied on setup-time `onCleanup` never firing will now see it fire on unmount. `onCleanup` inside `effect()` is unchanged.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One light/dark mode for the whole framework. `useColorMode()` in `@pyreon/core` returns the mode in scope: the nearest `<ColorModeProvider mode>` or `provideColorMode(mode)`, else the page's declared `color-scheme`, else `prefers-color-scheme` (light on the server). `mode` is `'light'`, `'dark'` or `'system'`, or an accessor. `systemColorMode()` is the page-and-OS half alone.

  `<PyreonUI mode>` now provides it, so everything below a PyreonUI follows the UI system's mode with no extra wiring.

  **Breaking, `@pyreon/charts`:** charts read the shared mode, so a chart below a dark `<PyreonUI>` is dark. `<ChartThemeProvider>` no longer takes `mode`: set it with `<PyreonUI mode>` or `<ColorModeProvider mode>`. `systemChartMode()` is now `systemColorMode()` in `@pyreon/core`. The provider hands down a theme per mode, so a mode set below a provider still picks that provider's `light` / `dark` override. `pyreon doctor diagnose` explains both upgrade errors.

  **Native:** a literal `<ColorModeProvider mode>` or `<PyreonUI mode>` is a compile-time scope the charts below inherit, and it re-resolves an outer provider's per-mode overrides. `'system'` keeps the platform scheme. A reactive mode on `<ColorModeProvider>` warns by name; on `<PyreonUI>` it is silent, as it was before. In both cases the charts below follow the platform scheme instead of being pinned to light.

- [#3637](https://github.com/pyreon/pyreon/pull/3637) [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Published type declarations now compile strictly (`skipLibCheck: false`), and no longer degrade to `any` under the default `skipLibCheck: true`.

  - `@pyreon/core`: component props may be a plain `interface`. `ComponentFn`, `defineComponent`, `lazy`, `Defer`, `HigherOrderComponent` and `h()` bounded props by `Record<string, unknown>`, which an interface does not satisfy (no implicit index signature). `ComponentFn<ButtonProps>` was TS2344, and every `@pyreon/elements` props type violated the bound once emitted into a `.d.ts`. The bound is now `object`; `Props` is unchanged.
  - `@pyreon/rocketstyle`: the origin-props parameter of `RocketStyleComponent` accepts interface-typed props for the same reason.
  - `@pyreon/validate`: `s.string().iso.date()` / `.dateTime()` / `.time()` returned `any` to consumers. The inferred type put polymorphic `this` inside an object type literal, which is invalid in a declaration file. It is now typed as the named `IsoChecks<this>`, and the chain stays typed.
  - `@pyreon/feature`: its declarations import `@tanstack/table-core`, which it now declares as a dependency. Before, the import resolved only where the package manager hoists transitive dependencies.
  - `@pyreon/document-primitives`: declares `@pyreon/ui-core`, which its declarations import.

- [#3734](https://github.com/pyreon/pyreon/pull/3734) [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` now shows its fallback for an async descendant at ANY depth, not only its direct child — the React / Vue model. A still-loading `lazy()` (core, react/preact/solid-compat) or suspensible `defineAsyncComponent`, or an `async function` component, registers with the nearest boundary. While it waits the boundary's content stays mounted off-screen (moved into a detached fragment, not torn down), so its ancestors keep their DOM and state and set up once; a descendant that starts loading after the boundary resolved brings the fallback back the same way. An inner `<Suspense>` catches its own descendants. Hydration never shows a fallback over server content. On the client a `<Suspense>`'s output is bracketed by two comment markers.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3165](https://github.com/pyreon/pyreon/pull/3165) [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the pre-release audit's long tail: a fail-open URL guard, an inert verification axis, an unnecessary supply-chain surface, and two overstated claims

  **`isSafeImageDataUri` failed OPEN on a malformed percent-escape.** The base64 branch returns "unsafe" when `atob` throws; the percent branch caught the `decodeURIComponent` failure, kept the raw still-encoded payload, and scanned that — but the scripted-SVG regex matches `<script` and ` on…=`, neither of which appears in `%3Cscript%3E`. So one trailing `%` took a payload from blocked to allowed. The function's own docstring already promised the base64 branch's behaviour for both, so the two branches disagreeing was the whole defect. Scoped to `src`/`srcset`/`poster` on image/video elements where a scripted SVG does not execute, so this is defence-in-depth — reported because a guard that fails open is worse than one that does not exist: it is relied on.

  **`@pyreon/atlas`'s route axis was inert.** `installRouter` had zero callers and `Scenario.route` had zero readers while `routerPlugin` was publicly exported, so a `routerPlugin({ urls })` config produced the expected doubled scenario count with names like `Profile @ /users/999` — and every one passed having mounted with no router installed. Two different URLs rendered byte-identically and both reported `pass`. The router is now installed around the scenario mount through a registration seam (the plugin publishes an installer; the plugin that owns mounting consumes it, so there is still ONE owner of the router's install/dispose), disposed in the same window so it cannot answer for the next scenario, and a route that CANNOT be applied is reported as a finding rather than passing silently.

  **`@pyreon/code`'s 15 `@codemirror/lang-*` packages move from `optionalDependencies` to optional peers.** `optionalDependencies` reads as optional and is not: every package manager installs them by default, so every consumer carried their install weight and CVE surface for grammars they never load. Each is reached through a lazy `import()`, which is exactly the shape `@pyreon/document` moved to `peerDependenciesMeta.optional` for the same reason.

  **The Vercel revalidate handler compares its secret in constant time.** It was `secret !== expected` under a comment calling it "constant-time-ish"; `!==` short-circuits at the first differing byte regardless of length, which is precisely the leak the phrase claimed to avoid. Length is compared separately because `timingSafeEqual` requires equal-length buffers — that leaks the secret's LENGTH, which is stated rather than hidden.

  **`serverIsland` documents that its props are client-controlled.** The fragment endpoint is public and unauthenticated; the island NAME is allowlisted, the props are not, so a fragment renders with attacker-chosen props inside a full request context. That is the intended design, but neither the JSDoc nor the manifest said so — an island that reads a `userId` prop and returns that user's data is an IDOR by construction. Now named as the first entry in the API's `mistakes`, so it reaches `llms.txt` and the MCP reference too.

- [#3725](https://github.com/pyreon/pyreon/pull/3725) [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compat-layer `lazy()` / `defineAsyncComponent()` now take part in the SSR lazy contract: `renderToString` and `renderToStream` wait for a still-loading chunk (via `__load`) instead of rendering nothing or the `<Suspense>` fallback, and hydration adopts the server content.

  - The compat `jsx()` runtimes wrapped a lazy component, hiding `__loading` / `__load` behind the wrapper — `<Suspense>` never showed its fallback on the client and the server could not see a pending chunk. Compat lazies are now marked `nativeCompat`.
  - `@pyreon/react-compat` and `@pyreon/preact-compat` previously re-exported `@pyreon/core`'s `lazy`, which mounts the loaded component raw: a lazily-loaded component using hooks threw "Hook called outside of a component render". Their `lazy` now mounts it through the compat wrapper, like `jsx()` does.
  - `@pyreon/solid-compat`'s `lazy` and `@pyreon/vue-compat`'s `defineAsyncComponent` expose `__load` (settles, never rejects) and keep their load-on-first-use semantics.
  - `@pyreon/vue-compat`'s `<Suspense>` renders core's `Suspense` as a child vnode instead of calling it, so the server recognises the boundary.
  - `@pyreon/core`'s `Suspense` is marked `nativeCompat`, so react/preact/vue-compat's `jsx()` no longer wraps it (solid/svelte-compat already routed it natively).
  - solid/svelte-compat's component wrapper forwards `__load` alongside `__loading`, so a core `lazy()` reaching it is still waited for on the server.
  - `@pyreon/compiler`: a diagnose-catalog entry for "Hook called outside of a component render" pointing at a core `lazy()` used in a compat app.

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

- [#3043](https://github.com/pyreon/pyreon/pull/3043) [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SVG geometry attributes (`x`, `y`, `x1`/`y1`/`x2`/`y2`, `cx`/`cy`/`r`/`rx`/`ry`, `width`, `height`, `points`) accept the reactive accessor form (`x={() => …}`) in the JSX types, matching `fill` / `stroke` / `d` / `transform` / `opacity`. Type-only widening — the runtime already resolves accessor-valued attributes; the fix for a missing variant belongs here, never an `as never` cast at the call site.

- [#3432](https://github.com/pyreon/pyreon/pull/3432) [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(core,runtime-server,runtime-dom): two guards keyed on one spelling of a thing with several

  **A lowercase `on*` prop became a live inline handler in SSR output.** The
  event-prop skip required an UPPERCASE third character, so the lowercase
  spelling — the real HTML event-handler content attribute — fell through:

  ```
  h('div', { onclick: 'alert(1)' })            ->  <div onclick="alert(1)">
  h('img', { src: 'x', onerror: 'alert(1)' })  ->  <img src="x" onerror="alert(1)">
  ```

  live in the server-rendered HTML, which the browser runs before any framework
  code. The reachable vector is a spread of a user-keyed object — verbatim the
  threat model `UNSAFE_ATTR_NAME_RE` already documents, and invisible to it
  because `onclick` contains no breakout character.

  The skip runs BEFORE the `typeof value === 'function'` resolution, so the same
  hole meant a lowercase `on*` holding a FUNCTION was CALLED during render: a
  typo'd `onclick={handleDelete}` executed `handleDelete` on the server.

  Fixed with a NAME SET (`EVENT_HANDLER_ATTRS`, 112 entries) rather than
  `/^on[a-z]/`, because the broad regex also eats `once` and `onyx`, which are
  ordinary attributes an existing spec asserts must still render.

  **`formAction` bypassed the URL guard on every path.** The guard keys on the
  JSX PROP name while SSR emits the lowercased ATTRIBUTE name. `formAction` is an
  advertised typed prop, so the idiomatic TSX spelling was the unguarded one —
  and `formaction` overrides `<form action>`, which is in the set precisely
  because `javascript:` executes on submit:

  ```
  <button formAction="javascript:alert(1)">  ->  formaction="javascript:alert(1)"
  <button formaction="javascript:alert(1)">  ->  (blocked)
  ```

  `isUrlAttr` now resolves the name before asking, in one place, so no call site
  can key on the wrong spelling again.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#3634](https://github.com/pyreon/pyreon/pull/3634) [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Signal-driven props now stay live on `<Dynamic>`, `<VisuallyHidden>`, `<LiveRegion>` and `<SkipLink>`. Each destructured its props, which reads every getter-backed prop once at setup: the documented `<Dynamic component={components[current()]} />` never switched component, and forwarded attributes (and `LiveRegion`'s `politeness`, `SkipLink`'s `href`) froze at their first value. They now use `splitProps`/`mergeProps`. A static `component` on `<Dynamic>` still renders a plain node; a reactive one renders through an accessor so a change remounts the new component (SSR and hydration verified).

- [#2895](https://github.com/pyreon/pyreon/pull/2895) [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(core): cut two allocations per JSX element and one per reactive prop on the component-mount path

  Attribution for the deep-component-tree mount scenario (2,047 components) put
  29% of self time in the props pipeline, ahead of every DOM call. Two changes,
  both allocation removals on paths that run once per component:

  - **`jsx()` zero-copy path.** When an element has no `children` and no `key`,
    both existing paths reduce to "hand `props` through unchanged" — the
    value-copy branch copies every data property, the descriptor branch
    re-defines every descriptor, and neither adds or removes a key. The original
    object is exactly what they produce, so it now goes straight to `h()`. That
    skips `Object.getOwnPropertyDescriptors` (one descriptor object PER KEY, plus
    the container) and the rest-spread. It also preserves getter-shaped reactive
    props by construction, because nothing is read. Covers the dominant childless
    shapes: `<Comp prop={x} />`, `<img src=… />`, `<Icon name=… />`.

  - **`makeReactiveProps()` single pass.** Was scan-then-build, reading every key
    twice for any component carrying a compiler-wrapped reactive prop. Now copies
    on first reactive prop and backfills the keys already scanned. All-static
    components still return the input object untouched, which is the property the
    scan-first shape existed to guarantee.

  Measured on that scenario with both builds served at once and the arms
  alternated per pass, so both see the same machine: **4.90 → 4.50 ms, −8.2%,
  confidence intervals separated** (60 samples per cell). Vanilla, SolidJS, React,
  Preact and Vue all stayed inside their intervals across every run, which is the
  control a Pyreon-only change has to pass. Context propagation over the same tree
  is unchanged.

  No API change and no behavioural change; the getter-preservation contract that
  these paths exist to protect is unchanged and newly pinned by regression specs
  for the key, inherited-`children`, and live-getter cases.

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

- [#3515](https://github.com/pyreon/pyreon/pull/3515) [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: closes five README/manifest gaps against shipped 0.52-cycle APIs, found by auditing every package README against its real exports.

  - **`@pyreon/core`** — `<Async>`, `use()` (already in the manifest but undocumented in the README) and `elementRef()` (missing from BOTH the README and the manifest) are now documented. `elementRef` gets a new manifest `api[]` entry with a real `mistakes` catalog, and the package `longExample` now demonstrates all three primitives so they surface in `llms-full.txt` / the MCP `api-reference` (the manifest's `longExample`, not `api[].example`, is what drives that section).
  - **`@pyreon/sync`** — the multiplatform pure-TS CRDT engine (`pyreonAdapter`, `PyreonCrdtAdapter`, `PyreonCrdtDoc`, `createActorId`, `connectPyreonSync`, `webSocketChannel`, `createNativeSyncHost`) shipped via [#2824](https://github.com/pyreon/pyreon/issues/2824)/[#3207](https://github.com/pyreon/pyreon/issues/3207) and was undocumented everywhere — the README's own roadmap table still implied only the Yjs engine had landed. Adds a "Multiplatform engine" README section, 7 new manifest `api[]` entries, and a roadmap row.
  - **`@pyreon/table`** — `createTableState` (the dependency-free, PMTC-lowerable table-state core) was documented in the manifest but absent from the README, which reads as TanStack-only. Adds a full section + a comparison table + a gotcha distinguishing it from `useTable`.
  - **`@pyreon/router`** — `safeRedirectLocation` / `classifyRedirectTarget` (public open-redirect-guard exports) get a short "Redirect-target security" subsection under `notFound() / redirect()`.
  - **`@pyreon/hooks`** — the README's "full surface" table-count line said "55 hooks across 7 categories" against a real 65 (the prose line three lines above it was correct and already guarded by `check-doc-claims`; this second, unguarded restatement of the same number silently drifted on its own). The table itself listed three hooks that do not exist (`useRootSize`, `useSpacing`, `useThemeValue`) and was missing 19 real ones across Interaction/Data (`useBluetooth`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useDeviceInfo`, `useCamera`, `useAudioRecorder`, `useWakeLock`, `useAppState`, `useCrashReporter`, `useAuth`, `useDatabase`, `useGeolocation`, `useMap`, `useWebSocket`, `useSecureStorage`, `usePush`, `usePayments`). The table is now a verified 1:1 match against `src/index.ts`'s real exports (programmatically diffed).
  - **`@pyreon/cli`** — `check-doc-claims` gains a guarded claim site for the hooks README's table-count line, closing the exact gap that let it drift silently: `packages/tools/cli/src/doctor/gates/doc-claims.ts`'s `hook export count` check previously only watched the prose line in that file, not this second restatement a few lines below it. Bisect-verified: reverting the new claim spec makes the new regression test fail with `expected +0 to be 1` (drift undetected); restored, it passes.
  - **`@pyreon/mcp`** — `api-reference.ts` regenerated (`bun run gen-docs`) from the `@pyreon/core` / `@pyreon/sync` manifest edits above; no hand edits.

  No runtime behavior changes in any package.

- [#3611](https://github.com/pyreon/pyreon/pull/3611) [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Smaller client bundles: the client no longer ships the ~160-name event-handler list. `runtime-dom` and `@pyreon/head`'s DOM syncer now ask the element which lowercase `on*` names are real handlers (`key in el`, new `isElementEventHandlerAttr` export) — the engine's exact answer — while SSR keeps the list. The template cache is a plain FIFO `Map` (drops the `@pyreon/sized-map` dependency), and a signal's production read closure no longer carries a dev-only rest parameter. The krausest-style table app bundle goes from 16.6 KB to 15.7 KB gzipped.

- [#3715](https://github.com/pyreon/pyreon/pull/3715) [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR now waits for a `lazy()` component whose chunk has not loaded yet, the same way it waits for an async component. Before, `renderToStream` swapped an EMPTY template into a `<Suspense>` boundary, replacing the fallback with nothing, and `renderToString` left the fallback in place. This hit the first request after a lazily-evaluated chunk.

  `lazy()` exposes the settle promise as `__load()`. A streamed Suspense swap template is now bracketed with the same `<!--$-->…<!--/$-->` range the string renderer emits, so hydration adopts the swapped-in content instead of rebuilding it. Before, an async child was mounted a second time beside the server's copy.

  `pyreon doctor diagnose` now recognises the "Suspense boundary caught an error — fallback will remain" line. A failed `lazy()` import on the server surfaces there.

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

- [#3737](https://github.com/pyreon/pyreon/pull/3737) [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR no longer serializes ten WebKit-only event-handler attributes (`onbeforeload`, `onorientationchange` and eight `onwebkit*` names). Chromium does not expose them, so the Chromium-run vocabulary ratchet never listed them in `EVENT_HANDLER_ATTRS`; WebKit compiles each into an inline handler, so a string-valued prop of that name reaching the server renderer (for example through a spread of user-keyed data) produced executable markup for Safari users. The client path was already safe — it asks the element which names are handlers. Both compiler backends' SSR fast-path sets are updated in lockstep.
- Updated dependencies [[`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/reactivity@0.52.0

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

- A reactive accessor was legal as a SOLE child and rejected among MULTIPLE children. (abd71ef)

  ```tsx
  <Text>{count}</Text>          // ✅ sole child — hits the accessor arm
  <Text>Count: {count}</Text>   // ❌ two children — hits the atoms-only arm
  ```

  `VNodeChild`'s array arm was `VNodeChildAtom[]` — atoms only — so an accessor
  could not appear alongside anything else. That is the most common reactive
  pattern there is, and it failed on the canonical `@pyreon/primitives` while the
  IDENTICAL shape on a DOM element compiled, because the JSX runtime already types
  children as `VNodeChild | VNodeChild[]`.

  `mountChild` has always mounted accessors anywhere in a children array. Only the
  type disagreed, which is why nothing broke at runtime and nothing caught it.

  FIXED AT THE ROOT, and the first attempt is worth recording because the failure
  was the useful signal. Widening `ChildrenProp` in the primitives broke ELEVEN
  internal `h()` call sites; that read like "the narrow type is load-bearing" but
  actually meant "you are patching a symptom". Widening `VNodeChild` itself needed
  ZERO call-site changes. 11 vs 0 is the tell.

  Two honest consequences:

  - `VNodeChildAccessor`'s RETURN needed the same widening, or `suspense.ts`
    could not express its own children (`h(Fragment, null, () => …)`).
    Deliberately `() => VNodeChildAtom | VNodeChild[]` and NOT `() => VNodeChild`
    — the latter would also permit an accessor returning an accessor, which the
    runtime renders as a function rather than unwrapping.
  - `@pyreon/toast`'s `resolve` carried a comment asserting "a reactive child
    callback may not RETURN an accessor (it must yield an atom)". This change
    makes that untrue, so the type was widened to match and the comment
    corrected rather than cast past.

  Blast radius measured, not assumed: the pre-fix run isolated every failure to
  ONE real file (toaster.tsx) — the rest were downstream consumers reporting the
  same line. Whole-monorepo typecheck is clean, `@pyreon/core` 625/625,
  `@pyreon/toast` 130/130.

  This clears 5 of the 8 remaining type errors in the flagship native counter
  example, which is how the asymmetry was found.

- Updated dependencies:
  - @pyreon/reactivity@0.51.0

## 0.50.0

### Patch Changes

- [#2414](https://github.com/pyreon/pyreon/pull/2414) [`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: correct stale README examples.

  - `@pyreon/form`, `@pyreon/state-tree`, `@pyreon/i18n` READMEs documented a
    `formRegistry` / `stateTreeRegistry` / `i18nRegistry` import from their
    `/devtools` subpath, but those subpaths export individual functions
    (`getActiveForms`/`getFormSnapshot`/`onFormChange`, etc.), not a registry
    object — the examples didn't compile. Rewritten against the real API.
  - `@pyreon/core` README now documents `useControllableState`, which moved to
    `@pyreon/core` (it's a props primitive, re-exported from `@pyreon/hooks`).

- Updated dependencies []:
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Minor Changes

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

### Patch Changes

- [#2394](https://github.com/pyreon/pyreon/pull/2394) [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom,core): allow safe SVG through the innerHTML sanitizer, and add `mask`/`<image>` + downstream augmentation to SVG types

  Two SVG gaps a downstream report surfaced:

  **`innerHTML` silently stripped all SVG** (`@pyreon/runtime-dom`). The fallback sanitizer's allowlist held only HTML tags, so `<span innerHTML="<svg>…</svg>">` had every SVG element replaced with a text node — an entire icon set could render blank with no error or warning, and the only escape (`setSanitizer`) is global. A curated safe-SVG profile (shape / gradient / clip / mask / text / filter-primitive elements, mirroring DOMPurify's default SVG profile) now passes through, while `<script>`, `<foreignObject>`, `<style>`, and SMIL animation elements stay excluded and `on*` / `javascript:` (now including `xlink:href`, whose localName the URL guard previously missed) are still stripped.

  **SVG types missing `mask`, `<image>`, and augmentability** (`@pyreon/core`). `SvgAttributes` had `maskUnits`/`maskContentUnits` (attributes OF a `<mask>`) but not `mask` (the reference TO one), plus no `filter`, opacity/dash, or filter-primitive attributes; `JSX.IntrinsicElements` lacked `<image>` and every SVG filter element (they fell through to the HTML catch-all and lost SVG typing). All added. SVG attributes are augmentable downstream via `declare module '@pyreon/core' { interface SvgAttributes { … } }` (now documented in the `SvgAttributes` JSDoc) — use that form, not `declare global { namespace JSX }`, which declares a separate interface that does not merge.

- Updated dependencies []:
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- [#2369](https://github.com/pyreon/pyreon/pull/2369) [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Whole-class bundle-size fix: every module-level `nativeCompat(X)` STATEMENT (28 sites across 16 packages) converted to the `/* @__PURE__ */` assignment form. Inside a built lib's shared chunk the bare statement is an unremovable side effect that retains the component's body in every consumer bundle that never imports it — measured ~1.2KB gz of dead transition machinery in a mount-only app from runtime-dom's three sites alone; the sweep applies the same fix to ErrorBoundary, HeadProvider, Router components, RouteAnnouncer, Form components, providers across i18n/permissions/query (6 sites)/toast's Toaster, and the ui-system providers. Marker semantics are unchanged (`nativeCompat` returns the same fn; live-probed and locked by the existing native-marker suites). Two new locks: a lib-level tree-shake spec (mount-only bundle must not contain transition machinery, with a positive control) and a repo-wide census guard that fails on any new bare statement.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0

## 0.47.0

### Patch Changes

- [#2342](https://github.com/pyreon/pyreon/pull/2342) [`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Widen the reactive-accessor form of 8 ARIA attribute types to permit an `undefined` return — `aria-label` (the reported gap) plus `aria-hidden` / `aria-disabled` / `aria-expanded` / `aria-selected` / `aria-checked` / `aria-required` / `aria-readonly`. The runtime already removes the attribute when a dynamic value resolves to `undefined`, and `aria-x={cond ? 'true' : undefined}` is the documented recommended shape — but these accessors were typed `() => T` (no undefined), inconsistently with the neighbouring `role` / `aria-describedby` / `aria-current` / `aria-invalid`, forcing `?? ''` workarounds for a purely type-level gap. Type-only; no runtime change.

- Updated dependencies []:
  - @pyreon/reactivity@0.47.0

## 0.46.0

### Minor Changes

- [#2287](https://github.com/pyreon/pyreon/pull/2287) [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(url-guard): `isUnsafeUrl` first-char fast path — skip the regex for the safe common case

  The shared URL-injection guard (`@pyreon/core/url-guard`, used by BOTH the SSR `renderProp` and the client `setStaticProp`/DOMParser sanitizer) tested `UNSAFE_URL_RE = /^\s*(?:javascript|data):/i` on every URL-bearing attribute. New `isUnsafeUrl(url)` adds a `charCodeAt(0)` fast path that is PROVABLY equivalent: a `^\s*(?:javascript|data):` match needs the first non-whitespace char to be `j`/`J` or `d`/`D`, so a first char in printable ASCII (33–126) that isn't one of those cannot match — return safe without the regex (`http…`→`h`, `/…`, `#…`, `mailto:`→`m`, digits, …). Conservative on the margins: whitespace (≤32, ASCII controls the regex can skip) and non-ASCII (≥127, possibly UNICODE whitespace like ` `/` ` which `\s` matches — a naive `c > 32` predicate would WRONGLY pass these) fall through to the authoritative regex.

  Security is unchanged — every `javascript:` / `JavaScript:` / ` javascript:` / `\tdata:` / ` javascript:` still reaches and is rejected by the regex; `data:image/*` on image contexts still allowed. Locked by a 5000-seed equivalence fuzz + an explicit unicode-whitespace matrix (bisect-verified: the naive `c > 32` predicate fails both the equivalence and security tests on ` javascript:`). `renderProp`, the client guard, and the SSR fast-path's `_ssrAttrUrl` all route through it, so both render paths get the win and stay byte-identical.

### Patch Changes

- Updated dependencies [[`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5)]:
  - @pyreon/reactivity@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/reactivity@0.44.0

## 0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1645](https://github.com/pyreon/pyreon/pull/1645) [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `onFocusIn` / `onFocusOut` JSX event types; Toaster pauses on keyboard focus

  - **`@pyreon/core`**: the JSX event surface now types `onFocusIn` / `onFocusOut`
    — the **bubbling** focus events (unlike the non-bubbling `onFocus` / `onBlur`),
    so a handler on a container fires when focus moves to/from any descendant.
    The runtime already delegated these events (`onFocusIn` → `focusin` via the
    generic `on*` lowercasing + `DELEGATED_EVENTS`); only the types were missing.
  - **`@pyreon/toast`**: the Toaster now mirrors its pause-on-hover with
    **pause-on-focus** (`onFocusIn` / `onFocusOut`), so a keyboard user tabbing
    into a toast (e.g. its close button) pauses auto-dismiss the same way a mouse
    user does on hover.

- [#1755](https://github.com/pyreon/pyreon/pull/1755) [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Type the `role` HTML attribute as a `AriaRole` union (new exported type)
  instead of bare `string`. Gives `role="…"` literal autocomplete +
  discoverability of the WAI-ARIA 1.2 role tokens, while the `(string & {})`
  member keeps the union OPEN — any string still assigns (custom/abstract
  roles, `role={dynamicString}`, future tokens), so this is a non-breaking
  DX refinement, not a restriction (it does not type-error on typos). The
  accessor form is `role={() => cond() ? 'tab' : undefined}`. Mirrors
  React's `AriaRole`.

### Patch Changes

- [#1736](https://github.com/pyreon/pyreon/pull/1736) [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(form): auto-wire field accessibility (zero-config ARIA)

  `register(field)` now returns, in addition to value/onInput/onBlur, an
  auto-generated stable `id` plus reactive `aria-invalid` (`'true'` while the
  field has an error, attribute removed when valid) and `aria-describedby`
  (points at the field's error element while errored). New `errorProps(field)`
  and `labelProps(field)` helpers (on both `useForm` and `useField`) return
  ids that AGREE with the input, so:

  ```tsx
  <label {...form.labelProps('email')}>Email</label>
  <input {...form.register('email')} />
  {() => form.fields.email.error()
    ? <span {...form.errorProps('email')}>{form.fields.email.error()}</span>
    : null}
  ```

  gives full label↔control and input↔error association + an announced error
  (`role="alert"`) with no hand-threaded ids — all derived from existing field
  state, reactive in place (0 re-renders). This makes the most common form a11y
  mistake the zero-effort path, and resolves the label↔control association an
  AST lint rule structurally can't (the deferred `control-needs-label` cliff) at
  the runtime layer where the ids are knowable.

  `@pyreon/core` (patch): the JSX `aria-invalid` and `aria-describedby`
  attributes now also accept the reactive accessor form (`() => …`), matching
  `aria-required`/`aria-readonly`. Additive — existing static usage is
  unchanged.

- Updated dependencies []:
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- [#1601](https://github.com/pyreon/pyreon/pull/1601) [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: remove provably-unreachable defensive branches + harden test coverage
  (no behavior change).

  `SizedMap.set`'s eviction and `Cell.listen`'s promote-to-Set both guarded a
  value that the surrounding invariant guarantees is always defined
  (`maxEntries >= 1` ⇒ non-empty map on evict; the promote branch only runs when
  a single listener exists). Replaced the dead `!== undefined` / truthy guards
  with a documented type assertion (the codebase's sanctioned pattern for
  provably-safe paths), eliminating uncoverable branches. SizedMap → 100% branch
  coverage; reactivity branch coverage improved. Added selector tests for the
  3rd-subscriber and selection-leaves-a-multi-subscriber-key paths.

  `@pyreon/head`'s `createNewTag` SSR guard is documented + `v8 ignore`d as the
  unreachable defensive guard it is (the only caller, `syncDom`, already returns
  on `document === undefined`); added a node-environment test that exercises the
  true SSR function-input path of `useHead`. head → 100% statements/functions/
  lines, 98.3% branches.

  `@pyreon/primitives`' web `<Button>` drops an uncoverable `?? {}` fallback in
  favor of a documented assertion (the `primary` key is statically defined).
  Added targeted tests for the residual web-primitive branches — plain-value
  (non-signal) `value`/`checked`, the asset-name `src` dispatch, and the defensive
  guard false-paths in Field/Text/Press/WebView. primitives → 100% across all four
  metrics.

  `@pyreon/runtime-server` gains SSR edge-case + dev-mode/prod-mode coverage
  (documenting that `__DEV__` is a module-load constant, so both gate sides need
  separate NODE_ENV runs) and three documented `v8 ignore`s for genuinely-
  unreachable defensive arms (the outside-ALS context-stack fallback, the
  For-symbol function-each the For component pre-resolves, the stream context-store
  nullish fallback). statements/functions/lines → 98%+, branches 88.4% → 95.2%
  (a pre-existing RED branch gate, now green). No behavior change.

  `@pyreon/create-zero`'s `listFiles` walk uses a plain `else` for the
  non-directory case (a template tree is files-or-dirs only — no symlinks), and
  gained `substitute` tests covering the unknown-`{{key}}`-kept-verbatim branch.
  create-zero → 100% statements/functions/lines, 98.7% branches (one defensive
  unreachable branch remains in the dep-version resolver).

- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/reactivity@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.32.0

### Minor Changes

- [#1503](https://github.com/pyreon/pyreon/pull/1503) [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add canonical runtime environment flags `isServer` / `isClient` to `@pyreon/reactivity` (re-exported from `@pyreon/core`).

  `isServer` is `typeof document === 'undefined'` — the most reliable "is there a DOM" discriminator (more correct than `typeof window`, which misreports Deno and polyfilled Node). Plain runtime constants, evaluated once at module load: correct in every runtime with zero bundler configuration. Use them for small environment guards (module-level singletons, lazy globals, render output that differs server vs client); for heavy server-only code prefer a `/server` subpath export, and for DOM access inside a component prefer `onMount` / `effect` (which never run during SSR).

  Internally, this replaces seven hand-rolled `typeof window` / `typeof document` env consts across `router`, `hooks`, `url-state`, `elements`, `ui-core`, and `styler` with the single primitive — removing the drift (the copies disagreed on `window` vs `document`) and the inconsistency. Behavior is unchanged in browsers and Node; the `window` → `document` switch is a strict improvement for Deno / Web Workers.

  `@pyreon/lint`'s `no-window-in-ssr` rule now recognises an imported `isClient` / `isServer` (or `isBrowser` / `isSSR`) as an SSR guard — but only when imported from `@pyreon/reactivity` or `@pyreon/core`, so `if (isClient) window.x` / `if (isServer) return` / `if (!isClient) return` are clean while a same-named local `const isBrowser = true` or a foreign-source import stays flagged.

### Patch Changes

- [#1442](https://github.com/pyreon/pyreon/pull/1442) [`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JSX type: `aria-current` now accepts a function accessor (`() => Booleanish | 'page' | 'step' | …`) for reactive values, matching the shape of `aria-selected` / `aria-disabled` / `aria-hidden`. Previously the type was static-value-only, forcing consumer code to cast with `as never` to use `aria-current={() => activeSlug() === h.slug ? 'location' : undefined}` (the canonical reactive-attr shape across Pyreon components).

- Updated dependencies [[`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.30.0

### Minor Changes

- [#1348](https://github.com/pyreon/pyreon/pull/1348) [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(core): `removeUndefinedProps` — the reactive-prop-aware undefined filter moves into core, retiring two hand-rolled copies

  `@pyreon/core/props.ts` owns Pyreon's reactive-prop encoding (`_rp`,
  `makeReactiveProps`, `REACTIVE_PROP`) and the descriptor-preserving merge/split
  utilities (`mergeProps`, `splitProps`). It did NOT own the **one remaining
  operation on that encoding** every prop-forwarding HOC needs: "copy a props
  object, dropping `undefined` data keys while preserving getter-shaped reactive
  props verbatim."

  So `@pyreon/attrs` and `@pyreon/rocketstyle` each hand-rolled it
  (`utils/attrs.ts:removeUndefinedProps`) — byte-identical bodies. **And the
  `@pyreon/attrs` copy historically shipped as a value-copy** (`result[key] =
  props[key]`), which fires getter-shaped reactive props at HOC-setup time and
  collapses the live signal to a static snapshot — silently breaking reactive-prop
  forwarding for any consumer using `attrs(Component)` directly (its own docstring
  records this). Two divergent copies of an operation core should own = the exact
  shape that lets one regress while the other stays correct.

  New `removeUndefinedProps` is exported from `@pyreon/core`, next to `mergeProps`
  / `splitProps` / `makeReactiveProps`. Both `@pyreon/attrs` and
  `@pyreon/rocketstyle` now re-export it from core (call sites import from
  `../utils/attrs` unchanged); the duplicate implementations are deleted.

  - `@pyreon/core`: new `removeUndefinedProps` export (+ manifest entry, 6 specs).
  - `@pyreon/attrs`: `utils/attrs.ts` re-exports from core (hand-roll deleted).
  - `@pyreon/rocketstyle`: `utils/attrs.ts` re-exports from core (hand-roll deleted).

  Bisect-verified (`core/src/tests/remove-undefined-props.test.ts`): replacing
  the descriptor-copy with a value-copy fails the getter-preservation specs (the
  getter fires + the prop becomes a static value); restored → 6/6. No behavior
  change — both copies were already the correct descriptor-copy form.

- [#1338](https://github.com/pyreon/pyreon/pull/1338) [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07) Thanks [@vitbokisch](https://github.com/vitbokisch)! - refactor(core): owner-based context — replace the global context stack

  Context resolution moved from a global mutable `Map[]` stack to an **owner
  chain**: each mounted component's `EffectScope` doubles as a context owner
  (`_parent` + `_contexts`), linked by the renderer so the chain mirrors the
  component tree. `provide()` writes onto the current owner; `useContext()` walks
  the owner chain; context is released when the scope is disposed.

  This deletes ~190 lines of snapshot / restore / dedup / identity-removal
  machinery whose only job was to fake tree-position across deferred mounts
  (`<Show>` / `<For>`) — and which was itself the source of the 321k-frame leak,
  the position-pop bug, and orphan frames. `@pyreon/core/src/context.ts` shrank
  425 → 236 lines, and the entire context-stack bug class is now structurally
  impossible.

  - **`@pyreon/reactivity`** (minor): `EffectScope` gains `_parent` / `_contexts`
    - `provideContext` / `lookupContext`; new exports `getContextOwner`,
      `setContextOwner`, `runWithContextOwner`.
  - **`@pyreon/core`** (minor): `provide` / `useContext` are owner-based
    (owner-first, stack-fallback for SSR + the `*-compat` layers' own
    stack-based provide/inject). The internal `captureContextStack`,
    `restoreContextStack`, and the `ContextSnapshot` type are no longer exported.
  - **`@pyreon/runtime-dom`** (patch): `mount` / `hydrate` establish the owner
    chain per component; `mountReactive` captures a single owner reference
    instead of a deduped stack snapshot.

  SSR is unchanged — it keeps the request-scoped stack (a synchronous top-down
  walk needs no band-aids). `provide` / `useContext` user APIs are unchanged.

  Perf (tight A/B vs the stack model): headline component create is neutral
  (within noise); the deferred-mount `<Show>` path is ~4% faster (the dedup +
  restore work is gone). Verified: ~3,200 unit tests + verify-modes 19/19 + 156
  real-Chromium e2e. A latent cross-test context leak (a `RouterContext` frame
  bleeding between tests) was exposed and fixed by the per-mount isolation.

### Patch Changes

- [#1349](https://github.com/pyreon/pyreon/pull/1349) [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(core): unblock Coverage (Full) — add 7 tests for owner-based context ([#1338](https://github.com/pyreon/pyreon/issues/1338))

  PR [#1338](https://github.com/pyreon/pyreon/issues/1338)'s owner-based context refactor consolidated 600 lines into 250 but
  the new arms (owner-present branches in `provide` / `withContext`, the
  `setSnapshotCapture` round-trip, defensive `popContext` / `removeContextFrame`
  when stack is empty / frame missing) had no direct unit coverage. `@pyreon/core`
  fell to 94.74% statements + 93.51% functions, failing both the package
  threshold and unblocking nobody's PR.

  This hotfix adds `context-coverage.test.ts` with 7 specs:

  - `withContext` owner-present path (lines 211-214)
  - `provide` owner-present path (lines 197-198)
  - `withContext` no-owner SSR fallback throws-and-pops correctly
  - `popContext` no-op when stack is empty (defensive arm)
  - `removeContextFrame` no-op when frame not on stack (lastIndexOf -1)
  - `removeContextFrame` finds + removes by identity (the load-bearing path)
  - SSR-style nested push/pop walks correctly

  Coverage delta:

  - statements 94.74% → 96.10% ✅
  - functions 93.51% → 94.44% ✅
  - branches 93.11% → 94.01%
  - lines 96.16% → 97.51%

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0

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

- [#1316](https://github.com/pyreon/pyreon/pull/1316) [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - refactor(core,runtime-dom,runtime-server): single-source the URL-attribute injection guard

  Extracts `URL_ATTRS`, `UNSAFE_URL_RE`, and `isSafeImageDataUri` into
  `@pyreon/core/url-guard` (`@internal`), imported by both renderers — the client
  `@pyreon/runtime-dom` (`setStaticProp` + the DOMParser sanitizer) and the SSR
  `@pyreon/runtime-server` (`renderProp`).

  Previously each renderer carried an independent copy of the guard. That drift is
  exactly what shipped the `data:image/*` placeholder allowlist to the client
  ([#1212](https://github.com/pyreon/pyreon/issues/1212), 0.28.1) but not to SSG static HTML (fixed in [#1314](https://github.com/pyreon/pyreon/issues/1314)) — collapsing both
  into one source means the two can no longer diverge. `isSafeImageDataUri` now
  takes a string `tagName` (matched case-insensitively), so the client passes
  `el.tagName` and the server passes the JSX tag.

  No behavior change: the exhaustive allow/block matrix now lives once in
  `@pyreon/core`'s `url-guard.test.ts`; each renderer keeps its existing matrix as
  a wiring regression guard, and the full `<Image>` → SSR placeholder pipeline is
  locked by a new `@pyreon/zero` integration test.

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0)]:
  - @pyreon/reactivity@0.33.0

## 0.28.1

### Patch Changes

- [#1210](https://github.com/pyreon/pyreon/pull/1210) [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(coverage): bulk-bump 31 packages' `statements` threshold 94 → 95 (already passing)

  PR 1 of the "whole-repo coverage ≥ 95%" initiative (user-approved sequence:
  by-gap-size, start with quick wins).

  Every package in this bump is **already reporting ≥ 95% actual** per
  `bun scripts/check-coverage.ts`. Locking the configured threshold in
  match prevents regressions and lets the `Coverage (Full)` CI gate enforce
  the new floor.

  **No runtime changes, no test additions** — pure config update.
  Drift-detection in `BELOW_FLOOR_EXEMPTIONS` was triggered for two
  exemption entries (`@pyreon/code`, `@pyreon/kinetic`) which had been
  listed with `currentStatements: 94`; updated to 95 with the new reason
  documenting the lift.

  Packages bumped (current actual in parens):

  - @pyreon/attrs (100), @pyreon/coolgrid (100), @pyreon/table (100), @pyreon/toast (100)
  - @pyreon/rocketstyle (99.41), @pyreon/primitives (99.26), @pyreon/i18n (99.21), @pyreon/validation (99.12)
  - @pyreon/rx (98.45), @pyreon/kinetic (98.24), @pyreon/feature (98.11), @pyreon/head (97.97), @pyreon/flow (97.94), @pyreon/form (97.94), @pyreon/document-primitives (97.82), @pyreon/preact-compat (97.68), @pyreon/server (97.54), @pyreon/svelte-compat (97.42), @pyreon/validate (98.69), @pyreon/dnd (97.33)
  - @pyreon/query (96.79), @pyreon/mcp (96.52), @pyreon/unistyle (96.36) [already 95], @pyreon/reactivity (96.13), @pyreon/connector-document (96.05), @pyreon/react-compat (96.03) [already 95]
  - @pyreon/storage (95.6), @pyreon/permissions (95.38), @pyreon/url-state (95.13), @pyreon/runtime-dom (95.02), @pyreon/code (95.02), @pyreon/core (95.68), @pyreon/vite-plugin (95.32)

  Pre-existing CI failures NOT addressed in this PR (separate follow-ups):

  - @pyreon/sized-map: 0% reported by check-coverage.ts (test detection bug — Tier 5)
  - @pyreon/styler: 93.16% < 94% threshold (Tier 3)
  - @pyreon/ui-core: 90.94% < 94% threshold (Tier 4)
  - @pyreon/zero: 91.65% < 94% threshold (Tier 4)
  - @pyreon/runtime-dom: branches 85.78% < 88% threshold (Tier 6)

  Next PR (Tier 2): close the < 1pt gaps on charts, elements, hooks,
  hotkeys, lint, router, state-tree with focused test additions.

## 0.28.0

### Patch Changes

- Updated dependencies []:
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

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Patch Changes

- [#982](https://github.com/pyreon/pyreon/pull/982) [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Kanban audit (T4.2) — close all 6 walls (W18-W23).

  **W23 — P0 reactivity bug fix** (`@pyreon/reactivity`). `runUntracked`
  now suspends `_innerEffectCollector` in lock-step with `activeEffect`.
  Child component effects created inside `mountFor`'s `runUntracked` wrap
  (PR [#490](https://github.com/pyreon/pyreon/issues/490)) were auto-registered as inner effects of the For's outer
  effect, then silently disposed on the For's next re-run — breaking
  every effect-derived subscription in the child subtree on the first
  source-signal mutation. Was a SHOWSTOPPER for any Trello/Notion/Linear/
  spreadsheet-shaped app. Bisect-verified.

  **W21 — incidentally fixed by W23 patch.** For-with-computed-indirection
  shapes (nested inside outer For-with-mutating-source) now propagate
  correctly.

  **W22 — documented** (`@pyreon/core`). `For` JSDoc + `ForProps.children`
  JSDoc now carry the canonical fix pattern (pass ID, child reads its own
  data from store).

  **W18 — cross-list groupId** (`@pyreon/dnd`). `useSortable` accepts an
  optional `groupId` — two instances with the same `groupId` share a drop
  universe via `onCrossListDrop(item)` (source removes) +
  `onCrossListReceive(item, index)` (destination inserts). No `groupId`
  keeps per-instance isolation (backward compat).

  **W19 — auto-inject entry-client** (`@pyreon/zero`). `transformIndexHtml`
  hook injects `<script type="module" src="${entryClient}">` before
  `<!--pyreon-scripts-->` automatically. Configurable via
  `zero({ entryClient: '/src/main.ts' })` or `entryClient: false` to opt
  out. Default `/src/entry-client.ts`.

  **W20 — already covered** by existing `pyreon/no-map-in-jsx` rule —
  test extended for the reactive-accessor shape `{() => items().map(...)}`.

  Closes the kanban example end-to-end. Full add → delete → filter →
  multi-mutation → reload sequence is green in real-Chromium e2e.

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/reactivity@0.33.0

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

## 0.25.0

### Patch Changes

- [#858](https://github.com/pyreon/pyreon/pull/858) [`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Extract `defineCrossModuleState(key, init)` helper. The 5 inlined `Symbol.for(...) ?? init; if (!g[KEY]) g[KEY] = …` blocks in `@pyreon/core`'s `lifecycle.ts` / `component.ts` / `context.ts` / `telemetry.ts` / `props.ts` (from [#855](https://github.com/pyreon/pyreon/issues/855)) collapse to one helper call per state var. Same `Symbol.for` keys preserved — byte-identical runtime behavior; the existing regression tests in `cross-module-state.test.ts` pass unchanged.

  The helper lives in `@pyreon/reactivity` (the lowest layer in the dep order — standalone, every other package transitively depends on it) so EVERY package can apply the same pattern. `@pyreon/core` re-exports it for backward-compat with the previous PR. Follow-up PRs will use this to harden `@pyreon/reactivity`'s own module-level state (activeEffect, batch state, scope, tracking deps), and then `@pyreon/router`, `@pyreon/store`, `@pyreon/storage`, etc.

- [#886](https://github.com/pyreon/pyreon/pull/886) [`cddc592`](https://github.com/pyreon/pyreon/commit/cddc5926f2f23d1b600d01f60fa4e72513d2b6fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Revert PR [#855](https://github.com/pyreon/pyreon/issues/855)'s `Symbol.for`-on-`globalThis` pattern in `@pyreon/core`'s 5 state files (`lifecycle.ts`, `component.ts`, `context.ts`, `telemetry.ts`, `props.ts`) — restore plain `let _foo = …` module-scope state (PR D of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  The new architecture (PRs A + B) makes this workaround unnecessary AND harmful:

  - **Bundler prevents** (PR B = [#884](https://github.com/pyreon/pyreon/issues/884)): `@pyreon/vite-plugin` injects `resolve.dedupe` for every `@pyreon/*` package — one instance per heap by construction.
  - **Sentinel detects** (PR A = [#883](https://github.com/pyreon/pyreon/issues/883)): every `@pyreon/*` package calls `registerSingleton(...)` at module load — anything that slips through prevention throws a fail-loud Error.

  PR [#855](https://github.com/pyreon/pyreon/issues/855)'s Symbol.for pattern had real costs that the new architecture eliminates:

  1. **Pollutes `globalThis`** with framework state symbols (visible to userspace, devtools, other libraries).
  2. **Breaks SSR per-request isolation** — state is process-global, ALS-backed runtime-server has to do MORE work to compensate.
  3. **Breaks test isolation** — `vi.resetModules()` doesn't reset `globalThis` state.
  4. **No enforcement** — new contributors writing `let _foo = …` silently regressed the contract.

  The `defineCrossModuleState` helper from [#858](https://github.com/pyreon/pyreon/issues/858) stays exported from `@pyreon/reactivity` and re-exported from `@pyreon/core` as a documented opt-in escape hatch for HMR state survival — it's no longer the framework contract.

  `packages/core/core/src/tests/cross-module-state.test.ts` is deleted (asserted on `Symbol.for` keys that no longer exist).

  **Ordering invariant** (per the plan): PR D MUST NOT merge until BOTH PR A ([#883](https://github.com/pyreon/pyreon/issues/883)) and PR B ([#884](https://github.com/pyreon/pyreon/issues/884)) are in `main` AND have been observed in canary for at least one week without incident. If a regression surfaces during canary, PR D simply doesn't ship — the γ workaround stays in `@pyreon/core` as a fallback while the regression is debugged.

  Validation:

  - `@pyreon/core` tests: 531 pass (was 538 — drop is the 7 deleted `cross-module-state.test.ts` specs that asserted on the now-removed Symbol.for keys)
  - Full core-layer (`reactivity`, `core`, `router`, `runtime-dom`, `runtime-server`, `head`, `server`): 2,548 tests pass
  - SSR per-request isolation via `runtime-server.setContextStackProvider()` preserved (function unchanged; just its underlying state moved from globalThis to module-scope)

- [#883](https://github.com/pyreon/pyreon/pull/883) [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Singleton sentinel default-on across every `@pyreon/*` package with module-level state (PR A of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  Each package's `src/index.ts` now calls `registerSingleton('@pyreon/<name>', <version>, import.meta.url)` at module load. The first registration records a marker on `globalThis`; a second registration with a DIFFERENT normalized location triggers detection. Default mode throws an actionable Error naming both file paths and three concrete fixes (Vite `resolve.dedupe`, `npm ls`, `bun ls`). `PYREON_SINGLE_INSTANCE=warn` demotes to `console.error`; `PYREON_SINGLE_INSTANCE=silent` opts out entirely (browser extensions, micro-frontends, nested SSR via `rocketstyle-collapse`).

  **HMR-aware.** Vite re-evaluates modules with the SAME path but possibly different query params (`?v=12345`, `?t=12345`, `?import`). The sentinel normalizes the location (strips query string) before comparing — same normalized location → HMR re-eval → silently allowed; different location → genuine dual-instance → throws.

  **Per-package detection.** The earlier prototype put the sentinel only in `@pyreon/reactivity` — insufficient because `@pyreon/core` (and every other package) has its own module-level state that can be silently corrupted under dual-load. The full plan requires per-package registration, which this PR ships.

  **Zero behavior change in correct setups.** Apps that already have a single instance of each `@pyreon/*` package (the overwhelmingly common case) see no runtime change. Apps with silently-tolerated duplicates today (sub-dep version mismatch, custom bundler config) will see their app throw at startup after upgrading with an error message naming the fix. `PYREON_SINGLE_INSTANCE=warn` is the immediate mitigation for any consumer surprised by the change.

  **Test coverage.** Contract tests at `packages/core/reactivity/src/tests/singleton-sentinel.test.ts` (57 specs) exercise the sentinel directly with synthetic `file://` URLs: default-mode throw + actionable error message, HMR re-eval allowance, `PYREON_SINGLE_INSTANCE=warn` / `=silent` escape hatches, per-package coverage across all 24 registered packages, and cross-package isolation. Bisect-verified — neutralizing the throw branch fails 49 positive-case tests; restored passes all 57. The synthetic-URL approach replaces the heavier filesystem dual-load reproducer (it's the sentinel's normalized-string comparison that matters, not Node's ESM loader behaviour).

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/reactivity@0.25.0

## 0.24.6

### Patch Changes

- [#855](https://github.com/pyreon/pyreon/pull/855) [`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777) Thanks [@vitbokisch](https://github.com/vitbokisch)! - # Cross-module `@pyreon/core` duplication — fundamentally correct fix

  **Fundamentally correct fix for the cross-module `@pyreon/core` duplication bug** that produced the dev-404 SSR `provide()` outside-setup warning storm reported in 0.24.4 (the same bug PR [#850](https://github.com/pyreon/pyreon/issues/850)'s `ssr.noExternal` papered over for Vite specifically). Same shape as `@pyreon/head`'s 0.21.0 → 0.22.0 collapse to one canonical module instance.

  ## Two-layer architecture

  ### Layer 1 — Root cause: strip `bun` + `src` from published packages (`scripts/publish.ts`)

  The `bun` condition exists to point WORKSPACE consumers at TypeScript source (`./src/index.ts`) for HMR + fast refresh during framework development. It was never meant for published consumers. Vite's `[bare]` resolver honors `bun` (→ `src/`) while Vite's `[package entry]` resolver IGNORES it (→ `lib/`) — that's how the same `@pyreon/core` could resolve to two different files in one process. Every `provide()` outside-setup warning was that structural duplication.

  `scripts/publish.ts` now performs TWO surgeries on every package's `package.json` BEFORE `npm publish` (Phase 2 already restores the workspace original after — no workspace impact):

  1. **`exports`**: strip the `bun` condition from every entry + nested subpath. Published packages emit ONLY `import` + `types`, so consumers' bundlers have ONE canonical entry. **Single resolution path → single module instance.**
  2. **`files`**: drop `src` from the array. Once `bun` is gone from exports, `src/` is unreachable through the package name — shipping it inside the tarball is pure waste (50KB-2MB per package × 53 framework packages ≈ multi-megabytes of dead weight per install). Tarball-only contains `lib/` + README + LICENSE post-strip.

  Both helpers extracted to [`scripts/lib/strip-bun-condition.ts`](scripts/lib/strip-bun-condition.ts) — 11 unit specs lock the contract (recursive nested-condition handling, array preservation, primitive pass-through, multiple `src`-form variants, real `@pyreon/core` canonical-shape strip).

  ### Layer 2 — Defense-in-depth: `Symbol.for`-keyed shared state inside `@pyreon/core`

  Even with Layer 1 eliminating the bug for npm consumers, workspace dev still uses the `bun` condition (correctly — that's the whole point of workspace dev). Layer 2 makes `@pyreon/core` defensive against ANY future module-duplication scenario by hosting all 5 module-level mutable state vars on `globalThis` under `Symbol.for` keys:

  | File           | State var                          | Symbol.for key                     |
  | -------------- | ---------------------------------- | ---------------------------------- |
  | `lifecycle.ts` | `_current` (lifecycle hooks)       | `pyreon-core/lifecycle-state`      |
  | `component.ts` | `_errorBoundaryStack`              | `pyreon-core/error-boundary-state` |
  | `context.ts`   | `_defaultStack` + `_stackProvider` | `pyreon-core/context-stack-state`  |
  | `telemetry.ts` | `_handlers` (error handlers)       | `pyreon-core/error-handlers-state` |
  | `props.ts`     | `_idCounter` (createUniqueId)      | `pyreon-core/id-counter-state`     |

  Same pattern as the existing `_bridgeHost = globalThis as PyreonErrorBridge` in `telemetry.ts:113` and `Symbol.for('pyreon:native-compat')` in `compat-marker.ts`. Both module instances reach the SAME state object via the Symbol.for lookup.

  Pattern:

  ```ts
  interface LifecycleState {
    current: LifecycleHooks | null
  }
  const KEY = Symbol.for('pyreon-core/lifecycle-state')
  const g = globalThis as Record<symbol, unknown>
  const _state: LifecycleState = (g[KEY] as LifecycleState | undefined) ?? {
    current: null,
  }
  if (!g[KEY]) g[KEY] = _state
  ```

  The `if (!g[KEY])` guard ensures the FIRST module instance creates the state; subsequent instances see it and use it.

  ## Why two layers is the fundamentally correct architecture

  | Scenario                                                                       | Layer 1 (strip)       | Layer 2 (Symbol.for) |
  | ------------------------------------------------------------------------------ | --------------------- | -------------------- |
  | Production npm consumer (Vite)                                                 | ✅                    | ✅                   |
  | Production npm consumer (Webpack/Next.js/Rolldown/Parcel/Bun)                  | ✅                    | ✅                   |
  | Workspace dev (Pyreon framework contributor)                                   | ❌ (bun still active) | ✅                   |
  | Subdep version mismatch (different consumers have different versions vendored) | partial               | ✅                   |
  | Future bundler resolver changes                                                | partial               | ✅                   |
  | Multiple Pyreon apps in same process (micro-frontends)                         | partial               | ⚠️ shared state      |

  Layer 1 is the PRIMARY fix — it eliminates the bug class at the source for ~100% of npm consumers. Layer 2 is the safety net — catches workspace-dev cases + future scenarios Layer 1 doesn't reach.

  **Known limitation (documented, accepted):** Layer 2 uses `globalThis` so multiple Pyreon apps in the same JS process (e.g. micro-frontends) would share state. This is not a supported scenario today; if it becomes one, the path forward is app-scoped contexts (separate architecture, deferred).

  ## Public API impact

  **Zero.** Every existing public API (`setCurrentHooks` / `getCurrentHooks` / `onMount` / `onUnmount` / `onUpdate` / `onErrorCaptured` / `pushErrorBoundary` / `popErrorBoundary` / `dispatchToErrorBoundary` / `pushContext` / `popContext` / `useContext` / `setContextStackProvider` / `registerErrorHandler` / `reportError` / `createUniqueId` / `_resetIdCounter`) works identically. Only the state's STORAGE LOCATION changed.

  Workspace dev workflow unchanged — `bun` condition still routes framework src/ imports to TypeScript source files. Only publish-time package.json is mutated (then restored).

  ## Verification
  - **7 unit specs** for `stripBunCondition` covering recursive nesting, arrays, primitives, real `@pyreon/core` shape.
  - **7 regression specs** for the Symbol.for state hosting in [`tests/cross-module-state.test.ts`](packages/core/core/src/tests/cross-module-state.test.ts):
    - Each state var reachable at its `Symbol.for` key on `globalThis`
    - Public APIs (`setCurrentHooks`, `pushContext`, `pushErrorBoundary`, `registerErrorHandler`, `createUniqueId`) all mutate the SHARED state object
    - "Scope invariant": simulating a second module instance via the same `Symbol.for` lookup returns the SAME state object (not a new one)
  - **Bisect-verified**: stashed all 5 source-file Symbol.for changes → 7/7 cross-module-state specs fail with `expected undefined to be defined`. Restored → all pass + 531 existing core tests pass + downstream `router` / `head` / `runtime-dom` / `runtime-server` / `reactivity` clean.

  ## Relationship to PR [#850](https://github.com/pyreon/pyreon/issues/850)

  Complementary. PR [#850](https://github.com/pyreon/pyreon/issues/850) (`ssr.noExternal` in `@pyreon/vite-plugin`) is good Vite practice and fixed the immediate Vite consumer issue. This PR makes the framework structurally correct at the source — the bug class is eliminated regardless of bundler config.

- Updated dependencies []:
  - @pyreon/reactivity@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.3

## 0.24.2

### Patch Changes

- [#806](https://github.com/pyreon/pyreon/pull/806) [`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `captureCallSite` (the "Called from:" hint emitted with `onMount() / onUnmount() / onUpdate() called outside component setup` warnings) now skips published-bundle paths AND function-name matches, not just source-tree paths.

  **The bug**: pre-fix the skip patterns only matched workspace source paths (`/lifecycle\.ts/`, `/\/core\/src\//`, etc.). Published packages bundle to `node_modules/@pyreon/<name>/lib/index.js`, so for npm consumers (i.e. almost everyone in production dev) the framework's own stack frames slipped through the filter. The walker returned the first non-`<anonymous>` `at` line — which was `captureCallSite` itself or `warnOutsideSetup` — making every warning's "Called from:" line point at the warning emitter instead of the actual user/framework call site.

  Net result: the diagnostic that was supposed to make these warnings actionable was broken across every published consumer.

  **The fix**:

  - Skip `/\/lifecycle\.[tj]s/` (covers `.ts` source AND `.js` bundles)
  - Skip `/\bcaptureCallSite\b/` and `/\bwarnOutsideSetup\b/` (function-name match — survives bundling)
  - Skip `/\/(core|reactivity|runtime-dom|runtime-server|router|head|ui-core|styler|unistyle|rocketstyle|attrs|elements|kinetic)\/src\//` for every framework package that internally calls lifecycle hooks
  - Skip `/node_modules\/@pyreon\/[^/]+\/lib\//` AND `/@pyreon\/[a-z-]+\/lib\//` — the published-bundle blanket

  The first source `.ts` only patterns are kept for safety; the new matchers stack on top so workspace and published consumers BOTH get the right call-site hint now. User-installed third-party packages outside `@pyreon/*` are NOT silenced — only framework code is filtered.

  Bisect-verified: reverting the patterns to the pre-fix shape (src-only, no function-name match) fails 3 of the 8 new regression tests in `lifecycle.test.ts` (`skips published-bundle lib paths`, `skips workspace source paths`, `skips the warning infrastructure itself`). Restored → 531/531 `@pyreon/core` tests pass + no `TEMP BISECT` remnants.

  Long-standing bug — the source-path-only filter has been in `lifecycle.ts` since at least 0.20.0. It just hadn't been a complaint because no high-frequency warning path was hitting it before the dev 404 fix in 0.24.1 ([#792](https://github.com/pyreon/pyreon/issues/792)) exposed every Vite dev iteration to provider re-renders.

- Updated dependencies []:
  - @pyreon/reactivity@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.1

## 0.24.0

### Patch Changes

- [#768](https://github.com/pyreon/pyreon/pull/768) [`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `captureContextStack()` now deduplicates: only the topmost frame per context-id is retained in the captured snapshot. Closes the residual snapshot-amplification leak that the `restoreContextStack` reference-identity fix (0.23.0) didn't reach.

  ## Background

  Heap snapshots from 0.21.x showed 1.22 MB / 321k-entry arrays retained by effect closures under deeply-nested reactive boundaries — the live context stack accumulating frames across reactive remounts. The 0.23.0 `restoreContextStack` fix (changing position-based truncation to reference-identity splice) cleaned the LIVE stack, dropping the headline metrics 7-16×.

  But the residual remained — heap snapshots still showed **20 arrays at 157 KB each (~40k entries)** retained by effect closures. Root cause: `captureContextStack()` was `[...getStack()]` — a verbatim copy of the live stack at the moment of capture. When that capture landed inside a nested `restoreContextStack` window (the live stack temporarily holds the same context-id pushed by multiple nested effects), the snapshot baked those duplicates in. Each effect's closure then retained them for its lifetime.

  ## The fix

  `captureContextStack()` now walks the stack top-to-bottom keeping only the topmost frame for each context-id. **Semantically equivalent to the verbatim copy** because `useContext()` walks the stack in reverse and stops at the first matching frame — any shadowed frame is unreachable by definition.

  ```ts
  // Before
  return [...getStack()] // 40k entries under deep nesting

  // After
  // Walk top-to-bottom, keep topmost-per-id frames
  const seen = new Set<symbol>()
  const reversed: Map<symbol, unknown>[] = []
  for (let i = stack.length - 1; i >= 0; i--) {
    const frame = stack[i]
    let unique = false
    for (const id of frame.keys()) {
      if (!seen.has(id)) {
        seen.add(id)
        unique = true
      }
    }
    if (unique) reversed.push(frame)
  }
  reversed.reverse()
  return reversed
  // → ~N entries where N = distinct context ids in scope (typically 2-10)
  ```

  ## Safety: why this preserves all existing behavior

  The naïve "just dedup the array" version would have silently broken SSR. `@pyreon/runtime-server` was using `captureContextStack().length` as a stack-position marker for cleanup (4 call sites) — relying on `snapshot.length === live stack length`. Dedup makes the snapshot shorter, which would have caused SSR cleanup to pop fewer frames than it pushed.

  **Pre-requisite fix (also in this PR)**: introduce `getContextStackLength()` — a non-allocating helper that reads the LIVE stack length directly. Migrate the 4 SSR call sites to use it instead of `captureContextStack().length`. After this migration, dedup at capture time has zero observable effect on SSR length bookkeeping.

  `restoreContextStack` already removes snapshot frames by **reference identity** (not by position or count) — the cleanup logic works identically against a deduped snapshot.

  `@pyreon/runtime-dom`'s `mountReactive` uses the snapshot for restoration only, not for length. Safe to dedup.

  The reactivity layer's `setSnapshotCapture` DI hook (used by `_bind`, `renderEffect`, `effect`) passes the snapshot back unchanged into `restore` — no length dependency. Safe to dedup.

  ## Tests

  18 new specs in `context.test.ts`:

  - **Dedup behavior** (8 specs): empty stack → empty snapshot; single frame → identical; no duplicates → verbatim; duplicate ids collapse to topmost; deep duplicate-heavy stack collapses correctly; multi-key frames kept if any id is un-shadowed; multi-key frames dropped if all ids are shadowed; useContext returns same value pre/post dedup for arbitrary read patterns.
  - **restoreContextStack with deduped snapshots** (2 specs): restoration semantically equivalent; 40-duplicate stack only pushes/pops 1 frame post-dedup.
  - **getContextStackLength** (3 specs): returns LIVE stack length not snapshot length; zero on empty stack; matches array length through push/pop cycles.
  - **Leak audit regression locks** (2 specs):
    - 1000 snapshots of a 100-frame duplicate-heavy stack retain **1000 total frame references**, not 100,000.
    - 100 snapshots of a 500-frame mixed stack with 50 distinct ids retain **5000 frame references**, not 50,000.

  ## Bisect-verified
  - Revert `captureContextStack` to `[...getStack()]` → **6 dedup-behavior specs + 2 leak-audit specs fail**; 29 pre-existing specs still pass (semantic equivalence preserved).
  - Restored → 37/37 context tests, 523/523 `@pyreon/core`, 150/150 `@pyreon/runtime-server`, 681/681 `@pyreon/runtime-dom`, 521/521 `@pyreon/router` — total **1875 tests across affected packages**. Lint + typecheck clean. No lockfile drift. No `TEMP BISECT` remnants.

  ## Impact
  - **Per-snapshot retention drops from O(stack-depth) to O(distinct-ids-in-scope)** — typically 100× reduction on deep trees, the same shape as the bug-report's 800× extrapolation.
  - The leak-audit unit tests are permanent regression locks — re-introducing the bug shape fails CI deterministically (no heap snapshot needed).

  ## Honest scope note

  This PR closes the per-snapshot allocation amplification. The orthogonal "snapshots themselves accumulate in proportion to effect count" concern (raised in the analysis) is NOT addressed here — that's an inherent property of the effect-per-component architecture, not a leak. A possible future Map-interning pass could deduplicate identical snapshot ARRAYS via WeakMap, sharing one allocation across multiple effects whose contexts match. Filed as separate work if numbers warrant.

- Updated dependencies [[`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd)]:
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Patch Changes

- [#725](https://github.com/pyreon/pyreon/pull/725) [`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(core): context stack leak under repeated reactive remounts — provide() + restoreContextStack now use identity-based frame removal

  **Reported symptom**: `@pyreon/core@<=0.22.0` apps that repeatedly remount subtrees containing `provide()` calls (route navigation, theme toggle, `<Show>` / `<For>` cycling, kinetic transitions) accumulate orphan frames on the module-level context stack. One reporter observed a 1 GB heap where 33 in-flight effect snapshots × ~10,000-frame copies each retained ~138 MB of arrays. The live context stack held 321,024 entries but only 47 distinct provider Map instances — the same providers were re-referenced thousands of times each.

  **Root cause** (two cooperating bugs):

  1. `provide()` registered `onUnmount(() => popContext())`. `popContext` pops `stack.pop()` — the last frame. That assumes strict LIFO between push and pop, but `mountReactive`'s effect-re-fire flow runs the previous-mount subtree cleanup INSIDE the effect's snapshot-restore window. The snapshot-pushed frames sit ABOVE the descendant's own provider frame at the moment its `onUnmount` fires. `popContext` pops the snapshot push; the descendant's provider frame is orphaned on the live stack.
  2. `restoreContextStack` used position-based `stack.splice(insertIndex, snapshot.length)` to remove its pushes on exit. That assumed the pushes stayed where they were placed — but identity-based removal by a descendant (fix 1) can shift them down, making `splice(insertIndex, …)` either a no-op or pull the wrong frames.

  **Fix**: both layers now use IDENTITY-based removal.

  - `provide()` and `withContext()` capture the frame reference at push, register `onUnmount(() => removeContextFrame(frame))`, where `removeContextFrame` does `stack.splice(stack.lastIndexOf(frame), 1)`. Robust to "wrong frame on top" because it splices the specific frame regardless of position. `lastIndexOf` matches the most-recent occurrence — preserves LIFO ordering when the same `Map` reference appears multiple times (the snapshot-push case).
  - `restoreContextStack`'s finally now iterates `snapshot` in reverse and removes each frame via `stack.lastIndexOf(frame) + splice`. Same identity-based approach. Robust to descendants having removed frames at earlier indices.

  `popContext` is preserved as the public position-based API — only `provide` / `withContext` switch to the safe path. Server-side `trimContextStack` in `@pyreon/runtime-server` still uses `popContext` correctly because SSR has no reactive boundaries pushing snapshot frames during render.

  **Regression tests** (`packages/core/runtime-dom/src/tests/ctx-stack-growth-repro.test.tsx`, 4 specs): the nested-boundaries-with-providers shape that reproduces the leak (502 orphan frames after 500 toggle cycles pre-fix) is the load-bearing one. Bisect-verified: reverting `context.ts` to pre-fix state → that spec fails with `expected 502 to be less than 10`. The other 3 specs (single-boundary, signal-driven re-mount, descendant useContext correctness) pass even pre-fix — they're guards against the FIX regressing the useful behavior.

  No public-API surface change. `provide` / `useContext` / `popContext` / `pushContext` / `withContext` / `captureContextStack` / `restoreContextStack` keep their existing signatures. Behavior change is invisible to correct existing code; the leak shape was undetected because `useContext` walks the stack top-down and finds the freshest provider regardless of whether orphan frames exist below.

- [#729](https://github.com/pyreon/pyreon/pull/729) [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(core): ErrorBoundary stack cleanup now removes the right handler when siblings unmount out-of-order ([#725](https://github.com/pyreon/pyreon/issues/725) sibling fix)

  `ErrorBoundary` pushed its error handler onto a module-level `_errorBoundaryStack` at setup and registered `onUnmount(() => popErrorBoundary())`. `popErrorBoundary()` was `stack.pop()` — position-based. That assumed strict LIFO between push and pop, **but sibling boundaries can unmount in any order driven by the renderer**: keyed `<For>` removing a non-last item, `<Show>` flipping the first of several siblings, route nav unmounting an outer of nested routes, etc.

  **Symptom**: when a non-last sibling boundary unmounted, its `onUnmount` popped the LAST boundary's handler instead of its own. The surviving (innermost) boundary's handler was removed from the stack; the unmounted boundary's stale handler was orphaned at the top. A subsequent throw in the surviving boundary's children dispatched to the orphan handler — `error.set(err)` on a disposed signal is a no-op, so the error was **silently swallowed** AND the surviving boundary's fallback never rendered. Same root-cause class as [#725](https://github.com/pyreon/pyreon/issues/725) (`provide()` / `popContext()`).

  **Fix**: `popErrorBoundary(handler)` accepts the handler reference and removes by IDENTITY via `lastIndexOf + splice` — robust to "wrong handler on top" regardless of unmount order. `ErrorBoundary`'s `onUnmount` now passes its own handler. Back-compat: `popErrorBoundary()` (no-arg) still does `stack.pop()` for direct callers (tests, advanced consumers).

  Regression tests in `packages/core/runtime-dom/src/tests/error-boundary-stack-leak-repro.test.tsx` — bisect-verified: reverting `component.ts` + `error-boundary.ts` → the FIRST-unmounted-sibling spec fails with `AssertionError: expected null to be truthy` (the surviving boundary's fallback never appears because the throw is routed to the orphan). Restored → 2/2 pass. All 2,458 tests across the 7 core packages pass with the fix.

  Discovered while sweeping core packages for [#725](https://github.com/pyreon/pyreon/issues/725)-class bugs (position-based cleanup of shared module-level state). The audit also surfaced 3 lower-risk patterns (router refcount idempotency, router preload bypassing LRU cache contract, unused `_scrollPositions` field) — all fileable as separate follow-ups.

- [#733](https://github.com/pyreon/pyreon/pull/733) [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(tools): post-[#725](https://github.com/pyreon/pyreon/issues/725)/[#729](https://github.com/pyreon/pyreon/issues/729)/[#730](https://github.com/pyreon/pyreon/issues/730) leak-class sweep — vue-compat provide/createApp context-stack leaks + lint AstCache unbounded growth

  Audit pass across all 12 `packages/tools/*` packages for the same patterns behind [#725](https://github.com/pyreon/pyreon/issues/725) (position-based pop on shared module-level stack under non-LIFO unmount), [#729](https://github.com/pyreon/pyreon/issues/729) (sibling-unmount LIFO violation), and [#730](https://github.com/pyreon/pyreon/issues/730) (refcount under-count + inflight-cache rejection). Found 3 HIGH suspects + 4 MEDIUM patterns. This PR fixes the three HIGH suspects.

  ### 1. `@pyreon/core` — export `removeContextFrame`

  The internal identity-based stack-frame remover already existed in `packages/core/core/src/context.ts` (used by `provide()` post-[#725](https://github.com/pyreon/pyreon/issues/725)) but wasn't exported. Compat layers and advanced consumers that call `pushContext` directly need this primitive to do safe identity-based cleanup. Now exported alongside `popContext` / `pushContext` from the package root. No behavior change for existing code — purely an additive export.

  ### 2. `@pyreon/vue-compat` `provide(key, value)` — context-stack frame leak (exact [#725](https://github.com/pyreon/pyreon/issues/725) shape)

  Vue's `provide(key, value)` semantics use string/symbol keys with a key→Context registry. The vue-compat implementation pushed a Map onto Pyreon's global context stack and registered `unmountCallbacks.push(() => popContext())` — the _position-based_ `stack.pop()` that [#725](https://github.com/pyreon/pyreon/issues/725) explicitly flagged as unsafe.

  `@pyreon/core/context.ts` documents: _"The `provide()` helper does NOT use this — it uses identity-based removal via `removeContextFrame` because reactive boundaries can push snapshot frames between a component's `provide(ctx, value)` and its eventual unmount, making the top-of-stack unsafe to assume."_ vue-compat bypassed that safety.

  Real-app symptom: two sibling components both call `provide('K', …)`. They unmount in renderer-driven order (keyed `<For>` removing a non-last item, `<Show>` flipping a non-last sibling, route nav unmounting an outer of nested provider chains). The first-unmounted's `popContext` removed the LAST sibling's frame instead of its own; the surviving sibling's frame was orphaned at the top of the global stack forever.

  Fix: capture the frame at push, register `unmountCallbacks.push(() => removeContextFrame(frame))`. Mirror of the framework's own `provide()` fix from [#725](https://github.com/pyreon/pyreon/issues/725).

  ### 3. `@pyreon/vue-compat` `createApp(C).provide(k, v).mount(el)` — app-level provisions pushed but never popped

  `createApp.mount()` ran `pushContext(new Map([[ctx.id, value]]))` for each app-level provision but the returned unmount function only ran `pyreonMount`'s cleanup — leaving the app-level frames on the global stack forever, one per provision per mount cycle.

  Real-app symptom: test harness or app entry calls `createApp(C).provide('A', a).provide('B', b).mount(el)` then unmounts. Two app-level frames stay on the context stack forever. SSG / re-mount cycles compound this.

  Fix: track every pushed frame in a local array during `mount()`, remove each by identity (reverse order) in the returned unmount closure.

  ### 4. `@pyreon/lint` `AstCache` — unbounded growth in LSP / `--watch` sessions

  `AstCache` (used by `lint` programmatic API, the LSP server, and `pyreon-lint --watch`) keyed by FNV-1a hash of source text with `cache: Map<string, …>` and NO eviction strategy. Each entry holds a multi-MB oxc-parsed AST + `LineIndex`. A long-running LSP session editing across many files accumulates one entry per UNIQUE content snapshot ever seen — after hours of editing, hundreds of MB of heap.

  Fix: LRU bound (default 256 entries). `Map` preserves insertion order, so the first key is the least-recently-used. `get` / `set` on an existing key refresh recency by re-inserting at the tail. Apps that lint thousands of distinct files in tight succession can bump the cap via `new AstCache(2048)`.

  ### Regression tests + bisect
  - `packages/tools/vue-compat/src/tests/provide-stack-leak-repro.test.ts` (2 specs) — `createApp().provide().mount(el); unmount()` returns the global context stack to baseline; 100 mount/unmount cycles do NOT accumulate frames. **Bisect-verified**: revert `vue-compat/src/index.ts` → both specs fail with stack-length assertions; restored → pass.
  - `packages/tools/lint/src/tests/ast-cache-lru.test.ts` (5 specs) — cache never exceeds `maxEntries`, evicts LRU on overflow, `get`/`set` refresh recency, re-setting an existing key doesn't double-count, default cap is 256. **Bisect-verified**: revert `lint/src/cache.ts` → all 5 fail; restored → pass.

  ### Validation
  - `@pyreon/core` 510/510 tests pass
  - `@pyreon/vue-compat` 218/218 tests pass (+ 2 new regression specs)
  - `@pyreon/lint` 639/639 tests pass (+ 5 new LRU specs)
  - Lint + typecheck clean across all 3 packages
  - Zero public-API breakage (`removeContextFrame` is a purely additive export)

  ### Audit byproducts (NOT in this PR — deliberately scoped follow-ups)

  The 12-package audit also surfaced 4 MEDIUM-risk patterns documented in the audit report. Each filed-worthy as a separate small follow-up:

  1. **`@pyreon/solid-compat` `createStore` per-path signal map grows unbounded** — one signal per UNIQUE read-path string. Problematic for stores with dynamic key spaces (dictionaries, pagination, logs).
  2. **`@pyreon/solid-compat` `createResource` has the Class-F stale-resolution race** — `fetchPromise` overwritten on refetch with no AbortSignal; old promise's success handler still runs `setData`. Same shape as [#730](https://github.com/pyreon/pyreon/issues/730)-charts/storage inflight-promise bug.
  3. **`@pyreon/svelte-compat` ChildInstance preservation discards `unmountCallbacks` without firing them** — the cached `writable.subscribe` short-circuit doesn't re-register the unsub after the reset. Subtle; needs a targeted reproducer.
  4. **`@pyreon/vite-plugin` per-instance caches (`signalExportRegistry`, `resolveCache`, `pyreonWorkspaceDirCache`, `islandRegistry`) never evict** stale entries when source files are deleted/renamed during a long `vite dev` session. Bounded by source tree size in practice, but no invalidation on file delete.

  Plus 6 LOW-risk patterns (devtools `expandedIds` accumulating across panel session, lint LSP debounceTimers not cleared on didClose, svelte-compat globalThis CTX_REGISTRY, vite-plugin HMR registry never deletes, vue-compat `_contextRegistry` global map, etc.) — none real leaks in practice, all bounded by user surface.

  ### `pyreon doctor` baseline

  Saved at `/tmp/doctor-tools-baseline.json`. 94 findings across `packages/tools/*`: 51 errors + 24 warnings + 19 infos. Top patterns: `lint/pyreon/no-window-in-ssr` (51, mostly devtools Chrome-extension false positives), `lint/pyreon/no-children-access` (10), `lint/pyreon/no-error-without-prefix` (10), `lint/pyreon/no-raw-addeventlistener` (9), `lint/pyreon/no-dom-in-setup` (7). Separate hardening pass; this PR addresses the structural bugs not caught by static lint rules.

- Updated dependencies []:
  - @pyreon/reactivity@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b)]:
  - @pyreon/reactivity@0.20.0

## 0.19.0

### Minor Changes

- [#598](https://github.com/pyreon/pyreon/pull/598) [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Error reports now carry the reactive run-up to the crash.

  For a signal framework, the first question a crash raises isn't _what threw_ — the stack answers that — it's _what reactive state led there_. Pyreon's `ErrorContext` previously carried component / phase / props / error but nothing about the signal activity that produced the bad state.

  **New: `ErrorContext.reactiveTrace`** — the last ~50 signal writes (chronological, oldest → newest) leading up to the error. The causal _sequence_, not a point-in-time snapshot (a snapshot of every value can't explain _how_ the app reached the bad state; the order of writes can). Populated automatically — every registered error handler (Sentry/Datadog/console) gets it for free:

  ```ts
  registerErrorHandler((ctx) => {
    Sentry.captureException(ctx.error, {
      extra: { component: ctx.component, reactiveTrace: ctx.reactiveTrace },
      // e.g. [{ name: 'status', prev: '"idle"', next: '"submitting"' },
      //       { name: 'user',   prev: 'null',    next: 'User {id, …}' }]
    })
  })
  ```

  **New: `getReactiveTrace()` / `clearReactiveTrace()`** (`@pyreon/reactivity`) — read / reset the buffer directly (devtools, test isolation), plus the `ReactiveTraceEntry` type.

  Design properties:

  - **Zero production cost.** The recorder feeding the buffer sits behind the bundler-agnostic production dead-code gate in `signal.ts` `_set` and tree-shakes out of prod bundles. `reactiveTrace` is simply `undefined` in production. Verified: bundle budgets unchanged (all 54 within budget), perf-harness tree-shake regression passes.
  - **Bounded + leak-safe.** Fixed-size (~50-entry) ring buffer, oldest-evicted, never grows. Stores **truncated string previews** of values — never raw references — so it can't pin large arrays / detached DOM / closures, and is always safe to serialize into a report. Hostile values (throwing getters, cycles, huge strings, BigInt) are handled without throwing.
  - **Distinct from `onSignalUpdate`.** That is opt-in and captures stacks (expensive, for time-travel debugging). This is always-on in dev, deliberately cheap (no stack), and exists specifically to enrich error reports.
  - **Best-effort.** Trace capture in `reportError` is wrapped so a buggy/empty trace can never block the real error from reaching handlers. Caller-supplied `reactiveTrace` is never overwritten.

  Bisect-verified at both layers: (1) removed the `_recordSignalWrite` call → reactivity ring-buffer tests fail; (2) removed the `reportError` enrichment → `telemetry.test.ts > attaches recent signal writes` fails at `expect(captured?.reactiveTrace).toBeDefined()`; restored → all pass. Suites: `@pyreon/reactivity` 290, `@pyreon/core` 497.

### Patch Changes

- [#590](https://github.com/pyreon/pyreon/pull/590) [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer>` inline form now typechecks at source level. Closes the verify-modes gap left by PR [#587](https://github.com/pyreon/pyreon/issues/587).

  ## Two changes

  **1. Widened prop types so inline form typechecks.** Before this PR, `<Defer when={x}><Modal /></Defer>` would fail TypeScript with `Type 'VNode' is not assignable to type '(Component: ComponentFn<P>) => VNodeChild'`. The `children` prop was typed only as the render-prop form, but the compiler-driven inline form passes raw JSX. TS checks the source BEFORE the compiler pass runs, so both shapes need to typecheck:

  - `children?: ((Component) => VNodeChild) | VNodeChild` (was: render-prop only)
  - `chunk?: () => Promise<...>` (was: required) — inline form has no `chunk` at source level; compiler synthesizes it

  **2. Dev-mode error when chunk is missing at runtime.** Since `chunk` is now optional at type level, the runtime guards against the case where the inline form reaches runtime without the compiler pass having run (e.g. user runs tests through a bundler that doesn't include `@pyreon/vite-plugin`). Throws a clear actionable error pointing at both shapes.

  ## Also adds the verify-modes assertion that should have shipped with PR [#587](https://github.com/pyreon/pyreon/issues/587)

  Adds an inline-Defer regression gate to the `playground × spa` verify-modes cell:

  - New fixture component `examples/playground/src/components/DeferredFixture.tsx` with a unique fingerprint string
  - `examples/playground/src/pages/About.tsx` uses `<Defer when={open}><DeferredFixture /></Defer>`
  - New `assertStringInExactlyOneChunk(dist, fingerprint, expectedPrefix)` helper in `scripts/verify-modes.ts`
  - Cell asserts:
    - The fingerprint appears in EXACTLY ONE chunk
    - That chunk's basename starts with `DeferredFixture-` (proving Rolldown grouped it by the deferred component's own name, not under a shared route chunk)

  **Bisect-verified**: with the `transformDeferInline` call disabled in the vite-plugin's `transform()` hook, the fingerprint lands in `about-*.js` (the route chunk pulls in DeferredFixture via the un-removed static import) and the cell fails with `expected basename to start with "DeferredFixture-". Got: about-*.js`.

  ## Honest disclosure of gaps still NOT addressed
  - **Props on inline child** — `<Defer when={x}><Modal title="hi" /></Defer>` still bails to explicit form
  - **Closure capture** — `<Modal count={count} />` where count is a local signal still bails
  - **Renamed imports** — `{ Modal as M }` still bails
  - **Namespace imports** — `import * as M from './X'` still bails

  These remain known constraints for v1; future PRs can relax each one.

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

- [#642](https://github.com/pyreon/pyreon/pull/642) [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Repo sweep (round 2): a real memory leak + cross-compat duplication removal.

  **`@pyreon/styler` — unbounded `insertCache` + DOM `cssRules` growth (memory leak).** `evictIfNeeded()` trimmed ONLY the `cache` Map. The cssText-keyed `insertCache` (large keys — full CSS text) and the live `<style>` tag's `CSSStyleSheet.cssRules` were never evicted, so `maxCacheSize` bounded the _smallest_ of the three storage layers while the two memory-heavy ones grew for the entire process lifetime. Any app generating many distinct CSS strings (signal-driven dynamic styles, per-instance computed themes) leaked Map entries + live DOM rules forever. Fix: a `className → Set<icKey>` reverse index plus a `className → CSSRule[]` object-ref index (object refs survive `deleteRule()` reindexing) let `evictKeys()` drop all three layers in lockstep — `cache.delete` + `insertCache.delete` + descending-index `deleteRule()`. `reset()` / `clearCache()` / `clearAll()` clear the two new indices too. `maxCacheSize` now genuinely bounds memory. No API/behaviour change for steady-state apps; dedup correctness preserved (re-inserting an evicted rule yields the same deterministic className + exactly one live DOM rule). Bisect-verified: reverted `evictKeys` to pre-fix cache-only behaviour → `insertCache stays bounded` failed `expected 300 to be ≤ 75`, `live DOM cssRules count` failed `expected 180 to be ≤ 47`; restored → 13/13.

  **`@pyreon/core` + `@pyreon/react-compat` + `@pyreon/preact-compat` — compat duplication removal (behaviour-preserving).** `shallowEqual` (memo / useState bailout) was copy-pasted byte-identically into `react-compat/index.ts` and `preact-compat/hooks.ts`; the React/Preact DOM-prop mapping (`className→class`, `htmlFor→for`, `onChange→onInput`, `autoFocus`, `defaultValue`/`defaultChecked`, authoring-only strip) was near-duplicated across both jsx-runtimes (only divergence: React also stripped `suppressContentEditableWarning` — a no-op for Preact, so unifying is behaviour-preserving). Consolidated into a new `@pyreon/core/compat-shared.ts` (`shallowEqualProps`, `mapCompatDomProps`) — core is already a dependency of every compat package and already hosts the sibling cross-compat module `compat-marker.ts` (`nativeCompat`/`isNativeCompat`). Both packages now import the canonical helpers (aliased to local names — zero call-site churn).

  Validation: lint 0 errors; typecheck clean (styler + core + react-compat + preact-compat); styler 413/413, core 497/497, react-compat 224/224, preact-compat 157/157; styler browser smoke 9/9; e2e `ui-regression` 26/26 (styler/rocketstyle real-app gate); e2e `compat-layers` 12/12 (react/preact/vue/solid real-app gate); new `compat-shared.test.ts` 13/13.

  **Deferred (own focused PRs — analysis preserved):** router `findNotFoundFallback` cache — its result depends on `urlPath` (not a pure fn of `routes`), so a correct cache needs an enumerate-candidates / pick-by-urlPath refactor. That's a correctness-sensitive perf refactor, not a mistake / edge case / leak / duplicate, so it's out of scope for a behaviour-preserving sweep. `@pyreon/styler` `internElementBundle` css-prop interning ([#626](https://github.com/pyreon/pyreon/issues/626)-documented) — a distinct optimization, not a leak; its own PR. No other new memory leak found this round (prior sweeps already fixed signal.\_d / computed.direct / useSortable / ISR).

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261)]:
  - @pyreon/reactivity@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.18.0

## 0.17.0

### Minor Changes

- [#585](https://github.com/pyreon/pyreon/pull/585) [`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `<Defer>` primitive — lazy-load a chunk when a trigger fires. Replaces the `lazy()` + `<Suspense>` + observer boilerplate with one component.

  Three trigger modes:

  ```tsx
  import { Defer } from '@pyreon/core'

  // Signal-driven (modal pattern)
  <Defer chunk={() => import('./ConfirmModal')} when={open}>
    {Modal => <Modal onClose={() => setOpen(false)} />}
  </Defer>

  // Viewport-driven (below-fold content)
  <Defer chunk={() => import('./Comments')} on="visible" rootMargin="200px">
    {Comments => <Comments postId={id} />}
  </Defer>

  // Idle-driven (non-critical, prefetch when CPU is free)
  <Defer chunk={() => import('./Analytics')} on="idle">
    {Dashboard => <Dashboard />}
  </Defer>
  ```

  Why this exists: `<Show when={open()}><Modal /></Show>` ships the modal code in the main bundle unconditionally. `<Defer>` defers the import (Rolldown sees `import('./X')` as a literal and chunks it) and only fires the trigger when the condition is met.

  API details:

  - `chunk: () => Promise<{ default: ComponentFn<P> } | ComponentFn<P>>` — dynamic import. The literal `import('./X')` is what enables chunk splitting.
  - `when?: () => boolean` — signal accessor. Load when truthy. Repeated truthy emissions are no-ops (chunk loads exactly once per Defer instance).
  - `on?: 'visible' | 'idle'` — alternative triggers. Mutually exclusive with `when`.
  - `children?: (Component) => VNodeChild` — render-prop for prop forwarding. Optional; defaults to `<Component />` with no props.
  - `fallback?: VNodeChild` — shown while the chunk is loading. Defaults to `null`.
  - `rootMargin?: string` — IntersectionObserver `rootMargin` for `on="visible"` mode. Default `'200px'`.

  SSR-safe: browser APIs (`IntersectionObserver`, `requestIdleCallback`) are gated behind `onMount` so server rendering doesn't crash. `requestIdleCallback` falls back to `setTimeout(1)` when unavailable (Safari < 16.4, jsdom).

  Error handling: a rejected `chunk()` throws synchronously at the next render. Wrap `<Defer>` in `<ErrorBoundary>` (or let it propagate to a parent boundary) to recover.

  This is v1 — explicit `chunk` prop, runtime-only. A v2 compiler-driven inline shape is planned: `<Defer when={x}><Heavy /></Defer>` where the compiler extracts the subtree to a synthetic chunk, no `chunk` prop or file extraction needed.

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

- Updated dependencies []:
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Patch Changes

- [#565](https://github.com/pyreon/pyreon/pull/565) [`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Multi-overload-aware `ExtractProps<T>`. Pattern-matches up to 4 call signatures and returns the UNION of their first-argument types instead of capturing only the LAST overload (TS's overload-resolution-against-conditional-types default). Multi-overload primitives like `Iterator` / `List` / `Element` ship 3 overloads where the LAST one is the loosest (`ChildrenProps`); pre-fix `ExtractProps<Iterator>` returned just `ChildrenProps` and lost `SimpleProps<T>` + `ObjectProps<T>` — wrapping Iterator through `rocketstyle()` / `attrs()` silently downgraded the public prop surface to the loose children-only form.

  Single-overload functions still work — TS fills missing slots by repeating the last overload, so the union of 4 copies of the same shape dedupes back to one.

  Kept in sync across the 4 copies in `@pyreon/core`, `@pyreon/elements`, `@pyreon/attrs`, `@pyreon/rocketstyle`. Pairs with the upcoming Iterator/List `LooseProps` fallback overload (separate PR), which gives the now-wider union a binding home at the JSX site.

  Mirrors vitus-labs PR [#222](https://github.com/pyreon/pyreon/issues/222).

- Updated dependencies []:
  - @pyreon/reactivity@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.14.0

## 0.13.0

### Patch Changes

- [#258](https://github.com/pyreon/pyreon/pull/258) [`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Performance rearchitecture: reactive theme/mode/dimension switching via computed (not effect).

  - **styler**: `DynamicStyled` uses one `computed()` per component (not `effect()`) to track theme + mode + dimension signals. The resolve itself runs `runUntracked()` to prevent exponential cascade. String-equality memoization eliminates redundant DOM updates. Per-definition WeakMap cache (Tier 2) skips resolve entirely for repeated identical inputs.
  - **styler**: `ThemeContext` is a `createReactiveContext<Theme>`. `useThemeAccessor()` returns the raw accessor for tracking inside computeds.
  - **ui-core**: `PyreonUI` nested `inversed` prop inherits parent mode reactively — inner section automatically flips when outer mode changes.
  - **unistyle**: `styles()` uses key→index lookup (Tier 1) — 257 descriptor iterations reduced to ~10-20 per call.
  - **rocketstyle**: passes `$rocketstyle`/`$rocketstate` as function accessors tracked by the styled computed.
  - **router**: `RouterLink` guards non-string `props.to` in activeClass (fixes SSR crash with `styled(RouterLink)`).
  - **core**: `popContext()` is a silent no-op on empty stack.

  Expected impact: 2+ GB memory → < 100 MB, 20s render → < 2s for 150-component pages.

- Updated dependencies []:
  - @pyreon/reactivity@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.12.14

## 0.12.13

### Patch Changes

- ## Bug Fixes

  ### Responsive CSS pipeline — restore `css` template results in `processDescriptor` ([#208](https://github.com/pyreon/pyreon/issues/208))

  Follow-up to the 0.12.12 regression fix. `processDescriptor.ts` had the same plain-string bug as `styles/index.ts` — special descriptors (`fullScreen`, `backgroundImage`, `hideEmpty`, `clearFix`) were returning plain strings instead of `css` tagged-template results. This broke the CSS interpolation chain at a deeper level than the 0.12.12 fix addressed, causing media queries to not generate correctly for responsive props like `maxWidth: { xs: 640, md: 840 }`.

  Restored the `css` template wrapping throughout the responsive pipeline, matching the reference implementation.

  ### `onClick=undefined` warning silenced ([#208](https://github.com/pyreon/pyreon/issues/208))

  The conditional handler pattern is idiomatic and was flooding the dev console with false-positive warnings:

  ```tsx
  <button onClick={condition ? handler : undefined}>  // now quiet
  ```

  The runtime correctly bails on nullish values. The warning now only fires for actually-wrong types (strings, numbers, objects) that indicate real bugs.

  ### `dangerouslySetInnerHTML` warning removed ([#208](https://github.com/pyreon/pyreon/issues/208))

  Was firing on every prop application, flooding the console on every re-render. The name `dangerouslySetInnerHTML` IS the warning — matches React's behavior (no log).

- Updated dependencies []:
  - @pyreon/reactivity@0.12.13

## 0.12.12

### Patch Changes

- ## Bug Fixes

  ### CSS layer cascade fixed — rocketstyle themes now correctly override element base styles ([#206](https://github.com/pyreon/pyreon/issues/206))

  The 0.12.11 release had a CSS cascade regression where element base styles (padding, display, flex-direction) overrode rocketstyle theme styles (colors, borders, shadows). Three root causes:

  1. **`styles/index.ts` returned a plain string** instead of a `css` tagged-template result, breaking the CSS interpolation chain for responsive styles, pseudo-selectors, and @layer wrapping.

  2. **CSS layer architecture was backwards** — Elements were unlayered (highest priority per CSS cascade spec) while rocketstyle used `@layer pyreon` (lower priority). Fixed with explicit two-layer ordering: `@layer elements, rocketstyle;`. Elements use `{ layer: 'elements' }`, rocketstyle uses `{ layer: 'rocketstyle' }`.

  3. **`optimizeTheme` per-property diffing** restored — only emits changed properties per breakpoint for minimal CSS output. If `padding: 8` is the same at `xs` and `md`, only `fontSize` is emitted in the `md` media query.

  ### Dev warning false positives fixed ([#206](https://github.com/pyreon/pyreon/issues/206))

  Two dev warnings that were dead code before 0.12.11 (due to the `typeof process` dev gate bug) fired incorrectly on valid Pyreon patterns:

  - **"Component returned invalid value"** — didn't account for arrays (valid `VNodeChild[]` from Fragment) or NativeItems (from `_tpl()`). Fixed.
  - **"Reactive accessor returned function"** — fired on ALL function returns from reactive accessors, but `() => VNodeChild` IS a valid return (conditional rendering pattern). Removed — function returns are handled correctly by `mountChild`.

  ### SSR layer ordering ([#206](https://github.com/pyreon/pyreon/issues/206))

  SSR output now includes `@layer elements, rocketstyle;` declaration when layered rules are present, ensuring correct cascade in server-rendered HTML.

- Updated dependencies []:
  - @pyreon/reactivity@0.12.12

## 0.12.11

### Patch Changes

- ## Bug Fixes

  ### Dev-mode warnings now fire in real browser dev builds ([#200](https://github.com/pyreon/pyreon/issues/200), [#202](https://github.com/pyreon/pyreon/issues/202))

  12 files across `@pyreon/core`, `@pyreon/runtime-dom`, and `@pyreon/router` used `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` as a dev-mode gate. This pattern is **dead code in real Vite browser bundles** because Vite does not polyfill `process`. Every wrapped `console.warn` — including Portal target validation, void element children checks, component output validation, Transition child warnings, and more — silently never fired for real users in dev mode.

  **Fixed**: all 12 files now use `import.meta.env.DEV` (the Vite/Rolldown standard), which is literal-replaced at build time. Prod bundles tree-shake the warning code to zero bytes. Dev bundles preserve it.

  **Enforced**: new `pyreon/no-process-dev-gate` lint rule (error severity, auto-fixable) prevents future regressions. Server-only packages (`@pyreon/zero`, `@pyreon/server`, `@pyreon/runtime-server`) are exempt because they always run in Node where `process` is defined.

  ### Compiler no longer crashes on circular prop-derived const chains ([#204](https://github.com/pyreon/pyreon/issues/204))

  ```tsx
  function Comp(props) {
    const a = b + props.x // reads props.x AND references b
    const b = a + 1 // references a → circular
    return <div>{a}</div> // ← previously: Maximum call stack size exceeded
  }
  ```

  `resolveExprTransitive` used a single `excludeVar` parameter that couldn't detect multi-step cycles (a → b → a). Replaced with a `visited: Set<string>` that tracks the full resolution chain. Cyclic identifiers are left as-is (use their captured const value). The compiler now emits a `circular-prop-derived` warning with the cycle chain and a fix suggestion.

  ### Flow `LayoutOptions` algorithm applicability documented + dev warning ([#198](https://github.com/pyreon/pyreon/issues/198), [#199](https://github.com/pyreon/pyreon/issues/199), [#200](https://github.com/pyreon/pyreon/issues/200))

  `direction`, `layerSpacing`, and `edgeRouting` are silently ignored by ELK's `force`/`stress`/`radial`/`box`/`rectpacking` algorithms. `flow.layout()` now emits a `console.warn` in dev mode when these options are set on an algorithm that ignores them. Applicability table verified empirically by running each algorithm with different values.

  ### Document-primitives: `DocDocument` accepts reactive metadata + `extractDocNode` one-step API ([#197](https://github.com/pyreon/pyreon/issues/197))
  - `DocDocument` props `title`, `author`, `subject` now accept `string | (() => string)`. Accessor functions are resolved at extraction time — each export reads live values from the store.
  - `extractDocNode(templateFn)` — one-step convenience that replaces the two-step `createDocumentExport(fn).getDocNode()` pattern.
  - **Framework fix**: `extractDocumentTree` from `@pyreon/connector-document` now correctly reads `_documentProps` from real rocketstyle primitives (previously only worked with mock vnodes in tests — a silent metadata drop that had been present since the package was created).

  ## Infrastructure

  ### Worktree builds work out of the box ([#203](https://github.com/pyreon/pyreon/issues/203))

  `bun install` now runs a `postinstall` bootstrap script that builds all packages if any `lib/` directory is missing. This fixes `Failed to resolve entry for package "@pyreon/vite-plugin"` errors in fresh git worktrees and clones. Subsequent installs are instant (~22ms no-op check).

  ### New lint rule: `pyreon/no-process-dev-gate` ([#202](https://github.com/pyreon/pyreon/issues/202))

  Rule 58 in `@pyreon/lint`. Architecture category, error severity, auto-fixable. Flags `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` patterns in browser-running packages. Server-only packages and test files are exempt.

- Updated dependencies []:
  - @pyreon/reactivity@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.0

## 0.6.0

### Minor Changes

- feat(core): add `provide()` helper, widen `ComponentFn` return to `VNodeChild`, add `ExtractProps` and `HigherOrderComponent` utility types

  Migrate router, head, preact-compat to use `provide()` instead of manual `pushContext`/`popContext`

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.5.7

## 0.5.6

### Patch Changes

- feat(dx): comprehensive `__DEV__` warnings across core and runtime-dom

  feat(style): auto-append `px` to numeric style values (e.g. `{ height: 100 }` → `"100px"`), with shared `CSS_UNITLESS` set for hydration consistency

- Updated dependencies []:
  - @pyreon/reactivity@0.5.6

## 0.5.4

### Patch Changes

- fix: ref callback type accepts `Element | null` parameter

- Updated dependencies []:
  - @pyreon/reactivity@0.5.4

## 0.5.3

### Patch Changes

- fix: remove .d.ts post-build workaround — upstream tools-rolldown 1.15.3 fixes DTS code-split collision

- Updated dependencies []:
  - @pyreon/reactivity@0.5.3

## 0.5.2

### Patch Changes

- Add children prop to PyreonHTMLAttributes so standard JSX patterns like {condition && <div/>} type-check correctly.

- Updated dependencies []:
  - @pyreon/reactivity@0.5.2

## 0.5.1

### Patch Changes

- Unify project scanner into @pyreon/compiler, fix JSX type declarations for published packages, update dependencies, and resolve build compatibility with rolldown 1.15.0.

- Updated dependencies []:
  - @pyreon/reactivity@0.5.1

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
  - @pyreon/reactivity@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.4.0

## 0.3.1

### Patch Changes

- Router performance: flattened route matching with first-segment dispatch index (39% faster at 200 routes). Core type fixes: export `ReadonlySignal<T>` from reactivity, widen `h()` component overloads to support optional children and generic components, add minimal `process` type declaration so consumers don't need `@types/node`.

- Updated dependencies []:
  - @pyreon/reactivity@0.3.1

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

## 0.2.1

### Patch Changes

- Release 0.2.1

  - feat(vite-plugin): add `compat` option for zero-change framework migration
  - fix: resolve `workspace:^` dependencies correctly during publish
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

- Updated dependencies []:
  - @pyreon/reactivity@0.2.1

## 0.2.0

### Minor Changes

- Release 0.2.0
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option for Vite 8
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.2.0

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

- Updated dependencies []:
  - @pyreon/reactivity@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.1.1
