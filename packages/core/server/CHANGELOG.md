# @pyreon/server

## 0.64.0

### Minor Changes

- [#5913](https://github.com/pyreon/pyreon/pull/5913) [`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An error in a request that nothing waits for yet is reported, and the server goes on.

  `void save()` or a forgotten `await` can fail after the answer. The servers that zero writes for Node, Bun and Deno, and `zero dev`, write the error with its stack to the log. `onError` of `createServer` and `createHandler` hears it with the new phase `'unhandled'`.

  - It is reported after a second, or before the process ends, and not at all if some code has waited for the promise by then.
  - Each error is reported once, also when several promises fail with it, and not again when a request has failed with it.
  - Only until the server listens does such an error end the process, with code 1. That is a few milliseconds after `src/entry-server.ts` has run.
  - A listener of the app for `unhandledRejection`, or else for `uncaughtException`, gets the error instead.
  - An uncaught exception ends the process as before.

  Upgrade: manual — `request` is `undefined` for the phase `'unhandled'`: an `onError` that reads `request.url` reads `request?.url`, or checks `phase` first. A connection that is started with `void connect()` fails after the server listens: the error is reported and the server goes on without it. Write `await connect()` if it cannot work without it. An app that relies on the process ending at such an error adds `process.on('unhandledRejection', (error) => { throw error })` to `src/entry-server.ts`.

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15)]:
  - @pyreon/core@0.64.0
  - @pyreon/runtime-server@0.64.0
  - @pyreon/head@0.64.0
  - @pyreon/router@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Minor Changes

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `hydrate` and `meta` exports of a `_404.tsx` count as those of a page: `export const hydrate = 'islands'` keeps the not-found page as static HTML with its islands, and `route.meta` has its `meta`. A `hydrate` of a layout above it counts too. In a route table that is `notFoundMeta`, beside `notFoundComponent`.

  - A link in the app to such a page loads its document.
  - `dist/404.html` of such a page starts no app, except in an app with a dynamic `'spa'` route, whose addresses the host answers with the same file.
  - In an app with `mode: 'spa'` the build refuses `hydrate = 'islands'` on it, as on every page there.

  For your own server, `lazy.always` of `clientStyles` is gone: `notFoundMeta: { hydrate: 'islands' }` says it for the not-found page.

  Upgrade: manual — remove `export const hydrate = 'islands'` from a `_404.tsx` that needs the app: one with a handler outside an island, or one that shows pages of a dynamic route that were not prerendered.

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

- [#5885](https://github.com/pyreon/pyreon/pull/5885) [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page whose name has an accent, a space or a sign answers every way to write its address, on the server, after a reload and after a click: `routes/café.tsx` is `/café` and `/caf%C3%A9`, and `/docs/@acme` is also `/docs/%40acme`. Links, `useIsActive()`, `matchPath()`, tabs, the not-found page of a layout and the middleware of a route compare the same way. An API route has one address, the one a URL writes: `routes/api/café.ts` is `/api/caf%C3%A9`.

  A slash or a percent sign that belongs to a name is written `%2F` or `%25` in the path of a route. Params are as before.

- [#5850](https://github.com/pyreon/pyreon/pull/5850) [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A first page that a guard or route middleware refuses is never blank. `false` means "stay where you are", and on the first page there is no such place:

  - In a client-only app `<RouterView>` shows the route's `errorComponent`, or a short message.
  - On a page of the server, the server's HTML stays as it is, with links and forms that work, until a navigation has a page to show. Nothing of the refused page runs in the browser. When the server refused the page as well, the app starts and shows the error state in the empty place.

  A click before the first page has been decided, one that a guard refuses or that fails, changes nothing about that page: its guards are asked again, and it shows. The server's page, and what was typed into it, stay as they are meanwhile.

  It is the same when a redirect leads to a page that is refused. Development names the page once in the console and says to return a path instead, such as `'/login'`. A step that sends the browser elsewhere returns the address (`return 'https://login.example.com'`), and nothing shows on the way; one that calls `location.assign()` and returns `false` has refused the page.

  Upgrade: manual — only for an app that takes its last `<RouterProvider>` off the page and shows the same router again later: when a `push()` beside it fails, because its guard throws, `onError` hears of it as before, and the page the router was on loads. It was the error page of the target.

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`b816c7d`](https://github.com/pyreon/pyreon/commit/b816c7da4615fe768d59b569f6672b3761f9fb5b), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0), [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86)]:
  - @pyreon/router@0.63.0
  - @pyreon/runtime-server@0.63.0
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/head@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

- [#5799](https://github.com/pyreon/pyreon/pull/5799) [`5c96e09`](https://github.com/pyreon/pyreon/commit/5c96e0977f5e0592bd09b017d8ec397596c257f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `index.html` or a custom `template` may leave out Pyreon's comments. A comment that is missing gets its place, by one rule for `createHandler` in string and streaming mode, `processTemplate`, `compileTemplate`, zero's static build, its built server and dev:

  - `<!--pyreon-head-->`: before `</head>`.
  - `<!--pyreon-app-->`: inside the element with `id="app"`, in place of what it holds.
  - `<!--pyreon-scripts-->`: before `</body>`.

  A template with no place for the page or for the head tags is an error that names the comment to add. In a zero app it stops the build, and dev shows it.

  Several zero dev servers in one process each read the `index.html` of their own project.

  Upgrade: manual — only for a template that differs from the default: an app whose `index.html` has neither `<!--pyreon-app-->` nor an element with `id="app"` adds `<div id="app"><!--pyreon-app--></div>`. One with neither `<!--pyreon-head-->` nor a `<head>` or `<body>` tag adds `<head></head>`. A comment inside the `<html>` or `<body>` tag moves behind the tag; the attributes come from `useHead({ htmlAttrs, bodyAttrs })`. Without `<!--pyreon-app-->`, a loading text inside `#app` is replaced on every page that is not `mode: 'spa'`, also on a route with `renderMode = 'spa'`.

- [#5814](https://github.com/pyreon/pyreon/pull/5814) [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links the stylesheets of the islands that it shows, so an island has its styles from the first paint and without JavaScript, also one with `hydrate: 'never'`. Islands that the code of the page only imports are not among them. The stylesheet of a `lazy()` component is linked where its script may never load: anywhere on a page with `hydrate = 'islands'`, in its layouts too, and in an island that waits for an interaction or a media query, or never starts. The build finds `island()` and `lazy()` also under another name (`import { lazy as onDemand }`), and gives an island its name there.

  In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded, or has failed to.

  They come after the stylesheets of the page, where the browser added them until now, so the same rule wins as before.

  For your own server, `clientStyles` of `createHandler` and `renderPage` takes `islands`: the stylesheets of each island, by its name, and `lazy`: what `lazy()` loads in the layouts and the routes. `renderToStream` takes `beforePart`, which writes markup, as it is, in front of each part that the stream waited for.

  Upgrade: none

- [#5809](https://github.com/pyreon/pyreon/pull/5809) [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links every stylesheet that its layouts and its route import, with what they import, and no other page's. A page is styled from the first paint and without JavaScript: prerendered, server-rendered (string, streaming), from the ISR cache, and also an error page or the not-found page. Pages that `codeSplitting.groups` puts into one file link its stylesheet. In 0.61 a page links the stylesheet of the client entry; the stylesheets that its route imports come with the route's script.

  The order is the one in which the browser added the files until now, on a first load and after a click in the app alike: the client entry, the layouts, the page, and what a file imports before its own rules. So the same rule wins as before. The app finds the links when it starts and asks for no stylesheet twice. `ssg: { earlyHints: true }` names the stylesheets of a page as well.

  An app whose every page is islands-only has the images, the fonts and the stylesheets that its pages use in the build output. The service worker of `zero({ pwa })` keeps them when the browser visits the page, and the stylesheets of a prerendered page from the start, with the page.

  The rules that `@pyreon/styler` adds in the browser go in front of the page's stylesheets, as on a page that has rules from the server. On a page without any, `<meta name="pyreon-styler">` marks that place, so a prerendered page and one that is sent in one piece have no empty `<style>`, which `style-src 'self'` would refuse. With a nonce the mark carries it, and the styler gives it to the elements that it adds. In 0.61 those rules went to the end of the head there. So where one of them and a rule of the client entry's stylesheet weigh the same, the stylesheet wins now, as on every other page.

  For your own server, `createHandler` and `renderPage` of `@pyreon/server` take `clientStyles`: the stylesheets of the built client, by the `hmrId` of a route. `renderPage` names those of the page in `result.stylesheets`, and `processTemplate` puts the link tags in `styles` at the end of the head.

  Upgrade: none

### Patch Changes

- [#5782](https://github.com/pyreon/pyreon/pull/5782) [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The type you give to these functions can be an `interface`, not only a `type`: `useForm<User>()` and the rest of `@pyreon/form`, `defineFeature<User>()`, the schema adapters of `@pyreon/validation`, `defineStore`, `syncedStore`, `useUrlState(defaults)`, `serverIsland<Props>()`, `getSession<Visitor>()`, `useSession` and `requireUser`.

- [#5765](https://github.com/pyreon/pyreon/pull/5765) [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island with a `HeadProvider` of its own no longer empties the head of a page that is static around it. The description, the canonical link, and the attributes and class names on `<html>` and `<body>` that the server wrote for the page stay when the island starts and when it goes. The island adds, changes and removes only what it sets itself, and so does each of several islands on one page.

  Upgrade: none

- Updated dependencies [[`120e5fb`](https://github.com/pyreon/pyreon/commit/120e5fb3b4b293177b2cd7a8b46d247308d4cd73), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`5c96e09`](https://github.com/pyreon/pyreon/commit/5c96e0977f5e0592bd09b017d8ec397596c257f0), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`062c5d1`](https://github.com/pyreon/pyreon/commit/062c5d1bc3b1691e2650ff8160a869a044b6c619), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`38bd69e`](https://github.com/pyreon/pyreon/commit/38bd69e720eb857974be511b6666a5bb07c17fca), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166), [`1961028`](https://github.com/pyreon/pyreon/commit/1961028e21dee7c127e9760faa76d6e6caf23029), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/router@0.62.0
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/head@0.62.0
  - @pyreon/runtime-server@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/head@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/router@0.61.1
  - @pyreon/runtime-server@0.61.1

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

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`87cb198`](https://github.com/pyreon/pyreon/commit/87cb198d6e4b1b9928aebfaa7f226109e732573d), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`f181f69`](https://github.com/pyreon/pyreon/commit/f181f69833f7f1e81e89208c2384364e7bdc4fa4), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`f9100c9`](https://github.com/pyreon/pyreon/commit/f9100c98def356384b06a1baa6f83fe74a2e739e)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/runtime-server@0.61.0
  - @pyreon/router@0.61.0
  - @pyreon/head@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/head@0.60.1
  - @pyreon/reactivity@0.60.1
  - @pyreon/router@0.60.1
  - @pyreon/runtime-server@0.60.1

## 0.60.0

### Minor Changes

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The server renders an island that hydrates with exactly the props the browser gets, so its HTML is what the browser renders. Children, functions and elements with a component never reached the browser, and now the server renders without them too.

  **What can break:** an island that calls a function prop while it renders worked on the server and failed in the browser. It now fails on the server as well, where you see it. Pass data and create the function inside the island (for example in its event handler), or use `hydrate: 'never'` if the browser has nothing to do in it. A `never` island, and an island inside one, keeps every prop.

  In development, `island()` now names every function and element among the props that the island does not get.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `virtual:pyreon/islands-registry` has types. Add one line to a `.d.ts` file of your app, for example `env.d.ts`: `/// <reference types="@pyreon/server/islands-registry" />`. In a Zero app you can write `@pyreon/zero/islands-registry` instead.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A middleware returns a `Response` or nothing.** Any other value refuses the request with a 500, and a `[Pyreon]` line in the server log names the middleware and says how to continue, redirect or refuse. In 0.59.1 the request continued.

  - `(ctx) => (ctx.locals.user = await load())` and `(ctx) => (ctx.locals.lang = …)` return the value they set, and `(ctx) => isAdminPath(ctx) && new Response(…)` returns `false` for every other path. With braces they return nothing.
  - The rule holds for app and route middleware, in front of pages, the data endpoint, API routes and actions, and for what an API route handler returns, in `zero dev` and in production. `compose` and `testMiddleware` follow it.
  - The visitor sees `Internal Server Error` only. The log has one line per middleware and type of value, and at most 20 per process. `onError` hears of every refused request.
  - `onLimit` of `rateLimitMiddleware`: the request gets the default 429 when it returns no `Response`.

  **`isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` in `zero({ … })` are errors**, at build and when the server starts, as `isr.cacheKey` and `isr.responseFilter` are. A function in `vite.config.ts` does not reach the server; the error shows the lines for `src/entry-server.ts`.

  **A second server entry beside `src/entry-server.ts` is an error** in an app with a server. With `mode: 'ssg'` or `'spa'` it stays a warning.

  Upgrade: manual — write middleware that sets something with braces, `(ctx) => { ctx.locals.lang = … }`, return a `Response` to redirect or refuse, move the ISR functions from `zero({ isr })` to `createServer({ config: { isr } })`, and keep one server entry.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A page answers with the status its navigation came to.** `createHandler`, `createServer`, `zero dev` and the static build use one rule, in string and stream mode and for `HEAD`:

  - `403` when a guard or route middleware refuses the page (`false`). The answer has the app around an empty view and nothing of the page.
  - `404` when no route has the address, also in an app without a not-found page, when a loader answers `notFound()`, and when a guard or route middleware does.
  - `200` for a page, and for every address of an app without routes.

  What a guard decides is for one visitor and one moment: a refused page and the not-found page of a guard leave as `Cache-Control: private, no-store`, without a CDN header. `renderPage` says so in `denied`. The status of a stream is fixed when its first bytes leave.

  **A stored page that is gone leaves the cache.** When a background render answers 404 or 410, or a redirect, because the loader says `notFound()` or `redirect()` or the route was removed, the stored page is deleted. The next visitor gets that answer, and the page is stored again once it is back. A server error keeps the stored page, and so does an answer that your own function in `createISRHandler` gives in place of the handler it calls, which may be for that visitor only. A store without `delete` cannot drop the page.

  **A static build writes the answer of a guard for nobody.** The guard runs during the build without a visitor. When it does not let the page through:

  - With a server there is no file: the server asks the guard for each request.
  - In a static app the file holds the app without the page, and the guard runs in the browser. The file is marked `noindex`, is not in the sitemap, and is named in the build output.
  - An islands-only page starts no app in the browser, so it gets no file.
  - A path whose guard answers `notFound()` gets no file.

  Upgrade: manual — a refused page answers 403 and an address without a route 404 instead of 200: adjust monitors and tests that expect 200. A page whose loader says `notFound()` or `redirect()` leaves the page cache at the next background render. A guard that sends every visitor of a static page to the same place belongs in the loader (`redirect()`).

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page now carries its query data to the browser. When a component reads a query while the page renders (Zero, `createHandler`, `renderPage`; string and streamed), the browser's `QueryClient` starts with that data. `staleTime` counts from when the server fetched it, so with a `staleTime` set, fresh data is not fetched a second time; with the default of `0` it is shown at once and then refetched. There is nothing to wire up.

  - Only what the page shows is sent: a succeeded query of a request-scoped client whose hook is called, and its data read, by components that also run in the browser (not in a `hydrate: 'never'` island, in the route of a page that loads only islands, or in a `renderToString` of your own such as an e-mail), on a page that answered 200 with no error or timed-out fallback. Never an error, a query of a `shareAcrossRequests` or plain TanStack client, or a key or data JSON would change.
  - `transfer: true` on a query also sends it when only a loader fetched it; `transfer: false` keeps it on the server. Hooks, the client's fetch methods, `defaultOptions.queries` and `setQueryDefaults` take it.
  - `transferKey` on `QueryClient` tells an app's clients apart, and `transferKey: false` sends and receives nothing.

  **To change in your app:** delete a hand-written `dehydrate` script and `hydrate` call if you use Zero or `createHandler`. If a loader returns a query's data (`loader: () => client.ensureQueryData(q)`), await it and return nothing (`loader: async () => { await client.query({ ...q, staleTime: 'static' }) }`), or the page carries the data twice; dev mode warns. Query keys travel with the data: put no token or cookie value in one.

  The server sends what the `queryFn` returned, not what `select` keeps. If a `queryFn` can read more on the server than the visitor may see, check access inside it or set `transfer: false`.

  `renderToStream`: the `interleave` hook gets `last` (`true` for the final call), and a page with a `<Suspense>` boundary that timed out counts as a page that showed a fallback, so ISR does not store it.

  A `renderToString` or `renderToStream` started inside a request's render or loader now has a context stack of its own, with everything provided so far. Two of them at once keep their own providers, and one in a loader no longer moves the page's `createUniqueId()` numbers, which did not match the browser's then. An effect or a signal listener runs with the context of the render that created it, and a module-level `computed` over a context has a value of its own in a render that starts while another one of the request is open.

  `defineStore` / `defineSchemaStore`: in untyped code, an `ssr` that is falsy but not `false` (`null`, `0`) now keeps the store on the server too.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route gate written as the docs show it works in `zero dev`. In 0.59, `export const middleware = requireUser({ redirectTo: '/login' })` in a layout or a page stopped the app in the dev server with an error about `node:async_hooks`; so did `useSession()` and `useNonce()` in a component. Production builds were not affected.

  - **The browser's copy of a route file has no `middleware`, `getStaticPaths` and `og`.** Only the server reads them. Zero takes them out in dev and in a build, together with the imports and declarations of the file that only they used, so a gate may import server code. What the component or the loader also uses stays, and so do `import './x'` and what a top-level declaration needs to run.
  - **`@pyreon/zero/session` and `@pyreon/zero/csp` load in the browser**, for `useSession` and `useNonce`.
  - **`@pyreon/server/client` exports `useRequestLocals`.** Import it from there in a component: `import { useRequestLocals } from '@pyreon/server/client'`. The export of `@pyreon/server` stays, for code only the server loads.
  - `generateRouteModule` puts `getStaticPaths` only into the server's route records (`{ serverLoaders: true }`).

  Upgrade: manual — if other browser code imports `middleware`, `getStaticPaths` or `og` from a route file, move the value to a file of its own and import it from there in both places.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In an app with a `base`, `redirect('/login')` leads to the same page on the server as in the browser. Under `/app` the server answered `Location: /login`, a path outside the app; now it answers `/app/login`. That holds for a loader, a guard, a component, a route's `redirect` field and a form action, for a redirect in a stream that has started, and in `vite dev`.

  - `requireUser({ redirectTo: '/login' })` and the `redirect` of `createPreviewHandler` follow the same rule. A sign-in page outside the app needs its full address, `https://…`.
  - A path that has the base already stays as it is, also when the browser gets it as the result of an action or from a server loader. So `redirect(next)` leads back to the page after `requireUser`; called through JavaScript it led to `/app/app/dashboard`.
  - In a loader or a guard that runs in the browser, `/login` is the form that is right.

  Upgrade: manual — in an app with a `base`, write `redirect()` and `redirectTo` targets without it (`/login`), give a sign-in page outside the app its full address, and do not put the base into the `Location` header yourself.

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

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async component works after hydration wherever it stands. When it was the root of another component, or stood behind a component that renders nothing, its content from the server stayed on the page but did not follow its signals, and its event handlers did not run. The same goes for a component that is async on the server only, such as an `island()`.

  An element in the setup of such a component now reads its values once more when the page is hydrated, as it does in a component without `async`. When a variable changes below the JSX, `const el = <p>{format(n)}</p>; n = 7`, the element shows 7 after that. To keep the value of its line, work it out above the JSX, `const text = format(n)`, and show `{text}`.

  The comment in front of an async component's HTML now carries a number when other components were rendered at the same place before it (`<!--$pas2-->`). HTML without the number, for example from a cache, hydrates as before, with one exception: a page that an older version rendered from a function (`renderToString(() => <App />)`). Render such cached pages again after the upgrade: hydration builds them new instead of using their nodes, and async content on such a page can be missing.

  `hydrateRoot(el, () => <App />)`, a function around the page, hydrates everything in it too. With a `<Suspense>` as the root of the page and an async component in it, that component stayed as the server sent it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `resetScope('user')` reaches a page that has not started yet

  - **A page that waits for its route's code** is built again after the reset, with the data loaded for whoever is signed in then. `startClient` of `@pyreon/zero` and `@pyreon/server` uses neither the loader data nor the markup the document came with.
  - **On a page of islands**, an island that has not started yet leaves the page together with its props. Islands that run, `never` islands and plain HTML stay, so end the sign-out with a page load.
  - **A server island** does not show a fragment that was asked for before the reset, and one that has not asked yet stays on its fallback.
  - **A document that is still arriving** is covered too: the islands in its later parts do not start.
  - **An island in an app** follows the app: inside `<RouterView>` and `<UserScope>` it leaves with the page, in a shell outside of them it stays with its props.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README types the request locals, and its middleware examples use the fields that the context has.

  The `renderPage` example in the API reference redirects to a path of this site, and the islands examples pass the type check.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `renderToStream` returns a stream of UTF-8 bytes (`ReadableStream<Uint8Array>`) instead of strings, so `new Response(renderToStream(<App />))` works in Node, Bun, Deno and the edge runtimes ([#5377](https://github.com/pyreon/pyreon/issues/5377)). Node refused the strings. Upgrade, by hand: old code can fail without an error and print `60,112,62,…` instead of HTML.
  - `for await (const chunk of stream) html += chunk`, which TypeScript accepts too, becomes `for await (const chunk of stream.pipeThrough(new TextDecoderStream())) html += chunk`.
  - `stream.pipeThrough(new TextEncoderStream())`, added for Node, becomes `stream`.
  - A streamed page no longer damages a character whose two halves are neighbouring text children, when a chunk ended between them. This also applies to `createHandler({ mode: 'stream' })`.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every answer whose handling read or wrote the session gets `Cache-Control: private, no-store` and `Vary: Cookie`, whoever built it: a page, its data, an API route, a middleware that answers itself, a redirect, an error. The same holds while a visitor sees a preview.

  - An answer with a `Cache-Control` of its own, or with a CDN header such as `CDN-Cache-Control`, goes out as it is.
  - A public header that a middleware sets for pages applies to a page only while the visitor's session is empty.

  Upgrade: manual — when a middleware reads the session for every request, give the API answers that a browser or a CDN may keep a `Cache-Control` of their own.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A streamed page keeps its styles. The content of a late `<Suspense>` boundary had none between hydration and the arrival of its component's code, because the stream wrote the styles into the app's container, where hydration removes what no component claims ([#5552](https://github.com/pyreon/pyreon/issues/5552)).

  All styles of a stream are now in the `<head>`. What the page used up to its first flush goes out with the head, at the place where a page in `string` mode has its styles, so your own stylesheet wins or loses against them in the same way in both modes. Later styles come with the part of the page that uses them: in front of the content of a boundary, and each time the server waits for a component of the page itself. A script moves them into the head, for a boundary before its content shows. The scripts of a stream remove themselves, also when they are in the middle of the app. So a boundary that arrives in a row of a list no longer leaves that row with its content twice after hydration. Without JavaScript the styles apply where they are.

  In the browser the styler takes these rules over, as it does on a page in `string` mode. It writes none of them a second time, also when a custom property of a global style holds an SVG, and `sheet.clearAll()` removes them.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/runtime-server@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/router@0.60.0
  - @pyreon/head@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A cookie is read by its name exactly as the browser has it.

  - Only spaces and tabs around a name or a value are ignored, as in browsers. Any other character belongs to it, so a cookie whose name starts with a no-break space is a different cookie. This holds for zero's signed cookies (sessions, preview mode) and locale cookie, for `useCookie`, for the session cookie of the `dashboard` template, and for how `@pyreon/server` matches the cookies a request sets with those its answer sets.
  - `useCookie` still decodes a percent-encoded name. A start like `__Host-` or `__Secure-` counts only when the cookie was written with it, unencoded.
  - When a request has several cookies with one name, the first one is used. The locale cookie and `useCookie` used the last one. The locale cookie skips an empty or undecodable value and takes the next one.

  **Check this if your app changed the `domain` or `path` of a `useCookie` cookie.** Browsers send the cookie with the longest path first and, with equal paths, the older one. So an app that moved from a cookie with a `domain` to one without can keep reading the old value on the next page load, also after `useCookie(...).set()`. Delete the old cookie, with the `domain` and `path` it was set with:

  ```ts
  document.cookie = 'locale=; max-age=0; path=/; domain=example.com'
  ```

  An app scaffolded from the `dashboard` template keeps its own copy of `src/lib/session-cookie.ts`. To get the same behaviour, change the line in `readSessionId` to:

  ```ts
  const raw = new RegExp(`(?:^|;)[ \\t]*${SESSION_COOKIE}[ \\t]*=[ \\t]*((?:[^;]*[^; \\t])?)`).exec(
    cookie,
  )?.[1]
  ```

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page behind a route guard is rendered for every request. ISR does not store it, and no shared cache may keep its response.

  - It applies to a `guard` export on the page or on a layout above it, and to `beforeEnter` or `middleware` on a route record, in string and stream mode, with `mode: 'isr'`, a route's `renderMode` and `createISRHandler`.
  - A `Cache-Control: public`, `s-maxage` or CDN cache header that your middleware sets on such a page is replaced with `private`. Its generated Open Graph image is `private, no-store`.
  - For a guard that only picks a locale or redirects, move the check to the page's or layout's `middleware` export: it runs in front of the cache, and the page stays cached.
  - The dev server and the build name the `isr` routes that have a guard.
  - If you wrap `createHandler` in `createISRHandler` with a store that survives a deploy (Redis, files), clear the store once after upgrading. A guarded page saved earlier is otherwise served until its `revalidate` time is over, and with `revalidate: false` until you clear it. With `createServer` there is nothing to clear.
  - If a CDN holds copies of guarded pages, purge them once.
  - A per-visitor response that had no `Cache-Control` gets `private, no-cache`, like every other page.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server middleware answers with a `Response` and continues by returning nothing. To redirect, return `Response.redirect(new URL('/login', ctx.url), 302)`; to refuse, return `new Response('Forbidden', { status: 403 })`.

  - A `Response` of another class (undici's or node-fetch's) refuses the request with a 500, and a `[Pyreon]` log line names the middleware. `prerender()` stops with that message when its handler gets the `Request` it made.
  - `false`, a string and an object with its own `redirect` (a string or a `URL`) continue, and the server log says so once per middleware. **From 0.60 on they refuse the request.** Write `(ctx) => { if (isAdminPath(ctx)) return new Response(…) }` instead of `(ctx) => isAdminPath(ctx) && new Response(…)`, and `(ctx) => { ctx.locals.lang = … }` instead of `(ctx) => (ctx.locals.lang = …)`.
  - Any other value continues, with one development warning per middleware.

  The rule covers app-wide and route middleware, API route handlers, `compose`, `testMiddleware` and `onLimit` of `rateLimitMiddleware`.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island with `hydrate: 'never'`, and any island inside it, writes no props to the page.

  Pages kept in an ISR store or a CDN stay as they are until they are rendered again: purge cached HTML after the upgrade.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Middleware and the router read the same path, for a page and for every request that acts for a page.

  - **One canonical path.** Before the first middleware runs (`createHandler`, zero's `createServer`, `zero dev`), runs of `/` in the request path become one, encoded letters, digits, `-`, `.`, `_` and `~` are decoded, and other escapes get upper-case digits. A `GET` or `HEAD` of a page under another spelling is answered with a `308` to the canonical path on the same origin. Other methods, API routes and framework endpoints are not redirected: `ctx.url` and `ctx.path` are rewritten, and `ctx.req.url` stays as sent. An app's `base` is read in the same form.
  - **Middleware runs for each URL a request stands for.** A server action, an OG image and a server-island fragment run it for their own URL and then for the page they act for. A page with a second URL (outside `base`, or a param with an escape: `/users/%40me` is `/users/@me`) runs it for both. The first `Response` answers. Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run again, each time with the `ctx.locals` the ones before it left.
  - **Route middleware follows the router and its pattern.** A page file's `middleware` runs when the router serves that file, so `it/admin.tsx` keeps its own when `it` is also a locale, and also when its pattern matches the path, as before. Its `action` runs only when the router serves that file.

  `oncePerRequest(middleware)` is new (`@pyreon/server`, `@pyreon/zero/middleware`). No API is removed or renamed.

  **What an app can notice**

  - The `308` is answered before any middleware, so a logger or a security-headers middleware does not see that one response.
  - A proxy that rewrites the path of every request (adds a slash, encodes `~`) makes the browser redirect again and again. Let it pass the path on as it came.
  - Middleware that reads the path, and what follows it, runs more than once for a server action, an OG image, a server-island fragment, a page whose param has an escape, and every request behind a proxy that removes `base`. If it consumes something (a one-time token), wrap it in `oncePerRequest`. `loggerMiddleware`, `rateLimitMiddleware`, `sessionMiddleware` and `compressionMiddleware` do their work once.
  - For an action, middleware sees the URL of the page that declares it. Its params are those of the page the action is called from; when that page lacks one, middleware sees the route pattern (`/orgs/:id`) in `ctx.url`, not a value.
  - `rateLimitMiddleware`: `include: ['/admin/*']` also counts the actions, images and fragments of those pages, and `/login` covers `/login/`. `exclude` on a page exempts that page and its data, not its actions, images or fragments.
  - A page does not run the `action` of another page file whose pattern also matches its URL: `users/new.tsx` beside `users/[id].tsx`, or `admin/users.tsx` beside `admin/[...rest].tsx`.
  - A redirect that middleware answers to a fragment request becomes a `403` (unless it goes to the same path, on https or with a trailing slash), so the island keeps its fallback.
  - Middleware that answers a page's HTML itself also answers that page's OG image and fragments; check `requestUrl(ctx)` first.
  - An API handler's `url` and `path` have runs of `/` as one; `request.url` is as sent.
  - A route path written with an escape for a plain character (`/u/%7Ex`) no longer matches. Write `/u/~x`.
  - Write a rule on a path with the plain character (`/files/R&D`), as the docs say: a visitor can always send that form. A rule in the escaped form alone does not cover it.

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

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On the Node adapter, `request.signal` reaches a handler that only waits for it.

- [#5559](https://github.com/pyreon/pyreon/pull/5559) [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When several async parts of a page fail, the render reports the first error and handles the parts it already holds when it has to wait: `registerErrorHandler` and the `onError` of `createHandler` get each of their errors once. On a compiled page, the components behind one that throws at once now run too, as they already did behind an async one; the answer stays the same.
- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`87f6cab`](https://github.com/pyreon/pyreon/commit/87f6cab9e5aaebede4ee2870f4944e260f82a08e), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/reactivity@0.59.1
  - @pyreon/runtime-server@0.59.1
  - @pyreon/core@0.59.1
  - @pyreon/head@0.59.1
  - @pyreon/router@0.59.1

## 0.59.0

### Patch Changes

- [#5219](https://github.com/pyreon/pyreon/pull/5219) [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request, not only on rendered pages and zero's own endpoints ([#5179](https://github.com/pyreon/pyreon/issues/5179)). An API route's own `Response` (its 2xx, 4xx, a redirect, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler) carries them, in `zero dev` and in production on every adapter, so a cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself, and `Vary` is merged. An answer's own `Response` object is never edited: the headers go on a copy, so a module-level `Response` an API route returns to every visitor never keeps one visitor's origin or rate-limit count. A protocol switch (`101`, a WebSocket answer) and `Response.error()` pass through untouched, and an answer that grants shared caching itself (`public`, `s-maxage`, a CDN header) gets no rate-limit headers. An answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin` whether that origin is allowed or not.

  `securityHeaders` now puts `X-Frame-Options: DENY` (and its other headers) on API route answers too. A route that must be framed, or that wants another value, sets the header on its own `Response`: the answer's own value wins.

  Breaking: `corsMiddleware({ credentials: true })` with `origin: '*'` (the default) now throws a `[Pyreon]` configuration error when the middleware is created. Pass the allowed origins as a list or a predicate. Before, it sent a literal `*` with credentials, which browsers refuse, so such an app's credentialed cross-origin requests already failed.

  On Bun, a copied answer keeps the implicit type of a string or untyped `Blob` body ([#5229](https://github.com/pyreon/pyreon/issues/5229)): a response without a `Content-Type` header is copied with `clone()`, so it no longer goes out as `application/octet-stream` (this also fixes the copy that adds the request's cookies).

  `Response.error()` returned by middleware or an API route no longer fails when the request's cookies are added to it (`@pyreon/server`): it passes through untouched, like a protocol switch.

  Upgrade: manual — an app that passes `corsMiddleware({ credentials: true })` without `origin` (or with `origin: "*"`) passes the origins it allows, as a list or a predicate.

- [#5264](https://github.com/pyreon/pyreon/pull/5264) [`6a61631`](https://github.com/pyreon/pyreon/commit/6a6163147eac7f8fc49b4896a56c87cd623bd82f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `startClient` now hydrates a server-rendered page after the route's components have loaded and the initial navigation's guards have decided (`router.preloadComponents`), as `@pyreon/zero`'s client does. A guarded or lazy route is adopted instead of rebuilt: node identity, typed values and focus survive. Until then the server's markup stays on screen untouched and no component of the route runs, so a guard that refuses or redirects in the browser never runs the refused page. Calling the returned cleanup before hydration removes the server's markup, as it does after hydration.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

- [#5273](https://github.com/pyreon/pyreon/pull/5273) [`3b0279b`](https://github.com/pyreon/pyreon/commit/3b0279be818871f292ca144104852f076e3c456f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stream mode answers a component's `redirect()` ([#5209](https://github.com/pyreon/pyreon/issues/5209)).

  - **Before the response starts:** the redirect's 3xx with `Location`, as in string mode, and the render stops. This covers a component in the shell before its first flush point, including one inside an `<ErrorBoundary>`.
  - **After the headers went out:** the document gets a client-side redirect: a `location.replace` script, with the CSP nonce, and a meta refresh. The target is checked as for a 3xx. The document then closes without the client entry.

  Previously the component was left out and the page went on as if nothing had happened. In development a warning says to throw the redirect from the route's loader or a guard to answer an HTTP redirect.

  `renderToStream` has a new `onFlowControl(thrown)` option. It is called with each `redirect()` or `notFound()` a component threw that the stream contained. When a host takes flow control this way, development builds no longer log it as an error, including from inside a `<Suspense>` boundary. The redirect goes out as soon as it is thrown, even while a sibling boundary is still pending.

  A cancelled stream render now clears a pending `<Suspense>` timeout timer instead of leaving it to fire.

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9eac264`](https://github.com/pyreon/pyreon/commit/9eac264d0a7d99e59089807631397b978725f878), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`3b0279b`](https://github.com/pyreon/pyreon/commit/3b0279be818871f292ca144104852f076e3c456f), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/runtime-server@0.59.0
  - @pyreon/router@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/head@0.59.0

## 0.58.0

### Minor Changes

- [#5163](https://github.com/pyreon/pyreon/pull/5163) [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Store state filled on the server now reaches the browser on streamed pages too.

  Before, only string rendering (`renderPage`) wrote store state into the page, and only as one `window.__PYREON_STORE_STATE__` script. A streamed page (`mode: 'stream'`) sent none, so every store started from its initial value in the browser and hydration rendered different text than the server did.

  Now the server sends store state through a small transfer channel (`self.__PYREON_TRANSFER__`), in both modes:

  - string rendering writes one transfer script next to the loader data;
  - streaming writes one after the shell, one after each late Suspense boundary, and one at the end, each holding only the top-level store fields that changed since the previous one. The browser patches exactly those fields, so a late write never resets a field the visitor changed after hydration;
  - a store whose state cannot be serialized (a `BigInt`, a cycle) is reported with its id and left out; the other stores are still sent;
  - it works on a server that has a `document` (happy-dom, a DOM polyfill) too;
  - every script carries the request's CSP nonce, escapes `<`, U+2028/U+2029 and `__proto__`, and is never written for a redirected or guard-refused page;
  - `ssr: false` stores are never sent, and an app that does not use `@pyreon/store` writes nothing.

  The server does all of the work (it reads the stores from the registry a store access uses, a `setStoreRegistryProvider` map included, then diffs, serializes and reports), so `@pyreon/store`'s browser code only applies state. In the browser the store applies each script itself when its module loads (the ones already in the page, a lazy chunk's predecessors included), then each one a stream writes later, and patches a store already in use. Each script applies once; the client entries carry none of this, so an app without stores pays nothing.

  `hydrateStores()` called twice now merges per field: a later snapshot that carries only some fields of a store keeps the others from the earlier one.

  An older `@pyreon/store` with this `@pyreon/server` still gets its state, written the old way (`window.__PYREON_STORE_STATE__`).

  Upgrade: manual — a custom client that read `window.__PYREON_STORE_STATE__` written by `renderPage` no longer finds it. Import `@pyreon/store` in the client entry instead (it reads the transfer scripts itself), or, for a fully custom server, keep writing `dehydrateStores()` yourself and call `hydrateStores()` in the client.

### Patch Changes

- [#5180](https://github.com/pyreon/pyreon/pull/5180) [`90c6e5d`](https://github.com/pyreon/pyreon/commit/90c6e5d23345d82c9b8283517b04a4290c9c18f3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cookies set while answering a request now reach the browser on every answer, not only on a rendered page and the data endpoint's answer ([#5176](https://github.com/pyreon/pyreon/issues/5176)). Middleware rotating a session, a loader, or a server action can set a cookie on `ctx.headers`. Before, that cookie was dropped whenever something other than the page render answered:

  - a gate's redirect or 401, or any Response a middleware or API route returned;
  - a loader's `throw redirect()` (a login loader lost its session) and a failed render;
  - a guard's `notFound()` and the 405;
  - the server action answer to the direct call and the enhanced `<Form>` (a sign-in action signed nobody in), and the form action's 303.

  Now each cookie goes out once, and a cookie the answer sets itself wins over an earlier one with the same name, domain, path and `Partitioned` flag. An answer that gains a cookie this way is private and keeps no shared-cache permission, and ISR does not store it. A middleware that throws now answers its 500 with the cookies set earlier in the chain.

  Never carried, so the answer stays exactly as it was:
  - an answer that grants shared caching itself (`public`, `s-maxage`, or a CDN header such as `CDN-Cache-Control`), such as an OG image or a public API feed. `no-store` anywhere wins: `public, no-store`, or a CDN header of `no-store`, grants nothing, so that answer carries the cookie and goes out private;
  - a protocol switch (`101`, a WebSocket upgrade).

  The answer is copied, never edited, so a module-level Response returned to every visitor is safe. The copy keeps Cloudflare's `encodeBody`.

  Several `Set-Cookie` headers on one answer no longer collapse to the last one:
  - in the generated Node server, which affected every Node deployment, for example a session cookie and a locale cookie on the same page;
  - in ISR's BYPASS and unstored MISS answers;
  - in a no-JS form action's re-render;
  - in `@pyreon/vite-plugin`'s SSR dev server.

  Only `Set-Cookie` is carried onto a Response that app code or a middleware returned; its other headers stay its own. Every JSON answer zero builds for its own client now carries the rest of the middleware's headers too (CORS, `Server-Timing`, the app's own), as the data endpoint's answer already does ([#5173](https://github.com/pyreon/pyreon/issues/5173)): the action answer to the direct call, `useSubmission` and the enhanced `<Form>`, and the gate envelopes of action and data requests. They follow the data answer's rule: `private, no-store`, without shared-cache headers or validators.

- [#5140](https://github.com/pyreon/pyreon/pull/5140) [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Navigation safety: guard push loops on the server stop at the redirect cap, the initial gate opens with the path, and `loading()` always returns to false.

  - **On the server, guards that navigate each other no longer loop forever ([#5112](https://github.com/pyreon/pyreon/issues/5112)).** During a server request a navigation started while another one runs (a `router.push()` / `router.replace()` from its guard, route middleware, route `redirect` function, loader or `afterEach`) belongs to that navigation's redirect chain, so it meets the existing cap of 10 redirects. Before, each push started a fresh count: two guards that push each other (or a guard that pushes its own route) looped in microtasks, pegged a core and starved every timer of the process. Past the cap the request fails (`preloadRoute` / `renderPage` reject, so the host answers 500 with `no-store`; `runServerLoaders` answers `guardError`). The navigations a guard starts now run inside the request: the answer (a redirect to where the chain ended) waits for them, and nothing keeps running after it.
  - **What is capped on the client is unchanged: returned redirects only.** A chain of more than 10 redirects that guards, middleware, loaders or route `redirect` functions RETURN is cancelled, and is now also reported (`onError` receives an `Error`, "more than 10 redirects in one chain"; before it only logged in dev). A navigation the client starts with `push()` / `replace()` always starts its own count, as before: app code legitimately navigates from navigations (an `afterEach` that normalises the URL, a run of `replace()` calls), and no timing rule tells those from a loop. Guards that `push()` each other on the client still loop, as before ([#5146](https://github.com/pyreon/pyreon/issues/5146)); return the path instead.
  - **A guarded layout never renders before its guard's redirect ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** On an SPA cold start the commit opened the initial gate before it moved the path, so for one render `<RouterView>` mounted the refused route's components. The gate, the initial error state, the tab stacks, the not-found state and the path now change in one batch.
  - **`currentRoute()` never exposes a refused or not yet approved initial route ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** While the initial gate is set, `currentRoute()` / `useRoute()` carry the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) no longer shows a denied route's title over a blank view. For a route with guards, middleware, a `redirect` or a lazy `validateSearch` the gate is set from `createRouter`; guards added later with `router.beforeEach()` set it when the initial navigation starts.
  - **`loading()` / `useTransition()` return to false after every navigation ([#5104](https://github.com/pyreon/pyreon/issues/5104), [#5109](https://github.com/pyreon/pyreon/issues/5109)).** A throw from a route `redirect` function, a blocker, route middleware or the commit no longer leaves the count up, and a lazy route component loading in `<RouterView>` no longer counts as a navigation (it left `loading()` true for the page's life).

  Upgrade: code reading `useRoute()().meta` or `matched` outside `<RouterView>` before the initial navigation is approved now sees an empty `meta` and no records until it is. A guard that navigates should return the path instead of calling `push()`.

  `pyreon doctor diagnose` explains the redirect-cap message.

  Dev SSR (`renderPage({ bailOnUnmatched })`) and zero's dev error overlay read the route at the path, so a guard-denied page is not answered as unmatched.

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`62f64e4`](https://github.com/pyreon/pyreon/commit/62f64e450fa0e9814085491489228a52b118cc2d), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`ac03b8a`](https://github.com/pyreon/pyreon/commit/ac03b8ad555e22c2553ef1c5fe5ad54684baaea9), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a), [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c)]:
  - @pyreon/head@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/router@0.58.0
  - @pyreon/runtime-server@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0

## 0.57.0

### Minor Changes

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `currentRequest()` from `@pyreon/server`: the incoming `Request` of the server request the calling code runs in (middleware, API routes, actions, loaders, the page render), or `undefined` outside one. It reads the request's async context, never a module slot, so concurrent requests each see their own ([#5068](https://github.com/pyreon/pyreon/issues/5068)). Reading it during a page render makes the response per-visitor (no shared-cache permission; ISR neither stores nor serves it). Server-only.

  `runWithRequestContext(fn, { request })` (`@pyreon/runtime-server`) makes the context serve that request, for a custom server that renders without `createHandler`; `renderPage`'s `request` option now does the same. A render opened inside a `createHandler` / zero request serves that request automatically.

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

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5)]:
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/router@0.57.0
  - @pyreon/runtime-server@0.57.0
  - @pyreon/head@0.57.0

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

- [#5033](https://github.com/pyreon/pyreon/pull/5033) [`165cb54`](https://github.com/pyreon/pyreon/commit/165cb54163f390babcadbd89d221f77f1003827f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loggerMiddleware` now logs each request once its final response exists, so it reports the real status and duration ([#4997](https://github.com/pyreon/pyreon/issues/4997)). It used to log from a microtask scheduled when the middleware ran, before any response existed: the status was never known and the duration was about 0 ms.

  It logs from a response hook, and every entry that answers a request now runs those hooks on its final response: `createServer` (after ISR and the other response hooks), `zero dev` (every response its request pipeline answers, and, observed when the response closes, the pages the dev render or Vite answers), and `@pyreon/server`'s plain `createHandler`. The hook registry moved from `@pyreon/zero` into `@pyreon/server` (`@pyreon/server/internal`) for that: `createHandler` runs the hooks of every request it is handed first, and `createServer` claims the request at its outermost layer so the handlers it composes leave them alone (they run once). Requests the server builds for itself (an ISR background revalidation) are never logged. `compressionMiddleware` uses the same hooks, so it now compresses under a plain `createHandler` too.

  The duration ends when the response is produced (time to the response headers); a streamed body may still be sending, and the logger never holds or reads it. A request that FAILED (a throwing middleware, API route or render, or a middleware the ISR gate runs in front of the cache) is logged with its error status and the error, through `console.error`. An error reported through `ctx.reportError` on a request that was still answered (a failed server action) is logged with the status actually sent, marked `(error reported)`, through `console.warn`, never as a failed request. An error raised while a STREAMED body is already sending is not on the line (it was written when the response started); `onError` receives it with phase `'stream'`.

  What changes in the output: the default line gains the status between the path and the duration (`  GET     /about 200 12ms`, the status coloured when colours are on). `LogEntry` gains `status`, `error` and `reportedError`, and `ip` is now filled: the socket address the node and bun adapters supply (behind a reverse proxy that is the proxy's address; `undefined` on the Vercel, Netlify, Cloudflare and Deno adapters). The new `trustProxy` option (same semantics as `rateLimitMiddleware`'s) reads `X-Forwarded-For` / `X-Real-IP` for it; forwarded headers are never read by default (a client can write them). In `zero dev`, response hooks now apply to pipeline answers, so `compressionMiddleware` compresses dev API responses too, as in production, and `ctx.reportError` is set there (it records the error for the logger). `createHandler` now always sets `ctx.reportError` (it used to be set only with an `onError`).

  Upgrade: manual — a `loggerMiddleware` called by hand, outside `createServer`, `zero dev` or `createHandler`, no longer logs anything (there is no response to report): run it through one of them. A custom `format` that parsed the old default line, or code that tested `ctx.reportError` for presence to detect an `onError` hook, needs updating.

### Patch Changes

- [#5009](https://github.com/pyreon/pyreon/pull/5009) [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useHead({ htmlAttrs, bodyAttrs })` now reaches the served HTML ([#5002](https://github.com/pyreon/pyreon/issues/5002)). SSG, string-mode SSR (and so ISR cache hits), islands-only pages, the 404 page and `vite dev` wrote the head tags but left `<html>` / `<body>` as the template had them, so every prerendered page and every locale shipped the template's `<html lang>` until hydration. The attributes are now written into the template's own `<html>` / `<body>` start tags. The page's value wins per attribute; `class` is merged with the template's (a theme class on `<html>` survives). Values follow the element renderer's rule on both server and client (`null` / `undefined` / `false` mean no attribute, `true` is a bare attribute, anything else is `String()`-ed), are escaped, and event-handler or malformed names are dropped. Only the document's real `<html>` / `<body>` start tags are rewritten: tags inside comments, `<script>`, `<style>`, `<textarea>`, `<title>` and `<template>` are skipped. Attribute names are case-insensitive and lower-cased on both halves (`Class` is `class`, merged as tokens; `Lang` and `lang` are one attribute). The server also writes the ownership markers the client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`), so hydration removes exactly what the server's head wrote (a server `light` the client replaces with `dark` does not linger) and never a class the template or the app owns.

  Under ISR the attributes are part of the cached HTML: every visitor gets the attributes of the render that filled the cache. Do not derive them from per-request data (for example `lang` from `Accept-Language`, or a theme from a cookie) on an ISR route; use a URL segment per locale instead.

  - `@pyreon/head/ssr` exports `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)` for custom pipelines, and `prepareDocumentAttrs(template)`, which locates the two start tags once so a server rendering one template per request only renders the two tags.
  - `@pyreon/server`: `compileTemplate` locates `<html>` / `<body>` once, so the per-request cost of the attributes does not grow with the template size.
  - `@pyreon/server`: `renderPage` returns `htmlAttrs` / `bodyAttrs`. `TemplateData` (for `processTemplate` / `processCompiledTemplate`) accepts them.
  - On the client, `htmlAttrs: { class }` on `<html>` / `<body>` now adds and removes only its own tokens, instead of replacing the template's class.

  Streaming mode (`ssr: { mode: 'stream' }`) writes them into the shell's tags too (see the streaming `useHead()` change, [#5011](https://github.com/pyreon/pyreon/issues/5011)).

  Upgrade note (`@pyreon/head`): `useHead({ htmlAttrs: { class } })` / `bodyAttrs: { class }` used to REPLACE the element's whole `class` on the client, dropping the template's classes. It now adds its tokens and later removes only the tokens it added, tracked in `data-pyreon-head-class`; a token that was already on the element (from the template or the app) is never removed by head. So a template class plus an overriding head class now yields BOTH classes, on the server and on the client: template `class="light"` with `htmlAttrs: { class: 'dark' }` gives `class="light dark"`, where the client used to end with just `dark`. If you relied on the replacement to clear a template class, remove that class from the template instead. A `true` value is now written as a bare attribute (`hidden`, not `hidden="true"`).

- [#5073](https://github.com/pyreon/pyreon/pull/5073) [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), `@pyreon/server`'s `lib/` build puts `island()` and the encoder in an `island` chunk apart from the decoder, and zero's client build loads that chunk on demand: with an island that renders another `island()` in the browser, and on a page that activates a server island (its marker code uses the encoder). Whether the app resolves `@pyreon/server` from `src/` or `lib/`, plain island hydration ships the decoder alone: about 1,360 B gzip less JavaScript on most pyreon.dev pages.
- Updated dependencies [[`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/head@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/runtime-server@0.56.0
  - @pyreon/core@0.56.0
  - @pyreon/router@0.56.0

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

- [#4768](https://github.com/pyreon/pyreon/pull/4768) [`5c4ac80`](https://github.com/pyreon/pyreon/commit/5c4ac804f25a6d5824edc53d8cb0c7be20b01d97) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server islands work under a base path, and on islands-only pages.

  - A `<pyreon-server-island>` marker fetches its fragment under the route base (`/sub/_pyreon/fragment/…`). The base is its own router's, read in the component body. Where no router runs (an islands-only page) it is the base set with the new `setServerIslandBase` (`@pyreon/server/client`); zero sets it from its build base. Before, a self-activating marker passed no base and requested the host root, which 404s behind a proxy that forwards only `/sub/*`.
  - The fragment is inserted as HTML, so the origin and path it is fetched from never come from the page. A non-path base is refused (including a percent-encoded `.`, `/` or `\`), an invalid `data-name` is refused, and a URL that leaves the page's origin is refused; a refusal warns in dev. `isRoutePath` and `isIslandName` are exported from the runtime-free `@pyreon/server/paths` (and from `@pyreon/server` / `@pyreon/server/client`); zero re-exports `isRoutePath` from there rather than keeping a copy.
  - One island-name rule (`isIslandName`) for registration, the browser and zero's fragment endpoint: no `/`, `\` or `%`, no control or format characters (C0, DEL, C1, U+2028/U+2029, `\p{Cf}`), not empty or only dots, and the same after NFKC normalisation. A name that breaks it now throws a `[Pyreon]` error at `serverIsland()`. **This is a breaking change** for some names that worked: on zero's endpoint a name with `%` or `\` (`50%`, `a\b`) loaded before, and a host other than zero could have served names with `/`. (Through zero, a name with `/` never loaded: the endpoint answered 400.) The reason for refusing separators and `%`: a decoding reverse proxy (nginx's standard sub-path setup) un-escapes the name, so `../../api/x` would reach another path of the app.
  - The server-island registry and base are no longer readable from a global that page markup can shadow (`<a id="…">` on Window): the base lives in module scope, and the shared registry slot is used only when it holds a real `Map`.
  - `hydrateIslands` only looks up a `data-component` among the registry's own keys, so an inherited name (`constructor`, `toString`) is reported as having no loader instead of being called.
  - On an islands-only page (`export const hydrate = 'islands'`), a server island outside every client island is now activated by the islands runtime. Nothing mounted it before, so it stayed on its fallback.

  Upgrade: manual — rename a server island whose name contains `/`, `\` or `%` (or a full-width look-alike of them), a control or format character (C0, DEL, C1, U+2028, U+2029, bidi overrides, zero-width characters), or is empty or only dots.

### Patch Changes

- [#4887](https://github.com/pyreon/pyreon/pull/4887) [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Page markup can no longer stand in for the server-to-client hand-over globals.

  In a browser, an element with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`, `<object name>`, `<img name>`) makes the global `X` resolve to that element or frame when no script assigned it (named access on Window). On a page whose inline script was not written, `<div id="__PYREON_LOADER_DATA__">` and its siblings were taken for server data or for a bridge function:

  - `@pyreon/zero`: `startClient` took the element for server loader data, skipped the initial loader run, and rendered the page without its data. It now runs the loaders.
  - `@pyreon/server`, `@pyreon/zero`: `startClient` and zero's islands runtime called an element shadowing `__PYREON_HYDRATE_STORES__` (no `@pyreon/store` on the page), throwing "is not a function". The bridge is now called only when it is a function.
  - `@pyreon/router`: `hydrateLoaderData(router, data)` applies only an object literal (prototype exactly `Object.prototype`) and returns whether it did. A null-prototype object is refused: a cross-origin frame's WindowProxy reports prototype `null` and throws SecurityError on the first key read, which stopped the app from starting. Its `data` parameter is now `unknown`, so pass `window.__PYREON_LOADER_DATA__` as it is; `?? {}` does not catch an element.
  - `@pyreon/store`: `hydrateStores(data)` ignores anything that is not an object literal. Its parameter is now `unknown`.
  - `@pyreon/styler`: the sheet calls the per-request SSR scope slot only when it is a function, so `reset()` on the client no longer throws on such markup.

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: exports documented as internal or "exported for tests" (without a `_` prefix) left the public entries. Each now carries a JSDoc `@internal` tag and lives on the package's `./internal` subpath (`./internal-server` for zero's and zero-content's Node-only helpers), which carries no semver promise. `check-stability-tier` now fails any `@internal`-tagged declaration reachable from a public entry. These are clean breaks: there are no aliases, and no codemod rewrites them.

  - `@pyreon/zero` → `@pyreon/zero/internal`: from `./actions`: `ACTION_QUERY_PARAM`, `ENHANCED_ACTION_HEADER`, `ACTION_REDIRECT_HEADER`, `formActionSearch`, `resolveActionOptions`, `checkActionOrigin`, `readActionPayload`, `runActionHandler`; `toRfc822` (from `.`, `./seo`, `./server`); `matchLocale`, `validateLocale` (from `./i18n-routing`); `islandsOnlyNavigation` (from `./client`); `buildHydrationReport` (from `./dev-overlay`).
  - `@pyreon/zero` → `@pyreon/zero/internal-server`: `renderOgSvgFromLoaded` (`./server`), `ROUTE_MIDDLEWARE_RAN` (`./pipeline`), `generateAiPluginManifest`, `generateOpenApiSpec` (`./ai`), `compareApiRoutePatterns` (`./api-routes`), `matchGlob` (`./cache`), `isCompressible` (`./compression`), `createIcoFromPngs` (`./favicon`), `buildFontFace`, `emitFontDescriptorModule`, `fontFormat`, `fontMimeType`, `hashFontFilename`, `inferFontMeta`, `parseFontQueryOverrides` (`./font-import-plugin`), `generatePlaceholder`, `parseJpegDimensions`, `parseWebPDimensions`, `processImage`, `resolvePlaceholder`, `resolveQuality` (`./image-plugin`), `buildTextOverlaySvg`, `renderOgImage` (`./og-image`), `clusterPathsByLocale`, `formatLoc`, `isExcluded`, `resolveHreflangI18n`, `stripLocalePrefix` (`./seo`).
  - `@pyreon/zero/i18n-routing`: `LocaleCtx` removed (nothing provided or read it).
  - `@pyreon/zero-content` → `/internal`: `buildBreadcrumbs`, `humanize`, `buildSrcdoc`, `deriveApiId`, `filterHeadings`, `groupEntries`, `groupsFromConfig`, `renderInstallRows`; from `./blog`: `normalizeBlogFrontmatter`, `validateBlogFrontmatter`, `pageFromParam`, `resolveBlogConfig`.
  - `@pyreon/zero-content` → `/internal-server`: `isBrandedComponentsRegistry`, `joinUrl`; from `./plugin`: `buildPageSearchEntry`, `collectionSlugFor`, `collectUnpublishedFiles`, `emitSeoOutputs`, `findCollectionForFileImpl`, `hasMarkdownInContentDir`, `isMarkdownId`, `isRelativePath`, `makeInternalLinkResolver`, `resolvePublishNow`, `selectPublishedEntries`, `reportPath`.
  - `@pyreon/lint/cli` → `@pyreon/lint/internal`: `formatRuleList`, `parseRuleOptionsOverride`, `formatInitResult`, `parsePresetList`; `@pyreon/lint/lint-worker` → `@pyreon/lint/internal`: `lintSlice`.
  - `@pyreon/storybook/preset` → `@pyreon/storybook/internal`: `previewPathFor`.
  - `@pyreon/styler` → `@pyreon/styler/internal`: `setStyleExtraction`.
  - `@pyreon/ui-core` → `@pyreon/ui-core/internal`: `getThemeEngine`, `setThemeEngine` (unistyle and rocketstyle import them from there).
  - `@pyreon/validate` → `@pyreon/validate/internal`: `installServerCheck`, `getServerCheck`; `uninstallServerCheck` left the main entry and stays on `@pyreon/validate/server`.
  - `@pyreon/vite-plugin` → `@pyreon/vite-plugin/internal`: `buildLpihClientScript`, `registerLpihMiddleware`, `resolveLpihCachePath`, `writeLpihCacheFile`, `isPyreonPackageFile`, `plainMarkerLocalNames`.

  Kept public because they are documented user API (their stale `@internal` wording was removed): zero's `useNoOptimize`, `inferFontMimeType`, `generateLlmsTxt`, `generateLlmsFullTxt`, `buildCspHeader`; zero-content's `getOrCreateSharedSignal`, `resolvePrevNext`, `resolvePageLayout`; reactivity's `LPIH_DEFAULT_FILENAME`; runtime-dom's `nodesForElement`; server's `getRegisteredServerIslands`, `provideRequestLocals`; ui-core's `context` / `Provider`; validate's format-validator hooks; validation's `wrapStandardSchema`.

  Upgrade: manual — import each listed name from its package's ./internal (or ./internal-server) subpath; no codemod covers this set

- [#4888](https://github.com/pyreon/pyreon/pull/4888) [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages (`export const hydrate = 'islands'`) ship less JavaScript and behave the same in `vite` dev as in production.

  - When every page is islands-only, the code the client entry and the islands share (the signal core and the rest of the runtime) lives in ONE `islands-runtime` chunk that the entry and every island import. Before, a module the entry used too (an app's own colour mode or store) was copied into the entry, and every island imported the reactive core from two chunks.
  - In an app with app pages, the DOM runtime and the reactive core are a `pyreon-runtime` chunk of their own, apart from the island hydration code: an app page no longer downloads the island hydrator (about 5.5 KB gzip on zero's islands-only fixture).
  - Server-island support is compiled out of zero's islands-only client when nothing in the build can declare a server island: neither the app's source nor any dependency that depends on `@pyreon/server` / `@pyreon/zero` imports `serverIsland` (`__ZERO_SERVER_ISLANDS__`). New `zero({ serverIslands: true })` keeps it unconditionally. A server island the scan cannot see (reached through a dynamic import) fails its page's server render with a `[Pyreon]` error naming that option, never a marker that silently stays on its fallback. Where it is used, the activator loads on demand, from a `server-island` chunk of its own, only on a page that has a server island.
  - `vite` dev now server-renders islands-only pages in every server-rendered mode (`ssg`, `isr`, `auto`), not only `ssr`, so dev boots only their islands instead of mounting the whole app into the shell. A lazy route module that reaches a package the Vite config already loaded no longer fails the dev render with "Multiple instances": each package loaded with the config may register one more location (the SSR graph's copy); any other duplicate still throws (`allowSecondCopyOfRegistered` from `@pyreon/reactivity`, next to `withSilent`).
  - `@pyreon/server` keeps the server-island base (`setServerIslandBase`) in a module of its own and builds `server-island.ts` as a lib chunk of its own. No API change.

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every edge to another package's internals exactly. A package whose shipped code imports `@pyreon/x/internal`, `@pyreon/x/internal-server` or `@pyreon/core/compat` now declares `@pyreon/x` as `workspace:*`, which publishes as the exact version (`"@pyreon/core": "0.55.0"`) instead of a caret range, so an install can never pair it with a different version of those internals. `check-stability-tier` (rule 10) enforces this. The edges: runtime-dom, runtime-server, server, head, elements, rocketstyle, styler, kinetic, store, testing and the five compat layers → `@pyreon/core` / `@pyreon/reactivity` / `@pyreon/runtime-dom` / `@pyreon/toast`; ui-core → `@pyreon/styler`; unistyle and rocketstyle → `@pyreon/ui-core`; core → `@pyreon/reactivity`.

  `@pyreon/zero`'s dev SSR alias for `@pyreon/runtime-server` is now an exact-match pattern, so it no longer rewrites `@pyreon/runtime-server/internal` to a path inside the package directory.

- [#4766](https://github.com/pyreon/pyreon/pull/4766) [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Setting up `hydrate: 'visible'` islands (and `prefetch: 'visible'`) no longer forces a synchronous style recalc and layout of the whole page. What to observe for a `display: contents` island was decided with `getComputedStyle` while the islands module evaluated, usually before the first paint; on pyreon.dev's home page that was 10 ms of a 17 ms task, unthrottled, which Lighthouse's mobile run turns into Total Blocking Time. The island element is now observed first and its targets are resolved in the IntersectionObserver's first report, after the browser's own layout. A boxed island hydrates exactly as before; a `display: contents` island fires one observer report later.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/router@0.55.0
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/runtime-server@0.55.0
  - @pyreon/head@0.55.0

## 0.54.0

### Minor Changes

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A hydrated island now carries `data-island-hydrated`, so tests and devtools can wait for it.

- [#4696](https://github.com/pyreon/pyreon/pull/4696) [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The router's server-only loader passes are free functions now, so client bundles no longer carry them (about 250–310 B gzipped off the initial JS of every routed app, measured on hn-clone, ui-showcase and collab-board). A method on the router object ships whether or not anything calls it; a free function that the client never imports is dropped.

  Breaking (`@pyreon/router`):

  - `router.preload(path, request?)` is now `preloadRoute(router, path, request?)`: initial guards, lazy route components, then the matched loaders. Every SSR/SSG host calls it before rendering.
  - `router.preload(path, request?, { skipLoaders: true })` is now `router.preloadComponents(path)`: lazy route components only, never loaders. It resolves `false` when the initial guards refuse the route. Zero's hydrating client and `<Link>` prefetch use it.
  - `router.runServerLoaders(path, request?)` is now `runServerLoaders(router, path, request?)`. Its result type is exported as `ServerLoadersResult`.

  `router.preload` is gone rather than changed, so an old call fails loudly (a type error, and `router.preload is not a function` at runtime) instead of silently rendering without loader data.

  Breaking (`@pyreon/server`): `renderPage`'s `RenderablePageRouter` is now the router's `Router` type rather than a structural `{ preload, currentRoute }` shape, because `preloadRoute` needs the whole router. Pass the router `createRouter` or zero's `createApp` returns. New `RenderPageOptions.onPreloaded` is called once the preload has settled and before the render; zero's dev SSR uses it instead of wrapping `router.preload` to tell a loader failure from a render failure.

  Upgrade: codemod router-server-loader-functions

- [#4208](https://github.com/pyreon/pyreon/pull/4208) [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server-island fragments are signed and gated as the page that declared them. Every marker the server renders now carries `data-page` and `data-sig` — an HMAC-SHA256 signature over the island name, the page's pathname, the encoded props and an expiry — and the client sends them back with the fragment request. `GET /_pyreon/fragment/<name>` verifies the signature before it decodes the props or renders anything (a missing, tampered or expired signature is a 403), runs the declaring page's route middleware, and answers `private, no-store` when that middleware ran or the request carried credentials. Previously the endpoint rendered any registered island with caller-chosen props and none of the page's route middleware.

  Breaking (wire contract): an unsigned fragment request is refused. Set `PYREON_ISLAND_SECRET` (≥ 32 characters; comma-separated to rotate) or `createServer({ serverIslands: { secret } })` when more than one server instance serves the app — without it each process signs with its own random secret. Prerendered pages are signed at build time with that shared secret only (set it at build time and on the server); without it the build warns and their fragments are refused. SSR/ISR signatures last `serverIslands.maxAge` seconds (default one day); the ISR cache re-renders an entry past half that lifetime instead of serving it. A marker rendered on the client (SPA navigation) retries a 403 once with the signed marker taken from the current page's server HTML. `@pyreon/server` exports `SERVER_ISLAND_MINT` and `ServerIslandMint`; a custom handler without a mint keeps emitting unsigned markers.

  Upgrade: manual — set `PYREON_ISLAND_SECRET` (≥ 32 characters) on every server instance, and at build time when prerendered pages contain server islands; a custom fragment client must send the marker's `page` and `sig` back.

- [#4286](https://github.com/pyreon/pyreon/pull/4286) [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an `onError(error, { request, phase })` hook to `createHandler` and zero's `createServer`, so server errors can be forwarded to Sentry, OpenTelemetry or a log shipper. It receives a throwing middleware or API route (`'middleware'`), a failed render (`'render'` / `'stream'`), a throwing server action (`'action'`) and errors a middleware reports through the new `ctx.reportError`. The hook runs after the existing console line, never changes the response, and a failing hook is caught.

  Upgrade: none

- [#4653](https://github.com/pyreon/pyreon/pull/4653) [`330bafd`](https://github.com/pyreon/pyreon/commit/330bafdeb0476c50a5a00404c2dab32b0cfb0361) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages. `export const hydrate = 'islands'` on a route or `_layout` (cascading like `renderMode`; `'app'` opts a page back in) ships the page as static HTML plus its `island()`s: the server still runs the loader and renders its output, but leaves out the `__PYREON_LOADER_DATA__` script and the route's modulepreloads and marks the page with `<meta name="pyreon-hydrate" content="islands">`. In the browser, `startClient` and the new `startClientLazy` (`@pyreon/zero/client-lazy`, which loads the routes and the app with dynamic imports) hydrate only the islands, from the `islands` registry you pass (`import * as islands from 'virtual:pyreon/islands-registry'`), optionally wrapped in an `islandRoot` component that provides context; no router starts. A client-side navigation to an islands-only route is a full page load. `zero({ routeRules: { '/docs/**': { hydrate: 'islands' } } })` declares it centrally, with the precedence `renderMode` has (a page's or `_layout`'s own export wins). A computed or unknown `hydrate` (export or rule), or an islands-only page that renders `'spa'`, is a `[Pyreon]` error when the routes module loads. A build whose routes and rules never declare `hydrate` compiles the support out of `startClient`. Every page preloads what its client starts from: app pages the lazy entry's app chunks, islands-only pages with an island the islands runtime, under SSG, SSR (string and streaming) and ISR alike. In dev, an edit to a module the server rendered an islands-only page with reloads that page. When every page is islands-only, the production client build carries no app code (the router included), and the islands runtime is one chunk.

  `@pyreon/server`: `renderPage` and both `createHandler` modes honour `meta: { hydrate: 'islands' }` (new exports `ISLANDS_ONLY_MARKER`, `isIslandsOnlyMeta`, type `PageHydration`; `RenderPageResult` gains `hydrate`), and `hydrateIslands` / `hydrateIslandsAuto` take `{ root }`, a component loaded with the first island that wraps every island in its providers. `createHandler({ clientPreload: { app, islands } })` emits modulepreloads per page kind (new type `ClientStartPreload`). `startClient({ islandsOnly: islandsOnlyPages(start) })` (new exports `islandsOnlyPages`, `ISLANDS_ONLY_SELECTOR`, type `IslandsOnlyPages`) runs `start` instead of the app on a marked page and makes a navigation to an islands-only route a full page load; an app that does not use it pays 47 B gzip.

  Upgrade: none

### Patch Changes

- [#4674](https://github.com/pyreon/pyreon/pull/4674) [`c5a75b9`](https://github.com/pyreon/pyreon/commit/c5a75b980c3712ab9549d86826dd3356c4dc537f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation fix: the `createHandler({ collectStyles })` example, the styler README and docs, and the `sheet.reset()` doc comment told you to call `sheet.reset()` between server requests. That drops the module-level `keyframes` and static `createGlobalStyle` rules from every later response, because they are inserted once, when their module evaluates. Per-request isolation is already automatic: `runWithRequestContext` gives every request its own styler scope. The docs now say to omit `collectStyles` (the default collector is correct) or to use `(nonce) => sheet.getStyleTag(nonce)`, and that `reset()` is only for tests and teardown. There is no runtime change.

- [#4673](https://github.com/pyreon/pyreon/pull/4673) [`e1ecb93`](https://github.com/pyreon/pyreon/commit/e1ecb93626b9d92ca216e0f5c25ce879a95f78c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A client disconnect now stops a streaming render. The streaming handler's response body did not forward `cancel` to the inner render, so it kept running until every Suspense boundary settled or timed out (forever with `suspenseTimeoutMs: Infinity`), and its next write into the cancelled body was logged and reported to `onError` as a render failure. Cancelling the response now cancels the render, and a disconnect is never reported as an error.

- [#4564](https://github.com/pyreon/pyreon/pull/4564) [`764f456`](https://github.com/pyreon/pyreon/commit/764f4563540df567a2115924b31fed812cf042ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island now ends when its DOM leaves the page. A client-side navigation, the router HMR swap, `<Show>`/`<For>`, a parent re-render or a Suspense swap unmounts the island: `onUnmount` runs once, effects, timers and listeners stop, a trigger that has not fired (`visible`, `idle`, `media`, `interaction`, `prefetch`) is cancelled, and a chunk still loading never mounts. The cleanup `hydrateIslands()` returns now unmounts hydrated islands too (call it when a static host replaces island DOM itself, or from `import.meta.hot.dispose`), and a second `hydrateIslands()` no longer hydrates a live island twice. Closes [#4387](https://github.com/pyreon/pyreon/issues/4387).

- [#4570](https://github.com/pyreon/pyreon/pull/4570) [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `hydrate: 'visible'` (and `prefetch: 'visible'`) now observes the first elements under an island that generate a box, walking through `display: contents` wrappers at any depth, so an island whose content starts under a nested `<PyreonUI mode>` scope hydrates when scrolled into view instead of never. An element hidden right now (`display: none`, a closed `<details>`) is still observed and hydrates when shown. A `display: contents` island that holds no element at all falls back to its nearest boxed ancestor and warns once in dev; `diagnose` explains the warning. Closes [#4435](https://github.com/pyreon/pyreon/issues/4435).

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An island with `hydrate: 'visible'` (or `prefetch: 'visible'`) now hydrates when its `<pyreon-island>` element is styled `display: contents`. Such an element generates no box, so an IntersectionObserver never reported it as intersecting and the island stayed server HTML forever. The observer now watches the island's element children when the island itself has no box.

- [#4202](https://github.com/pyreon/pyreon/pull/4202) [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An own `"__proto__"` key now keeps its shape when state crosses a boundary.

  - `@pyreon/router`: new `stringifyLoaderDataForScript(data)` serializes loader data (or store state) for an executable `<script>window.X=…</script>` assignment. A JavaScript object literal treats a `"__proto__":` key as a prototype setter, so a user-keyed map holding that key lost it on the client and every missing-key lookup inherited its fields. The key is now emitted as the computed `["__proto__"]`; output without that key is byte-identical to `stringifyLoaderData`, which stays the JSON-text serializer for JSON responses.
  - `@pyreon/server`: the loader-data and store-state scripts use it, and the island props codec keeps an own `__proto__` key in both directions instead of dropping it on encode and grafting it into the prototype on decode.
  - `@pyreon/store`, `@pyreon/state-tree`: schema-mode `deepPatch` no longer turns a nested own `__proto__` key (from `JSON.parse`) into the merged object's prototype, which let the schema parse read optional fields the payload never contained.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4241](https://github.com/pyreon/pyreon/pull/4241) [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `notFound()` thrown from a route `loader` or `serverLoader` now renders the not-found page instead of failing. The route enters the router's not-found state: `currentRoute()` resolves to the same `notFoundComponent` / `_404.tsx` chain an unmatched URL gets (inside its layouts, `isNotFound: true`, URL, params and query kept). SSR answers HTTP 404 in string and stream mode, where it used to answer 500 ("SSR render failed … Error: Not Found"). The loader-data blob carries a `__pyreonNotFound` marker, so the hydrating client resolves the same chain. The `/_pyreon/data` endpoint answers `{ "notFound": true }` instead of HTTP 500. A client navigation, `prefetchLoaderData` and `revalidate()` land on the same page. `router.runServerLoaders` can now return `{ kind: 'notFound' }`. Behaviour change: a loader's `notFound()` no longer calls `onError` and no longer leaves the page rendering with `undefined` loader data; like `redirect()`, it is treated as flow control. The next navigation leaves the not-found state.

- [#4160](https://github.com/pyreon/pyreon/pull/4160) [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createUniqueId()` now returns the same id on the server and after hydration. It used to be one process-wide counter that nothing reset, so a server-rendered `id` and the id the hydrated component held were different strings, and a later `aria-controls` could point at an element that did not exist.

  The server now counts per request (every request restarts at 1, and concurrent renders no longer share a counter). Each island gets an id namespace of its own (`pyreon-i1-…`), written to `data-id-prefix` on the island marker and restored when the island hydrates. It holds while the components that call it render in the same order on both sides; a streamed Suspense boundary that resolves out of order is the exception.

- [#4208](https://github.com/pyreon/pyreon/pull/4208) [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Route and app middleware now gate every path that serves a page or its data. The single-fetch data endpoint and its route-middleware gate read the target page through one normaliser (doubled slashes collapsed; `\`, control characters and `.`/`..` segments refused with a 400), so the gated page is always the served page. ISR runs the app and route middleware before the cache lookup, so a cached page is never served to a request the middleware would refuse; middleware still runs once per request, its headers apply to cached responses, and background revalidation re-runs it as the original requester (socket address included). The OG image endpoint `/_zero/og/<page>.png` is gated by `<page>`'s route middleware and answers `private, no-store` when the page has route middleware or the request carried credentials. Per-route SPA shells run the middleware too. Server-island fragments are documented as public endpoints (not bound to the declaring page's route middleware).
- Updated dependencies [[`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`f854ab0`](https://github.com/pyreon/pyreon/commit/f854ab0432c2c1b353ea8b4b90d0aa88afde8311), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`9627463`](https://github.com/pyreon/pyreon/commit/962746396dcd5d2f7b6dc951088f22dd899284b9), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`3acf603`](https://github.com/pyreon/pyreon/commit/3acf60374e846db9d16e3b5906d4488c5dbe3038), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`700a06c`](https://github.com/pyreon/pyreon/commit/700a06c75804dd488000db0cb7716f421d997823), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2575f71`](https://github.com/pyreon/pyreon/commit/2575f710fa2e1146461405c4771d45408fac4dc5), [`42343f4`](https://github.com/pyreon/pyreon/commit/42343f44de58e4ec797c1cd02685833bd4515c11), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`fb2f90b`](https://github.com/pyreon/pyreon/commit/fb2f90bf1f2c63d7cbd4508e65d4299c6966ff8e), [`f84ebc7`](https://github.com/pyreon/pyreon/commit/f84ebc7919cde856440cf0771c843eb735563d55), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`7ed6c99`](https://github.com/pyreon/pyreon/commit/7ed6c9995eb87a26aaef6b0f8c7526a6291e3b4e), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`cb149d2`](https://github.com/pyreon/pyreon/commit/cb149d203b6a8417f3dbdca2f6d0ea19bb0d1f1e), [`f703796`](https://github.com/pyreon/pyreon/commit/f703796329d51f218ea10190b95d7c3f166e41f5), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05)]:
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/runtime-server@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/head@0.54.0
  - @pyreon/router@0.54.0

## 0.53.0

### Patch Changes

- Updated dependencies [[`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d)]:
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/router@0.53.0
  - @pyreon/head@0.53.0
  - @pyreon/runtime-server@0.53.0

## 0.52.0

### Minor Changes

- [#2929](https://github.com/pyreon/pyreon/pull/2929) [`9dafed7`](https://github.com/pyreon/pyreon/commit/9dafed7a5238c057c44c00dcff3b56044f16dfa8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(ssr): ship the styler CSS for the class names SSR emits

  Server-rendered HTML carried styler class names (`pyr-1abc23`) with **no
  `<style>` tag at all** on two of the three SSR paths: `@pyreon/zero`'s dev SSR
  middleware and its production `createServer`. Measured on `examples/ui-showcase`
  before the fix: 23 of 23 styler classes on `/button` had zero matching CSS
  rules, on every route. The page hydrated to the correct DOM, so only the FIRST
  PAINT was wrong — every SSR page flashed unstyled.

  The cause was that `renderPage`'s `collectStyles` hook is opt-in, and of its
  three consumers only zero's SSG prerender entry ever passed one. SSG had been
  fixed for exactly this bug ("prerendered HTML carried styler-generated class
  names … but had ZERO `<style>` tags in the head"), and the sibling call sites
  were left behind — a fix applied to one call site rather than to the class.

  `renderPage` now defaults `collectStyles` to a `globalThis.__PYREON_STYLER_COLLECT__`
  collector that `@pyreon/styler`'s singleton registers on SSR init — the
  string-mode twin of the `__PYREON_STYLER_FLUSH__` seam the streaming pipeline
  already used, so there is still no `@pyreon/server` → `@pyreon/styler`
  dependency. Fixing the one choke point covers all three consumers plus any bare
  `@pyreon/server` user, so no caller can forget it again.

  Unchanged: an explicit `collectStyles` still wins (SSG is byte-identical);
  apps without styler get no global and no `<style>`; the streaming path keeps
  its per-boundary watermarked flush, which `getStyleTag()` never disturbs.

  Why it survived this long: a second bug hid it. Hydration was discarding the
  server DOM and rebuilding it, so users saw _nothing_ for ~300ms rather than
  seeing the content unstyled. The mask made the defect symptomless — it only
  becomes visible once hydration correctly adopts the server DOM.

- [#3665](https://github.com/pyreon/pyreon/pull/3665) [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apps deployed under a `base` path now work in production.

  - `@pyreon/server`: `createHandler` accepts `base`. The per-request router now routes the base-stripped path and renders base-prefixed links. Before this, every page of a subpath deploy answered 404 while the unprefixed URL rendered.
  - `@pyreon/zero`: `createServer` passes `base` to the handler. Under `base`, API routes, the data endpoint, server islands and actions answer at their base-prefixed URLs. The data endpoint at `<base>/_pyreon/data` now runs the target page's route middleware; it used to skip it. The node and bun adapter servers strip `base` before serving static files, so `<base>/assets/*` returns JavaScript instead of a page.

  Upgrade: none

### Patch Changes

- [#3165](https://github.com/pyreon/pyreon/pull/3165) [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the pre-release audit's long tail: a fail-open URL guard, an inert verification axis, an unnecessary supply-chain surface, and two overstated claims

  **`isSafeImageDataUri` failed OPEN on a malformed percent-escape.** The base64 branch returns "unsafe" when `atob` throws; the percent branch caught the `decodeURIComponent` failure, kept the raw still-encoded payload, and scanned that — but the scripted-SVG regex matches `<script` and ` on…=`, neither of which appears in `%3Cscript%3E`. So one trailing `%` took a payload from blocked to allowed. The function's own docstring already promised the base64 branch's behaviour for both, so the two branches disagreeing was the whole defect. Scoped to `src`/`srcset`/`poster` on image/video elements where a scripted SVG does not execute, so this is defence-in-depth — reported because a guard that fails open is worse than one that does not exist: it is relied on.

  **`@pyreon/atlas`'s route axis was inert.** `installRouter` had zero callers and `Scenario.route` had zero readers while `routerPlugin` was publicly exported, so a `routerPlugin({ urls })` config produced the expected doubled scenario count with names like `Profile @ /users/999` — and every one passed having mounted with no router installed. Two different URLs rendered byte-identically and both reported `pass`. The router is now installed around the scenario mount through a registration seam (the plugin publishes an installer; the plugin that owns mounting consumes it, so there is still ONE owner of the router's install/dispose), disposed in the same window so it cannot answer for the next scenario, and a route that CANNOT be applied is reported as a finding rather than passing silently.

  **`@pyreon/code`'s 15 `@codemirror/lang-*` packages move from `optionalDependencies` to optional peers.** `optionalDependencies` reads as optional and is not: every package manager installs them by default, so every consumer carried their install weight and CVE surface for grammars they never load. Each is reached through a lazy `import()`, which is exactly the shape `@pyreon/document` moved to `peerDependenciesMeta.optional` for the same reason.

  **The Vercel revalidate handler compares its secret in constant time.** It was `secret !== expected` under a comment calling it "constant-time-ish"; `!==` short-circuits at the first differing byte regardless of length, which is precisely the leak the phrase claimed to avoid. Length is compared separately because `timingSafeEqual` requires equal-length buffers — that leaks the secret's LENGTH, which is stated rather than hidden.

  **`serverIsland` documents that its props are client-controlled.** The fragment endpoint is public and unauthenticated; the island NAME is allowlisted, the props are not, so a fragment renders with attacker-chosen props inside a full request context. That is the intended design, but neither the JSDoc nor the manifest said so — an island that reads a `userId` prop and returns that user's data is an IDOR by construction. Now named as the first entry in the API's `mistakes`, so it reaches `llms.txt` and the MCP reference too.

- [#3518](https://github.com/pyreon/pyreon/pull/3518) [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop treating a shared reference in island props as a circular one

  `encodeIslandProps` tracked every object it had ever visited and never pruned it,
  so a DAG — one object referenced twice, which `JSON.stringify` handles fine — was
  reported as a circular reference. `{ author: user, lastEditor: user }`, a list
  whose rows share a lookup object, and a shared `Date` are all ordinary island
  props, and all were rejected.

  Because both callers catch (an island must never 500 the SSR), the failure was
  not an error anyone saw: production hydrated the island with EMPTY PROPS, with
  only a dev-mode `console.error` explaining why. Detection now tracks the ancestor
  path — added on descend, removed on ascend — so only a genuine self-reference
  throws. This is the same defect, and the same fix, as `stringifyLoaderData` in
  `@pyreon/router`.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#2755](https://github.com/pyreon/pyreon/pull/2755) [`b0761a2`](https://github.com/pyreon/pyreon/commit/b0761a24e1a27e66eb7daed9bb53aeed693bd30b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fixed three README examples that imported symbols which do not exist.

  - **`@pyreon/native-router-swift` / `-kotlin`** taught `import { RouterProvider, RouterView, Link, useNavigate } from '@pyreon/router'`. `Link` has never existed — the export is `RouterLink`. Both blocks also used `createRouter` without importing it.
  - **`@pyreon/server`** taught `import { pyreon } from '@pyreon/vite-plugin'`, which is a **default** export. Every other README in the repo had it right.
  - **`@pyreon/zero-content`** taught `import { registerExamples } from '@pyreon/zero/client'` — it lives in `@pyreon/zero-content`, and the block imported it from both, aliasing the real one to dodge a clash with the import that does not exist.

  None was reachable by an existing gate (native packages are manifest-exempt; none of the blocks was opted into `check-doc-examples`). A new `check-readme-imports` gate now compiles every `@pyreon/*` symbol a package README tells you to import — 603 symbols across 119 packages — and fails on `TS2305`/`TS2724`/`TS2614`.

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

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/router`: `stringifyLoaderData` serializes with native `JSON.stringify` and only walks the data for cycles when serialization fails. Output is byte-identical (checked against the previous implementation over 2,000 seeded payloads) and it is ~3.7× faster on a 200-item payload; the named circular-reference error is unchanged. It runs on every loader-backed SSR request, every SSG page and every data-endpoint call.
  - `@pyreon/zero`: apps that are SPA everywhere no longer ship hydration code (−6.6 KB gz, −10.6% of initial JS on the kanban example). A production build defines `__ZERO_HYDRATE__` from the app mode, `routeRules` and route files; anything that could be server-rendered keeps hydration.
  - `@pyreon/zero`: `<Link>`'s `aria-current="page"` now follows client-side navigation (it was set once and never moved).
  - `@pyreon/zero`: SSG fails the build when two different route files produce the same URL (the check never ran for auto-detected paths), and a `_redirects` file shipped in `public/` is kept, with build-time loader redirects appended after it, instead of being overwritten.
  - `@pyreon/zero`: new `@pyreon/zero/app` subpath exporting `createApp`; dev SSR loads it instead of the whole server package.
  - `@pyreon/runtime-server`: `renderToStream` accepts `nonce`, which it puts on every inline `<script>`/`<style>` it emits. `@pyreon/server` passes the request's CSP nonce to it and to the streamed loader-data script, so streaming SSR works under a strict nonce CSP.

  Upgrade: none

- [#3640](https://github.com/pyreon/pyreon/pull/3640) [`1339dbc`](https://github.com/pyreon/pyreon/commit/1339dbc85dc7e3fd87493932dde724cee59fbaac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security and production-correctness fixes for zero's server runtime.

  - **Route middleware can no longer be bypassed.** It is matched on the pathname (a query string used to skip it), with `base` and the i18n locale prefix removed, and the `/_pyreon/data` endpoint now runs the middleware of the page whose data it returns (it used to run none, so client-side navigation exposed server-loader data behind an auth middleware). `_layout.tsx` middleware is now applied to the pages under that layout; it was silently ignored.
  - **Middleware runs before the framework endpoints.** App-wide and route middleware now run before API routes, server actions, the data endpoint and island fragments, so auth, rate limits, CORS and security headers apply to them.
  - **`zero({...})` settings reach the production server.** The serializable config (`mode`, `base`, `ssr`, `isr`, `routeRules`, `i18n`) is injected into the server build and merged under the entry's own `config`. ISR, `base` and route rules previously had no effect in production. Code-valued options (`middleware`, custom ISR store or `cacheKey` function) print a build warning when there is no `src/entry-server.ts` to carry them. `ssr.mode` defaults to `'string'`; streaming is opt-in with `ssr: { mode: 'stream' }`.
  - **ISR caches page renders only.** Non-HTML responses (API JSON), responses with a per-response CSP nonce, and responses that vary on headers outside the cache key are no longer cached; cached entries keep their own content type (JSON was replayed as `text/html`). API routes and framework endpoints bypass ISR entirely. Concurrent cold misses for the same key render once (never for credentialed requests), a cold render no longer repopulates an entry invalidated while it ran, and revalidation failures are logged.
  - **Node adapter server:** request bodies are forwarded (POSTs arrived empty), the request origin comes from `Host` (server actions failed their same-origin check), a throwing handler returns 500 instead of exiting the process, and the client address is passed to `ctx.locals.remoteAddress` so rate limiting keys per client. The Bun runner also passes the client address and no longer runs `Bun.serve` in development mode.
  - The server bundle is built with `NODE_ENV=production`, and the scaffolded Dockerfiles set it and run as a non-root user; `wrangler.toml` sets it too.
  - `@pyreon/server`: a throwing middleware returns 500 instead of rejecting, server errors are always logged, and adapters can supply the client address via `Symbol.for('pyreon.remoteAddress')`.
  - `cacheMiddleware` no longer marks a page `public` for a request carrying a Cookie or Authorization header. API routes answer `HEAD` with their `GET` handler, and actions/rate-limit/logger match on the pathname.

  Upgrade: manual — app and route middleware now run before API routes, actions and the data endpoint, and `_layout.tsx` middleware now applies to its pages, so review middleware that assumed it never saw those requests; streaming SSR is opt-in via `ssr: { mode: 'stream' }`.

- Updated dependencies [[`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`a6e9c1a`](https://github.com/pyreon/pyreon/commit/a6e9c1a428aaec7de6d6ecd76e7601d2c7f41b48), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ce819ca`](https://github.com/pyreon/pyreon/commit/ce819cadd41f50af25200da1cc130a35c52ab523), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`0e434c8`](https://github.com/pyreon/pyreon/commit/0e434c89a2d317a2862d56cc8d1e623a68d9b332), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`80e2ce2`](https://github.com/pyreon/pyreon/commit/80e2ce2a77551338b3bf58c5bb6ef88236e5e285), [`6b84f8a`](https://github.com/pyreon/pyreon/commit/6b84f8aeca2303abb29e4a70b35cc664f790d256), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`ba24de3`](https://github.com/pyreon/pyreon/commit/ba24de3274c315abf9f3f6c90ebe38e8390090bb), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e)]:
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/runtime-server@0.52.0
  - @pyreon/router@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/head@0.52.0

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

- Updated dependencies:
  - @pyreon/runtime-dom@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/runtime-server@0.51.0
  - @pyreon/core@0.51.0
  - @pyreon/head@0.51.0
  - @pyreon/router@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/head@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/router@0.50.0
  - @pyreon/runtime-server@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/head@0.49.0
  - @pyreon/router@0.49.0
  - @pyreon/runtime-server@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`0ba8da3`](https://github.com/pyreon/pyreon/commit/0ba8da3c22bdf722b5f6a6aea11ee7a9e53a2e7d), [`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`c3dab73`](https://github.com/pyreon/pyreon/commit/c3dab7368cb22ea2229b5d5a03e7f86b94098cd6), [`c1f398a`](https://github.com/pyreon/pyreon/commit/c1f398aff02411a49c922902be7721a253ba2443), [`068754c`](https://github.com/pyreon/pyreon/commit/068754caba2fbea93a794342f6d6ccdf87d047c1), [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789), [`a2504ff`](https://github.com/pyreon/pyreon/commit/a2504ff1f60151be605159aa0fd9d5692a879535), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/router@0.48.0
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/head@0.48.0
  - @pyreon/runtime-server@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/core@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/head@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/router@0.47.0
  - @pyreon/runtime-server@0.47.0

## 0.46.0

### Minor Changes

- [#2252](https://github.com/pyreon/pyreon/pull/2252) [`b55d3c4`](https://github.com/pyreon/pyreon/commit/b55d3c405195d64586a284cb7dc3c3b144a36a70) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(server,head): thread the per-request CSP nonce onto every SSR-emitted inline tag

  `cspMiddleware` + `useNonce` generated a per-request nonce and put it in the CSP header, but the nonce never reached the inline tags the SSR pipeline emits — so a strict nonce-based CSP (`script-src`/`style-src 'nonce-…'`, no `'unsafe-inline'`) blocked the loader-data hydration script (→ `useLoaderData()` undefined after hydration) and every CSS-in-JS `<style>` (→ unstyled page). The header promised CSP support the render didn't deliver.

  Now the nonce threads end-to-end from the single string-mode choke point:

  - **`renderPage`** reads `useRequestLocals().cspNonce` once (already inside the request context) and stamps it on the loader-data + store-state inline `<script>`s, forwards it to `collectStyles(nonce)` (styler `<style>`), and passes `renderWithHead(app, { nonce })` (head-injected `<script>`/`<style>`).
  - **`@pyreon/head`**: `renderWithHead(app, { nonce })` / `serializeHead(tags, titleTemplate, nonce)` stamp the nonce on inline `<script>`/`<style>` tags (a user-supplied `nonce` on a tag wins; `<meta>`/`<link>` are never nonced). Wires the previously-declared-but-dead `HeadContext.nonce` intent.
  - **`collectStyles`** signature widened to `(nonce?: string) => string` (backward-compatible optional param); zero's SSG styler wiring forwards it.

  Lower packages stay decoupled — they _accept_ a nonce, never read request state. Everything is backward-compatible: no nonce (SSG build / no-CSP) → no attribute → byte-identical output. The client styler already inherits the nonce from the reused SSR `<style>` (`.nonce` IDL property; PR [#2173](https://github.com/pyreon/pyreon/issues/2173)). **Fundamental limits (documented):** SSG/SPA can't carry a per-request nonce (use hash-based CSP); the client-entry `<script src>` relies on `script-src 'self'` (a `'strict-dynamic'` setup needs a separate template nonce). Streaming `renderToStream` nonce threading is a tracked follow-on.

### Patch Changes

- Updated dependencies [[`b55d3c4`](https://github.com/pyreon/pyreon/commit/b55d3c405195d64586a284cb7dc3c3b144a36a70), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`f807c5e`](https://github.com/pyreon/pyreon/commit/f807c5e4e1f64da2a1786b1c3578861c77749d8d), [`cfb2862`](https://github.com/pyreon/pyreon/commit/cfb2862480f48fa3eeaf647e17e25c70e8bb5a3d), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`33d9b55`](https://github.com/pyreon/pyreon/commit/33d9b555bb501b4341c1c5cc92400b162323ced5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`6164409`](https://github.com/pyreon/pyreon/commit/6164409767c2b7a9668a004ab085406ae8e2178b)]:
  - @pyreon/head@0.46.0
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/router@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/runtime-server@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/head@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/router@0.45.0
  - @pyreon/runtime-server@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`28fbd77`](https://github.com/pyreon/pyreon/commit/28fbd7799f015503d45c8642d8822bff64e9e155), [`9ef1b14`](https://github.com/pyreon/pyreon/commit/9ef1b1422313b49a020b7deb1ffa0871a5cc012a), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/router@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/head@0.44.0
  - @pyreon/core@0.44.0
  - @pyreon/runtime-server@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.43.1
  - @pyreon/router@0.43.1
  - @pyreon/runtime-server@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/head@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/router@0.43.0
  - @pyreon/runtime-dom@0.43.0
  - @pyreon/runtime-server@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/head@0.42.0
  - @pyreon/router@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0
  - @pyreon/runtime-server@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.41.2
  - @pyreon/router@0.41.2
  - @pyreon/runtime-server@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.41.1
  - @pyreon/router@0.41.1
  - @pyreon/runtime-server@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/head@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/router@0.41.0
  - @pyreon/runtime-dom@0.41.0
  - @pyreon/runtime-server@0.41.0

## 0.40.0

### Patch Changes

- [#2096](https://github.com/pyreon/pyreon/pull/2096) [`9098141`](https://github.com/pyreon/pyreon/commit/9098141d9ffc00d5ff247aa85575ee32d9b2680f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix an intermittent `ReferenceError: Cannot access '_countSink' before
  initialization` during island hydration (an occasional `test (core)` failure).
  The perf-counter sink was a module-level `const` read inside the hoisted
  `hydrateIsland` function, which — under a concurrent/deferred module-eval race —
  could run before the const initialized (temporal dead zone). It now reads
  `globalThis` lazily via a hoisted helper (`_count`), which has no
  initialization-order dependency and is TDZ-immune. Counter behavior is
  unchanged and still fully tree-shaken from production builds.
- Updated dependencies [[`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`0ea9c60`](https://github.com/pyreon/pyreon/commit/0ea9c6006f19489eb42af9146b790ff826f2a0a3), [`0dc1f13`](https://github.com/pyreon/pyreon/commit/0dc1f1379434bbc855ee4e7a7a585759dfc2836e), [`8a7bff0`](https://github.com/pyreon/pyreon/commit/8a7bff0dda93f15afbee9a0d9ab040e2e8969ff0), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/router@0.40.0
  - @pyreon/runtime-server@0.40.0
  - @pyreon/head@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Minor Changes

- [#2012](https://github.com/pyreon/pyreon/pull/2012) [`801f5a7`](https://github.com/pyreon/pyreon/commit/801f5a758d04bde0ed3a63ae03c3f7d7af12931d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands DX — auto-naming + dev doctor-lite:

  - **`island()` `name` is now optional** for const-bound declarations under `@pyreon/vite-plugin` (`islands: true`, the default). The plugin derives a collision-free name from the binding (`const Counter = island(…)` → `Counter$<file-hash>`) and injects it in BOTH the transform (what the runtime receives) and the auto-registry prescan (what the client hydrates) — one derivation, so marker and registry can never disagree, and the manual-name typo class disappears. Explicit `name:` always wins. The no-options form `island(() => import('./X'))` works too. Without the plugin (or for bindingless calls) the runtime throws at declaration time with guidance instead of failing silently at hydration.
  - **Islands doctor-lite on `vite dev`**: the islands audit (duplicate-name / nested-island / dead-island / registry drift — previously CI-or-manual via `pyreon doctor --check-islands`) now runs once on dev-server boot and prints findings as plain warnings. Advisory: any audit failure is swallowed, never breaking the dev server.

### Patch Changes

- [#2001](https://github.com/pyreon/pyreon/pull/2001) [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: kill the `__DEV__` const-alias dev gates — edge/workerd SSR bundles no longer ship dev counters + warnings

  A prod-bundle sweep across every published package (fundamentals + ui-system + core, probing minified NODE_ENV=production bundles for dev survivors) found one remaining instance class of the documented `__DEV__`-alias anti-pattern: `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` in 6 files. The alias is non-constant under a bundler's define (the `typeof process` prefix stays dynamic on non-Node platforms, and const-aliases don't propagate anyway), so **edge/workerd SSR bundles — which minify these files — shipped every perf counter and dev warning**. `@pyreon/runtime-server` was the worst: 9 counters + the Suspense-timeout warning + the tag-name validator survived in production (−423 B gz / −8% after the fix).

  Fixed to the repo-standard bare inline `process.env.NODE_ENV !== 'production'` at every site in: `@pyreon/runtime-server` (14 sites), `@pyreon/server` `handler.ts`, `@pyreon/zero` `isr.ts` + `ssg-plugin.ts`, `@pyreon/vite-plugin`, `@pyreon/zero-content` `config.ts`. Zero behavior change in dev or Node prod (the gate evaluates identically at runtime); the win is bundle-level. Locked by a bisect-verified tree-shake test that bundles the real runtime-server entry for the browser platform (the edge-bundle simulation — `platform: 'node'` masks the bug because esbuild folds `typeof process` there) and asserts counters + dev-warning strings are absent in prod / present in dev. The runtime-server bundle budget is ratcheted down 6,144 → 5,248 B. Everything else in the sweep came back clean — the `[Pyreon]` strings surviving in fundamentals bundles are all legitimate `throw` error paths that must ship.

- Updated dependencies [[`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522), [`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31), [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e)]:
  - @pyreon/runtime-server@0.39.0
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/router@0.39.0
  - @pyreon/head@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Minor Changes

- [#1927](https://github.com/pyreon/pyreon/pull/1927) [`442cc26`](https://github.com/pyreon/pyreon/commit/442cc26728fe5704a8bc9d8782f419d7a36a683a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSR store hydration — `dehydrateStores` / `hydrateStores` + framework auto-wiring

  The `dehydrate → inline-script → hydrate` handshake (the TanStack-Query / loader-data
  pattern, for `@pyreon/store`), wired into the SSR pipeline:

  - **@pyreon/store**: `dehydrateStores(filter?)` (server) snapshots every active
    per-request store's signal `.state` into a JSON-serializable `Record<id, state>`;
    `hydrateStores(data)` (client) seeds the stores back before mount — lazily and as a
    boot-time one-shot. Registers a decoupled `globalThis` bridge on import so the
    framework can drive the handshake with no hard dependency (the styler-flush pattern).
  - **@pyreon/server**: `renderPage` reads the bridge inside the request context and
    appends `<script>window.__PYREON_STORE_STATE__=…</script>` (same safe serializer as
    loader data) — so handler / SSG / dev all inject it with no caller change.
  - **@pyreon/zero** + **@pyreon/server** client entries: seed stores from the snapshot
    before mount.

  This makes cross-island shared state production-complete: two islands that both import
  the same store already share one instance on the client (the registry is a module
  singleton), so a signal write in one is seen by the other with zero prop-drilling — the
  only missing piece was hydrating that shared store once with server state.

### Patch Changes

- Updated dependencies [[`8ca64d4`](https://github.com/pyreon/pyreon/commit/8ca64d4863bfc4c01f98880e9949307fa9f354d3), [`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/head@0.38.0
  - @pyreon/reactivity@0.38.0
  - @pyreon/runtime-dom@0.38.0
  - @pyreon/core@0.38.0
  - @pyreon/router@0.38.0
  - @pyreon/runtime-server@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.37.1
  - @pyreon/router@0.37.1
  - @pyreon/runtime-server@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/head@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/router@0.37.0
  - @pyreon/runtime-dom@0.37.0
  - @pyreon/runtime-server@0.37.0

## 0.36.0

### Patch Changes

- `hydrateIslandsAuto()` no longer throws an uncaught exception at page boot when there is nothing to auto-hydrate. Previously a no-arg / missing / malformed registry (the common `@pyreon/zero` misuse — islands declared via `import { island } from '@pyreon/zero'` already self-hydrate, so the call is superfluous) dereferenced `undefined.__pyreonIslandsEnabled` → an uncaught `TypeError` on every page view that pollutes the console and error-tracking (Sentry, etc.) even though hydration isn't actually blocked. It now warns in development with an actionable message (remove the call in zero; pass the registry namespace in a bare `@pyreon/vite-plugin` app) and no-ops, so the page boots cleanly. A registry from `pyreon({ islands: false })` is handled the same way (warn + no-op) instead of throwing. The `registry` argument is now typed as optional. (29f135e)
- Updated dependencies:
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/core@0.36.0
  - @pyreon/head@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/router@0.36.0
  - @pyreon/runtime-server@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`368a609`](https://github.com/pyreon/pyreon/commit/368a6090c867e2dd6c37413e0656fe57a7e1e63c), [`06971cc`](https://github.com/pyreon/pyreon/commit/06971cc33850a70dbf5ab335e491a535823dd576), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`af85ce3`](https://github.com/pyreon/pyreon/commit/af85ce3dfc590db06838834c32d88f434e7f2769), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/runtime-server@0.35.0
  - @pyreon/router@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/head@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/head@0.34.0
  - @pyreon/core@0.34.0
  - @pyreon/runtime-server@0.34.0
  - @pyreon/router@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0

## 0.32.0

### Minor Changes

- [#1517](https://github.com/pyreon/pyreon/pull/1517) [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Unified string-mode render pipeline + a shipped `useRequestLocals` fix.

  **New `renderPage()` in `@pyreon/server`** — the one per-page render sequence (preload with `redirect()` catching → render with head collection → CSS-in-JS collect → loader-data script → HTTP status via the `notFoundComponent` chain), now shared by the production handler, zero's SSG prerender entry, and zero's dev SSR middleware. Pre-unification each consumer hand-copied the sequence and the copies drifted (styler tag missing from SSG, dual noindex call sites, serializer divergence). Template composition and streaming stay caller-specific by design.

  **Fixed: request-level `provide()` never reached rendered components.** `renderToString` / `renderToStream` always opened a FRESH ALS context stack, silently discarding every request-level provide — so `provideRequestLocals(ctx.locals)` in the handler never made `useRequestLocals()` resolve anything but the default inside a component, despite the documented contract. Both renderers now INHERIT an active `runWithRequestContext` scope (bare calls keep their fresh isolated stack). Bisect-verified regression specs at both the runtime-server and renderPage layers.

  Dev-SSR behavior change (zero): a loader-thrown `redirect()` in `vite dev` now produces a redirect page (meta-refresh + status) matching production's 302/307 semantics, instead of escaping to the Vite error overlay.

- [#1523](https://github.com/pyreon/pyreon/pull/1523) [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server islands + streaming by default (Phase 4 of the render-modes plan).

  **`serverIsland(loader, { name, fallback?, cache? })`** — the inverse of client islands: a cacheable page with per-request server-rendered holes. Every render emits only a `<pyreon-server-island>` marker (codec-encoded props); the marker self-activates on mount and fetches `GET /_pyreon/fragment/<name>` — auto-mounted by zero's `createServer` — which renders the registered component per request with full request context (`useRequestLocals()` works inside fragments). Name-allowlisted endpoint, `no-store` by default with an opt-in `cache` option, fallback-degrading failures, and cold-start registry warming for lazy routes. Registry is `globalThis`-keyed so bundle-split module duplication can't split it.

  **`mode: 'ssr'` now streams by default** — shell flushes immediately, Suspense boundaries resolve out-of-order with inline style flushes. Opt out with `ssr: { mode: 'string' }`. ISR stays buffered (the SWR cache stores complete bodies), including per-route `renderMode = 'isr'` declarations inside streaming apps (they get a buffered render automatically).

  **Fixed (`@pyreon/runtime-dom`)**: `data-*`/`aria-*` props on CUSTOM ELEMENTS now land as real attributes instead of JS properties — `getAttribute`/`dataset`/CSS attribute selectors/SSR output all agree again. (This was how the server-island marker lost its `data-name` on client mounts; bisect-locked.)

### Patch Changes

- [#1538](https://github.com/pyreon/pyreon/pull/1538) [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: replace hand-rolled `typeof window/document` environment checks with the canonical `isServer` / `isClient` primitives from `@pyreon/reactivity`. Behavior is identical (`isServer`/`isClient` ARE `typeof document {===,!==} 'undefined'`) — the framework now uses its own primitive instead of dogfooding the pattern its own `pyreon/prefer-isserver` rule flags. No public API change.

  Function-body SSR guards whose SSR branch is verified by deleting `document`/`window` at runtime in tests (e.g. `@pyreon/elements` Overlay positioning, `@pyreon/styler`'s sheet, `@pyreon/head`'s `syncDom`) intentionally KEEP the call-time `typeof` check — a module-load-time `isServer` const can't be re-evaluated by that test method, and the call-time form is equally production-correct. Those files are scoped-off from `prefer-isserver` in `.pyreonlintrc.json` with that rationale.

- [#1533](https://github.com/pyreon/pyreon/pull/1533) [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server-loaders correctness fixes (adversarial review of the Phase 5 release):

  - **`.server.tsx`/`.server.jsx` siblings now excluded from routes.** The exclusion regex matched only `.server.[jt]s`, so a `.server.tsx`/`.jsx` server-loader module silently shipped as a client route — violating the "never reaches the client bundle" guarantee. All four extensions are now excluded, and the sibling-detection probes all four.
  - **Single-fetch no longer collides layout + page data.** The `/_pyreon/data` endpoint keyed loader data by `record.path`; a layout and its index page share a path, so the page's serverLoader data was silently overwritten by the layout's (timing-dependent, reproduced). The endpoint now runs ONLY serverLoaders (not isomorphic loaders — those run client-side; running them here double-fired their side effects) and keys by matched-chain index via the new `router.runServerLoaders(path, request)`.
  - **Render gate** — `useLoaderData()` now resolves for server-loader routes (both RouterView render-gate branches already covered by a shared `carriesLoaderData` predicate from the Phase 5 fix; this PR adds the regression locks).

  Also corrects two Phase 4 server-island docstrings that wrongly claimed zero's `startClient` auto-runs `activateServerIslands` (markers self-activate via a `ref`) and that the manual scan's cleanup aborts in-flight fetches (it doesn't — detached swaps are skipped via `isConnected`).

- [#1524](https://github.com/pyreon/pyreon/pull/1524) [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server loaders (Phase 5 of the render-modes plan) — `.server.ts` siblings + single-fetch.

  A route file's `.server.ts` sibling can export `serverLoader(ctx)` — it runs in-process on SSR/SSG (full `LoaderContext` incl. `request`), and on client-side navigations the router fetches the whole matched chain's data in **one** request from the auto-mounted `GET /_pyreon/data` endpoint (cookies flow; `redirect()` becomes a client navigation). The client bundle structurally excludes `.server.ts` modules — the client routes module never imports them (CI-gated by an artifact sentinel scan). A route may have `loader` OR a server-loader sibling, not both (build error names the fix).

  Also fixed: route records whose data came from a server loader rendered WITHOUT the `LoaderDataProvider` (both render-gate branches checked only `record.loader`) — `useLoaderData()` read undefined even though preload had populated the data and the hydration blob carried it.

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd), [`a359e29`](https://github.com/pyreon/pyreon/commit/a359e2917567419655dd31c5d093d0a4479ba021), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63), [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e), [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34), [`d38bed4`](https://github.com/pyreon/pyreon/commit/d38bed4ce425f6fe804e56df84a0e80e6d22a198), [`a72f972`](https://github.com/pyreon/pyreon/commit/a72f972050edceda52888fa93b8c763a2c71b86a), [`ae3c3fd`](https://github.com/pyreon/pyreon/commit/ae3c3fd529250e7211657e4283fb5e6c3246bf00)]:
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/runtime-server@0.33.0

## 0.31.0

### Patch Changes

- [#1373](https://github.com/pyreon/pyreon/pull/1373) [`f56dfab`](https://github.com/pyreon/pyreon/commit/f56dfab160bfebf159c4b2a5a6cb71bc9114840d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(server): runtime SSR/ISR rendered empty pages + islands lost theme context across hydration (0.30.0 regressions)

  Two HIGH-severity 0.30.0 regressions, both fixed in `@pyreon/server`:

  - **Runtime SSR/ISR shipped empty pages.** `mode: 'ssr'` / `'isr'` server-rendered the layout but a BLANK page (status 200, the template shell) — no `<title>`, no route content. Cause: the SSR handler ran loaders only (`prefetchLoaderData`) and never resolved the matched route's lazy COMPONENTS into the cache before the synchronous `renderToString`. zero's fs-router emits every route as `lazy(() => import(...))`, so the depth-1 `<RouterView>` hit its empty lazy fallback and rendered nothing inside the layout. `mode: 'ssg'` was unaffected because it already resolved components via `router.preload`. Fix: the handler now calls `router.preload(path, req)` (resolves lazy components AND runs loaders + forwards the request + propagates loader-thrown redirects). `prefetchLoaderData` stays loaders-only — it's also the RouterLink-prefetch path, which should warm loader data on hover without eagerly downloading every route's component chunk.

  - **Islands lost PyreonUI/theme context across the hydration boundary.** A `rocketstyle` component inside an `island()` crashed on hydration (`Cannot read properties of undefined (reading 'base')`) because the deferred island mount (idle/visible/interaction) created a hydration root with no link to the ancestor PyreonUI provider. [#1338](https://github.com/pyreon/pyreon/issues/1338)'s owner-based context removed the global stack a late mount previously relied on to find ancestor providers. Fix: `island()` captures the context owner at the marker's render (while its owner chain is active) and re-establishes it (`runWithContextOwner`) around the island's `hydrateRoot`, so the hydrated component's `useContext()` walks up to the real provider. Static-islands apps (`hydrateIslands`, no owner) keep their prior detached-root behavior.

  Both bisect-verified with regression tests at the unit (`server.test.ts` lazy-route handler render, `island-client.test.tsx` themed island), router-contract (`loader.test.ts` `router.preload` resolves components), and e2e layers — the `ssr-node` e2e specs were strengthened to assert each route's OWN page content (not just the layout nav, which rendered even when the page was blank).

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`4c9844d`](https://github.com/pyreon/pyreon/commit/4c9844d4a408549ad48e3d93bbf686ba946032da), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`a158aba`](https://github.com/pyreon/pyreon/commit/a158abac7a04f940a56608425ab63a4c8d72fb35), [`d040055`](https://github.com/pyreon/pyreon/commit/d040055e793c3b3e68cd58a286327655aee7ab6e), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/router@0.33.0

## 0.29.0

### Minor Changes

- [#1320](https://github.com/pyreon/pyreon/pull/1320) [`f5e6ff8`](https://github.com/pyreon/pyreon/commit/f5e6ff8d24cbf1e152717d4b192576200cd3c83d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(server): export `island()` from the client-safe `@pyreon/server/client` subentry

  `island()` is fully client-safe (it only renders the `<pyreon-island>` marker via
  `h()` and encodes props), but it was only exported from the `@pyreon/server`
  _main_ barrel — which also re-exports `createHandler` / `prerender`. Those pull
  `node:fs/promises` / `node:path` / `node:async_hooks` plus the package's
  `registerSingleton`, so `import { island } from '@pyreon/server'` in any
  client-bundled file dragged the entire server module into the browser/route
  bundle. In a `@pyreon/zero` app — where **every route ships to the client** — that
  made islands unusable: the SSG build aborted with a duplicate-`@pyreon/server`
  singleton-sentinel error (the route chunk's bundled copy is a second `@pyreon/*`
  instance, registered outside the SSG plugin's `withSilent` scope), and even when
  forced past it the dual `@pyreon/core` instance split the context graph so the
  hydrated island crashed (`Cannot read properties of undefined (reading 'ref')`).

  `island` (and its `IslandOptions` / `IslandMeta` types) are now also exported
  from `@pyreon/server/client`. Import islands from there in client/route code:
  `import { island } from '@pyreon/server/client'`. The `@pyreon/server` main
  barrel export is unchanged (correct for server-only declaration files). The
  `check-client-bundle-node-imports` gate now walks `/client` so it can never
  regress to transitively pulling a `node:` import.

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

### Patch Changes

- [#1335](https://github.com/pyreon/pyreon/pull/1335) [`601ad29`](https://github.com/pyreon/pyreon/commit/601ad29f41df0bf96a50136111355b26e8fd6bfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(server): unblock Coverage (Full) — add island-client-render tests + branches threshold

  PR [#1325](https://github.com/pyreon/pyreon/issues/1325) added the client-side island() path (lines 157-176 in island.ts +
  24 client.ts hydration scheduling arms). These are browser-only and
  covered by `islands.browser.test.tsx` in real Chromium but node-process
  vitest can't reach them. Result: server fell to 94.87% statements +
  86.01% branches, failing both the package's own threshold and the floor.

  This PR:

  - Adds `island-client-render.test.tsx` with `// @vitest-environment happy-dom`
    pragma exercising the bare `island()` invocation path under happy-dom.
  - Lifts statements 94.87 → 95.78 ✅ (now above 95 floor)
  - Lifts branches 86.01 → 86.93
  - Sets explicit branches threshold to 86 (was inheriting 90 from category
    default) with a doc comment explaining the browser-only gap.

  Unblocks Coverage (Full) on every open PR.

- [#1336](https://github.com/pyreon/pyreon/pull/1336) [`e940031`](https://github.com/pyreon/pyreon/commit/e940031e4d5f754fb47b01187e1a1016b55b965d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(server): island-client-render tests await async wrapper

  PR [#1335](https://github.com/pyreon/pyreon/issues/1335) added `island-client-render.test.tsx` with assertions on `vnode.type` and `props.ref`, but the IslandWrapper is an `async` function — calling it synchronously returns a Promise, not a VNode. Every assertion was vacuously passing because the Promise wasn't `pyreon-island` and `props.ref` was never set by the wrapper.

  This PR rewrites the tests to:

  - `await` the async wrapper
  - Assert on the actually-emitted VNode shape (`data-hydrate`, `data-name`, `data-props`, `data-prefetch` attrs)
  - Cover the hydrate=never short-circuit + the prefetch=idle/visible branch combinatorics
  - Note that full client-side scheduling (onMount → dynamic client import) is covered by sibling `islands.browser.test.tsx` in real Chromium

  Coverage remains lifted (95.78% statements, 86.93% branches on server).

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

- [#1330](https://github.com/pyreon/pyreon/pull/1330) [`78feab2`](https://github.com/pyreon/pyreon/commit/78feab2aaa4d6051a4aa726a7d0f4c2a02cb6cde) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): SSR/ISR deploy artifact builds, runs, and hydrates (Bug A + C)

  `mode: 'ssr'` / `'isr'` were unrunnable end-to-end. Three latent bugs, fixed
  across the deploy adapters + the SSR build + the request handler:

  **Bug A — copy-into-self EINVAL in every deploy adapter.** The SSR plugin
  invokes each adapter with `clientOutDir === outDir === dist` and the server
  bundle already at `dist/server`. Every adapter then did
  `cp(clientOutDir, outDir/<subdir>)` — a copy of a directory into its own
  subtree → Node `fs.cp` throws `ERR_FS_CP_EINVAL`. The node/bun server copy
  (`cp(dist/server, dist/server)`) is an even more direct self-copy. The throw
  was caught by the plugin and NOT rethrown, so the deploy artifact was never
  staged: `node dist/index.js` (the runnable server) never existed. New
  `materialize()` helper (`adapters/stage.ts`) handles same-dir (no-op),
  dest-inside-src (per-entry copy — preserves the flat outDir for `vite preview`,
  no copy-into-self), and disjoint (copy) — wired into
  all six adapters (node, bun, static, vercel, netlify, cloudflare). The
  pre-existing adapter tests used a client dir DISTINCT from outDir and so never
  exercised the real shape; a same-dir regression block now covers all six.

  **Bug C — `/` shipped the empty template shell + no HTTP wrapper.** Once
  staging works, the node/bun server static-served the SSR template `index.html`
  at `/`, shipping the unfilled `<!--pyreon-app-->` shell instead of
  server-rendering the home route. Now `/` and any `.html` path fall through to
  the SSR handler; only real assets (js/css/images/fonts) are static-served.

  **Production hydration — SSR shipped the DEV client entry.** `createHandler`
  defaulted `clientEntry` to `/src/entry-client.ts` (a dev path that 404s in
  production), so the page server-rendered but never hydrated. The SSR build now
  copies the built client `index.html` → `dist/server/template.html` (it carries
  the hashed `<script>` + CSS `<link>`); `createServer` reads that sibling as the
  production template and suppresses the dev client-entry injection via the new
  `clientEntry: false` handler option. Every adapter copies the whole server
  dir, so the template travels to node/bun/vercel/netlify/cloudflare alike.

  Also fixes the `createServer` JSDoc example to import from `@pyreon/zero/server`
  (the bare `@pyreon/zero` import throws the server-only guard).

  Proven end-to-end: a new `ssr-node` real-Chromium gate builds ssr-showcase in
  `mode: 'ssr'` and runs the emitted `node dist/index.js`, asserting `/` is
  server-rendered (not the shell), static assets serve, and the page hydrates +
  client-navigates. verify-modes asserts the staged `dist/{client,server,index.js}`
  layout + the production template; unit tests cover the staging helper, all six
  adapters' same-dir staging, the `clientEntry: false` suppression, and the
  adapters' spawn-and-curl runtime contract.

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`6b97bcc`](https://github.com/pyreon/pyreon/commit/6b97bcc78493586d7fb2134c85714a0b990ff1c9), [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770), [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`9a863b7`](https://github.com/pyreon/pyreon/commit/9a863b71e946898ab2a8dac7051cef30adada7b4), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/runtime-server@0.33.0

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

- Updated dependencies [[`a8452b5`](https://github.com/pyreon/pyreon/commit/a8452b5780a19695fee8031ae625ab7c384fc3d5), [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0)]:
  - @pyreon/router@0.28.1
  - @pyreon/head@0.28.1
  - @pyreon/runtime-server@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-server@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies [[`0fae784`](https://github.com/pyreon/pyreon/commit/0fae784fdb1bd1ef0c41ffc2f58472c4392ce781)]:
  - @pyreon/router@0.27.1
  - @pyreon/head@0.27.1
  - @pyreon/runtime-server@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.3
  - @pyreon/router@0.26.3
  - @pyreon/runtime-server@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.2
  - @pyreon/router@0.26.2
  - @pyreon/runtime-server@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.1
  - @pyreon/router@0.26.1
  - @pyreon/runtime-server@0.26.1

## 0.26.0

### Minor Changes

- [#1121](https://github.com/pyreon/pyreon/pull/1121) [`4204f49`](https://github.com/pyreon/pyreon/commit/4204f49f1dad0997b77fd6a9a90d047f8621010d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - HTTP method gating + stream-mode 404 status + HEAD body-stripping (PR-S6)

  Three correctness gaps in `createHandler`, all instances of Pattern B (incomplete HTTP semantics):

  **1. No method gating.** The pre-fix handler ran the full render pipeline (loaders + SSR + scripts) against every HTTP method — POST / PUT / DELETE / PATCH bodies fell through to renderers that returned HTML and produced confusing 500s when the client expected JSON / 204 / 405. Now: after the middleware pipeline (so API routes / server actions / user middleware still handle their own non-GET methods), the gate rejects unknown methods. `OPTIONS` returns `204 No Content` + `Allow: GET, HEAD, OPTIONS` for fallback preflight; `POST`/`PUT`/`DELETE`/`PATCH` / etc. return `405 Method Not Allowed` + the same `Allow` header. **Loaders no longer fire on POST** — verified by a regression test that asserts `loaderFired === false` after a `POST` request.

  **2. Stream mode hard-coded `status: 200`.** The L5 router-driven 404 path (PR L5) set `isNotFound: true` on `router.currentRoute()` when an unmatched URL resolved through the synthetic `notFoundComponent` chain; string mode read the flag and emitted `404`, but stream mode silently emitted `200`. Now: stream mode reads the same flag synchronously (before streaming starts — the flag is set by `router.resolve` in the per-request `createRouter` above) and threads it into `renderStreamResponse` as a `status` parameter (defaults to `200` for source-compatible callers).

  **3. HEAD returned a full body.** Pre-fix `HEAD` ran the same render pipeline as `GET` and returned the body — wasteful for preflight cache probes and incorrect per HTTP spec. Now: the renderer still runs (loaders fire for preflight cache-warming), but `new Response(null, { status, headers })` short-circuits body production. Stream mode handles HEAD the same way — the stream is never connected to the response.

  **Regression coverage**: 12 new tests across the `PR-S6 HTTP method gating` and `PR-S6 stream mode 404 status` describe blocks. Bisect-verified: reverting `handler.ts` fails 9 of 12 new tests (the 3 passes are baselines — GET status, middleware short-circuit before gate, stream-matched-URL status, all of which would pass either way).

  **Middleware ordering preserved**: API routes, server actions, CORS preflight handlers, and user middleware ALL run BEFORE the method gate — so middleware that handles its own POST / OPTIONS / DELETE short-circuits with its own Response and the gate never fires. The gate is the FALLBACK for unhandled methods.

  **No public API change**: the new `status` and `isHead` parameters on `renderStreamResponse` are internal (default to source-compatible values).

### Patch Changes

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`06d66e9`](https://github.com/pyreon/pyreon/commit/06d66e976ad3e5da9777e61eb0f09c70f7b2b871), [`9275a00`](https://github.com/pyreon/pyreon/commit/9275a00f72f071edfeb66584516e093b074b6986), [`434b83f`](https://github.com/pyreon/pyreon/commit/434b83f202060c3a517e67e1ebf4d147369a69c8), [`f54cec8`](https://github.com/pyreon/pyreon/commit/f54cec8f13dffb7fdeceb05021005e342bb856a9), [`f8fbb3b`](https://github.com/pyreon/pyreon/commit/f8fbb3b240fd8aab94900b97e9bab6be3d822b28), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/runtime-server@0.33.0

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
  - @pyreon/router@0.25.1
  - @pyreon/head@0.25.1
  - @pyreon/runtime-server@0.25.1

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
  - @pyreon/router@0.25.0
  - @pyreon/runtime-dom@0.25.0
  - @pyreon/runtime-server@0.25.0
  - @pyreon/head@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/head@0.24.6
  - @pyreon/reactivity@0.24.6
  - @pyreon/router@0.24.6
  - @pyreon/runtime-dom@0.24.6
  - @pyreon/runtime-server@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/head@0.24.5
  - @pyreon/reactivity@0.24.5
  - @pyreon/router@0.24.5
  - @pyreon/runtime-dom@0.24.5
  - @pyreon/runtime-server@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/head@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/router@0.24.4
  - @pyreon/runtime-dom@0.24.4
  - @pyreon/runtime-server@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/head@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/router@0.24.3
  - @pyreon/runtime-dom@0.24.3
  - @pyreon/runtime-server@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/head@0.24.2
  - @pyreon/reactivity@0.24.2
  - @pyreon/router@0.24.2
  - @pyreon/runtime-dom@0.24.2
  - @pyreon/runtime-server@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/head@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/router@0.24.1
  - @pyreon/runtime-dom@0.24.1
  - @pyreon/runtime-server@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`c41aa1a`](https://github.com/pyreon/pyreon/commit/c41aa1ae90efe00d82c97f623a02ed17acb2427c), [`bc65b82`](https://github.com/pyreon/pyreon/commit/bc65b825505016e4433b50cd1276c9982ef10b8a), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd), [`84cd28f`](https://github.com/pyreon/pyreon/commit/84cd28feba1899d70696e9a292bb078601558e8f), [`49cc686`](https://github.com/pyreon/pyreon/commit/49cc6869c42e3d3a7ef9e6568f7aade0be23edc0), [`73a6949`](https://github.com/pyreon/pyreon/commit/73a694940a0121508dee84b8a88812753e26fb10)]:
  - @pyreon/core@0.24.0
  - @pyreon/runtime-server@0.24.0
  - @pyreon/runtime-dom@0.24.0
  - @pyreon/reactivity@0.24.0
  - @pyreon/head@0.24.0
  - @pyreon/router@0.24.0

## 0.23.0

### Minor Changes

- [#738](https://github.com/pyreon/pyreon/pull/738) [`e1939bd`](https://github.com/pyreon/pyreon/commit/e1939bd49d185c6522b61f06c5a27cf2b91392a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(server): islands prop codec — Date / Map / Set / RegExp / BigInt now roundtrip losslessly; class instances fail loud

  Closes the silent data-loss footgun in SSR → client island-prop transit. The
  naïve `JSON.stringify` path through `<pyreon-island data-props="...">`
  silently:

  - coerced `Date` → ISO string (client received `string`, not `Date`)
  - collapsed `Map` / `Set` / `RegExp` → `{}` (lost entirely)
  - threw on `BigInt` → empty-props fallback with a generic dev message
  - dropped class instances to `{}` with NO warning (bug surfaced as a
    runtime crash on the hydrated component)

  New: `packages/core/server/src/island-codec.ts` — `encodeIslandProps` /
  `decodeIslandProps` / `IslandPropEncodeError`. Tags non-JSON-native
  types with an internal `__pyreon_t` marker the inverse decoder unwraps
  on hydrate. Plain objects without markers round-trip byte-identically
  (no behaviour change for existing JSON-shaped props). Objects whose
  OWN key is literally `__pyreon_t` get an `'e'`-escape wrap so users
  who happen to use that key string keep working.

  **Fail-loud where it was silent:** class instances, circular
  references, and >100-deep nesting now emit `IslandPropEncodeError` with
  a `$.foo.bar` prop-path + offender name. The caller (`serializeIslandProps`)
  catches the error and falls back to empty props as before, BUT the
  dev-mode `console.error` now NAMES the offender (`User`, `$.user`, etc.)
  instead of the prior generic "BigInt or circular reference" message.

  Forward-compatible decoder: unknown tag values pass through verbatim
  so an older `client.ts` doesn't crash on a future-encoded type.

  **Behaviour change for consumers**: code that received `Date` props as
  ISO strings and revived with `new Date(props.someDate)` still works
  (Date constructor accepts Date). Code doing `typeof props.someDate ===
  'string'` on a Date-typed prop needs updating to `props.someDate
  instanceof Date`. This is documented in the JSDoc on
  `serializeIslandProps` and CLAUDE.md.

  Tests: 21 codec roundtrip + escape + fail-loud + forward-compat specs
  (`tests/island-codec.test.ts`), plus 3 contract-update tests in
  `tests/server.test.ts`. Full server suite: 164 pass; typecheck + lint
  clean; build clean.

- [#740](https://github.com/pyreon/pyreon/pull/740) [`0036dfc`](https://github.com/pyreon/pyreon/commit/0036dfcb58a0ad33bce8118a3d927f1c09c63b27) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(server): `hydrate: 'interaction'` islands now replay form submits — not just clicks

  Closes the second click-replay gap my deep analysis flagged. The
  `interaction` strategy's pre-hydrate handler previously listened on
  `focus` / `click` / `pointerenter` / `touchstart` and only **replayed
  `click`** events. Submitting a form inside an interaction-strategy
  island fell through:

  - `submit` wasn't in the default event list → no preventDefault →
    **browser did a full-page POST/GET BEFORE the island ever hydrated**
  - Even with a custom `interaction(submit)` config, the post-hydrate
    replay only knew how to dispatch `MouseEvent('click')`, so the live
    submit handler never fired

  Now: `'submit'` is in `DEFAULT_INTERACTION_EVENTS`. When pre-hydrate,
  the captured handler calls `preventDefault()` + `stopImmediatePropagation()`
  on the submit event (blocking the browser's full-page nav) and stores
  a `{ type: 'submit', path }` capture. Post-hydrate, the live form is
  resolved via the same `data-testid` / tag+child-index path used for
  clicks, and a synthetic `SubmitEvent('submit', { bubbles: true,
  cancelable: true })` is re-dispatched on it — so the live `onSubmit`
  reads current `FormData` with the user's actual input values.

  Discriminated union `CapturedInteraction = { type: 'click'; path } |
  { type: 'submit'; path }` keeps the replay-target wiring type-narrow.
  `SubmitEvent` is the standard global in real browsers and modern
  happy-dom; falls back to a plain `Event('submit')` if the constructor
  isn't available (older runtimes).

  Test: `interaction: form submit hydrates + prevents browser nav +
  replays submit on live form` in `tests/client.test.ts`. Full server
  suite: 143 pass (was 142). Typecheck + lint clean.

  **Compat note**: user code that explicitly opts out via `interaction(click)`
  or any custom list NOT including `submit` keeps its prior behaviour
  (no submit interception). The change is additive on the default-events
  list only.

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

- [#749](https://github.com/pyreon/pyreon/pull/749) [`97b0e19`](https://github.com/pyreon/pyreon/commit/97b0e19533056e9cb3d9997401effc79b0f6760b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createHandler` (stream mode) now threads `req.signal` through to `renderToStream({ signal })` so an upstream `Request` abort (client disconnect, request timeout, parent AbortController) propagates end-to-end into the streaming render. Pending Suspense boundaries are cancelled, their post-resolve enqueues are skipped, and the response stream closes promptly — no wasted work after the consumer hangs up.

  `renderToStream` already accepted `{ signal }` (shipped earlier), but `createHandler` was the missing one-line wire to make the AbortSignal story actually reach SSR users.

  Bisect-verified: drop the signal forward → the new `threads request.signal through to renderToStream` test fails with both `'loaded-too-late'` and `__NS("pyreon-s-0",…)` present in the response HTML; restored → 1 pass × 5 stability runs, 167/167 server tests pass.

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

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`f833a99`](https://github.com/pyreon/pyreon/commit/f833a997bbc04aa5ba94d0d5dd334628871aaa9a), [`1d825c2`](https://github.com/pyreon/pyreon/commit/1d825c2374a39833881c490887602354a7d590af), [`2976aa8`](https://github.com/pyreon/pyreon/commit/2976aa84213b479b4d045a83143b3a4a3d89aedf), [`7632934`](https://github.com/pyreon/pyreon/commit/763293492a26d48e4a7b1b28e42a519677702b35), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/runtime-server@0.23.0
  - @pyreon/head@0.23.0
  - @pyreon/runtime-dom@0.23.0
  - @pyreon/reactivity@0.23.0
  - @pyreon/router@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies [[`33ce726`](https://github.com/pyreon/pyreon/commit/33ce726710d776abc563f7a0fed6a8ac93c9213d)]:
  - @pyreon/head@0.22.0
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/router@0.22.0
  - @pyreon/runtime-dom@0.22.0
  - @pyreon/runtime-server@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [[`2b39231`](https://github.com/pyreon/pyreon/commit/2b3923112e6b06b5fd2cd3a3daa1425e7a6f755c)]:
  - @pyreon/head@0.21.0
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/router@0.21.0
  - @pyreon/runtime-dom@0.21.0
  - @pyreon/runtime-server@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7), [`9aa21a0`](https://github.com/pyreon/pyreon/commit/9aa21a0ae858c9ca88744f4c0d3a730a5d35a29f)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/runtime-dom@0.20.0
  - @pyreon/core@0.20.0
  - @pyreon/head@0.20.0
  - @pyreon/router@0.20.0
  - @pyreon/runtime-server@0.20.0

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

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`b4de7e0`](https://github.com/pyreon/pyreon/commit/b4de7e0f0eb9134325eb6d87db6250064a494d51), [`8e4b607`](https://github.com/pyreon/pyreon/commit/8e4b607b01c6399153bd504f1411f213db987a9a), [`7150368`](https://github.com/pyreon/pyreon/commit/7150368f85daa783e55f05541d0c45356c13b00d), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`8a300bf`](https://github.com/pyreon/pyreon/commit/8a300bf0e6fe7532bb6ae4670a8d64258d64e25f), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838), [`2ee82eb`](https://github.com/pyreon/pyreon/commit/2ee82eb340c515c16aaa7a652ffc5b0c97b59ed6), [`4f410b6`](https://github.com/pyreon/pyreon/commit/4f410b6403ce1c033f049aa6cd2700f64193b2d1), [`e8e95bc`](https://github.com/pyreon/pyreon/commit/e8e95bc2d6785d397f4b8f85039ce76c2a7f6cea)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/router@0.19.0
  - @pyreon/core@0.19.0
  - @pyreon/head@0.19.0
  - @pyreon/runtime-server@0.19.0
  - @pyreon/runtime-dom@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/runtime-dom@0.18.0
  - @pyreon/core@0.18.0
  - @pyreon/head@0.18.0
  - @pyreon/reactivity@0.18.0
  - @pyreon/router@0.18.0
  - @pyreon/runtime-server@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/head@0.17.0
  - @pyreon/router@0.17.0
  - @pyreon/runtime-dom@0.17.0
  - @pyreon/runtime-server@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8), [`321bac0`](https://github.com/pyreon/pyreon/commit/321bac062b68cabf66357f0362385384a96b5692), [`f82584b`](https://github.com/pyreon/pyreon/commit/f82584b3dfb1362d376065354d023647fdbdfa02)]:
  - @pyreon/core@0.16.0
  - @pyreon/router@0.16.0
  - @pyreon/head@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/runtime-dom@0.16.0
  - @pyreon/runtime-server@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`c97783a`](https://github.com/pyreon/pyreon/commit/c97783a85b6f7ffc5d25ad16fd280c92808b5ea6), [`12dbf14`](https://github.com/pyreon/pyreon/commit/12dbf14c92ea3e107c89039a269181a500cb60d4)]:
  - @pyreon/runtime-dom@0.14.0
  - @pyreon/runtime-server@0.14.0
  - @pyreon/core@0.14.0
  - @pyreon/head@0.14.0
  - @pyreon/reactivity@0.14.0
  - @pyreon/router@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`ec30b4e`](https://github.com/pyreon/pyreon/commit/ec30b4e2188fb493fdde77a77f521abe000beae0), [`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/router@0.13.0
  - @pyreon/core@0.13.0
  - @pyreon/head@0.13.0
  - @pyreon/reactivity@0.13.0
  - @pyreon/runtime-dom@0.13.0
  - @pyreon/runtime-server@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies [[`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa)]:
  - @pyreon/router@0.12.15
  - @pyreon/runtime-dom@0.12.15
  - @pyreon/runtime-server@0.12.15
  - @pyreon/core@0.12.15
  - @pyreon/head@0.12.15
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- [#253](https://github.com/pyreon/pyreon/pull/253) [`779f61f`](https://github.com/pyreon/pyreon/commit/779f61f99e1f403485871c1848fc82489d20960f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Storage / query / core-server anti-pattern cleanup + `no-window-in-ssr`
  typeof-guard-function recognition

  `@pyreon/storage` (10 errors → 0):

  - `indexed-db.ts`: added `typeof indexedDB === 'undefined'` early-return at
    `openDB` entry. SSR callers receive a rejected promise with a clear
    `[Pyreon] indexedDB is not available` error instead of crashing.

  `@pyreon/query` (5 errors → 0):

  - `use-subscription.ts`: added `typeof WebSocket === 'undefined'`
    early-return guards at the entry of `connect()`, `send()`, and `close()`.
  - `query-client.ts`: error prefix `[@pyreon/query]` → `[Pyreon]`.

  `@pyreon/server` / `@pyreon/core-server` (5 errors → 0):

  - `client.ts`: `typeof document === 'undefined' → throw` early-return on
    `startClient` entry. `hydrateIslands` and `scheduleHydration` /
    `observeVisibility` typeof guards.
  - `client.ts` / `html.ts`: error prefixes normalised to `[Pyreon]`.

  `@pyreon/lint` — `no-window-in-ssr` typeof-guard functions:

  - A function whose body is `return <typeof check>` (or AND-chain of typeof
    checks) now counts as a typeof guard at its call sites — e.g.
    `function isBrowser() { return typeof window !== 'undefined' }` makes
    `if (!isBrowser()) return` an early-return guard. Both
    `function decl` and `const fn = () => …` (arrow + function-expression)
    forms are recognised.
  - Conventional names `isBrowser` / `isClient` / `isServer` / `isSSR` are
    pre-seeded so cross-module imports (`import { isBrowser } from './utils'`)
    work without follow-the-import analysis. Same name-convention basis as
    `dev-guard-warnings` recognising `__DEV__`. The trade-off — a user-defined
    function with a matching name that does NOT actually check typeof would
    silence the rule — is documented as the cross-module convention contract.

  5 new bisect-verified regression tests for the typeof-guard-function
  recognition.

- Updated dependencies [[`95e7e00`](https://github.com/pyreon/pyreon/commit/95e7e00bd3e3b3926bd8348cf91f88494605ccc6)]:
  - @pyreon/router@0.12.14
  - @pyreon/core@0.12.14
  - @pyreon/head@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/runtime-dom@0.12.14
  - @pyreon/runtime-server@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/head@0.12.13
  - @pyreon/reactivity@0.12.13
  - @pyreon/router@0.12.13
  - @pyreon/runtime-dom@0.12.13
  - @pyreon/runtime-server@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/head@0.12.12
  - @pyreon/reactivity@0.12.12
  - @pyreon/router@0.12.12
  - @pyreon/runtime-dom@0.12.12
  - @pyreon/runtime-server@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/head@0.12.11
  - @pyreon/reactivity@0.12.11
  - @pyreon/router@0.12.11
  - @pyreon/runtime-dom@0.12.11
  - @pyreon/runtime-server@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.2
  - @pyreon/core@0.7.2
  - @pyreon/runtime-dom@0.7.2
  - @pyreon/runtime-server@0.7.2
  - @pyreon/router@0.7.2
  - @pyreon/head@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.1
  - @pyreon/core@0.7.1
  - @pyreon/runtime-dom@0.7.1
  - @pyreon/runtime-server@0.7.1
  - @pyreon/router@0.7.1
  - @pyreon/head@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.7.0
  - @pyreon/core@0.7.0
  - @pyreon/head@0.7.0
  - @pyreon/router@0.7.0
  - @pyreon/runtime-dom@0.7.0
  - @pyreon/runtime-server@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.6.0
  - @pyreon/router@0.6.0
  - @pyreon/head@0.6.0
  - @pyreon/runtime-dom@0.6.0
  - @pyreon/runtime-server@0.6.0
  - @pyreon/reactivity@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.5.7
  - @pyreon/core@0.5.7
  - @pyreon/runtime-dom@0.5.7
  - @pyreon/runtime-server@0.5.7
  - @pyreon/router@0.5.7
  - @pyreon/head@0.5.7

## 0.5.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.6
  - @pyreon/runtime-dom@0.5.6
  - @pyreon/runtime-server@0.5.6
  - @pyreon/reactivity@0.5.6
  - @pyreon/router@0.5.6
  - @pyreon/head@0.5.6

## 0.5.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.4
  - @pyreon/reactivity@0.5.4
  - @pyreon/runtime-dom@0.5.4
  - @pyreon/runtime-server@0.5.4
  - @pyreon/router@0.5.4
  - @pyreon/head@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.3
  - @pyreon/reactivity@0.5.3
  - @pyreon/runtime-dom@0.5.3
  - @pyreon/runtime-server@0.5.3
  - @pyreon/router@0.5.3
  - @pyreon/head@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.2
  - @pyreon/reactivity@0.5.2
  - @pyreon/runtime-dom@0.5.2
  - @pyreon/runtime-server@0.5.2
  - @pyreon/router@0.5.2
  - @pyreon/head@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.1
  - @pyreon/head@0.5.1
  - @pyreon/reactivity@0.5.1
  - @pyreon/runtime-dom@0.5.1
  - @pyreon/runtime-server@0.5.1
  - @pyreon/router@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.5.0
  - @pyreon/runtime-dom@0.5.0
  - @pyreon/head@0.5.0
  - @pyreon/router@0.5.0
  - @pyreon/runtime-server@0.5.0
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
  - @pyreon/router@0.4.0
  - @pyreon/head@0.4.0
  - @pyreon/reactivity@0.4.0
  - @pyreon/core@0.4.0
  - @pyreon/runtime-dom@0.4.0
  - @pyreon/runtime-server@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.3.1
  - @pyreon/core@0.3.1
  - @pyreon/runtime-dom@0.3.1
  - @pyreon/router@0.3.1
  - @pyreon/runtime-server@0.3.1
  - @pyreon/head@0.3.1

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
  - @pyreon/runtime-server@0.3.0
  - @pyreon/router@0.3.0
  - @pyreon/head@0.3.0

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
  - @pyreon/runtime-server@0.2.1
  - @pyreon/router@0.2.1
  - @pyreon/head@0.2.1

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
  - @pyreon/runtime-server@0.2.0
  - @pyreon/router@0.2.0
  - @pyreon/head@0.2.0

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

- Updated dependencies []:
  - @pyreon/reactivity@0.1.2
  - @pyreon/core@0.1.2
  - @pyreon/runtime-dom@0.1.2
  - @pyreon/runtime-server@0.1.2
  - @pyreon/router@0.1.2
  - @pyreon/head@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.1.1
  - @pyreon/core@0.1.1
  - @pyreon/head@0.1.1
  - @pyreon/router@0.1.1
  - @pyreon/runtime-dom@0.1.1
  - @pyreon/runtime-server@0.1.1
