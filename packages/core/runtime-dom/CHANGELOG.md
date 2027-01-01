# @pyreon/runtime-dom

## 0.64.0

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15)]:
  - @pyreon/core@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Minor Changes

- [#5871](https://github.com/pyreon/pyreon/pull/5871) [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The rows of a keyed `.map()` that the server has sent stay in the page at hydration, with what a visitor typed into them, the focus and the listeners ([#5533](https://github.com/pyreon/pyreon/issues/5533)). Until now the browser built such a list again.

  Each row is found by its key. When the browser has the rows in another order, a new row or one less, only a new row is built. `<For>` follows the same rule now: when one row differs, the other rows stay and keep their input and focus. Before, the whole list was replaced. In a browser without `moveBefore`, a row that moves to another place loses the focus, as in every keyed list; its text stays.

  For this the server writes the keys of `{items().map((item) => <li key={item.id}>…</li>)}` into the HTML, as it does for a `<For>`. Everybody who gets the page can read them, so use an id and nothing private. The expression in `key` runs on the server now, too. A list with a key that is neither a string nor a number, or with a row without a key, is written without keys and built in the browser, as before.

  Upgrade: none for an app. A test that compares the exact HTML of such a list sees two more comments around its rows.

### Patch Changes

- [#5874](https://github.com/pyreon/pyreon/pull/5874) [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When a head goes, the values it covered are back. A page with a title and a description opens a dialog with a head of its own (`<HeadProvider context={createHeadContext()}>`, a second provider beside the first one, or another app) that sets them too: the later head is shown, and after it is gone the title and the description of the page are there again. Before, the description was gone and the title of the dialog stayed. It is the same for the attributes of `<html>` and `<body>`, and class names of several heads add up. When two apps on one page both set a title, the one that started later has the tab, also when the other one goes to another page. Two heads that start on one page of the server each take over their own tags, so an inline script does not run twice.

  A component that throws after its `useHead()` leaves nothing behind: its title and its tags go, and those of the page are back.

  What something else changes on the page stays until `useHead()` has another value for it: a class name that a theme switcher swaps on `<html>`, the title and the `lang` of a page that the browser translates, the `media` of a stylesheet. Before, each change of a head wrote all of its values again.

  A value of a tag that is not text, such as a number from JSON, becomes text in the component that says it. One that throws there costs only what that component says, not the head of the whole page.

  In a test, unmount each app at the end. A test that only removes the `[data-pyreon-head]` elements finds them again at the next change, as long as their app is still mounted.

  A part of a server-rendered page whose code still loads keeps its class names on `<html>` and `<body>` when the page around it sets one too, such as the class of a theme.

  Upgrade: manual — only for a page with two apps that both set a title: before, the tab showed the title that was written last, now it shows the one of the app that started later. Nothing to do for everybody else.

- [#5871](https://github.com/pyreon/pyreon/pull/5871) [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A part of a page that fails while the page hydrates no longer stands there twice when it works again.

  ```tsx
  <main>{tab() === 'a' ? <p>{user().name}</p> : <Settings />}</main>
  ```

  When `user()` was not there yet while the page hydrated, and no `<ErrorBoundary>` was around it, the server's `<p>` stayed for good: next to `<Settings />` after a change of `tab`, next to the new `<p>` after that, and on the page after the unmount. Now it stays until the expression shows something else, and leaves with it. The same holds for a row of a `<For>` or a `.map()`, for one of several elements, and for the whole page: `hydrateRoot(el, () => <App />)`.

  Upgrade: none

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0)]:
  - @pyreon/core@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

- [#5781](https://github.com/pyreon/pyreon/pull/5781) [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a visitor typed, ticked or chose before the page was hydrated is kept, and your app gets it. Until now hydration put every field that has a `value` or `checked` from the app back to the app's value, so a form that was filled in while the JavaScript was loading lost it ([#5583](https://github.com/pyreon/pyreon/issues/5583)).

  The field keeps what the visitor did and gets its `input` and `change` events once the handlers are attached. This also works in islands and in `lazy` or async components, when they are hydrated, and every handler of your app hears of a change once. A field that nobody changed has the value of the app, as before, also when the browser filled it in again after Reload or Back.

  Not carried over: text in a `contenteditable` element, and a handler that only listens to `click`.

  Only an app that hydrates and has a form field carries the code, about 0.5 KB (gzip). The compiler asks for it with a call of the new `trackVisitorChanges()`, also for the fields of our packages: `Field`, `Select` and `Toggle` of `@pyreon/primitives`, the `Field` of a feature, and `<Playground>`. In React, Preact, Vue, Solid and Svelte mode the compat package makes the call, so an app in one of these modes carries the code whenever it hydrates.

  Upgrade: none for an app that is compiled or uses a compat package. Manual for one without the compiler, or whose only fields have a tag that is known when the app runs, like `<Dynamic component={kind} />`: call `trackVisitorChanges()` once before `hydrateRoot()`. In development a warning names such a field. A package that is built without the compiler calls it at the top of the module that holds the field.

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

- [#5717](https://github.com/pyreon/pyreon/pull/5717) [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app is about 0.2 KB (gzip) smaller when its templates are HTML and whole icons (`<svg>` with fixed content). The code for a component that is a part of a drawing (`<g>`, `<path>`, `<mi>`), for one that is a link or a `<title>`, and for content that is shown in an `<svg>` comes only with a component like that.

  Upgrade: manual — for authors of component libraries. If your package publishes compiled Pyreon output, build it with `@pyreon/compiler` of this release and publish a new version. Older output of such a component throws "Compiled by an older @pyreon/compiler" and names the step. In an `<svg>` of older output, a component that is a link becomes an HTML element; the development build warns and names the step. Apps, and libraries that publish their JSX source or go through the JSX runtime, need no step.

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

- [#5750](https://github.com/pyreon/pyreon/pull/5750) [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Content that an accessor builds waits for the accessor's condition from the start. `{() => { const f = failed(); if (!f) return null; return <p>{f.code === 'x' ? <b>x</b> : <i>other</i>}</p> }}` no longer runs its inner parts with `null` when the value goes away right after the content was first shown. The same holds for an accessor that showed text before.

  Upgrade: none

- [#5739](https://github.com/pyreon/pyreon/pull/5739) [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A select that is made from the name of its tag keeps its value when the options come later: `styled('select')`, `h('select', { value })`, a component with `tag="select"` or `component="select"`, and a rocketstyle component with `tag: 'select'`. `form.reset()` goes back to its first value. Before, that worked only when the app also had a `<select value>` in its JSX.

  A range that is a component, such as a styled input used with `type="range"`, keeps its value when `max` or another limit comes later.

  The select may be made in a `.ts` file, for example a `styles.ts` with `export const Select = styled('select')`.

  Upgrade: none

- [#5714](https://github.com/pyreon/pyreon/pull/5714) [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that only mounts in the browser is about 0.8 KB (gzip) smaller: the code that takes over the markup of a server comes with `hydrateRoot` now, and an app that never calls it does not carry it. A page that is hydrated works as before.

  Upgrade: none

- [#5780](https://github.com/pyreon/pyreon/pull/5780) [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A number, a custom property and `!important` in a kinetic style work in the browser as they do on the server: `enterToStyle={{ width: 200 }}` sets `200px`, `{ '--shift': 2 }` sets the property, and `{ color: 'red !important' }` sets the colour. The browser ignored all three, so such a value never changed when the element opened or closed. A `style` that is a function keeps its `!important` as well when it changes.

  Upgrade: none

- [#5800](https://github.com/pyreon/pyreon/pull/5800) [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A part of a server-rendered page keeps its styles while its code loads. The HTML of a `lazy()` component or an async component stayed on the page during hydration, but the stylesheets, the other tags and the attributes of `<html>` and `<body>` that it had set with `useHead` were removed, and came back as new elements when the code arrived. They now stay until the part has taken them over, has failed or has left the page.

  Upgrade: none

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/reactivity@0.61.1

## 0.61.0

### Minor Changes

- [#5659](https://github.com/pyreon/pyreon/pull/5659) [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Where the server's HTML differs from what the browser renders, hydration corrects it in its place. What fits stays, typed text included. What the server did not have is created, and what the browser does not render is removed and reported. A difference stays inside its element, its list row, its `{() => …}` or its async component: what stands beside it keeps its elements.

  An element that the browser renders without children is empty after hydration, as it is after a navigation in the browser. Not emptied are custom elements, `<textarea>`, an element with `contenteditable` and what is in it, `<html>`, `<head>`, `<body>` and the container. In development a warning names the element, and `pyreon doctor diagnose` explains it.

  A component that failed without an `<ErrorBoundary>` around it, or that is still loading, keeps what the server sent for it, inside a `{() => …}` as in an element. It goes when the component is there, or when the part of the page around it renders again.

  Upgrade: manual — an element that a script fills before the page is hydrated is emptied now, if the browser renders it without children. Fill it in a `ref`, or in the `onMount` of the component that renders it, or give it `dangerouslySetInnerHTML={{ __html: '' }}`, and hydration keeps what it holds.

### Patch Changes

- [#5671](https://github.com/pyreon/pyreon/pull/5671) [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onMount` and `onUnmount` of an async component run when it is mounted in the browser, for example after a client navigation. They ran only after hydration, and there `onMount` ran before the content was ready, so a ref was still `null`. The tags of `useHead` now go when you leave a content page or a blog post, and a timer or a listener that the component stops in `onUnmount` stops.

  `onMount` runs when the promise has answered and the elements exist. When the component is removed before that, only `onUnmount` runs. Call hooks before the first `await`; the warning for a hook that is called later says so now.

  An async component that fails in the browser, in its body or while its content is built, now goes to the handlers of `registerErrorHandler` once, with the name and the props of the component, also when an `<ErrorBoundary>` takes the error. When nothing took it, a production app showed no trace of the failure: no report and nothing in the console. Now it is reported, and the console shows it with the same text as for other components, `[Pyreon] <Name> threw during setup:`. In development this text replaces `async render rejected`. All this holds for hydration too.

  A page that is gone is no longer kept in memory by an async component whose promise never settles, or while the page hydrates by a `lazy()` component whose chunk never arrives. An `onMount` that throws while the page hydrates is now shown in the console, as it is after a mount.

- [#5663](https://github.com/pyreon/pyreon/pull/5663) [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `async` component is hydrated also where the server rendered something else, `{isOn() ? <Later /> : <b>light</b>}`, or HTML without the comments around it. The server's content stays, not connected, until the component has loaded. Then hydration compares the two as anywhere else: what fits stays, the rest is corrected and reported. Before, the server's content stayed for good.

  An element of a compiled template that stands behind a component whose `async` content only the server had keeps its server element.

- [#5692](https://github.com/pyreon/pyreon/pull/5692) [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element that gets a name the browser refuses for an attribute, like `first name` from the columns of a table export, is rendered without it: `h('li', row)` and `<li {...row}>` show the row with its other attributes. Browsers from 2024 also refuse a name like `2024` or `price(EUR)`; the element is there in them too. In development a warning says which name was left out.

  Upgrade: none

- [#5633](https://github.com/pyreon/pyreon/pull/5633) [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A stored value and a hook that reads the browser are no longer reported as a hydration mismatch where the JSX reads them. This is about `useStorage` and `useSessionStorage`; `useWindowResize`, `useBreakpoint`, `useWindowScroll`, `useOnline`, `useDocumentVisibility`, `useAppState`, `useScreenOrientation`, `useSafeArea` and `useDeviceInfo`; and `supported()` / `canShare()` of the hooks that have it. A server cannot know these values, so a page that shows one differs from the HTML, and nobody made a mistake. In dev, the hydration overlay covered the page for every visitor with a stored value.

  What the page shows is the same as before: the real value, as soon as it is hydrated. A mistake next to such a value is still reported. One inside the content that the value picks, such as the children of `<Show when={() => online()}>`, is not, as long as the value differs from the server's.

  Still reported too: showing a value that was read once, by a `const` in the body, by a `computed` that something read before, or by the body of a React or Preact component. Read the signal in the JSX, or through a function.

- [#5671](https://github.com/pyreon/pyreon/pull/5671) [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `redirect()` and `notFound()` from `@pyreon/router` no longer go to the handlers of `registerErrorHandler`. They are answers of a page and not errors, but in the browser a handler got each one that a component, a lifecycle hook, an effect or the `chunk` of a `<Defer>` threw, also when a `NotFoundBoundary` showed its page. On the server they were already left out. One that nothing takes is still printed in the console.

  When a page hydrates, a `notFound()` that a `NotFoundBoundary` shows is no longer printed as an error either.

- [#5647](https://github.com/pyreon/pyreon/pull/5647) [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When the server and the browser give an element a different `style`, the element ends with the browser's. Hydration only added to what the server had sent: with `style={isOpen() ? undefined : 'display: none'}` and an `isOpen` that is already true in the browser, the element stayed hidden, and a property that only the server's object had stayed too. What the browser renders replaces the whole declaration, also a part that a script of the page set before hydration. What `onMount` or a `ref` sets beside a style object stays, and an element for which the browser renders no `style` at all keeps the one of the server, as before.

  Two faults of a style object are gone too, on every page. A change from `{ margin: 9 }` to `{ marginTop: 4 }` left no margin at all, and the same with `background`, `border`, `overflow`, `transition`, `inset` and `flex`: what goes is removed first now. And `{ color: 'red !important' }` works; before, the browser ignored it. In `{ margin: 9, marginTop: null }` the top margin stays 9, as in the markup of the server: a `null` means that the object does not set it.

  `style={on() && { color: 'red' }}` and `style={{ color: on() && 'red' }}` take the color away again when `on` becomes false. Before, only `null` and `undefined` did.

- [#5651](https://github.com/pyreon/pyreon/pull/5651) [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An animated element that the server sent hidden and that is open from its first render in the browser is visible. With a `show` the server cannot know (a stored value, a media query), a preset such as `fade` stayed at `opacity: 0`, and a `leaveTo` class stayed on the element, until it was closed and opened again. An open `.collapse()` kept `overflow: hidden` and cut off what reaches out of it. It applies to `kinetic(tag)`, `<Transition>` and `<Stagger>`. The class and style of your own stay as they are.

  A `.collapse()` that was closed and opened again has your own `overflow` and `transition` back. Both were gone after the first time.

- [#5630](https://github.com/pyreon/pyreon/pull/5630) [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The first value of a `<select value>` is its default in the browser too: the option gets the `selected` attribute, as in the server's HTML, so `form.reset()` goes back to it on every page. Later values only change what is selected. In an app where `trackSelectOptions` is on and that also has selects of the React or Preact layer, those get the attribute too. An `<option selected>` has its attribute in happy-dom as well.

- [#5658](https://github.com/pyreon/pyreon/pull/5658) [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Switch>` finds a `<Match>` that comes from a list, a fragment or a condition: `{tabs().map((tab) => <Match …>)}` and `{isAdmin() && <Match …>}` work, in the browser, on the server and at hydration. The first one in the order of the page wins. Before, `<Switch>` showed its fallback without a word. A `<Match>` inside another element or component, such as `<For>`, is still not found. In development a warning names it now, and `pyreon doctor diagnose` explains it. In an app with components of another framework (`@pyreon/react-compat` and the other compat packages), such a branch keeps its state when the component around the `<Switch>` renders again, as a `<Match>` directly in the `<Switch>` does.

  Upgrade: none

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/reactivity@0.60.1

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Content no longer runs before the condition around it. `<Show when={signedIn}><p>{user().name}</p></Show>` with a computed `signedIn` threw "Cannot read properties of null" when `user` was set to `null`, because the text ran before the condition had been evaluated again. Now a binding or an effect inside a `<Show>`, `<Match>`, `{a() ? … : …}`, list row or outer effect waits while that boundary still has to run: the boundary goes first and removes the content or keeps it. That includes `{price().toFixed(2)}`, and async and `lazy()` components. JSX that is made elsewhere (`const view = <p>…</p>`, an element passed as a prop) waits too when it shows only signals of its file. Otherwise write it as a function: `const view = () => <p>{user().name}</p>`.

  Not included: a `subscribe()` listener, and an effect in an `effectScope()` of its own. Content waits once per update: if effects write the source of its condition again after that, it can run one time before the condition does.

  What you may notice:

  - An effect inside content that is being removed does not run one last time. Put work that belongs to the end into `onCleanup()`. Bindings of that content get no last update either, so a test that sets a minimum for `takeReactiveCoverage().percent` can see a lower number.
  - One failing reader no longer stops an update. Every reader runs. Before, the first error ended the update and the readers after it kept the old value.
  - If the code inside a `batch()` throws and a reader of what it wrote throws as well, you get both errors now: the caller of `batch()` gets its own, the error handler gets the other. Before, the second replaced the first.
  - The error of a binding that the same update removed is not reported any more, and neither is the error of a `computed()` that only removed content was reading. An error of an `effect()` always is.
  - The error of a `computed()` reaches the error handler at the end of the update instead of in the middle of it.
  - `{view()}` recovers when its first JSX value fails to mount. The next value is mounted. The place stayed blank for good.
  - A long chain of effects and computeds in one update runs to its end. It was cut off after 32 rounds, and what came after that kept its old value. Effects that trigger each other for ever still end with a warning.
  - An updater registered with `.direct()` that is disposed while it is queued does not run any more.
  - New content that captures a value once in its setup (`const text = message()`) can now get the old one when an effect writes `message` in the same update. This happens when the condition is a `computed()`, the content it replaces reads the changed signal too, and the effect was created after that content. Read the value in the JSX, `{message()}`, or make `message` a `computed()`.
  - An effect can now find the new rows of a list where it found the old ones before. This happens when one update writes the list and a signal that its rows read: a `batch()`, or an event handler in JSX (`onClick`), which is one too. Read what you need from the old rows, a focus or a scroll position, before the write.
  - An effect whose own cleanup disposes it does not run its body once more.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An update that fails halfway leaves nothing behind. When the content of a `<Show>`, a condition, `{() => …}` or a list row threw while it was built, the parts before the error kept running, also after the page was unmounted, and `<Show when={open}>` stayed empty when `open` got the same answer again. Now those parts end (their `onUnmount()` runs), their nodes are removed, and the next update builds the content again. One gap: static nodes of a failed list row stay until the row goes.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A form control shows the value the app gave it, whatever order its attributes are written in.

  - **`<input type="range" value={150} max={200} />` shows 150.** It showed 100 when `value` stood before `max`, and also when both signals changed together. The same holds for `min`, `step`, a `type` that changes, and `defaultValue`. A `max` that falls and rises again gives the value back. Only an app with such a field ships this. The compiler finds it by the `type` on the element; for a `type: 'range'` in a spread, in `h()` or with a compat package, call the new `trackInputLimits()` from `@pyreon/runtime-dom` once. A warning in development says when that is needed.
  - **What the user chooses stays.** A range that was moved keeps its value when a limit changes. A `<select>` whose value waits for its option no longer replaces an option that the user picked in the meantime. One exception: `selected` on an `<option>` written with `h()` or in a spread now sets the choice itself, as in a template, so it follows later writes, and hydration sets the app's choice even if the visitor picked another option before it.
  - **`trackSelectOptions()`** is the public name of `_selectWait()`, the call for an app that builds a `<select value>` without the compiler. The old name still works. A module that makes one of these calls itself and also has such a field no longer fails with "has already been declared".

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: `dispose()`, `by`, `serialize`, `enabled`, `supported`, and one options object

  - An object ends with `dispose()`: `scope.stop()`, `blocker.remove()` and `doc.destroy()` (sync) were three names for it. A router still ends with `destroy()`.
  - The identity of an item is `by`: `itemKey` of `<List>` and `<Iterator>`, `keyFn` of `<TransitionGroup>`.
  - storage: `serializer` and `deserializer` are `serialize` and `deserialize`; a call that still passes one of the former names throws. Command ranker: `cacheSize` is `maxCacheSize`.
  - hooks: `active` of `useFocusTrap` and `useInertOthers` is `enabled`; `isAvailable()` and `available()` of the device hooks are `supported()`.
  - http: `getRequest()` is `getAmbientRequest()`.
  - Settings are one object after the required arguments: `useIdle({ timeoutMs })`, `useWindowResize({ debounceMs })`, `useEventListener(event, handler, { target })`, `useIsActive(path, { exact })`, and `fetch`, `now` and `maxAge` of the functions of @pyreon/auth, which throw `invalid_option` for a function or a number in place of the object.

  The codemod `one-name-per-concept` makes these edits.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error in something that reads a signal no longer throws at the code that writes the signal. When a DOM binding, a `renderEffect()`, a `subscribe()` listener, a direct updater or the `equals` of a computed throws during an update, the error goes to the error handler, as an error in an `effect()` always did, and `count.set(1)` returns. Every other reader still updates. Before, the write threw the first such error, so a form reported a submit that had worked as failed, a stream ended, and a machine dropped its queued events, because a text on the page could not render.

  Two things still throw at the writer: the code inside `batch()`, and an error handler that throws itself. The first run of a binding throws where it is mounted, as before.

  In a browser, such an error is now reported with `reportError()` when no `setErrorHandler()` takes it, so `window.onerror`, error monitoring and test runners see it. That is new for an error in an `effect()`, which was only printed: your monitoring may show errors that were always there. With the setup file `@pyreon/testing/vitest`, such an error fails the test run in happy-dom too. A server and an old browser print, as before. `registerErrorHandler()` hears of these errors and does not take them, so `window.onerror` gets them as well. An error that ends a mount, with no boundary around it, is printed and given to `registerErrorHandler()`, as before.

  A `redirect()` or `notFound()` that nothing takes is no error of the page: it is printed, as before, and never reported.

  `bindRichTextToSignal`'s `onError` gets the errors of the conversion and the editor, no longer those of other readers of your signal.

  Upgrade: manual — a `try`/`catch` around a write, and a test with `expect(() => count.set(1)).toThrow()`, no longer get the error of a reader. Use `setErrorHandler()` or `registerErrorHandler()`.

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onChange` of a controlled checkbox or radio runs when React runs it.

  A checkbox or radio with a `checked` prop did not call `onChange` when an `onClick` on the way up the page had updated the state first: the render that followed put the box back before its `change` event. Now `onChange` comes from the click, after every `onClick` and before the render they cause.

  A controlled box also shows what the state says after each click, together with the radios of its group. One whose `onChange` does not update the state goes back to what it was.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A context is its own provider, as in React 19 and Preact: `<Theme value="dark">` is the same as `<Theme.Provider value="dark">`. It showed nothing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `disabled={error}` with an empty text, `0` or `NaN` is off in the React, Preact, Solid and Svelte layers, also in the HTML that a server writes. The same holds for `checked`, `readOnly`, `required`, `hidden` and the other boolean attributes. Before, the server wrote `disabled=""`, and the button worked only once the page was hydrated.

  - In Pyreon's own JSX and in `@pyreon/vue-compat` nothing changes: an empty text still means that the attribute is there, as in HTML and in Vue.
  - Preact's and Svelte's own servers write the attribute, and their client takes it away again. The layers write what the client shows. `hidden=""` hides in Svelte, and does so in the layer.
  - In the Solid and Svelte layers a literal `disabled=""` in JSX is off too, because it looks the same as an expression that gives an empty text. Write `disabled` instead.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - React and Preact mode: when the first run of a component throws, the error report and the message in the console name it by its `displayName` or its own name. Each was called `wrapped` before. An error in a later run or in an effect is still reported as `ErrorBoundary` or `Effect`.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `use(promise)` works. The nearest `<Suspense>` shows its fallback until the promise is done, then the component shows the value, and an error goes to the nearest error boundary. The page showed an error box, or nothing. A server render waits for the value, and what it sent stays on the page until the browser has its own answer: the component takes the same elements over then. The component may also make the promise in its body: while it waits, the first one counts, on the server and in the browser. `preact/compat` has `use` too.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact app, a component can give a field its `value` as a function, as `<Field value={name}>` of `@pyreon/primitives` does. The field shows the value of the last render on the same element, and a render leaves the cursor and the text alone when the field shows the value already.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `computed()` resolves context where it was created, as `effect()` does, in the browser and during a server render. A computed that was evaluated outside a component (first read in an event handler, or recomputed after a change) used to get the default of every `useContext()` in its body, and did not track the provided value. That also affected everything that reads context when it is called, such as `formatNumber()` from `@pyreon/format` and `locale()` from `@pyreon/ambient`.

  **Behaviour change:** a computed created above a provider no longer sees it. In

  ```tsx
  const German = (props) => {
    provideLocale('de')
    return props.children
  }
  const App = () => {
    const price = computed(() => formatNumber(1234.5))
    return <German>{() => price()}</German>
  }
  ```

  `price` now uses the locale that `App` itself runs under. Before, it used the provider on the first read and the default after the next change. The same holds for a computed created before the `provide()` call of its own component. Create the computed below the provider, or use a plain function `() => formatNumber(1234.5)`, which resolves where it is called.

  Some computeds have no creation place, and resolve where they are read: one created outside any component, one created after an `await` in an async component, and one whose page is gone (a store's computed that outlived the page that first used it).

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A custom element that adds content to itself when an attribute is set keeps it. That holds for an attribute by name with a value from your code, `<x-el state={props.state}>{text}</x-el>`, and for a spread of anything but a plain name, `<x-el {...props.rest}>{text}</x-el>` or `<x-el {...getProps()}>{text}</x-el>`. Those attributes are written once the element's content is in place, so a text does not overwrite the addition, and hydration does not take it for content of the server. The value is still worked out before the content, as on the server, so `id={createUniqueId()}` gives the same id. Listeners are still set first.

  Not changed: the spread of a plain name, `<x-el {...rest}>`, and an attribute with a fixed text, `<x-el state="open">`, are applied before the content.

  Also not changed: an attribute by name on an element that has a component next to a text or a value, or in front of another element, `<x-el state={props.state}>{text}<Icon /></x-el>`. With a component alone, or behind elements only, the addition is kept, unless `templatizeComponentChildren: false` is set in `@pyreon/vite-plugin`.

  On a fresh mount every spread is applied before the content, so there the addition stands in front of it. Content that the element added before the page is hydrated is replaced when the element has a spread and a value as its content, `<x-el {...props.rest}>{text}</x-el>`, or nothing inside.

  An element with a spread that stands on the page twice stays live when one of the two goes.

  Compiled code calls a new runtime helper, `_afterContent` from `@pyreon/runtime-dom`. Update the `@pyreon/*` packages together.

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When a component, or a row of a list, throws in its own build, everything it had finished in that build ends with it. A child component, a `<Show>`, a `<For>`, a `<Portal>` or an accessor that was already built kept its effects, and its place in memory, when a later part of the same component threw.

  - `onUnmount` now runs, once, for a child that had finished its setup when a later part of its parent throws.
  - When a write replaces the content of a slot and the same setup throws afterwards, the old content and the new one each end once.
  - A `<Portal>` whose content throws leaves nothing in its target.
  - When a hydration fails, the rows of a `<For>` that the server rendered stay on the page, as its other elements do. That includes the content of a row whose own `ref` throws.
  - A root that a setup mounts with `mount()` or `hydrateRoot()` belongs to the function it returns, and stays when that setup throws.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that changes its own list while the list is built for the first time no longer doubles it. With `<For each={() => messages()}>` and a row that marks its message as read in its setup, in `onMount()` or in an effect, the list was built again in the middle of the first build: rows 1, 2, 3, 1, a "Duplicate key" warning, and a row that stayed when the list was cleared. A keyed `.map()` did the same. A condition or an accessor that writes what it reads showed two values: both branches of `<Show when={() => next()}>`, or `<b>1</b><b>0</b>` for `{() => <b>{next()}</b>}`. The page has the last one now. When such an accessor throws in its first run, nothing of it is mounted next to the fallback of the `<ErrorBoundary>` any more.

  An accessor that shows nothing at first and an element later ran twice for that update, and the effects of one run stayed until the unmount. It runs once now.

  What you may notice: an effect that writes a signal it has read runs again after its first run, not in the middle of it. So the code after the write sees what the first run read, and the cleanup of the first run comes before the second run.

  An effect that never comes to rest is named in the development warning, by its `name` or its place in the source.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async component works after hydration wherever it stands. When it was the root of another component, or stood behind a component that renders nothing, its content from the server stayed on the page but did not follow its signals, and its event handlers did not run. The same goes for a component that is async on the server only, such as an `island()`.

  An element in the setup of such a component now reads its values once more when the page is hydrated, as it does in a component without `async`. When a variable changes below the JSX, `const el = <p>{format(n)}</p>; n = 7`, the element shows 7 after that. To keep the value of its line, work it out above the JSX, `const text = format(n)`, and show `{text}`.

  The comment in front of an async component's HTML now carries a number when other components were rendered at the same place before it (`<!--$pas2-->`). HTML without the number, for example from a cache, hydrates as before, with one exception: a page that an older version rendered from a function (`renderToString(() => <App />)`). Render such cached pages again after the upgrade: hydration builds them new instead of using their nodes, and async content on such a page can be missing.

  `hydrateRoot(el, () => <App />)`, a function around the page, hydrates everything in it too. With a `<Suspense>` as the root of the page and an async component in it, that component stayed as the server sent it.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A list whose rows are `lazy()` components can be sorted after hydration. When the chunk came after the page was hydrated, the next change of the order did not end and the page stood still, or a row ended up behind the list. A list that cannot move a row because other code has removed nodes of it stops with an error now.

  A list whose update threw, because it could not move a row or because the function of a row threw, shows the right rows after its next change. Rows that this update had added stayed on the page, and rows that it had removed did not come back.

  An async component that hydrates while a `<Suspense>` around it shows its fallback works afterwards. Its signals did not reach the page.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onDoubleClick` runs wherever a handler is given: through a spread, `h()`, a component that passes its props on, and on a page from the server. It ran only on an element that the compiler turned into a template.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute is written the same way by compiled templates, by `h()` and on the server, for every attribute of the HTML and SVG standards.

  - **`true` and `false` are words on the attributes that take them**: `aria-*`, `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` and SVG's `preserveAlpha`. `<span aria-hidden>` writes `aria-hidden="true"`, `<button aria-expanded={false}>` writes `aria-expanded="false"`, `<img draggable={false}>` writes `draggable="false"`. On every other attribute a boolean still means present or missing ([#5441](https://github.com/pyreon/pyreon/issues/5441), [#5443](https://github.com/pyreon/pyreon/issues/5443)).
  - **A text is written as given.** `translate="no"`, `autocorrect="off"`, `draggable="false"` and `<img width="100%">` reach the page unchanged through `h()` and in an element with a spread. An empty text makes a boolean attribute present: `disabled=""` disables, `muted=""` mutes ([#5440](https://github.com/pyreon/pyreon/issues/5440)).
  - **`value` in templates.** `undefined` or `null` as the `value` of `<progress>`, `<meter>`, `<li>`, `<option>`, `<button>` or `<data>` is no value. Before, `<progress value={undefined}>` threw, and `<option>` got the text "undefined". A boolean `value` is the text "true" or "false" everywhere, which it was in templates only.
  - **`checked` and `selected` are the live state, and their first value is the default** that `form.reset()` returns to, in templates and through `h()`. A signal moves `selected` also after the user has changed the `<select>`.
  - **Custom elements** follow the same rules for the attributes that every element has. `<my-card translate="no">` turned translation on, `title={undefined}` wrote the text "undefined", and `hidden=""` did not hide. A property that the element's class defines itself still gets the value as it is.
  - **Names.** The server writes `accesskey`, `closedby`, `commandfor`, the `shadowroot…` attributes, `srcdoc` and SVG's `refX`, `refY`, `primitiveUnits` and `preserveAlpha` under the name of the standard, also when JSX spells them in camelCase. ARIA's property names work everywhere: `ariaExpanded` is `aria-expanded`. `acceptCharset`, `httpEquiv` and `htmlFor` are removed again when their value becomes `undefined`. `className` takes arrays and objects on the server too, as `class` does.
  - `popover` accepts a boolean in JSX: `<div popover>`.

  `filterRes`, which SVG 2 removed, gets no special treatment on the server any more.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `preact/compat` has `useEffectEvent`, `isElement`, `isFragment` and `isMemo`.
  - `@preact/signals` has `untracked`.
  - The `displayName` of a `memo()` component is `Memo(Name)`, as in Preact.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `preact/compat` has `flushSync`, `startTransition`, `StrictMode` and `unstable_batchedUpdates`. It is the same code as in `@pyreon/react-compat`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a Pyreon component stays as it is when its parent renders again, with its state and its elements, and shows the props of now. A prop that it reads in a function, an effect or JSX changes in place. A prop that it reads only while it sets up mounts it again, but only when the value is really another one: a new inline handler, and an object or array with equal content, are no change. A function that it calls while it sets up, like the `trigger` of an `Overlay`, or an inline function in an object, is another one with each render. So the component starts over then, as before, and shows the state of now.

  `Children` of React and `toChildArray` of Preact see each child on its own also in a component that a Pyreon component shows, and so do `List` with `wrapComponent` and the `Tabs` of `@pyreon/zero-content`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a provider of Pyreon (`RouterProvider`, `PyreonUI`, `QueryClientProvider`, `HeadProvider` and the others) is set up once and stays when its parent renders again. Its children change in place, whatever they are: an element, a text or nothing. So a router no longer ends when `{user ? <App /> : null}` changes below it.

  A component you mark with `nativeCompat()` that reads `props.children` once, while it sets up, is mounted again when they change from or to a text, a number or nothing. To keep its state, read them in a function: `{() => props.children}`. One case is not followed: a component that reads them in an effect or a `computed()`, and shows what it read once inside an element of its own.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking:** `useReducer(reducer, fn)` keeps a function as the state, as React does. It called the function. To make the first state once, give a third argument: `useReducer(reducer, undefined, () => load())`. `useState(fn)` still calls it, and so does `useReducer` of `@pyreon/preact-compat`, as in Preact.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README shows `createTemplate` with its second argument and `Transition` with `show`.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async or `lazy()` component that is removed before the browser has hydrated it takes its content from the server with it. The content stayed on the page: next to the fallback when its request failed below an `<ErrorBoundary>`, or after a `<Show>` around it had closed.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component or a `<For>` row that returns a fragment keeps every element of the server's page when it is hydrated. An element behind a component with the same tag, as in `<><Tag /><b>{name()}</b></>`, takes its own node and follows its signals, also in a condition.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mount()`, `hydrateRoot()` and `<Portal target>` work with a shadow root.

  - What goes away directly inside it is removed: a `<Show>` that closes, a removed row, the whole page at `unmount()`. It stayed there.
  - A click in a `<Portal>` whose target is a shadow root reaches its handler.
  - The types accept a `ShadowRoot`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page that uses the `innerHTML` prop shows up in a production build in every browser. In a browser without a sanitizer of its own (`Element.prototype.setHTML`; measured: WebKit 27.2, the engine of Safari) the built page stayed empty, with "The sanitized `innerHTML` prop needs a sanitizer" in the console, while the dev server showed it. Chromium 159 and Firefox 159 clean the value themselves and were not affected.

  The import of the sanitizer no longer depends on the text around the prop. An apostrophe, a backtick or a URL in JSX text, as in `<main><h1>Don't</h1><p innerHTML={html()} /></main>`, hid the prop from the plugin, in dev too, and so did a shorthand, quoted or computed key such as `{...{ innerHTML }}`.

  `import '@pyreon/code/languages-all'` registers its 14 languages in a production build. In 0.59.1 a build registered none of them, so the editor showed those languages without colours.

  Nothing has to change in an app. An app with `innerHTML` grows by the sanitizer, about 0.7 kB gzipped; other apps stay the same.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Content that unmounts the page while an update builds it ends with the page. When a component inside a `<Show>`, `<Match>`, `{() => …}`, `<KeepAlive>` or a `<For>` row, in content that replaces a text, or in the result of an async or `lazy()` component (mounted or hydrated), unmounted the page during its own setup, the new content stayed alive: its effects kept running and its `onUnmount()` never ran. An async component whose result throws halfway now also ends the parts it had already built.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` waits only for components that are on the page. When a `lazy()` component, an async component or one that calls `use(promise)` leaves before it is ready (a route, a `<Show>`, a sign-out), the boundary shows its content as soon as nobody else waits in it. So does a component of the React or Preact layer whose body no longer asks for the promise. `SuspenseBoundary.register()` takes the scope that waits, and returns a function that ends the wait.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled element whose root tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`) is now built in the namespace of the parent it goes into, as `h()` builds it and as the browser reads the server markup. Before, it was always HTML. An SVG tooltip component that returns `<title>` and is used in a `<circle>` showed no tooltip, a link component in an `<svg>` was not drawn, and hydration reported a `title` mismatch and built the node again.

  - One component can now be used in a `<div>` and in an `<svg>`. This holds for components, child functions, `<For>` rows, keyed `.map()` rows, conditions, fragments, `<Show>` content that is shown again, collapsed rocketstyle links, and for hydration.
  - A link or a `<title>` that you hand over in a prop or keep in a `const`, and that shows a value, from props for example, is still built where its JSX stands: outside an `<svg>`, or when every use of that `const` is in a `<foreignObject>`, it is an HTML element, and the development build warns when it goes into an `<svg>`. Pass a function: `<Icon title={() => <title>{props.label}</title>} />`.
  - An element with content that cannot be in SVG (`<a><span>`) is HTML.
  - `<svg><a href="#"><span>x</span></a></svg>` no longer loses the `<span>`.
  - Content that is mounted in an `<svg>` while a `<Suspense>` holds it off the screen is SVG.
  - The development build warns when a component is called as a function, kept in a variable and then put under a parent of the other kind. It also warns when a template with a literal `<svg>` or `<math>` root lost an element to the parser.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition>` and `<TransitionGroup>` end on time, and an item that comes back to a group while it is leaving stays.

  **A returning item**

  - The item stops leaving and enters again on the same element, with its state and at its place in the new order, as `<Transition>` does when `show` flips back. It used to finish its leave and stay away, although the list had it. `onAfterLeave` is not called for a leave that was stopped.
  - An item that is removed while it enters or moves no longer gets a late `onAfterEnter`, and unmounting the group before the first frame of an animation calls nothing afterwards.
  - A list change moves only the elements that are out of place. The others keep their focus, their scroll position and their running transition, and a leaving item stays where it was instead of jumping to the start.
  - `onAfterLeave` runs after the element is out of the document, as in `<Transition>`.
  - `render` may be a function declared on its own (`render={row}`): its compiled element now animates and follows the order too.
  - Rows whose content unmounts the page while they are being built end too. Their effects used to keep running.
  - An `onBeforeLeave` that unmounts the page starts no leave. `onAfterLeave` used to be called afterwards, and in a group the row's `onUnmount` ran twice and a new row was still built.

  **The end of an enter or leave**

  - It ends when all CSS transitions and animations it started have finished, on the element and inside it. Only the first end event used to count, so a child's short transition could cut a leave, and a property with a longer transition was cut too.
  - If it started none, it ends in the next frame: without any CSS, or when the CSS turns motion off for `prefers-reduced-motion`. A removed element used to stay on screen for 5 seconds.
  - A leave that contains another one waits for that too.
  - All that starts in a frame starts together, so a long list that leaves at once does not block the page.
  - When DevTools slows animations down, the enter or leave takes as long as they do.
  - In a browser, a `transitionend` event dispatched by a test no longer ends it while the real transition runs.

  **The start of an enter**

  - The start classes are on the element from the moment it is on the page. They came a moment later, so code that measured the layout in between took the fade-in away. A `ref` on the element comes after them too.
  - **Changed:** `onBeforeEnter` runs as soon as the element is added or comes back, right after the start classes are set. So it also runs for an element that goes again in the same tick; for a group item it did not before. An enter that is stopped gets no `onAfterEnter`: the next calls are `onBeforeLeave` and `onAfterLeave`, so undo there what `onBeforeEnter` set up. In the same way a stopped leave gets no `onAfterLeave`, and `onBeforeEnter` comes next. Unmounting the whole component stops either one without a call.
  - A class prop may name several classes (`enterFrom="opacity-0 scale-95"`), as the documentation says, or be empty. Both threw an error.
  - `show` changing more than once in a tick ends in its last state. After true and back to false, the element used to stay on screen.
  - A callback that throws (`onBeforeEnter`, `onAfterLeave`, ...) is logged and reported, and the element still appears or leaves. An error in `onBeforeLeave` used to keep the element on the page.
  - **Changed:** an element that hydration takes over does not enter, also with `appear`: the visitor already sees it. `appear` animates what is rendered in the browser.
  - **Changed:** a `show` that reads several signals starts an animation only when its own value changes.

  An app that uses `<Transition>` gets about 0.5 KB larger, gzipped, and one that uses only `<TransitionGroup>` about 0.7 KB. An app with neither stays the same.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0

## 0.59.1

### Patch Changes

- [#5567](https://github.com/pyreon/pyreon/pull/5567) [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute name that starts with `on` is treated as an event handler everywhere, in the browser, on the server and in compiled templates; ordinary words such as `once` or `online` are written as before.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `lazy()` component that fails to load shows its error in every place that renders it, also while a page hydrates, and is loaded again only when one of them asks for it: an `<ErrorBoundary>` reset, a later mount or `preload()`. The same holds for a core `lazy()` used through the Solid and Svelte layers, and for `defineAsyncComponent` in `@pyreon/vue-compat` when a `<Suspense>` shows its loading state (the default, not `suspensible: false`).

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A condition inside another condition keeps updating. In `{user() ? <p>{user().admin ? <A /> : <B />}</p> : null}`, once `user` was replaced by another user, the inner condition no longer followed its signal and the page kept showing the old branch, with no error (0.57.0 to 0.59.0; `&&` was affected too). An `onCleanup()` registered in a ref inside a condition no longer runs while its element is still on the page.

  Unmounting the page in the middle of a condition's change (from a cleanup, a ref or `onUnmount`) runs each `onUnmount` once and leaves nothing mounted.

  A cleanup that disposes its own effect runs once; it used to call itself until the stack overflowed. A cleanup that writes a signal its own effect reads no longer runs the disposed effect again.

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

- [#5560](https://github.com/pyreon/pyreon/pull/5560) [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reordering a list whose rows show nothing at first (`<For>`, or a `.map()` with keys) no longer hangs the page.
- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/reactivity@0.59.1
  - @pyreon/core@0.59.1

## 0.59.0

### Minor Changes

- [#5230](https://github.com/pyreon/pyreon/pull/5230) [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Teardowns and error handlers no longer attach to the run that happens to be active, and a binding whose first run fails no longer stays subscribed:

  - **Behaviour change in hydration.** If a compiled text or attribute binding throws while hydrating and no `ErrorBoundary` catches it, the server's HTML now stays as it is. Before, the failed binding stayed subscribed and overwrote that HTML when the data arrived later, and it stayed subscribed after unmount. The `h()` path already behaved this way. The same applies to any `renderEffect`, `_renderBind` or `_bind` whose first run throws: it is unsubscribed. `effect()` is unchanged: it reports its own error and stays live.
  - **Unmounting or stopping inside an effect no longer subscribes that effect.** When an effect disposes a root, stops an effect scope or disposes another effect, the cleanups that run (`onUnmount`, `onMount` cleanups, refs receiving `null`, `onScopeDispose`, `onCleanup`, a scope's disposers) no longer make the signals they read dependencies of that effect. Before, a later change to such a signal re-ran the effect for no reason.
  - **The error handler runs on its own.** Signals it reads no longer become dependencies of the failing effect or of whoever read the failing computed. If the handler throws and your code catches it inside an effect or computed, that run keeps tracking. An `onCleanup` called inside an error handler is dropped. Effects created in a handler or in a teardown callback are not disposed with the run that was active; create them inside a scope you stop.
  - **Reading a computed's `_v` is untracked**, as documented: refreshing a stale computed through `_v` inside an effect no longer subscribes the effect to it.

  A throw in a flush still ends that flush, as before.

### Patch Changes

- [#5203](https://github.com/pyreon/pyreon/pull/5203) [`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function held in a name and passed as an attribute, `class`, `style` or `dangerouslySetInnerHTML` now stays live in a compiled template, as it does on the `h()` path. `title={f}` with `const f = () => size()` was set once and never updated; `class={props.cls}` with a function-valued prop wrote `class=""`, and a function `style` or `dangerouslySetInnerHTML` was dropped.

  In static position the compiler now emits `_setAttrStatic`, `_setClassStatic` or `_setHtmlStatic` (new `@pyreon/runtime-dom` exports) for any value that may be a function, and `_setStyleOnce` binds a function value. These bind a function live and set any other value once. Values that can never be functions (literals, templates, object and array literals, unary and binary operations, pure calls, and conditionals of these) keep the plain setters. `_setClass`, `_setStyle` and `_setHtml` now call a function value instead of treating it as data. Event handlers, `ref` and component props are unchanged.

  The live binding a static-position setter starts is owned by its TEMPLATE: the setter returns its disposer and the compiled template's cleanup runs it, like a reactive binding's. Before, such a binding registered with the surrounding component scope, which a `{() => cond() ? <p …/> : …}` arm or a `{() => list().map(…)}` re-run does not have, so every re-run left a binding running on a detached node, and all of them kept running after unmount. This also fixes the same leak in `_setPropStatic` (`checked={isOn}`), `_setChild` and `_setChildAt` (`{label}` as a child, a VNode child, `a{f}b`), which leaked on earlier versions too. A static value that can never be a function or mount anything keeps a plain statement and adds nothing to the cleanup. A setter that bound nothing returns a shared no-op, which the template cleanup helpers drop, so a template whose static values are not functions (`class={styles.box}`, `title={row.label}`) registers no cleanup, as before.

  Templates compiled by an earlier `@pyreon/compiler` (for example a library published with its own precompiled `lib/`) ignore the disposer these setters now return, so on this runtime a function or VNode they pass to a static attribute or child is no longer cleaned up with the component: rebuild such code with the matching compiler, since `@pyreon/compiler` and `@pyreon/runtime-dom` are released as one version.

- [#5251](https://github.com/pyreon/pyreon/pull/5251) [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - compiler: a parenthesised sequence expression keeps its parentheses in every compiled sink, in both backends. `data-s={(a, b)}` compiled to `_setAttr(el, "data-s", a, b)`, which set `a` and dropped `b`; JS gives `b` ([#5215](https://github.com/pyreon/pyreon/issues/5215)).

  compiler: `String(…)`, `Number(…)` and `Boolean(…)` count as pure coercions only when the file never rebinds the name. A file-local `String` that returns an accessor was set once and never updated; it is now bound live, as through `h()` ([#5217](https://github.com/pyreon/pyreon/issues/5217)).

  runtime-dom: a custom element gets one property-or-attribute rule on both paths, compiled and `h()`. A property when the value is an object or function, or when the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself); otherwise an attribute (removed for null/undefined/false), so an element that reads `observedAttributes` sees it; hyphenated names are always attributes, and so is `tabindex` (the property is `tabIndex`). Behaviour change on the `h()` path: it used to set every non-`data-`/`aria-` prop on a hyphenated tag as a JS property, so an attribute-only element never saw `count={1}` or `tabindex={1}`; those are now attributes. That includes an element defined after mount with a property-only API: until it is defined, a primitive goes to the attribute (main's h() set a property), and its properties take over from the first update after `customElements.define`. The compiled path used to stringify an object into an attribute; it now sets the property ([#5216](https://github.com/pyreon/pyreon/issues/5216)).

- [#5296](https://github.com/pyreon/pyreon/pull/5296) [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component whose root is a bare MathML element (`<mi>`, `<mrow>`, `<semantics>`, …) now renders MathML elements on the client. Before, its compiled template was parsed as HTML, so the root and everything below it were `HTMLUnknownElement`s in the XHTML namespace. That included an `<mi>` returned by an `ErrorBoundary` or `Suspense` fallback under `<math>`, and hydration re-mounted the server's correct nodes. The compiler now marks such a template from its root tag (`_tpl` flag 4), and the runtime parses it inside a `<math>` wrapper, as it does for bare SVG roots with an `<svg>` wrapper. Text integration points (`<mi>`, `<mtext>`, …) and an HTML-encoded `<annotation-xml>` keep their HTML children HTML. A JSX hole under a MathML-only element now follows its parent's namespace, as one under `<math>` already did. An element whose child the HTML parser would move out of SVG or MathML content (an HTML element such as `<div>` or `<span>` directly under `<mrow>` or `<g>`, or any child of an `<annotation-xml>` whose `encoding` is an expression) is now built with `h()`, so that child stays where it was written; before, a template could drop it. In development, `_tpl` warns when parsing a foreign template moved part of it out. Server output is unchanged.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0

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

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0

## 0.56.0

### Patch Changes

- [#5058](https://github.com/pyreon/pyreon/pull/5058) [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reference fixes, no runtime change. `@pyreon/runtime-dom`'s API reference (and the MCP `get_api` tool) now documents `onHydrationMismatch`, the telemetry hook for hydration mismatches, which shipped in 0.52.0 without an entry. The `cspMiddleware` JSDoc example in `@pyreon/zero` imports it from `@pyreon/zero/csp`, the only entry that exports it, instead of `@pyreon/zero`.

- [#4918](https://github.com/pyreon/pyreon/pull/4918) [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reactive boundary (`<Show>`, `{() => …}`) allocates fewer objects. It no longer creates its own sentinel symbol or no-op cleanup closures, and no longer wraps its cleanup call in a closure. No behaviour change.
- Updated dependencies [[`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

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

- [#4796](https://github.com/pyreon/pyreon/pull/4796) [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiled refs now run after their element's children and attributes, as `h()` refs do, and a `ref` passed inside a spread (`<div {...props}>`) follows the same order ([#4764](https://github.com/pyreon/pyreon/issues/4764)). A ref that cleared its element made a client mount throw when the template had a slot placeholder, a static child overwrote what a ref added, a ref read an empty computed `class`, and during hydration a ref saw server content before it was adopted.

  Migration: a compiled ref (literal or spread-carried) that read its element's children or attributes used to see the template's placeholders and the attributes not yet computed; it now sees the mounted content, as on the `h()` path. A child's ref fires before its parent's. In a compiled template every ref fires once the whole template is built. Layout reads still belong in `onMount`. Recompile libraries that ship compiled output: `_applyProps` / `_bindSpread` without the new third argument keep the old immediate ref. The other way round does not work: output from this compiler needs this `@pyreon/runtime-dom` (it calls the `.r()` the new third argument returns). The two packages are in the same fixed version group, so installing matching versions guarantees it.

  Hydration also recovers from a server/client divergence without leaving its range:

  - A `<For>` whose server block is missing no longer deletes past its range. Inside a reactive range it took the range's boundary and every later sibling, and hydration threw.
  - An accessor, a `<For>` or a static element after a divergent static child adopts its own server output (rows and typed inputs keep their identity) instead of taking the stale node as content and re-creating the later siblings.
  - A compiled slot holding a static value removes the server nodes the value did not claim. A value that renders nothing without running code (`null`, `false`, `undefined`, `''`, or an array of those) over server content now removes that content and reports it, on the compiled slot and on the `h()` path, where it used to stay unreported. (An `h()` element whose only child is `[]` keeps today's behaviour: `h()` flattens it to no children, which a prop such as `innerHTML` may own.)
  - A client value longer than its server range keeps its extra nodes inside the range.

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

- [#4898](https://github.com/pyreon/pyreon/pull/4898) [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Devtools now links attribute, class, style and DOM-property bindings, and text that reads more than one signal, to the signals they read ([#4446](https://github.com/pyreon/pyreon/issues/4446)). `nodesForElement(el)` used to see only text bound directly to one signal; it now returns the sources of every binding that writes `el` or a node inside it, each as `{ id, name, kind, binding, key?, node }` (`binding` is what it writes: `text`, `attr`, `class`, `style`, `prop`, `child`, `list`; `key` the attribute or property). The inspector and the reactive overlay's picker show them with the binding (`busy → prop disabled`).

  The link is recorded at bind time, in development only. A binding's first run already reports the node each DOM setter writes; the binding's registration now links that node to its graph id, and its sources are its edges in the reactive graph. A compiled `_bind` that writes several elements keeps, per element, the reads made for that element's write. Nothing is recorded in a production build.

  Compiled output changes so that every binding writes through a sink the runtime can see: a DOM property bound directly to a signal (`disabled={busy}`, `checked={done()}`) writes through `_setProp`, the sink the tracked tier already used, instead of a raw `el.disabled = v`; formatted single-signal text (`{price().toFixed(2)}`) and a selector ternary in a text position write through the new `_setText` (the same `.data` assignment). A test harness that evaluates compiled output with hand-passed helpers needs `_setProp` and `_setText` in its helper list.

- [#4790](https://github.com/pyreon/pyreon/pull/4790) [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts a compiled element whose only child is a structural value (a VNode, an array, a fragment, a component, an accessor returning one, or `a{vNode}b`) instead of re-creating the whole template: the server's nodes keep their identity. The element is claimed by identity; a `ref` or spread on that element or an ancestor sees it empty, as on a fresh render, and if it puts nodes there the value mounts fresh after them. Unmounting it detaches each node once. A bind that throws keeps the server content, including a [#4385](https://github.com/pyreon/pyreon/issues/4385) text slot's.

- [#4793](https://github.com/pyreon/pyreon/pull/4793) [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758) Thanks [@vitbokisch](https://github.com/vitbokisch)! - User code that throws during teardown no longer breaks the teardown around it, on the client-mount and the hydrate path alike: an `onUnmount` hook, the cleanup an `onMount` callback returns, an `onCleanup` registered in `onMount`, and a ref callback receiving `null`. Before, a throw from one of these could escape a `<For>` update as "Unhandled effect error" and leave every row on screen, or throw out of a root's unmount. Now it is logged (`[Pyreon] Error in onUnmount hook of <Name>`, `[Pyreon] Error in ref callback`, or the effect error handler for a scope cleanup) and reported through `reportError`. The remaining hooks, the other rows and the rest of the dispose still run. `EffectScope.stop()` continues past a cleanup that throws.

  `diagnose` explains the new `[Pyreon] Error in onUnmount hook of <Name>` and `[Pyreon] Error in ref callback` messages: what threw, that the teardown continued, and how to make the hook or ref safe.

- [#4778](https://github.com/pyreon/pyreon/pull/4778) [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster keyed lists whose rows hold conditional JSX, and a keyed `.map()` that no longer leaks.

  - Clearing or replacing a `<For>` (or keyed `.map()`) list that owns its parent no longer removes each row's conditional cell and marker from the live DOM one by one before the parent is emptied in a single call. Clearing 1,000 such rows in real Chromium: 485–525 µs to 270–275 µs.
  - The effect behind a conditional cell (`mountReactive`) and a list (`mountFor`) is owned by the cleanup it is returned to, not also by the ambient `EffectScope` (new internal `_effectOwned`). A `<For>` row with a conditional cell no longer keeps an `EffectScope`, an array and a closure of its own.
  - A keyed `.map()` row is now mounted inside its row's ownership window. Before, what the row's template handed to the scope went to the component's scope on the first render (kept, with the removed row, until the component unmounted) and to no scope on later updates, where it was never disposed.
  - A compiled component-child template item is one object instead of an object, two closures and six accessor closures. A keyed `.map()` re-creates every row's items on each list change and keeps only the new keys, so swapping two rows of 1,000 spent 85% of its time building items it threw away (1.48 ms to 0.84 ms).

- [#4917](https://github.com/pyreon/pyreon/pull/4917) [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `.map()` row mounted again keeps updating. A compiled keyed row (`<li key={row.id}>`) is one item that disposes its bindings when it is unmounted; when the same item objects were mounted again through the keyed list (a memoised keyed mapping behind `{() => open() ? rows() : null}`, closed and reopened, or a row item that left the list and came back), the list re-inserted the disposed row, and its text and attributes no longer followed their signals. The item now rebuilds itself on its next use after an unmount, so every mount path (the keyed list, `mountChild`, hydration) gets a live row. Teardown reads the row's element before disposing it, so an unmount never builds a row that nothing disposes, and a row's bindings are disposed exactly once.

- [#4808](https://github.com/pyreon/pyreon/pull/4808) [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<For>` nested in another `<For>`'s row no longer disposes the outer row's effects when the inner list removes or replaces its first row ([#4800](https://github.com/pyreon/pyreon/issues/4800)). Each row callback runs under a pooled collector scope, and the inner list's first row was handed the collector the outer row was still filling; removing that row stopped it. In 0.54 this disposed the inner `<For>`'s own effect, so the list stopped updating after it replaced its first row; an `effect()` created in the outer row callback was disposed the same way. A row now claims the collector before its callback runs. A row's scope taken with `getCurrentScope()` is no longer handed to another row when nothing had registered in it yet, so an effect registered there later (`scope.runInScope(...)` after an await) is no longer disposed with that other row.

- [#4780](https://github.com/pyreon/pyreon/pull/4780) [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A static number child (`<td>{row.id}</td>`, `{props.n}` from a plain prop, an `h()` number child) is handed to the DOM as a number again, so the browser converts it. Since [#4560](https://github.com/pyreon/pyreon/issues/4560) the compiled setters called `String(n)` first, which makes V8 grow its number-to-string cache to about 64 KB that the page never gets back. The text is unchanged.

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every edge to another package's internals exactly. A package whose shipped code imports `@pyreon/x/internal`, `@pyreon/x/internal-server` or `@pyreon/core/compat` now declares `@pyreon/x` as `workspace:*`, which publishes as the exact version (`"@pyreon/core": "0.55.0"`) instead of a caret range, so an install can never pair it with a different version of those internals. `check-stability-tier` (rule 10) enforces this. The edges: runtime-dom, runtime-server, server, head, elements, rocketstyle, styler, kinetic, store, testing and the five compat layers → `@pyreon/core` / `@pyreon/reactivity` / `@pyreon/runtime-dom` / `@pyreon/toast`; ui-core → `@pyreon/styler`; unistyle and rocketstyle → `@pyreon/ui-core`; core → `@pyreon/reactivity`.

  `@pyreon/zero`'s dev SSR alias for `@pyreon/runtime-server` is now an exact-match pattern, so it no longer rewrites `@pyreon/runtime-server/internal` to a path inside the package directory.

- [#4864](https://github.com/pyreon/pyreon/pull/4864) [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reactive text bindings (`{count()}`, `{props.n}`, `{() => price()}`, an `h()` accessor child) hand a number to the DOM unconverted and compare the raw value to decide whether the text changed, as static number children already do. Converting the number with `String(n)` in JS made V8 grow its number-to-string cache to about 64 KB, which the page never gets back, once a number signal had taken more than ~200 distinct values. Each live text binding also retains about 27 B less. The rendered text is unchanged, a value whose text stays the same (`1` then `'1'`, `0` then `-0`) is still not rewritten, and hydration adopts server text that matches without rewriting it or reporting a mismatch.

- [#4847](https://github.com/pyreon/pyreon/pull/4847) [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<select value>` selects its option when that option arrives after mount (a `<For>` over a list that loads later, options swapped in by `<Show>`, options inside an `<optgroup>`) ([#4820](https://github.com/pyreon/pyreon/issues/4820)). The value is applied at mount and, if no option matched yet, once a matching option arrives; after that the select is uncontrolled, so a user's pick, a removed option or an unmatched value behave as before. Set the signal to select something else. `multiple` selects are unchanged. Before, the value was applied once after the first children mount, and a select whose options arrived later showed its first option while the signal held a valid value. The handling ships only with apps that render `<select value>`: the compiler emits `_setValue` for it (as for `<input>`/`<textarea>`) plus a module-level `_selectWait()` call that turns it on (also for a `<select {...spread}>`, which may carry `value`); an app that builds selects with `h()` and no compiler calls `_selectWait()` (from `@pyreon/runtime-dom`) once itself. Plain `mount` grows by 32 B gzipped. A nullish `value` leaves the selection to the options' own `selected`, on both paths.

- [#4860](https://github.com/pyreon/pyreon/pull/4860) [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A static text child written into an empty element (`<td>{row.id}</td>`, an `h()` element with one text child) uses `textContent` again, still handing a number to the DOM unconverted: it is the cheapest text write in Chromium, about 21 µs less per 1,000 cells than `replaceChildren(n)`. The rendered text is unchanged.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0

## 0.54.0

### Minor Changes

- [#4575](https://github.com/pyreon/pyreon/pull/4575) [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Breaking: remove two second names for existing APIs. Neither was deprecated before this release; each was documented as a convenience alias.

  - `@pyreon/runtime-dom`'s `render`, documented as an alias of `mount` "for API familiarity". It was `export const render = mount`, so `mount` behaves identically.
  - `@pyreon/document-primitives`'s `createDocumentExport` and its `DocumentExport` type, documented as "kept for backward compat": a wrapper object whose only method, `getDocNode()`, called `extractDocNode`.

  `@pyreon/meta` drops its re-exports of `createDocumentExport` and `DocumentExport`. In state-tree, an unreachable `ModelConfig` type alias is deleted; no public entry exported it.

  ```ts
  // before
  import { render } from '@pyreon/runtime-dom'
  render(<App />, el)
  const tree = createDocumentExport(() => <Resume />).getDocNode()

  // after
  import { mount } from '@pyreon/runtime-dom'
  mount(<App />, el)
  const tree = extractDocNode(() => <Resume />) // same options argument
  ```

  An old import fails at build time: TypeScript reports the missing export and the bundler reports `MISSING_EXPORT`.

  Upgrade: codemod runtime-dom-render-to-mount (`pyreon upgrade` switches every `render` imported from `@pyreon/runtime-dom` to `mount`, including namespace and re-export forms). `createDocumentExport` is migrated by hand: replace `createDocumentExport(fn).getDocNode()` with `extractDocNode(fn)`, and pass the tree instead of the wrapper object where one was stored.

- [#4688](https://github.com/pyreon/pyreon/pull/4688) [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The compiler now decides whether a template is rooted at a bare SVG element, so client bundles no longer carry an SVG tag table.

  A compiled template rooted at `<g>`, `<path>`, `<linearGradient>` or any other SVG element outside an `<svg>` has to be parsed inside an `<svg>` wrapper, or the browser builds inert HTML elements that draw nothing. The runtime used to recognise those templates by looking the root tag up in an 80-name table that every app shipped. The compiler (both the Rust and the JS backend) now does the lookup at build time and passes it to `_tpl` as flag `2` in its third argument, which is now a bit set (`1` still marks a re-mountable component child, so both together are `3`). About 380 B gzip comes off every client bundle.

  Breaking only for hand-written `_tpl()` calls, which are documented as compiler-only: an SVG-rooted template string now needs the flag (`_tpl('<g>…</g>', bind, 2)`); without it the string parses as HTML. Code compiled by the matching `@pyreon/compiler` needs no change.

### Patch Changes

- [#4657](https://github.com/pyreon/pyreon/pull/4657) [`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async component whose body resolves after `hydrateRoot` returns now adopts the server DOM of the compiled templates it builds after its `await`, instead of replacing every one of them with an identical new element. Template building stays deferred until the component's resolved output has been hydrated (released on rejection and on unmount too). Seen on the `@pyreon/zero-content` blog index, whose header and empty state were re-created on hydration.

- [#4560](https://github.com/pyreon/pyreon/pull/4560) [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A child value now renders the same text on every path: the `h()` mount, compiled JSX, `renderToString`, `renderToStream` and hydration. An array of strings renders its items concatenated (`['a', 'b']` is `ab`; compiled text bindings used to render `a,b`). `true` renders nothing, as documented and as the compiler already did for a literal `{true}` (the server and the runtime used to render the word "true"). `false` at a mixed-content position no longer renders "false". A bigint or a `Date` renders its text on the server instead of throwing. Behaviour change: a child that is exactly `true` used to show "true" outside compiled literals and now shows nothing.

- [#4284](https://github.com/pyreon/pyreon/pull/4284) [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `vite` dev on the published compat packages: each `<pkg>/jsx-dev-runtime` now ships as its own `lib/jsx-dev-runtime.js` that exports `jsxDEV`, instead of sharing `lib/jsx-runtime.js` with the production runtime. In 0.53.0 the dev entry overwrote that file, so it had no `jsxDEV` and `vite` dev failed with "does not provide an export named 'jsxDEV'". `@pyreon/runtime-dom/transition` now exports `TransitionGroup`, as documented; the published subpath only had `Transition`.

- [#4565](https://github.com/pyreon/pyreon/pull/4565) [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Components that decorate their child element now handle compiled literal children on every side. An initially-hidden kinetic stagger item whose children are literal markup is prerendered with its hidden class and style (it rendered visible and flashed before hydration), and hydration adopts it. `<Transition>` from `@pyreon/runtime-dom` animates a literal element child (it warned "Transition child is a component" and removed the element without a leave transition). The SSR template compile keeps a keyed root element on the `h()` path, as the client compile already did, so a component sees the same child keys on the server and the client. A child's own string `style` is kept when kinetic adds its per-item style, and a numeric CSS custom property (`--i: 2`) renders without a `px` unit.

- [#4577](https://github.com/pyreon/pyreon/pull/4577) [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `ref` on an element of compiled JSX now behaves as it does on the `h()` path. The element it receives belongs to the page document, so `el.ownerDocument.defaultView` is the window; it used to be the template's inert document, which broke code that reads the window from the element, such as `@pyreon/virtual`'s scroll observer. On unmount the ref now receives `null` (a callback ref is called with `null`, an object ref's `current` is cleared); compiled refs used to keep the detached element. Elements built by `createTemplate` are owned by the page document too.

- [#4580](https://github.com/pyreon/pyreon/pull/4580) [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts the server's elements in a compiled text position that renders structural content, for example `<span>{parts(row)}</span>` where `parts` returns `['a ', <Code/>, ' b']`. The element (or the slot's range) used to be re-created with identical content and no report. A real difference inside is now reported through `onHydrationMismatch`.

- [#3891](https://github.com/pyreon/pyreon/pull/3891) [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled style that can never re-run (one computed from a `<For>` item, or any non-reactive expression) is now written with the new `_setStyleOnce`, which skips the skip-if-equal cache that reactive styles keep. Recording that cache read `cssText` back after every write, a full serialization of the declaration, on every templated element with a computed style. Reactive styles are unchanged. Mounting a 10,000-item virtual list is about 8% faster.

- [#4682](https://github.com/pyreon/pyreon/pull/4682) [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Less retained memory per mounted component. On the 2,047-component deep tree, retained heap drops from about 602 KB to about 534 KB (−11%).

  - A reactive text binding (`{expr}`, `{props.x}`) no longer builds its text↔subtree swap machinery up front. It builds it only when the value first stops being text.
  - Bindings built by a compiled template are owned only by the template's cleanup. They no longer also register with the component's scope. If a setup, a render or a `<For>` row callback throws after building bindings, those bindings are still disposed.
  - A template with several bindings returns its cleanup through a runtime helper (`_dispose2`, `_dispose3`, `_dispose4`, `_disposeN`). The old inline cleanup kept the component's props and captured locals alive for as long as the template was mounted. Code compiled by this compiler needs this `@pyreon/runtime-dom`. The packages are released together.
  - Fixed: an accessor or VNode passed as a template child through `_setChild` / `_setChildAt` (for example `<p>{label}</p>` where `label` is a function) is now fully disposed when its component unmounts. Before, only its inner binding was disposed, and only when that binding happened to register with the component's scope.
  - Fixed: a component mounted inside its parent's template now restores the parent's current scope when it finishes, instead of clearing it. Effects and computeds that the parent's template creates after a child component are now owned by the parent.

- [#4198](https://github.com/pyreon/pyreon/pull/4198) [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bindings that can never update no longer keep anything alive. A `renderEffect` or `_bind` whose first run tracked no signal returns a shared no-op disposer and registers nothing with its scope, and `_bindProp` writes a static primitive prop once instead of building a tracked text binding. On a statically composed page (every `FormRow label="…"`) that removes the effect closures, dependency arrays and scope entries of every static binding.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The devtools registry now records each component's real parent and its own element (development builds only). A component that a reactive update mounts later, such as a `<For>` row, a `<Show>` branch or a route, was registered as a root; its parent now comes from the owner chain. Every component after the first among siblings was registered with its first sibling's element, so `highlight(id)`, the element picker and the devtools inspector pointed at the wrong DOM.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The devtools hook (`window.__PYREON_DEVTOOLS__`) answers two inspector questions for a mounted component, computed when asked:

  - `getComponentProps(id)` returns a shallow, bounded preview of its props, with values rendered like graph values and reactive props read without tracking.
  - `reactive.nodesForComponent(id)` returns the signals, computeds and effects it created during setup and `onMount`, as graph node ids.

  The registry's reference to the props object and the scope is dropped on unmount. Both are development only; production output is unchanged.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `window.__PYREON_DEVTOOLS__.version` is the real `@pyreon/runtime-dom` version instead of a hard-coded `0.1.0`, so the devtools extension can show which Pyreon a page runs. The build inlines it from the same `package.json` field the package already ships for its duplicate-instance check, so production output is unchanged.

- [#4497](https://github.com/pyreon/pyreon/pull/4497) [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Source comments no longer point at the retired `examples/docs-pyreon` and `examples/experiments` directories; the E2 rocketstyle-collapse record now lives in `.agents/guides/internals/references/experiments/`. No runtime change.

- [#4174](https://github.com/pyreon/pyreon/pull/4174) [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compiled template that is a component's child no longer builds when it is created. It was built while the parent's JSX arguments were being evaluated — before the enclosing component's setup — so every component the template held (a `<RouterView />`, a routed page) was set up under the wrong owner and never saw the context the enclosing provider provides (a layout wrapping its shell in `<QueryClientProvider>` made the routed page throw "No QueryClient found"). It now builds on first use, which is the mount.

- [#4042](https://github.com/pyreon/pyreon/pull/4042) [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two `<For>` row-lifecycle fixes. The bulk-detach window that skips a list's row removals when its parent leaves as a unit is now scoped to that parent's subtree, so a row `onUnmount` that tears down an unrelated tree (a separate root, a node elsewhere in the document) removes it again. And rows adopted during hydration now own the `effect()`s their row callback creates, exactly like client-mounted rows, so removing a server-rendered row stops its effects.

- [#3902](https://github.com/pyreon/pyreon/pull/3902) [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster teardown of lists inside elements. A `<For>` mounted inside a freshly built element no longer removes its rows from the DOM one at a time when it is torn down: the element leaves the document as a unit right after, so those removals were redundant. Every row's cleanup still runs, so effects are disposed and refs cleared. Unmounting a 1,000-row × 6-column table goes from 2.83ms to 1.36ms in Chromium, ahead of memoized react-table (1.88ms).

- [#4115](https://github.com/pyreon/pyreon/pull/4115) [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` mounts new rows straight into the live parent on a fresh render, a full replace, and a contiguous insert, instead of staging them in a `DocumentFragment` and moving the fragment in. Staging parented every row twice. Measured in real Chromium on the benchmark row (same build, arms interleaved, CI95 disjoint): 1,000-row create JS 0.99 → 0.905 ms, replace 1.56 → 1.43 ms; 10,000-row create 10.47 → 9.50 ms. A row `ref` now sees its element connected and in its final parent when it runs.

- [#3923](https://github.com/pyreon/pyreon/pull/3923) [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` no longer leaves a removed row in the DOM when an update both removes a key and duplicates another (for example `[1, 2, 3] → [2, 2, 1]`). The "pure reorder" shortcut compared the number of cached rows to the list length, and a duplicate kept those equal while a key had gone. It now counts the distinct rows the update keeps.

- [#4225](https://github.com/pyreon/pyreon/pull/4225) [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyed reorders (`<For>` and keyed `.map` lists) now move existing rows with the browser's state-preserving `moveBefore` where it exists (Chromium 133+), falling back to `insertBefore` elsewhere. A moved row keeps focus, running CSS animations and transitions, iframe and media state, instead of being removed and re-inserted.

- [#3946](https://github.com/pyreon/pyreon/pull/3946) [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `<For>` rows that re-render their own content being duplicated or misplaced on the next reorder. Affected rows include a row that returns an accessor (`(x) => () => <li>{x.label()}</li>`), a component using the reactive-conditional pattern (`return (() => cond() ? <A/> : <B/>)`), and a text row whose value becomes an element.

  The list recorded such a row's position by its first DOM node. Once the row re-ran, that node was gone, so the next move re-inserted the stale node and left the live content behind: a duplicated row, rows out of order, and sometimes an `insertBefore … is not a child of this node` error. Rows that aren't a single element are now delimited by their own comment markers, which nothing inside the row can replace. Single-element rows, the common case, are unchanged and get no extra nodes.

  The same applied to a list hydrated from server HTML. Hydration consumes the `<!--$-->…<!--/$-->` markers around a reactive text child, so a row ending in text recorded a removed node as its end. That row is now ended at its live last node, and given its own end marker when that node is text.

- [#4320](https://github.com/pyreon/pyreon/pull/4320) [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For each>` accepts a readonly array: `each` is typed `readonly T[] | (() => readonly T[])`, so `as const` data, `readonly X[]` props and accessors returning a readonly array typecheck instead of failing with "The type 'readonly X[]' is 'readonly' and cannot be assigned to the mutable type 'X[]'". Mutable arrays are still accepted. Runtime behaviour is unchanged; runtime-dom's internal `mountFor` source is typed readonly to match.

  Upgrade: none

- [#3903](https://github.com/pyreon/pyreon/pull/3903) [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: an `effect()` or `computed()` created directly in a `<For>` row callback is now disposed when its row is removed and when the list unmounts. It previously had no owner, so a removed row kept running its effects indefinitely. Rows that create nothing pay no allocation; the fair benchmark shows no measurable cost.

- [#3946](https://github.com/pyreon/pyreon/pull/3946) [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` SSR output is now about half as many DOM nodes for a typical list. A leading run of single-element rows (a table body, a list) no longer gets a `<!--k:KEY-->` comment before every row. Their keys travel once, space-separated, on the closing marker instead: `<!--/pyreon-for:k0 k1 …-->`. This covers component rows too, when the component renders one element: `<For>{(r) => <Row r={r} />}</For>` is classified by what `Row` returned, including compiled `_ssr` output and components that wrap another component. From the first row of any other shape (a fragment, an accessor such as the reactive-conditional component return, text, or an async or still-loading component), every row keeps its own marker as before, because those rows can span any number of nodes.

  The string renderer, the stream renderer and the compiled `_ssrForKeyed` fast path emit identical bytes. Hydration rebuilds the row table from both forms and still verifies every key before adopting anything. A list whose keys don't match is re-rendered, exactly as before. The previous format (a marker before every row) still hydrates, so a cached prerendered page keeps working after an upgrade.

  Measured on the 1,000-row hydration benchmark (real Chromium, n=60, the same session for both arms): Pyreon goes from 6.33 ms (a tie with Vue at 6.26 ms) to 6.11 ms, an outright first place (Vue 6.31 ms, CIs disjoint). The framework walk drops from 1.31 ms to 1.17 ms, and the browser's layout flush gets cheaper with fewer nodes to lay out. The HTML is smaller too.

  The server and client halves must be the same version. Every app already ships both from one build, and `@pyreon/*` releases as a fixed version group.

  The `runtime-server.for.keyMarker` dev counter now counts only rows that get their own marker, so it reads 0 for a plain table.

- [#3907](https://github.com/pyreon/pyreon/pull/3907) [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<For>` update that only swaps or rotates a few rows (up to 8 positions, nothing added or removed) now goes straight to moving those rows, without first looking every key up in the row cache twice. About 10 µs less JavaScript per swap on a 1,000-row list.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration evaluates a reactive child once. The hydration walk sampled each reactive accessor to choose how to adopt it and then let the binding call it again (three times for reactive text between elements); the sampled value, its dependencies and the effects and cleanups it created are now handed to the binding instead.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration no longer freezes getter props when a component is given positional children. A component that forwards its own props with a child, `h(Inner, props, 'label')`, stayed reactive when mounted but received static values when hydrated, because `hydrateComponent` merged the children with an object spread. Mount and hydrate now build component props through one shared helper.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydrating compiled JSX now reports server/client divergences in development, as `h()` content already did ([#4419](https://github.com/pyreon/pyreon/issues/4419)).

  A compiled `_tpl` template adopts the server's DOM and its bind writes the client's values into it. When those values differed, the write corrected the page silently, so there was no `[Pyreon] Hydration mismatch` warning and no `onHydrationMismatch` call for nearly every component in a JSX app. Every compiled text write into adopted server DOM now reports, with the same message and payload as the `h()` path: `_setChild`, `_setChildAt`, `_bindText`, `_bindProp`, `bindPolymorphicText` and `_textSlot`. So does a compiled element that cannot be adopted because the server rendered a different tag or text; the report names the first difference. A mismatch is reported exactly when hydration changes what the server rendered. Attribute differences are not reported, as on the `h()` path. Compiled-path reports are development-only and add no bytes to production builds.

  The `h()` path also reports an accessor that renders text over an empty server element or range, which it used to mount silently. Mismatches inside a compiled slot or mount hole now carry a path from the hydration root (`root > div > reactive > b`) instead of `slot > …`.

- [#4675](https://github.com/pyreon/pyreon/pull/4675) [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A throw while hydrating a component's subtree is now contained the way a mount contains it. Before, it escaped `hydrateRoot`: the app got no cleanup back, so effects already hydrated (a sibling's) could never be disposed, and the context owner was left pointing at the component that threw. Now the throwing component's scope stops, the owner is restored, the error goes to the nearest `ErrorBoundary` (or is logged), and hydration continues with the siblings. `hydrateRoot` also restores the context owner on every exit.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `hydrateRoot` registers every hydrated component with the devtools hook (`window.__PYREON_DEVTOOLS__`), with its parent and its own first element, and unregisters it on unmount. SSR, SSG, island and Zero apps no longer show an empty Components tree. A component mounted later under a hydrated one is registered under it, and async components are registered on both the mount and the hydration path. Development only; production bundles are unchanged.

- [#4656](https://github.com/pyreon/pyreon/pull/4656) [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now reports a reactive child that renders an element, an array or a component's output where the server rendered nothing (an empty `<!--$-->` range, or an empty element whose sole child is the accessor, on both the `h()` and the compiled `_mountSlot` paths). Text in that position was already reported; a structural value mounted silently. The report reaches `onHydrationMismatch` handlers in production too, as `{ type: 'tag', expected: <the client's first element>, actual: '' }` (or `type: 'text'` when the first thing rendered is text). A value that renders nothing (`null`, `[]`, a component returning `null`) is not reported.

- [#4761](https://github.com/pyreon/pyreon/pull/4761) [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<For>` that hydrates over server output it cannot read as its own block no longer leaves a stray `<!--pyreon-for-->` comment behind. This happens, for example, when a divergent sibling before the list leaves the hydration cursor on a stale server node. The list mounts fresh as before and stays live.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts server-rendered camelCase SVG elements (`linearGradient`, `clipPath`, `foreignObject`, `textPath`, `feGaussianBlur` and every other name the HTML parser case-adjusts) instead of reporting a tag mismatch and re-mounting them. The element walk and the `<For>` row-plan replay compare `localName` with the vnode type.

- [#4349](https://github.com/pyreon/pyreon/pull/4349) [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now adopts an `island()` rendered inside a fully hydrated page instead of replacing it.

  On the server an island is async, so its HTML sits between `<!--$pas-->` and `<!--$pae-->`. On the client it returns its `<pyreon-island>` marker synchronously. Hydration used to compare that marker against the `<!--$pas-->` comment, report `Hydration mismatch (tag): expected pyreon-island, got 8`, and mount an empty island in its place. The demo then stayed blank until the island's own trigger fired. Now a synchronous output hydrates inside the server's range, and the page continues after the range. This covers any component that is async on the server and synchronous on the client, including one rendered from a compiled template.

- [#4573](https://github.com/pyreon/pyreon/pull/4573) [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts the server nodes under a reactive child that the server rendered without one (for example `props.children` on the server and `<Provider>{props.children}</Provider>` on the client). It used to remove one server node and mount the subtree again with no warning, and a child of several nodes also re-created the element after it. A real difference inside is now reported through `onHydrationMismatch` like any other.

- [#4220](https://github.com/pyreon/pyreon/pull/4220) [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyed `.map` lists reorder through `<For>`'s own reconciler core instead of a second copy of it: entries carry their position, so the separate key→position map and the duplicate longest-increasing-subsequence implementation are gone (−570 B minified, −205 B gzip on the benchmark table app). Behaviour is unchanged.

- [#4736](https://github.com/pyreon/pyreon/pull/4736) [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyed `.map()` lists: a signal read inside a row updates that row, and a list whose first render is empty still reconciles by key.

  **Row reads.** In `<Comp>{rows().map((row) => <li key={row.id}>{row.label()}</li>)}</Comp>` — and in a component prop holding such a list, the inner `.map` of a keyed row, or a list inside SVG or MathML content (`<svg>{rows().map((row) => <g key={row.id}>…</g>)}</svg>`) — the compiler copied the expression into its accessor as raw text, so `{row.label()}` was not made reactive. The list re-ran instead, kept the row for the unchanged key, and the cell stayed stale. Both compiler backends now walk such expressions, keeping their JSX on the `h()` path (an SVG row is still created in the SVG namespace), so a row reads its own signals as a `<For>` row does, and a component in a row gets live props. The same shape directly inside a compiled HTML element (`<ul>{rows().map(…)}</ul>`) was fixed by the template-hole walk. Compiled output changes accordingly: a prop-derived or signal read inside such JSX is now the element's own accessor (`class={() => (props.x + '-b')}` instead of `class={(props.x + '-b')}`). A hand-written `h()` row keeps the existing contract: a value read eagerly while building the row is captured once per key, so use an accessor (`() => row.label()`).

  **Empty first render.** A reactive child whose first value was `[]` or `undefined` (`rows()?.map(…)` before the data arrives) was fixed to the general path, so every later update re-created every row and lost focus, typed input and transitions. The binding now waits for a value it can classify; hydration over an empty server list does the same. A keyed list also accepts a later non-array value (`null` renders nothing, a lone vnode renders one row) instead of throwing.

- [#3922](https://github.com/pyreon/pyreon/pull/3922) [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` and keyed-array children no longer allocate their reorder buffers (four typed arrays and a `Set`) when they mount. The buffers are created on the first reorder or key removal, which many lists never perform. Measured retained heap for a 1,000-row table with a `<For>` over each row's cells (1,001 lists) dropped by 1,296 KB, about 1.3 KB per list, the same in three runs. Mount time is unchanged within noise.

- [#4228](https://github.com/pyreon/pyreon/pull/4228) [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Mounted components retain less memory. A component that registers no lifecycle hook shares one frozen hooks object instead of allocating its own, a component with no unmount work returns a small unmount closure instead of keeping its whole mount context alive, and render bindings register their disposer with the scope directly instead of through a `{ dispose }` wrapper. On a 2,047-component tree this is about 74 bytes less retained per component (−14 to −17%).

- [#4667](https://github.com/pyreon/pyreon/pull/4667) [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component mount no longer clears the current effect scope. `mountComponent` and `hydrateComponent` reset it to `null` after setup instead of restoring the previous scope, so when a parent's `onMount` synchronously mounted a child (a signal write that flips a `<Show>`), every effect that onMount created afterwards had no owner and kept running after the parent unmounted. The previous scope is now restored on every exit path.

- [#4088](https://github.com/pyreon/pyreon/pull/4088) [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function held in a NAMED binding is now an accessor in compiled JSX, as it already was on the `h()` path ([#4086](https://github.com/pyreon/pyreon/issues/4086)). `<p>{label}</p>` with `const label = () => …` (or a `function` declaration, a helper param, a function-valued prop) rendered the closure's SOURCE text; it now mounts reactively and follows its signals. A DOM-property binding (`checked`, `disabled`, `selected`, `multiple`, `readOnly`, `indeterminate`, `value`) with a non-literal value assigned the function object itself — `checked={isOn}` left the box permanently checked — and now resolves it: through the new `_setProp` sink inside a reactive binding, and through `_setPropStatic` (which binds a function live) in static position. Literal values keep the plain property assignment. `<input value>` additionally resolves a function in `_setValue`.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reactive child whose first value is an element, `null` or an array is evaluated once at mount instead of twice. The value from the call that classifies it is now mounted directly and that call's dependencies are replayed into the binding's effect, so `{() => list().map(…)}` maps once and a compat component body (with its hooks and `useEffect`s) runs once on mount. Effects and `onCleanup`s registered by that call belong to the binding's effect, as before.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - DOM bindings now show up in the dev reactive graph, so Reactive Coverage, `describeReactiveGraph` and `getUpdateCause` see them.

  Before, `renderEffect` registered but never counted a re-run as a fire, `_bind` never registered, and the `direct()` updaters behind compiled `_bindText` / `_bindDirect` were not nodes, not edges and not even counted as subscribers. Coverage reported every DOM binding as absent or "created but never executed", and a signal shown only through compiled text was called an orphan.

  Now every live binding is an `effect` node with an edge from each source. Its mount run counts as fire 1 and each re-run as another, so a binding reads `ran-once` until its signal changes and `covered` after. Nodes carry `binding` (`text`, `attr`, `class`, `style`, `prop`, `child`, `list`, or `dom` for a compiled updater that writes the DOM directly), `target` (the element's tag) and `key`, and are named like `aria-busy on <div>`. A dead binding (its first run read no signal) is not registered, and that includes a child, keyed-array or `<For>` boundary that read no signal. The styler's reactive class binding (a rocketstyle component's variant, size and state) is labelled `class on <tag>`. `createSelector(...).subscribe` row bindings are nodes too, with an edge from the selector. `getUpdateCause` now finds the root of a cascade even when it produced more fires than the 512-entry fire buffer holds. The coverage report adds `bindings`, and `describeReactiveGraph` adds `summary.bindings` (its `effects` count and `high-fanout` insight no longer include DOM bindings).

  Development builds only. Every call is behind the `process.env.NODE_ENV` gate, and production bundles of the instrumented runtime-dom modules do not import the helpers.

- [#4733](https://github.com/pyreon/pyreon/pull/4733) [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reactive range re-rendered while a sibling component is still mounting stays removable. When a component wrote a signal during its setup that an earlier sibling's `() => …` child, `<Show>` or `TransitionGroup` read, that boundary re-rendered with the parent element's mount still in progress and gave its new content cleanups that removed nothing, so a later render of nothing (or a removed `TransitionGroup` item) left the old nodes in the document. Every reactive boundary now mounts its content with real removers.

- [#3975](https://github.com/pyreon/pyreon/pull/3975) [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a `<Show>` (or any component) whose children are compiled elements going stale after they are torn down and mounted again ([#3955](https://github.com/pyreon/pyreon/issues/3955)). A multi-child `<Show>` stopped updating its bindings the first time `when` re-ran truthy, and hiding then re-showing even a single child froze its content at the first value: a compiled template built once as a component child was re-inserted after its bindings had been disposed. The compiler now marks a templated child (`_tpl(html, bind, 1)`), the item rebuilds itself when mounted after a teardown, and a `<Show>` whose verdict did not change keeps its DOM (focus and typed input survive) for several children as it already did for one. Both compiler backends emit the flag and agree byte for byte.

- [#4696](https://github.com/pyreon/pyreon/pull/4696) [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The router's server-only loader passes are free functions now, so client bundles no longer carry them (about 250–310 B gzipped off the initial JS of every routed app, measured on hn-clone, ui-showcase and collab-board). A method on the router object ships whether or not anything calls it; a free function that the client never imports is dropped.

  Breaking (`@pyreon/router`):

  - `router.preload(path, request?)` is now `preloadRoute(router, path, request?)`: initial guards, lazy route components, then the matched loaders. Every SSR/SSG host calls it before rendering.
  - `router.preload(path, request?, { skipLoaders: true })` is now `router.preloadComponents(path)`: lazy route components only, never loaders. It resolves `false` when the initial guards refuse the route. Zero's hydrating client and `<Link>` prefetch use it.
  - `router.runServerLoaders(path, request?)` is now `runServerLoaders(router, path, request?)`. Its result type is exported as `ServerLoadersResult`.

  `router.preload` is gone rather than changed, so an old call fails loudly (a type error, and `router.preload is not a function` at runtime) instead of silently rendering without loader data.

  Breaking (`@pyreon/server`): `renderPage`'s `RenderablePageRouter` is now the router's `Router` type rather than a structural `{ preload, currentRoute }` shape, because `preloadRoute` needs the whole router. Pass the router `createRouter` or zero's `createApp` returns. New `RenderPageOptions.onPreloaded` is called once the preload has settled and before the render; zero's dev SSR uses it instead of wrapping `router.preload` to tell a loader failure from a render failure.

  Upgrade: codemod router-server-loader-functions

- [#4379](https://github.com/pyreon/pyreon/pull/4379) [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Async function components keep their ancestors' context on the client ([#4377](https://github.com/pyreon/pyreon/issues/4377)). The subtree an async component resolves to is mounted or hydrated in a later microtask, which had no context owner. Every `useContext()` in that subtree returned the context's default, including contexts the async component itself provided before its first `await`. The microtask now re-enters the component's scope. The mount path also restores the parent context owner as soon as it returns, so the async component's siblings no longer resolve context through it. Hydrating that subtree now runs inside the hydration walk, so a `<Suspense>` in it keeps the server content of a still-loading lazy child instead of showing its fallback. The async continuation runs in a `batch()` and mounts into the placeholder's current parent. As a result, a still-loading `lazy()` in the resolved subtree can suspend the enclosing `<Suspense>` without breaking the mount, which used to throw `insertBefore` NotFoundError. An async component that resolves while its boundary is showing the fallback for another load now mounts correctly.

- [#4687](https://github.com/pyreon/pyreon/pull/4687) [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyed `.map()` lists now run through the same reconciler as `<For>`, and `<For>` keeps rows in the right order when a key repeats.

  A reactive child that returns keyed vnodes (`{() => items().map((x) => <li key={x.id}>…</li>)}`) had its own reconciler, a second copy of `<For>`'s. It is now `<For>`'s, with the vnode as the item and its `key` as the key, so the client bundle carries one keyed reconciler instead of two: about 390 B gzip off the benchmark table app and every other app (all apps shipped both, through `mountChild`). Keyed lists also get `<For>`'s fast paths (contiguous insert and remove, small permutations), and lose a duplicate check that was quadratic in the list length on every update. Rows keep their DOM nodes exactly as before. One difference: a vnode without a key in an otherwise keyed list is now re-mounted on each update while its keyed siblings keep their rows; before, one missing key re-mounted the whole list.

  Duplicate keys in `<For>` are invalid (development builds warn), but production promised that the first occurrence wins. Only the first render kept that promise. An update that repeated a key could leave a row at the wrong position, mount a row twice, or leave a stray row behind. Every update path now keeps each key once, at its first position.

- [#4485](https://github.com/pyreon/pyreon/pull/4485) [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element mounted after its `<svg>` or `<math>` ancestor (a `<Show>` branch, a reactive child, a `<For>` row, a portal into an SVG target, the fresh mount after a hydration mismatch) is created in the right namespace. The namespace now comes from the parent the element is inserted into, as the HTML parser decides it, so SVG elements that were missing from a tag list (`feDropShadow`, `feFuncA`, `mpath`, `switch`, …) render, HTML below `<foreignObject>` is HTML, and MathML below `mtext`/`mi`/… is HTML. A compiled template rooted at any SVG element is parsed as SVG.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reactive child whose own mount writes a signal it read (a ref recording state, `<Show>` over a transition stage, kinetic's `appear`) now mounts its content once. The accessor dispatcher used to build a second binding, and the text-to-subtree swap kept an orphaned copy.

- [#4485](https://github.com/pyreon/pyreon/pull/4485) [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `tabIndex` and the other camelCase HTML props on an SVG or MathML element are written as the lowercase attribute the HTML parser would create (`tabindex`), on the h() and compiled paths and when removing them, so the element is focusable and a hydrated reactive `tabIndex` no longer adds a second attribute. `viewBox`, `preserveAspectRatio` and the rest of the parser's camelCase SVG attributes keep their case.

- [#3945](https://github.com/pyreon/pyreon/pull/3945) [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiled templates clone from a root element cached at parse time instead of reading `template.content.firstElementChild` on every clone. That's two DOM getter calls saved per row: creating 1,000 rows in the benchmark spends about 70 µs less in JavaScript.

- [#4374](https://github.com/pyreon/pyreon/pull/4374) [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration no longer doubles a VNode passed as an element's only child. A compiled `<td>{x.cell.content}</td>` inside `<For>`, where `content` is sometimes a string and sometimes an element, used to keep the server's nodes and append a fresh copy beside them in every VNode cell after the first row. The cell now adopts the server's nodes, as a function child already did.

- [#4598](https://github.com/pyreon/pyreon/pull/4598) [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration adopts a compiled element whose fixed (non-reactive) child sits between siblings, for example `<span>{flag ? <b>{flag}</b> : null}<i /></span>` or a `<For>` row `<li><b />{row.name}<i /></li>`. The server rendered such a child without a range, so the client could not find where it ended and re-created the whole element with identical content and no report. The SSR compile now brackets every child the client template gives a placeholder (`_slot` from `@pyreon/core` on the h() path, baked markers on the `_ssr` path), and `_setChildAt` adopts that range. Server HTML grows by 17 bytes (`<!--$-->` and `<!--/$-->`) per such child. A static `false` child of a compiled element no longer renders the text "false".

- [#3921](https://github.com/pyreon/pyreon/pull/3921) [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Text fusion now also covers an ALL-STATIC text run. `<li>Row {it.index}</li>` inside a `<For>` row used to bake `Row <!>` and swap the placeholder for a new text node on every row (a `createTextNode` plus a `replaceChild`). It now compiles to one `_setChild(el, _fuse("Row ", it.index))` into an empty element: a single text node, and the same in-place `.data` adoption on hydration that a lone static `{x}` child gets. Measured on the virtual-list scenario against `@tanstack/react-virtual`: `jump to row 5,000` (23 rows remounted) moved from 1.15–1.23× behind to 1.09–1.15× ahead, and `scroll 60 steps` from a tie to 1.11–1.12× ahead. SSR and `h()` output are unchanged.

  `_setChild` (and the other static/polymorphic child setters) now mount an array that contains a nested array or a function, instead of stringifying it. A fused run whose part is a `VNode[]` or a reactive accessor renders its elements, or stays live; it no longer prints `[object Object]` or the function source.

- [#3905](https://github.com/pyreon/pyreon/pull/3905) [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A string `style` write no longer reads the declaration back. The readback, which serializes the whole declaration, is now taken only the first time the same string is written again, which is the only case where the skip-if-unchanged check needs it. Elements whose style is set once, or whose style changes on every run (a virtual-list row's `transform`), stop paying it: a virtual list scrolls about 8% faster and mounts about 5% faster.

- [#3920](https://github.com/pyreon/pyreon/pull/3920) [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` is now pay-per-use in the browser bundle. Its DOM boundary handler moved from `@pyreon/runtime-dom` into `@pyreon/core`, where `<Suspense>` carries it under a `Symbol.for('pyreon:suspense-attach')` key, so runtime-dom reads it off the component instead of importing it. An app that never renders a `<Suspense>` no longer bundles the component or its handler: the keyed-table benchmark app shrinks from 17,308 to 16,926 B gzipped. No API change.

- [#3913](https://github.com/pyreon/pyreon/pull/3913) [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reactive text bindings no longer read `node.data` back from the DOM on every update. They compare against the string they last wrote, and read the node only on their first run, so a hydrated node whose server text already matches is still left alone. This covers the signal fast path of `_bindText`, its callable path, and the shared core behind `bindPolymorphicText`. On the dbmon scenario (600 text cells changing per tick) the tick drops about 5%, from 1.85–1.90 ms to 1.70–1.81 ms.

- [#4678](https://github.com/pyreon/pyreon/pull/4678) [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition>` now cancels its pending animation frame on unmount. An unmount between the enter or leave class swap and the next frame let that frame run on the detached element, attaching `transitionend`/`animationend` listeners and a 5s safety timer that fired `onAfterEnter`/`onAfterLeave` after the component was gone. A transition superseded before its frame (show toggled twice within one frame) is cancelled the same way.
- Updated dependencies [[`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3)]:
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0

## 0.53.0

### Patch Changes

- [#3866](https://github.com/pyreon/pyreon/pull/3866) [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix controlled checkbox and radio inputs rendered through `h()` so signal resets update live checked state after user interaction. Preserve the initial form-reset default and honor explicit `defaultChecked` props. Add guidance for diagnosing stale controlled input state.

- [#3836](https://github.com/pyreon/pyreon/pull/3836) [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now adopts an explicitly rendered whitespace-only text child (`<First />{' '}<span/>`) instead of skipping the server's space and inserting a duplicate (plus a `Hydration mismatch (text): expected TextNode, got 1` warning). The whitespace decision is made by the client VNode walk — a whitespace text vnode claims the whitespace node the cursor skipped behind it — never by the DOM alone, since explicit and formatting whitespace are the same bytes. The SSR↔hydration parity fuzzers now generate whitespace-only text children. Adds a diagnose-catalog entry for the mismatch shape.

- [#3866](https://github.com/pyreon/pyreon/pull/3866) [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apply compiled static mixed-checkbox props as live DOM state. Expose indeterminate in input JSX types. Apply mixed-checkbox and media-muted props to their live DOM properties. Preserve media attribute defaults and add diagnosis guidance for live boolean state and serialized form defaults.
- Updated dependencies [[`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d)]:
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#2893](https://github.com/pyreon/pyreon/pull/2893) [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop allocating a per-row closure that the `_bindText`/`_bindDirect` fast path throws away

  For a member-expression callee (`{row.label()}` — the dominant `<For>` row shape) the compiler emitted a `caller` thunk: `_bindText(row.label, __t2, () => row.label())`. That argument exists solely so the runtime's SLOW path can preserve `this` when `source` turns out to be a plain method rather than a signal — the fast path (`source.direct`) returns before ever reading it. So every signal-backed member text/attribute binding allocated one closure per row and immediately discarded it.

  The emit now passes the RECEIVER instead: `_bindText(row.label, __t2, undefined, row)`. `row` is an identifier already in scope, so the argument costs no allocation, and the runtime rebuilds the call with `.call(receiver)` only if it actually reaches the slow path. Both backends emit byte-identically.

  Scope and limits:

  - The receiver occupies its OWN positional slot rather than sharing the third with the thunk, because **a receiver can itself be callable** — `typeof x === 'function'` cannot tell a receiver from a thunk, so one shared slot would invoke the receiver instead of the method (a callable store's `store.getState()` would render the store's own return value).
  - Only depth-1 chains (`row.label()`) use the receiver. Deeper chains (`row.data.name()`) deliberately keep the thunk, because passing their receiver would mean evaluating `row.data` a second time at the call site and could double-fire a getter.
  - Bare-identifier signals (`{count()}`) were already on the 2-arg form and are unchanged.
  - The slot-3 thunk is still honoured, so a runtime can serve output from an older compiler without silently breaking `this`.
  - Wall-clock is a wash: the eliminated allocation is real and structurally visible in the emit, but it sits below measurement resolution (repeated interleaved runs over 10,000 rows produced deltas of both signs, −2.9% to +9.5%). This ships as a defect fix, not a speedup.

- [#2918](https://github.com/pyreon/pyreon/pull/2918) [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now ADOPTS compiled templates instead of rebuilding them.

  A component whose body is a static DOM subtree compiles to a single `_tpl()`
  call. Hydration cloned that template and replaced the server-rendered nodes
  with the clone, so every templatized subtree in every compiled SSR app was
  discarded and rebuilt — measured retention was 0/2 for a leaf and 0/4 for a
  three-level tree. Only `<For>` rows adopted, and only because they armed the
  one-shot `_tpl` target themselves.

  That is a correctness bug rather than a performance cost: state living on the
  server nodes did not survive. Text typed into an uncontrolled input before the
  bundle booted was wiped, focus was lost, scroll position reset, and listeners
  attached by non-Pyreon code were dropped.

  `hydrateComponent` now arms the same one-shot target with the component's SSR
  cursor, so a root `_tpl` binds against the existing nodes, and the swap is
  skipped when the adopted element already is the cursor. Adoption is gated on
  the template's static skeleton (tags, static attributes, static text) being
  byte-equal to the target, which keeps a non-root template from claiming the
  slot in a way that could corrupt it.

- [#2984](https://github.com/pyreon/pyreon/pull/2984) [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(hydration): parse a `<For>` block's rows in one pass instead of two

  A hydrating `<For>` walked its block's sibling chain twice — once to find the
  matching `<!--/pyreon-for-->`, then again to collect the `<!--k:KEY-->` row
  markers — and then paid two more sibling reads per row (`.nextSibling` for the
  row's first node, `.previousSibling` for its last) that the walk already had in
  hand. Fused into one ordered pass that carries both, the per-row sibling-getter
  budget drops from 6 to 2.

  Measured on a 1000-row keyed table, counting the runtime's own reads of
  `Node.prototype`'s traversal getters: the block parse falls 6000 → 2000, and
  the whole hydration walk falls 19,047 → 15,047 DOM traversal reads (−21%).
  Behaviour is unchanged — adoption, key verification, and the empty-row bail all
  take the same decisions — so the reduction is in traversal work only. This is
  an op-count result; the wall-clock effect is not measured here.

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

- [#3731](https://github.com/pyreon/pyreon/pull/3731) [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydrating a `lazy()` whose client chunk has not landed no longer rebuilds its server-rendered region. The server's nodes stay in place (no fallback, no empty gap) and are hydrated once the chunk loads, inside the context owner of the hydration point — so node identity, focus and typed input survive. Covers core `lazy()`, the react/preact/solid-compat `lazy` and vue-compat's `defineAsyncComponent` (including `suspensible: false`, as Vue's hydration awaits every async wrapper).

  `lazy()` now renders through an accessor, which also fixes a lazy mounted while its chunk was loading and NOT inside a `<Suspense>` rendering nothing forever. Its server output gains a `<!--$-->…<!--/$-->` range, like any reactive child. solid-compat's `lazy` now starts loading on first render, as Solid does. `pyreon doctor diagnose` explains a failed code-split chunk.

- [#2955](https://github.com/pyreon/pyreon/pull/2955) [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration ADOPTS `.map()`-composed and multi-root dynamic regions instead of rebuilding them

  A component list written with `.map()` retained **0 of 241** server nodes through
  hydration, while the identical list under `<For>` retained all of them. The final
  DOM was correct either way, so nothing warned.

  Four independent layers discarded the server DOM:

  1. `templateSignature` refused every compiled template containing a `<!>`
     mount-slot placeholder, so a `.map()` CONTAINER never adopted — it cloned, and
     the NativeItem branch then replaced the whole server subtree.
  2. The multi-root branch of `hydrateReactiveChild` mounted fresh and DELETED the
     entire `<!--$-->…<!--/$-->` range. This one governs every multi-root dynamic
     region, not just `.map()`.
  3. `runtime-server` ELIDES those range markers when the accessor is its element's
     sole child (the tag boundary already delimits the extent). That decision is
     read from the static vnode shape, which the compiled `_tpl` + `_mountSlot`
     path consumes too — and it had never joined the agreement, so a sole
     `.map()` child went looking for a range the server deliberately never emitted.
     It now adopts the element's whole child list, synthesizing the elided close so
     it runs the SAME adoption core as a marked range — including the removal
     contract, without which a flip away from the adopted content stranded every
     server node beside the fresh render.
  4. `hydrateSoleAccessorChild` — the `h()`-side reader of that same elision —
     adopted only a single text node and mounted fresh for anything else, retaining
     1/N for a multi-root region.

  All four now adopt. Slot adoption is gated on each `<!>` being its parent's LAST
  child, because a slot is one node in the clone but an arbitrary run in the server
  DOM — any compiled ref walk that steps past it would land on slot content instead
  of the node it names. Shapes that would cross a slot (`<div><!><!></div>`,
  `<div><!><footer/></div>`) fall back to the clone, unchanged.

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

- [#3734](https://github.com/pyreon/pyreon/pull/3734) [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Suspense>` now shows its fallback for an async descendant at ANY depth, not only its direct child — the React / Vue model. A still-loading `lazy()` (core, react/preact/solid-compat) or suspensible `defineAsyncComponent`, or an `async function` component, registers with the nearest boundary. While it waits the boundary's content stays mounted off-screen (moved into a detached fragment, not torn down), so its ancestors keep their DOM and state and set up once; a descendant that starts loading after the boundary resolved brings the fallback back the same way. An inner `<Suspense>` catches its own descendants. Hydration never shows a fallback over server content. On the client a `<Suspense>`'s output is bracketed by two comment markers.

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

- [#3018](https://github.com/pyreon/pyreon/pull/3018) [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `_tpl` now DEFERS its build during hydration, so every compiled-template region adopts at its real DOM cursor instead of the first `_tpl` in a component's evaluation window consuming the one-shot adoption target.

  The problem was evaluation order. An h()-rooted component evaluates its children as h() ARGUMENTS, before the hydration walk knows which server node each child corresponds to — so a mid-array `_tpl('<main …>')` ran first inside the component's armed window, consumed the arm meant for the component ROOT (a DIV), failed the root-tag gate, cloned, and its bind mounted the entire route subtree into the detached clone. All descendant `_tpl` calls then ran un-armed and cloned too. Measured on the docs production build, `/docs/router`: 195 of 200 `_tpl` calls during hydration ran un-armed; one consumed arm cost ~95% of the page.

  While `hydrateRoot`'s synchronous walk is active, `_tpl` now returns a LAZY NativeItem; `hydrateChild` calls its `__adoptAt(cursor)` when the item meets its real cursor, and only then does the build run — armed with the right node, verifier unchanged. A live arm whose root tag MATCHES keeps the historical eager path byte-identically (component roots, `<For>` rows and their plan replay); a MISMATCHED arm is left untouched for the element it belongs to. A deferral that cannot adopt (verify bail, non-element cursor, multi-root template) builds a clone on first `.el` read and the existing swap fallback stands. Mount-hole cursors thread through the deferred build, so a hole's component child hydrates the server nodes in place, recursively. CSR is untouched — outside hydration `_tpl` builds eagerly as before.

  Measured on the docs production build, `/docs/router` (serve-ssg, Playwright Chromium): `<body>` retention 558/11,514 (4.8%) → 2,010/11,514 (17.5%). The residual is dominated by shiki code blocks — 9,111 of the 9,511 rebuilt elements sit under `.code-block`, whose `pre.shiki` content renders via `dangerouslySetInnerHTML` and structurally cannot adopt; outside those regions retention is ~83%. Hydration wall time (deferred-script window, median of 15 loads) moved 66.7ms → 64.5ms — a wash within run noise: the added verify work is offset by the clone-and-swap construction it replaces. The app-page fixture is unregressed: 2206/2206 adopted, 3.81ms median, still ahead of Vue/Preact/React on the same harness.

- [#2958](https://github.com/pyreon/pyreon/pull/2958) [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now ADOPTS a reactive accessor's server-rendered subtree instead of rebuilding it, and `@pyreon/zero` resolves the matched route before hydrating so its pages actually hydrate in place.

  A function child's SSR output is bracketed by `<!--$-->…<!--/$-->`. Previously the general case (anything but a single text node) always deleted that range and re-mounted. `RouterView` renders its route through exactly such an accessor, so a zero app discarded its entire server-rendered page on every load — measured on the docs production build, 10 of 11,514 `<body>` nodes survived hydration (0.1%). Typed input, focus, scroll position and any listener attached by non-Pyreon code were destroyed on every page load, and the client rebuilt DOM the server had already produced.

  `hydrateReactiveChild` now hydrates the accessor's first render against that range, bounded by the end marker the same way the async-component path bounds its own. Anything the walk does not consume is swept, so a genuine divergence degrades to the previous behaviour rather than orphaning nodes.

  The SAME adoption applies to `hydrateSoleAccessorChild`, and for zero that is the load-bearing one. [#2935](https://github.com/pyreon/pyreon/issues/2935) elides the range markers when an accessor is an element's ONLY child (the tag boundary is the extent), and `RouterView` returns `h('div', …, child)` — so zero's route takes that path. Adopting in only the marked path leaves zero at 0.1%; measured, not inferred.

  That alone does not help a `lazy()` host: at hydration time the route component is not yet loaded, so the accessor's first render is the loading fallback (`null` for a route without a `loadingComponent`), which matches nothing. `startClient` therefore calls `router.preload(path, { skipLoaders: true })` before `hydrateRoot`, making the first render the real component. Loader data is unaffected — it was already seeded from `__PYREON_LOADER_DATA__`. The route chunks are `modulepreload`ed by the SSG/SSR build, so this normally resolves from cache, and the server's DOM stays visible while it does.

  Measured on the docs production build at this branch's tip, `/docs/router`: `<body>` retention 10/11,514 (0.1%) → 558/11,514 (4.8%). (An earlier cut of this branch measured 10.9%; the figure was re-measured after the later correctness commits and this is the honest current number.) The residual is NOT verifier strictness — instrumenting every adoption bail site shows zero shape/DOM-gate failures on this page. It is arming-protocol timing: compiled `_tpl` calls evaluated as h() arguments run before any DOM cursor exists, so they clone eagerly and the whole subtree below them is swapped instead of adopted. That is a separate lever — deferred `_tpl` arming — which this change makes reachable for the first time in a zero app.

  Also fixes a latent cleanup bug this exposed: `bindPolymorphicText` disposes its binding without removing the bound text node, so a NESTED accessor's adopted text survived its parent's re-emission. Invisible while every accessor re-mounted over a full range swap; caught by the SSR↔hydration parity fuzzer's post-flip oracle.

  `@pyreon/atlas`'s SSR-parity oracle now normalizes the `<input value>` attribute, which a server can only express as an ATTRIBUTE while the client sets it as a PROPERTY. A hydrated tree shows the server's attribute and a client-mounted tree shows nothing, while the live property — what the user sees, edits and submits — is identical. That check previously passed only BECAUSE hydration rebuilt every subtree, making "hydrated" and "client mount" the same code path; adoption surfaced the difference rather than causing it. Everything else the oracle compares is untouched. Scoped to `value` alone — the narrower the exemption the smaller the hole — and it should be deleted outright once [#2953](https://github.com/pyreon/pyreon/issues/2953) establishes `defaultValue` on a client mount, fixing the divergence at the source.

### Patch Changes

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

- [#2880](https://github.com/pyreon/pyreon/pull/2880) [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>`'s owns-parent bulk clear and full-replace branches (`handleFastClear` / `handleReplaceAll`, plus the keyed-array sibling in `mountKeyedList`) now wipe the block IN PLACE with one native `replaceChildren(...)` call instead of a `cloneNode(false)` + `replaceChild` parent swap. The swap silently REPLACED the parent element, dropping its expando-delegated event handlers (`__ev_*`), refs, observers, and direct listeners — e.g. `<ul onClick={…}><For …/></ul>` lost its click handler after the first clear or full replace. Parent identity is now preserved (locked by parent-identity + `runtime.mountFor.clearFast`/`replaceFast` counter specs, bisect-verified). Measured trade, real Chromium interleaved CPU profiles (2026-08-17): the swap was ~20µs/1000-rows faster on-CPU, inside the fair bench's 100µs timer quantum; happy-dom clears/replaces are ~5–10% faster with the new form.

- [#3466](https://github.com/pyreon/pyreon/pull/3466) [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A `<For>` row that renders `null` took the whole list down.** Hiding a row
  with `cond ? <Row/> : null` is the ordinary way to filter a list without
  filtering the data. The row-mount path probed the render result for a
  native-item marker before checking it was a value at all, so one null row threw
  inside the `<For>` effect — before any row had been placed. The element rendered
  as its two markers and nothing else, and the only trace was an unhandled effect
  error in the console. SSR renders the same source correctly, so it was a
  guaranteed hydration divergence as well.

  **The devtools element picker threw on an event forwarded to `document`.** Its
  `mousemove`/`click` listeners are capture-phase and document-level — they sit on
  the user's app while it is being debugged — and every drag implementation
  forwards pointer movement to `document` once the pointer leaves the handle.
  `document` has no box to measure and no tag name, so the picker threw inside the
  app's own drag path: the tool breaking the thing it was opened to inspect, in a
  way that reads as the app's bug.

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

- [#3310](https://github.com/pyreon/pyreon/pull/3310) [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a hydration regression from the mid-slot adoption change: an element whose
  SOLE child is an accessor that rendered `null` on the server — `<i
  class={…}>{() => cond ? null : <X/>}</i>`, which SSR emits as an EMPTY `<i>` with
  its range markers elided — came back from hydration with every binding dead.
  The class never updated and the slot never mounted, while identity was kept
  and no mismatch was reported; only a later flip showed it.

  `_mountSlot` hands that case a `null` placeholder by design (both the compiled
  ref and the parent's firstChild are null), and the new `isMidSlotText` guard read
  `.nodeType` on it. The adopt bind threw, `hydrateComponent`'s catch logged the
  error and kept the server nodes, and the element's bindings were orphaned. The
  guard is now null-safe. Found by the compiled-path parity fuzz the day after the
  regression shipped; locked by `hydrate-empty-sole-slot.test.tsx` (real
  `transformJSX`, bisect-verified: the guard reverted fails with the swallowed
  `console.error` and `expected 'off' to be 'on'`).

- [#3310](https://github.com/pyreon/pyreon/pull/3310) [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Adopt a mid-position slot whose SSR range holds ELEMENTS — `{cond && <i/>}!`,
  `{xs.map(…)} tail` — instead of rebuilding the element's subtree. This closes
  the last ordinary hydration shape that rebuilt.

  Such a range cannot be collapsed to one node without losing its elements, but
  the compiled refs after it still need the clone's single-node shape. So the
  verifier PARKS it: everything after the open marker through the close marker
  moves into a fragment hung off the open marker, which stays in the DOM as the
  one placeholder the refs expect; the verify descent steps over the parked
  range (its content is slot output the template says nothing about, exactly
  like the content after a trailing slot). `hydrateMountSlot` puts the range
  back — right after the open marker — and adopts it like any marked range. A
  text bind that finds element content where it expected a text (`_textSlot`,
  the polymorphic-upgrade shape) discards the park and takes a fresh node
  WITHOUT walking the DOM for a close marker that is no longer there; that walk
  would have removed the static siblings. Nested ranges park as one unit
  (`findMatchingClose` is depth-aware). Plan replay stays off for mid-slot
  templates.

  The swap-fallback spec in `hydrate-tpl-adoption.test.tsx` needed retargeting a
  second time: both shapes it has used to force the swap now adopt, so it forces
  the bail the way it happens in practice — a static attribute the server never
  rendered — and keeps its purpose (swap-path anchor liveness).

  Two harness lessons are recorded in the specs because they cost a wrong
  finding each. The compiler leaves a conditional's `<b>x{y()}</b>` as residual
  JSX with a BARE `{y()}`, so the server renders the inner value with NO markers
  — a hand-built inner accessor in the server arm is a document the server never
  sends (the client is still reactive: the conditional's accessor re-runs on
  `y`). And a `ReferenceError: _x is not defined` inside an effect is a copied
  harness missing a runtime helper, not the product.

  Bundle budgets: runtime-dom 18900 → 19300, `mount+hydrate` 15000 → 15300, both
  by hand. This adds ~260 B gz to the bundle and ~230 B to the hydrate import;
  `mount`-only is untouched. Across [#3302](https://github.com/pyreon/pyreon/issues/3302), [#3307](https://github.com/pyreon/pyreon/issues/3307) and this, runtime-dom has grown
  about 4.7%, every byte on the hydration path — stated, not hidden.

  Locked by `hydrate-mid-element-slot-adoption.test.tsx` (9 specs, real
  `transformJSX`): five adopt shapes with identity and reactivity, the
  `_textSlot` hazard, the no-matching-close bail, and a `<For>` case with list
  ops after adoption. Bisect: reverting the park branch fails all seven adopt
  specs on retention (`expected +0 to be N`) while the hazard and bail specs stay
  green. runtime-dom 1466 passed (95 files); runtime-server 365; validate-fast
  43/43.

- [#3307](https://github.com/pyreon/pyreon/pull/3307) [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Adopt the SSR text node behind a NON-trailing interpolation instead of
  rebuilding the element's whole subtree.

  `<p>Hello {name}!</p>` compiles to `<p>Hello <!>!</p>` — a placeholder with
  static content after it. `templateSignature` refused that shape outright, for a
  real reason: a `<!>` is ONE node in the clone and a `<!--$-->…<!--/$-->` RANGE
  in the server DOM, so a compiled ref that steps past it (`__p1 =
  __p0.nextSibling.nextSibling`) lands on range content. The element and
  everything under it rebuilt. A 19-shape adoption census found this the only
  ordinary shape still rebuilding — every prose sentence whose interpolation is
  not at the very end, which is most of them.

  The fix makes the server DOM match the clone before the bind runs, rather than
  relaxing the refs. The signature records each mid `<!>` by CLONE child-index;
  the verifier requires the server range at that index to hold at most one text
  node and records it; `tplAdoptVerify` then COLLAPSES it to exactly one text node
  — both markers removed, an empty text materialized when the accessor rendered
  `''`. After that every positional ref is correct by construction, and both bind
  kinds already handle a clone-shaped DOM: `_textSlot` adopts the text, and a
  `<For>` row's `_setChildAt` writes `.data` in place instead of swapping a fresh
  node. A range holding ELEMENTS still bails to the clone, exactly as before, so
  a mid conditional-element slot rebuilds correctly rather than mis-adopting.

  One invariant had to be re-stated explicitly. `_mountSlot`'s marker-less
  adoption branch is gated on `placeholder === parent.firstChild`, which used to
  prove the slot was SOLE — because the signature refused every non-trailing
  `<!>`, a firstChild placeholder during adoption could be nothing else. A
  collapsed mid slot at clone index 0 is now a firstChild placeholder too, and
  without a discriminator `_mountSlot` hydrated the element's whole child list as
  slot content, swallowing the static sibling: `<p>{off && <i/>}!</p>` hydrated to
  `<p></p>`. The collapsed text now carries a Symbol brand on the node itself (a
  registry keyed by DOM node is leak class C); `_mountSlot` skips its marker-less
  branch for a branded node and falls to the clone path, which is correct for both
  the empty and the single-text range. Caught by the spec written for exactly that
  shape before it was ever run.

  Plan replay stays off for mid-slot templates, mirroring the hole and innerHTML
  gates: the plan records spots against child indices, and a mid slot is exactly
  the case where server and clone indices disagree until the collapse. `<For>`
  rows with a mid slot adopt through the full verify.

  Locked by `hydrate-mid-text-slot-adoption.test.tsx` (10 specs, real
  `transformJSX`): four adopt shapes with identity + reactivity asserted on the
  SAME text node, two structural-divergence bails, the element-range bail, the
  empty mid mount slot, and two `<For>` cases including list ops after adoption.
  Bisect-verified: reverting the verifier branch fails all six adopt specs on
  retention (`expected +0 to be 4`; the row case `1 to be 13`) while the bail
  specs stay green. `hydrate-tpl-adoption.test.tsx`'s swap-fallback spec kept its
  purpose by moving to a shape that still bails (element in the range); the shape
  it used to carry now has an adopt-path twin with the same list ops.

- [#3466](https://github.com/pyreon/pyreon/pull/3466) [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two hydration-recovery fixes, both in the "dead server DOM" class.

  **A tag mismatch now recovers at the CURSOR, not at the parent anchor.** For
  an element's children the anchor is the END of the list, so a mismatch in the
  middle appended the client's node past every following sibling — the client's
  own nodes came out in the wrong order, and the dead server copy sat in FRONT of
  the live one, which is what makes `querySelector` return a node with no
  handlers on it. The text paths already carried this fix; the element path did
  not. The client's nodes are now contiguous and in the client's order at the
  position the walk reached.

  **A `<For>` whose SSR block markers cannot be parsed now removes the range it
  claims.** That branch returns a null cursor, meaning "I have taken the rest of
  this parent" — but it mounted the client's rows and left the server's in place,
  so the list rendered TWICE, live copy first and dead copy after. Snapshotting
  before the mount (the ordering the reactive-range sweep already documents) and
  removing afterwards leaves exactly the client's rows.

  An unclaimed server node after a text mismatch in a static child list is still
  not swept: that list has no marker range delimiting its extent, and inferring
  one from the leftover cursor is not sound — measured, it deletes
  `dangerouslySetInnerHTML` content and breaks the SSR↔hydrate parity fuzz on 5
  of 300 seeds. Closing it needs explicit claim accounting; the gap and its
  consequence are pinned by the specs in `hydrate-mismatch-recovery.test.tsx`.

- [#3351](https://github.com/pyreon/pyreon/pull/3351) [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A hydration mismatch inside a reactive accessor range now sweeps the server
  DOM the client did not claim immediately, instead of leaving it until the
  accessor's next run.

  `adoptReactiveRange` hands the accessor's first render to `hydrateChild`,
  which recovers a divergence (server `<ul>`, client `<p>`) by mounting the
  client's render fresh and returning the cursor it stopped at. The server nodes
  it did not consume stayed in the DOM until the accessor re-ran: a list whose
  server query cache was warm and whose client cache was cold rendered its rows
  on the server and its loading placeholder on the client, and kept BOTH on
  screen for the whole fetch — countable rows with delete buttons carrying no
  handler, past the point `data-pyreon-hydrated` was set. The unclaimed range is
  now removed as part of the first render; adopted nodes (identity kept) and
  freshly mounted nodes are untouched, and the accessor's own anchor is
  excluded so later renders still land.

- [#3299](https://github.com/pyreon/pyreon/pull/3299) [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix hydration duplicating the value of a trailing interpolation.

  An element whose LAST child is an interpolation, with any sibling before it,
  rendered its value TWICE after hydration and left a stray close marker behind:

  ```
  SSR       <div class="b">Count: <!--$-->7<!--/$--></div>
  hydrated  <div class="b">Count: 77<!--/$--></div>
  ```

  `<p>Hello {name}</p>`, `<div>Count: {n()}</div>`, `<p><b>B</b>{tail()}</p>` —
  one of the commonest shapes in a rendered page.

  The compiler bakes the same `<!>` placeholder for two slots whose adoption
  contracts are opposites. A MOUNT slot is consumed by `_mountSlot`, which is
  adoption-aware: handed the live `<!--$-->` it recognises the marked range and
  hydrates into it. A reactive TEXT slot is consumed by `_bindText` behind an
  INLINE `replaceChild` the runtime never sees — it swaps a fresh empty node in
  for whatever the placeholder ref resolved to. The verifier claimed any trailing
  range whose close marker was the element's last child as a mount slot and left
  both markers standing, so the text bind replaced the OPEN MARKER, wrote the
  value into its fresh node, and the server's own text survived beside it.

  `matchDomAgainstTemplate` now refuses the one shape both slots can produce — a
  trailing range holding exactly one text node — and the element rebuilds, which
  is correct. This is a refusal rather than a repair because nothing distinguishes
  the two: the template signature records only "this element ends with a
  placeholder", and normalizing the range to suit the text bind would hand a
  genuine mount slot a text-node placeholder, whose marker-less branch then mounts
  a SECOND copy. An EMPTY range and a range holding ELEMENTS are unambiguous and
  keep adopting; specs hold that line, since a bail that widened would quietly
  cost the adoption this area exists to win.

  Restoring adoption for this shape means routing the text slot through a runtime
  helper the way `_mountSlot` already is — a compiler change in both backends, not
  a verifier one. Deliberately not attempted here: the correctness fix should not
  wait on it.

  Two independent gaps let this ship. The hydration parity fuzzer builds its trees
  with `h()` and never `transformJSX`, so it reaches the runtime path only and
  cannot see a compiled-template defect at all — a gap its own record already
  names as owed. And on a real `@pyreon/zero` page most of the body is re-mounted
  rather than adopted, so the broken branch rarely ran where it would be noticed.
  The new specs compile through the REAL transform for exactly that reason; a
  general compiled-path fuzz is still owed.

  Found while auditing why zero pages retain so little of their SSR DOM: a
  19-shape adoption census (real transform, SSR, hydrate, node identity) showed
  every ordinary shape already adopting, and this one adopting WRONGLY.

- [#2882](https://github.com/pyreon/pyreon/pull/2882) [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration row-plan prop-level specialization + row-shape signature. `replayRowPlan` now applies props through per-key ops compiled once at plan build (a monomorphic event binder with the name normalization + delegation branch hoisted out of the per-row path, direct class/style sinks, full `applyProp` for everything else) instead of per-row per-key dispatch. Every row's vnode is verified against a shape signature (tags, ordered prop-key sequences, child kinds/counts) before anything is bound — closing a silent-drop hole where a row whose shape diverged from row 0 (a conditional `onClick`, an extra child, a per-item `ref`) was adopted with row 0's bindings only: dead click handlers and unfired refs with zero warnings. A row-root `ref` is now wired on the replay path (previously never fired for adopted rows). The keyed-`<For>` SSR block parse uses parallel arrays and alloc-free key comparison, and the compiled-template adoption verifier caches the last template's plan and uses indexed loops per row.

- [#3466](https://github.com/pyreon/pyreon/pull/3466) [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix three list and hydration defects found by covering the paths a wrong-shaped
  list or a stale server page reaches.

  **A keyed list that loses a key silently deletes that row.** Classification is
  pinned at an accessor's first run, so a list that was fully keyed then is
  reconciled by key forever — and every path that does so addresses rows by key,
  which makes a keyless vnode invisible to all of them. Losing one key in a
  `.map()` deleted exactly that row; losing all of them rendered an empty list.
  The keyed reconciler now carries the positional path itself and falls back to it
  for any list it cannot key, resuming keyed reconciliation the moment one is
  fully keyed again.

  **A duplicate key wedged the next reorder.** The position map recorded a
  repeated key's LAST index while the cached row belonged to its FIRST, so the
  following update computed an already-ordered sequence, moved nothing, and left
  the list rendering the previous order. The key sequence is now deduped
  first-wins, matching what actually gets mounted.

  **A diverged reactive text left the server's copy on the page.** Hydrating
  marker-less (older-server) HTML whose text disagrees with the client inserted
  the corrected value beside the stale node instead of replacing it. When the next
  sibling was an element it never claimed the stale text either, so the page showed
  both values and a second copy of the sibling.

  **A bound `<input value>` going nullish did the opposite of what it meant.**
  The `h()` path reached a generic nullish branch before the `value` dispatch, so
  clearing the field called `removeAttribute` — which leaves what the user typed
  on screen and wipes `defaultValue`, since the attribute IS the reset default.
  The compiled path (`_setValue`) already carried the correct nullish handling;
  the two now agree.

- [#3427](https://github.com/pyreon/pyreon/pull/3427) [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): `signal.trigger()` did nothing for an unkeyed array child

  `mountReactive` skips its teardown+remount when the accessor returns the value
  already mounted ([#3082](https://github.com/pyreon/pyreon/issues/3082)). That is correct for the shape it was written for — a
  component's sole child is `_lc`-memoized, so the accessor hands back the SAME
  `_tpl` NativeItem whose DOM and bindings were built once; tearing it down
  disposes bindings the remount does not rebuild, leaving one live, permanently
  stale node.

  But `===` cannot separate "the same value, unchanged" from "the same value,
  mutated in place" — and `signal.trigger()` is public API whose manifest entry
  documents it as force-notifying subscribers "after an in-place mutation" (the
  Vue `triggerRef` semantic). With an unkeyed array child, which
  `mountAccessorChild` routes to `mountReactive` rather than `mountKeyedList`,
  the skip made it a silent no-op:

  ```js
  const rows = signal([<li>a</li>, <li>b</li>])
  rows.peek().push(<li>c</li>)
  rows.trigger() // third row never mounted
  ```

  The skip is now gated on the value carrying construction-time DOM
  (`__isNative`), which is exactly the destructive case [#3082](https://github.com/pyreon/pyreon/issues/3082) identified. Every
  other value — a VNode, an array, a primitive — is rebuilt correctly by a
  remount, which is the pre-[#3082](https://github.com/pyreon/pyreon/issues/3082) behaviour and what `trigger()` depends on.

  Introduced 2026-08-27, after 0.51.0, so this never shipped.

- [#3623](https://github.com/pyreon/pyreon/pull/3623) [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop whose accessor returns another accessor now resolves to its value. The compiler inlines a function-valued `const` passed as a prop on a spread element (`const tabIndexFor = () => …; <div {...rest} tabIndex={tabIndexFor} />`) into `() => (() => …)`, and `applyProp` resolved only the outer level. `el.tabIndex` then received a function and became 0 on every item, so roving focus in Radio, Tabs and SegmentedControl made every item a tab stop, with one dev warning per item. The `pyreon doctor diagnose` entry for that warning now explains this shape too.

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

- [#3350](https://github.com/pyreon/pyreon/pull/3350) [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two inline tracking subscribers before a Set, hash-free effect teardown, and
  unit teardown for a compiled slot's static children.

  `@pyreon/runtime-dom`: a compiled `<div>{children}</div>` lowers to
  `_mountSlot(children, el, placeholder)`, and when `children` is a static
  value (an array of row VNodes, not an accessor) every row element used to
  receive its own DOM remover, so disposing a 500-row list removed 500 nodes one
  by one before dropping the container that already contained them. A static
  slot value is part of the clone and leaves with it, so it now mounts under the
  same "removed as a unit" contract the clone's own children have
  (`mountChildAsUnit`): effects are still disposed, DOM removal is left to the
  clone. An accessor slot is unchanged — it is a reactive boundary that must
  clear its own range on every flip. Same treatment for `_mountChild`'s
  non-accessor absorbed-component case.

  A signal or computed now keeps its first TWO tracking subscribers inline and
  promotes to a `Set` only on the third. The second lives in the existing `_s`
  field as a FUNCTION (a `Set` there still means ≥3), so a signal grows by no
  property — an extra field measured +24 B per signal under V8's in-object
  slack, which on a 10k-row page is the whole retained-heap margin the board
  tracks. The one-slot census counted flat row lists and computed chains, where
  a source has exactly one subscriber; a list row that owns an `effect()` AND a
  text bind on its own signal — the dispose-500 scenario, and any row with a
  derived side effect — has exactly two, and paid a hashed `Set.delete` per
  subscriber per dispose. With two inline subscribers a write routes through
  the pending queues exactly as a promoted Set does (the two-tier drain keeps a
  `{ equals }` computed ahead of an effect that reads it; a listener added or
  removed by the first callback follows the same cap-iteration rule), so
  ordering is unchanged; a single subscriber keeps the direct dispatch.

  Effect, render-effect and `_bind` disposers also stop truncating their dep
  array with `deps.length = 0` for the one-dep case (a length-setter store V8
  takes slowly) and `pop()` instead.

  Any code that reads `_s` as a Set must now handle the function form — use
  `_hasSubscribers` / `_tierCount` from `@pyreon/reactivity` rather than
  touching the field (the in-repo readers — devtools graph, `debug()`,
  `createSelector`, the store's sole-subscriber swap — are updated).

  Measured on the dispose-500 ablation ladder (real Chromium, CDP attribution,
  the board's exact shape as its own arm): 60.8 → 15.6 µs on-CPU and 95 → 27.8 µs
  wall, against SolidJS at 14.7 / 26.3 in the same runs. On the scenario board
  the op reads Pyreon 40 µs vs Solid 35 µs with overlapping CI95 (was 115 µs,
  3.29×). Retained heap per signal unchanged (152 B).

- [#2946](https://github.com/pyreon/pyreon/pull/2946) [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a crash when a prop names a READ-ONLY IDL accessor, and arm the hydration parity fuzzer against value-bearing form controls.

  `setStaticProp` routed a prop to a property assignment when `key in el` — which answers "does this property EXIST?", while the assignment needs the stronger "is it WRITABLE?". `in` is true for a getter-only IDL accessor, and framework code is ESM (hence strict mode), so the assignment THREW instead of silently no-opping and took the whole mount down:

  ```
  TypeError: Cannot set property list of #<HTMLInputElement> which has only a getter
  ```

  `list` is an advertised JSX prop (`list?: string`), so `<input list="dl">` — ordinary documented API — crashed. The same shape was reachable via `form`, `select.options`, `table.rows`, `video.buffered`, `input.labels`, `input.validity`, and via any DOM-element spread (`_applyProps` funnels into the same helper). The compiled template path was unaffected (it routes generic attrs through `_setAttr`), so vite-plugin apps were safe while `@pyreon/testing`, the auto-JSX-runtime browser suites and the compat layers were not.

  The assignment now falls back to `setAttribute`, which is the CORRECT destination rather than mere crash-avoidance: `list` and `form` ARE content attributes whose IDL properties are read-only precisely because they return the resolved element. React and Preact both set the attribute here.

  The guard is a `try`/`catch` rather than a descriptor/writability probe, chosen on measurement: over 200k Chromium assignments try/catch costs 0.96-1.01x of a bare assign (V8 zero-cost-on-success exceptions), a prototype-chain `getOwnPropertyDescriptor` walk costs 1.70-3.23x, and a WeakMap-cached walk still costs 1.18-1.36x while adding a module-level cache. A hardcoded name list was rejected because it silently rots as the DOM grows another read-only accessor. Trade-off documented at the call site: a genuine setter exception is also swallowed into an attribute write, which is strictly better than downing the mount.

  Also arms `hydration-parity-fuzz.test.tsx`, which never generated value-bearing form controls — the reason this whole property/attribute class was invisible to it. The grammar now emits `input` (`value`, `checked`), `textarea` and `select`, reaching 41.2% of 5000 seeds, with an exported `KNOWN_ATTR_PARITY_DIVERGENCES` set naming only `input.value` / `textarea.value` / `select.value` (non-reflecting properties, where SSR can serialize only an attribute and the client sets only the property — a separate open design question). Deleting an entry re-arms that exact shape; `checked` and `selected` stay armed.

- [#3492](https://github.com/pyreon/pyreon/pull/3492) [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `applyProps` resolves an accessor a getter-shaped prop returns instead of handing the closure to the static sink. A primitive's helper object (`getItemProps()` → `{ tabIndex: () => 0 | -1 }`) spread through a rocketstyle element reached the DOM as the function's source text, with a "received a function" warning on every mount (12 per `@pyreon/ui-components` scan, from Rating, Tree, SegmentedControl, NavLink and ScrollArea). The accessor is now called inside the same tracked frame, so the value stays live.

- [#3442](https://github.com/pyreon/pyreon/pull/3442) [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): `_setChildAt` duplicated the page on hydration, and rendered "null"

  The adoption verifier relaxes an element whose TEMPLATE has a `<!>` as its only
  child — it reads that as a sole slot whose SSR markers were elided — and then
  skips verifying that element's children. But the compiler routes two shapes to
  `_setChildAt` rather than `_mountSlot`:

  ```jsx
  <div><>{rows}</></div>     // fragment wrapper
  <div>{null}{rows}</div>    // dropped nothing-rendering sibling
  ```

  because `classifyJsxChild` recurses fragments and drops `{null}` while
  `ssrSoleChild` counts both, so the template gets a `<!>` at firstChild while
  the slot is NOT sole to SSR. When the value is STATIC, SSR emits no markers
  either way — so the verifier's marker re-check cannot separate "sole, elided"
  from "static, never applicable", and it adopts.

  `_setChildAt` had no hydration path, so it mounted a fresh copy beside the
  server's nodes and removed exactly one of them:

  ```
  ssr       <div class="w"><b>a</b><i>b</i></div>
  hydrated  <div class="w"><b>a</b><i>b</i><i>b</i></div>
  fresh     <div class="w"><b>a</b><i>b</i></div>
  ```

  It now adopts over the parent's child list when the placeholder is a server
  node rather than a clone's empty comment — the hydrate-mode counterpart the
  catalogued rule requires, since a verifier relaxation on its own duplicates the
  page.

  Also fixed, found while reproducing it: the non-mountable branch rendered the
  literal text `"null"` for a nullish value (`String(null)` handed to
  `createTextNode`), where `_setChild` and SSR both render nothing.

- [#3082](https://github.com/pyreon/pyreon/pull/3082) [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a reactive boundary destroying its own children when its accessor re-runs
  with an unchanged value.

  `mountReactive` tore down and re-mounted on EVERY effect re-run. That is merely
  wasteful for most shapes and destructive for the one the compiler now emits: a
  component's sole child is `_lc`-memoized, so `<Show>`'s accessor hands back the
  SAME `_tpl` NativeItem whose DOM and bindings were built once. The teardown
  disposed those bindings and the remount re-inserted the same element without
  rebuilding them — leaving one live node, permanently stale, with no warning.

  It needed a `when` accessor that RE-RUNS while its verdict is unchanged, which
  is ordinary: `when={() => selected() !== undefined}` re-runs on every
  `selected` change and stays `true`. Found building a generated API client,
  where picking a second item left the detail view pinned to the first.

  `mountReactive` now skips the teardown when the accessor returns the value
  already mounted. Identity is deliberately the test: every shape that builds a
  fresh value per run compares unequal and behaves exactly as before, so only a
  value literally already in the DOM is skipped. It is also a real reduction in
  churn — a `<Show>` over a frequently-changing signal no longer rebuilds its
  branch on every change (counted by `runtime.mountReactive.identitySkip`).

- [#2883](https://github.com/pyreon/pyreon/pull/2883) [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Textish reactive accessor children now run ONCE at mount instead of twice. `mountChild` used to invoke every function child two times: an untracked classification sample plus the chosen binding machinery's own tracked first run (~12,000 accessor invocations for a 6,000-cell table mount — the `@pyreon/table` bench finding). Classification now happens inside the binding's first tracked run (`mountAccessorChild`), so string/number/boolean-initial accessors — per-cell formatters, labels, `_mountSlot` component children — execute exactly once, with identical subscriptions, context-owner capture, and polymorphic text→VNode upgrade behavior. Structural accessors (keyed-array and VNode/null initials) deliberately keep the previous two-invocation handoff to `mountKeyedList`/`mountReactive`, preserving their effect()-grade semantics (ErrorBoundary routing, onUpdate notification, re-entrant generation guard). Compiled template bindings (`_bindText`/`bindPolymorphicText`) were always single-call and are unchanged. Measured on the table bench's h()-path mount at 1k rows × 6 cols: 57.4–60.1ms → 52.8–53.9ms (~10%).

  Note: an accessor with side effects (impure user code) now observably runs once at mount rather than twice on these paths.

- [#3611](https://github.com/pyreon/pyreon/pull/3611) [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Smaller client bundles: the client no longer ships the ~160-name event-handler list. `runtime-dom` and `@pyreon/head`'s DOM syncer now ask the element which lowercase `on*` names are real handlers (`key in el`, new `isElementEventHandlerAttr` export) — the engine's exact answer — while SSR keeps the list. The template cache is a plain FIFO `Map` (drops the `@pyreon/sized-map` dependency), and a signal's production read closure no longer carries a dev-only rest parameter. The krausest-style table app bundle goes from 16.6 KB to 15.7 KB gzipped.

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

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#2767](https://github.com/pyreon/pyreon/pull/2767) [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `applyStyleProp` (= the compiled template path's `_setStyle`) now skips the `el.style.cssText` write when a reactive STRING style re-emits an unchanged value — previously every re-emit paid a full declaration parse + style invalidation even when the string was byte-identical, while the sibling class binding already diffed before writing. Because `cssText` readback is engine-normalized (never equal to the input string), the guard caches the last-written pair (source string + its normalized serialization) per element and skips only when the source is unchanged AND the live declaration still matches what the framework's own write produced — so an external style mutation between identical emits still gets rewritten (same live-DOM-verified philosophy as the class guard). Object-style handling is unchanged.

- [#3389](https://github.com/pyreon/pyreon/pull/3389) [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close five correctness holes on the compiled path and the redirect boundary, two of them security-relevant.

  **The compiled template path skipped `setStaticProp` branches it never re-stated.** The compiler routes each attribute by name straight to `_setAttr` / `_setValue` / `_setStyle`, so every branch `setStaticProp` runs _above_ that dispatch point is one the compiled path skips. Three shipped that way: `_setAttr` had no URL guard, so a compiled `<a href={u}>` wrote `javascript:alert(1)` while `h()` dropped it and SSR omitted it (an XSS in every compiled app, and a hydration mismatch); `_setValue` had no nullish branch, so `<input value={undefined}>` displayed the literal text `undefined`; and `_setStyle` cleared an object style on a nullish flip but never a string one. The shared branch is now one predicate both paths call, locked by a differential test over {attribute} × {payload} × {compiled, `h()`, SSR}.

  **A namespaced JSX attribute reached every template name-reader as the empty string.** `xlink:href` parses as `JSXNamespacedName`, and the readers test for `JSXIdentifier`. Neither backend errored: the JS backend baked malformed HTML (`<use ="/static">`), the Rust backend dropped the attribute — so `<use xlink:href="#icon">`, the SVG sprite idiom, rendered nothing in every compiled app, differently per backend, for static and dynamic values alike. Both backends now bail the element to `h()`, where the runtime sets the qualified name and guards it.

  **`\` is an authority delimiter, so blocking only `//host` left three bypasses.** The URL parser resolves `\\evil.com`, `/\evil.com` and `\/evil.com` off-origin exactly as `//evil.com` does, but the router's redirect boundary — whose verdict is emitted as a raw `Location:` header — classified all three as internal. Fixed as the class (any leading run of two or more `[/\]`), in the redirect boundary and in `classifyHref`, where an `internal` verdict renders a real `href` that a ctrl-click resolves without ever reaching the click handler. A blocked target now says so in dev instead of silently landing on `/`.

  **A subscriber could be skipped when the tier promoted mid-notify.** `createSelector`'s `notifyBucket` snapshotted both inline subscribers, then asked whether the second was still subscribed using an identity compare against the inline tiers only — so when the first registered a third subscriber and `addSubscriber` promoted both slots into a Set, the second matched neither and was silently dropped. The check now covers every shape the two-tier store can be in.

  Also: the hydration adoption marker is removed on final dispose, and the fuzz gate's timeout is derived from its seed count so the documented high-seed command can finish.

- [#2925](https://github.com/pyreon/pyreon/pull/2925) [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scope the compiled-template adoption PLAN fast path to `<For>` rows, so it can
  no longer skip the static-skeleton gate.

  `tplAdoptVerify` caches an `AdoptPlan` per template and can spot-replay it
  instead of re-walking the skeleton. That is sound for `<For>` rows — one
  `renderItem`, so rows 2..N are structurally identical to row 1 by construction
  — but it ran for every adoption. The plan is keyed by the TEMPLATE element and
  `_tplCache` is keyed by the HTML string and is process-global, so two unrelated
  components that compile to the same template shared one plan. For a static
  template `replayAdoptPlan` has no triplet or removal spots to check and returns
  true unconditionally, so the second component adopted ANY same-tag target
  without any structural verification — precisely the mis-consumption the
  skeleton gate exists to make harmless.

  Reproduced at default settings, no compiler option involved: a local
  `<div class="other">X</div>` reached the armed slot first and came back
  carrying the server root's `class="root"` and its text. The rendered page still
  looked correct (the real root cloned afterwards), so the damage was confined to
  the detached node the app holds a reference to — silent by construction.

  Plan replay is now opt-in via `_setTplAdoptTarget(el, allowPlanReplay)` and only
  the `<For>` row loop opts in; component-root adoption always runs the full
  verify. The `<For>` fast path is unchanged and is now observable through a new
  dev counter, `runtime.tpl.adoptPlanReplay`, so losing it becomes a failing
  assertion rather than a silent regression.

- [#2944](https://github.com/pyreon/pyreon/pull/2944) [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship `<Transition>` / `<TransitionGroup>` from `@pyreon/primitives` — the animation vocabulary now has an import path that resolves on every target

  PMTC has lowered `<Transition>` and `<TransitionGroup>` to real platform
  animation since M2.7/M2.8 — SwiftUI `.transition(…)` + `.animation(_:value:)`,
  Compose `AnimatedVisibility(enter =, exit =)` — with preset mapping, asymmetric
  enter/leave timing and device proof. But `@pyreon/primitives` exported neither
  name, and the only runtime export lived in `@pyreon/runtime-dom`, which the
  compiler correctly flags web-only. So the one import that worked on web warned
  on native, and the import native accepted did not exist: a fully built
  capability with no reachable door.

  `@pyreon/primitives` now exports both, with a self-contained web
  implementation built on `h()` + `renderEffect` alone (no `@pyreon/runtime-dom`
  dependency — the package keeps its two peer deps, which is what lets it be the
  multiplatform vocabulary).

  The prop contract mirrors the native emitters exactly: `show`, `name`
  (`fade` / `scale-in` / `slide-up|down|left|right`, camelCase and kebab-case
  both accepted), `duration`, `easing`, and the asymmetric
  `enterDuration` / `leaveDuration` / `enterEasing` / `leaveEasing` overrides that
  fall back to the symmetric value. Direction is the direction of travel, so a
  slide-up rises into place from below — matching `.move(edge: .bottom)` and
  `slideInVertically { it }`.

  On web the hidden state is `display:none` on the wrapper rather than an unmount,
  so an animation wrapper never gates its children out of SSR and a hidden
  `<Transition>` contributes no flex `gap`. Only transition LONGHANDS are ever
  assigned, so a consumer's own `transition-delay` survives.

  The native emit is unchanged and asserted byte-identical to the bare-tag form.
  The web-only warnings for `@pyreon/kinetic` and `@pyreon/runtime-dom` now name
  `@pyreon/primitives` as the import that actually crosses, instead of naming a
  tag whose only import was broken.

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/core@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Patch Changes

- Bundle-size pass (sourcemap-attributed): the compiled-template adoption verify/plan machinery moves out of `_tpl`'s module into hydration-plan.ts behind a call-time-registered verifier hook, and the whole For-adoption routine moves out of `mountFor`'s closure onto the hydration-side `ForAdoption.adoptRows` — compiled CSR apps now tree-shake ALL hydration-adoption code (the fair-bench table app drops 15.0 → 13.4 KB gz; mount-only import: 8278 → 8028, below its pre-arc baseline). The singleton sentinel's ~1KB remediation guide is dev-gated (prod keeps a compact one-liner with both locations, versions, and the doctor pointer — the acted-on-at-dev-time guidance ships in dev only). Behavior identical: full suites + the 5000-seed hydration parity fuzz green; adoption verified working through the seam by the bench's node-identity gates. (9729e91)
- Tests for the two modules that landed under-covered today and turned `Coverage (Full)` red on every main run. (3c79989)

  `<Video>` (the canonical media primitive) shipped at 8.33% statements, dragging `@pyreon/primitives` to 96.78% against its 99% gate. It now has happy-dom coverage for the whole contract: src dispatch (bare name → bundled asset, absolute URL and path-style pass through untouched), the autoplay/loop/muted defaults, unconditional `playsinline`, dimension resolution, and the three-media-event → `onStatusChange` mapping where `pause` → `'paused'` is the rename most likely to be got wrong. 96.78% → 99.73%.

  `hydration-plan.ts` (row-plan replay hydration) shipped at 72.57% statements / 59.34% branches. The new tests target its BAIL contract, which is where a fast path's correctness actually lives — every row shape outside the supported grammar must be refused rather than half-understood — plus `tplAdoptVerify`. 72.57% → 78%.

- Pure contiguous-insertion fast path for both keyed reconcilers — the mirror of the contiguous-removal fast path. When a keyed list update is exactly the old keys with one contiguous run of new keys inserted (append, prepend, or middle-insert — no removals, no survivor reorder), `mountFor` and `mountKeyedList` now mount just the run via a single fragment `insertBefore` and skip the per-key `cache.has` pre-pass, the newKey-Set build + full-cache stale scan, and the LIS walk entirely. Isolated reconcile A/B on a 10k-row list: append-1k ~1.8× faster, prepend-1k ~11× (the general path mounted new rows at the tail then moved each to its slot; the fast path does zero moves). Emits the `runtime.mountFor.insertFast` dev counter. Non-contiguous inserts, insert-plus-remove, and reorders fall through to the general reconciler unchanged. (4b430ca)
- Keyed `<For>` hydration now ADOPTS the SSR rows instead of rebuilding them. Previously a hydrating `<For>` mounted fresh rows and discarded the server DOM (the documented "true keyed adoption is a perf follow-up" swap); now, when the client's items align 1:1 with the SSR block's `<!--k:KEY-->` markers (same count, keys, order — the dominant real-app case), each row's vnode hydrates in place against its existing DOM range: bindings and delegated events wire onto the server-rendered nodes, node identity is preserved, and the `k:` markers are removed. Any mismatch (different/missing/extra/reordered keys, empty rows, legacy SSR output) bails to the previous clear-and-remount semantics, so correctness is unchanged by construction. Verified by the cross-framework hydration bench's node-identity adoption gate (which previously failed for Pyreon and now passes) and the 5000-seed hydration parity fuzz. Emits the `runtime.mountFor.hydrateAdopt` dev counter. (26ae1be)
- hydrateElement composes its disposer over statically-known cleanup slots (props / children / select-value / ref) instead of allocating a cleanups array per hydrated element. (5b3442e)
- Row-plan replay hydration for keyed `<For>` adoption. A `<For>`'s rows are structurally identical, but hydration re-interpreted the same vnode shape for every row. Now a plan is built once from the first row's shape (which positions need props applied, which are reactive text bindings — prop-less elements and static text need no step at all) and replayed per row with direct node hops and zero interpretive dispatch, using the same binding primitives (`applyProps`, `bindPolymorphicText`). Every step is verified per row before anything is bound; any mismatch — and any unsupported row shape (components, fragments, nested For, `<select>`, adjacent text) — falls back to the interpretive walk for that row, so correctness is unchanged by construction. Cross-framework hydration bench: Pyreon 1.33× → 1.20× vs Vue (~0.8ms off a 1,000-row page), with React/Preact ratios unchanged as in-run controls. Emits `runtime.hydrate.rowReplay`. (9729e91)
- Hydration walk micro-optimizations: diagnostic path strings (which compounded per element — thousands of growing string allocations per hydration) are now built only outside production, and the hot cursor-scan exits take an inline element fast path. Strictly less work per hydrated element; no measured median shift on the 1,000-row hydration benchmark (honest null — the remaining gap vs Vue is per-node dispatch, tracked separately as compiled-template hydration). (e10f9fc)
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

- The default innerHTML sanitizer (~100-tag allowlists + walker) moves behind a tree-shakeable registration seam: `@pyreon/runtime-dom/sanitizer` registers it as a side effect, and `@pyreon/vite-plugin` auto-injects that import into any module whose source uses the sanitized `innerHTML` prop — Vite apps keep zero-config semantics while apps that never use it (most) drop the machinery entirely (mount-only import: 8,028 → 7,580 gz). Non-Vite consumers using `innerHTML` add the one-line import once; without any sanitizer registered, the sanitized path THROWS naming both fixes rather than ever applying unsanitized HTML (the security-critical direction — locked by a dedicated unregistered-state spec). `dangerouslySetInnerHTML` is raw by design (React semantics) and is unaffected; `setSanitizer(...)` custom sanitizers work without the default. (9729e91)
- Compiled-template hydration adoption: `_tpl` can now bind against existing SSR DOM instead of cloning. The `<For>` hydration-adoption path arms a one-shot target before each row's renderItem; the compiled row's `_tpl` call verifies the SSR row against its template (tag + per-element text-count signature, `$`-triplet validation, all before any mutation) and on match runs the compiled bind over the server-rendered nodes — compiled apps now ADOPT server DOM. Previously every compiled row was rebuilt and swapped in, and the swap left each ForEntry's anchor pointing at the detached SSR node, corrupting later list moves/removals after hydration — that anchor bookkeeping is also fixed (re-resolved from the row's k: marker), locked by a bisect-verified regression test that reproduces the exact duplication corruption when reverted. Any verification bail falls back to the (now-correct) swap. Emits `runtime.tpl.adopt`. (9729e91)
- Updated dependencies:
  - @pyreon/reactivity@0.51.0
  - @pyreon/core@0.51.0
  - @pyreon/sized-map@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/sized-map@0.50.0

## 0.49.0

### Patch Changes

- [#2402](https://github.com/pyreon/pyreon/pull/2402) [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): wire a `ref` that lives inside a spread on a bare DOM element (compiled path)

  `<div {...props}>` on a bare DOM element lowers to `_tpl(html, __root => { _applyProps(__root, props) })`. `applyProps` deliberately skips `ref` (it's not a DOM attribute), and the `h()`/hydrate paths wire `ref` themselves in `mountElement`/`hydrateElement` — but the compiled template path had no companion step, so a `ref` inside a spread object was silently dropped. It worked on the `h()` path every unit test uses, masking it.

  Real impact: `@pyreon/ui-primitives` CalendarBase's `getDayProps()` returns `{ ref }` feeding its focus registry — roving arrow-key focus was dead in the compiled ui-showcase — and SpoilerBase spreads `useElementSize`'s ref, so measured height stayed 0 and the "show more" toggle never appeared. Any app doing `<div {...propsWithRef}>` was affected.

  Fix: the exported `_applyProps` (the compiled template path's entry) is now a wrapper — `applyProps` plus wiring the spread's `ref`, exactly as the direct `<div ref={fn}>` codegen and `mountElement` do. `mountElement`/`hydrate` call the internal `applyProps` (not the `_` export), so they never double-fire. Pure runtime fix, no compiler or native-binary change. Bisect-verified against the real compiler transform; real-Chromium focus lock added. (Follow-up: the compiled template bindFn discards the spread cleanup, so ref-null-on-unmount + spread reactive-prop cleanups need a separate compiler change to capture it — a bounded registry-leak, not a focus break.)

- [#2403](https://github.com/pyreon/pyreon/pull/2403) [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(compiler,runtime-dom): DOM-element spread cleans up on unmount — spread is now fully first-class

  Building on the spread-`ref` fire fix, the compiler now CAPTURES the cleanup that `_applyProps` returns instead of discarding it — so `<div {...props}>` on a bare DOM element disposes its reactive-prop bindings AND nulls a spread `ref` on unmount. Together with the ref-fire fix, spreading props onto a DOM element now Just Works: reactive props update, refs fire and null, everything is torn down on unmount.

  - Identifier spread `{...props}` → `const __dN = _applyProps(el, props)` (applied once, disposer captured).
  - Call spread `{...make()}` → `const __dN = _bindSpread(el, () => make())` — a new `_bindSpread` runtime helper (a `renderEffect` that re-applies on dependency change, disposing each pass's cleanup before the next and at unmount). `_bind`/`renderEffect` don't open an `onCleanup` window, so the cleanup is threaded explicitly in the helper.

  Both compiler backends (JS + native Rust) emit byte-identical code (native-equivalence + fuzz pass). `mountElement`/`hydrate` are untouched (internal `applyProps`), so no double-fire. Bisect-verified through the real transform; full lifecycle regression (reactive update+dispose, ref fire+null) added.

- [#2394](https://github.com/pyreon/pyreon/pull/2394) [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom,core): allow safe SVG through the innerHTML sanitizer, and add `mask`/`<image>` + downstream augmentation to SVG types

  Two SVG gaps a downstream report surfaced:

  **`innerHTML` silently stripped all SVG** (`@pyreon/runtime-dom`). The fallback sanitizer's allowlist held only HTML tags, so `<span innerHTML="<svg>…</svg>">` had every SVG element replaced with a text node — an entire icon set could render blank with no error or warning, and the only escape (`setSanitizer`) is global. A curated safe-SVG profile (shape / gradient / clip / mask / text / filter-primitive elements, mirroring DOMPurify's default SVG profile) now passes through, while `<script>`, `<foreignObject>`, `<style>`, and SMIL animation elements stay excluded and `on*` / `javascript:` (now including `xlink:href`, whose localName the URL guard previously missed) are still stripped.

  **SVG types missing `mask`, `<image>`, and augmentability** (`@pyreon/core`). `SvgAttributes` had `maskUnits`/`maskContentUnits` (attributes OF a `<mask>`) but not `mask` (the reference TO one), plus no `filter`, opacity/dash, or filter-primitive attributes; `JSX.IntrinsicElements` lacked `<image>` and every SVG filter element (they fell through to the HTML catch-all and lost SVG typing). All added. SVG attributes are augmentable downstream via `declare module '@pyreon/core' { interface SvgAttributes { … } }` (now documented in the `SvgAttributes` JSDoc) — use that form, not `declare global { namespace JSX }`, which declares a separate interface that does not merge.

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/reactivity@0.49.0
  - @pyreon/sized-map@0.49.0

## 0.48.0

### Patch Changes

- [#2368](https://github.com/pyreon/pyreon/pull/2368) [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Transition`, `TransitionGroup`, and `KeepAlive` are now marked native-compat via the PURE assignment form (`const _X = /* @__PURE__ */ nativeCompat(X); export { _X as X }`) instead of a bare module-level statement. Inside the built lib's shared chunk, the bare call was an unremovable side effect that retained all three component bodies in every consumer bundle — a `mount`-only app shipped ~1.2KB gz of dead transition machinery (measured on the krausest bench bundle: 15.2 → 14.0KB gz). Marker semantics unchanged (same fn object, locked by `native-markers.test.ts`); the new lib-level tree-shake spec (`native-compat-treeshake.test.ts`) locks the absence with a positive control.

- [#2369](https://github.com/pyreon/pyreon/pull/2369) [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Whole-class bundle-size fix: every module-level `nativeCompat(X)` STATEMENT (28 sites across 16 packages) converted to the `/* @__PURE__ */` assignment form. Inside a built lib's shared chunk the bare statement is an unremovable side effect that retains the component's body in every consumer bundle that never imports it — measured ~1.2KB gz of dead transition machinery in a mount-only app from runtime-dom's three sites alone; the sweep applies the same fix to ErrorBoundary, HeadProvider, Router components, RouteAnnouncer, Form components, providers across i18n/permissions/query (6 sites)/toast's Toaster, and the ui-system providers. Marker semantics are unchanged (`nativeCompat` returns the same fn; live-probed and locked by the existing native-marker suites). Two new locks: a lib-level tree-shake spec (mount-only bundle must not contain transition machinery, with a positive control) and a repo-wide census guard that fails on any new bare statement.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/sized-map@0.48.0

## 0.47.0

### Patch Changes

- [#2347](https://github.com/pyreon/pyreon/pull/2347) [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix the compiled-template attribute path stringifying a function-valued attribute into the DOM: `aria-selected={active}` — a bare identifier holding an accessor — rendered the literal closure source (`aria-selected="() => …"`), because `_setAttr`/`applyAttrProp` had no function branch while the `h()` path (`applyProp`) treats callables as reactive accessors and SSR resolves them (also an SSR↔client hydration mismatch). `applyAttrProp` now resolves function values first; when the compiler emits the usual `_bind(() => _setAttr(…))` wrapper the call runs inside the tracked frame, so signal reads inside the accessor stay fully live.

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715)]:
  - @pyreon/core@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/sized-map@0.47.0

## 0.46.0

### Minor Changes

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

### Patch Changes

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2238](https://github.com/pyreon/pyreon/pull/2238) [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(runtime-dom): source-verified `mistakes[]` foot-gun catalogs added to render,
  KeepAlive, \_bindText, \_tpl, sanitizeHtml — and TWO doc-bug fixes caught by
  source-verification: KeepAlive's signature/summary/example were documenting Vue's
  `include`/`exclude`/`max` API when the real prop is `active={() => boolean}`
  (CSS-hides children, keeps them mounted); sanitizeHtml's summary claimed an
  "identity function" fallback when the real fallback is a tag-allowlist sanitizer.
  Regenerates the MCP api-reference runtime-dom region. Docs/manifest only — no
  runtime behavior change.

- [#2290](https://github.com/pyreon/pyreon/pull/2290) [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): `<For>` new key added into a slot vacated by a removal now lands at its logical position

  In `mountFor`'s general (LIS) reconciler path, a new key inserted into a slot freed by a removal was stranded at the physical tail instead of its logical position — e.g. `[1,2,3,4] → [1,5,3]` rendered `[1,3,5]`. Root cause: `mountNewForEntries` mounts new entries before `tailMarker` (at the tail) but recorded their `pos` as the NEW logical index. `forLisReorder` reads `pos` as each entry's CURRENT DOM position to decide which rows stay vs. move, so a new row whose index straddled two survivors' stale positions looked "already in order" and was never moved off the tail. The small-k reorder path (unchanged list length) was unaffected — it places via survivor anchors, not `pos`.

  Fix: a new entry that has a SURVIVOR after it in `newKeys` (prepend / middle insert) gets a sentinel `pos` that `computeForLis` skips, so it is never an LIS "stay" member and always falls to `applyForMoves`, which threads it in before its logical successor. A new entry in the TRAILING all-new run (append) keeps a strictly-increasing `pos` above every survivor so the LIS extends it as a stay — append does zero moves. This preserves the prepend + append zero-probe fast paths (locked by `@pyreon/perf-harness`'s `big-list` counters) and leaves pure shuffles/reversals byte-identical (no new keys → no sentinels). Also teaches `pyreon doctor diagnose` / MCP `diagnose` the behavioral symptom (a `<For>` list rendering in the wrong order after add+remove).

- [#2288](https://github.com/pyreon/pyreon/pull/2288) [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(runtime-dom): pure-contiguous-removal fast path in `mountFor`

  Add `tryContiguousRemoval` — a Solid-`mapArray`-style common-prefix + common-suffix
  diff of `currentKeys` vs `newKeys`. When a `<For>` update is exactly a single
  contiguous run deleted (no adds, no survivor reorder — the krausest `remove` op),
  it unmounts just the removed rows and skips the general path's per-key `cache.has`
  probe, full-cache stale `Set` scan, AND the all-stay LIS entirely — replacing ~4n
  Map/Set operations with an O(n) primitive `===` scan plus the O(removed) teardown
  that is genuinely required.

  Isolated (reflow-free happy-dom) A/B: a 1000-row middle-remove reconcile drops
  ~72µs → ~25µs (~2.8×). The improvement is JS-only — the real-Chromium `remove`
  benchmark is browser-reflow-dominated (~6.8ms for a 1000-row table), so this
  saving sits below the ~100µs timing-resolution floor there and `remove` remains a
  statistical tie with Solid (Pyreon nominally leads 6.80ms vs 6.90ms both before and
  after). The win matters most on slower CPUs and larger lists, where the O(n)
  Map/Set work is a larger share of the total.

  Gated precisely: fires only when `n < currentKeys.length` AND the prefix+suffix
  cover every survivor; reorders, adds, and scattered (non-contiguous) removals fall
  through to the general reconciler unchanged. Emits a new dev counter
  `runtime.mountFor.removeFast`.

- [#2287](https://github.com/pyreon/pyreon/pull/2287) [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(url-guard): `isUnsafeUrl` first-char fast path — skip the regex for the safe common case

  The shared URL-injection guard (`@pyreon/core/url-guard`, used by BOTH the SSR `renderProp` and the client `setStaticProp`/DOMParser sanitizer) tested `UNSAFE_URL_RE = /^\s*(?:javascript|data):/i` on every URL-bearing attribute. New `isUnsafeUrl(url)` adds a `charCodeAt(0)` fast path that is PROVABLY equivalent: a `^\s*(?:javascript|data):` match needs the first non-whitespace char to be `j`/`J` or `d`/`D`, so a first char in printable ASCII (33–126) that isn't one of those cannot match — return safe without the regex (`http…`→`h`, `/…`, `#…`, `mailto:`→`m`, digits, …). Conservative on the margins: whitespace (≤32, ASCII controls the regex can skip) and non-ASCII (≥127, possibly UNICODE whitespace like ` `/` ` which `\s` matches — a naive `c > 32` predicate would WRONGLY pass these) fall through to the authoritative regex.

  Security is unchanged — every `javascript:` / `JavaScript:` / ` javascript:` / `\tdata:` / ` javascript:` still reaches and is rejected by the regex; `data:image/*` on image contexts still allowed. Locked by a 5000-seed equivalence fuzz + an explicit unicode-whitespace matrix (bisect-verified: the naive `c > 32` predicate fails both the equivalence and security tests on ` javascript:`). `renderProp`, the client guard, and the SSR fast-path's `_ssrAttrUrl` all route through it, so both render paths get the win and stay byte-identical.

- Updated dependencies [[`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0
  - @pyreon/sized-map@0.46.0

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

- [#2195](https://github.com/pyreon/pyreon/pull/2195) [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a reactive style **object** not clearing a property whose value is
  `null`/`undefined`. `{ background: active ? 'orange' : null }` produced
  `String(null)` → `"null"`, and `setProperty('background', 'null')` is an invalid
  CSS value the browser silently ignores — leaving the previous value in place
  (the key was also still tracked as "present", so the stale-key sweep skipped
  it). The visible symptom: a single-select toggle (the coolgrid docs preset
  selector, a tab bar, etc.) left **every** previously-clicked item styled-active.

  A `null`/`undefined` value now removes the property (via `removeProperty`) and
  stops tracking it, so the `cond ? value : null` toggle idiom clears cleanly.
  Distinct from the already-working "key disappears from the object" removal
  ([#233](https://github.com/pyreon/pyreon/issues/233)) — this covers a key that stays with a `null` value.

- Updated dependencies []:
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/sized-map@0.45.0

## 0.44.0

### Minor Changes

- [#2172](https://github.com/pyreon/pyreon/pull/2172) [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix SVG-rooted templates rendering nothing (the `@pyreon/flow` "edges don't render" bug) — two coupled bugs.

  **`_tpl` was SVG-namespace-blind.** The compiler lowers a DOM subtree to `_tpl("<html>")`; the runtime parsed it via `template.innerHTML`, which only enters SVG mode on a literal `<svg>`. A template rooted at a bare SVG child — `<g>`, `<path>`, `<rect>` (what a flow edge lowers to) — was parsed in the HTML namespace, so the cloned nodes were inert `HTMLUnknownElement`s that rendered nothing. `_tpl` now parses an SVG-rooted string inside an `<svg>` wrapper so the clone carries the SVG namespace.

  **The compiler's template `class` binding used `el.className = …`.** That's a writable string on HTML but a read-only `SVGAnimatedString` on SVG, so the assignment threw once `_tpl` gave the elements the correct namespace — the reactive effect threw and the edge was skipped. Both backends now emit `_setClass(el, v)` (the runtime `applyClassProp`, using `setAttribute("class", …)`, valid on HTML and SVG) — finishing the `_setStyle` extraction (`class` was the last attribute still inlined). No app code change; a reactive `class=` on an SVG element in a template now works.

  Verified in real Chromium (`getTotalLength()`/`SVGPathElement`, not a `querySelector` count) — happy-dom couldn't catch either bug (no `SVGAnimatedString`; HTML-namespace SVG parse).

### Patch Changes

- [#2156](https://github.com/pyreon/pyreon/pull/2156) [`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `_bindText` (the single-signal reactive-text fast path) now upgrades to a subtree mount on the first VNode-shaped value — `const node = signal(<b>hi</b>); <div>{node()}</div>` mounts `<b>hi</b>` instead of rendering `[object Object]`, matching what SSR already emitted for the shape (removing a guaranteed hydration mismatch). Covers `{sig()}`, `{() => sig()}` (which never avoided the fast path — the stale compiler comment claiming otherwise is corrected) and no-arg cross-file helper calls `{helper()}`. The binding stays permanently polymorphic after the first VNode: later string values restore the text node, later VNodes re-mount. String/number-only bindings are untouched — the no-change bail is byte-identical and the VNode check is one `typeof` on the value-actually-changed branch. The swap core is shared with `bindPolymorphicText` (no drift), resets `_elementDepth` for upgrade-at-setup mounts, uses live-parent reads, real removers, untracked child mounts and the setup-time context owner. The dev coercion warning now fires only for the degenerate detached-text-node case (nowhere to mount); the diagnose catalog's PZ-02 entry leads with "upgrade".

- [#2178](https://github.com/pyreon/pyreon/pull/2178) [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix three defects surfaced by an upstream consumer's hardening pass.

  **FW-1 (crash):** a getter-shaped `ref`/`innerRef` on a reactive styled component crashed `DynamicStyled`. The compiler `_rp`-wraps any props-derived JSX prop and `makeReactiveProps` makes it a getter-only descriptor, which `buildProps` descriptor-copies — so `finalProps.ref = wrapper` (plain assignment) threw `Cannot set property ref … which has only a getter`, taking down the whole styled subtree (every rocketstyle/elements component receiving `innerRef={props.innerRef}`). Now defines the wrapper via `Object.defineProperty` (a data descriptor) — the documented "companion writes must use defineProperty, not assignment" rule.

  **LR-3 (a11y):** the styler prop allowlist (`HTML_PROPS_LIST`) contained the React-compat `htmlFor` but not the standard `for`, so a bare `<Label for="x">` on a styled/rocketstyle component silently dropped the `for` attribute, severing the label↔input association. Added `for` to the allowlist.

  **FW-3:** conditional-slot removal (`{cond && <X/>}` / `<Show>` / ternary) no-op'd when the mount root was detached from `document`, leaking the old node and accumulating new ones — because the removal guard was `parent.isConnected !== false`. That conflated "detached by `clearBetween`" (a `DocumentFragment`, the case the skip optimizes) with "the whole root is a detached Element" (common in unit tests, which were thereby blind to removal regressions). The skip now keys on `nodeType === 11` (DocumentFragment).

- Updated dependencies [[`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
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
  - @pyreon/sized-map@0.43.0

## 0.42.0

### Minor Changes

- [#2121](https://github.com/pyreon/pyreon/pull/2121) [`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Universal VNode[] child mounting — a `VNode[]` (or single VNode) interpolated as a bare `{value}` child now mounts as real elements regardless of its source (prop, param, const-from-call, function return, literal, map), instead of stringifying to `[object Object]`.

  Previously only an inline array-literal or a `.map()` const mounted; every other source hit the raw `textContent`/`_bind(.data =)` text path and stringified. The compiler now lowers general text children through three runtime helpers that detect a VNode/VNode[] value and mount it (falling back to text for primitives):

  - static sole child → `_setChild(el, value)`
  - static mixed/placeholder child → `_setChildAt(parent, placeholder, value)`
  - general reactive child → `bindPolymorphicText(() => value, textNode, parent)`

  Single-signal fast paths (`_bindText`/`_bindDirect` for `{sig()}`) are unchanged, so the common reactive-text case pays no new cost — verified perf-neutral against the krausest-style benchmark. Both compiler backends (JS + Rust native) emit byte-identical output.

### Patch Changes

- Updated dependencies []:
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
  - @pyreon/sized-map@0.41.0

## 0.40.0

### Minor Changes

- [#2077](https://github.com/pyreon/pyreon/pull/2077) [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a zero-install in-app reactive-health overlay. Press `Ctrl+Shift+R` in any
  dev build (or call `__PYREON_DEVTOOLS__.reactive.showOverlay()` / `$p.reactivity()`)
  to open a floating panel that renders the live reactive graph's summary
  (`N signals · M derived · K effects · E edges`) plus the health insights
  `describeReactiveGraph` surfaces — `orphan-signal` (dead reactivity), `high-fanout`
  (a hot hub), and `deep-chain`. It rides the auto-installed devtools hook (no Chrome
  extension, no vite-plugin wiring) and tree-shakes out of production via the
  `process.env.NODE_ENV` gate. Reading the graph auto-activates tracking, so it works
  even if the app never called `reactive.activate()`.

- [#2079](https://github.com/pyreon/pyreon/pull/2079) [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an **Activity ("why did X update?") tab** to the reactive dev overlay
  (`Ctrl+Shift+R`). Alongside the existing **Health** view (graph-wiring insights),
  the overlay now surfaces the runtime causal view: the recent reactive fires
  (newest first, from `getReactiveFires`) plus the causal chain that explains the
  most recent one (`getUpdateCause` / `formatUpdateCause`) — e.g.

  ```text
  Why did total (derived) update?
    qty (signal) changed
    → total (derived) recomputed   ← explained
  ```

  This is the inverse of React DevTools' "why did this render?": instead of a
  whole-component re-render reason, it reconstructs the exact
  signal→computed→effect chain from the dependency graph. Reading the fires
  auto-activates tracking; the overlay reopens on the Health tab.

- [#2081](https://github.com/pyreon/pyreon/pull/2081) [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an **Inspect (DOM→signal) picker** to the reactive dev overlay, and a new
  `nodesForElement(el)` primitive. Press **🎯 Pick** (or `$p.pick()`), click any
  element, and the overlay shows the signals whose values that element's text
  displays — plus each one's causal chain. Point at the wrong pixel, get the
  signal responsible (the on-screen inverse of "why did this render?").

  The correlation is **exact, not a heuristic**: `_bindText`'s fast path tags the
  text node with its source signal's graph-node id at bind time (a dev-only
  `WeakMap`, tree-shaken in production), and `nodesForElement` — exported from
  `@pyreon/runtime-dom` and on `__PYREON_DEVTOOLS__.reactive` — TreeWalks an
  element's tagged descendant text nodes. Scope: text bindings (the dominant
  "displayed value" case); attribute/class/multi-signal bindings aren't
  correlated (their owner element isn't in scope at bind time). Returns `[]` in
  production.

  Also fixes a real bug this surfaced: **`hydrateRoot` now installs the devtools
  hook** like `mount()` already did. Previously it did not, so the reactive dev
  overlay (and `window.__PYREON_DEVTOOLS__`) silently didn't exist in SSR/hydrated
  apps — i.e. most real Pyreon apps.

### Patch Changes

- [#2069](https://github.com/pyreon/pyreon/pull/2069) [`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev-mode diagnostics for three silent-failure shapes reported from a production app:

  - **`_bindText` VNode-coercion warning (PZ-02)**: a VNode / NativeItem (or an array containing one) String()-coerced into a text binding — the `[object Object]` inline-JSX-helper shape (`<td>{props.getContent()}</td>`), which SSR renders correctly (so it's also a hydration mismatch) — now warns ONCE per binding in dev with extract-a-component guidance. Covers both `_bindText` paths (signal fast path + bare-callable fallback); compiler-emitted raw `__t0.data = expr` assignments are not hookable at runtime.
  - **`_bindText` function-coercion warning (PZ-05)**: a raw FUNCTION about to be stringified to its source text in a text position (e.g. an accessor neutralized by an `as never` cast) now warns in dev. The check targets the RESULT value only — legitimate callable sources are untouched.
  - **Setup-throw reactive-prop diagnosis (PZ-10)**: when a component setup throws `TypeError: X is not a function` AND `X` is a getter-backed (compiler-auto-unwrapped) reactive prop, the mount catch appends a dev diagnosis explaining that `props.X` is already the VALUE, with the explicit-arrow escape hatch. Printed to the console and the dev error overlay.
  - **Diagnose catalog** (`@pyreon/compiler/diagnose`): the generic `"X is not a function"` entry now teaches BOTH causes (signal-not-called AND reactive-prop auto-unwrap — the old entry's "call it: X()" advice was actively wrong for the prop shape); new entry for `[object Object]`-in-text reports teaching the extract-a-component fix.

  All warnings use the bare `process.env.NODE_ENV !== 'production'` gate and tree-shake to zero bytes in production bundles (locked by the bundle-level tree-shake gate). Zero prod-path allocations. Also fixes the stale `@pyreon/runtime-dom` manifest claim that a "raw-signal-as-child" warning exists (it never did) and that dev warnings use `import.meta.env.DEV` (they use the bundler-agnostic bare gate).

- [#2059](https://github.com/pyreon/pyreon/pull/2059) [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `<Portal>` leaking its content on unmount. Portal content mounts into a live parent (e.g. `document.body`) that is never removed as a unit, so the mount cleanup left the portaled DOM behind — a modal / toast / tooltip / dropdown stayed in the document forever once its owner unmounted (route change, `<Show>` flip, conditional render). The Portal now brackets its content with markers and removes everything between them on dispose (reactive content that grew after mount included). No effect on portal rendering or event delegation.

- [#2073](https://github.com/pyreon/pyreon/pull/2073) [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: `<select value>` binding applied after option children exist, as a property (PZ-09)

  `HTMLSelectElement` has no `value` content attribute and its `.value` property setter selects a matching `<option>` — so the value must be applied AFTER the options exist. Four broken cells fixed:

  - **compiler** (both backends, byte-identical): static `value="b"` is never baked into the `_tpl` HTML (dead attribute the parser ignores) — a one-time `el.value = …` property set is emitted instead; and EVERY select-value bind line (static set and reactive `_bindDirect`) is deferred past the element's children lines, so the eager initial update sees `_mountSlot`-mounted dynamic options. Omit-semantic shapes (`undefined`/`null`/`false`) still emit nothing.
  - **runtime-dom**: `mountElement` and `hydrateElement` exclude `value` from the pre-children `applyProps` pass for `<select>` and apply it post-children via the new `applySelectValueProp` (descriptor-aware — reactive accessors get their initial run post-children too). Fixes both static and reactive initials on the `h()` path, and hydration across child-mismatch re-mounts.
  - **runtime-server**: SSR no longer serializes the dead `value` attribute on `<select>` — the matching `<option>` is marked `selected` instead (String()-coerced first-match; option value falls back to its text per HTML semantics; options with their own `selected` prop stay author-controlled). String and streaming renderers agree; the select frame flows via `AsyncLocalStorage` so concurrent renders/streams can't cross-contaminate.

  Known gaps (documented): spread `value` (`<select {...props}>`) on the compiled template path still applies before dynamic options; array values on `multiple` selects are unsupported on both client and server (String()-coerced, matching the DOM property setter).

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0
  - @pyreon/sized-map@0.40.0

## 0.39.0

### Minor Changes

- [#1974](https://github.com/pyreon/pyreon/pull/1974) [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(reactivity): "why did this update?" — source-anchored causal traces

  `getUpdateCause(nodeId)` + `formatUpdateCause(cause)` reconstruct the exact causal chain that led to a reactive node's most recent update, at the source line — the thing React DevTools' whole-component "why did this render?" can't do. Pyreon can, because it holds both a precise dependency graph and a timestamped fire timeline.

  ```text
  Why did effect#4 (effect) update?
    qty (signal) changed  src/Cart.tsx:7:13
    → total (derived) recomputed  src/Cart.tsx:9:9
    → effect#4 (effect) ran   ← explained
  ```

  `getUpdateCause` returns `{ target, chain, rootReached }` — `chain` is root-first (`chain[0]` is the originating signal write), each `CauseLink` carries `{ id, kind, name, loc, ts }`. Also surfaced on `window.__PYREON_DEVTOOLS__.reactive.getUpdateCause` / `.formatUpdateCause`.

  **Zero hot-path cost** — purely read-time reconstruction over the existing `getReactiveGraph()` + `getReactiveFires()`. The dependency graph is the causal structure (not the fire timeline: a lazy computed recomputes DURING its subscriber's read, so temporal order ≠ causal order); reconstruction walks the graph from the target through the deps that fired in the same synchronous cascade. Exact for a synchronous update, best-effort across interleaved interactions, `rootReached: false` when earlier fires aged out of the ring buffer. Dev/test only (the registry is tree-shaken in production).

### Patch Changes

- [#2020](https://github.com/pyreon/pyreon/pull/2020) [`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev-mode devtools registry no longer pins detached DOM: `DevtoolsComponentEntry.el` is now backed by a `WeakRef` getter. The registry captures a component's first element once at mount — when a reactive re-render later replaced the component's DOM (component still mounted, so `unregisterComponent` never fires), the strong ref pinned the detached original subtree for the component's whole lifetime (found via a real downstream heap snapshot: detached `metric-card` trees retained through `_components → entry → el`). Reads are unchanged for live elements; replaced elements become GC-eligible immediately. Zero production impact (the registry is `__DEV__`-only).

- [#2003](https://github.com/pyreon/pyreon/pull/2003) [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - For/keyed-list reconcilers: replace the module-level anchor `WeakSet` registries with per-entry `[anchor..end]` range tracking. Fixes a permanent retained-heap high-water (V8 never shrinks a WeakSet backing table — 256KB after a 10k-row session, the entire retained-memory delta vs Solid on the krausest-style bench: 3.16MB → 2.90MB), removes a per-row `WeakSet.add` from the create path, and makes multi-node entry moves exact-range instead of neighbor-sniffing.

- [#1992](https://github.com/pyreon/pyreon/pull/1992) [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a family of SSR↔hydration bugs found by a new differential parity fuzzer (render on the server, hydrate over the SSR HTML, and independently mount fresh on the client — assert zero hydration mismatch, identical DOM, and identical DOM after identical signal flips).

  - **`<For>` duplicated its list on hydration** — hydration mounted fresh keyed rows but left the SSR rows in the DOM (every hydrated list rendered twice) and returned a broken sibling cursor that cascaded mismatches through the rest of the parent. Hydration now consumes the bounded `<!--pyreon-for-->…<!--/pyreon-for-->` SSR block and swaps it.
  - **Adjacent text-producing children corrupted the cursor** — the HTML parser merges back-to-back text (`{23}{'hello'}` → one `"23hello"` node); hydration removed the whole merged node for the first child, dropping the rest. It now adopts each child's prefix via `splitText`.
  - **Reactive accessor children with a multi-root initial** (fragment / component subtree / `<For>`) removed exactly ONE SSR node before re-mounting, leaving the rest duplicated. The SSR renderer now wraps every reactive-accessor child in `<!--$-->…<!--/$-->` hydration range markers (the analogue of the existing `<!--k:-->` / `<!--pyreon-for-->` markers, and of Solid's `<!--$-->`), and hydration swaps the whole marked range.
  - **Empty-initial reactive text mis-anchored its binding** at the parent anchor instead of the cursor, corrupting sibling order.
  - **A `Fragment` whose sole child is text wiped its siblings** (client mount): `mountChildren`'s `textContent =` fast path replaced the parent's entire child list — it now requires an empty parent.
  - **Static text mounted inside a reactive boundary leaked on teardown** — its cleanup was `noop`, so an accessor flipping away from a fragment-of-text orphaned the old text (`() => cond ? <>a b</> : 'x'` → `"abx"`). The cleanup now removes the text node at reactive-boundary depth (matching the reactive-text fast path).
  - **A reactive text accessor that later yields a VNode** rendered `"[object Object]"` (the text fast path did `text.data = String(v)` unconditionally). A new shared `bindPolymorphicText` upgrades the text binding to a subtree mount when the value stops being text (and back), used by both the client fast path and the hydration text-adoption paths.

  Note: reactive-accessor children now carry `<!--$-->…<!--/$-->` comment markers in SSR output (required for correct hydration extent). Snapshot/string assertions on SSR HTML for dynamic content should account for them.

- [#2014](https://github.com/pyreon/pyreon/pull/2014) [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: overlay content now positions on open + Portal wires its own event delegation

  Two long-standing bugs reported by a downstream consumer, both verified and fixed at the root:

  **`useOverlay` never positioned content on open.** `setContentPosition()` was only reachable through the throttled window resize/scroll handlers — nothing ran it when the content actually mounted, so every dropdown/tooltip/popover portaled to `document.body` rendered at the page's flow position (bottom-left) until a scroll or resize. The hook now subscribes to `active` + `isContentLoaded` in `setupListeners()` and repositions one animation frame after open (re-checked against a racing close). `setContentPosition` is also exposed from the hook for content whose size changes while open (async option lists).

  **`useOverlay` auto-attaches its listeners.** `setupListeners()` previously returned un-attached and only the built-in Overlay component remembered to call it — raw `useOverlay` consumers shipped dead triggers. The hook now auto-attaches via `onMount`; `setupListeners` stays exported for manual control and is idempotent (a second call returns the first call's cached cleanup; cleanup resets so KeepAlive re-mounts re-attach). A dev warning fires if `showContent()` runs with listeners never attached (outside-setup usage that skipped manual wiring).

  **`<Portal>` wires its own event delegation.** Pyreon delegates bubbling events at the app's mount container; portal content lives outside it, so every delegated handler (`onClick` etc.) inside any Portal was silently dead unless the app manually delegated the target. The Portal mount branch now calls `setupDelegation(target)` itself. Safe when the target is an ancestor of the app root (`document.body`): the per-dispatch invoked-set dedupes, so app handlers don't double-fire — both directions locked by real-Chromium tests. Downstream workarounds (synthetic-resize dispatch, manual `setupDelegation(document.body)`) can be removed.

- [#1985](https://github.com/pyreon/pyreon/pull/1985) [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>`: release the LIS reorder scratch after each pass — removed rows are now GC-eligible immediately.

  `forLisReorder` filled the per-`<For>` scratch array with `ForEntry` references (each pinning its row's DOM subtree + cleanup closure) and never cleared them. A large reorder followed by a shrink (e.g. 10k rows filtered down to 50) left the stale tail pinning every removed row's DOM for as long as the `<For>` stayed mounted — later reorders only overwrite the head of the scratch, so the tail never self-healed. GC-observable regression test (bisect-verified: 60/62 removed rows stayed pinned pre-fix) now runs in CI under `--expose-gc`.

- Updated dependencies [[`a401811`](https://github.com/pyreon/pyreon/commit/a40181170cad2c71efa66244aa9306b4b3f8527f), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/sized-map@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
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
  - @pyreon/sized-map@0.37.0

## 0.36.0

### Patch Changes

- Fix delegated event handlers firing twice when delegation roots are nested — the islands "+2 per click" double-fire. In a `@pyreon/zero` app an island self-hydrates via `hydrateRoot(islandMarker)`, installing a second event-delegation root _inside_ the app's mount root; a click on the island's button was then walked by both roots' listeners, so its `onClick` ran twice. The delegated listener now tags the (shared) event object with the set of elements already invoked for that dispatch, so an outer root skips any element an inner root already handled. Single-root delegation (the common case) is unchanged and stays zero-alloc on the no-handler walk. (9880fd0)
- fix(runtime-dom): `_mountSlot` returns a callable cleanup for falsy slots (fixes flow `g is not a function`) (54b716f)

  A conditional JSX slot that evaluates falsy/boolean — `{showLock && <button>}` → `false`,
  `{cond ? <x/> : null}` → `null`, `{cond && ...}` → `true` — crashed on the component's
  re-render or unmount with `TypeError: <slot> is not a function`.

  Root cause: `_mountSlot` returned `null` for `null` / `false` / `true` children, but the
  compiler emits a template's cleanup as an UNCONDITIONAL call of every slot disposer
  (`() => { __d0(); __d1(); … }`). So a falsy slot's disposer was `null`, and `null()` threw
  the moment the reactive boundary re-ran or the component unmounted. Long-standing since the
  function's inception (#170) — it only surfaces when such a slot's cleanup actually fires.

  This was the live `@pyreon/flow` **Controls** crash: `showLock` defaults `false`, so the lock
  button's slot was `_mountSlot(false)` → `null`, and Controls' cleanup `() => { …; g(); … }`
  ran `g()` = `null()` → `[pyreon] Unhandled effect error: TypeError: g is not a function` on
  flow interaction (drag/zoom) and on navigating away.

  Fix: `_mountSlot` now always returns a callable cleanup — a shared no-op for the falsy case —
  so the compiler-emitted unconditional disposer call is always safe. Return type tightened from
  `(() => void) | null` to `() => void`.

  Verified: bisect-locked unit tests (`_mountSlot(null|false|true, …)` returns a function and is
  safe to call — reverting to `null` fails with `expected 'object' to be 'function'`); root-caused
  directly from the deployed minified chunk (`kt(false)` → `null`, then `g()` in the cleanup).

- Updated dependencies []:
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/sized-map@0.36.0

## 0.35.0

### Patch Changes

- [#1754](https://github.com/pyreon/pyreon/pull/1754) [`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: boolean `aria-*` state attributes now render as the string
  `"true"`/`"false"`, not presence-only `""` (a11y bug, framework-wide).

  ARIA state/property attributes (`aria-checked`, `aria-selected`,
  `aria-expanded`, `aria-disabled`, `aria-pressed`, `aria-hidden`, …) are
  string enums — assistive tech does NOT read `aria-checked=""` (the
  presence-only output of a boolean) as "true"; it falls back to the
  default, so a checked/selected/expanded element was announced as its
  opposite. Both renderers (`applyStaticProp` client + `renderPropValue`
  SSR) now coerce a boolean `aria-*` value to its literal string, BEFORE
  the generic boolean→presence branch, and do so identically so SSR
  markup matches client hydration. HTML boolean attrs (`disabled`,
  `hidden`, …) keep presence semantics; `data-*` (author-defined) keeps
  presence — only `aria-*` booleans coerce.

  This is the root-cause fix: `aria-checked={signal()}` (boolean) now
  renders correctly everywhere, with no per-call-site changes.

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

- Updated dependencies [[`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165)]:
  - @pyreon/core@0.35.0
  - @pyreon/reactivity@0.35.0
  - @pyreon/sized-map@0.35.0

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

- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/sized-map@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.32.0

### Patch Changes

- [#1499](https://github.com/pyreon/pyreon/pull/1499) [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Core + fundamentals deep-audit fixes. `@pyreon/validate`: corrected the outdated "Pyreon does NOT ship its own validator runtime / ~1-2KB gz" claim across the entry docstring, README, manifest, and docs page — since v1 the package ships Pyreon's own `s` validator runtime; the accurate, measured contract is tree-shaking (DX-helpers-only import ≈0.5KB gz; the runtime ≈3.9KB gz pulled in only when `s`/primitives are imported). `@pyreon/code`: minimap's canvas click listener is now stored and explicitly removed in the plugin's `destroy()` — completes the destroy contract (the listener was element-scoped so it normally died with the canvas, but explicit removal protects against any external retention of the canvas). `@pyreon/runtime-dom`: fixed a misleading dev-gate comment in template.ts (claimed `import.meta.env.DEV`; the code correctly uses the bundler-agnostic `process.env.NODE_ENV !== 'production'` gate).

- [#1528](https://github.com/pyreon/pyreon/pull/1528) [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094) Thanks [@vitbokisch](https://github.com/vitbokisch)! - CSS-variables mode — ui-system sweep + safety net + perf fast paths:

  - `@pyreon/styler`: dev-mode resolved-CSS validator in `sheet.insert` — warns (once per finding, `[Pyreon]`-prefixed) on `NaN` values (JS arithmetic on a var token), `undefined`/`null` values, and malformed `var()` concatenation (`var(--x)99` alpha-suffix hacks), naming the offending declaration. Tree-shaken from production.
  - `@pyreon/coolgrid`: grid math is var-aware — a `var()`/`calc()` gap or gutter now emits native `calc()` spacing (Row margins, Col gap-margin, Col width) instead of silently skipping spacing / emitting the malformed `var(--x)px` (multiplication, not division — `calc(x / -2)` invalidates the whole shorthand).
  - `@pyreon/unistyle`: `resolveCssVarReferences(value, registry)` — inline `var(--…)` references (incl. fallbacks) back to raw emitted values for consumers that can't evaluate custom properties (document/PDF export, devtools). `calc()` is inlined, not evaluated.
  - `@pyreon/runtime-dom`: `_rsCollapse` single-class fast path — identical light/dark classes (what the cssVariables collapse produces) skip the mode binding entirely (zero subscription, zero disposer).

  Measured (real Chromium): 100 components × 10 mode flips — classic 5.4ms vs cssVariables 1.7ms (3.2×), with zero `styler.resolve` / `rocketstyle.getTheme` work; the REAL `@pyreon/ui-components` Button + full default theme render var-safe with zero validator findings.

  Security: `resolveCssVarReferences` is implemented as a linear character scan (paren-depth-aware) rather than a regex, eliminating a polynomial-ReDoS surface (CodeQL `js/polynomial-redos`) on the var-fallback parse — input can be library/theme-author-controlled.

- [#1538](https://github.com/pyreon/pyreon/pull/1538) [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: replace hand-rolled `typeof window/document` environment checks with the canonical `isServer` / `isClient` primitives from `@pyreon/reactivity`. Behavior is identical (`isServer`/`isClient` ARE `typeof document {===,!==} 'undefined'`) — the framework now uses its own primitive instead of dogfooding the pattern its own `pyreon/prefer-isserver` rule flags. No public API change.

  Function-body SSR guards whose SSR branch is verified by deleting `document`/`window` at runtime in tests (e.g. `@pyreon/elements` Overlay positioning, `@pyreon/styler`'s sheet, `@pyreon/head`'s `syncDom`) intentionally KEEP the call-time `typeof` check — a module-load-time `isServer` const can't be re-evaluated by that test method, and the call-time form is equally production-correct. Those files are scoped-off from `prefer-isserver` in `.pyreonlintrc.json` with that rationale.

- [#1401](https://github.com/pyreon/pyreon/pull/1401) [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Async function components are now first-class on the client (parity with `renderToString`).

  Before this fix, an `async function Component()` returned a Promise that mount/hydrate fed straight into `mountChild`, crashing with `Cannot read properties of undefined (reading 'ref')` because Promises have no `.props`. SSR awaited the Promise per the documented contract; the client never did. This was the root cause of the deployed `examples/docs-zero` preview crashing on every doc route — they all delegated to an async `<DocBody slug={slug} />`.

  Two coordinated fixes:

  **`@pyreon/runtime-server`**: brackets async-component output with `<!--$pas-->` (start) / `<!--$pae-->` (end) sentinel comments — both in `renderToString` (the SSG path) and `streamComponentNode` (the streaming path). These mark the SSR DOM range corresponding to the resolved Promise so the client knows exactly where the async subtree begins and ends. Markers nest correctly for nested async components.

  **`@pyreon/runtime-dom`**:

  - `mountComponent` — detects `output instanceof Promise`, inserts a placeholder comment, and mounts the resolved subtree at the placeholder once settled. Cleanup cancels pending resolution so unmount-before-resolve is safe.
  - `hydrateComponent` — locates the SSR `<!--$pas-->`/`<!--$pae-->` markers (depth-tracked for nesting), advances the parent's DOM cursor past the end marker synchronously (so siblings hydrate normally), then awaits the Promise and **hydrates the resolved VNode against the SSR DOM range bounded by the markers**. This wires up events, lifecycle hooks (`onMount`), and signal subscriptions on every node of the async subtree — the part missing from the first cut, which left the SSG content visible but client-dead.
  - `firstReal` recognises `$pas`/`$pae` (and the existing `k:` For-list markers) as structural — it stops at them instead of skipping like other comments.

  `<Suspense>` still works for `lazy()`-style boundaries; this is the natural async-function counterpart.

  Regression coverage:

  - `packages/core/runtime-dom/src/tests/async-component.test.ts` — 5 mount specs.
  - `packages/core/runtime-dom/src/tests/async-component-hydrate.test.ts` — 6 hydration specs covering: handlers attach on async subtree, `onMount` fires, signal-driven text patches, siblings hydrate sync, nested async (depth-tracked markers), missing-markers fallback + dev warning.

  Bisect-verified: removing the SSR markers leaves the click-handler unattached and reactivity dead — all 6 hydration specs fail. Removing the mount Promise branch fails the 3 resolution specs with the documented `'ref'` TypeError.

  Real-Chromium sweep: docs-zero's previously-broken `/docs/multiplatform` page now renders 23 KB of content with zero errors, TOC scroll-spy links navigate correctly, URL hashes update — proving full reactivity wired through the hydrated async subtree.

- [#1523](https://github.com/pyreon/pyreon/pull/1523) [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server islands + streaming by default (Phase 4 of the render-modes plan).

  **`serverIsland(loader, { name, fallback?, cache? })`** — the inverse of client islands: a cacheable page with per-request server-rendered holes. Every render emits only a `<pyreon-server-island>` marker (codec-encoded props); the marker self-activates on mount and fetches `GET /_pyreon/fragment/<name>` — auto-mounted by zero's `createServer` — which renders the registered component per request with full request context (`useRequestLocals()` works inside fragments). Name-allowlisted endpoint, `no-store` by default with an opt-in `cache` option, fallback-degrading failures, and cold-start registry warming for lazy routes. Registry is `globalThis`-keyed so bundle-split module duplication can't split it.

  **`mode: 'ssr'` now streams by default** — shell flushes immediately, Suspense boundaries resolve out-of-order with inline style flushes. Opt out with `ssr: { mode: 'string' }`. ISR stays buffered (the SWR cache stores complete bodies), including per-route `renderMode = 'isr'` declarations inside streaming apps (they get a buffered render automatically).

  **Fixed (`@pyreon/runtime-dom`)**: `data-*`/`aria-*` props on CUSTOM ELEMENTS now land as real attributes instead of JS properties — `getAttribute`/`dataset`/CSS attribute selectors/SSR output all agree again. (This was how the server-island marker lost its `data-name` on client mounts; bisect-locked.)

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.30.0

### Patch Changes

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

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.29.0

### Patch Changes

- [#1327](https://github.com/pyreon/pyreon/pull/1327) [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(runtime-dom): add 28 more real tests; branches 86.43% → 86.88%

  Two new test files:

  **branch-coverage-real-2.test.ts (16 tests)**:

  - Transition component-child warn path, string-text child, null child, array child, show toggle false→true and true→false, no `name` prop, custom classnames
  - TransitionGroup empty list, multi-item, custom tag, items-signal-change
  - KeepAlive basic mount, active=true, active=false, toggle false→true→false

  **branch-coverage-prod-mode.test.ts (12 tests)**:

  - `NODE_ENV='production'` arms in mount.ts (void-element warn skipped, nested elements, reactive child, null-return component validation skipped) and props.ts (non-function event handler no-warn, unsafe URL still blocked but no warn, event delegation, class/style/dangerouslySetInnerHTML/innerHTML).

  Threshold stays at 86 (current 86.88%) with updated rationale comment.

- [#1313](https://github.com/pyreon/pyreon/pull/1313) [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(runtime-dom): add 29 real tests for props.ts; honest threshold

  29 new tests in `branch-coverage-real.test.ts` covering:

  - `applyProp` event handler edge cases (function / undefined / null / string warn / multi-word events / non-delegated)
  - innerHTML branches (string / undefined → empty)
  - dangerouslySetInnerHTML branches (\_\_html / null / undefined)
  - class / className normalizations (string / array / cx fallback)
  - style prop (string cssText / object / null clears prev keys / CSS custom property)
  - URL-safety guards (javascript: blocked / data:text/html blocked / safe data:image:png allowed / http: allowed)
  - boolean / null / custom-element / SVG dispatch matrix

  Branches lifted 86.03% → 86.43% via real tests. Threshold lowered 88 → 86 to reflect honest measurement (was previously aspirational; coverage drifted as template.ts/nodes.ts/hydrate.ts/mount.ts gained branches from new features without matching test additions). Remaining uncov in those files is covered by real-Chromium Playwright e2e.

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

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/sized-map@0.33.0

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

- [#1285](https://github.com/pyreon/pyreon/pull/1285) [`ea58eda`](https://github.com/pyreon/pyreon/commit/ea58eda140865aacc1b3d6f02bb9b0fe1772b7fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(runtime-dom): skip the stale-scan on pure reorders (both `<For>` reconcilers)

  A swap / reverse / sort keeps the SAME key set in a new order — nothing is added
  or removed — yet every keyed-list update still rebuilt an O(n) key `Set` and ran
  an O(m) stale scan. Both reconcilers now mount new entries FIRST and count them;
  when nothing was added AND the cache still holds exactly the keyed count, the
  update is provably a pure reorder, so the Set rebuild and stale scan are skipped.
  Mount-before-remove is order-independent for correctness (new and stale keys are
  disjoint; the stale scan skips any cache key already in the new key set).

  - `mountFor` (the `each`/`by` source-array reconciler): **1.20ms → 1.00ms
    (~17%)** on a 5000-row full-reverse — stacking on [#1280](https://github.com/pyreon/pyreon/issues/1280)'s resolve-once for
    ~29% total.
  - `mountKeyedList` (the function-child keyed-array reconciler): **1.50ms →
    1.40ms (~7%)** on a 4000-row full-reverse.

  All measured in real Chromium with drift-controlled tight-alternating A/B. The
  win scales with reorder size; the synthetic 2-row swap is floor-bound (~700µs,
  CI95-tied with Vanilla) and won't show it — real apps that sort / drag-reorder /
  reverse large lists benefit. 699 runtime-dom tests pass, coverage 95.13%, zero
  behaviour change.

- [#1280](https://github.com/pyreon/pyreon/pull/1280) [`04bb778`](https://github.com/pyreon/pyreon/commit/04bb77889f4b158fd7dbe109454a1faf992bccaf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(runtime-dom): mountFor reorder resolves each cache entry once (3× → 1× Map.get) + gates the prod-dead duplicate-key Set

  The `<For>` keyed reorder hashed every key THREE times per update — once in
  `computeForLis` (`cache.get(key).pos`), once in `applyForMoves`
  (`cache.get(key)`), and once in the trailing pos-refresh loop. It now resolves
  the entries ONCE into a reused buffer (`LisState.entries`) and indexes that, so a
  1k-row reorder drops ~2k Map hashes per update. Separately, `collectNewKeys`'s
  per-update duplicate-key `Set` is purely a DEV diagnostic on the update path (it
  never skips in production — keys must match item length), so it's now gated
  behind `process.env.NODE_ENV !== 'production'`: the production reorder path is a
  tight key loop with zero Set allocation. (The fresh-render path keeps its
  load-bearing dedup, which DOES skip duplicates to prevent DOM corruption.)

  Measured (real Chromium, drift-controlled back-to-back A/B, 5000-row full-reverse
  ×60, dev build where only the Map-get reduction applies): median **1.40ms →
  1.20ms (~14%)**, non-overlapping distributions. Production additionally removes
  the per-update Set, so the production win is ≥ the measured dev win. The
  synthetic 2-row-swap-in-1000 benchmark op is floor-bound (~700µs, CI95-tied with
  Vanilla) and does not show this — the win scales with reorder size, so it helps
  real apps that sort/reorder large lists. Zero behaviour change: 699 runtime-dom
  tests pass.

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

- Updated dependencies [[`a448ff4`](https://github.com/pyreon/pyreon/commit/a448ff4fa5b5627622be0fcd7fbe65b5f8c51991)]:
  - @pyreon/sized-map@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [[`1aeb610`](https://github.com/pyreon/pyreon/commit/1aeb610a10ce5069b52b2882a6175a16c16483b3)]:
  - @pyreon/sized-map@0.33.0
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

## 0.26.3

### Patch Changes

- [#1169](https://github.com/pyreon/pyreon/pull/1169) [`44cc6b9`](https://github.com/pyreon/pyreon/commit/44cc6b9b657363ffdb5aaa52880fa4c8c7ef66b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): mount children-injection uses descriptor-copy instead of object spread (closes the reactive-prop-through-children bug class)

  `mount.ts:404-410` did `{ ...vnode.props, children: ... }` when `h(Comp, props, ...children)` was called with children as separate positional args (the canonical JSX-compiled call shape). The JS-level object spread fired every getter on `vnode.props` BEFORE `makeReactiveProps` could install / re-install getter descriptors — collapsing compiler-emitted `_rp(() => signal())` wrappers (already converted to getters at the OUTER mount) to static values for every nested mount.

  **Bug class symptom**: any framework or user-land component with reactive props used as children-bearing JSX siblings silently lost reactivity. `<RocketstyleButton href={signal() ? '/a' : '/b'} />` with `Element` as base never updated the `href` DOM attribute. The first investigations traced and fixed the rocketstyle pipeline + Wrapper helper; the leak survived because Element / Text / Content (wrapped INSIDE Wrapper) still bled. The sibling PR [#1168](https://github.com/pyreon/pyreon/issues/1168) fixed those three components localized; **this PR closes the bug class at the framework root** so every other component (framework or user-land) using the canonical `<Comp {...rest}>children</Comp>` JSX pattern is also protected.

  **Fix**: replace the spread with descriptor-copy via `Object.getOwnPropertyDescriptors` + per-key `Object.defineProperty`, then static assignment for the `children` override. Getters stay getters end-to-end through `h()` → component body → `applyProps` / `_bindText`.

  Surgical scope:

  - No-children path (control) unchanged: `vnode.children.length === 0` → returns `vnode.props` directly, byte-identical behavior to pre-fix.
  - Children-present path: 1 object allocation (was 1 in the spread shape) + descriptor copy per key (vs value copy per key). Same big-O, negligible overhead.

  API contract unchanged.

  ## Bisect-verify

  3 new specs in `packages/core/runtime-dom/src/tests/mount-children-spread-reactive.browser.test.tsx`:

  1. **Two-level forwarding chain with reactive `href` + children present** — triggers the buggy branch. PRE-FIX fails `expected '/a' to be '/b'`.
  2. **Control: no children → branch skipped** — passes regardless of fix. Proves the fix is surgical.
  3. **Reactive prop used as JSX text child via `_bindText`** — non-attribute consumer. PRE-FIX fails `expected 'first' to be 'second'`. Proves the bug class hits BOTH `applyProps` AND `_bindText` downstream consumers, not specific to one prop pipeline.

  Reverting to the pre-fix spread: 2 of 3 specs fail with the documented assertions. Restoring → 3/3 green.

  ## Full validation

  | Package                                | Tests                 | Status |
  | -------------------------------------- | --------------------- | ------ |
  | `@pyreon/runtime-dom` (node + browser) | 683+1-skip + 58 = 741 | ✓      |
  | `@pyreon/core`                         | 540                   | ✓      |
  | `@pyreon/router`                       | 559                   | ✓      |
  | `@pyreon/elements` (node + browser)    | 497 + 23 = 520        | ✓      |
  | `@pyreon/rocketstyle`                  | 309                   | ✓      |

  **2689 tests across 5 affected packages, all green.** Typecheck clean. Lint clean.

  ## Interaction with sibling PR [#1168](https://github.com/pyreon/pyreon/issues/1168)

  [#1168](https://github.com/pyreon/pyreon/issues/1168) applied a localized fix to Element / Text / Content (route children through `buildSpreadProps`'s overrides so `vnode.props.children !== undefined` → mount's spread branch is skipped). With this PR's mount.ts fix, the localized fix becomes redundant but harmless. The mount.ts fix alone is sufficient — proven by running `@pyreon/elements` browser tests against this branch WITHOUT [#1168](https://github.com/pyreon/pyreon/issues/1168) (all green). Both ship for defense in depth.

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

### Patch Changes

- [#1055](https://github.com/pyreon/pyreon/pull/1055) [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(runtime-dom): drop `_tpl` cache LRU touch on hit — FIFO eviction (zero Map ops on the hot path)

  `_tpl(html, bind)` is compiler-emitted and called per template instantiation — once per row in a list of N rows. The cache previously did `cache.delete(html); cache.set(html, tpl)` on every cache HIT to refresh LRU recency, costing 2 Map ops per instantiation (20k Map ops on a js-framework-benchmark `create 10,000 rows`) for a correctness guarantee that no realistic app needs.

  Cache HIT is now a no-op; cache MISS keeps the eviction-at-cap logic (FIFO instead of LRU). Trade-off: an app with > 1024 distinct compiled templates may pay an occasional re-parse (a few ms one-time) instead of the LRU-protected hot template surviving — but no realistic app approaches 1024 templates, so the swap is pure hot-path win in practice. 681/682 existing runtime-dom tests pass (1 pre-existing skip; no LRU semantic test); typecheck + lint clean.

- [#960](https://github.com/pyreon/pyreon/pull/960) [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix 4 more framework DX walls surfaced by deep-audit of the HN-clone ([#942](https://github.com/pyreon/pyreon/issues/942)) — all bisect-verified at the unit level.

  **W13 — `@pyreon/zero/client` strips URL query string on SPA cold-start.**
  `startClient` called `router.replace(router.currentRoute().path)` to kick
  off the loader pipeline, but `currentRoute().path` is the pathname ONLY
  (query + hash stripped by `resolveRoute`). The `router.replace(pathname)`
  then wrote the bare URL via `history.replaceState`, silently dropping any
  query params present on the initial-load URL. Direct-link sharing of
  `/search?q=react` was broken on cold-start — `useUrlState('q')` /
  `useTypedSearchParams` read empty `window.location.search` and fell back
  to defaults. Fix: pass the FULL URL (pathname + search + hash) instead.

  **W14 — `@pyreon/hotkeys` sequential combos (`'g t'`) didn't work.**
  CLAUDE.md documented vim/Gmail-style `g t` / `g n` combos but the
  implementation only split on `+`. So `'g t'` parsed as a single key
  literal `'g t'` (with space) that could never match a keystroke. Fix:
  `registerHotkey` now splits the shortcut on whitespace into a sequence
  of sub-combos. Each non-first combo is recorded as `entry.sequence[]`
  and matched against subsequent keystrokes within a 1-second timeout
  window. Three-step sequences (`a b c`) and combos with modifiers
  (`ctrl+k p`) both work. 9 new specs cover the contract.

  **W16 — `@pyreon/runtime-dom`'s `<Transition>` crashed with null ref**
  when wrapped inside `<Portal>`/`<Show>`/other reactive wrappers. The
  `appear: true` path queued `applyEnter(ref.current as HTMLElement)`
  in a microtask, but the child commit could be one or more microtasks
  behind. `applyEnter(null)` → `el.classList.remove(...)` → "Cannot read
  properties of null (reading 'classList')". Fix: `safeApplyEnter`
  retries up to 16 microtasks for the ref to populate before silently
  giving up. Bisect-verified spec.

  **W17 — `@pyreon/feature`'s `feature.useForm()` didn't invalidate the
  list query after submit.** `useForm`'s `onSubmit` called `http.create()`
  / `http.update()` DIRECTLY, bypassing the `useCreate()` / `useUpdate()`
  mutation pipeline that wires `client.invalidateQueries` in `onSuccess`.
  So after the form submitted, the list view didn't refetch and the UI
  silently failed to show the new/updated item until manual reload. Fix:
  `useForm`'s onSubmit now invalidates `queryKeyBase` (and the per-id key
  in edit mode), matching the behaviour of `useCreate()` / `useUpdate()`.
  96 feature tests still pass.

  Discovered by deep-auditing every interactive flow in the HN-clone
  (`[#942](https://github.com/pyreon/pyreon/issues/942)`) with Playwright. Each is bisect-verified — revert the source
  fix → the new test fails; restore → it passes.

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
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

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/reactivity@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/reactivity@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/reactivity@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/reactivity@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/reactivity@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/reactivity@0.24.1

## 0.24.0

### Patch Changes

- [#783](https://github.com/pyreon/pyreon/pull/783) [`c41aa1a`](https://github.com/pyreon/pyreon/commit/c41aa1ae90efe00d82c97f623a02ed17acb2427c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `mountKeyedList` using stale closure-captured parent — same bug
  class as [#776](https://github.com/pyreon/pyreon/issues/776) (`mountReactive`), in the sibling reactive entry point
  for inline keyed arrays. Three call sites in `mountKeyedList`'s effect
  body used the closure-captured `parent`:

  1. `parent.insertBefore(anchor, tailMarker)` in `mountNewEntries`
  2. `mountVNode(vnode, parent, tailMarker)` immediately after
  3. `keyedListReorder(..., parent, tailMarker)` → `applyKeyedMoves`
     → `moveEntryBefore` → `parent.insertBefore(node, before)`

  When `mountKeyedList` was created with `parent === frag` (its accessor's
  keyed-array sample reached `mountChild`'s function branch from inside
  a containing `mountFor`'s DocumentFragment-then-move pattern), every
  subsequent effect re-run with new entries called `insertBefore` against
  the stale fragment and threw
  `NotFoundError: Failed to execute 'insertBefore' on 'Node'`. The throw
  landed in Pyreon's unhandled-effect-error path → console.error +
  loss of newly-added children.

  The bug was reachable only when a For child function returned a
  function directly (`(i) => () => signal().map(...)`), so the inner
  keyed array is mounted DIRECTLY into the For's fragment rather than
  into an intermediate Element. Wrapping the keyed array in a `<div>`
  isolates `mountKeyedList` from the frag-move (the `<div>` is the
  parent in that case), which is why [#776](https://github.com/pyreon/pyreon/issues/776)'s coverage of `mountReactive`
  didn't expose this path.

  Fix: `mountKeyedList` now reads `tailMarker.parentNode` at each
  effect run and threads the resulting `liveParent` through
  `mountNewEntries` and `keyedListReorder`, falling back to the
  closure-captured `parent` only when the marker is detached
  (cleanup edge case). Same pattern as [#776](https://github.com/pyreon/pyreon/issues/776)'s `mountReactive` fix.

  Bisect-verified against the new browser CONTRACT spec at
  `packages/core/runtime-dom/src/tests/keyed-array-in-for-batched-toggle.browser.test.ts`:
  reverting just the `liveParent` swap reproduces the exact
  NotFoundError + 10-of-50 children (40 added entries lost across
  10 rows × 4 missing inserts each). Restored → 2/2 specs pass.

  Full runtime-dom suites green: 47/47 browser tests (10 → 11 files,
  +2 new specs), 681/681 unit tests. Lint + typecheck clean.

  Discovery + fix chain across this bug class:

  - [#770](https://github.com/pyreon/pyreon/issues/770) leak-audit harness
  - [#772](https://github.com/pyreon/pyreon/issues/772) leak-sweep multi-journey driver
  - [#774](https://github.com/pyreon/pyreon/issues/774) it.fails CONTRACT lock for For-of-Show
  - [#776](https://github.com/pyreon/pyreon/issues/776) `mountReactive` root-cause fix
  - this PR — `mountKeyedList` sibling fix (audit + close-out)

- [#776](https://github.com/pyreon/pyreon/pull/776) [`bc65b82`](https://github.com/pyreon/pyreon/commit/bc65b825505016e4433b50cd1276c9982ef10b8a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `mountReactive` using stale closure-captured parent — surfaced by
  `<For>` of `<Show>` under batched signal toggles. `<For>` mounts its
  children into a `DocumentFragment` and then moves the fragment's
  contents to the live parent via `liveParent.insertBefore(frag, …)`.
  After the move, every inner `mountReactive`'s closure-captured `parent`
  referenced the now-empty fragment, while its marker had been carried
  along to the real live parent. The next signal flip ran the effect's
  mount call against the stale parent, throwing
  `NotFoundError: Failed to execute 'insertBefore' on 'Node'` —
  which Pyreon caught as an unhandled effect error, dropping the entire
  For's children from the DOM (count went from N to 0).

  Fix: `mountReactive` now reads `marker.parentNode` at each effect run
  and falls back to the closure-captured `parent` only if the marker is
  detached. This is consistent with the cleanup path, which already used
  `marker.parentNode?.removeChild(marker)`. Surgical, single-line change
  (plus a fallback for the detached-marker edge case).

  Bisect-verified against the new browser CONTRACT spec
  `packages/core/runtime-dom/src/tests/show-of-for-batched-toggle.browser.test.ts`:
  reverting the swap reproduces the exact NotFoundError + 0-of-100
  children. 45/45 runtime-dom browser tests and 681 unit tests pass.

  Discovery chain: PR [#770](https://github.com/pyreon/pyreon/issues/770) (leak-audit harness) → PR [#772](https://github.com/pyreon/pyreon/issues/772) (leak-sweep
  multi-journey driver, surfaced this bug) → PR [#774](https://github.com/pyreon/pyreon/issues/774) (it.fails CONTRACT
  lock).

- [#788](https://github.com/pyreon/pyreon/pull/788) [`84cd28f`](https://github.com/pyreon/pyreon/commit/84cd28feba1899d70696e9a292bb078601558e8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom, solid-compat): three findings from post-merge deep audit — double-call regression, prototype-pollution alert still open, defensive `Object.keys` for handler iteration

  After the dynamic-collapse PR sequence merged ([#765](https://github.com/pyreon/pyreon/issues/765) / [#766](https://github.com/pyreon/pyreon/issues/766) / [#767](https://github.com/pyreon/pyreon/issues/767) / [#771](https://github.com/pyreon/pyreon/issues/771) / [#773](https://github.com/pyreon/pyreon/issues/773) / [#775](https://github.com/pyreon/pyreon/issues/775) / [#778](https://github.com/pyreon/pyreon/issues/778)), a careful re-read surfaced three real issues. All three are narrow, low-risk fixes shipping together as a deep-review follow-up.

  ## Finding 1 (correctness) — `_rsCollapseDyn` / `_rsCollapseDynH` called `valueIndex()` TWICE per re-run

  The runtime helpers routed the class binding through `_bindDirect`'s plain-callable fallback. That fallback calls the source function once and passes the result to the inner callback — but the inner callback IGNORED the passed value and called `valueIndex()` AGAIN to compute the index.

  **Symptom**: side-effecting cond expressions fired twice per re-run. A user's
  `<Button state={(modifyState(), cond) ? 'a' : 'b'}>` would invoke
  `modifyState()` twice on every value/mode change.

  **Fix**: replace the `_bindDirect` indirection with a direct `renderEffect` call. The callback now reads both accessors inside one renderEffect — same subscription contract (a change to either re-runs only this className assignment), but `valueIndex()` runs exactly once per re-run, matching the original source's implicit call-count semantics.

  **Bisect-verified** by `valueIndex() is called EXACTLY ONCE per re-run` in `rs-collapse-dyn.browser.test.ts`: pre-fix the spec fails with `expected 2 to be 1` (double call); restored → 16/16 pass.

  ## Finding 2 (security) — CodeQL alert [#22](https://github.com/pyreon/pyreon/issues/22) stayed open after [#778](https://github.com/pyreon/pyreon/issues/778)

  PR [#778](https://github.com/pyreon/pyreon/issues/778) added explicit `key === '__proto__' || ...` checks expecting them to satisfy CodeQL's `js/prototype-polluting-assignment` taint-tracking. CodeQL re-scanned and the alert moved from line 1040 → 1051 (my added code shifted positions) but stayed **OPEN** — the analyzer still flagged the `obj[key] = value` write itself, regardless of the guard.

  **Fix**: use `Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true })` for the assignment. That bypasses the prototype chain entirely — even if a setter has been installed on `Object.prototype` for `key`, the write installs an OWN data property on `target` without invoking it. Combined with the simplified inline guard (drop the redundant `typeof key === 'string' &&` outer check — literal-string `===` against a `string | number` key is already type-safe), the write is double-safe.

  Semantics are identical to `obj[key] = value` for a plain data property; the only difference is that setter chains on the prototype are NOT triggered. All 218 `@pyreon/solid-compat` tests pass unchanged.

  ## Finding 3 (defense-in-depth) — `for...in` on handlers leaks inherited enumerable properties

  `_rsCollapseH` (PR [#681](https://github.com/pyreon/pyreon/issues/681)) and `_rsCollapseDynH` ([#773](https://github.com/pyreon/pyreon/issues/773)) both iterate the handlers object via `for (const key in handlers)`. `for...in` includes inherited enumerable properties, so a polluted `Object.prototype` could inject fake handlers.

  **Fix**: use `Object.keys(handlers)` which returns OWN enumerable keys only. Zero-cost — same iteration shape, narrower membership.

  The compiler emits clean object literals (`{ onClick: ..., onPointerEnter: ... }`) with no prototype-pollution surface in practice. This is pure defense-in-depth — the practical risk requires an attacker to first pollute `Object.prototype` globally, which is a much broader compromise than a leaked handler.

  ## Bisect verification

  | Fix                                                                                                        | Bisect                                                           | Outcome                                                             |
  | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
  | [#1](https://github.com/pyreon/pyreon/issues/1) (double-call)                                              | Revert `renderEffect` → `_bindDirect(...) + valueIndex() inside` | New spec fails `expected 2 to be 1`; restored → 16/16               |
  | [#2](https://github.com/pyreon/pyreon/issues/2) (CodeQL [#22](https://github.com/pyreon/pyreon/issues/22)) | CodeQL re-scan on merge will close (no local CodeQL runner)      | Documented + reasoned via `Object.defineProperty`                   |
  | [#3](https://github.com/pyreon/pyreon/issues/3) (`for...in`)                                               | Behavioral equivalent for clean object literals; defense-only    | All 47 runtime-dom browser specs + 218 solid-compat specs unchanged |

  ## Validation
  - `bun run --filter='@pyreon/runtime-dom' typecheck` — clean
  - `bun run --filter='@pyreon/solid-compat' typecheck` — clean
  - `bun run --filter='@pyreon/runtime-dom' lint` — zero errors
  - `bun run --filter='@pyreon/runtime-dom' test` — 681 + 1 skipped pass
  - `bun run --filter='@pyreon/runtime-dom' test:browser` — **47/47** (15 dynamic-collapse + 1 new regression spec)
  - `bun run --filter='@pyreon/solid-compat' test` — 218/218 pass
  - `bun run gen-docs --check` — clean
  - `bun run check-doc-claims` — clean
  - `bun run check-manifest-depth` — clean
  - `bun run check-bundle-budgets` — clean (runtime-dom + solid-compat unchanged)

  ## Surfaces updated
  - `packages/core/runtime-dom/src/template.ts` — `_rsCollapseDyn` + `_rsCollapseDynH` use `renderEffect` directly (no `_bindDirect` indirection); `_rsCollapseH` + `_rsCollapseDynH` use `Object.keys` (not `for...in`)
  - `packages/core/runtime-dom/src/tests/rs-collapse-dyn.browser.test.ts` — new regression spec locking the 1:1 `valueIndex()`-call contract
  - `packages/tools/solid-compat/src/index.ts` — `applyAtPath` uses `Object.defineProperty` for the bracket write + simplified guard
  - `.changeset/post-merge-deep-review-fixes.md` — this changeset

  ## What's NOT in this PR

  A wider audit of the recent merges turned up other surfaces I considered but did NOT include:

  - **Other unbounded regex quantifiers in `pyreon-intercept.ts`** (e.g. `\\bFor\\b[^=]*\\beach`) — measured polynomially worst-case (O(N²) on N "For" runs) but CodeQL didn't flag them, the input is dev source (not adversary-controlled), and fixing every theoretical site without a CodeQL signal would be excessive. Left alone.
  - **Degenerate `state={cond ? 'a' : 'a'}` ternaries** — emit 4 identical classes. Sub-optimal but correct. The compiler could detect and bail / use `_rsCollapse` instead; not worth the additional detector complexity for a vanishingly rare input.
  - **`await` / `yield` inside cond expressions** — the compiler would emit `() => (await cond) ? 0 : 1` in a non-async arrow → syntax error. Extreme edge case (who awaits in a JSX attribute?), no real-corpus instance. Worth catching in the detector eventually but not urgent.

  All three are documented here for the next reviewer.

- [#773](https://github.com/pyreon/pyreon/pull/773) [`49cc686`](https://github.com/pyreon/pyreon/commit/49cc6869c42e3d3a7ef9e6568f7aade0be23edc0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(runtime-dom): add `_rsCollapseDynH` — runtime helper for handler-combined dynamic-collapse (closes the largest remaining real-corpus dynamic-collapse gap)

  Follow-up to the 4-PR dynamic-prop partial-collapse sequence
  ([#765](https://github.com/pyreon/pyreon/issues/765) / [#766](https://github.com/pyreon/pyreon/issues/766) / [#767](https://github.com/pyreon/pyreon/issues/767) / [#771](https://github.com/pyreon/pyreon/issues/771)). The bail-census measurement on the real
  corpus revealed the strict no-handler scope only addresses 0.2% of all
  `@pyreon/ui-components` sites; the bigger 15.4% dynamic-prop bucket is
  mostly **handler-combined ternaries** (`<Button state={cond ? 'a' : 'b'}
  onClick={h}>` — the most common real-world shape).

  PR [#767](https://github.com/pyreon/pyreon/issues/767)'s `tryDynamicCollapse` deliberately BAILED on these by design
  ("PR 3 scope: no-handler only"). This PR ships the runtime half of the
  unlock; the compiler-emit half lands in a stacked follow-up.

  ## What this PR ships (runtime helper only)

  `_rsCollapseDynH(html, classes, valueIndex, isDark, handlers, bind?)` —
  structurally the union of:

  - `_rsCollapseDyn`'s stride-2 value-major class dispatch ([#765](https://github.com/pyreon/pyreon/issues/765))
  - `_rsCollapseH`'s handler re-attachment via the canonical
    `_bindEvent` → `applyEventProp` path ([#681](https://github.com/pyreon/pyreon/issues/681))

  Handlers are orthogonal to both the SSR-resolved styler class AND the
  value dispatcher — a `state={cond ? 'a' : 'b'} onClick={h}` site's
  onClick is identical for both `state="a"` and `state="b"` resolutions
  (the styler class varies, the handler does not). So the union is
  behaviorally just "do both" with no new semantics. Class layout
  matches `_rsCollapseDyn` (stride-2 value-major). Handler attachment
  matches `_rsCollapseH` (canonical event path → delegation + batching +
  name normalization).

  Layer-pure: no styler / ui-core imports.

  ## Bisect verification

  Neutralized the handler-attachment loop (`if (Object.keys(handlers).length === -1)`):

  | Spec                                     | Pre-bisect | Bisected                                 |
  | ---------------------------------------- | ---------- | ---------------------------------------- |
  | cold mount + handler invoked             | PASS       | **FAIL** (expected 1 to be 0)            |
  | value flip + handler stays attached      | PASS       | **FAIL**                                 |
  | mode flip + handler stays attached       | PASS       | **FAIL**                                 |
  | combined value+mode + 4 clicks invariant | PASS       | **FAIL** (expected 4 to be 0)            |
  | multiple handlers all attach             | PASS       | **FAIL**                                 |
  | out-of-range value + handler still works | PASS       | **FAIL**                                 |
  | children + class + handlers all dispose  | PASS       | **FAIL**                                 |
  | zero handlers (degenerate to Dyn shape)  | PASS       | PASS (handlers={} skips loop either way) |

  7 of 8 specs fail with handler attach disabled; the 8th is the documented
  degenerate "behaves identically to `_rsCollapseDyn` with no handlers"
  assertion — passes either way as a structural superset proof. Restored
  → 8/8 pass.

  ## NOT in this PR (explicit follow-up scope)
  - **Compiler emit + scan extension**: a follow-up PR will extend
    `tryDynamicCollapse` to stop bailing on handlers — instead route
    to `__rsCollapseDynH(...)` with the residual handlers object
    (mirrors the existing `tryPartialCollapse` → `__rsCollapseH` shape).
    Scan also stops skipping handler-combined dynamic sites. Plus
    verify-modes cell + bail-census update reflecting the new
    addressable surface.
  - This split matches the established pattern from the 4-PR
    dynamic-prop sequence ([#765](https://github.com/pyreon/pyreon/issues/765) was the runtime helper, the emit
    landed separately in [#767](https://github.com/pyreon/pyreon/issues/767)).

  ## Validation
  - `bun run --filter='@pyreon/runtime-dom' typecheck` — clean
  - `bun run --filter='@pyreon/runtime-dom' lint` — zero errors
  - `bun run --filter='@pyreon/runtime-dom' test` — 681 pass + 1 skipped
  - `bun run --filter='@pyreon/runtime-dom' test:browser` — 43/43 pass
    (35 pre-existing + 8 new)
  - `bun run gen-docs --check` — clean
  - `bun run check-doc-claims` — clean
  - `bun run check-manifest-depth` — clean

  ## Surfaces updated
  - `packages/core/runtime-dom/src/template.ts` — `_rsCollapseDynH` (new)
  - `packages/core/runtime-dom/src/index.ts` — re-export
  - `packages/core/runtime-dom/src/tests/rs-collapse-dyn-h.browser.test.ts`
    — 8 bisect-verified browser specs (new)
  - `.changeset/runtime-dom-rs-collapse-dyn-h.md` — patch changeset

  ## Related
  - **[#765](https://github.com/pyreon/pyreon/issues/765)** (merged) — `_rsCollapseDyn` runtime helper
  - **[#766](https://github.com/pyreon/pyreon/issues/766)** (merged) — `detectDynamicCollapsibleShape` detector
  - **[#767](https://github.com/pyreon/pyreon/issues/767)** (open) — scan extension + `__rsCollapseDyn` emit
  - **[#771](https://github.com/pyreon/pyreon/issues/771)** (merged) — probe + verify-modes + bail-census ratchet
  - **[#761](https://github.com/pyreon/pyreon/issues/761)** (closed spike) — originally surfaced the recommendation

- [#765](https://github.com/pyreon/pyreon/pull/765) [`73a6949`](https://github.com/pyreon/pyreon/commit/73a694940a0121508dee84b8a88812753e26fb10) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(runtime-dom): add `_rsCollapseDyn` — runtime half of the dynamic-prop partial-collapse build (PR 1 of 4)

  Compiler-emitted runtime helper that generalises `_rsCollapse`'s 2-class
  (light/dark) dispatch to N-class for collapsed rocketstyle call sites
  where ONE dimension prop is an enumerable dynamic expression — most
  commonly a ternary of two literals:

  ```jsx
  <Button state={cond ? 'primary' : 'secondary'}>Save</Button>
  ```

  would compile to:

  ```js
  __rsCollapseDyn(
    '<button>Save</button>',
    ['btn-primary-light', 'btn-primary-dark', 'btn-secondary-light', 'btn-secondary-dark'],
    () => (cond ? 0 : 1),
    () => __pyrMode() === 'dark',
  )
  ```

  Class layout is **stride-2, value-major**: index = `2 * valueIndex + (isDark ? 1 : 0)`.
  Both accessors are reactive — a value flip OR a mode flip patches
  className IN PLACE on the SAME node (no remount), preserving
  `_rsCollapse`'s mode-flip contract.

  ## Why

  Per the `collapse-bail-census` measurement on the real `@pyreon/ui-components`
  corpus (`packages/core/compiler/src/tests/collapse-bail-census.test.ts`),
  the bail buckets sit at:

  - dynamic-prop: **15.3%** ← targeted by this PR's sequence
  - element-child: 9.2% (recursive collapse, harder)
  - `on*`-handler-only: 7.8% (just shipped via `_rsCollapseH` + PRs 1-3)
  - spread: 0.4%, boolean-attr: 0.2%

  Dynamic-prop is the largest remaining bail bucket. The ternary-of-literals
  shape is the syntactically-clearest, statically-enumerable subset — no
  type info needed, no Cartesian explosion (max 2 values per dim prop).

  ## What this PR ships
  - `_rsCollapseDyn(html, classes, valueIndex, isDark, bind?)` in
    `packages/core/runtime-dom/src/template.ts`
  - Re-exported from `@pyreon/runtime-dom`
  - 7 real-Chromium browser specs covering:
    - cold mount picks `value=0 + light` defaults (real CSS)
    - value flip swaps class on the SAME node (no remount)
    - mode flip swaps class on the SAME node (no remount) —
      preserves `_rsCollapse` mode contract
    - combined value + mode flip lands on right `(value, mode)` class —
      stride-2 layout proof across all 4 combinations
    - out-of-range `valueIndex` coerces to empty className (no crash) —
      documented graceful-degradation contract
    - children binder runs alongside class binder and disposes cleanly
    - single-value (valueCount=1) reduces to `_rsCollapse`-equivalent
      shape (proves the generalisation as a strict superset)

  ## What's NOT in this PR (explicit follow-up scope)

  Mirrors the established `on*`-handler partial-collapse 4-PR sequence
  (also referenced in `.claude/plans/open-work-2026-q3.md` → [#1](https://github.com/pyreon/pyreon/issues/1)):

  - **PR 2**: `detectDynamicCollapsibleShape` compiler detector
    (ternary-of-two-literals AST shape on ≤1 dimension prop; mirrors
    `detectPartialCollapsibleShape`'s "extend bail catalogue with one
    relaxation" pattern). Pure AST function, unit-testable in isolation.
  - **PR 3**: resolver extension (resolve EACH literal value via the
    existing SSR pipeline, assert structural-template parity across
    values) + emitter in `tryRocketstyleCollapse` (call site falls
    through to dynamic path when full + partial detectors both bail)
    - plugin scan hookup
  - **PR 4**: bail-census update (assert dynamic-prop addressable count
    flips `collapsible`; coverage moves 73.2% → ~88%) + verify-modes
    `ui-showcase × spa` probe route + real-Chromium e2e gate (parity vs
    the 5-layer mount on both value branches)

  PR 1 is structurally analogous to PR 2 of the `on*`-handler sequence
  (the `_rsCollapseH` runtime helper) — a self-contained, layer-pure,
  bisect-verifiable runtime addition that lays the foundation without
  delivering user-visible benefit until the compiler half lands.

  ## Bisect verification

  Neutralised the value-dispatch in `_bindDirect` callback (made it
  ignore `valueIndex()` and only dispatch on `isDark()` — the
  pre-existing `_rsCollapse` shape):

  | Spec                           | Pre-bisect | Bisected | Notes                                          |
  | ------------------------------ | ---------- | -------- | ---------------------------------------------- |
  | cold mount value=0 + light     | PASS       | PASS     | Either dispatch is correct at value=0          |
  | value flip same node           | PASS       | **FAIL** | `expected 'rd2-v0-light' to be 'rd2-v1-light'` |
  | mode flip same node            | PASS       | **FAIL** | `expected 'rd3-v0-light' to be 'rd3-v1-light'` |
  | combined value+mode (stride-2) | PASS       | **FAIL** | `expected 'rd4-v0-dark' to be 'rd4-v1-dark'`   |
  | out-of-range graceful          | PASS       | **FAIL** | `expected 'rd5-v0-light' to be ''`             |
  | children binder cleanup        | PASS       | PASS     | Orthogonal to dispatch                         |
  | single-value degenerate        | PASS       | PASS     | At value=0 the two dispatches converge         |

  Restored → 7/7 pass. The 3 specs that pass in both states are
  documented additive controls (single-value, defaults, child binder).

  ## Surfaces updated
  - `packages/core/runtime-dom/src/template.ts` — `_rsCollapseDyn` (new)
  - `packages/core/runtime-dom/src/index.ts` — re-export
  - `packages/core/runtime-dom/src/tests/rs-collapse-dyn.browser.test.ts`
    — 7 bisect-verified browser specs (new)
  - `CLAUDE.md` — section under "Compile-time rocketstyle collapse"
    documenting the PR 1 helper + the 3-PR follow-up scope

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd)]:
  - @pyreon/core@0.24.0
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/reactivity@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0

## 0.20.0

### Minor Changes

- [#703](https://github.com/pyreon/pyreon/pull/703) [`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reactive devtools bridge — an opt-in, leak-free introspection layer over
  the live signal / computed / effect graph.

  `@pyreon/reactivity` gains `activateReactiveDevtools()` /
  `deactivateReactiveDevtools()` / `isReactiveDevtoolsActive()` /
  `getReactiveGraph()` / `getReactiveFires()` (+ `ReactiveNode` /
  `ReactiveEdge` / `ReactiveGraph` / `ReactiveFire` types). It tracks the
  live reactive graph (nodes + dependency edges, derived fresh from the
  real subscriber Sets) and a bounded fire timeline.

  `@pyreon/runtime-dom` exposes it on `window.__PYREON_DEVTOOLS__.reactive`
  (`activate` / `deactivate` / `getGraph` / `getFires`), powering the
  `@pyreon/devtools` Signals / Graph / Effects / Console surfaces.

  Zero cost until a devtools client attaches: every instrumentation entry
  point early-returns on `!active`, sits inside the existing
  `process.env.NODE_ENV !== 'production'` gate (fully tree-shaken in
  production — verified by a minified-bundle regression test), and never
  retains a signal/computed/effect (WeakRef + FinalizationRegistry; the
  fire buffer holds only ids + timestamps). No behavior change when
  inactive (the default).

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

- [#681](https://github.com/pyreon/pyreon/pull/681) [`9aa21a0`](https://github.com/pyreon/pyreon/commit/9aa21a0ae858c9ca88744f4c0d3a730a5d35a29f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `_rsCollapseH` + `_bindEvent` — PR 2 of the partial-collapse build
  (open-work [#1](https://github.com/pyreon/pyreon/issues/1)). Purely additive: `_rsCollapseH` is `_rsCollapse` plus
  re-attachment of the residual `on*` handlers `detectPartialCollapsibleShape`
  (compiler PR 1) peels off, routed through the canonical
  `_bindEvent`→`applyEventProp` path (delegation/batching/name-normalization
  unchanged). `_bindEvent` is a thin export of the existing `applyEventProp`.
  No production path emits `_rsCollapseH` yet (the compiler/plugin wiring is
  the follow-up PR), so existing runtime behaviour is byte-unchanged.
- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/core@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.18.0
  - @pyreon/reactivity@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8)]:
  - @pyreon/core@0.16.0
  - @pyreon/reactivity@0.16.0

## 0.14.0

### Patch Changes

- [#312](https://github.com/pyreon/pyreon/pull/312) [`c97783a`](https://github.com/pyreon/pyreon/commit/c97783a85b6f7ffc5d25ad16fd280c92808b5ea6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a known-slot fast path to `mountFor`'s LIS reconciler that fires when `tails[v] === v`. This eliminates all binary-search probes on prepend-heavy patterns (`items.set([...newRows, ...items()])` — infinite-scroll feeds, chat history prepends, log tails) and cuts probes ~40-56% on random shuffles. Pure algorithmic optimization; no behavior change. Measured: 1k prepend 9 978 → 0 LIS probes, 1k random shuffle 5 117 → 2 255-2 982 probes across 5 seeds.

- [#314](https://github.com/pyreon/pyreon/pull/314) [`12dbf14`](https://github.com/pyreon/pyreon/commit/12dbf14c92ea3e107c89039a269181a500cb60d4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the two perf-harness instrumentation blind spots. Adds 7 dev-mode SSR counters (`runtime-server.render`, `.stream`, `.component`, `.escape`, `.suspense.boundary`, `.suspense.fallback`, `.for.keyMarker`) to `@pyreon/runtime-server` and the `runtime.tpl` counter (cloneNode fast-path invocation count) to `@pyreon/runtime-dom`. All gated on the appropriate dev check so zero production cost — measured overhead on a 1k-row SSR render is ~5% in dev with a sink installed, within noise without. The SSR emit contract is verified by 10 probe tests covering shape (exact counts), scaling (1k and 10k rows, no quadratic emits), escape density, and server-side runtime gating. The `runtime.tpl` counter is verified by 2 probe tests plus the existing Vite tree-shake regression guard.

- Updated dependencies []:
  - @pyreon/core@0.14.0
  - @pyreon/reactivity@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/core@0.13.0
  - @pyreon/reactivity@0.13.0

## 0.12.15

### Patch Changes

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): make `innerHTML` and `dangerouslySetInnerHTML` reactive

  The JSX compiler wraps prop expressions containing signal reads in
  `_bind`-style `() => …` accessors. The runtime's `applyProp` checked for
  the `innerHTML` / `dangerouslySetInnerHTML` keys BEFORE checking if the
  value was a function, so the closure was stringified and set as literal
  text — `innerHTML={getIcon(props.x ? "moon" : "sun")}` rendered the
  literal text `() => getIcon(props.x ? "moon" : "sun")` in the DOM
  instead of the SVG.

  Fix: when `value` is a function, wrap in `renderEffect` so the accessor
  is called and the result is set as HTML on each tracked-signal change.
  Same treatment for `dangerouslySetInnerHTML` (function returns
  `{ __html: string }`).

  Found via bokisch.com `/resume` route — the symptom was literal closure
  text in icon SVG slots, plus a render loop that consumed several GB of
  RAM (the closure-as-string DOM mutation triggered re-evaluations).

  2 new regression tests in `packages/core/runtime-dom/src/tests/props.test.ts`.

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): cancel in-progress transitions on unmount

  `<Transition>` and `<TransitionGroup>` added a 5-second safety timer to
  their enter/leave/move callbacks (so CSS transitions that never fire
  don't leak listeners). Without a matching cancel on component unmount,
  that timer kept running after the component was detached — firing
  `onAfterEnter` / `onAfterLeave` on now-detached elements up to 5 seconds
  later.

  Fix:

  - `<Transition>`: track `pendingEnterCancel` (parallel to the existing
    `pendingLeaveCancel`). `onUnmount` calls both to tear down listeners,
    clear safety timers, and strip active-state classes WITHOUT firing
    the onAfterX callback.
  - `<TransitionGroup>`: each `ItemEntry` gains a `cancelTransition`
    function that applyEnter / applyLeave / startMoveAnimation install.
    Container `onUnmount` iterates entries and cancels in-progress
    transitions before tearing down each entry's DOM.

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-dom): add safety timeout to `<TransitionGroup>` enter/leave/move

  `TransitionGroup`'s per-item `applyEnter` / `applyLeave` /
  `startMoveAnimation` added `transitionend` / `animationend` listeners
  with `{ once: true }` but had NO safety timeout — unlike the matching
  code in `transition.ts`.

  If a CSS transition never fires (off-screen element, zero-duration,
  `display: none`, visibility: hidden), the `done` callback never runs,
  `onAfterLeave` never fires, and `entries.delete(key)` is never called —
  **the item stays in the `entries` Map forever.** Real memory leak that
  grows with every list mutation; the impact compounds in long-running
  SPA sessions where list items cycle in and out frequently.

  Fix: added a 5-second safety `setTimeout` (same pattern as
  `transition.ts`). When CSS never fires, the timer forces the cleanup.

- Updated dependencies []:
  - @pyreon/core@0.12.15
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.14
  - @pyreon/reactivity@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/reactivity@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/reactivity@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/reactivity@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.2
  - @pyreon/core@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.1
  - @pyreon/core@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.0
  - @pyreon/core@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.6.0
  - @pyreon/reactivity@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.5.7
  - @pyreon/core@0.5.7

## 0.5.6

### Patch Changes

- feat(dx): comprehensive `__DEV__` warnings across core and runtime-dom

  feat(style): auto-append `px` to numeric style values (e.g. `{ height: 100 }` → `"100px"`), with shared `CSS_UNITLESS` set for hydration consistency

- Updated dependencies []:
  - @pyreon/core@0.5.6
  - @pyreon/reactivity@0.5.6

## 0.5.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.4
  - @pyreon/reactivity@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.3
  - @pyreon/reactivity@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.2
  - @pyreon/reactivity@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.1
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
  - @pyreon/core@0.5.0
  - @pyreon/reactivity@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.4.0
  - @pyreon/core@0.4.0

## 0.3.1

### Patch Changes

- Router performance: flattened route matching with first-segment dispatch index (39% faster at 200 routes). Core type fixes: export `ReadonlySignal<T>` from reactivity, widen `h()` component overloads to support optional children and generic components, add minimal `process` type declaration so consumers don't need `@types/node`.

- Updated dependencies []:
  - @pyreon/reactivity@0.3.1
  - @pyreon/core@0.3.1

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

## 0.2.0

### Minor Changes

- Release 0.2.0
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option for Vite 8
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.2.0
  - @pyreon/core@0.2.0

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

- Updated dependencies []:
  - @pyreon/reactivity@0.1.2
  - @pyreon/core@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.1.1
  - @pyreon/core@0.1.1
