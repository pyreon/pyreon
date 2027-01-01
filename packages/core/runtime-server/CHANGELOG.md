# @pyreon/runtime-server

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

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0)]:
  - @pyreon/core@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

- [#5814](https://github.com/pyreon/pyreon/pull/5814) [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links the stylesheets of the islands that it shows, so an island has its styles from the first paint and without JavaScript, also one with `hydrate: 'never'`. Islands that the code of the page only imports are not among them. The stylesheet of a `lazy()` component is linked where its script may never load: anywhere on a page with `hydrate = 'islands'`, in its layouts too, and in an island that waits for an interaction or a media query, or never starts. The build finds `island()` and `lazy()` also under another name (`import { lazy as onDemand }`), and gives an island its name there.

  In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded, or has failed to.

  They come after the stylesheets of the page, where the browser added them until now, so the same rule wins as before.

  For your own server, `clientStyles` of `createHandler` and `renderPage` takes `islands`: the stylesheets of each island, by its name, and `lazy`: what `lazy()` loads in the layouts and the routes. `renderToStream` takes `beforePart`, which writes markup, as it is, in front of each part that the stream waited for.

  Upgrade: none

### Patch Changes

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

- [#5788](https://github.com/pyreon/pyreon/pull/5788) [`1961028`](https://github.com/pyreon/pyreon/commit/1961028e21dee7c127e9760faa76d6e6caf23029) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Util`, `Overlay` and `render()` give their props to a child that is an element: `<Util className="hot"><b class="own">x</b></Util>` shows `<b class="own hot">`. Before, only a component got them, and an element lost them without a word. An `Overlay` with `trigger={<button>Open</button>}` now opens, stands beside its trigger and says to a screen reader whether it is open.

  What the element sets itself stays: the classes are joined, the styles are merged with its own value on top, an attribute of its own is not replaced, and both refs and both handlers of an event are called, its own first. It is the same on the server and after hydration.

  `itemProps` of `List` and `Iterator` do not reach a child that is written out, such as `<List itemProps={…}><li>…</li></List>`. Development builds now say so, and how it works: `data` with a `component`.

  `@pyreon/ui-core` has `@pyreon/runtime-dom` as a peer dependency, as `@pyreon/kinetic` has it. An app that shows a page has it already.

  Upgrade: none

- [#5775](https://github.com/pyreon/pyreon/pull/5775) [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<Suspense>` that a page hands to its layout streams. With `renderToStream`, a boundary in `{props.children}`, in another prop or in the result of a call held back the whole layout until its content was there. The layout and the fallback now go out first and the content follows. When the content fails or takes longer than `suspenseTimeoutMs`, the layout stays and shows the fallback; before, the layout was missing or the stream did not end.

  A `redirect()` or `notFound()` elsewhere in the layout still decides the status of the page.

  Upgrade: none for most apps. In stream mode, a `useHead()` inside such a `<Suspense>` that comes after an `await` now reaches the page with a script instead of the first `<head>`, as in any other `<Suspense>`. Set the title of the page outside of it.

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/reactivity@0.61.1

## 0.61.0

### Patch Changes

- [#5657](https://github.com/pyreon/pyreon/pull/5657) [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `children` on an element is its content, and never an attribute ([#5535](https://github.com/pyreon/pyreon/issues/5535)).

  - A component that hands its props on, `h('button', props, props.children)`, renders `<button>Save</button>` on the server, as in the browser. The server also wrote a `children` attribute.
  - `<b children="Save" />` renders `<b>Save</b>` everywhere: on the server and inside a larger piece of JSX the element stayed empty.

- [#5656](https://github.com/pyreon/pyreon/pull/5656) [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A value of a style object that is `null`, `undefined`, a boolean or an empty text writes no declaration in the server's HTML. Before, `{ '--accent': undefined }` was sent as `--accent: undefined`, so the fallback of `var(--accent, blue)` did not apply, and `{ fontFamily: undefined }` was sent as a font with that name.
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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The server writes a name that is in no standard as the browser does: in lower case. `<my-upload acceptTypes="image/*" />` is `accepttypes` everywhere, and `dataTestId` is no longer `data-test-id` in server HTML only. Write a data attribute with its dashes, as JSX types it. SVG's presentation attributes (`strokeWidth`) still get their dashes.

  `EVENT_HANDLER_ATTRS` is no longer exported from `@pyreon/core`. Call `isEventHandlerAttr(name)`: whether a name is an event handler follows from its form, and the list was not used any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One process runs one Pyreon server. A second copy of `@pyreon/runtime-server` does not load on a server, whatever `PYREON_SINGLE_INSTANCE` says, and in production also when both servers are bundled into one file or when one bundle contains the package twice. The variable works as before for every other package, and in development and tests.

  Copies of `@pyreon/http/server` in one process use one request store.

  Upgrade: manual — if one process starts two Pyreon servers, start each in a process of its own, or give them one copy of `@pyreon/runtime-server`, in the bundle or in `node_modules`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page now carries its query data to the browser. When a component reads a query while the page renders (Zero, `createHandler`, `renderPage`; string and streamed), the browser's `QueryClient` starts with that data. `staleTime` counts from when the server fetched it, so with a `staleTime` set, fresh data is not fetched a second time; with the default of `0` it is shown at once and then refetched. There is nothing to wire up.

  - Only what the page shows is sent: a succeeded query of a request-scoped client whose hook is called, and its data read, by components that also run in the browser (not in a `hydrate: 'never'` island, in the route of a page that loads only islands, or in a `renderToString` of your own such as an e-mail), on a page that answered 200 with no error or timed-out fallback. Never an error, a query of a `shareAcrossRequests` or plain TanStack client, or a key or data JSON would change.
  - `transfer: true` on a query also sends it when only a loader fetched it; `transfer: false` keeps it on the server. Hooks, the client's fetch methods, `defaultOptions.queries` and `setQueryDefaults` take it.
  - `transferKey` on `QueryClient` tells an app's clients apart, and `transferKey: false` sends and receives nothing.

  **To change in your app:** delete a hand-written `dehydrate` script and `hydrate` call if you use Zero or `createHandler`. If a loader returns a query's data (`loader: () => client.ensureQueryData(q)`), await it and return nothing (`loader: async () => { await client.query({ ...q, staleTime: 'static' }) }`), or the page carries the data twice; dev mode warns. Query keys travel with the data: put no token or cookie value in one.

  The server sends what the `queryFn` returned, not what `select` keeps. If a `queryFn` can read more on the server than the visitor may see, check access inside it or set `transfer: false`.

  `renderToStream`: the `interleave` hook gets `last` (`true` for the final call), and a page with a `<Suspense>` boundary that timed out counts as a page that showed a fallback, so ISR does not store it.

  A `renderToString` or `renderToStream` started inside a request's render or loader now has a context stack of its own, with everything provided so far. Two of them at once keep their own providers, and one in a loader no longer moves the page's `createUniqueId()` numbers, which did not match the browser's then. An effect or a signal listener runs with the context of the render that created it, and a module-level `computed` over a context has a value of its own in a render that starts while another one of the request is open.

  `defineStore` / `defineSchemaStore`: in untyped code, an `ssr` that is falsy but not `false` (`null`, `0`) now keeps the store on the server too.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `renderToStream` returns a stream of UTF-8 bytes (`ReadableStream<Uint8Array>`) instead of strings, so `new Response(renderToStream(<App />))` works in Node, Bun, Deno and the edge runtimes ([#5377](https://github.com/pyreon/pyreon/issues/5377)). Node refused the strings. Upgrade, by hand: old code can fail without an error and print `60,112,62,…` instead of HTML.
  - `for await (const chunk of stream) html += chunk`, which TypeScript accepts too, becomes `for await (const chunk of stream.pipeThrough(new TextDecoderStream())) html += chunk`.
  - `stream.pipeThrough(new TextEncoderStream())`, added for Node, becomes `stream`.
  - A streamed page no longer damages a character whose two halves are neighbouring text children, when a chunk ended between them. This also applies to `createHandler({ mode: 'stream' })`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed `<Suspense>` stands where `renderToString` has it, whatever its parent is ([#5281](https://github.com/pyreon/pyreon/issues/5281)). The fallback of a late boundary was in a `<div>`, which the browser does not take everywhere: it moved it out of a `<table>` and ended a `<p>`, an `<svg>` or a `<math>` with it, and the content followed it there. Now nothing is put around the fallback. It goes out between the two comments that mark the boundary in `string` mode, and the content takes its place there, so the page ends as the same page in both modes. That holds for a table, its rows and its cells, lists, `<select>`, `<svg>` and `<math>`, and a declarative shadow root in late content is one.

  The browser reads the content of a `<title>`, a `<textarea>`, an `<iframe>` or a `<noscript>` as text, and the content of a `<template>` is no part of the page. A boundary in one of them is waited for, and the element is sent complete.

  **Upgrading:** the `<div id="pyreon-s-…">` around a streamed fallback is gone. A CSS rule or a test that relied on it no longer matches: a fallback that has to be a block needs an element of its own. The fallback has to be markup that is allowed where the boundary stands, so in a `<tbody>` it is a `<tr>`.

### Patch Changes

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async component works after hydration wherever it stands. When it was the root of another component, or stood behind a component that renders nothing, its content from the server stayed on the page but did not follow its signals, and its event handlers did not run. The same goes for a component that is async on the server only, such as an `island()`.

  An element in the setup of such a component now reads its values once more when the page is hydrated, as it does in a component without `async`. When a variable changes below the JSX, `const el = <p>{format(n)}</p>; n = 7`, the element shows 7 after that. To keep the value of its line, work it out above the JSX, `const text = format(n)`, and show `{text}`.

  The comment in front of an async component's HTML now carries a number when other components were rendered at the same place before it (`<!--$pas2-->`). HTML without the number, for example from a cache, hydrates as before, with one exception: a page that an older version rendered from a function (`renderToString(() => <App />)`). Render such cached pages again after the upgrade: hydration builds them new instead of using their nodes, and async content on such a page can be missing.

  `hydrateRoot(el, () => <App />)`, a function around the page, hydrates everything in it too. With a `<Suspense>` as the root of the page and an async component in it, that component stayed as the server sent it.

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

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README sends a streamed page as bytes: `renderToStream(…).pipeThrough(new TextEncoderStream())`. It also says what runs on the server: an `effect()` in a component body does, `onMount` does not.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - With `ssr: { mode: 'stream' }`, a title or meta tag that `useHead()` sets in a late `<Suspense>` part follows the order of the page, as with `mode: 'string'`. The part that was ready last won.
  - The server of a zero app holds `@pyreon/server` and `@pyreon/runtime-server` once. Their main entry came from `lib` and their subpaths from `src`, two copies with a state of their own.
  - In dev, an app that does not list these two packages can load their subpaths too. They are found through `@pyreon/zero`, like the main entry.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server render looks up the current request once for each component (twice in a stream), and writes an accessor that returns text without a render place of its own. The HTML is the same.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every answer whose handling read or wrote the session gets `Cache-Control: private, no-store` and `Vary: Cookie`, whoever built it: a page, its data, an API route, a middleware that answers itself, a redirect, an error. The same holds while a visitor sees a preview.

  - An answer with a `Cache-Control` of its own, or with a CDN header such as `CDN-Cache-Control`, goes out as it is.
  - A public header that a middleware sets for pages applies to a page only while the visitor's session is empty.

  Upgrade: manual — when a middleware reads the session for every request, give the API answers that a browser or a CDN may keep a `Cache-Control` of their own.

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

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `renderToStream` writes a `<Suspense>` with a function as its content (`<Suspense>{() => …}</Suspense>`) as `renderToString` does. It wrote the function's range twice.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The later `<Suspense>` boundaries of a streamed page show their content also when the first one is in a `<noscript>`, `<iframe>`, `<textarea>`, `<title>` or `<template>`. The script that swaps a boundary in was written there, where a browser does not run it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<style>` of your app keeps a media or container query like `@media (400px<width)` when the server renders it. It came out with an escape in the condition, and the browser dropped the rule. The styles of a stream go through the same function now.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two names of a vendor in a style object work, in the browser and in the HTML of a server.

  - `WebkitLineClamp: 2` stays `2`. It became `2px`, which browsers refuse, so the text was not cut.
  - `msOverflowStyle` becomes `-ms-overflow-style`, with the first dash, as in React. The same holds for every name that starts with `ms` and a capital letter, also in `toKebabCase()`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed page keeps its styles. The content of a late `<Suspense>` boundary had none between hydration and the arrival of its component's code, because the stream wrote the styles into the app's container, where hydration removes what no component claims ([#5552](https://github.com/pyreon/pyreon/issues/5552)).

  All styles of a stream are now in the `<head>`. What the page used up to its first flush goes out with the head, at the place where a page in `string` mode has its styles, so your own stylesheet wins or loses against them in the same way in both modes. Later styles come with the part of the page that uses them: in front of the content of a boundary, and each time the server waits for a component of the page itself. A script moves them into the head, for a boundary before its content shows. The scripts of a stream remove themselves, also when they are in the middle of the app. So a boundary that arrives in a row of a list no longer leaves that row with its content twice after hydration. Without JavaScript the styles apply where they are.

  In the browser the styler takes these rules over, as it does on a page in `string` mode. It writes none of them a second time, also when a custom property of a global style holds an SVG, and `sheet.clearAll()` removes them.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<title>` or a `<textarea>` with an expression, a component or a `<Suspense>` in it no longer shows `<!--$-->` as text, in a page from the server and in the browser. Whatever is rendered in one is its text.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0

## 0.59.1

### Patch Changes

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An effect, or a listener of a signal or a store, created while a page renders on the server never runs in another request.

- [#5567](https://github.com/pyreon/pyreon/pull/5567) [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An attribute name that starts with `on` is treated as an event handler everywhere, in the browser, on the server and in compiled templates; ordinary words such as `once` or `online` are written as before.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page behind a route guard is rendered for every request. ISR does not store it, and no shared cache may keep its response.

  - It applies to a `guard` export on the page or on a layout above it, and to `beforeEnter` or `middleware` on a route record, in string and stream mode, with `mode: 'isr'`, a route's `renderMode` and `createISRHandler`.
  - A `Cache-Control: public`, `s-maxage` or CDN cache header that your middleware sets on such a page is replaced with `private`. Its generated Open Graph image is `private, no-store`.
  - For a guard that only picks a locale or redirects, move the check to the page's or layout's `middleware` export: it runs in front of the cache, and the page stays cached.
  - The dev server and the build name the `isr` routes that have a guard.
  - If you wrap `createHandler` in `createISRHandler` with a store that survives a deploy (Redis, files), clear the store once after upgrading. A guarded page saved earlier is otherwise served until its `revalidate` time is over, and with `revalidate: false` until you clear it. With `createServer` there is nothing to clear.
  - If a CDN holds copies of guarded pages, purge them once.
  - A per-visitor response that had no `Cache-Control` gets `private, no-cache`, like every other page.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The URL guard decides on the string that is written. A URL attribute (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`, `xlink:href`) is converted to a string once, the guard decides on that string, and that string is written. `h()` and compiled templates in the browser, both server renderers, `@pyreon/head`, react-compat's resource hints, `<WebView>` when its `reloadKey` changes, and zero's `<Script>` all use the same function. A refused URL means no attribute, on the first render and on an update, in the browser as on the server. zero's `<Script>` reports a refused `src`, which includes every `data:` URL, through `onError` and loads nothing; inline code goes into its `children`. A `TrustedScriptURL` with an allowed text is written as the object it is.

  A URL constant in JSX is checked by the same guard in the browser as on the server, and a compile-time `vbscript:` URL is treated like `javascript:`.

  Event-handler attribute names are recognised in any case, so `ONLOAD` is treated like `onload`. Such a name is left out in the browser as it is on the server, with any value, and a function under it is not called (use `onClick`). A name that is not a handler, such as `once`, is still an ordinary attribute.

  A camelCase handler behind a getter (`get onClick()`) is attached as a listener and runs on the event. It is no longer called at mount.

  `protocol`, `host`, `hash` and the other parts of a link's URL are plain attributes on `<a>` and `<area>`, as the server writes them. `outerHTML` and `outerText` are not props: they replace the element itself, so no renderer writes them, from JSX or from a spread. In development the browser logs a warning that names the props for content.

  A sanitizer registered with `setSanitizer()` is used by the `innerHTML` prop in every browser.

  `@pyreon/head` writes the same attributes in the browser as on the server: `true` is an empty attribute, and `false`, `null`, `undefined` and a refused URL mean no attribute, also on a tag that already has it.

  `@pyreon/primitives` and `@pyreon/zero` need the exact `@pyreon/core` version they are released with, as `@pyreon/runtime-dom` does. Update the `@pyreon/*` packages together.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A module-level `computed` that reads something of the current request (context, a store, the request, the query cache) has one value per request on the server.

- [#5569](https://github.com/pyreon/pyreon/pull/5569) [`87f6cab`](https://github.com/pyreon/pyreon/commit/87f6cab9e5aaebede4ee2870f4944e260f82a08e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createISRHandler` stores a page of a page handler only when that handler answered for the request, and said that the page is the same for every visitor. This holds for any function around the handler:

  - One that queues its requests, or hands on copies of them, is cached like the handler itself. So is one that renders by itself with `runWithRequestContext(fn, { request })`.
  - One that gives the handler a request of its own, or answers without the handler, is asked for every request: those answers are not stored. The console says so once in development. Hand on the `Request` the function gets.
  - Two more combinations are not stored: `keepCacheFront` around a function that hands on a copy of the request, and a function without `keepCacheFront` around a server whose middleware calls that server again in the same process. Hand on the same `Request` with `keepCacheFront`.
  - A page that such a function returns compressed is handed on as it is and not stored. Compress in the handler's middleware, which runs in front of the cache, or in front of `createISRHandler`.

  A page is stored only when it was rendered to its end. One with a `<Suspense>` part that was not ready within `suspenseTimeoutMs` is not stored and leaves as `no-store`. A render for the cache goes on when the visitor who asked first leaves: those who wait get the page, and it is stored. `prerender()` reports a page with a part that timed out as an error, with its path, and does not write it.

  A background render that is answered with a redirect or an error keeps the stored page. An answer without a body (`204`, `304`) keeps its status. A function without a page handler, a feed for example, decides itself what is stored, as before.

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

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When several async parts of a page fail, the render reports the first error and handles the parts it already holds when it has to wait: `registerErrorHandler` and the `onError` of `createHandler` get each of their errors once. On a compiled page, the components behind one that throws at once now run too, as they already did behind an async one; the answer stays the same.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed page hands over the closing comment of a `<For>` list in one piece, so a `redirect()` in a component after a long list takes effect.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Text typed while a page is still streaming stays in its field.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - While a page streams, a late Suspense boundary, its styles and a component's `redirect()` are written only between elements: never inside a tag, an element that holds text (such as `<title>`, `<textarea>`, `<script>` or `<style>`), or an `<svg>`, `<math>`, `<select>`, `<colgroup>` or `<template>`. Such an element goes out in one piece, as soon as everything in it is ready.
- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/reactivity@0.59.1
  - @pyreon/core@0.59.1

## 0.59.0

### Minor Changes

- [#5273](https://github.com/pyreon/pyreon/pull/5273) [`3b0279b`](https://github.com/pyreon/pyreon/commit/3b0279be818871f292ca144104852f076e3c456f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stream mode answers a component's `redirect()` ([#5209](https://github.com/pyreon/pyreon/issues/5209)).

  - **Before the response starts:** the redirect's 3xx with `Location`, as in string mode, and the render stops. This covers a component in the shell before its first flush point, including one inside an `<ErrorBoundary>`.
  - **After the headers went out:** the document gets a client-side redirect: a `location.replace` script, with the CSP nonce, and a meta refresh. The target is checked as for a 3xx. The document then closes without the client entry.

  Previously the component was left out and the page went on as if nothing had happened. In development a warning says to throw the redirect from the route's loader or a guard to answer an HTTP redirect.

  `renderToStream` has a new `onFlowControl(thrown)` option. It is called with each `redirect()` or `notFound()` a component threw that the stream contained. When a host takes flow control this way, development builds no longer log it as an error, including from inside a `<Suspense>` boundary. The redirect goes out as soon as it is thrown, even while a sibling boundary is still pending.

  A cancelled stream render now clears a pending `<Suspense>` timeout timer instead of leaving it to fire.

### Patch Changes

- [#5219](https://github.com/pyreon/pyreon/pull/5219) [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request, not only on rendered pages and zero's own endpoints ([#5179](https://github.com/pyreon/pyreon/issues/5179)). An API route's own `Response` (its 2xx, 4xx, a redirect, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler) carries them, in `zero dev` and in production on every adapter, so a cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself, and `Vary` is merged. An answer's own `Response` object is never edited: the headers go on a copy, so a module-level `Response` an API route returns to every visitor never keeps one visitor's origin or rate-limit count. A protocol switch (`101`, a WebSocket answer) and `Response.error()` pass through untouched, and an answer that grants shared caching itself (`public`, `s-maxage`, a CDN header) gets no rate-limit headers. An answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin` whether that origin is allowed or not.

  `securityHeaders` now puts `X-Frame-Options: DENY` (and its other headers) on API route answers too. A route that must be framed, or that wants another value, sets the header on its own `Response`: the answer's own value wins.

  Breaking: `corsMiddleware({ credentials: true })` with `origin: '*'` (the default) now throws a `[Pyreon]` configuration error when the middleware is created. Pass the allowed origins as a list or a predicate. Before, it sent a literal `*` with credentials, which browsers refuse, so such an app's credentialed cross-origin requests already failed.

  On Bun, a copied answer keeps the implicit type of a string or untyped `Blob` body ([#5229](https://github.com/pyreon/pyreon/issues/5229)): a response without a `Content-Type` header is copied with `clone()`, so it no longer goes out as `application/octet-stream` (this also fixes the copy that adds the request's cookies).

  `Response.error()` returned by middleware or an API route no longer fails when the request's cookies are added to it (`@pyreon/server`): it passes through untouched, like a protocol switch.

  Upgrade: manual — an app that passes `corsMiddleware({ credentials: true })` without `origin` (or with `origin: "*"`) passes the origins it allows, as a list or a predicate.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

- [#5274](https://github.com/pyreon/pyreon/pull/5274) [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed `<ErrorBoundary>` whose children fail after its content went out now shows its fallback ([#5185](https://github.com/pyreon/pyreon/issues/5185)). Before, the failing component was left out and the content already sent stayed.

  Once the children finish, the boundary writes the fallback as markup in a `<template>`, and an inline script that replaces its whole range with it. The script carries the stream nonce. The browser's parser builds the fallback, so the swap needs no Trusted Types policy. The document ends up as string mode renders it, so hydration adopts the fallback. The error is reported once, as a caught error.

  - A boundary inside a `<table>` (rows straight in a `<table>` too, where the parser inserts the `<tbody>`), a `<select>`, an `<svg>` or a `<math>` gets the same nodes and namespaces as in string mode. In `<svg>`/`<math>` the fallback is parsed inside that root.
  - Inside `<svg>` or `<math>` the template and the script wait until the stream is back in HTML content: after the foreign root closes, or when the shell ends.
  - Nothing is removed before the replacement is in hand. A range the script cannot find is left as it is.
  - A fallback whose raw HTML (`dangerouslySetInnerHTML`) holds a `</template` end tag travels as a script string with every `<` escaped instead. Under Trusted Types that swap is refused (one CSP report) and the page keeps the partial content.

  A throw from an expression inside elements that already went out now closes what it opened: the elements, the accessor ranges, a `<For>` list and a compiled template's static tags. This also keeps the shell balanced when a component is left out there. An async template hole that the stream never reached is no longer an unhandled rejection.

  The status and headers that already went out cannot change. A route's error page that renders after the headers answers 200 with the app's cache header; this limit is documented.

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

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

- [#5131](https://github.com/pyreon/pyreon/pull/5131) [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/store`: where a provider installed with `setStoreRegistryProvider` returns `undefined` (no scope of its own) during a `@pyreon/runtime-server` render, the store now uses that render's per-request registry instead of the process-wide one. Before, a custom provider switched per-request isolation off for every render outside its own scope, so two such renders shared store state. The map a provider returns still wins. The docs, README and manifest no longer teach the retired setter seam or `() => als.getStore() ?? new Map()`, and the manifest's `defineStore` signature includes its `options` argument (`{ ssr }`).

  `@pyreon/runtime-server`: the manifest and docs say what `configureStoreIsolation` does today (it installs the renderer's own per-request registry, so it changes nothing and is kept for existing callers); the server examples no longer call it.

- [#5175](https://github.com/pyreon/pyreon/pull/5175) [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server loader on a client navigation finds the visitor's session and preview mode again ([#5173](https://github.com/pyreon/pyreon/issues/5173)). Since the data endpoint gave loaders a `request` for the page URL, `getSession({ request })` threw and `isPreview({ request })` (and `getCollection` drafts) was always false on `/_pyreon/data`, while the same page loaded in full worked. The Requests the framework builds for a visitor (the data endpoint's page request, a form action's re-render, the dev server's page render) are now linked to the visitor's own request, and the session and preview lookups follow that link. A forged or expired preview cookie still gives no drafts.

  Cookies set while answering a data request now reach the visitor: the data endpoint's answer carries the headers the middleware set for the request, so a session the middleware rotated or a loader wrote is saved. Every data answer (a loader's data, a gate's envelope, an error) is `Cache-Control: private, no-store` and drops whatever describes another body or grants a shared cache permission: `CDN-Cache-Control`, `Surrogate-Control` and the other targeted CDN headers, `ETag`, `Last-Modified`, `Expires`, `Location`, `Content-Length`, `Content-Encoding`. An action request's gate envelope (the direct call, `useSubmission`, `<Form>`) drops the same headers.

  The Request a loader gets on a data request (and on a form action's re-render) carries what the runtime attached to the visitor's: the socket address (`remoteAddress(request)`, node, bun and dev) and Cloudflare's `request.cf`. They were `undefined` on a client navigation. `Accept`, `Sec-Fetch-*` and `Referer` stay the fetch's own. A form action's re-render sends the session a loader wrote while the page rendered, and in dev a page load sends cookies its loader set.

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0

## 0.57.0

### Minor Changes

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `currentRequest()` from `@pyreon/server`: the incoming `Request` of the server request the calling code runs in (middleware, API routes, actions, loaders, the page render), or `undefined` outside one. It reads the request's async context, never a module slot, so concurrent requests each see their own ([#5068](https://github.com/pyreon/pyreon/issues/5068)). Reading it during a page render makes the response per-visitor (no shared-cache permission; ISR neither stores nor serves it). Server-only.

  `runWithRequestContext(fn, { request })` (`@pyreon/runtime-server`) makes the context serve that request, for a custom server that renders without `createHandler`; `renderPage`'s `request` option now does the same. A render opened inside a `createHandler` / zero request serves that request automatically.

### Patch Changes

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends ([#5070](https://github.com/pyreon/pyreon/issues/5070)). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

  The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

  A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

  The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.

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

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0

## 0.56.0

### Minor Changes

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

- [#5013](https://github.com/pyreon/pyreon/pull/5013) [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming SSR now writes `useHead()` into `<head>` ([#5011](https://github.com/pyreon/pyreon/issues/5011)). `createHandler({ mode: 'stream' })` (zero's `ssr: { mode: 'stream' }`, and a hand-built `createServer({ config: { mode: 'ssr' } })`, which streams by default) sent the template's `<head>` before rendering and rendered with no head context, so every `useHead()` was dropped: wrong `<title>`, no `robots` / `description` / OpenGraph meta for crawlers and link previews, while `mode: 'string'` had them.

  - The document's head now goes out at the render's FIRST flush point: the shell's first real wait (an awaited async component, a `lazy()` whose chunk is still loading, a Promise child or an async template hole, outside Suspense), its first 4 KB batch, or the end of the shell, whichever comes first. Every `useHead()` registered by then is in `<head>` of the first chunk; a synchronous shell therefore carries its whole head there.
  - **What is delayed, and by what:** the first chunk (the template's head, with its stylesheets and preloads) used to be sent before rendering started; it now waits for the synchronous render up to that first flush point, and nothing else moves. A shell that waits sends its first chunk at the same moment as before; the 4 KB batching and flush-before-await are unchanged, and two waits that did not flush before now do (a `lazy()` whose chunk is still loading and a Promise child), so content rendered ahead of them goes out at the wait instead of with the next batch. A page with a header before a `lazy()` chunk or a Promise that settles after 300 ms: first chunk (template head, title, header) at 1-5 ms, the rest at about 300 ms. Measured in-process on a 200-row synchronous shell (median of 200 requests, loaded machine): first chunk 0.10 ms after the request instead of 0.03 ms, shell content at 0.12 ms in both. A page with a 20 KB header before a 400 ms async component: the first chunk (template head, title, header) at 4 ms in both, the rest at 406 ms in both.
  - Anything registered after the first chunk (after an await in the shell, or inside a Suspense boundary that resolves later) is delivered by an inline `<script data-pyreon-head-stream>` carrying only the DELTA since the last delivery: tags added, changed or removed by key, the title if it changed, the `<html>` / `<body>` attributes if they changed. It is written after the shell, after each Suspense swap and at the end, only when something changed; it carries the CSP nonce, is keyed so hydration adopts its tags, and removes itself. A tag whose key did not change is never touched, so an inline head script runs once; a script whose content changes is replaced, and so runs, once more. A shared key (the title, a `description`, `htmlAttrs.class`) goes to the component LATER IN THE TREE, as in string mode and on the client, whatever order Suspense boundaries resolve in: each registration is ranked by its render position (a late boundary takes its slot where it sits in the tree). Inline scripts without `src` get a per-component default key (`script-0`, `script-1`, …), so an inline script in the shell and the first inline script of a late boundary share `script-0`: the final head matches string mode (the later one in the tree), but in stream mode the shell's script has already run before the boundary's replaces it, where string mode runs only one. A script tag takes no `key` (a script with a `src` is keyed by its `src`), so register inline head scripts in the shell only, not inside a Suspense boundary, or give the script a `src`. The streamed head is the head of the document after every swap so far: a Suspense fallback's `useHead()` entries are retracted by the update written with its boundary's swap, and when a boundary times out, throws or is aborted (its fallback stays), the entries its discarded content registered are retracted. In the first chunk a fallback never overrides a key set outside it (the shell's title stays); a key only a fallback sets is written, because it is true of the document as sent, and goes away at the swap. Keep SEO head outside Suspense, and do not set the title in a fallback. The update script removes itself before it applies anything, and applies each tag and attribute on its own, so one attribute an engine rejects does not stop the rest. The applier is defined once per document and builds elements with DOM APIs, not `innerHTML`. Crawlers that do not run scripts see only the first chunk's head: register a page's title and SEO meta before its first await and outside Suspense. `htmlAttrs` / `bodyAttrs` registered by the first flush point are written into the shell's own `<html>` / `<body>` tags with the string-mode writer (`class` token-merged, the `data-pyreon-head-attrs` / `data-pyreon-head-class` ownership markers), so crawlers see them and a page that only sets `lang` gets no script; a later change goes through the same script, with the client's rule (head removes only the class tokens it added).
  - A head that cannot be serialized (a throwing `titleTemplate`) is logged with a `[Pyreon]` message and reported to `onError` (phase `stream`); the document goes out with the template head only, as before this change.
  - `@pyreon/runtime-server`: `_renderPosition()` on the `@pyreon/runtime-server/internal` subpath (not public API; the tree-order position of the current render and whether its subtree is still in the document, used for the ranking and retraction above). `renderToStream` takes `shellPrefix` (called once at the first flush point, its return written ahead of everything rendered so far) and `interleave` (its non-empty return written at the top level after the shell, after each swap and before the end). A wait inside a Suspense boundary's children is no longer a flush point of the shell: such a boundary no longer flushes the shell's output early (the concatenated output is unchanged; only chunk boundaries move). A Suspense boundary that resolves after the shell now renders with the context stack of the moment it was created, so a late child reads its ancestors' providers (router, head, theme, locale) instead of their defaults.
  - Behaviour change on abort: a request aborted after a boundary started but before the shell's first flush point now gets the template document with an empty app container; before, the boundary's wait had already flushed the shell with its fallback. The client is gone in both cases.

  The levels are `minor` for `@pyreon/server` and `@pyreon/runtime-server` because the first-chunk timing of a streamed response changes observably and `renderToStream` gains two options; `@pyreon/head` gains only internal server plumbing (`createStreamHead`, not documented API) and is `patch`.

### Patch Changes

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

### Patch Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every edge to another package's internals exactly. A package whose shipped code imports `@pyreon/x/internal`, `@pyreon/x/internal-server` or `@pyreon/core/compat` now declares `@pyreon/x` as `workspace:*`, which publishes as the exact version (`"@pyreon/core": "0.55.0"`) instead of a caret range, so an install can never pair it with a different version of those internals. `check-stability-tier` (rule 10) enforces this. The edges: runtime-dom, runtime-server, server, head, elements, rocketstyle, styler, kinetic, store, testing and the five compat layers → `@pyreon/core` / `@pyreon/reactivity` / `@pyreon/runtime-dom` / `@pyreon/toast`; ui-core → `@pyreon/styler`; unistyle and rocketstyle → `@pyreon/ui-core`; core → `@pyreon/reactivity`.

  `@pyreon/zero`'s dev SSR alias for `@pyreon/runtime-server` is now an exact-match pattern, so it no longer rewrites `@pyreon/runtime-server/internal` to a path inside the package directory.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0

## 0.54.0

### Minor Changes

- [#3946](https://github.com/pyreon/pyreon/pull/3946) [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` SSR output is now about half as many DOM nodes for a typical list. A leading run of single-element rows (a table body, a list) no longer gets a `<!--k:KEY-->` comment before every row. Their keys travel once, space-separated, on the closing marker instead: `<!--/pyreon-for:k0 k1 …-->`. This covers component rows too, when the component renders one element: `<For>{(r) => <Row r={r} />}</For>` is classified by what `Row` returned, including compiled `_ssr` output and components that wrap another component. From the first row of any other shape (a fragment, an accessor such as the reactive-conditional component return, text, or an async or still-loading component), every row keeps its own marker as before, because those rows can span any number of nodes.

  The string renderer, the stream renderer and the compiled `_ssrForKeyed` fast path emit identical bytes. Hydration rebuilds the row table from both forms and still verifies every key before adopting anything. A list whose keys don't match is re-rendered, exactly as before. The previous format (a marker before every row) still hydrates, so a cached prerendered page keeps working after an upgrade.

  Measured on the 1,000-row hydration benchmark (real Chromium, n=60, the same session for both arms): Pyreon goes from 6.33 ms (a tie with Vue at 6.26 ms) to 6.11 ms, an outright first place (Vue 6.31 ms, CIs disjoint). The framework walk drops from 1.31 ms to 1.17 ms, and the browser's layout flush gets cheaper with fewer nodes to lay out. The HTML is smaller too.

  The server and client halves must be the same version. Every app already ships both from one build, and `@pyreon/*` releases as a fixed version group.

  The `runtime-server.for.keyMarker` dev counter now counts only rows that get their own marker, so it reads 0 for a plain table.

### Patch Changes

- [#4560](https://github.com/pyreon/pyreon/pull/4560) [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A child value now renders the same text on every path: the `h()` mount, compiled JSX, `renderToString`, `renderToStream` and hydration. An array of strings renders its items concatenated (`['a', 'b']` is `ab`; compiled text bindings used to render `a,b`). `true` renders nothing, as documented and as the compiler already did for a literal `{true}` (the server and the runtime used to render the word "true"). `false` at a mixed-content position no longer renders "false". A bigint or a `Date` renders its text on the server instead of throwing. Behaviour change: a child that is exactly `true` used to show "true" outside compiled literals and now shows nothing.

- [#4565](https://github.com/pyreon/pyreon/pull/4565) [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Components that decorate their child element now handle compiled literal children on every side. An initially-hidden kinetic stagger item whose children are literal markup is prerendered with its hidden class and style (it rendered visible and flashed before hydration), and hydration adopts it. `<Transition>` from `@pyreon/runtime-dom` animates a literal element child (it warned "Transition child is a component" and removed the element without a leave transition). The SSR template compile keeps a keyed root element on the `h()` path, as the client compile already did, so a component sees the same child keys on the server and the client. A child's own string `style` is kept when kinetic adds its per-item style, and a numeric CSS custom property (`--i: 2`) renders without a `px` unit.

- [#4485](https://github.com/pyreon/pyreon/pull/4485) [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `innerHTML` (and the other props that are DOM properties without an attribute of the same name: `textContent`, `innerText`, `defaultValue`, `defaultChecked`, `defaultSelected`, `defaultMuted`, `currentTime`, `playbackRate`, `defaultPlaybackRate`, `volume`, `srcObject`, `httpEquiv`, `acceptCharset`) on an element inside a compiled template no longer becomes an attribute. The element is rendered through the h() path, so `innerHTML` is sanitized content as it is everywhere else. Server rendering writes `textContent` and `innerText` as the element's escaped content instead of a `text-content` attribute, matching the client.

- [#3934](https://github.com/pyreon/pyreon/pull/3934) [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster HTML/XML escaping. The head, runtime-server and document (`escapeXml`) escapers now use a native regex search to find the first character that needs escaping, then run their character loop only from there. `@pyreon/head` used to walk every character of every title and attribute value. On Node 26 / Bun 1.4 that measured 2.8× / 1.8× faster for short clean strings, about 15× / 9× faster for long ones, and 1.36× / 1.28× faster for strings that do need escaping. In the head benchmark, serializing 20 meta tags went from 8.6–9.3 µs to 7.4–7.5 µs. Output is unchanged; new tests check all three escapers against a reference across 5,000 generated strings each.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#3931](https://github.com/pyreon/pyreon/pull/3931) [`7ed6c99`](https://github.com/pyreon/pyreon/commit/7ed6c9995eb87a26aaef6b0f8c7526a6291e3b4e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiled SSR templates no longer scan numeric attribute values for HTML escapes. A number's string form never contains a character that needs escaping, and numeric ids and counts are the most common generic attribute on list rows. In the 1,000-row cross-framework SSR benchmark, Pyreon's render dropped by about 12%, with byte-identical output. The `decodeKeyFromMarker` docs now say correctly that hydration does read the per-item `<!--k:KEY-->` markers.

- [#4109](https://github.com/pyreon/pyreon/pull/4109) [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR no longer emits a content attribute twice when an element carries both a live prop and its default. `<input defaultValue="def" value="cur">` rendered `value="def" value="cur"`, and the HTML parser keeps the FIRST, so the server page showed the default until hydration (and for good with JavaScript off). `checked` + `defaultChecked` and `muted` + `defaultMuted` had the same shape: `checked={false} defaultChecked` came out checked.

  The live prop now decides the attribute whenever it is set (non-nullish), matching the control state a client mount and a hydration produce; a nullish live prop leaves the default in place. The compile-to-string SSR path routes such an element through the `h()` renderer in both compiler backends, since which prop wins is only known at runtime.

- [#4026](https://github.com/pyreon/pyreon/pull/4026) [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server rendering now serialises props that have no attribute of the same name the way the browser stores them, instead of kebab-casing the name into an attribute nothing reads:

  - On an `<input>`, `defaultValue` becomes `value` and `defaultChecked` becomes `checked`.
  - On a `<textarea>`, `defaultValue` becomes the text content; `value` still wins when both are given.
  - On a media element, `defaultMuted` becomes `muted`.
  - Props that exist only as properties (`indeterminate`, `currentTime`, `playbackRate`, `volume`, `srcObject`) are no longer written into the HTML at all.

  Before this, `<input defaultValue="x">` rendered `default-value="x"`, so the input was empty until hydration and stayed empty with JavaScript off. The compiled SSR path matches in both compiler backends.

- [#4272](https://github.com/pyreon/pyreon/pull/4272) [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR: `<script>` and `<style>` text is escaped for the namespace the HTML parser will actually be in. Raw text is only raw in the HTML namespace; inside `<svg>` / `<math>` the parser tokenizes it as markup and decodes entities, so there both are now entity-escaped (which round-trips exactly). The renderer tracks the namespace through the tree — `<svg>`, `<math>` and `<foreignObject>` (back to HTML only from SVG), compared case-insensitively — and the compiled `ssrTemplate` path passes each child hole under a baked `<svg>` / `<math>` / `<foreignObject>` the path of those tags (`_escSole(x, "s")`), in both compiler backends. In the HTML namespace, a `<script>` also neutralises the end tag of an enclosing raw-text or RCDATA element (`</noscript`, `</textarea`, `</title`, `</iframe`, `</noembed`, `</noframes`, `</xmp`), and `<style>` escapes every tag-opening `<` as the CSS escape `\3c `.

- [#4664](https://github.com/pyreon/pyreon/pull/4664) [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server rendering no longer leaks the effects and computeds components create. A server render never mounts, so an `effect()` or `computed()` created during SSR had no owner and was never disposed: each one reading a signal that outlives the request (module state, `systemColorMode()` under `<ColorModeProvider mode="system">`) kept a subscriber and everything its closure held, per request, forever. The request now owns them and disposes them when it ends (a bare render when it finishes, `runWithRequestContext` when its callback settles, a stream when it closes, errors or is cancelled). Stores created during a request are disposed with it too, so a store setup effect over shared state no longer accumulates.

- [#4670](https://github.com/pyreon/pyreon/pull/4670) [`cb149d2`](https://github.com/pyreon/pyreon/commit/cb149d203b6a8417f3dbdca2f6d0ea19bb0d1f1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `renderToStream({ signal })` no longer leaves a listener on the caller's signal. The abort listener was removed only if that signal aborted, so a caller sharing one long-lived signal across renders kept one listener, and the stream it referenced, per render. It is now removed when the stream closes, errors or is cancelled.

- [`f703796`](https://github.com/pyreon/pyreon/commit/f703796329d51f218ea10190b95d7c3f166e41f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming SSR: a `<Suspense>` boundary inside a `<For>` component row, or inside another `<Suspense>`, now resolves in place.

  The boundary's wrapper was written straight to the main stream while the content around it was still buffered (a `<For>` row waiting for its key-marker decision, or an outer boundary's resolved children). The wrapper landed empty and outside its row, so the resolved content was swapped in beside the row and the fallback never went away. The wrapper is now written in place, and a boundary emits its swap only once its target is in the document. The `<For>` case was a regression in this release cycle; the nested case predates it.

- [#4160](https://github.com/pyreon/pyreon/pull/4160) [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createUniqueId()` now returns the same id on the server and after hydration. It used to be one process-wide counter that nothing reset, so a server-rendered `id` and the id the hydrated component held were different strings, and a later `aria-controls` could point at an element that did not exist.

  The server now counts per request (every request restarts at 1, and concurrent renders no longer share a counter). Each island gets an id namespace of its own (`pyreon-i1-…`), written to `data-id-prefix` on the island marker and restored when the island hydrates. It holds while the components that call it render in the same order on both sides; a streamed Suspense boundary that resolves out of order is the exception.

- Updated dependencies [[`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3)]:
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0

## 0.53.0

### Patch Changes

- Updated dependencies [[`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d)]:
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#3049](https://github.com/pyreon/pyreon/pull/3049) [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security fix: the sanitized `innerHTML` prop no longer emits RAW markup during SSR/SSG/streaming — it now fails loud.

  Pyreon ships two innerHTML props: `dangerouslySetInnerHTML` (raw, developer owns sanitization — React semantics) and `innerHTML` (the SANITIZED path — the client auto-sanitizes it via an allowlist sanitizer). The SSR, SSG, and streaming renderers were emitting the `innerHTML` value RAW next to the intentionally-raw `dangerouslySetInnerHTML` branch, so attacker-controlled markup landed in the initial HTML response and executed at parse time — before hydration could re-sanitize it. That is a server-side stored/reflected XSS: a client-side guard shipped without its server twin.

  The sanitizer is DOM-based (`DOMParser`) and cannot run in Node, so there is no safe one-line server sanitize (a hand-rolled string HTML sanitizer is mXSS-prone on exactly the SVG foreign-content surface the allowlist supports). The renderers therefore **throw a clear, actionable `[Pyreon]` error** instead of shipping raw markup — a loud failure beats a silent XSS.

  **Behavior break** (intentional, security): a server-rendered element with a non-empty sanitized `innerHTML` prop now throws at render time. Remedies, named in the error:

  - Untrusted content → render the element in a client-only island / SPA route so `innerHTML` is sanitized in the browser.
  - Trusted content, or your own server-safe sanitizer → use `dangerouslySetInnerHTML` (raw by design; pre-sanitize with e.g. DOMPurify+jsdom or sanitize-html).

  `dangerouslySetInnerHTML` is unchanged (raw, verbatim emit). Empty `innerHTML` still falls through to children. A follow-up may add a real-parser (parse5/DOM-in-Node) server sanitizer so the prop can emit sanitized instead of throwing. `@pyreon/compiler` gains a `diagnose` catalog entry teaching the new error.

- [#2970](https://github.com/pyreon/pyreon/pull/2970) [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two SSR fast-path divergences where the compiled `_ssr` output disagreed with the `h()` path.

  **A function-valued attribute serialized the closure SOURCE.** The compile-to-string SSR fast path picks the lean `_ssrAttrGen` / `_ssrAttrUrl` helpers from the attribute NAME alone, but whether `renderProp` resolves a value depends on the value's TYPE — so the name-based selection could never rule out the function branch, and both helpers omitted it. A bare identifier holding an accessor (`d={geometry}` where `geometry` came from a prop or a `const`) rendered as `d="() =&gt; geometry()?.path ?? &quot;&quot;"` instead of the resolved value: visible in the SSR HTML and a guaranteed hydration mismatch, since the client's `applyAttrProp` resolves. Affected the lean subset only — `d`, `id`, `title`, `role`, `data-*`, `href`, `src` — while `class` / `style` / `aria-*` / camelCase names (which route through `renderProp` verbatim) were correct, which is why the shape hid. Resolution now runs before the URL guard, so an accessor returning `javascript:` is stripped rather than stringified.

  **A prefilled `<textarea>` server-rendered blank.** `<textarea>` has no `value` CONTENT attribute — the value IS the element's text content — so `renderProp` skips it and emits it as the child. The fast path serialized it as an attribute instead, producing a dead `value="…"` and an EMPTY textarea: any server-rendered draft, bio or comment came back blank, stayed blank with JS off, and mismatched on hydration. `<textarea value>` now bails to the `h()` path, joining the existing `select` / `option` bail for the same PZ-09 concern; the bail is placed at the attribute seam so it also covers the compile-time bake arm and costs nothing for a `<textarea>` without a `value`. Mirrored in both compiler backends.

- [#3671](https://github.com/pyreon/pyreon/pull/3671) [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `renderToStream` batches output: fragments are accumulated and handed to the consumer at 4 KB, and at every point the render is about to wait (an async component or hole, end of the shell, each Suspense swap, close/error). The concatenated HTML is byte-identical; a 3.3 KB h()-built page goes out as a handful of chunks instead of ~300, and the shell still arrives before a slow boundary.

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/router`: `stringifyLoaderData` serializes with native `JSON.stringify` and only walks the data for cycles when serialization fails. Output is byte-identical (checked against the previous implementation over 2,000 seeded payloads) and it is ~3.7× faster on a 200-item payload; the named circular-reference error is unchanged. It runs on every loader-backed SSR request, every SSG page and every data-endpoint call.
  - `@pyreon/zero`: apps that are SPA everywhere no longer ship hydration code (−6.6 KB gz, −10.6% of initial JS on the kanban example). A production build defines `__ZERO_HYDRATE__` from the app mode, `routeRules` and route files; anything that could be server-rendered keeps hydration.
  - `@pyreon/zero`: `<Link>`'s `aria-current="page"` now follows client-side navigation (it was set once and never moved).
  - `@pyreon/zero`: SSG fails the build when two different route files produce the same URL (the check never ran for auto-detected paths), and a `_redirects` file shipped in `public/` is kept, with build-time loader redirects appended after it, instead of being overwritten.
  - `@pyreon/zero`: new `@pyreon/zero/app` subpath exporting `createApp`; dev SSR loads it instead of the whole server package.
  - `@pyreon/runtime-server`: `renderToStream` accepts `nonce`, which it puts on every inline `<script>`/`<style>` it emits. `@pyreon/server` passes the request's CSP nonce to it and to the streamed loader-data script, so streaming SSR works under a strict nonce CSP.

  Upgrade: none

### Patch Changes

- [#3503](https://github.com/pyreon/pyreon/pull/3503) [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compiler audit fixes (both backends, byte-identical):

  - A multi-line JSX attribute (or a JS-string attribute carrying `\n`/`\r`/U+2028) baked a raw line terminator into the `_tpl` HTML string and broke the build with `Unterminated string`; line terminators now bake as numeric entities, a JSX attribute string preserves a well-formed entity once (`title="a&quot;b"` renders `a"b`, not the source text), and a template-literal attribute bakes its cooked value.
  - Static content inside `<script>`/`<style>` (raw-text elements — entities are never decoded there) keeps the h() path instead of an entity-corrupted bake; a void element written with children bails instead of silently dropping them. `renderToString`/`renderToStream` now serialize `<script>`/`<style>` text raw with the React-style break-out escape instead of `escapeHtml`.
  - A plain attribute written AFTER a spread (`<a {...p} rel="noopener">`) bails to h() so it wins over the spread key, as JSX object semantics require — the template path applied the spread last and inverted it.
  - The signal auto-call pass recognises every binding form as a shadow (`catch (e)`, `for (const x of …)`, nested destructuring, block-scoped `let`, function/class declarations); a local sharing a module signal's name was auto-called and threw `x is not a function`.
  - SSR fast path (`ssrTemplate`): a lowercase handler (`onclick={fn}`) is skipped like the h() path skips it — it used to reach `_ssrAttrGen`, which invoked the function during render and baked its return; a literal `aria-*={false}` bakes `aria-*="false"` (was omitted); a method call (`x.join()`, `n.toFixed()`) no longer counts as a string proof (a null return baked `name="null"`), and `String(x)`/`Number(x)` prove a value only while the module does not rebind the global.
  - Plain Mode: a read inside a nested function is no longer hoisted into the effect's tracking prologue (it re-ran the effect on state the body never reads — a timer pile-up); a name shadowed inside the effect is not mistaken for the outer state; a hoisted deep path is optionally chained so the prologue cannot throw before the body's own guard.
  - `renderToString`/`renderToStream`: an accessor child of a raw-text element (`<script>`/`<style>`) whose value is not text is invoked once, not twice.
  - The native backend parses every filename as TSX exactly like the JS backend (a Vite `?v=` id, `.pyreon`, an uppercase extension used to parse as plain JavaScript and return raw JSX as a success); the Reactivity Lens reports props-backed component children; a native panic falls back to the JS backend as documented (`catch_unwind`).

- [#3671](https://github.com/pyreon/pyreon/pull/3671) [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming SSR: compiled (`ssrTemplate`) pages now stream Suspense boundaries — shell and fallback flush first — instead of arriving as one chunk after the slowest child. Also fixes `h(Suspense, { fallback }, child)` streaming an empty swap template (the stream read `props.children` only).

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

- [#2935](https://github.com/pyreon/pyreon/pull/2935) [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sole-child accessor slots are SSR-emitted without `<!--$-->…<!--/$-->` range markers.

  SSR wraps every reactive accessor's output in range markers because an accessor's DOM extent is runtime-unknowable — it can render zero nodes, one, or many. There is exactly one construct where it is knowable: an accessor that is its element's ONLY child, where the tag boundary already delimits the slot. Everything between `<a>` and `</a>` IS the extent, whatever the value. Those markers carried no information, so they are gone: 18 bytes of HTML per slot and, on hydration, a whole per-row DOM triplet locate-verify-remove replaced by a single node check.

  The elision is decided from the STATIC vnode shape (`children.length === 1 && typeof children[0] === 'function'`), never from the rendered value — so it is uniform across every value a slot can produce, which is what separates it from the value-conditional scheme that previously regressed 83/5000 parity-fuzz seeds by putting a marked range next to an unmarked one. An accessor with siblings, inside a Fragment, or at the root keeps its markers, because there the extent genuinely is unknowable.

  Four surfaces move together: `renderElement` and `streamElementNode` (`@pyreon/runtime-server`), `hydrateElement` plus the `<For>` row plan and the compiled-`_tpl` adopt verifier (`@pyreon/runtime-dom`), and the new `_escSole` emit in BOTH `@pyreon/compiler` backends. `_escSole` is a new `@pyreon/runtime-server` export: `_esc` with one extra branch that unwraps a function value without markers, which is what makes the emit correct for `{() => sig()}` (the accessor reaches the hole as a function) and `{sig()}` (the compiler wraps it, so it arrives as a value) alike.

  The marker triplet also carried a per-row structural guard on the hydration fast paths — it is what proved a compiled row's dynamic slot still held a TEXT node, so a row whose accessor rendered empty or a VNode bailed to the interpretive walk instead of binding the wrong node. With the markers gone that invariant is stated directly, in both `replayRowPlan` and the `_tpl` adopt replay.

  Verified at 20,000 seeds of the SSR↔hydration parity fuzz and 5,000 seeds each of the compiler's cross-backend `fuzz-equivalence` and the `_ssr`-vs-h() `ssr-template-fuzz`; the seed counts of all three are now overridable via `PYREON_FUZZ_SEEDS`.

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

- [#3715](https://github.com/pyreon/pyreon/pull/3715) [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR now waits for a `lazy()` component whose chunk has not loaded yet, the same way it waits for an async component. Before, `renderToStream` swapped an EMPTY template into a `<Suspense>` boundary, replacing the fallback with nothing, and `renderToString` left the fallback in place. This hit the first request after a lazily-evaluated chunk.

  `lazy()` exposes the settle promise as `__load()`. A streamed Suspense swap template is now bracketed with the same `<!--$-->…<!--/$-->` range the string renderer emits, so hydration adopts the swapped-in content instead of rebuilding it. Before, an async child was mounted a second time beside the server's copy.

  `pyreon doctor diagnose` now recognises the "Suspense boundary caught an error — fallback will remain" line. A failed `lazy()` import on the server surfaces there.

- [#3512](https://github.com/pyreon/pyreon/pull/3512) [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Isolate the `@pyreon/storage` and `@pyreon/state-tree` key-addressed registries per SSR request

  Both packages kept a module-level registry keyed by a user-chosen key — correct in a browser, where one process serves one user, and a cross-request state bleed on a server, where one process serves everyone.

  - `@pyreon/storage`'s registry cached the resolved SIGNAL per `backend:key`, so a second concurrent request's `useCookie('session')` was handed the signal the first request created, holding the first user's value. `setCookieSource`'s accessor form exists for exactly this case; the cache sat above it and short-circuited the read, so the accessor was consulted on the first request and never again. `useMemoryStorage`'s byte store had the same shape one layer down and is now request-scoped too.
  - `@pyreon/state-tree`'s `asHook(id)` was a process-global singleton, so two concurrent requests calling `Cart.asHook('cart')()` shared one instance.

  Both now mirror the `@pyreon/store` seam: a registry provider plus a `globalThis` setter that `@pyreon/runtime-server` picks up automatically inside `renderToString` / `renderToStream` / `runWithRequestContext`. No application wiring is required, and no package imports another. Client behaviour is unchanged — outside a request scope the provider answers `undefined` and the process-wide registry is used, so the storage refcount contract and the `asHook` singleton contract both hold exactly as before.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3192](https://github.com/pyreon/pyreon/pull/3192) [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Per-request store isolation is now automatic; it used to be opt-in, and
  nothing opted in.**

  `@pyreon/store`'s registry is a module-level `Map`, and `@pyreon/runtime-server`
  exposed `configureStoreIsolation(setter)` to swap in an AsyncLocalStorage-backed
  provider. That was documented everywhere — README, manifest, generated docs all
  said "call once at startup or concurrent requests share one global store
  registry". Nothing called it.

  The seam takes a _setter_ as an argument for a reason: `@pyreon/server` and
  `@pyreon/zero` own the server and neither depends on `@pyreon/store`, so neither
  _can_ wire it. That left the application author, reached only through a
  paragraph in a package they never import. Verified on the default path — two
  `runWithRequestContext` calls, which is exactly what two concurrent SSR renders
  are, and the second read the first's store value.

  `@pyreon/store` now publishes its setter on a `globalThis` seam when it loads on
  a server, and the renderer picks it up at its render choke point — the same
  shape as `__PYREON_STYLER_COLLECT__`, and for the same reason. No import in
  either direction; the browser pays nothing.

  `configureStoreIsolation` keeps working and still wins, but it is now the
  override rather than the switch: reach for it to supply a custom provider (a
  shared build-time cache across SSG pages, a test double). An app that already
  calls it is unaffected.

  **Behaviour change worth knowing about:** an SSG build that deliberately relied
  on one registry persisting across page renders now gets a fresh one per render.
  That was already a bug in the other direction — page 2 could ship page 1's state
  — but if you want the old behaviour, pass your own provider.

- [#3069](https://github.com/pyreon/pyreon/pull/3069) [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - String-mode SSR no longer leaks CSS between requests. The styler's server rule buffer was never reset, so a page's `<style>` carried every rule an earlier request had inserted (ssr-showcase `/posts/1`: 2,850 B, then 12,710 B after one `/sections` request), and prerendered page CSS depended on prerender order. `runWithRequestContext` is now a styler request scope, render sites that hand out a cached class mark it used (`sheet.markUsed`), and module-level `keyframes` / static `createGlobalStyle` rules are emitted to every request. `ssg.cssMode: 'asset'` now writes one file per distinct rule set instead of linking every page to the first page's CSS.

- [#2809](https://github.com/pyreon/pyreon/pull/2809) [`ba24de3`](https://github.com/pyreon/pyreon/commit/ba24de3274c315abf9f3f6c90ebe38e8390090bb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<textarea value>` SSR emits the value as text content, not a dead attribute

  `<textarea>` has no `value` CONTENT attribute — the value _is_ the element's
  text content — so `<textarea value="hello"></textarea>` is ignored by the HTML
  parser and renders **blank**. Any server-rendered prefilled textarea (a bio, a
  comment draft, a description) came back empty, filled in only after hydration,
  and stayed empty with JS off.

  It was also an SSR/client divergence, since the client was already correct:
  `applyProps` sets the `.value` PROPERTY rather than an attribute.

  This is the sibling of the `<select value>` class (PZ-09) and was missed when
  that landed — the same "a control whose value is not an attribute" shape, in the
  only other element that has it. Both the string and stream paths are fixed;
  they are separate code paths and a fix to one is not a fix to the other.

  Value wins over children, because that is what the client does: a `.value`
  property set after children mount overrides the text content. `<input value>`
  is untouched — it has a real value attribute.

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/core@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Patch Changes

- Stop reading `process.env.NODE_ENV` once per element during SSR. (dfc3f03)

  `warnIfUnsafeTag` runs for every element rendered and gated itself with an
  inline `process.env.NODE_ENV === 'production'` check. In Node that is not a
  constant — it is a getter over the real environ, measured at 767ns per read vs
  25.6ns for a resolved value. A CPU profile of a 1,000-row `h()` render showed
  that single check at **36.7% of SSR self-time**.

  The gate is now resolved ONCE at module init by selecting a no-op implementation
  in production. Measured on Node, paired before/after per round:

      4.723ms -> 2.868ms   (1.65x)
      2.568ms -> 0.933ms   (2.75x)
      1.414ms -> 0.756ms   (1.87x)

  Bundled consumers are unaffected: the ternary condition is still the bare inline
  expression, so a bundler define folds it to `true`, the ternary collapses to the
  no-op, and the warning string becomes unreachable and tree-shakes.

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

- SSR now emits `class=""` for an EMPTY-STRING class resolution (nullish stays omitted), across all emission paths: `renderPropValue`, `_ssrAttr`, and both compiler backends' static bakes. The client has always materialized `class=""` for the same value (`[class]` attribute selectors distinguish presence), so omitting it server-side was a real SSR/CSR parity divergence — CSS matching `[class]` behaved differently before and after hydration — and it forced hydration adoption to pay an attribute write per row purely to materialize the attribute. The SSR render-fuzz byte-identity gate verified all four sites agree. (9729e91)
- Updated dependencies:
  - @pyreon/reactivity@0.51.0
  - @pyreon/core@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- [#2375](https://github.com/pyreon/pyreon/pull/2375) [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR compile-to-string fast path: fused keyed-`<For>` emit. A `<For each by>{(item) => <el…>}</For>` child no longer bails its parent `_ssr` template to the h() walk — the parent skeleton compiles and the For lowers to one `_ssrForKeyed(each, by, item)` hole (new `@pyreon/runtime-server` export): a single tight loop producing the exact `<!--pyreon-for-->`/`<!--k:KEY-->` bytes of `renderForItems` while skipping the per-row `renderNode` dispatch + `RawHtml` unwrap. Byte-identical to the h() path by construction (locked by the runtime-dom differential + hydration cases, the compiler emit suite, and an explicit JS↔native byte-equality spec — the fuzz grammar generates no `<For>`); both compiler backends emit it. Bail conditions are exact (`fallback`, spreads, block-bodied or non-arrow children, ineligible item elements keep the h() path). Eligible SSR pages with keyed lists render substantially faster. The item callback compiles in a dedicated 'foritem' mode — recursed child semantics (wrap markers preserved) with a plain-string `_ssrItem` return, dropping the per-row `RawHtml` allocation (~5-7% additional on 100-1000-row pages; bytes identical, locked by the same differential).

- [#2382](https://github.com/pyreon/pyreon/pull/2382) [`a2504ff`](https://github.com/pyreon/pyreon/commit/a2504ff1f60151be605159aa0fd9d5692a879535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(ssr): `_ssr` / `_ssrItem` take positional hole params — ~7% off a 1000-row SSR render

  The compiled SSR fast path builds each row through `_ssrItem(statics, h0, h1, …)`.
  Both entries declared their holes as a rest array, allocating one throwaway array
  per call — 1000 per 1000-row render — and then walking them through a generic
  per-hole dispatch loop.

  A CPU profile at 1000 rows attributed ~21.6% of self time to that walk, against a
  Vue profile that is ~44% irreducible `escapeHtml` with no equivalent loop at all.
  Both entries now take positional hole params (`a..f` + a trailing `...rest`) with a
  fused all-string fast path, measured at **~7% off the whole render** (median
  203.6 → 188.8 µs; 8/8 paired passes, lead order alternated).

  Byte-identical by construction: any non-string hole (a nested `RawHtml`, an async
  `Promise`) or an arity past the fused arms falls through to the unchanged generic
  walk, and the fast path keys on the hole count actually passed — not on
  `statics.length` — so it reproduces the previous behaviour exactly, including the
  arity-mismatch shapes the compiler never emits.

  Call sites are unchanged (the compiler already emits holes positionally), so there
  is no compiler change, no emit change, and no Rust-backend mirror.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/core@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715)]:
  - @pyreon/core@0.47.0
  - @pyreon/reactivity@0.47.0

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

### Patch Changes

- Updated dependencies [[`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/reactivity@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0

## 0.40.0

### Patch Changes

- [#2073](https://github.com/pyreon/pyreon/pull/2073) [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: `<select value>` binding applied after option children exist, as a property (PZ-09)

  `HTMLSelectElement` has no `value` content attribute and its `.value` property setter selects a matching `<option>` — so the value must be applied AFTER the options exist. Four broken cells fixed:

  - **compiler** (both backends, byte-identical): static `value="b"` is never baked into the `_tpl` HTML (dead attribute the parser ignores) — a one-time `el.value = …` property set is emitted instead; and EVERY select-value bind line (static set and reactive `_bindDirect`) is deferred past the element's children lines, so the eager initial update sees `_mountSlot`-mounted dynamic options. Omit-semantic shapes (`undefined`/`null`/`false`) still emit nothing.
  - **runtime-dom**: `mountElement` and `hydrateElement` exclude `value` from the pre-children `applyProps` pass for `<select>` and apply it post-children via the new `applySelectValueProp` (descriptor-aware — reactive accessors get their initial run post-children too). Fixes both static and reactive initials on the `h()` path, and hydration across child-mismatch re-mounts.
  - **runtime-server**: SSR no longer serializes the dead `value` attribute on `<select>` — the matching `<option>` is marked `selected` instead (String()-coerced first-match; option value falls back to its text per HTML semantics; options with their own `selected` prop stay author-controlled). String and streaming renderers agree; the select frame flows via `AsyncLocalStorage` so concurrent renders/streams can't cross-contaminate.

  Known gaps (documented): spread `value` (`<select {...props}>`) on the compiled template path still applies before dynamic options; array values on `multiple` selects are unsupported on both client and server (String()-coerced, matching the DOM property setter).

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Patch Changes

- [#2001](https://github.com/pyreon/pyreon/pull/2001) [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: kill the `__DEV__` const-alias dev gates — edge/workerd SSR bundles no longer ship dev counters + warnings

  A prod-bundle sweep across every published package (fundamentals + ui-system + core, probing minified NODE_ENV=production bundles for dev survivors) found one remaining instance class of the documented `__DEV__`-alias anti-pattern: `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` in 6 files. The alias is non-constant under a bundler's define (the `typeof process` prefix stays dynamic on non-Node platforms, and const-aliases don't propagate anyway), so **edge/workerd SSR bundles — which minify these files — shipped every perf counter and dev warning**. `@pyreon/runtime-server` was the worst: 9 counters + the Suspense-timeout warning + the tag-name validator survived in production (−423 B gz / −8% after the fix).

  Fixed to the repo-standard bare inline `process.env.NODE_ENV !== 'production'` at every site in: `@pyreon/runtime-server` (14 sites), `@pyreon/server` `handler.ts`, `@pyreon/zero` `isr.ts` + `ssg-plugin.ts`, `@pyreon/vite-plugin`, `@pyreon/zero-content` `config.ts`. Zero behavior change in dev or Node prod (the gate evaluates identically at runtime); the win is bundle-level. Locked by a bisect-verified tree-shake test that bundles the real runtime-server entry for the browser platform (the edge-bundle simulation — `platform: 'node'` masks the bug because esbuild folds `typeof process` there) and asserts counters + dev-warning strings are absent in prod / present in dev. The runtime-server bundle budget is ratcheted down 6,144 → 5,248 B. Everything else in the sweep came back clean — the `[Pyreon]` strings surviving in fundamentals bundles are all legitimate `throw` error paths that must ship.

- [#1992](https://github.com/pyreon/pyreon/pull/1992) [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a family of SSR↔hydration bugs found by a new differential parity fuzzer (render on the server, hydrate over the SSR HTML, and independently mount fresh on the client — assert zero hydration mismatch, identical DOM, and identical DOM after identical signal flips).

  - **`<For>` duplicated its list on hydration** — hydration mounted fresh keyed rows but left the SSR rows in the DOM (every hydrated list rendered twice) and returned a broken sibling cursor that cascaded mismatches through the rest of the parent. Hydration now consumes the bounded `<!--pyreon-for-->…<!--/pyreon-for-->` SSR block and swaps it.
  - **Adjacent text-producing children corrupted the cursor** — the HTML parser merges back-to-back text (`{23}{'hello'}` → one `"23hello"` node); hydration removed the whole merged node for the first child, dropping the rest. It now adopts each child's prefix via `splitText`.
  - **Reactive accessor children with a multi-root initial** (fragment / component subtree / `<For>`) removed exactly ONE SSR node before re-mounting, leaving the rest duplicated. The SSR renderer now wraps every reactive-accessor child in `<!--$-->…<!--/$-->` hydration range markers (the analogue of the existing `<!--k:-->` / `<!--pyreon-for-->` markers, and of Solid's `<!--$-->`), and hydration swaps the whole marked range.
  - **Empty-initial reactive text mis-anchored its binding** at the parent anchor instead of the cursor, corrupting sibling order.
  - **A `Fragment` whose sole child is text wiped its siblings** (client mount): `mountChildren`'s `textContent =` fast path replaced the parent's entire child list — it now requires an empty parent.
  - **Static text mounted inside a reactive boundary leaked on teardown** — its cleanup was `noop`, so an accessor flipping away from a fragment-of-text orphaned the old text (`() => cond ? <>a b</> : 'x'` → `"abx"`). The cleanup now removes the text node at reactive-boundary depth (matching the reactive-text fast path).
  - **A reactive text accessor that later yields a VNode** rendered `"[object Object]"` (the text fast path did `text.data = String(v)` unconditionally). A new shared `bindPolymorphicText` upgrades the text binding to a subtree mount when the value stops being text (and back), used by both the client fast path and the hydration text-adoption paths.

  Note: reactive-accessor children now carry `<!--$-->…<!--/$-->` comment markers in SSR output (required for correct hydration extent). Snapshot/string assertions on SSR HTML for dynamic content should account for them.

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/core@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0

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

- [#1650](https://github.com/pyreon/pyreon/pull/1650) [`368a609`](https://github.com/pyreon/pyreon/commit/368a6090c867e2dd6c37413e0656fe57a7e1e63c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Custom-Property Style Extraction (CPSE) — engine + opt-in `cpseStyled` integration

  The fundamental fix for the rocketstyle styling-runtime cost: **decouple a style
  prop's CSS-rule identity from its value identity** so styling cost is flat in
  style-value cardinality (and dynamic values are free), instead of O(distinct
  value tuples). See `.claude/audits/custom-property-style-extraction-2026-06-22.md`.

  **`@pyreon/unistyle` (new, additive):**

  - `styles()` gains an `extractVars` mode — every flat `prop: value` declaration
    becomes a value-agnostic `prop: var(--u-<hash>)` and the value is collected
    into a sink (reuses all of `processDescriptor`'s resolution; structural
    fragments pass through). Absent ⇒ byte-identical to today.
  - `extractStyleVar`, `cpseVarName`, `cpseRewrite` — the extraction primitives.
  - `cpseStyled(tag)` — a styled primitive that applies CPSE: a value-agnostic
    class cached by property-set (N distinct values → ONE class, ONE
    `styler.resolve`) + per-instance inline custom properties; dynamic
    (signal-driven) values patch the inline property with no re-resolve. Opt-in,
    zero blast radius on the existing `styled`/`Element`/`rocketstyle` paths.

  **`@pyreon/runtime-server` (fix):** `normalizeStyle` now preserves CSS
  custom-property names (`--x`) verbatim instead of kebab-casing them — parity
  with the client `applyStyleProp` guard. Closes a latent SSR/client divergence
  for any `--Custom`-cased property (the inline custom properties CPSE emits).

  **Proven:** counter harness asserts O(N)→O(1) (100 distinct values: 100
  resolves + 100 rules classic vs 1 + 1 under CPSE); real-Chromium proves a real
  `cpseStyled` component renders N distinct values from ONE class + ONE resolve,
  with computed-style parity, nesting-safety, and dynamic updates at zero extra
  resolve; SSR parity proven by composition (cpseStyled VNode shape +
  normalizeStyle `--` serialization), each bisect-verified.

  **Staged (not in this release):** the `init({ styleExtraction })` flag +
  auto-migrating the default `styled`/`Element`/`rocketstyle` pipeline (broad
  blast radius — the regression-gated rollout), and responsive-array assembly in
  `cpseStyled` (the engine supports per-breakpoint var naming today).

- Updated dependencies [[`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165)]:
  - @pyreon/core@0.35.0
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
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.32.0

### Minor Changes

- [#1466](https://github.com/pyreon/pyreon/pull/1466) [`ae3c3fd`](https://github.com/pyreon/pyreon/commit/ae3c3fd529250e7211657e4283fb5e6c3246bf00) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming SSR no longer FOUCs Suspense-boundary content. `@pyreon/styler`'s `sheet.flushSSRPending()` (new) returns CSS rules collected since the previous flush + advances a watermark; the SSR-only module init registers it on `globalThis.__PYREON_STYLER_FLUSH__`. `@pyreon/runtime-server`'s `renderToStream` calls the hook (a) once after the synchronous shell render — emitting `<style data-pyreon-stream="shell">…</style>` inline at the top of the app body so shell content is styled before any Suspense resolves; (b) inside every `streamSuspenseBoundary`, BEFORE the `<template>`, so each boundary's resolved HTML arrives with its styles already in the page. No hard `runtime-server → styler` dependency (mirrors the `__pyreon_count__` perf-counter and SSG-plugin lookup pattern); the boundary path is a no-op when styler isn't loaded. Bundle cost: ~239 gz across the two packages (+129 styler, +110 runtime-server) — both within budget. Closes the FOUC observable in `examples/cpa-pw-app-solid` (`mode: 'ssr', ssr: { mode: 'stream' }`). Bisect-verified at both layers: 13 sheet unit specs cover the watermark / `@layer` ordering / reset semantics; 7 runtime-server integration specs cover the shell + per-boundary flush ordering, the `</style` escape, the multi-boundary case, and the no-hook graceful no-op. Companion cleanup: stale HMR-staleness comment in `styler/styled.tsx` was rewritten to reflect that the `onSheetClear` subscriber wired at module top already drops the static-VNode cache on `sheet.clearAll()` (the comment documented a gap that had already been closed).

### Patch Changes

- [#1517](https://github.com/pyreon/pyreon/pull/1517) [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Unified string-mode render pipeline + a shipped `useRequestLocals` fix.

  **New `renderPage()` in `@pyreon/server`** — the one per-page render sequence (preload with `redirect()` catching → render with head collection → CSS-in-JS collect → loader-data script → HTTP status via the `notFoundComponent` chain), now shared by the production handler, zero's SSG prerender entry, and zero's dev SSR middleware. Pre-unification each consumer hand-copied the sequence and the copies drifted (styler tag missing from SSG, dual noindex call sites, serializer divergence). Template composition and streaming stay caller-specific by design.

  **Fixed: request-level `provide()` never reached rendered components.** `renderToString` / `renderToStream` always opened a FRESH ALS context stack, silently discarding every request-level provide — so `provideRequestLocals(ctx.locals)` in the handler never made `useRequestLocals()` resolve anything but the default inside a component, despite the documented contract. Both renderers now INHERIT an active `runWithRequestContext` scope (bare calls keep their fresh isolated stack). Bisect-verified regression specs at both the runtime-server and renderPage layers.

  Dev-SSR behavior change (zero): a loader-thrown `redirect()` in `vite dev` now produces a redirect page (meta-refresh + status) matching production's 302/307 semantics, instead of escaping to the Vite error overlay.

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

- [#1545](https://github.com/pyreon/pyreon/pull/1545) [`d38bed4`](https://github.com/pyreon/pyreon/commit/d38bed4ce425f6fe804e56df84a0e80e6d22a198) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR hot-path optimizations from a CPU-profiling campaign against real-app-shaped trees (`scripts/bench-ssr.ts`): escapeHtml's dirty path drops the callback-replace for a charCode scan with lazy slicing (escaping measured ~19% of non-GC render time); `safeKeyForMarker` adds fast paths for numeric and `[\w.:]` keys (the dominant `<For>` key shapes — skips encodeURIComponent, ~7% of list-heavy renders) while dash-bearing keys keep the full `%2D` encoding so the `<!--k:KEY-->` comment-safety contract is unchanged (bisect-locked security spec); `isVoidElement` stops allocating a per-element `toLowerCase` string; `toAttrName` memoizes resolved+escaped attribute names; `renderPropSkipped` probes `on[A-Z]` via charCodes instead of a regex. Interleaved A/B/A/B benchmark (output byte-identical): blog-index-shaped pages −10%, 1k-row table −13% per render. 14 new edge-case lock specs.

- [#1508](https://github.com/pyreon/pyreon/pull/1508) [`a72f972`](https://github.com/pyreon/pyreon/commit/a72f972050edceda52888fa93b8c763a2c71b86a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `renderToString` rewritten to a maybe-sync renderer — every function in the string-render family now returns `string | Promise<string>` instead of always-`Promise<string>`. Fully-synchronous subtrees (the overwhelming majority — async components are rare) concatenate plain strings with ZERO promise hops; only a genuine `async function Component()` promotes its own subtree to a Promise, with `.then` continuations resuming the sequential child walk so strict left-to-right sibling order, provider visibility across async boundaries, and the context-stack trim-after-settle semantics are all preserved (locked by the new `maybe-sync-order.test.ts` contract specs).

  Why: the previous `async renderNode` + `html += await renderNode(child)` shape paid promise machinery at every node — on a 500-node SSR page (~100 RouterLinks) that was ~90µs of pure promise overhead per render against ~10µs of actual HTML work.

  Measured (M3 Max, Bun, production, controlled A/B): `renderToString` scenarios — empty +43% (697K renders/s), simple-5-routes +51% (220K/s), links-100 +41% (15.1K/s), layouts-26-params +78% (38.5K/s). Full `@pyreon/server` handler throughput (zero's SSR/ISR request path): simple +24% (206K req/s), medium-10-routes +32% (186K req/s), nested-5-deep +45% (114K req/s). Every zero SSR/ISR request and every SSG page build renders through this path.

  Public API unchanged — `renderToString` still returns `Promise<string>`; only the internal tree walk is promise-free for sync trees. The streaming path (`renderToStream`) is untouched (progressive flushing is inherently async).

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.30.0

### Minor Changes

- [#1357](https://github.com/pyreon/pyreon/pull/1357) [`4c9844d`](https://github.com/pyreon/pyreon/commit/4c9844d4a408549ad48e3d93bbf686ba946032da) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Image priority>` coverage bundle — closes 3 gates left open by [#1353](https://github.com/pyreon/pyreon/issues/1353) + fixes a real framework bug surfaced during e2e.

  **Framework bug fixed.** Pyreon's SSR `toAttrName` kebab-cased ALL camelCase props (`srcSet → src-set`, `fetchPriority → fetch-priority`, `crossOrigin → cross-origin`) — but these are STANDARD HTML attributes the spec defines as LOWERCASE-NO-DASH. Browsers silently ignore `fetch-priority`/`src-set`/`cross-origin`, so a body `<img fetchPriority="high" srcSet="…">` rendered correctly to Pyreon's eyes but produced HTML the preload scanner couldn't act on.

  Fix: a `HTML_ATTRIBUTE_MAP` allow-list in `@pyreon/runtime-server`'s `toAttrName` carves out the React-style camelCase props that map to lowercase HTML attrs. Mirrors React's `possibleStandardNames`. Pre-existing kebab default still applies to user-defined / unknown camelCase props (e.g. `dataTestId → data-test-id` — test in `ssr.test.ts:650` still passes).

  | JSX prop         | Before            | After                                 |
  | ---------------- | ----------------- | ------------------------------------- |
  | `srcSet`         | `src-set`         | `srcset`                              |
  | `fetchPriority`  | `fetch-priority`  | `fetchpriority`                       |
  | `crossOrigin`    | `cross-origin`    | `crossorigin`                         |
  | `referrerPolicy` | `referrer-policy` | `referrerpolicy`                      |
  | `tabIndex`       | `tab-index`       | `tabindex`                            |
  | `readOnly`       | `read-only`       | `readonly`                            |
  | `maxLength`      | `max-length`      | `maxlength`                           |
  | `colSpan`        | `col-span`        | `colspan`                             |
  | `autoComplete`   | `auto-complete`   | `autocomplete`                        |
  | `acceptCharset`  | `accept-charset`  | `accept-charset` (kebab — HTML spec)  |
  | `httpEquiv`      | `http-equiv`      | `http-equiv` (kebab — HTML spec)      |
  | `dataTestId`     | `data-test-id`    | `data-test-id` (unchanged — fallback) |

  3 new regression tests in `runtime-server/src/tests/ssr.test.ts` lock the allow-list (lowercase, kebab, boolean attrs). Bisect-verified: reverting the allow-list to the old kebab default fails 2 of 3 specs with `expected '<img src-set=…' to contain 'srcset='`. Restored → 169/169 pass.

  **Coverage closures for PR [#1353](https://github.com/pyreon/pyreon/issues/1353):**

  - **`docs/docs/images-and-fonts.md`** — new documentation page covering the bi-modal `<Image>` API (descriptor + string forms), descriptor `toString` compat, `createImageRegistry`, priority preload semantics, font self-hosting + preload, and the `image: false` / `font: false` opt-out grammar (PR [#1356](https://github.com/pyreon/pyreon/issues/1356)). Wired into the VitePress sidebar between SSG and Create Zero.
  - **verify-modes cell** — the existing `ssr-showcase × ssg` autodetect cell now asserts `dist/image-priority-probe/index.html` carries `<link rel="preload" as="image" fetchpriority="high" imagesrcset="…" crossorigin="anonymous">` in `<head>`. **Bisect-verified end-to-end**: stashing the `useHead` block fails the cell with the documented error message; restoring → 23/23 modes green.
  - **Real-Chromium e2e** — 2 specs in `e2e/ssr-showcase.spec.ts`: (a) preload `<link>` is present in the initial HTML response (before hydration runs — preload scanner can see it), (b) body `<img>` carries `fetchpriority="high"` + `loading="eager"`. The second spec is what surfaced the framework bug above.
  - **`examples/ssr-showcase/src/routes/image-priority-probe.tsx`** — minimal route exercising `<Image priority>` with `srcset` + cross-origin URL. Drives both gates above.

  **Validation:** 23/23 verify-modes • 1193/1194 zero • 169/169 runtime-server (+3 new) • 2/2 priority preload e2e • 117/117 ssr-showcase e2e • 11/11 validate-fast gates • typecheck + lint clean.

- [#1362](https://github.com/pyreon/pyreon/pull/1362) [`d040055`](https://github.com/pyreon/pyreon/commit/d040055e793c3b3e68cd58a286327655aee7ab6e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SVG attribute mapping + expanded HTML attr coverage in SSR.

  **The bug class:** PR [#1357](https://github.com/pyreon/pyreon/issues/1357) added `HTML_ATTRIBUTE_MAP` to fix React-camelCase attrs the SSR kebab default broke (`fetchPriority → fetch-priority` was browser-ignored). The audit for other framework components surfaced TWO remaining gaps:

  1. **SVG attributes** — user-written JSX `<svg viewBox=...>` kebabs to `view-box` (browser-ignored). `<path strokeWidth=2>` kebabs to `stroke-width` which actually happens to match SVG's CSS-property convention, but the framework's behavior was "accidentally correct" not "knows what SVG needs." `theme.tsx` + `favicon.ts` authors wrote `stroke-width` directly in JSX as a workaround — the framework now handles either source spelling.
  2. **Additional HTML attrs** — `useMap`, `frameBorder`, `marginHeight`/`marginWidth`, `allowFullScreen`, `mediaGroup`, `controlsList`, `disablePictureInPicture`, `disableRemotePlayback`, `radioGroup`, `srcLang`, `popoverTarget` / `popoverTargetAction`, `noValidate`, `allowTransparency` — 15 standard React-camelCase HTML attrs that pre-fix kebabed wrong (`<form noValidate>` → `<form no-validate>`, browser-ignored).

  **Fix:**

  - **`HTML_ATTRIBUTE_MAP` extended** with the 15 missing standard HTML attrs.
  - **`SVG_ATTRIBUTE_MAP` added** with ~90 SVG attrs split into two classes per the SVG spec:
    - **Canonical camelCase preserved** (51 entries): `viewBox`, `preserveAspectRatio`, `gradientUnits`, `gradientTransform`, `patternUnits`, `attributeName`, `keySplines`, `numOctaves`, `pathLength`, `stdDeviation`, etc. SVG is case-sensitive; the kebab default emits `view-box` which browsers silently ignore.
    - **CSS-property style kebab** (33 entries): `strokeWidth → stroke-width`, `strokeLinecap → stroke-linecap`, `textAnchor → text-anchor`, `markerEnd → marker-end`, `clipPath → clip-path`, `floodColor → flood-color`, `stopColor → stop-color`, etc. These coincide with the kebab fallback but the explicit map documents the contract.
  - **Lookup order** in `toAttrName`: HTML_ATTRIBUTE_MAP → SVG_ATTRIBUTE_MAP → kebab fallback. HTML wins when an attr is in both maps (e.g. `tabIndex` is in HTML).

  **Back-compat preserved**: kebab-cased SVG attrs in user JSX (`<path stroke-width="2">`) continue to work — they pass through the fallback unchanged (no uppercase chars to replace).

  **Validation:**

  - ✅ **+7 regression specs** in `ssr.test.ts`:
    - 1 for the 13 new HTML attrs (positive + negative kebab assertions)
    - 5 for SVG (camelCase preservation, CSS-property kebab, gradient/pattern, single-word pass-through, back-compat kebab source)
    - 1 for marker-style kebab attrs (`markerEnd`/`clipPath`/`floodColor`)
  - ✅ **Bisect-verified at 2 layers**:
    - Removing `SVG_ATTRIBUTE_MAP` → 2 SVG canonical-camelCase specs fail (`view-box`/`gradient-units`)
    - Removing the new HTML entries → 1 spec fails with the 13 broken attrs listed
  - ✅ **176/176** runtime-server tests pass; **1262/1263** zero pass; **23/23** verify-modes; **11/11** validate-fast.

  The SVG_ATTRIBUTE_MAP and the extended HTML_ATTRIBUTE_MAP together cover the production set of standard attributes a Pyreon user is likely to write in JSX. Exotic SVG attrs (`xChannelSelector` etc.) are included; mathematical SVG filter attrs are covered. Framework-internal author workarounds (`stroke-width` written directly in JSX) keep working unchanged.

  **Why this matters now**: PR [#1357](https://github.com/pyreon/pyreon/issues/1357) fixed `<Image priority>`'s body `<img fetchPriority="high">`. Users writing custom SVG in their own components hit the same bug class — `<svg viewBox=...>` is a far more common shape than `<img fetchPriority=...>`. Closes the audit gap proactively before any user reports the silent SVG breakage.

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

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

- [#1314](https://github.com/pyreon/pyreon/pull/1314) [`9a863b7`](https://github.com/pyreon/pyreon/commit/9a863b71e946898ab2a8dac7051cef30adada7b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-server): allow `data:image/*` placeholders through the SSR URL guard

  SSR/SSG stripped **all** `data:` URIs from URL-bearing attributes, silently
  dropping the `imagePlugin` blur/color placeholders (`data:image/webp;base64,…`,
  `data:image/svg+xml,…`) from prerendered static HTML — `<img>`/`<video>` shipped
  with no `src`/`poster`. The client-side guard fix (`@pyreon/runtime-dom`, 0.28.1)
  only repaired post-hydration; the static markup `renderToString` /
  `renderToStream` emit was unchanged.

  Ports the client allowlist to the SSR renderer: a raster
  (`png`/`jpeg`/`gif`/`webp`/`avif`/…) or non-scripted-SVG `data:image/*` URI on an
  image-source attribute (`src`/`srcset`/`poster`) of an image-context element
  (`<img>`/`<source>`/`<video>`) now renders. Everything previously blocked stays
  blocked: `data:text/html` on `<iframe>`/`<object>`, `data:image` on
  non-image-context elements (`<a>`, `<embed>`), SVG carrying `<script>`/`on*=`
  handlers (base64 + url-encoded payloads decoded and scanned), and `javascript:`
  everywhere. `renderProp` now receives the element tag so the guard can check
  image context.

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

## 0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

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

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd)]:
  - @pyreon/core@0.24.0
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Minor Changes

- [#745](https://github.com/pyreon/pyreon/pull/745) [`f833a99`](https://github.com/pyreon/pyreon/commit/f833a997bbc04aa5ba94d0d5dd334628871aaa9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: close the three deferred SSR/ISR gaps from the deep-analysis pass

  Three independent fixes that close gaps explicitly deferred in earlier
  PRs ([#738](https://github.com/pyreon/pyreon/issues/738)/[#740](https://github.com/pyreon/pyreon/issues/740)/[#742](https://github.com/pyreon/pyreon/issues/742)/[#744](https://github.com/pyreon/pyreon/issues/744)) but called out as required by the goal-hook.

  ### 1. `renderToStream(root, { signal })` — AbortSignal threading

  `renderToStream` now accepts `{ signal?: AbortSignal }`. The internal
  controller forwards client-disconnect (`ReadableStream.cancel()`) AND
  upstream aborts to a shared signal; the drain loop races each pending
  Suspense batch against the abort-promise so the stream closes promptly
  when the consumer hangs up. Per-boundary resolvers check
  `ctx.signal.aborted` before enqueueing post-resolve HTML.

  Before: a client navigating mid-stream left in-flight Suspense work
  awaited server-side until its 30s timeout. Wasted CPU per dropped
  connection.

  After: cancellation propagates within ms; pending boundaries skip the
  swap. Tests (`tests/integration.test.ts`): upstream-abort skips
  post-resolve enqueue, pre-aborted signal still emits sync portion,
  `ReadableStream.cancel()` closes the stream within 100ms (well under
  the 200ms test boundary's pending work).

  ### 2. `ISRConfig.revalidateRequest` — auth-gated revalidation hook

  New optional `(req: Request) => Request | null`. Lets auth-gated
  `cacheKey` setups scope revalidation explicitly:

  - Return a custom `Request` (e.g. stripped cookies for anonymous
    revalidation) — used in place of the original.
  - Return `null` — SKIP revalidation entirely for this entry (stale
    stays stale until next live request).

  Closes the footgun where the default behaviour re-uses the original
  user's cookies for the background revalidation — if the session has
  expired since cache-write, the new render may misbehave or embed
  stale auth data. Tests: 2 specs covering null=skip and custom-request
  scrubbing cookies.

  ### 3. Cloudflare `_worker.js` runtime-contract gate

  New regression assertion in `adapters.test.ts` cloudflare suite: the
  emitted `_worker.js` MUST contain none of `node:` imports / `fs` /
  `path` / `__dirname` / `__filename` / `fileURLToPath` / `Buffer` /
  `process.env`. Locks the Web-standard runtime contract — any future
  template change that accidentally grows a Node API fails CI here
  instead of 500ing in production on Cloudflare Workers (which doesn't
  expose those APIs without the `nodejs_compat` flag).

  The `node:fs/promises` / `node:path` USE inside cloudflare.ts itself
  is build-time-only (runs in Node during `vite build`) and is
  unaffected — this check covers the EMITTED file.

  ### Net diff

  +220 / -10 lines (impl + 5 new tests + JSDoc + changeset). All
  existing suites pass unchanged: runtime-server 35+ tests, zero ISR
  15/15, adapters 37/37, typecheck + lint + build clean across both
  packages, gen-docs + check-doc-claims green.

- [#757](https://github.com/pyreon/pyreon/pull/757) [`7632934`](https://github.com/pyreon/pyreon/commit/763293492a26d48e4a7b1b28e42a519677702b35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `renderToStream` and `createHandler` (stream mode) now accept a configurable per-boundary Suspense timeout: `suspenseTimeoutMs?: number`. Defaults to `30_000` ms (unchanged from prior hard-coded behavior), so unset is byte-identical. Pass a smaller number (e.g. `5_000`–`10_000`) for tight-SLA user-facing deploys where the fallback is preferable to a delayed render, or pass `Infinity` to disable the timeout entirely for renders that legitimately need long async work (exports, reports, scheduled jobs). Values ≤0 or `NaN` fall back to the default — invalid input from a config layer can't accidentally drop every boundary.

  This completes the streaming control surface alongside the AbortSignal wire (`signal?: AbortSignal`, shipped in [#745](https://github.com/pyreon/pyreon/issues/745) + [#749](https://github.com/pyreon/pyreon/issues/749)).

  **`@pyreon/runtime-server`**: `RenderToStreamOptions` gains `suspenseTimeoutMs?: number`. Threaded into the internal `StreamCtx` and consumed by `streamSuspenseBoundary`. The `Infinity` case skips the `Promise.race` entirely (no setTimeout, no clearTimeout) — only the AbortSignal can stop a boundary in that mode.

  **`@pyreon/server`**: `HandlerOptions` gains `suspenseTimeoutMs?: number`, forwarded through `renderStreamResponse` → `renderToStream` only when defined (so unconfigured deploys land on `renderToStream`'s defaults byte-identically).

  **Tests**: 4 new specs in `runtime-server/src/tests/ssr.test.ts` (`renderToStream — suspenseTimeoutMs config`) covering explicit short timeout, default preservation, invalid-value fallback, and `Infinity` opt-out. 1 new integration spec in `server/src/tests/server.test.ts` proving the handler's option threads end-to-end.

  **Bisect-verified**:

  - Revert the `ctx.suspenseTimeoutMs` read to the hard-coded `30_000` → "explicit short timeout drops post-resolve content" spec fails (100ms boundary completes against the still-30s timeout); restored → passes.
  - Revert the createHandler forward (drop `suspenseTimeoutMs` from `renderStreamResponse` call) → "stream mode forwards suspenseTimeoutMs" spec fails the same way; restored → passes.
  - Both restored: runtime-server **150/150** + server **168/168 × 5 stability runs**. Lint + typecheck clean. No lockfile drift. No `TEMP BISECT` remnants. `gen-docs --check` clean.

  Manifest + MCP `api-reference` + `llms-full.txt` updated to document the new option and the `signal` option (the latter shipped in [#749](https://github.com/pyreon/pyreon/issues/749) but the manifest entry hadn't been updated). The "30s timeout" foot-gun in `mistakes[]` now mentions the configurability and the `Infinity` opt-out.

### Patch Changes

- [#748](https://github.com/pyreon/pyreon/pull/748) [`2976aa8`](https://github.com/pyreon/pyreon/commit/2976aa84213b479b4d045a83143b3a4a3d89aedf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(server, runtime-server): Class I orphaned timer in prerender + Suspense streaming (audit-leak-classes discoveries)

  Two real Class I instances surfaced by the new `audit-leak-classes`
  script's `promise-race-no-clear` detector — bugs the lint rule
  `pyreon/promise-race-needs-cleartimeout` would have caught at edit
  time but pre-dated the rule.

  ### `@pyreon/server` `ssg.ts:prerender` — orphaned 30s setTimeout

  `renderPage`'s `Promise.race([handler(req), setTimeout-reject])`
  left the timer pinned for 30s when `handler` won. Same shape as
  [#734](https://github.com/pyreon/pyreon/issues/734)'s `@pyreon/zero` `isr.ts revalidate()` fix. Under high-RPS
  prerender batches (e.g. a large SSG build), hundreds of timer
  closures pile up before they self-clear.

  Fix: capture the timer id outside `Promise.race`, `clearTimeout`
  in `finally`.

  ### `@pyreon/runtime-server` `streamSuspense` — orphaned 30s setTimeout

  The Suspense streaming boundary races children against a 30s
  timeout. The setTimeout _resolves_ (rather than rejects) with
  `'timeout'` — but the orphaned-timer shape is identical: on
  success the timer stays pinned for 30s, holding the resolve
  callback + closure. Every Suspense boundary in a long-running
  SSR server accumulates one pending timer per rendered request
  until it fires.

  Fix: same `let timeoutId` + `try { … } finally { clearTimeout }`
  pattern.

  ### Validation
  - `@pyreon/server` 166/166 tests pass
  - `@pyreon/runtime-server` 143/143 tests pass
  - `@pyreon/test-utils` 90/90 tests pass (+15 new for the audit script)
  - Lint + typecheck clean
  - No public-API surface change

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

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/core@0.20.0

## 0.19.0

### Patch Changes

- [#624](https://github.com/pyreon/pyreon/pull/624) [`8a300bf`](https://github.com/pyreon/pyreon/commit/8a300bf0e6fe7532bb6ae4670a8d64258d64e25f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/runtime-server` onto the manifest-driven docs pipeline.

  `@pyreon/runtime-server` is the SSR/SSG renderer (`renderToString` / `renderToStream` / `runWithRequestContext` / `configureStoreIsolation` / `decodeKeyFromMarker`) — a real server API surface AI agents query — but it had NO `src/manifest.ts`, no api-reference markers, and was entirely absent from `llms.txt` / `llms-full.txt` / MCP `api-reference.ts`. `get_api(runtime-server, …)` 404'd for the whole surface. PR B of the recommended manifest-coverage follow-up sequence (PR A = the doc-claim correction, [#623](https://github.com/pyreon/pyreon/issues/623); [#622](https://github.com/pyreon/pyreon/issues/622) = compiler).

  **Added** `packages/core/runtime-server/src/manifest.ts` via `defineManifest()` — all 5 public exports as `api[]` entries with accurate signatures + dense `summary` + the real SSR foot-guns in `mistakes[]`: SSR is one-shot (no server reactivity; signals snapshot at render time), Suspense streams out-of-order with a 30s-timeout-keeps-fallback contract, `runWithRequestContext` must wrap the whole `prefetch + render` sequence or loader data is lost, `configureStoreIsolation` MUST be called once at startup or concurrent requests share one global store registry (cross-user SSR state bleed), `<head>` flushes before Suspense resolves. 3 package gotchas (no server reactivity / usually consumed via `@pyreon/server` / the server `typeof process` dev-gate convention).

  **Wiring:** `@pyreon/manifest` added as a `workspace:*` devDependency (the `@pyreon/lint` / `@pyreon/compiler` convention — `manifest.ts` is gen-docs-only, tree-shaken from published `lib/`). Surgical 3-line bun.lock add; `bun install --frozen-lockfile` verified (unrelated fresh-worktree version-field churn reverted to base). api-reference marker pair added between the `@pyreon/runtime-dom` and `@pyreon/store` regions; `bun run gen-docs` regenerated the `llms.txt` bullet, the `llms-full.txt` `## @pyreon/runtime-server` section, and the 5-entry MCP region; hand-prose `## Core Framework` count 6 → 7.

  **No runtime or API change** — purely additive doc metadata. `gen-docs --check` in sync; lint 0 errors; typecheck clean (runtime-server + mcp); runtime-server 143 tests, mcp 497, manifest 135 all green; `check-manifest-depth` passes (runtime-server enters at port-grade density and is intentionally NOT added to `LOCKED` — visible migration backlog, not yet flagship). New `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + the foot-gun-catalog assertions locally in addition to the CI `Docs Sync` gate.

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

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(runtime-server): render `innerHTML` / `dangerouslySetInnerHTML` as inner content, not as attributes

  `innerHTML` was emitted as a literal HTML attribute on the open tag
  (`<span innerHTML="&lt;svg&gt;…">`) instead of as the element's inner
  content. Wasted bytes, hydration mismatch, and — combined with the
  client-side `innerHTML` bug in the same PR — the literal closure text
  was visible on-screen before hydration replaced it with the real SVG.

  Fix:

  - `renderPropSkipped` now skips `innerHTML` and `dangerouslySetInnerHTML`
    so neither shows up in the open-tag attribute list.
  - `streamElementNode` (streaming) and `renderElement` (non-streaming)
    both write them as inner content — unwrapping function-typed values
    emitted by the JSX compiler for signal-derived expressions.

  5 new regression tests (`renderToString — innerHTML / dangerouslySetInnerHTML inner-content rendering`).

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
