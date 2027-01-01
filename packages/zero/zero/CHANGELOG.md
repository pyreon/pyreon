# @pyreon/zero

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

- [#5911](https://github.com/pyreon/pyreon/pull/5911) [`632f7a6`](https://github.com/pyreon/pyreon/commit/632f7a60788ddec8ece5e68f5a51f04aef3705d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The server that a build writes for Node says when it cannot listen on its port, with the port and what to do, and ends with code 1, so whatever started it knows.

  Upgrade: none

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15)]:
  - @pyreon/core@0.64.0
  - @pyreon/runtime-server@0.64.0
  - @pyreon/server@0.64.0
  - @pyreon/head@0.64.0
  - @pyreon/router@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/i18n@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/sized-map@0.64.0
  - @pyreon/validation@0.64.0
  - @pyreon/vite-plugin@0.64.0
  - @pyreon/compiler@0.64.0

## 0.63.0

### Minor Changes

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. Until now it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. An address that only such a layout had goes to another route now that matches it, for example `[page].tsx`, or the `index.tsx` of another route group. In development the console names the missing file once.

  The not-found page of a folder that has only a `_layout.tsx` and a `_404.tsx` stands in that layout now, as in any other folder.

  A route table you write by hand works as before: a record with a `component` and `children` is a page at its own address. New is `layout: true` on a record, which says that the component is only the frame of its children.

  `createServer({ notFoundComponent })`, for an app without a `_404.tsx`, asks the router which addresses are pages. It answered 404 for a page below a layout, such as `docs/start.tsx`, and at an address without its optional parameter.

  The dashboard template of `create-zero` sends `/app` to its overview.

  Upgrade: manual — a folder with a layout needs an `index.tsx` for its own address; an empty one is enough. In a route table by hand nothing changes.

- [#5873](https://github.com/pyreon/pyreon/pull/5873) [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One order for the keys of `routeRules`, for `renderMode`, `hydrate` and `frame`: an exact key wins over a pattern. Between patterns, the one with more segments that are named or `*` wins; `**` does not count. With `'/'` and `'/**'` the home page has the rule of `'/'`, and with `'/docs'` and `'/docs/**'` the page `/docs` has the rule of `'/docs'`.

  Two patterns can share pages while each has some of its own, as `'/embed/*'` and `'/**/admin/**'` do. When they have a different `frame`, the build and `zero dev` stop and name the key to add for those pages. For `renderMode` and `hydrate` they print a warning that names the key that decides.

  Upgrade: manual — Look for pages that two keys of `routeRules` are for. An exact key such as `'/docs'` decides now, also beside `'/docs/**'`, and of two patterns `'/*'` wins over `'/*/**'`. Where the other key should decide, write the exact address of the page or remove the key. When the build names two keys with a different `frame`, add the key that it prints, such as `'/embed/admin': { frame: 'deny' }`.

- [#5892](https://github.com/pyreon/pyreon/pull/5892) [`19d4445`](https://github.com/pyreon/pyreon/commit/19d444524f54a34e039d04abddda40a7f2283d9b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A key of `routeRules` has names, `*` for any one segment and `**` for any number. A key with a route parameter (`'/shop/:id'`, `'/shop/[id]'`) or a `*` inside a name (`'/docs-*'`) stops the build, `zero dev` and the server, and the message has the key to write.

  A key has the same meaning in the build and on the server. The key for `routes/(admin)/users.tsx` is its address, `'/users'`. One with the folder in it, `'/(admin)/users'`, stops the build and `zero dev` when it sets `frame`, and otherwise there is a warning. Both have the key to write.

  Write a name as you read it: `'/café'`, `'/a b'` and `'/@acme'` are compared in one form with the address that a browser sends, on the server and in the header files for the hosts. The same goes for the patterns of `rateLimitMiddleware`, `cacheMiddleware` and `loggerMiddleware`. An `exclude` rule of `rateLimitMiddleware` that does not decode, as `'/50%'`, excludes nothing: `'/50%25'` is that name. In `_headers` and `netlify.toml`, a stopped build prints a line for each form of a name.

  Two keys for the same pages, as `'/docs'` and `'/docs/'` or `'/café'` and `'/caf%C3%A9'`, stop the build and `zero dev` when they have a different `frame`. For `renderMode` and `hydrate` there is a warning.

  A pattern of `ssg.withoutMiddleware` is made and read like a key of `routeRules`.

  Upgrade: manual — In `routeRules`, write `'/shop/*'` for `'/shop/:id'` and `'/shop/[id]'`, `'/files/**'` for `'/files/[...path]'`, and `'/users'` for `'/(admin)/users'`. The build names each key and what to write. Of two keys for the same pages, keep one. When a build stops with lines for `_headers` or `netlify.toml`, add each line it prints. In `exclude` of `rateLimitMiddleware`, write a `%` of a name as `%25`.

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An address without a page shows the not-found page of the nearest layout also when the path of that layout has a parameter. With `routes/[lang]/_404.tsx`, or a `notFoundComponent` on the route `/:lang`, `/de/unknown` had no page at all, or that of the root. Now it has the page of the language: `useParams()` has `lang: 'de'` in its layouts, and their guards, loaders and `meta` count as for any page.

  The address goes down the routes as for a page, a written part before a parameter. So nothing below `/shop` gets the page of `[lang]`. A route written by hand has its not-found page below each `alias`, too.

  Upgrade: manual — only for an app with such a not-found page. There an address that begins with an unknown part, such as `/unknown/page`, shows it too, with that part as the parameter. To show the page of the site for values you do not know, throw `notFound()` in the guard of the layout: a guard gets the not-found page above it.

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

- [#5879](https://github.com/pyreon/pyreon/pull/5879) [`92554f0`](https://github.com/pyreon/pyreon/commit/92554f0a6d177660f4a2abd7367cd1c101458705) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prerendered page (`renderMode: 'ssg'` in an app with a server) comes from its file on every host. `vercelAdapter()`, `netlifyAdapter({ edge: true })` and `denoAdapter()` send the file now, as the servers for Node and Bun, Cloudflare and Netlify's Node function do. The loader of the page runs in the build and not at each request, so it may read what only the build has.

  - What a form posts to the page goes to the server.
  - With `ssg.format: 'file'`, the servers for Node and Bun send the file too (`/about.html` for `/about`), and a slash at the end of the address makes no difference. Nor does it in `ssg.paths`: `/about/` is the page `/about`, also in a `sitemap.xml` with `useSsgPaths`. For addresses with the slash there, set `trailingSlash: 'always'` of the sitemap.
  - An address with an encoded slash or an empty part (`/a%2Fb`, `//`) is for the server.
  - On Vercel the file has the same security headers as an answer of the server.

  Middleware runs for a request, and a prerendered page is sent from its file. So the build stops at a prerendered page with a `middleware` in its own file or in a `_layout` above it, with every adapter, and names both. It also stops at an address in `ssg.paths` that has such a `_layout` and no page. The new option `ssg.withoutMiddleware` takes the pages that need none: `zero({ ssg: { withoutMiddleware: ['/docs/**'] } })`.

  Upgrade: manual — when the build stops at a prerendered page with middleware, export `renderMode = 'ssr'` from the page, or name the page in `ssg.withoutMiddleware`.

### Patch Changes

- [#5885](https://github.com/pyreon/pyreon/pull/5885) [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page whose name has an accent, a space or a sign answers every way to write its address, on the server, after a reload and after a click: `routes/café.tsx` is `/café` and `/caf%C3%A9`, and `/docs/@acme` is also `/docs/%40acme`. Links, `useIsActive()`, `matchPath()`, tabs, the not-found page of a layout and the middleware of a route compare the same way. An API route has one address, the one a URL writes: `routes/api/café.ts` is `/api/caf%C3%A9`.

  A slash or a percent sign that belongs to a name is written `%2F` or `%25` in the path of a route. Params are as before.

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In `zero dev` the not-found page gets the request and the `locals` of the middleware in every `mode`: a loader of its layout can read a header, the page has the query, and a `redirect()` of that loader is the answer.

  Upgrade: none

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `ssg: { cssMode: 'asset' }` the not-found page links the CSS of its components from a file, as every other page does, and has no inline `<style>` from the styler.

  Upgrade: none

- [#5873](https://github.com/pyreon/pyreon/pull/5873) [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In the lines that a build prints for `_headers`, the narrower address comes after the wider one, and addresses that two lines share get a line of their own.

  Upgrade: none

- [#5850](https://github.com/pyreon/pyreon/pull/5850) [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A first page that a guard or route middleware refuses is never blank. `false` means "stay where you are", and on the first page there is no such place:

  - In a client-only app `<RouterView>` shows the route's `errorComponent`, or a short message.
  - On a page of the server, the server's HTML stays as it is, with links and forms that work, until a navigation has a page to show. Nothing of the refused page runs in the browser. When the server refused the page as well, the app starts and shows the error state in the empty place.

  A click before the first page has been decided, one that a guard refuses or that fails, changes nothing about that page: its guards are asked again, and it shows. The server's page, and what was typed into it, stay as they are meanwhile.

  It is the same when a redirect leads to a page that is refused. Development names the page once in the console and says to return a path instead, such as `'/login'`. A step that sends the browser elsewhere returns the address (`return 'https://login.example.com'`), and nothing shows on the way; one that calls `location.assign()` and returns `false` has refused the page.

  Upgrade: manual — only for an app that takes its last `<RouterProvider>` off the page and shows the same router again later: when a `push()` beside it fails, because its guard throws, `onError` hears of it as before, and the page the router was on loads. It was the error page of the target.

- [#5880](https://github.com/pyreon/pyreon/pull/5880) [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `404.html` of a static build is the not-found page in every app. Beside a page that has every address at its place, such as `routes/[slug].tsx` or `routes/[...all].tsx`, the build wrote that page into it, for an address that nobody opened. Now it asks for the not-found page itself, so no guard of a page is called for it, and `useRoute()` has the path `/404.html` in the layouts (`/de/404.html` for a language). The page stands in the layouts that let it: where the `guard` of a layout refuses or redirects, the file has the page without layouts.

  When every `_404.tsx` stands in a folder below, the file has no content, and the build says so.

  Upgrade: none.

- [#5883](https://github.com/pyreon/pyreon/pull/5883) [`e0985d2`](https://github.com/pyreon/pyreon/commit/e0985d21673f3492154735b07f17b1e2567771b8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The styler works under `style-src 'self'` without a nonce. The browser refuses the empty `<style>` that the styler creates there, so a page that only the browser renders had no styles, and a component that was not on a prerendered page had none. The styler now writes its rules into the linked CSS file of a static page (`ssg: { cssMode: 'asset' }`), and otherwise into a sheet in `document.adoptedStyleSheets`. The order of the layers and a global style that sets a theme variable work as before.

  Three things differ in a sheet of `document.adoptedStyleSheets`. A rule without a layer comes after your own CSS files. The theme variables are in a layer, so a `:root { --px-… }` in your own CSS file wins over them. And `@import` in `createGlobalStyle` does not work: use a `<link>`.

- [#5894](https://github.com/pyreon/pyreon/pull/5894) [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `path` of a route (`to.path`, `from.path`, `useRoute().path`, `path` in a loader) is the address as you read it, in one form for every way to write it: `/café` for `/caf%C3%A9` and `/about` for `/%61bout`. So a guard that compares it reads the names that decide which page is shown. A space and signs such as `/`, `?`, `%`, `<` and `"` in a name stay escapes (`/a%20b`, and `%2F` for a slash), so it can still be used in a link. Params are as before. With `trailingSlash: 'strip'`, the default, any number of slashes at the end is taken off.

  `reportWebVitals()` gives the first page the path of its route, without the `base` and in the same form as the pages after it.

  Upgrade: manual — where you compare the path of a route with an escaped name, write the name: `to.path === '/café'` in place of `'/caf%C3%A9'`. For an HTTP header write `new URL(path, 'http://localhost').pathname`.

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`48c3c8a`](https://github.com/pyreon/pyreon/commit/48c3c8ac8b189af1f17fcc439b97bc24554d6920), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`b816c7d`](https://github.com/pyreon/pyreon/commit/b816c7da4615fe768d59b569f6672b3761f9fb5b), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0), [`dac8acc`](https://github.com/pyreon/pyreon/commit/dac8acc6d0adb1391eb27cf55a2ec7aaaf3e66a2), [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86)]:
  - @pyreon/router@0.63.0
  - @pyreon/compiler@0.63.0
  - @pyreon/server@0.63.0
  - @pyreon/vite-plugin@0.63.0
  - @pyreon/runtime-server@0.63.0
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/validation@0.63.0
  - @pyreon/head@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/i18n@0.63.0
  - @pyreon/sized-map@0.63.0

## 0.62.0

### Minor Changes

- [#5785](https://github.com/pyreon/pyreon/pull/5785) [`1ad98e5`](https://github.com/pyreon/pyreon/commit/1ad98e59b90ef84872e85a659bf70e5971e57a03) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mode: 'auto'` and the favicon by convention (`src/favicon.svg`, `src/favicon.png`) look for their files below Vite's `root`. `vite build apps/web` in the root of a monorepo writes the same app as `vite build` inside `apps/web`. The plugin of `@pyreon/vite-plugin` finds the installed `@pyreon/*` packages for a relative `root` too, so the app gets one copy of each of them from every folder.

  `mode: 'auto'` builds a server also when every page is static, if something in `src/` needs one: an API route, a server action or a server island. The line that announces the mode names the file. With `adapter: 'static'` the pages alone decide, as before.

  Upgrade: manual — An app with `mode: 'auto'`, static pages only, and an API route, a server action or a server island was built as files and is now built with a server, so its output has a server to start or to deploy. To keep the static output, write `mode: 'ssg'`.

- [#5725](https://github.com/pyreon/pyreon/pull/5725) [`0816330`](https://github.com/pyreon/pyreon/commit/0816330e18bdfeb6663ecb5d73407ee2ddbd8ec7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The build says why the code for signing a user out stays in an app, when it stays only because the build cannot tell whether the app has users. One line in the build log names the file and the reason, for example a script beside the app that loads what it is told to.

  `users: false` in the options of `pyreon()` or `zero()` says that nobody signs out, and the build leaves the code out. The finished files are checked as before: if `resetScope` or `<UserScope>` is in one of them, the build stops and names the file. Without the option nothing changes: what the build cannot tell keeps the code.

  Upgrade: none

- [#5787](https://github.com/pyreon/pyreon/pull/5787) [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On your machine, server code reads the app's `.env` files from `process.env`: loaders, API routes, actions, middleware and prerendered pages, with `zero dev`, `zero build` and `zero preview`, and with `vite` itself. The files are Vite's (`.env`, `.env.local`, `.env.[mode]`, `.env.[mode].local`, in `envDir`), a variable of your shell wins, and the dev server has a changed value after the restart it does by itself. A deployed server has what its host sets, a test has what it sets, and no value without a public prefix gets into the files of a build.

  `publicEnv()` reads the files in Vite's `envDir`. The server's part of a build uses the `mode`, `envDir` and `envPrefix` of the app, so `publicEnv()` and `import.meta.env` have the same values in the page as in the browser.

  A new project with the Supabase or email integration has no `loadEnv` block in its `vite.config.ts`.

  Upgrade: manual — look at what `.env`, `.env.local` and `.env.production` set, because a prerendered page of `zero build` has these values now. If your `vite.config.ts` has the block `Object.assign(process.env, loadEnv(…))`, remove it with its import: with the block, a changed value needs a new start of the dev server.

- [#5784](https://github.com/pyreon/pyreon/pull/5784) [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `import display from './display-bold.woff2?font'` gives the descriptor (`family`, `src`, `weight`, `style`, `display`, `type`, `fontFace`), and its `@font-face` rule is part of the app's CSS, in the build and in dev. Every address starts with the app's `base`, also with a CDN or `./` as the base. The font file is always written as a file, and a font in the `public` folder keeps its address (`import inter from '/fonts/inter-400.woff2?font'`). Two imports of one file with different overrides give two rules.

  `usePreloadFont` takes the descriptor: `usePreloadFont(display)` uses its address and its type.

  Upgrade: manual — Code that reads the import itself as an address (`url(${display})`) has to read `display.src`: as text, the descriptor is the name of the font family. A `@font-face` rule that the app wrote for this file can go.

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

- [#5760](https://github.com/pyreon/pyreon/pull/5760) [`f78b208`](https://github.com/pyreon/pyreon/commit/f78b2085e9c5dd8e92a6a591135d6f7f11d0b97d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that sets `base` only in its Vite config keeps its page in the browser. `base` in `vite.config.ts`, `vite build --base /app/` and `build({ base })` give the browser the same base as `zero({ base })` does: the page stays after the start, a `<Link>` leads below the base, and a reload shows the same page.

  Upgrade: none

- [#5767](https://github.com/pyreon/pyreon/pull/5767) [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The question about typed routes and `--help` of `@pyreon/create-zero` name the prop of `<Link>` as it is, `to`.

  Upgrade: none

- [#5779](https://github.com/pyreon/pyreon/pull/5779) [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - "X is not installed" is said only when X is not installed. Before, every failure to load an optional package gave this message and an install command that did not help. Now the real error is shown, for example for a `sharp` whose binary is for another platform, a `docx` chunk that is gone after a deployment, or a package that Vite needs. When the package is missing, the original error is in `cause`.

  In `zero`, a picture that `sharp` cannot draw was reported as "sharp not installed" too. A damaged favicon source or a wrong background of an OG image is now named together with the reason. The build goes on as before.

  Upgrade: none

- [#5737](https://github.com/pyreon/pyreon/pull/5737) [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The icon links of `<Meta favicon={{ source, darkSource }}>` get the same `media` wherever `<ColorModeToggle>` stands on the page. With the toggle after `<Meta>` and no chosen theme, the icon followed the system only as long as the toggle was on the page.

  Upgrade: none

- [#5784](https://github.com/pyreon/pyreon/pull/5784) [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route of an app with `mode: 'ssg'`, `'ssr'` or `'isr'` can import a file of the `public` folder: `import logo from '/logo.svg'` gives its address in the browser and on the server. An address of such a file in a stylesheet (`url(/logo.svg)`) is the same in both builds.

  Upgrade: none.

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

- Updated dependencies [[`120e5fb`](https://github.com/pyreon/pyreon/commit/120e5fb3b4b293177b2cd7a8b46d247308d4cd73), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`1ad98e5`](https://github.com/pyreon/pyreon/commit/1ad98e59b90ef84872e85a659bf70e5971e57a03), [`0816330`](https://github.com/pyreon/pyreon/commit/0816330e18bdfeb6663ecb5d73407ee2ddbd8ec7), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`f8f4366`](https://github.com/pyreon/pyreon/commit/f8f4366386330b05ff33ea04dfd9c2846a5cc18a), [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`5c96e09`](https://github.com/pyreon/pyreon/commit/5c96e0977f5e0592bd09b017d8ec397596c257f0), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`062c5d1`](https://github.com/pyreon/pyreon/commit/062c5d1bc3b1691e2650ff8160a869a044b6c619), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`254f8a4`](https://github.com/pyreon/pyreon/commit/254f8a4eebb6b32e52ae4f016c12bfc53199fa66), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`4dd2803`](https://github.com/pyreon/pyreon/commit/4dd28032163decf4e8c86be91669c2462a758059), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`38bd69e`](https://github.com/pyreon/pyreon/commit/38bd69e720eb857974be511b6666a5bb07c17fca), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166), [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b), [`1961028`](https://github.com/pyreon/pyreon/commit/1961028e21dee7c127e9760faa76d6e6caf23029), [`eaf9d6e`](https://github.com/pyreon/pyreon/commit/eaf9d6e49054b32ceb35c058e403c740d721f44f), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/router@0.62.0
  - @pyreon/validation@0.62.0
  - @pyreon/server@0.62.0
  - @pyreon/vite-plugin@0.62.0
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/compiler@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/head@0.62.0
  - @pyreon/runtime-server@0.62.0
  - @pyreon/i18n@0.62.0
  - @pyreon/sized-map@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.61.1
  - @pyreon/core@0.61.1
  - @pyreon/head@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/router@0.61.1
  - @pyreon/runtime-server@0.61.1
  - @pyreon/server@0.61.1
  - @pyreon/sized-map@0.61.1
  - @pyreon/i18n@0.61.1
  - @pyreon/validation@0.61.1
  - @pyreon/vite-plugin@0.61.1

## 0.61.0

### Minor Changes

- [#5672](https://github.com/pyreon/pyreon/pull/5672) [`30f5088`](https://github.com/pyreon/pyreon/commit/30f50880a846a114b66b4b806afec1724780e438) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) is read from that source by each import and `require()`: in the browser, on the dev server, in a web worker and in every server bundle. In browser code, `new URL('@acme/ui/work', import.meta.url)` leads to it too. The package need not be built, except for what a stylesheet takes from it: `url()` and `@import` lead to the built file, and without one a picture or a font is missing. On the dev server, an installed package that imports a linked one shares the copy of the app.

  Does a package of yours keep a real build for the Bun runtime under `bun`, one that imports `bun:sqlite` for example? Give it a `node` entry beside that one. Then `bun` counts as a choice of the runtime, and the browser and the dev server take the file for the place the code runs in too. The names that a package gives itself in `imports` work in the same way, and in the package that is the root of the build `bun` under such a name is always a choice of the runtime. A package counts as linked when its real path is outside `node_modules`, so in a workspace that lies below a folder of that name none does.

  An installed package gives the file for the place the code runs in. A browser gets its `browser` file, or the one under `import`, and no longer the one for the Bun runtime, as with `react-dom/server`. The plugins do not add `bun` to `resolve.conditions` any more.

  `atlas scan` and `atlas verify` mount components with the copy of the framework that the project has, in the files that Node takes, or Bun when Atlas runs with it.

  Upgrade: manual — an app that wants the `bun` files of installed packages in its browser bundle sets `resolve: { conditions: ['bun'] }` in its own Vite config.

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

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server bundle holds the npm packages that the server cannot import by name, such as those that only another package installs under pnpm. Where such a package has several builds, the bundle now takes the one for its runtime: Node on Node and Netlify, a worker on Cloudflare, Bun on Bun. An adapter of your own names its runtime with `capabilities: { conditions: ['…'] }`. Without it, the bundle takes the builds for a worker when the adapter says `edgeRoutes: 'native'`, and those for Node otherwise.

  A package that is linked from your workspace and exports its source under `bun` gives that source to every server bundle, as it does to the browser. On Vercel the function used to take its built file, and the build stopped when there was none. You no longer have to build such a package before the app.

  Upgrade: none

### Patch Changes

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Edge functions (Vercel, Netlify): an npm package with several builds gives the one for a worker, else the one for a browser. A route in the Node function gets the one for Node. A package that is linked from your workspace gives its source in both, as it does in the browser.

- [#5643](https://github.com/pyreon/pyreon/pull/5643) [`a24c93a`](https://github.com/pyreon/pyreon/commit/a24c93a76cd079ee7b616813d8f6d35e747a583a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `cloudflareAdapter()`, `vercelAdapter()` and `netlifyAdapter({ edge: true })` serve a file whose name has a space or a letter such as `ö` as the file. The route list had the name as it is on the disk (`/größe.pdf`), and a request has it encoded (`/gr%C3%B6%C3%9Fe.pdf`), so the server answered with a page.
  - `cloudflareAdapter()` sends every prerendered page from its file, also the ones that have no rule in `_routes.json`, which accepts 100. The worker rendered those again.

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5677](https://github.com/pyreon/pyreon/pull/5677) [`ec58eb0`](https://github.com/pyreon/pyreon/commit/ec58eb07e377f8dbbb9b30665837e04d900ec786) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Node server answers the next request on a connection also when a handler passed the request body on and nothing reads it to the end, for example with `request.clone()`, `new Request(request)` or a `fetch` to a server that answers early. When nothing was taken from such a body for as long as Node keeps an idle connection (about 5 seconds), the rest of it is received and dropped. A slow reader has as much time as before, and code that comes back to a dropped body gets an error, never a shortened body.

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Vercel: the build names an import that an npm package makes with an `import` statement and that is not installed, with the file that needs it. The function fails where it loads that file. A package may do this on purpose, in an adapter that your app never loads, so the build goes on. A static import of `sharp`, in a package or in your app, is named too: the function never holds a native package. An optional package that is tried with `import()` or `require` is not reported.

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Vercel: an import of a `@pyreon/*` package that does not resolve stops the build with every package manager, also when pnpm or Bun's isolated installs keep the package in a folder of its own such as `node_modules/.pnpm`.

- [#5642](https://github.com/pyreon/pyreon/pull/5642) [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `seoMiddleware` answers in development, and knows the base of the app ([#5576](https://github.com/pyreon/pyreon/issues/5576)).

  - In development the middleware of an app is asked for a path with an extension, such as `/sitemap.xml` or `/feed.json`, when there is no such file. These requests used to get the HTML template.
  - With `base: '/app/'` the sitemap and the feed are at `/app/sitemap.xml` and `/app/rss.xml`, and their addresses have the base. `/robots.txt` stays at the root of the site.
  - `seoMiddleware` makes the sitemap from the routes of the app. It used to read `src/routes` below the working directory, so a deployed server without the sources answered `/sitemap.xml` with an HTML page.
  - With `zero({ i18n })` that sitemap lists the pages of every language, and `hreflang: true` links the languages of a page.
  - `sitemap.exclude` leaves a page out in every language, there and in the `sitemap.xml` of a build: `'/admin'` finds `/de/admin` too, and `'/de/admin'` only the German page. Before, a build with `useSsgPaths` listed `/de/admin`. A page without a language prefix can no longer be left out on its own.
  - API routes (`src/routes/api/posts.ts`) are no longer listed as pages, neither there nor in the `sitemap.xml` of a build.
  - On Vercel and Cloudflare the server is asked for `/robots.txt`, `/sitemap.xml`, `/favicon.*` and `/site.webmanifest` when the build has no such file, so `seoMiddleware` or an API route can answer them. The host used to answer 404 by itself. An app without a favicon file is asked for `/favicon.ico` too, as on Node.

- [#5627](https://github.com/pyreon/pyreon/pull/5627) [`937c8d5`](https://github.com/pyreon/pyreon/commit/937c8d5be6374dc6971934112ccd27ba92d18c52) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server action in a shared file such as `src/actions.ts` runs in an app without route middleware, also when a page exports `action`. In an app with route middleware it is still refused with `403`, because no page says which middleware guards it.

- [#5642](https://github.com/pyreon/pyreon/pull/5642) [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `sitemap.xml` of a build names each page at its own address, in every language.

  - With `zero({ i18n })` it lists the pages of all languages, also without `useSsgPaths`, and `hreflang: true` links them. It used to list the paths without a language only: with the strategy `'prefix'` no page has such an address.
  - The page of `posts/index.tsx` is `/posts`, as in the links of the app. It used to be `/posts/`, which has no file with `ssg.format: 'file'`. For a host that redirects `/posts` to `/posts/`, `trailingSlash: 'always'` writes every address with the slash.
  - When there is no `src/routes` below the `root` of Vite, the build says that it wrote no `sitemap.xml`, or that it has only the `additionalPaths`. It used to say nothing.
  - With `useSsgPaths` it is written before the adapter takes the output, wherever `seoPlugin()` stands among the plugins. It used to come after that: `vercelAdapter()` deployed no `sitemap.xml`, and in the output for Cloudflare it was not in the list of files.
  - `cloudflareAdapter()` keeps `_routes.json` within the 100 rules that Cloudflare accepts, also when the build has more than 98 prerendered pages, and says how many pages and files have no rule. The worker sends those from the assets.

- [#5645](https://github.com/pyreon/pyreon/pull/5645) [`93539f0`](https://github.com/pyreon/pyreon/commit/93539f0a7c42b7a66a06e66971362bc96f5abd0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that uses `@pyreon/auth` without signing anybody in with it is built without the code of a sign-out

  The build looks at what is imported from `@pyreon/auth`. `createAuth`, `useOidc`, all of the package (`import *`, `export *`, `import()`) and an entry it does not know keep the code, as before. `createGuard`, `signSession`, `totp` and the rest have nothing to clear, so an app that uses only those gets smaller: a small zero app with `createGuard` by 1.9 KB gzipped, a plain Vite app by 0.2 KB. When the `package.json` lists `@pyreon/auth` and no source names it (an alias, a virtual module, a script in the HTML), the code stays. `zero({ users: true })` and `pyreon({ users: true })` always keep it.

- [#5679](https://github.com/pyreon/pyreon/pull/5679) [`c4ec0b7`](https://github.com/pyreon/pyreon/commit/c4ec0b75364ff07a442d72bc8c3b07e2d145f99c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `.vercel/output/static` and `.vercel/output/functions` hold what the last build wrote, and nothing else: `vercelAdapter()` removes both before it writes them. A page or a function that is no longer part of the app is not deployed by `vercel deploy --prebuilt`. The rest of `.vercel/output` stays.

  Upgrade: manual — a script that puts its own files into one of these two folders has to run after the build. Files that belong to every build go into `public/`.

- [#5673](https://github.com/pyreon/pyreon/pull/5673) [`e10d974`](https://github.com/pyreon/pyreon/commit/e10d9741ee29e808444f4cba6e4d3e436d99dfd9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite build --watch` finishes a build before it starts the next one. When a file was saved while the pages of a static app were written, the next build emptied the output folder under them, and pages or their addresses in the sitemap were missing until the next change. The same holds for the server bundle, the output of the adapter, the service worker, the security headers and the search index of `@pyreon/zero-content`.

  A page that cannot be prerendered makes the build a failed one in watch mode too: a tool that watches gets the event `ERROR`. The next change is built, as before.

  In watch mode the `closeBundle` hook of a plugin from another package runs after these steps.

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`8fd10a5`](https://github.com/pyreon/pyreon/commit/8fd10a59ef86b543af675a2ff8aee2ea4e6447d5), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`30f5088`](https://github.com/pyreon/pyreon/commit/30f50880a846a114b66b4b806afec1724780e438), [`87cb198`](https://github.com/pyreon/pyreon/commit/87cb198d6e4b1b9928aebfaa7f226109e732573d), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`f181f69`](https://github.com/pyreon/pyreon/commit/f181f69833f7f1e81e89208c2384364e7bdc4fa4), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`f9100c9`](https://github.com/pyreon/pyreon/commit/f9100c98def356384b06a1baa6f83fe74a2e739e), [`93539f0`](https://github.com/pyreon/pyreon/commit/93539f0a7c42b7a66a06e66971362bc96f5abd0d), [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/compiler@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/runtime-server@0.61.0
  - @pyreon/vite-plugin@0.61.0
  - @pyreon/router@0.61.0
  - @pyreon/server@0.61.0
  - @pyreon/head@0.61.0
  - @pyreon/i18n@0.61.0
  - @pyreon/validation@0.61.0
  - @pyreon/sized-map@0.61.0

## 0.60.1

### Patch Changes

- [#5616](https://github.com/pyreon/pyreon/pull/5616) [`3b0466a`](https://github.com/pyreon/pyreon/commit/3b0466a82a05b19fd3d7e77f2d2f98b92c6b69fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Any text may be on the OG card of a route. Characters that SVG does not have are left out, there and in the texts of OG templates, feeds and sitemaps. A text of more than 500 characters is cut, all texts of a card together are at most 2,000 characters long, and a card has at most 30 emoji.

  The endpoint for the cards of a running server answers 503 with `Retry-After` when 100 requests wait already, or when one has waited for ten seconds.

- [#5609](https://github.com/pyreon/pyreon/pull/5609) [`e9977cf`](https://github.com/pyreon/pyreon/commit/e9977cf2dc267b5a93ab40680f4582b0a4c0eb02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The READMEs and the reference that the MCP server answers from say what a route's `revalidate` does, what `zero preview` runs for each kind of build, which seven deploy adapters there are, and which `include` TypeScript needs for the generated content types.
- Updated dependencies [[`5c393da`](https://github.com/pyreon/pyreon/commit/5c393daea0f7e5445dc2408d2d005b43e10d0c15)]:
  - @pyreon/vite-plugin@0.60.1
  - @pyreon/compiler@0.60.1
  - @pyreon/core@0.60.1
  - @pyreon/head@0.60.1
  - @pyreon/reactivity@0.60.1
  - @pyreon/router@0.60.1
  - @pyreon/runtime-server@0.60.1
  - @pyreon/server@0.60.1
  - @pyreon/sized-map@0.60.1
  - @pyreon/i18n@0.60.1
  - @pyreon/validation@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server action can name the queries it made stale: `ctx.invalidate(['posts'], ['stats', id])`. The browser that called the action, through `<Form>`, `useSubmission` or a direct call, refetches the matching queries on screen and marks the others stale, before it follows a `redirect()` or re-runs loaders. There is nothing to wire up: it reaches every client under a mounted `<QueryClientProvider>` or `<PersistQueryClientProvider>`.

  - One array per key, matched by prefix as in `invalidateQueries({ queryKey })`.
  - The browser is told however the action ends (a value, `fail()`, `redirect()` or an error).
  - The keys travel to the browser: put nothing private in one. A key JSON cannot carry unchanged (a `Date`, a class instance) is skipped and logged on the server; it never fails the action.

  `ActionContext` has a new required member, `invalidate`.

  Upgrade: manual — a test that calls an action's handler with a context it built by hand adds `invalidate: () => {}` to it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A click on a page with route middleware runs it, as a page load does.** When a route file or a `_layout` above it has `middleware`, the router asks the server before it shows the page, also when the page has no server loader. A redirect becomes a navigation, a 401, 403 or 404 page is loaded as a document, and a `loader` of the browser runs after the answer. Such a click costs one request, the same one that brings the data of a server loader. `revalidate()` asks too; a new query or fragment on the page that is on screen does not. Apps without a server (`ssg`, `spa`, an adapter of files only) make no request.

  An app with route middleware and no loader loads about 3.6 KB more JavaScript (gzip); with a loader in the browser it is about 1.5 KB. Other apps don't change.

  In `@pyreon/router` a route record has a new field for this, `hasServerMiddleware`. zero sets it. `diagnose` in `@pyreon/compiler` explains the error of a router that has such a record and no `serverData()`.

  Upgrade: none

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `imagePlugin({ cdn })` works for images that you import from your source folder: the provider gets the address that the image has in your deployed app.

  - **`src` is an address in your deployed app.** The build ships the original image, and the provider gets its path, for example `/assets/img/hero-1a2b3c4d.jpg`. An image from `public/` keeps the path it had, such as `/photos/a.jpg`. `src` always starts with `/` and has no base path. The new `opts.base` has the base, for a CDN that reads from the root of your site.
  - **The built-in providers write one slash** between their prefix and the image; Cloudinary, Imgix and Bunny had two. The Vercel provider adds the app's base path.
  - **`null` leaves the image to the local build**, as documented.
  - **In development** the page shows the image itself, because no CDN has it yet.
  - `src` and `srcset` are the last of your `formats`, as for images without a CDN. Before, they were the first one.
  - **`<Image priority>`.** The preload link has the `crossorigin` of the image, or none, so the browser uses it for an image on another host too. `crossorigin` is a new prop of `<Image>`, for images that you read in a canvas.

  Upgrade: manual — `src` is the path of the original in your deployed app, and the CDN has to fetch it from there. If a provider of your own changes `src` before it builds the URL, check whether it still has to.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep what was typed after a failed form post made without JavaScript, safely by default.

  - `@pyreon/zero`: a failed no-JS post (status 400 or above) keeps its posted text fields on the server, for that request only (files skipped, 64 KiB cap). `useSubmission(action).echo(name)` reads one of them while the page re-renders; only the values read reach the page and its hydration template. The re-rendered answer is now `Cache-Control: private, no-store` (was `no-store`).
  - `@pyreon/zero`: a password never comes back into the page. A posted value is taken out of an `<input type="password">` (or one whose `autocomplete` names a secret), whatever the field is called, and the hydration result gets a value only for a field that is on the page and takes no secret. A field whose name reads like a secret (`password`, `pin`, `token`, `apiKey`, `cardNumber`, `heslo`, …) is dropped before the page renders.
  - `@pyreon/zero`: `defineAction(handler, { secrets: ['iban'] })` and `defineAction(schema, handler, { secrets })` declare the ones nobody can guess. The server drops their values before the page renders; a name covers everything nested under it (`account` covers `account.password` and `account[password]`, `members.password` covers `members[0][password]`), and a text that cannot be a field name throws when the action is defined. An issue of any `fail()` keeps its message unless the message contains a secret or a longer part of one; then it says `Invalid value`. This is a safety net: a check must not put the typed value into its message. A declared name reads as `undefined` with `useSubmission(action).echo`. An issue is sent with its `path`, `message`, `code`, `key` and `params` only; the `path` keeps its form, a text or a list. A posted secret, declared or named like one, is also left out of `fail()` data: under any key, at any depth, in lists and class instances. A longer text that holds its whole value says `Invalid value`, and any posted text under a key that reads like a secret is left out. Declare a short secret, such as a PIN, with `secrets`, and do not return it in `fail()` data. In development, a field that is not kept because of its name, a secret in `fail()` data and a message that quotes one each log a warning.
  - `@pyreon/zero`: an action sends at most 1,000 issues, and messages of at most 2,000 characters, which is what the browser reads. A result JSON cannot hold (a BigInt, a value that contains itself) no longer breaks the body of the re-rendered page: it is reported through `onError` and the page hydrates without it.
  - `@pyreon/form`: new subpath `@pyreon/form/echo`. `formEcho(form, useSubmission(action))` returns a binder like `form.register` that names each field bound through it and puts its posted value back, and touches no other field. Bind every field with it: a checkbox, a file, a field bound with `{ type: 'password' }` and a secret get their name only. An app that does not import the subpath pays nothing for it.

  - `@pyreon/zero`: after a no-JS post, the result for hydration is written at the end of the document instead of inside `<Form>`. A page that posts through a plain `<form method="post">` and reads `useSubmission(action)` now keeps the result when it hydrates.

  Upgrade: none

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero`: a schema-validated action's 422 `issues` are `@pyreon/validation` `FieldIssue`s, and an `ActionFailure` (from `fail()` on the server, and the browser's direct-call result) is a field-issue carrier: `fieldIssuesOf(failure)` from `@pyreon/validation/issues` returns its `data.issues`.

  **What the browser gets now:** an action's 422 sends each issue's `code` and i18n `key`, and the `params` the schema declared itself (`min`, `max`, `length`, `expected`, `divisor`, `pattern`, `prefix`, `suffix`, `substring`, `protocol`, `discriminant`, `class`). Everything in a `FieldIssue` an action sends is visible to the client. A param that is not schema-declared (`actual`, `received`, `input`, `value`, a length of the input, a custom check's data) is never sent, unless the issue is marked `publicParams: true` (`@pyreon/validate`'s `.refine(fn, { params, publicParams: true })` / `.serverCheck(…)`). zero now depends on `@pyreon/validation` (types and `toFieldIssues`, used on the server).

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept in Zero: the colour mode, rate limits, image paths

  - The colour mode is called that everywhere: `colorMode`, `setColorMode`, `toggleColorMode`, `resolvedColorMode`, `initColorMode`, `ColorModeToggle`, `colorModeScript` and `setSSRColorModeDefault`, from `@pyreon/zero/color-mode` (it was `@pyreon/zero/theme`), and `zero({ colorMode: true })`. The stored key and the `data-theme` attribute are the same, so a visitor keeps the choice and your CSS keeps working.
  - `rateLimitMiddleware({ windowMs, key })`: the window is in **milliseconds** (it was `window`, in seconds), and `keyFn` is `key`. The middleware throws when it is created with one of the former names, or with a `max` or `windowMs` that is not a number in range, and warns in development about a `windowMs` below 1000.
  - `ogImagePath(name, { locale, outDir, format })` and `loadSearchIndex(url, { fetch })` take one options object, and `fetchFn` of `useSearch` is `fetch`.

  The codemod multiplies a number that is written in `window`. A window from a variable, and every place that reads or sets one, stays as it is and is listed with the factor.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

  Upgrade: codemod one-name-per-concept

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A directory has one `_layout`, `_error`, `_loading` and `_404` file, whatever the extension (`_not-found` is another name for `_404`). A second one, such as `_layout.ts` beside `_layout.tsx`, stops the build and shows as an error in `zero dev`. The message names both files.

  The reason: which of the two files was used depended on the order in which the file system lists them, so it could differ between two machines.

  Upgrade: manual — 0.59.1 used one of them and named it in a warning, and the error names it too. Keep that one, move the other's `middleware` into it, and delete the other.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **The secret of `revalidateHandler` is in `PYREON_REVALIDATE_SECRET`** (it was `VERCEL_REVALIDATE_TOKEN`). The handler works on every host with a server, so its variable is not named after one. `vercelAdapter().revalidate(path)` reads the same variable.

  The former name is not read as a secret. When it is the only one set, the handler answers 500 as without a secret, and the server log says which name to set. The handler also logs a missing secret now, once.

  Upgrade: manual — rename the environment variable VERCEL_REVALIDATE_TOKEN to PYREON_REVALIDATE_SECRET where you deploy; an app that sets `secretEnvVar` keeps its own name.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero/server` no longer exports `i18nRouting()`. It was deprecated and did nothing: `zero({ i18n })` negotiates the locale (cookie, then `Accept-Language`) in `zero dev` and in production. Remove the plugin call from `vite.config` and put any of its options (`detectLocale`, `cookieName`, `strategy`) in `zero({ i18n })`.

  Upgrade: codemod zero-remove-i18n-routing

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Images, favicons, local fonts, OG images, canonical URLs and the sitemap are right when the app has a base path, such as `base: '/app/'`, or loads its files from a CDN.

  - **`?optimize` images.** The `src` and every `srcset` entry start with the base. Before, they pointed to `/assets/img/…` at the root of the host, so each optimized image was a 404. A `./` base and Vite's `experimental.renderBuiltUrl` work too, and a space in the file name no longer breaks the `srcset`.
  - **Favicons.** The icon and manifest links that zero adds to the page start with the base, and the icons in `site.webmanifest` are found under every base and locale.
  - **Local fonts.** A `src` such as `/fonts/brand.woff2` in `font.local` gets the base, as other files in `public/` do. A `src` that already starts with the base stays as it is.
  - **`<Meta>`.** The canonical URL that comes from `origin`, `og:url`, the `hreflang` links of `i18n`, the image of `ogTemplate` and the links of `favicon` have the app's base path. If your `origin` ends with the base, nothing changes for the URLs of pages. If you added the base yourself through `ogImageDir`, remove it there.
  - **`hreflang` links** name only pages of your app: `<Meta>` leaves them out when the canonical URL is on another site.
  - **Sitemap, RSS feed and `llms.txt`.** `zero({ seo, ai })`, `seoPlugin()` and `aiPlugin()` add the base to `origin`, so the sitemap has the same URLs as `<Meta>`. If your `origin` ends with the base, or a path in `additionalPaths` or the feed starts with it, it is not added again. A full URL there stays exactly as you write it, also one on another site, and `exclude` finds a path that you write with the base in both forms, with the base and without it. The start page is `https://example.com/app/`, with the slash of its canonical URL. In development, `llms.txt` is also found under the base.
  - **`ogImagePath()` and `faviconLinks()`** return paths with the base when you call them in a component. If you put the base in front of them yourself, remove it.
  - **Dark favicons.** `<Meta favicon>` has a link for the light and the dark icon when the config has a `darkSource`, so the icon follows the theme, also when the visitor changes it. If you pass `faviconLinks()` to `useHead()` yourself, pass a function, `useHead(() => ({ link: faviconLinks(locale, config) }))`, and it does the same. For a locale with an icon of its own, `faviconLinks()` no longer names dark icons that were never made.
  - **Dev server.** With a base path, optimized images and the images of `ogImagePlugin` load in development as well.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pages that use `@pyreon/dnd` work on the dev server of an app installed from npm. They stayed empty in the browser, with "does not provide an export named 'bind'" in the console: the library behind the package is CommonJS, and Vite does not convert what a package in `node_modules` imports. The Excel, PDF and PowerPoint exports of `@pyreon/document` failed on the dev server for the same reason and work now too, and so does `@pyreon/testing` in Vitest's browser mode ("does not provide an export named 'elementRoles'"), and the axe audit in `atlas dev`. A `<Mermaid>` diagram of `@pyreon/zero-content` is drawn when the installed Mermaid has CommonJS behind it, as 11 does; it stayed source text. Built apps were not affected. If you added these libraries to `optimizeDeps.include` yourself, you can remove them.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero dev` works under a base path (`zero({ base: '/app/' })`). The browser gets Vite's client and every module the page imports (`/app/@vite/client`, `/app/@id/…`), so the page hydrates, hot reload runs and the error overlay is there. Before, zero answered these URLs with its 404 page and the page stayed static in development; builds were not affected. API routes with a dot in the URL (`/app/api/files/report.csv`) and an API that a plugin serves under the base are reached, too. In `spa`, `ssg` and `isr` mode a page is left to the browser, as it is without a base, so a page that reads `window` works, and `/app` leads to `/app/`. A page in a file under `src/routes/api/` is rendered in `ssr` mode.

  A page whose address starts with `@` (`/@ada` of `src/routes/[handle].tsx`) runs its middleware in `zero dev`, and `ssr` mode renders it.

  `@pyreon/vite-plugin` loads its development error messages from under the base path.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/i18n` joins the one locale source, and a module-level instance has one locale per request on a server.

  - `<I18nProvider>` provides the app's locale source (`provideLocaleSource` from `@pyreon/core`) with the instance's locale. `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` read it through `@pyreon/ambient`, so `i18n.locale.set('de')` now also moves `<DateTime>`, `<Num>`, the formatters and calendars below the provider. Remove a `provideLocale(() => i18n.locale())` you wrote next to the provider; it is harmless but redundant. An app that set ambient's `setLocale` to something different from the i18n locale now formats in the i18n locale below `<I18nProvider>`.
  - `createI18n({ locale })` takes a tag, which the instance owns, or a `Signal<string>` it follows (zero's `routeLocale`, or your own): `i18n.locale` is then that signal.
  - An instance created with a tag keeps its locale per request on a server: `i18n.locale.set()` during a request changes that request only; outside a request it sets the default every request starts from. A browser bundle gets the plain signal (see `@pyreon/reactivity/request-scope` below), so the scoping costs a browser nothing.
  - `loadedNamespaces` is now a plain accessor `() => Set<string>` (it was a `Computed`) and answers for the current locale. Calling it is unchanged.
  - A `loader` gets a locale of letters, digits, `-` and `_`, up to 64 characters. `loadNamespace` rejects any other with a `[Pyreon]` error before the loader runs. Match a locale that comes from outside the app against your supported locales with `matchLocale` before you set it.
  - `availableLocales` lists a locale only once messages exist for it. A failed load used to add the locale and keep an empty entry for it for good.

  `@pyreon/reactivity/request-scope` (a new subpath; the main entry is unchanged) exports `requestScopedSignal(base)`, moved from `@pyreon/zero`: a module-level signal that is per request while a server request is active and `base` everywhere else. Each facade's per-request entry is keyed by its base signal, so two facades can never share one. The subpath is split by export condition: a browser resolves a build that returns `base` itself (and fails a server renderer's load loudly if it ever runs on a server), so no browser bundle carries the facade. zero's theme and locale signals use it from there, so a zero app's browser bundle no longer carries it either.

  The native (PMTC) warning for a non-literal `createI18n` locale now says a bound signal is web-only and names the literal or `matchLocale(preferredLocales(), …)` alternative.

  Upgrade: manual — `loadedNamespaces` is an accessor (call sites unchanged; a type that named `Computed<Set<string>>` needs `() => Set<string>`); a loader receives only locales of letters, digits, `-` and `_`; formatters below `<I18nProvider>` follow the i18n locale.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript knows the types of `?optimize`, `?component`, `?raw` and `?font` imports when a `.d.ts` file of the app has the line `/// <reference types="@pyreon/zero/image-types" />` or `/// <reference types="@pyreon/zero/font-types" />`. An import with overrides, such as `?font&family=Serif`, needs its own `declare module` block; the comment in `font-types.d.ts` shows it.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The build cache for `?optimize` images no longer keeps wrong files.

  - **A variant that fails to encode is not cached.** The build ships the original image for it and says so, as before. The next build now tries again. Before, the original stayed in the cache, and later builds shipped it without a warning.
  - **The original has a file name of its own.** Browsers keep these files for a year, so visitors who loaded the original now get the variant after the next build.
  - **A cut file is never cached.** When a build was killed or the disk was full while a variant was written, later builds shipped the cut image. Two containers that share a cache folder no longer write to the same temporary file.
  - **Upgrading is enough.** Entries of earlier versions are not used, so the first build encodes every image once more. The image files get new names, so visitors who have a wrong file in their browser cache load the right one. You can delete `node_modules/.cache/pyreon-zero-images` to free the space of the old entries.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `island()` without a `name` gets its name in `.ts` files as well as in `.tsx` files, and in an app on a compat layer.

  An island is named and put into the browser's registry however its call is written: with a comma behind the last argument, a type argument, a typed variable, a type assertion, an `async` loader or one with a body, a `name` in quotes or backticks, and with comments anywhere. A commented-out `name` is no name.

  Islands and exported signals are found in an app whose `root` is a link, as in `node_modules` of a Bun or pnpm workspace, and in a source folder that is a link.

  A page that shows the code of its own files through `?raw`, `?url` or `?worker` keeps the islands and signals of those files. Files ending in `.mts` and `.mjs` are read at the start as well.

  When an app starts its islands from the registry, the build names each island whose loader the registry cannot repeat, and says how to write it.

  Server actions: the action's id goes in front of the handler, also with a comment between `defineAction` and its arguments.

  The project map (`.pyreon/context.json`) shows the registry name of an island with a type assertion around its call.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `resetScope('user')` reaches a page that has not started yet

  - **A page that waits for its route's code** is built again after the reset, with the data loaded for whoever is signed in then. `startClient` of `@pyreon/zero` and `@pyreon/server` uses neither the loader data nor the markup the document came with.
  - **On a page of islands**, an island that has not started yet leaves the page together with its props. Islands that run, `never` islands and plain HTML stay, so end the sign-out with a page load.
  - **A server island** does not show a fragment that was asked for before the reset, and one that has not asked yet stays on its fallback.
  - **A document that is still arriving** is covered too: the islands in its later parts do not start.
  - **An island in an app** follows the app: inside `<RouterView>` and `<UserScope>` it leaves with the page, in a shell outside of them it stays with its props.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `revalidateNow(page)` finds a page the way it was stored. Give the address as a visitor opens it: on a route with a `search`, `/orders?page=1` and `/orders?utm_source=x` drop the page they are answered with. Pages of the path with another query stay. The path may be written in any usual way: `/news/`, `//news` and `/%6eews` drop the page `/news`.

  With a `cacheKey` function, `revalidateNow` takes a key that function returns and drops every page under it, also those with a query, and those that another server or an earlier run put into the same store. A key with a line break is not used: its page is rendered for every request, and the console says why. The same goes for a `cacheKey` that returns no string.

  The answer has a `problem` when a stored page cannot be dropped, for example because the store has no `delete`, when nothing can be stored under what you gave, or when you gave an address and the page of that address is stored under a key of your `cacheKey`. `revalidateTag` says so too.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README shows the options that the plugins and the middleware have: `templates` as a list, `origin` for the sitemap, `window` in seconds, `scriptSrc`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The dev server gets the changes in `src/routes` on Linux and with `server.watch.usePolling` too: an edited, new or deleted route file is used without a restart. And after it refused a route file, such as a second `_layout` of a directory, the next request reads the routes folder again instead of repeating the old answer.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A route that exports `og` needs `sharp` as a dependency, not as a dev dependency: the running server draws the image of an SSR or ISR route. The error message, the README and the docs say `bun add sharp` now.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - With `ssr: { mode: 'stream' }`, a title or meta tag that `useHead()` sets in a late `<Suspense>` part follows the order of the page, as with `mode: 'string'`. The part that was ready last won.
  - The server of a zero app holds `@pyreon/server` and `@pyreon/runtime-server` once. Their main entry came from `lib` and their subpaths from `src`, two copies with a state of their own.
  - In dev, an app that does not list these two packages can load their subpaths too. They are found through `@pyreon/zero`, like the main entry.

- [#5603](https://github.com/pyreon/pyreon/pull/5603) [`41b6ff7`](https://github.com/pyreon/pyreon/commit/41b6ff704841b779618c252de3fbba9171a65557) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite build --watch` keeps running when a page of a static app cannot be prerendered. It prints the page, its route file and the error, and the next change is built. The same goes for security headers that cannot be written. A build without `--watch` ends with the error, as before.

- [#5582](https://github.com/pyreon/pyreon/pull/5582) [`e067bec`](https://github.com/pyreon/pyreon/commit/e067becef8634e747f813a0d419f5f23af414443) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero preview` and `vite preview` answer a static build (`mode: 'ssg'`) like a static host. A page opened without the final slash (`/posts`) got the home page, and with it the data of the home page, so a page with a loader failed with `Cannot read properties of undefined`. An address that does not exist got the home page with status 200. Now a path gets the page written for it, a redirect recorded by the build is followed, and everything else gets the nearest `404.html` with status 404. The build is read for each request, so an open preview shows the next build too. An entry of `_redirects.json` that is no redirect is skipped with a warning. Apps with `mode: 'spa'` still fall back to `index.html`, and server builds are previewed as before.

  Under a `base`, the redirects that a static build records lead to the path with the base: `redirect('/login')` is `/app/login` in `_redirects`, `_redirects.json` and the page of `redirectsAsHtml`, as in the browser.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `init({ cssVariables: true })` the variables of the theme are on the page once and in front of every other rule, on a page that only the client renders, on a page from the server and after hydration.

  - **A global style can change a theme variable on every page**, for example `:root { --px-color-primary: … }` in a `createGlobalStyle`. On a server page it won until hydration, and in the browser the theme won.
  - **After a change of the theme** no variable of the old theme stays, also when the page came from the server.
  - **The variables follow the theme on every page.** They were written only when a component read the theme. A page whose components are all plain `styled` kept the old ones after a change, and a page that only names variables in its CSS had none.

  **Check your code** if a global style sets a `--px-*` variable of the theme at `:root`. On a page that only the client renders it had no effect, and now it does. To let the theme decide, remove it from the global style and put the value into the theme.

  `sheet.getStyleTag()` writes the variables in a tag of their own, `<style data-pyreon-vars>`, in front of `<style data-pyreon-styler>`. A page that the browser hydrates needs these tags: with the text of `sheet.getStyles()` in a hand-written `<style data-pyreon-styler>`, a change of the theme leaves the variables as they are.

  With `ssg: { cssMode: 'asset' }` the variables are in a file of their own, one for each theme, linked in front of the CSS file. The page has no inline `<style>` from the styler, as before.

  `@pyreon/zero` finds the installed `@pyreon/*` packages also when Vite's `root` is a subfolder of the project.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Vercel: the Node function holds the npm packages your server imports, so it starts without `node_modules`. It exports `{ fetch }`, the form in which Vercel passes a web `Request` and sends the `Response`, streams its answer (`supportsResponseStreaming`), and has a `package.json` that marks its files as ES modules. A package with a native addon, or one that reads its own files at run time, does not work in the function. An adapter of your own gets the same server build with `capabilities: { selfContained: true }`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Image>`, `<OptimizedImage>` and components made with `createImage()` follow their props: a changed `src`, `alt`, `width`, `height`, `srcset`, `sizes`, `formats`, `placeholder`, `priority`, `loading`, `class`, `style`, `fit` or `decoding` now changes the image, where it kept the values of its first render. A new `src` shows its placeholder until it has loaded. `raw` and `optimize` choose the elements and are still read once, when the image is mounted. An image with `raw` and `priority` is now loaded eagerly (it had `loading="lazy"`).

  The types of `<img>` take a function for `loading` and `fetchpriority`, as for `src` and `sizes`: `loading={() => img.loading}` with the values of `useImage()`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `zero({ i18n })`, the islands of an islands-only page (`export const hydrate = 'islands'`) now read the locale of the URL. No router and no routes module run on such a page, so `useLocale()` returned `'en'` there whatever the URL, and formatters used the browser's language over the server's HTML. zero wraps every island in the routed locale; your own `islandRoot` runs inside it and can read it. The router is still not loaded.

- [#5590](https://github.com/pyreon/pyreon/pull/5590) [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Drop the `@capsizecss/core` dependency: `fallbackAdjust` computes the size-adjusted fallback `@font-face` itself (`src/font-stack.ts`, an independent implementation). The output is the same except where the old one was wrong. An ascent, descent or line-gap override is no longer left out when the web font's raw number is 0 or happens to equal the system font's on a different em size, so the swap no longer shifts for those fonts. A family name that is not a plain CSS identifier (`3270`) is quoted, and quotes in a name are escaped.

  `Trebuchet MS` works as a system fallback on Linux. Its metrics were looked up under a name with the wrong case, so a build there skipped the fallback with a warning.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README starts with the create command and shows a server loader, a layout and how to turn on streaming.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Script>{code()}</Script>` runs the code. An inline script with a call or a signal in it got the source text of a function instead, so nothing ran and no error was reported. `src` is no longer required by the type, as an inline script has none.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/compiler@0.60.0
  - @pyreon/runtime-server@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/router@0.60.0
  - @pyreon/vite-plugin@0.60.0
  - @pyreon/server@0.60.0
  - @pyreon/head@0.60.0
  - @pyreon/i18n@0.60.0
  - @pyreon/validation@0.60.0
  - @pyreon/sized-map@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mode: 'auto'` infers a page's render mode from the page and every `_layout` above it. A page without a declared mode is `'ssr'` when it or a layout has `middleware` or a `guard`, unless the page exports `revalidate` (then `'isr'`, with middleware in front of the cache). `middleware` and `guard` come before `getStaticPaths`. A `loader` on a layout counts like one on the page: `'ssr'`, unless the page has `getStaticPaths` or `revalidate`. A page with only a `.server.ts` loader selects the server pipeline for the app.

  Declarations (`renderMode`, `routeRules`) still win. After prerendering, in every mode, the build prints one warning when it wrote pages that have middleware or a guard: on the page, on a layout, or app-wide in `src/entry-server.ts`. It names the pages, the files and what to change. Middleware runs per request, so it does not run when a prerendered page is served as a file, and a guard runs once, during the build. When the entry does not spell its middleware out, one line says that the build cannot tell. `cspMiddleware` in the server entry gets a line of its own: set the header for prerendered pages at your host or CDN.

  A route file with `export * from '…'` now gets a warning with the line to write when a `middleware`, `guard`, `loader` or other route export is behind it: zero reads route exports by name.

  The build-time `_pyreon-revalidate.json` takes a path's `revalidate` from the page the router serves it with, also when two dynamic patterns match the path.

  When a directory has two special files of one kind (`_layout.ts` and `_layout.tsx`, or `_404.tsx` and `_not-found.tsx`), a production build now prints which one it uses, as the dev server does.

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

- [#5564](https://github.com/pyreon/pyreon/pull/5564) [`2428ad6`](https://github.com/pyreon/pyreon/commit/2428ad62de20e2e24b4d43a1ea2da1fe05da51e0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An action with an input schema reads a posted form in one pass over its fields. The object the schema gets is the same as before: a name that is posted more than once becomes an array of its values.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page behind a route guard is rendered for every request. ISR does not store it, and no shared cache may keep its response.

  - It applies to a `guard` export on the page or on a layout above it, and to `beforeEnter` or `middleware` on a route record, in string and stream mode, with `mode: 'isr'`, a route's `renderMode` and `createISRHandler`.
  - A `Cache-Control: public`, `s-maxage` or CDN cache header that your middleware sets on such a page is replaced with `private`. Its generated Open Graph image is `private, no-store`.
  - For a guard that only picks a locale or redirects, move the check to the page's or layout's `middleware` export: it runs in front of the cache, and the page stays cached.
  - The dev server and the build name the `isr` routes that have a guard.
  - If you wrap `createHandler` in `createISRHandler` with a store that survives a deploy (Redis, files), clear the store once after upgrading. A guarded page saved earlier is otherwise served until its `revalidate` time is over, and with `revalidate: false` until you clear it. With `createServer` there is nothing to clear.
  - If a CDN holds copies of guarded pages, purge them once.
  - A per-visitor response that had no `Cache-Control` gets `private, no-cache`, like every other page.

- [#5370](https://github.com/pyreon/pyreon/pull/5370) [`3c7fdd9`](https://github.com/pyreon/pyreon/commit/3c7fdd945999556e2281f3f8b3e134b2c196c9fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An ISR purge also covers renders in progress. Once `revalidateNow(key)`, `revalidateAll()` or `revalidateTag(tag)` resolves, a render that started before the purge leaves nothing in the store, whether it was still running, reading its body, or writing to a remote store. The next request for the page is a cold render that does not wait for an earlier one.

  When the store cannot delete a page, a purge still tries all the others, 16 at a time, and then rejects: `revalidateNow(key)` when that page is still there, `revalidateTag(tag)` also for a page an earlier purge left behind. The handler remembers such a page (up to 10,000 of them; it logs an error once when it reaches that number), and every later purge of any kind on the same instance tries it again.

  Two limits: a store write that takes longer than `isr.revalidateTimeoutMs` is taken out when it lands, not before the purge resolves, and a custom store without `delete` keeps the pages it has until a revalidation replaces them (`revalidateNow` reports `dropped: false`).

  `revalidateTag` drops the stored pages and, at the same time, asks `tagsForRequest` about all renders in progress. A lookup that fails, or does not answer within `isr.revalidateTimeoutMs`, counts as tagged.

  A store that fails while saving a page costs the cache entry, not the request: the visitor gets the rendered page, and the failure is logged.

  `isr.revalidateTimeoutMs` now also bounds reading the body of a background render. A render that finishes after its timeout is not stored, so it cannot replace a newer page.

  The purge covers the instance the method is called on. Another instance that shares the store can still finish a render it started earlier.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `webVitalsEndpoint` stops reading a body once it passes 4 KiB and answers `413`. It uses the same reader as server actions, so the limit counts bytes and also holds for a body without a `Content-Length`. The answer no longer waits for the rest of the body to be given up.

  `cacheMiddleware` rules and `routeRules` are matched by one wildcard matcher that compares the pattern directly instead of building a regular expression, so matching a path takes time proportional to its length however many wildcards a pattern has. What a cache rule and a route rule match is unchanged.

  In the `revalidate` values a build records, a page with its own static route always has that route's value: `/` next to `[...rest].tsx` used to get the catch-all's. A parameter is a whole path segment, as in the router, so a route such as `[2fa].tsx` gets its value too.

  On the Node adapter, an answer sent before the request body has arrived (a refusal, a body over its limit) no longer blocks the connection. The rest of a body nobody reads is received and dropped, so the client gets the whole answer and its next request on that connection is answered. A client that goes on sending is cut off within about 3 seconds. A body the handler still reads after its answer, such as a `202` with the work in the background, is left to it, also when the connection ends with the answer; such work should start reading before the answer goes out, and has a second to do so unless the answer is an error (status 400 or higher).

  In `@pyreon/http`, `bearer()` and `forwardHeaders()` compare the resolved origin of the request with the resolved origin of the `baseUrl` (or of the inbound request). With a root `baseUrl` such as `/`, that is the page's own origin, in the browser and on the server. For a custom scheme (`app://local`, `capacitor://localhost`, `http+unix://…`) the scheme and host are compared.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server middleware answers with a `Response` and continues by returning nothing. To redirect, return `Response.redirect(new URL('/login', ctx.url), 302)`; to refuse, return `new Response('Forbidden', { status: 403 })`.

  - A `Response` of another class (undici's or node-fetch's) refuses the request with a 500, and a `[Pyreon]` log line names the middleware. `prerender()` stops with that message when its handler gets the `Request` it made.
  - `false`, a string and an object with its own `redirect` (a string or a `URL`) continue, and the server log says so once per middleware. **From 0.60 on they refuse the request.** Write `(ctx) => { if (isAdminPath(ctx)) return new Response(…) }` instead of `(ctx) => isAdminPath(ctx) && new Response(…)`, and `(ctx) => { ctx.locals.lang = … }` instead of `(ctx) => (ctx.locals.lang = …)`.
  - Any other value continues, with one development warning per middleware.

  The rule covers app-wide and route middleware, API route handlers, `compose`, `testMiddleware` and `onLimit` of `rateLimitMiddleware`.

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

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The URL guard decides on the string that is written. A URL attribute (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`, `xlink:href`) is converted to a string once, the guard decides on that string, and that string is written. `h()` and compiled templates in the browser, both server renderers, `@pyreon/head`, react-compat's resource hints, `<WebView>` when its `reloadKey` changes, and zero's `<Script>` all use the same function. A refused URL means no attribute, on the first render and on an update, in the browser as on the server. zero's `<Script>` reports a refused `src`, which includes every `data:` URL, through `onError` and loads nothing; inline code goes into its `children`. A `TrustedScriptURL` with an allowed text is written as the object it is.

  A URL constant in JSX is checked by the same guard in the browser as on the server, and a compile-time `vbscript:` URL is treated like `javascript:`.

  Event-handler attribute names are recognised in any case, so `ONLOAD` is treated like `onload`. Such a name is left out in the browser as it is on the server, with any value, and a function under it is not called (use `onClick`). A name that is not a handler, such as `once`, is still an ordinary attribute.

  A camelCase handler behind a getter (`get onClick()`) is attached as a listener and runs on the event. It is no longer called at mount.

  `protocol`, `host`, `hash` and the other parts of a link's URL are plain attributes on `<a>` and `<area>`, as the server writes them. `outerHTML` and `outerText` are not props: they replace the element itself, so no renderer writes them, from JSX or from a spread. In development the browser logs a warning that names the props for content.

  A sanitizer registered with `setSanitizer()` is used by the `innerHTML` prop in every browser.

  `@pyreon/head` writes the same attributes in the browser as on the server: `true` is an empty attribute, and `false`, `null`, `undefined` and a refused URL mean no attribute, also on a tag that already has it.

  `@pyreon/primitives` and `@pyreon/zero` need the exact `@pyreon/core` version they are released with, as `@pyreon/runtime-dom` does. Update the `@pyreon/*` packages together.

- [#5331](https://github.com/pyreon/pyreon/pull/5331) [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema v1 interfaces (`StandardSchemaV1`, and now also `StandardTypedV1`) are defined in `@pyreon/validation` instead of coming from the third-party `@standard-schema/spec` package. They are types only and structurally identical to the spec, so every schema library that implements Standard Schema (zod, valibot, arktype, Effect Schema, `@pyreon/validate`'s `s`) type-checks against them exactly as before; a type test locks them against the upstream package. `@pyreon/http`, `@pyreon/zero` and `@pyreon/zero-content` import the types from `@pyreon/validation` and no longer depend on `@standard-schema/spec`. `@pyreon/http` now lists `@pyreon/validation` as a regular dependency instead of an optional peer, because its published declarations name the type; its core still imports nothing from it at runtime.

- [#5569](https://github.com/pyreon/pyreon/pull/5569) [`87f6cab`](https://github.com/pyreon/pyreon/commit/87f6cab9e5aaebede4ee2870f4944e260f82a08e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createISRHandler` stores a page of a page handler only when that handler answered for the request, and said that the page is the same for every visitor. This holds for any function around the handler:

  - One that queues its requests, or hands on copies of them, is cached like the handler itself. So is one that renders by itself with `runWithRequestContext(fn, { request })`.
  - One that gives the handler a request of its own, or answers without the handler, is asked for every request: those answers are not stored. The console says so once in development. Hand on the `Request` the function gets.
  - Two more combinations are not stored: `keepCacheFront` around a function that hands on a copy of the request, and a function without `keepCacheFront` around a server whose middleware calls that server again in the same process. Hand on the same `Request` with `keepCacheFront`.
  - A page that such a function returns compressed is handed on as it is and not stored. Compress in the handler's middleware, which runs in front of the cache, or in front of `createISRHandler`.

  A page is stored only when it was rendered to its end. One with a `<Suspense>` part that was not ready within `suspenseTimeoutMs` is not stored and leaves as `no-store`. A render for the cache goes on when the visitor who asked first leaves: those who wait get the page, and it is stored. `prerender()` reports a page with a part that timed out as an error, with its path, and does not write it.

  A background render that is answered with a redirect or an error keeps the stored page. An answer without a body (`204`, `304`) keeps its status. A function without a page handler, a feed for example, decides itself what is stored, as before.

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

- [#5409](https://github.com/pyreon/pyreon/pull/5409) [`d780aa7`](https://github.com/pyreon/pyreon/commit/d780aa7a9b84ef3a7e20ef4b1fdd31d7489b7eb0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A redirect after a form post is a 303, so the browser opens the new page with a GET.

  A redirect while the page renders again after a form post is a 303, whatever status it names and wherever it goes. This holds for every redirect the framework makes in answer to a post: an action's `redirect()` (as before), a `redirect()` a loader, a guard or a component makes while the page renders again with the action's result, `requireUser({ redirectTo })`, and the preview handler. The status the redirect asks for (`307` by default) still answers a `GET` or `HEAD`. A redirect your middleware or API route builds itself as a `Response` keeps its status.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On the Node adapter, `request.signal` reaches a handler that only waits for it.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `node`, `bun` and `deno` runners share one static-file resolver, and every request gets an answer.

  - A static path is decoded once and must name a public file inside the client folder. File names that need encoding (`/my%20file.pdf`) are served by all three runners, and the Deno runner now honours `base`. A symlink is served only when it leads to a public file inside the client folder; copy a file that lives elsewhere into `public/`.
  - All three serve files without an extension (`/.well-known/apple-app-site-association`, `/CNAME`), answer `HEAD` for a file, match file types without regard to case (`/logo.PNG`), and revalidate `sw.js` and `*.webmanifest`. A path that names no file goes to the app, also one with a slash at the end or a malformed escape. The build's records (`_pyreon-*.json`) and platform configuration (`_headers`, `_redirects`, `_routes.json`, `_worker.js`) in the client folder are not served.
  - The Deno runner needs to read the client folder only: `deno run --allow-net --allow-env --allow-read=dist/client dist/main.js`.
  - A `TRACE` request is answered with 501, and a response that Node or Deno cannot write with 500. The runners and the dev server keep serving after either.
  - `safeRedirectLocation` returns a value that is always a valid `Location` header: characters a header cannot carry are percent-encoded, so the redirect names the same URL. The preview endpoint, form posts and the dev server use it too.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A build and a server start check the functions in `zero({ … })`. `vite.config.ts` is not part of the server, so a function there does not run: `middleware`, `isr.cacheKey`, `isr.responseFilter`, `isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` belong in `createServer` in `src/entry-server.ts`:

  ```ts
  // src/entry-server.ts
  import { createServer } from '@pyreon/zero/server'
  import { apiRoutes } from 'virtual:zero/api-routes'
  import { routeMiddleware } from 'virtual:zero/route-middleware'
  import { routes } from 'virtual:zero/routes'

  export default createServer({
    routes,
    routeMiddleware,
    apiRoutes,
    config: {
      middleware: [auth], // from zero({ middleware })
      isr: { revalidate: 60, cacheKey }, // from zero({ isr })
    },
  })
  ```

  - When the entry does not pass a `middleware`, `isr.cacheKey` or `isr.responseFilter` that `zero({ … })` has, the build stops and prints the lines to add. When the build cannot tell from the entry's source, the built server compares again and does not start without it.
  - The other three options give a warning, at build and at start. They become errors in 0.60.
  - A `middleware` list of only `loggerMiddleware()`, `corsMiddleware()`, `compressionMiddleware()` or `varyEncoding()` gives a warning instead, because the app is no less protected without them.
  - An entry with its own `createServer({ middleware })` gives a warning: check that your function is in it, then remove it from `zero({ … })`. `securityHeaders()` in the entry does not count for a function of your own.
  - `middleware` with `mode: 'ssg'` or `'spa'` gives a build warning, because static files are served without it.
  - `zero dev` prints the same when it starts, as a warning.

  The server entry can be `src/entry-server.ts`, `.tsx` or `.js`, in `zero dev` and in the build alike. The build ignored a `.tsx` or `.js` entry until now. It uses one that has a default export and imports from `@pyreon/zero` or `@pyreon/server`; for any other file it warns and generates the entry. A file that imports `createServer` and has a syntax error stops the build with that error. `.ts` comes before the others, with a warning that becomes an error in 0.60, and an SSR or ISR app with a `.tsx` and a `.js` entry does not build.

  `zero dev` now also runs the middleware an entry passes as `createServer({ config: { middleware } })`, as production does.

- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d), [`87f6cab`](https://github.com/pyreon/pyreon/commit/87f6cab9e5aaebede4ee2870f4944e260f82a08e), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/runtime-server@0.59.1
  - @pyreon/core@0.59.1
  - @pyreon/compiler@0.59.1
  - @pyreon/head@0.59.1
  - @pyreon/server@0.59.1
  - @pyreon/router@0.59.1
  - @pyreon/validation@0.59.1
  - @pyreon/vite-plugin@0.59.1
  - @pyreon/i18n@0.59.1
  - @pyreon/sized-map@0.59.1

## 0.59.0

### Minor Changes

- [#5219](https://github.com/pyreon/pyreon/pull/5219) [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request, not only on rendered pages and zero's own endpoints ([#5179](https://github.com/pyreon/pyreon/issues/5179)). An API route's own `Response` (its 2xx, 4xx, a redirect, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler) carries them, in `zero dev` and in production on every adapter, so a cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself, and `Vary` is merged. An answer's own `Response` object is never edited: the headers go on a copy, so a module-level `Response` an API route returns to every visitor never keeps one visitor's origin or rate-limit count. A protocol switch (`101`, a WebSocket answer) and `Response.error()` pass through untouched, and an answer that grants shared caching itself (`public`, `s-maxage`, a CDN header) gets no rate-limit headers. An answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin` whether that origin is allowed or not.

  `securityHeaders` now puts `X-Frame-Options: DENY` (and its other headers) on API route answers too. A route that must be framed, or that wants another value, sets the header on its own `Response`: the answer's own value wins.

  Breaking: `corsMiddleware({ credentials: true })` with `origin: '*'` (the default) now throws a `[Pyreon]` configuration error when the middleware is created. Pass the allowed origins as a list or a predicate. Before, it sent a literal `*` with credentials, which browsers refuse, so such an app's credentialed cross-origin requests already failed.

  On Bun, a copied answer keeps the implicit type of a string or untyped `Blob` body ([#5229](https://github.com/pyreon/pyreon/issues/5229)): a response without a `Content-Type` header is copied with `clone()`, so it no longer goes out as `application/octet-stream` (this also fixes the copy that adds the request's cookies).

  `Response.error()` returned by middleware or an API route no longer fails when the request's cookies are added to it (`@pyreon/server`): it passes through untouched, like a protocol switch.

  Upgrade: manual — an app that passes `corsMiddleware({ credentials: true })` without `origin` (or with `origin: "*"`) passes the origins it allows, as a list or a predicate.

### Patch Changes

- [#5237](https://github.com/pyreon/pyreon/pull/5237) [`1f2f768`](https://github.com/pyreon/pyreon/commit/1f2f768c5f99faaa7a4a9af4be169da23d262337) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero dev` runs the request pipeline and the page render as one request, as production does ([#5135](https://github.com/pyreon/pyreon/issues/5135)). The pipeline's handler scope stays open across the dev page render (and the dev 404 page) and the page response leaves through it, so an error handler a middleware registered with `registerErrorHandler` hears the page render's errors in dev too, and a per-visitor mark the render sets makes the dev page response private. A request nothing in dev renders releases the scope when its response closes.

- [#5205](https://github.com/pyreon/pyreon/pull/5205) [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ErrorBoundary>` now works while the server renders ([#5185](https://github.com/pyreon/pyreon/issues/5185)). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

  Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 ([#5210](https://github.com/pyreon/pyreon/issues/5210)), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

  A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

  Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

  Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

  A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

  Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641), [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b), [`6a61631`](https://github.com/pyreon/pyreon/commit/6a6163147eac7f8fc49b4896a56c87cd623bd82f), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858), [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2), [`9eac264`](https://github.com/pyreon/pyreon/commit/9eac264d0a7d99e59089807631397b978725f878), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`3b0279b`](https://github.com/pyreon/pyreon/commit/3b0279be818871f292ca144104852f076e3c456f), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/compiler@0.59.0
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/server@0.59.0
  - @pyreon/runtime-server@0.59.0
  - @pyreon/router@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/head@0.59.0
  - @pyreon/i18n@0.59.0
  - @pyreon/vite-plugin@0.59.0
  - @pyreon/sized-map@0.59.0

## 0.58.0

### Minor Changes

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

### Patch Changes

- [#5131](https://github.com/pyreon/pyreon/pull/5131) [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - API reference only: the core manifest documents the `@pyreon/core/plain` markers (`state`, `state.raw`, `state.from`, `derived`, `derived.from`, `signalOf`) with signatures, examples and the usual mistakes, so MCP `get_api({ package: 'core/plain', symbol: 'state' })` answers. The zero manifest's theme entry also names `themeScript`, `themeScriptCspHash` and `setSSRThemeDefault`, so `get_api` finds them. `@pyreon/mcp` ships the regenerated API reference with these entries.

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

- [#5143](https://github.com/pyreon/pyreon/pull/5143) [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router data path fixes.

  - A client navigation's data request sends the page's query as written (`?tag=a&tag=b`, `?flag`), and the same for `from`; zero's data endpoint gives the server loader a `request` with the page's URL and the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load ([#5095](https://github.com/pyreon/pyreon/issues/5095)).
  - A guard or route middleware whose lazy chunk is stale after a deploy loads the target as a document (the first navigation reloads once), like a stale `validateSearch` chunk, and so does a lazy loader whose chunk is stale (a `revalidate()` reports it and keeps the data); any other client guard throw is reported through `onError` and still cancels the navigation. Server behaviour is unchanged ([#5103](https://github.com/pyreon/pyreon/issues/5103)).
  - zero's data endpoint parses the target once, as the page URL, and every reader gets that URL: the route-middleware gate, the router's guards, `useRoute`, the loader context, the server loader's `request` and `currentRequest()` (the endpoint runs the loaders in the page request's scope). Only the `fetch` headers differ from a full page load: `Accept`, `Sec-Fetch-*`, `Referer`. A target (or `from`) holding a raw control character or a trailing space, which URL parsing drops, is refused with a 400: the guard could otherwise approve `role=adm\nin` while the loader read `role=admin`.
  - A navigation the framework starts and nobody awaits (`RouterLink`, zero's `<Link>`, a locale switch, `<Form>`'s redirect and revalidate) that fails is reported once through `onError` (or the console), never an unhandled rejection.
  - A `revalidate()` the server refuses no longer keeps the old data on screen: a guard denial (403/404), a guard or middleware failure, a middleware's `{ document: true }` envelope (401/403), or an HTML page instead of data (a sign-in page, a redirected fetch) reloads the page once per URL per minute, never over a navigation in flight; otherwise the route shows its error state until data comes back or a navigation commits. A server failure (the loader failed, which the endpoint now marks with `failed: "loader"`; any other 5xx that names no failed step, such as a proxy's 5xx page or a gateway's JSON error; the network) keeps the data, reports through `onError` and rejects `revalidate()` ([#5130](https://github.com/pyreon/pyreon/issues/5130)).
  - A guard or route middleware that throws on the first client navigation is reported once and shows the route's error state instead of a blank page; on later navigations a route middleware throw is reported and cancels, like a guard's.
  - `pyreon doctor diagnose` explains the new messages.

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

- [#5140](https://github.com/pyreon/pyreon/pull/5140) [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Navigation safety: guard push loops on the server stop at the redirect cap, the initial gate opens with the path, and `loading()` always returns to false.

  - **On the server, guards that navigate each other no longer loop forever ([#5112](https://github.com/pyreon/pyreon/issues/5112)).** During a server request a navigation started while another one runs (a `router.push()` / `router.replace()` from its guard, route middleware, route `redirect` function, loader or `afterEach`) belongs to that navigation's redirect chain, so it meets the existing cap of 10 redirects. Before, each push started a fresh count: two guards that push each other (or a guard that pushes its own route) looped in microtasks, pegged a core and starved every timer of the process. Past the cap the request fails (`preloadRoute` / `renderPage` reject, so the host answers 500 with `no-store`; `runServerLoaders` answers `guardError`). The navigations a guard starts now run inside the request: the answer (a redirect to where the chain ended) waits for them, and nothing keeps running after it.
  - **What is capped on the client is unchanged: returned redirects only.** A chain of more than 10 redirects that guards, middleware, loaders or route `redirect` functions RETURN is cancelled, and is now also reported (`onError` receives an `Error`, "more than 10 redirects in one chain"; before it only logged in dev). A navigation the client starts with `push()` / `replace()` always starts its own count, as before: app code legitimately navigates from navigations (an `afterEach` that normalises the URL, a run of `replace()` calls), and no timing rule tells those from a loop. Guards that `push()` each other on the client still loop, as before ([#5146](https://github.com/pyreon/pyreon/issues/5146)); return the path instead.
  - **A guarded layout never renders before its guard's redirect ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** On an SPA cold start the commit opened the initial gate before it moved the path, so for one render `<RouterView>` mounted the refused route's components. The gate, the initial error state, the tab stacks, the not-found state and the path now change in one batch.
  - **`currentRoute()` never exposes a refused or not yet approved initial route ([#5108](https://github.com/pyreon/pyreon/issues/5108)).** While the initial gate is set, `currentRoute()` / `useRoute()` carry the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) no longer shows a denied route's title over a blank view. For a route with guards, middleware, a `redirect` or a lazy `validateSearch` the gate is set from `createRouter`; guards added later with `router.beforeEach()` set it when the initial navigation starts.
  - **`loading()` / `useTransition()` return to false after every navigation ([#5104](https://github.com/pyreon/pyreon/issues/5104), [#5109](https://github.com/pyreon/pyreon/issues/5109)).** A throw from a route `redirect` function, a blocker, route middleware or the commit no longer leaves the count up, and a lazy route component loading in `<RouterView>` no longer counts as a navigation (it left `loading()` true for the page's life).

  Upgrade: code reading `useRoute()().meta` or `matched` outside `<RouterView>` before the initial navigation is approved now sees an empty `meta` and no records until it is. A guard that navigates should return the path instead of calling `push()`.

  `pyreon doctor diagnose` explains the redirect-cap message.

  Dev SSR (`renderPage({ bailOnUnmatched })`) and zero's dev error overlay read the route at the path, so a guard-denied page is not answered as unmatched.

- [#5175](https://github.com/pyreon/pyreon/pull/5175) [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server loader on a client navigation finds the visitor's session and preview mode again ([#5173](https://github.com/pyreon/pyreon/issues/5173)). Since the data endpoint gave loaders a `request` for the page URL, `getSession({ request })` threw and `isPreview({ request })` (and `getCollection` drafts) was always false on `/_pyreon/data`, while the same page loaded in full worked. The Requests the framework builds for a visitor (the data endpoint's page request, a form action's re-render, the dev server's page render) are now linked to the visitor's own request, and the session and preview lookups follow that link. A forged or expired preview cookie still gives no drafts.

  Cookies set while answering a data request now reach the visitor: the data endpoint's answer carries the headers the middleware set for the request, so a session the middleware rotated or a loader wrote is saved. Every data answer (a loader's data, a gate's envelope, an error) is `Cache-Control: private, no-store` and drops whatever describes another body or grants a shared cache permission: `CDN-Cache-Control`, `Surrogate-Control` and the other targeted CDN headers, `ETag`, `Last-Modified`, `Expires`, `Location`, `Content-Length`, `Content-Encoding`. An action request's gate envelope (the direct call, `useSubmission`, `<Form>`) drops the same headers.

  The Request a loader gets on a data request (and on a form action's re-render) carries what the runtime attached to the visitor's: the socket address (`remoteAddress(request)`, node, bun and dev) and Cloudflare's `request.cf`. They were `undefined` on a client navigation. `Accept`, `Sec-Fetch-*` and `Referer` stay the fetch's own. A form action's re-render sends the session a loader wrote while the page rendered, and in dev a page load sends cookies its loader set.

- Updated dependencies [[`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`62f64e4`](https://github.com/pyreon/pyreon/commit/62f64e450fa0e9814085491489228a52b118cc2d), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`90c6e5d`](https://github.com/pyreon/pyreon/commit/90c6e5d23345d82c9b8283517b04a4290c9c18f3), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`ac03b8a`](https://github.com/pyreon/pyreon/commit/ac03b8ad555e22c2553ef1c5fe5ad54684baaea9), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a), [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c)]:
  - @pyreon/compiler@0.58.0
  - @pyreon/head@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/server@0.58.0
  - @pyreon/vite-plugin@0.58.0
  - @pyreon/router@0.58.0
  - @pyreon/runtime-server@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0
  - @pyreon/sized-map@0.58.0
  - @pyreon/i18n@0.58.0

## 0.57.0

### Minor Changes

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

- [#5092](https://github.com/pyreon/pyreon/pull/5092) [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A gate on a client navigation redirects the client, and `export const validateSearch` reaches the route record ([#5084](https://github.com/pyreon/pyreon/issues/5084), [#5085](https://github.com/pyreon/pyreon/issues/5085)).

  **Fixed ([#5084](https://github.com/pyreon/pyreon/issues/5084)).** Every client navigation to a route with a server loader fetches `/_pyreon/data?path=<page>`, and the page's middleware runs on it first. A gate's `302` (`requireUser({ redirectTo })` on a `_layout`, or any app middleware redirect) was followed by `fetch` to the login page's HTML and the navigation failed with `Unexpected token '<'`; `requireUser`'s `next=` named the internal endpoint (`/login?next=/_pyreon/data?path=%2Fdash`); a `401`/`403` showed "data endpoint returned HTTP 401" in the route error boundary. Now, on a data request:

  - app-wide and route middleware see the PAGE's URL in `ctx.url` / `ctx.path` (the base plus the normalised target), as on a full page load of that page. `next=`, locale and trailing-slash redirects and path-scoped rules (`if (ctx.url.pathname.startsWith('/admin'))`, which never ran for `/admin`'s data before) behave the same on client navigations. New in `@pyreon/zero/server`: `dataRequestOf(ctx)` returns `{ endpointUrl, page }` for a data request (else `null`) and `requestUrl(ctx)` is the URL the request was sent to;
  - the built-in middleware that match by path use them: `rateLimitMiddleware` applies an `include` / `exclude` rule matching either the page or the endpoint path (`include: ['/_pyreon/*']` keeps limiting data requests), `loggerMiddleware` logs the endpoint URL, and the SEO, preview and web-vitals endpoints answer only their own URL;
  - a middleware redirect becomes `{ redirect: { to, status } }` (HTTP 200): a client navigation for a target on this origin under `base`, a document load for any other. A target or query parameter naming the data endpoint is rewritten to the page (the rest of the query keeps its encoding); a non-`http(s)` target is not followed;
  - any other middleware answer becomes `{ document: true }` with its 4xx/5xx status kept: the client loads the page as a document and shows the same answer a full page load gets (never the page already on screen, compared in one canonical form; and a fresh document's cold-start chain never loads a URL this tab loaded that way in the last 30 seconds);
  - the envelope is `Cache-Control: private, no-store` and keeps the middleware's other headers (`Set-Cookie`);
  - the data endpoint answers `HEAD` like `GET` without a body (it answered 405).

  A page's `guard` refusing a data request is distinct: it answers `403 { "error": "navigation denied" }` (or `404` for a guard's `notFound()`) with no `document` field, and the client router cancels the navigation; a middleware's own refusal page carries `{ document: true }` and loads as a document. The route's lazy `validateSearch` loads before any guard, on the page and on the data endpoint, so the guard sees the validated search (a server loader reads the raw `query`; `LoaderContext` has no `search`); if its chunk fails on the server, the page answers 500 and the data endpoint `500 { "error": "route preparation failed" }` (`no-store`, logged, reported to `onError`), with no guard and no loader run. A full page load still gets the middleware's own `302` / `401`. There are no `unauthorized()` / `forbidden()` loader helpers: refusing middleware is enough to make client and full-page navigation agree.

  **Fixed ([#5085](https://github.com/pyreon/pyreon/issues/5085)).** `export const validateSearch` in a page or `_layout` file was advertised but never collected, so `useValidatedSearch()` was always `{}` in a file-routed app. It now lands on the record (a layout's applies to its pages). Generated client records with a server loader carry the router's `serverData()` client, so a zero app without server loaders does not bundle it. A lazy page's validator stays in the page's own chunk: the record carries `lazyValidateSearch(() => import(page).then((m) => m.validateSearch))`, which the router loads during the navigation and before an SSR, SSG or hydration render, so the app entry gains only that resolver, the page module runs once as written, and a validator that depends on its module's top-level code gives the same answer on the server and the client. `validateSearch` given only inside the default export (`export default definePage({ validateSearch })`) is reported by the route scan with the named export to write.

  **Behaviour change and what to do instead:**

  - App middleware that relied on seeing `/_pyreon/data` in `ctx.url` (to skip or target data requests) now sees the page: use `dataRequestOf(ctx)` or `requestUrl(ctx)`.
  - A test or client that expected a raw `302` from `/_pyreon/data` now gets the JSON envelope; a refusing gate's status is unchanged.

  Upgrade: manual — app middleware that matched data requests by the `/_pyreon/data` path uses `dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server`; a route that gives `validateSearch` only inside its default export exports it by name.

  **New.** `createApp`, `startClient` and `startClientLazy` take `onError`, forwarded to `createRouter({ onError })`: a loader that throws, a route whose code did not load, a Back/Forward step that threw. Without one, zero wires a default that logs every one of them as `[Pyreon] Navigation to "<path>" failed:` with the error, through `console.error`, in development and production alike. Pass your own to send them to an error tracker. `startClientLazy` also forwards `trailingSlash`, which it dropped. A deep link whose route code fails to load on zero's SPA cold start, or on a page with server markup but no loader data, shows the route's error state and is reported once; a stale chunk there reloads the page once.

- [#5094](https://github.com/pyreon/pyreon/pull/5094) [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ISR pages are cached again in scaffolded apps: a page's `Cache-Control` now comes from its render mode ([#5083](https://github.com/pyreon/pyreon/issues/5083)).

  Behaviour changes:

  - Every page `createServer` answers now leaves as `private, no-cache` (it had no `Cache-Control`). The in-process ISR cache still stores and serves ISR pages: the label is applied on the way out, after the store decision. A `Cache-Control` the page or middleware sets wins. Non-HTML answers (feeds, streams, JSON, redirects) are left as they are.
  - New opt-in `isr.sharedCache: { staleWhileRevalidate?: number }` lets a CDN keep ISR pages: `public, max-age=0, s-maxage=<time left of the window>` only for a page the cache served fresh or stored, under a URL-derived key, for a request without Cookie/Authorization, for which no route middleware ran, not per-visitor, with no Set-Cookie / Vary on Cookie|Authorization|* and no app cache header. A CDN copy is served without running middleware: zero warns at build and at server start when `sharedCache` meets app-wide middleware it cannot see into. `revalidateTag` / `revalidateNow` do not reach a CDN.
  - A `Cache-Control: public` set by MIDDLEWARE no longer lets the in-process cache store a credentialed visitor's page under the default key (only a `public` the page sets does); before, it stored one visitor's page for everyone.
  - `revalidate` has ONE meaning at both levels (`isr.revalidate` for the app, `export const revalidate` for a route, which now sets that route's runtime window): `N` seconds, `0` = never cached (rendered every request; the app-wide `0` used to mean "cached, always stale"), `false` = cached until explicitly revalidated (now also allowed app-wide). A route's value is read from the AST by one reader shared with the lint rule (`86_400`, `3_600 as const`, `0x3c` and `const revalidate = 60; export { revalidate }` all work); anything else (`export let`, a re-export, a reference, a string, a negative number) is a `[Pyreon]` build error naming the route and saying what to write. It applies in every topology, including `createISRHandler(createServer(...))`. An `isr` block without `revalidate` gets the default 60 s. The manifest leaves `0` out.
  - Invalid ISR config (`sharedCache: null` or not an object, a negative, NaN or infinite `revalidate` / `staleWhileRevalidate`) is a `[Pyreon]` error at startup instead of misbehaving per request (and in `zero()` before the config is serialised, so the message names what you wrote). A report-only CSP nonce keeps a page out of the ISR cache like an enforcing one.
  - The `sharedCache` + app-wide middleware warning also fires for a `createISRHandler(createServer(...), { sharedCache })`, and never for zero's header-only `securityHeaders()` / `varyEncoding()` (branded `HeaderOnlyMiddleware`).

  `cacheMiddleware` (`@pyreon/zero/cache`) no longer sets page or asset headers: its default stamped every page `no-cache`, which the ISR cache refuses, so every app scaffolded with `create-zero --mode isr` (and every ISR route of a scaffolded SSR app) answered `x-isr-cache: BYPASS`. Its immutable-asset branch matched `name.<hex>.js`, a file name Vite never emits, and could not run anyway because the deploy adapters serve assets before the server entry. It now applies only the explicit per-path `rules` you pass; the `pages`, `immutable`, `static` and `staleWhileRevalidate` options are removed (passing one warns and is ignored). The create-zero template and the example apps drop `cacheMiddleware(...)` from `src/entry-server.ts`.

  Upgrade: manual — remove `cacheMiddleware({ staleWhileRevalidate: 120 })` (or any `pages` / `immutable` / `static` / `staleWhileRevalidate` option) from `src/entry-server.ts`; keep only `rules` overrides. Pages are now `private, no-cache` by default: to let a CDN keep ISR pages add `isr: { sharedCache: {} }` after checking your app-wide middleware (see the ISR docs). `revalidate: 0` (app-wide or a route's) now means "never cached": an app that set `isr.revalidate: 0` to always serve stale and regenerate in the background must use a small positive value (e.g. `1`). A computed route `revalidate` is now a build error: inline the number.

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

### Patch Changes

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends ([#5070](https://github.com/pyreon/pyreon/issues/5070)). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

  The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

  A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

  The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.

- [#5129](https://github.com/pyreon/pyreon/pull/5129) [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The theme and the i18n fallback locale are per request on the server ([#5069](https://github.com/pyreon/pyreon/issues/5069)). `theme`, `setTheme`, `setSSRThemeDefault`, `localeSignal` and `setLocale` were module-level values, so a server-side write during one request (a layout calling `setTheme` from a theme cookie, `setSSRThemeDefault` from a header, `setLocale` on the server) was rendered for whichever request read them next: concurrent visitors could get each other's theme or locale. Now a write during a server request affects that request only, and a default set outside any request (at startup) is every request's default and is never overwritten by a request. The browser behaviour is unchanged.

  ISR also reads a request's per-visitor mark again after a streamed page's body has been rendered, so a streamed page that read the visitor's request (a cookie through `useCookie`, `currentRequest()`) late in the render is never stored and served to another visitor.

- Updated dependencies [[`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc), [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5)]:
  - @pyreon/compiler@0.57.0
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/router@0.57.0
  - @pyreon/runtime-server@0.57.0
  - @pyreon/server@0.57.0
  - @pyreon/i18n@0.57.0
  - @pyreon/vite-plugin@0.57.0
  - @pyreon/head@0.57.0
  - @pyreon/sized-map@0.57.0

## 0.56.0

### Minor Changes

- [#5001](https://github.com/pyreon/pyreon/pull/5001) [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app can now start in the user's language on the web, iOS and Android. `preferredLocales()` returns the user's preferred locales, most preferred first, as normalized BCP 47 tags (web `navigator.languages`, also in a Web Worker; iOS `Locale.preferredLanguages`; Android `LocaleList.getDefault()`; a per-app language comes first on both mobile platforms). `matchLocale(requested, supported, defaultLocale)` picks the best supported locale by the Unicode CLDR data behind ICU's `LocaleMatcher`: the user's order first, then for each preference the exact tag, the same region (written or likely: a bare `en` is `en-US`, `pt` is `pt-BR`), a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`, `zh-MO` → `zh-HK`), the region-less language, a sibling under the same parent (`en-GB` for `en-AU`), the likely region, then any other. Likely scripts are compared (`zh-TW` is Traditional, `sr` is Cyrillic), another script of the same language only when no preference matches in its own, CLDR language aliases apply (`iw`/`he`, `in`/`id`, `tl`/`fil`, `mo`/`ro`, `sh`/`sr-Latn`, `cmn`/`zh`) and `nb`/`no` match each other. An exact match of the raw strings (ASCII case-insensitive) comes first, so a supported identifier that is no BCP 47 tag still matches itself. Both are exported from `@pyreon/i18n` and `@pyreon/i18n/core`, and both tree-shake away from an app that does not call them.

  ```ts
  const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
  ```

  On iOS and Android both functions lower to the new co-located `PyreonLocales` runtime (`PyreonLocales.preferred()` and `PyreonLocales.match(requested, supported, default)`, Swift `[String]` / Kotlin `List<String>` in, `String` out), whose CLDR tables are generated from the TypeScript source and which runs the same case table as the web; a call anywhere in a component, handler or helper lowers, and `createI18n({ locale: matchLocale(…) })` seeds `PyreonI18n` with the device's match. Natively `matchLocale` returns a String, exactly as on the web, so its result renders, interpolates and concatenates as the locale string (`pt-BR`). A string-union `supported` list or default (`type Lang = 'en' | 'pt-BR'`, `const LANGS: Lang[]`), which is an enum natively, is passed as the union's member strings: written as literals when they are known at compile time, otherwise read off the enum at run time as its `rawValue` on both targets (never Kotlin's `.name`, which is not the string for a renamed entry such as `'pt-br.v2'`); a literal argument inside `lang.set(…)` on a union-typed signal stays a string. Writing the result into a signal typed as a string union (`signal<Lang>`, then `lang.set(matchLocale(…))`, or as its seed) works: the native compiler converts the String into the enum by its raw value there, as at every union-typed position (a String that is no member gives the union's first member natively, while the web keeps it). For compiler plugins, `@pyreon/native-compiler`'s `EmitContext` gains `asString(e)`: an expression for a native `String` / `[String]` parameter, with a string-union value read as its member strings. Every `matchLocale` argument there must be readable at compile time (a literal, or a `const` holding one; the requested list may be `preferredLocales()`), because iOS seeds the container in a stored-property initializer that cannot see the component; a prop, a signal or a call is named in a warning and not lowered on either target. It is a snapshot read at start, not a signal. On the server `preferredLocales()` returns `[]` and warns once in development; carry an SSR locale in the URL with `@pyreon/zero`'s `i18nRouting`. A literal `locale` emits byte-identically. The native compiler's reserved Swift names gain `PyreonLocales` and `PyreonLocaleTag`, so an app type with either name is emitted with a trailing `_` on iOS, as for every runtime type.

  `@pyreon/zero` (minor: the locale a server detects can change for an existing app): `detectLocaleFromHeader`, which `i18nRouting` uses to pick the locale from `Accept-Language`, now delegates the choice to `@pyreon/i18n`'s `matchLocale`, so the server and the device agree. It used to match the exact tag, then the first configured locale with the same base language, ignoring scripts and regions. What changes for an existing app: a `zh-TW` or `zh-HK` reader now gets `zh-Hant` instead of the first `zh-*` configured (often `zh-Hans`); `es-MX` gets `es-419` over `es-ES`, `pt-AO` gets `pt-PT` over `pt-BR`, `en-AU` gets `en-GB` over `en-US`, `en-US` gets `en` over `en-GB`; `nb` gets `no`; a reader whose first language exists only in another script falls to a later language in their own script (`zh-TW,en;q=0.5` against `['en', 'zh-Hans']` now gets `en`); and an entry with `q=0` (not acceptable) is no longer chosen. Where several regions of one language are configured and the reader names only the language, the CLDR likely region wins instead of the first one listed: `es` gets `es-ES` over `es-MX`, `ar` gets `ar-EG` over `ar-SA`, `pt` gets `pt-BR` over `pt-PT`, `en` gets `en-US` over `en-GB` (the same for `es-ES-valencia` against `['es-MX', 'es-ES']`). The header is read more fully: `en_US` reads as `en-US` and a configured `de_DE` as `de-DE` (before, an underscore spelling never matched by language), `cmn` reads as `zh`, extensions and private use (`en-US-u-ca-gregory`, `en-x-private`) are ignored, `Q=` and spaces around `;` (`de; q=0.5`) are read as the weight, and an unreadable weight (`q=abc`, `q=`) drops the entry instead of counting as 1; an `x-…` header entry no longer matches a different configured `x-…` locale by its `x` prefix. A header entry that matches a configured locale exactly (ASCII case-insensitive) detects what it did before, also for a configured identifier that is no BCP 47 tag (`x-pirate`, `pt-br.v2`); such an identifier takes no part in fallback matching. A malformed entry with an empty subtag (`en-`, `en--US`) still reads as its language. `@pyreon/zero` now depends on `@pyreon/i18n`.

  Upgrade: manual — no code change is needed; an app that configures several variants of one language (zh-Hans and zh-Hant, es-ES and es-419, en-US and en-GB, nb and no) should check which locale its Accept-Language visitors are now detected in.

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

- [#4996](https://github.com/pyreon/pyreon/pull/4996) [`a07bbf3`](https://github.com/pyreon/pyreon/commit/a07bbf3c8de3d6a34413582274e905dfa6e87edf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `fontPlugin` (`zero({ font: { google } })`) no longer falls back to the Google Fonts CDN by default when a production build cannot download the fonts ([#4993](https://github.com/pyreon/pyreon/issues/4993)). `font.onFetchError` now defaults to `'error'`. A build that cannot self-host fails with a `[Pyreon]` error that names the fixes: build again with network access, vendor the font files (`.woff2` in `public/fonts/`, declared as `font: { local: [...] }`, or `?font` imports), or opt in to the CDN. Until now the build passed with a warning and its HTML linked `fonts.googleapis.com`. That sent every visitor's IP address to Google, which a 2022 German court ruling held to breach the GDPR without consent. It was also blocked by any CSP that does not list Google's hosts, and the font swap shifted layout.

  The download is sturdier and stricter:

  - It makes up to 4 attempts (3 retries), waiting 1 s, 3 s and 9 s between them, inside the 60 s deadline.
  - A 200 that is not a usable stylesheet counts as a failure and is never cached: an empty body, a proxy's HTML block page, or CSS with no `@font-face` or font file. A poisoned cache entry from an earlier build is dropped. Before, an empty 200 linked the Google CDN even under `'error'`.
  - Google URLs reach the HTML only by choice: in dev, with `selfHost: false`, or through the explicit fallback.
  - The download cache defaults to `node_modules/.cache/zero-fonts`, which a fresh install, a new CI runner or a new Docker layer does not keep. `PYREON_FONT_CACHE_DIR` moves it to a directory CI can cache or an image can carry.
  - `PYREON_FONT_FETCH_ERROR=fallback|error` sets `onFetchError` from the environment, for CI or air-gapped builders. An explicit option wins over it.

  **Breaking for builds that relied on the fallback**: offline, air-gapped or flaky build machines now fail instead of shipping CDN fonts.

  Upgrade: manual — to keep the old behaviour set `font: { onFetchError: 'fallback' }` (or PYREON_FONT_FETCH_ERROR=fallback in the build environment), or `selfHost: false` to always link the CDN; in CI, cache a directory and point PYREON_FONT_CACHE_DIR at it so a provider blip does not fail the build.

  `zero dev` is unchanged: it never downloads and links the Google CDN. A self-hosted build's HTML has no stylesheet, preconnect or dns-prefetch to a Google host. New `create-zero` apps keep their Google fonts. Their config now says that the production build downloads the fonts once and what to do offline.

- [#5033](https://github.com/pyreon/pyreon/pull/5033) [`165cb54`](https://github.com/pyreon/pyreon/commit/165cb54163f390babcadbd89d221f77f1003827f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loggerMiddleware` now logs each request once its final response exists, so it reports the real status and duration ([#4997](https://github.com/pyreon/pyreon/issues/4997)). It used to log from a microtask scheduled when the middleware ran, before any response existed: the status was never known and the duration was about 0 ms.

  It logs from a response hook, and every entry that answers a request now runs those hooks on its final response: `createServer` (after ISR and the other response hooks), `zero dev` (every response its request pipeline answers, and, observed when the response closes, the pages the dev render or Vite answers), and `@pyreon/server`'s plain `createHandler`. The hook registry moved from `@pyreon/zero` into `@pyreon/server` (`@pyreon/server/internal`) for that: `createHandler` runs the hooks of every request it is handed first, and `createServer` claims the request at its outermost layer so the handlers it composes leave them alone (they run once). Requests the server builds for itself (an ISR background revalidation) are never logged. `compressionMiddleware` uses the same hooks, so it now compresses under a plain `createHandler` too.

  The duration ends when the response is produced (time to the response headers); a streamed body may still be sending, and the logger never holds or reads it. A request that FAILED (a throwing middleware, API route or render, or a middleware the ISR gate runs in front of the cache) is logged with its error status and the error, through `console.error`. An error reported through `ctx.reportError` on a request that was still answered (a failed server action) is logged with the status actually sent, marked `(error reported)`, through `console.warn`, never as a failed request. An error raised while a STREAMED body is already sending is not on the line (it was written when the response started); `onError` receives it with phase `'stream'`.

  What changes in the output: the default line gains the status between the path and the duration (`  GET     /about 200 12ms`, the status coloured when colours are on). `LogEntry` gains `status`, `error` and `reportedError`, and `ip` is now filled: the socket address the node and bun adapters supply (behind a reverse proxy that is the proxy's address; `undefined` on the Vercel, Netlify, Cloudflare and Deno adapters). The new `trustProxy` option (same semantics as `rateLimitMiddleware`'s) reads `X-Forwarded-For` / `X-Real-IP` for it; forwarded headers are never read by default (a client can write them). In `zero dev`, response hooks now apply to pipeline answers, so `compressionMiddleware` compresses dev API responses too, as in production, and `ctx.reportError` is set there (it records the error for the logger). `createHandler` now always sets `ctx.reportError` (it used to be set only with an `onError`).

  Upgrade: manual — a `loggerMiddleware` called by hand, outside `createServer`, `zero dev` or `createHandler`, no longer logs anything (there is no response to report): run it through one of them. A custom `format` that parsed the old default line, or code that tested `ctx.reportError` for presence to detect an `onError` hook, needs updating.

- [#4933](https://github.com/pyreon/pyreon/pull/4933) [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite` is now a peer dependency of `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` (`^8.3.8`), no longer a regular dependency. Before, an app whose own `vite` resolved differently from Zero's got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter` ([#4926](https://github.com/pyreon/pyreon/issues/4926)).

  **Breaking for apps that did not declare `vite` themselves** and relied on Zero installing it: add it to the app's `devDependencies` (`bun add -D vite`). Apps made with `create-zero` already declare it there. `devDependencies` is enough: nothing `@pyreon/zero` or `@pyreon/zero-content` loads at runtime imports Vite (the public-env loader in `@pyreon/zero/server` now imports it lazily, inside the build-time `config` hook), so a deployed server installed with `--production`, as the scaffolded Dockerfiles do, starts without it.

  Upgrade: manual — add `vite` `^8.3.8` to the app's devDependencies if the app does not declare it yet.

  When the client build ran on a different Vite copy than the one `@pyreon/zero` resolves, the SSR/SSG sub-build now forwards your plugins with fresh copies of their object-form hooks (`transform: { filter, handler }`), so it no longer crashes with two Vite copies installed. With one Vite (the normal case) your plugins are forwarded as the same objects, as before.

  New `create-zero` and `create-multiplatform` apps install `vite` `^8.3.8` (was `^8.3.7`, which admitted a Vite below Zero's floor).

### Patch Changes

- [#5032](https://github.com/pyreon/pyreon/pull/5032) [`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency floors raised to the current patch/minor releases so fresh installs pick up upstream fixes: `@codemirror/commands` ^6.11.2, `@codemirror/merge` ^6.13.0, `@codemirror/search` ^6.7.3, `@codemirror/view` ^6.44.2 (code); `@tanstack/query-*` ^5.108.6 (query, http); `@tanstack/store` ^0.11.3 (table); `@tanstack/virtual-core` ^3.19.17 (virtual); `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit` ^3.35.2 (rich-text); `@capsizecss/metrics` ^4.5.0 (zero); `hast-util-to-html` ^9.0.7 and `shiki` ^4.6.1 (zero-content). `create-zero` scaffolds `@tanstack/query-core` ^5.108.6 and `@tanstack/virtual-core` ^3.19.17 to match. No API changes.

- [#5058](https://github.com/pyreon/pyreon/pull/5058) [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reference fixes, no runtime change. `@pyreon/runtime-dom`'s API reference (and the MCP `get_api` tool) now documents `onHydrationMismatch`, the telemetry hook for hydration mismatches, which shipped in 0.52.0 without an entry. The `cspMiddleware` JSDoc example in `@pyreon/zero` imports it from `@pyreon/zero/csp`, the only entry that exports it, instead of `@pyreon/zero`.

- [#5009](https://github.com/pyreon/pyreon/pull/5009) [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useHead({ htmlAttrs, bodyAttrs })` now reaches the served HTML ([#5002](https://github.com/pyreon/pyreon/issues/5002)). SSG, string-mode SSR (and so ISR cache hits), islands-only pages, the 404 page and `vite dev` wrote the head tags but left `<html>` / `<body>` as the template had them, so every prerendered page and every locale shipped the template's `<html lang>` until hydration. The attributes are now written into the template's own `<html>` / `<body>` start tags. The page's value wins per attribute; `class` is merged with the template's (a theme class on `<html>` survives). Values follow the element renderer's rule on both server and client (`null` / `undefined` / `false` mean no attribute, `true` is a bare attribute, anything else is `String()`-ed), are escaped, and event-handler or malformed names are dropped. Only the document's real `<html>` / `<body>` start tags are rewritten: tags inside comments, `<script>`, `<style>`, `<textarea>`, `<title>` and `<template>` are skipped. Attribute names are case-insensitive and lower-cased on both halves (`Class` is `class`, merged as tokens; `Lang` and `lang` are one attribute). The server also writes the ownership markers the client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`), so hydration removes exactly what the server's head wrote (a server `light` the client replaces with `dark` does not linger) and never a class the template or the app owns.

  Under ISR the attributes are part of the cached HTML: every visitor gets the attributes of the render that filled the cache. Do not derive them from per-request data (for example `lang` from `Accept-Language`, or a theme from a cookie) on an ISR route; use a URL segment per locale instead.

  - `@pyreon/head/ssr` exports `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)` for custom pipelines, and `prepareDocumentAttrs(template)`, which locates the two start tags once so a server rendering one template per request only renders the two tags.
  - `@pyreon/server`: `compileTemplate` locates `<html>` / `<body>` once, so the per-request cost of the attributes does not grow with the template size.
  - `@pyreon/server`: `renderPage` returns `htmlAttrs` / `bodyAttrs`. `TemplateData` (for `processTemplate` / `processCompiledTemplate`) accepts them.
  - On the client, `htmlAttrs: { class }` on `<html>` / `<body>` now adds and removes only its own tokens, instead of replacing the template's class.

  Streaming mode (`ssr: { mode: 'stream' }`) writes them into the shell's tags too (see the streaming `useHead()` change, [#5011](https://github.com/pyreon/pyreon/issues/5011)).

  Upgrade note (`@pyreon/head`): `useHead({ htmlAttrs: { class } })` / `bodyAttrs: { class }` used to REPLACE the element's whole `class` on the client, dropping the template's classes. It now adds its tokens and later removes only the tokens it added, tracked in `data-pyreon-head-class`; a token that was already on the element (from the template or the app) is never removed by head. So a template class plus an overriding head class now yields BOTH classes, on the server and on the client: template `class="light"` with `htmlAttrs: { class: 'dark' }` gives `class="light dark"`, where the client used to end with just `dark`. If you relied on the replacement to clear a template class, remove that class from the template instead. A `true` value is now written as a bare attribute (`hidden`, not `hidden="true"`).

- [#5073](https://github.com/pyreon/pyreon/pull/5073) [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), `@pyreon/server`'s `lib/` build puts `island()` and the encoder in an `island` chunk apart from the decoder, and zero's client build loads that chunk on demand: with an island that renders another `island()` in the browser, and on a page that activates a server island (its marker code uses the encoder). Whether the app resolves `@pyreon/server` from `src/` or `lib/`, plain island hydration ships the decoder alone: about 1,360 B gzip less JavaScript on most pyreon.dev pages.

- [#4995](https://github.com/pyreon/pyreon/pull/4995) [`bf3d9f9`](https://github.com/pyreon/pyreon/commit/bf3d9f92225deb3d9fdc389d56eb1e68c6d23d27) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `compressionMiddleware()` now compresses responses. Until now enabling it did nothing: it recorded the chosen coding in `ctx.locals`, which nothing read, and added `Vary: Accept-Encoding` to an uncompressed body ([#4992](https://github.com/pyreon/pyreon/issues/4992)). Apps that enabled it get compressed responses from this release on.

  It now compresses the final response of every request `createServer` answers (string and streamed SSR, flushed whenever the render pauses; API routes; ISR hits and misses, with the cache keeping the identity body; error pages) with the best of `br` / `zstd` / `gzip` the client's `Accept-Encoding` q-values allow (`encodings` sets the offer and the tie order, default `['br', 'zstd', 'gzip']`). It merges `Vary`, drops `Content-Length`, weakens a strong `ETag`, and leaves `HEAD`, 204/304/redirects, already-encoded responses, `Cache-Control: no-transform`, 206s, non-text types and bodies under `threshold` alone. A new `filter` option skips more (BREACH-prone routes, server-sent events behind a buffering proxy). Output honours backpressure. The request's `AbortSignal` is wired to the source directly: a request whose client already left gets no compression work (the body is cancelled unread), and an abort while compressing cancels the body and releases the compressor, without relying on the runtime to propagate a cancel through a transform. Where `node:zlib` is not available, gzip goes through `CompressionStream` for bodies of known length only. On Vercel, Netlify, Cloudflare and Deno, whose platforms compress, it stands down (the adapters mark their entries), so nothing is encoded twice. `compressResponse()` streams instead of buffering and accepts `br` and `zstd`.

  Static-file precompression is a new opt-in for the node and bun adapters: `nodeAdapter({ precompress: true })` / `bunAdapter({ precompress: true })` write `.br` / `.gz` siblings of compressible client files (not source maps) at build time, and the runners serve the best one the client accepts. Off by default, since it grows the build output and adds `Content-Encoding` / `Vary` to static responses; with it off, static responses are unchanged (no sibling lookups, no `Vary`).

  The node runner (every app on the node adapter, with or without the middleware) changes in four ways. A client that disconnects, at any point including during the render, now aborts the request's `AbortSignal` (a streamed render stops), cancels the response body, and ends the request; before, the runner kept reading the whole body into a closed socket. A slow client now holds the body back (socket backpressure) instead of it buffering in memory. A body that errors after the head was sent now ends the response as aborted (no terminating chunk, or short of its `Content-Length`); before, it ended normally, so a client or cache took a truncated page, or a truncated compressed body, as complete. A body it cannot read answers 500 instead of crashing the process. Because `request.signal` now aborts when the client disconnects (Bun already behaves this way), a handler that passes it to an upstream `fetch`, writes included, has that call cancelled mid-flight when the client leaves; a handler whose work must finish should not pass the request's signal upstream. The startup line now prints the port actually bound (with `PORT=0`, the OS-assigned one), on node and bun.

- [#5008](https://github.com/pyreon/pyreon/pull/5008) [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix three `content.config.ts` problems found migrating a real site to 0.55.

  - A collection name is any string: `docs-en`, `docs.en`, `2024`, `class` or `über` no longer break the build with "Missing initializer in const declaration". Generated code turns every user-controlled name into a binding through one mangler (valid, non-reserved, collision-suffixed) and keeps the name you declared as the key `getCollection()` takes. The same mangler now covers `iconsPlugin` (an icon named `new.svg`, `create-icon.svg` or `icon.svg` produced a module that did not parse), and API-route import paths are escaped. A name with `/`, `\` or a control character (or `.` / `..`) is rejected at config load, because it becomes a file name. In default page URLs (sitemap, RSS, search documents) and the frontmatter schema `$id`, the collection name is now URL-encoded (`docs en` → `/docs%20en/…`); names made of letters, digits, `-`, `_`, `.` and `~` are unchanged.
  - `content.config.ts` is loaded through Vite in a build too, so its imports resolve like the app's (extensionless relative imports, index files, `.tsx`, `resolve.alias`, `resolve.tsconfigPaths`). Dev loads the config through the dev server (sharing the app's modules and plugins) and a build through a standalone Vite runner, with the same import resolution and `.cjs` support; in dev an edit to any file the config loaded (not only the config itself, and also after a failed load) reloads it. A `.cjs` file the config imports is loaded with Node's `require()` once per load (default export plus its keys as named exports), as Node's own `import()` loaded it before; a `.js` file written as CommonJS fails with a hint to rename it to `.cjs` or convert it to ESM. `collections` may be left out of a config that only sets `components` or `mdxDir`; `collections: null` (or any other non-object) is still the named "must include a collections map" error. In development, an unknown top-level key (`collection`, `mdxdir`) is a warning naming the nearest valid key. A collection named `__proto__`, `constructor` or `toString` works like any other, and an undeclared one gets the normal "not defined" error. The collection metadata module id no longer uses `%` escapes (a name with `%` broke in dev): a character outside `[A-Za-z0-9_.~-]` is written `!HH`.
  - SSG no longer fails with "Multiple instances of @pyreon/zero-content" on pages whose markdown uses a built-in component when `content.config.ts` imports `@pyreon/zero-content`. Before importing the SSR bundle, the prerender lets each package the build process already loaded register exactly one more copy (the bundle's); a third copy, or a second copy of any other package (a lazy chunk carrying its own `@pyreon/core`), still fails the page. `@pyreon/reactivity`: `allowSecondCopyOfRegistered()` takes `{ rebind: true }` (re-arm the slot for a process that imports a new bundle per build), and `registerSingleton` honours the allowance in production too, because `vite build` runs with `NODE_ENV=production` (23 B gzip on the minimal `signal` import).

  **Upgrade note (`@pyreon/zero-content`, why this is a minor release).** A build whose `content.config.*` failed to load used to finish anyway, with every collection empty and no message: a site that only renders markdown and never calls `getCollection()` could carry a broken config for a long time without noticing. That build now stops with

  ```
  [Pyreon] zero-content: Failed to load content config content.config.ts: <the original error>
      at <the original stack>
  ```

  The message and stack are the underlying error (from Vite's module runner, which resolves imports like the app). Fix the import or file it names. A config that only sets `components` or `mdxDir` may omit `collections`. If the site has no use for the file at all, delete it. To see the error without a full build, run `vite dev`: it logs the same error and reloads the config when you edit it.

- Updated dependencies [[`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`db04258`](https://github.com/pyreon/pyreon/commit/db04258846e7b411bcf101116fa7bb95456e39ca), [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`e8c09ea`](https://github.com/pyreon/pyreon/commit/e8c09ea4b5b9d14c27b20ebc342a07ebf9d2aa96), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`2726884`](https://github.com/pyreon/pyreon/commit/27268845e207d63162d16de49b9d55494abfac13), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55), [`165cb54`](https://github.com/pyreon/pyreon/commit/165cb54163f390babcadbd89d221f77f1003827f)]:
  - @pyreon/compiler@0.56.0
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/head@0.56.0
  - @pyreon/server@0.56.0
  - @pyreon/i18n@0.56.0
  - @pyreon/vite-plugin@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/runtime-server@0.56.0
  - @pyreon/sized-map@0.56.0
  - @pyreon/core@0.56.0
  - @pyreon/router@0.56.0

## 0.55.0

### Minor Changes

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `startClient` and `createApp` take `trailingSlash` (`'strip' | 'add' | 'ignore'`), forwarded to the client router. An app deployed as SSG directories to a static host can pass `'add'` so the router writes the URL the host serves (`/button/`) instead of one it answers only with a redirect. A new optional option; the default (`'strip'`) is unchanged.

  Upgrade: none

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

- [#4908](https://github.com/pyreon/pyreon/pull/4908) [`2dafe31`](https://github.com/pyreon/pyreon/commit/2dafe315d127373993874ea89410190b17db74cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Google Fonts self-hosting now retries a failed download (3 attempts with backoff) inside its existing 60-second deadline; each failed attempt aborts its own requests. A new `font.onFetchError` option decides what happens when the download still fails: `'fallback'` (default, unchanged) warns and links the fonts.googleapis.com CDN, `'error'` fails the build with a `[Pyreon]` error. Use `onFetchError: process.env.CI ? 'error' : 'fallback'` for a build that CI measures or deploys, so a network blip on the runner cannot ship a CDN-font site whose font swap shifts layout. The docs site does this.

  Upgrade: none

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: the `_`-prefixed internal exports of `@pyreon/zero` and `@pyreon/zero-content` are no longer exported from their public entries. They moved to new internal subpaths, which carry no semver promise (see "What counts as public API" on the stability page). Application code should not import them; tests that call one of the test-reset helpers change the import specifier.

  Client-safe internals moved to `@pyreon/zero/internal`:

  - from `@pyreon/zero`: `_registerI18nConfig`
  - from `@pyreon/zero/i18n-routing`: `_registerI18nConfig`, `_setLocaleStoreReader`
  - from `@pyreon/zero/theme`: `_resetInitThemeForTests`
  - from `@pyreon/zero/rate-limit`: `_resetRateLimitWarning`
  - from `@pyreon/zero/actions`: `_actionDeclaringRoute`, `_actionStub`, `_defineActionWithId`, `_getAction`, `_isKnownAction`, `_registerActionModules`, `_registerActionRoutes`, `_resetActions`, `_resetSubmissions`, `_resolveAction`, `_setActionSnapshotReader`

  Node-only internals moved to `@pyreon/zero/internal-server`:

  - from `@pyreon/zero/server`: `_resetVercelRevalidateHandlerCache`

  Client-safe internals moved to `@pyreon/zero-content/internal`:

  - from `@pyreon/zero-content`: `_exampleCount`, `_exampleKeys`, `_getRegistry`, `_hasSharedSignal`, `_listCollections`, `_resetExampleRegistry`, `_resetRegistryForTesting`, `_resetSearchForTesting`, `_setRegistry`, `_sharedSignalCount`

  Node-only internals moved to `@pyreon/zero-content/internal-server`:

  - from `@pyreon/zero-content/plugin`: `_resetCompileCacheForTesting`, `_setResolvedRootForPaths`

  Code generated by zero's Vite plugin (the `defineAction` rewrite, the route-middleware and routes modules) and by the zero-content plugin (`virtual:zero-content/collections`) now imports these helpers from the internal subpaths. The plugins and runtimes ship in the same package, so no app change is needed for generated code.

  Upgrade: codemod internal-exports-subpath

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero follows Vite's resolved `base`, with two explicit bases: a ROUTE base (always a path: `zero({ base })`, else Vite's base when it is a path, else `/`) for router links, `__ZERO_BASE__`, the dev and production servers' routing and the PWA scope, and an ASSET base (Vite's resolved base, which may be a CDN URL) for chunks, SSG modulepreloads, `cssMode: 'asset'` stylesheets, OG images and self-hosted fonts. `vite build --base /x/`, a programmatic `build({ base })` or `vite.config.base` no longer leave any of those under `/`, and a CDN base no longer becomes a `/https://…` router base. The dev server now renders pages under a base (it rendered the loading fallback, with unprefixed links). Precedence: an explicit `zero({ base })` wins, then Vite's base, then `/`; zero's plugin no longer returns its default `/` over a Vite-level base. zero's `<Link>` / `createLink` / `useLink().href()` now render an internal root-relative href with the router base, like `<RouterLink>`. The internal `argvHasBaseFlag` helper is removed. loom's static-site build no longer passes its `--base` to zero separately.

  Upgrade: manual — a `base` in `vite.config.ts` or a programmatic `build({ base })` that zero used to IGNORE (it forced `/`; `vite build --base` reached only the assets) now takes effect: assets move under it, and when it is a path the routes do too. Remove it if you relied on it being ignored. A relative `./` base now stops ssg/ssr/isr builds with an error (it only ever worked at the root; use a path or a CDN URL, or `mode: 'spa'`), and `zero({ pwa })` needs a path base. `zero({ base })` must now be a root-relative path (a missing trailing slash is added; no `//host`, `/\`, query, fragment, whitespace or `..`; `undefined` means unset): a CDN URL, `./` or `docs/` there is rejected at config time — move it to `vite.config.base`. (It never worked: it became the router base, `/https://cdn…/about`, or never matched a request path.) An app that set a different `vite.config.base` and `zero({ base })` gets `zero({ base })` for both, as before for assets. Code importing the internal `argvHasBaseFlag` must stop.

### Patch Changes

- [#4887](https://github.com/pyreon/pyreon/pull/4887) [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Page markup can no longer stand in for the server-to-client hand-over globals.

  In a browser, an element with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`, `<object name>`, `<img name>`) makes the global `X` resolve to that element or frame when no script assigned it (named access on Window). On a page whose inline script was not written, `<div id="__PYREON_LOADER_DATA__">` and its siblings were taken for server data or for a bridge function:

  - `@pyreon/zero`: `startClient` took the element for server loader data, skipped the initial loader run, and rendered the page without its data. It now runs the loaders.
  - `@pyreon/server`, `@pyreon/zero`: `startClient` and zero's islands runtime called an element shadowing `__PYREON_HYDRATE_STORES__` (no `@pyreon/store` on the page), throwing "is not a function". The bridge is now called only when it is a function.
  - `@pyreon/router`: `hydrateLoaderData(router, data)` applies only an object literal (prototype exactly `Object.prototype`) and returns whether it did. A null-prototype object is refused: a cross-origin frame's WindowProxy reports prototype `null` and throws SecurityError on the first key read, which stopped the app from starting. Its `data` parameter is now `unknown`, so pass `window.__PYREON_LOADER_DATA__` as it is; `?? {}` does not catch an element.
  - `@pyreon/store`: `hydrateStores(data)` ignores anything that is not an object literal. Its parameter is now `unknown`.
  - `@pyreon/styler`: the sheet calls the per-request SSR scope slot only when it is a function, so `reset()` on the client no longer throws on such markup.

- [#4888](https://github.com/pyreon/pyreon/pull/4888) [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages (`export const hydrate = 'islands'`) ship less JavaScript and behave the same in `vite` dev as in production.

  - When every page is islands-only, the code the client entry and the islands share (the signal core and the rest of the runtime) lives in ONE `islands-runtime` chunk that the entry and every island import. Before, a module the entry used too (an app's own colour mode or store) was copied into the entry, and every island imported the reactive core from two chunks.
  - In an app with app pages, the DOM runtime and the reactive core are a `pyreon-runtime` chunk of their own, apart from the island hydration code: an app page no longer downloads the island hydrator (about 5.5 KB gzip on zero's islands-only fixture).
  - Server-island support is compiled out of zero's islands-only client when nothing in the build can declare a server island: neither the app's source nor any dependency that depends on `@pyreon/server` / `@pyreon/zero` imports `serverIsland` (`__ZERO_SERVER_ISLANDS__`). New `zero({ serverIslands: true })` keeps it unconditionally. A server island the scan cannot see (reached through a dynamic import) fails its page's server render with a `[Pyreon]` error naming that option, never a marker that silently stays on its fallback. Where it is used, the activator loads on demand, from a `server-island` chunk of its own, only on a page that has a server island.
  - `vite` dev now server-renders islands-only pages in every server-rendered mode (`ssg`, `isr`, `auto`), not only `ssr`, so dev boots only their islands instead of mounting the whole app into the shell. A lazy route module that reaches a package the Vite config already loaded no longer fails the dev render with "Multiple instances": each package loaded with the config may register one more location (the SSR graph's copy); any other duplicate still throws (`allowSecondCopyOfRegistered` from `@pyreon/reactivity`, next to `withSilent`).
  - `@pyreon/server` keeps the server-island base (`setServerIslandBase`) in a module of its own and builds `server-island.ts` as a lib chunk of its own. No API change.

- [#4817](https://github.com/pyreon/pyreon/pull/4817) [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Follow `@pyreon/router`'s `useLoaderData()` accessor ([#4814](https://github.com/pyreon/pyreon/issues/4814)). `diagnose` explains the symptoms of code written for the old value-returning API: a destructure, `data.title` on the accessor, and a value read once in the body that goes stale. The `create-zero` templates and the zero docs read loader data as `data().field`.

  Native (PMTC): a bare signal, computed or `useLoaderData()` accessor passed to a component prop typed `() => T` is now wrapped in a closure (`C(d: { data })`), where it used to emit a Swift/Kotlin type error. `data.field` on the loader accessor and `useLoaderData<T>()()` (the accessor called where it is made) warn with the fix: bind it once and read `data().field`.

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every edge to another package's internals exactly. A package whose shipped code imports `@pyreon/x/internal`, `@pyreon/x/internal-server` or `@pyreon/core/compat` now declares `@pyreon/x` as `workspace:*`, which publishes as the exact version (`"@pyreon/core": "0.55.0"`) instead of a caret range, so an install can never pair it with a different version of those internals. `check-stability-tier` (rule 10) enforces this. The edges: runtime-dom, runtime-server, server, head, elements, rocketstyle, styler, kinetic, store, testing and the five compat layers → `@pyreon/core` / `@pyreon/reactivity` / `@pyreon/runtime-dom` / `@pyreon/toast`; ui-core → `@pyreon/styler`; unistyle and rocketstyle → `@pyreon/ui-core`; core → `@pyreon/reactivity`.

  `@pyreon/zero`'s dev SSR alias for `@pyreon/runtime-server` is now an exact-match pattern, so it no longer rewrites `@pyreon/runtime-server/internal` to a path inside the package directory.

- [#4768](https://github.com/pyreon/pyreon/pull/4768) [`5c4ac80`](https://github.com/pyreon/pyreon/commit/5c4ac804f25a6d5824edc53d8cb0c7be20b01d97) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server islands work under a base path, and on islands-only pages.

  - A `<pyreon-server-island>` marker fetches its fragment under the route base (`/sub/_pyreon/fragment/…`). The base is its own router's, read in the component body. Where no router runs (an islands-only page) it is the base set with the new `setServerIslandBase` (`@pyreon/server/client`); zero sets it from its build base. Before, a self-activating marker passed no base and requested the host root, which 404s behind a proxy that forwards only `/sub/*`.
  - The fragment is inserted as HTML, so the origin and path it is fetched from never come from the page. A non-path base is refused (including a percent-encoded `.`, `/` or `\`), an invalid `data-name` is refused, and a URL that leaves the page's origin is refused; a refusal warns in dev. `isRoutePath` and `isIslandName` are exported from the runtime-free `@pyreon/server/paths` (and from `@pyreon/server` / `@pyreon/server/client`); zero re-exports `isRoutePath` from there rather than keeping a copy.
  - One island-name rule (`isIslandName`) for registration, the browser and zero's fragment endpoint: no `/`, `\` or `%`, no control or format characters (C0, DEL, C1, U+2028/U+2029, `\p{Cf}`), not empty or only dots, and the same after NFKC normalisation. A name that breaks it now throws a `[Pyreon]` error at `serverIsland()`. **This is a breaking change** for some names that worked: on zero's endpoint a name with `%` or `\` (`50%`, `a\b`) loaded before, and a host other than zero could have served names with `/`. (Through zero, a name with `/` never loaded: the endpoint answered 400.) The reason for refusing separators and `%`: a decoding reverse proxy (nginx's standard sub-path setup) un-escapes the name, so `../../api/x` would reach another path of the app.
  - The server-island registry and base are no longer readable from a global that page markup can shadow (`<a id="…">` on Window): the base lives in module scope, and the shared registry slot is used only when it holds a real `Map`.
  - `hydrateIslands` only looks up a `data-component` among the registry's own keys, so an inherited name (`constructor`, `toString`) is reported as having no loader instead of being called.
  - On an islands-only page (`export const hydrate = 'islands'`), a server island outside every client island is now activated by the islands runtime. Nothing mounted it before, so it stayed on its fallback.

  Upgrade: manual — rename a server island whose name contains `/`, `\` or `%` (or a full-width look-alike of them), a control or format character (C0, DEL, C1, U+2028, U+2029, bidi overrides, zero-width characters), or is empty or only dots.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4911](https://github.com/pyreon/pyreon/pull/4911) [`d6c8e1f`](https://github.com/pyreon/pyreon/commit/d6c8e1f07d81138bd517c175c55751c1444cb6b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In an app with both app pages and islands-only pages, app pages no longer load the island hydration code. The `islands-runtime` chunk group took its modules' dependencies along, so a module the app client shares with the island code (zero's own object-literal check, `@pyreon/core`'s environment flags) landed in it, and every app page imported it from there. With Vite 8.4 / Rolldown 1.3 this happened on zero's islands-only fixture (app page about 65.5 KB gzip, now 60.7 KB). The group now takes only `@pyreon/server/client` and zero's `client-islands`; a shared module gets a chunk of its own.

- [#4766](https://github.com/pyreon/pyreon/pull/4766) [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `llms.txt` files Zero writes now follow the llmstxt.org shape for every app and pass Lighthouse's Agentic Browsing `llms-txt` audit (an H1 and at least one Markdown link). `aiPlugin` puts a blank line between the `# name` title and the `> description` summary; lists dynamic routes and API endpoints as prose before the first `##` section (they are not fetchable URLs, and `##` sections are link lists) instead of `## Dynamic Pages` / `## API Endpoints` sections of bare bullets; and ends the file with an `## Optional` link to the `llms-full.txt` it also writes, so an app with no static page still has a link. `llmsExtra` is appended as written. Zero Content's `seo.llms` no longer writes a bare `# Title` file when no collection has a published entry; it writes nothing and warns, since a missing `llms.txt` is "not applicable" to the audit while one without links fails it.

- [#4897](https://github.com/pyreon/pyreon/pull/4897) [`df5c888`](https://github.com/pyreon/pyreon/commit/df5c8882709c2f161bda3ed894e25ee59013d013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `zero build` failing in `ssr`, `isr` and `ssg` mode under vite 8.4 with `[plugin native:manifest-compatible] TypeError: Cannot read properties of undefined (reading 'type')`. The server sub-build was given the outer build's whole resolved plugin chain, Vite's internal plugins included, so they ran twice. It now forwards only the plugins listed in your Vite config. The sub-build also inherits the client build's `build.cssTarget`, `build.cssMinify` and `css` options, so a stylesheet imported with `?url` gets the same hashed file name the client build wrote. On 0.54, install `vite@~8.3.8` until you can upgrade.

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The synthetic SSG/SSR entry a build writes is now in Vite's `cacheDir`, not the app root, under a per-build name (`__pyreon-zero-ssg-entry-<pid>-<random>.js`); its bare imports still resolve as if from the root. The root can be read-only (an app shipped inside an installed package under Yarn PnP or a Nix store) and is the user's working tree. With one fixed name, two builds of the same root at once also shared the file, and the first to finish deleted it under the other (`Cannot resolve entry module …/__pyreon-zero-ssg-entry.js`). Scaffolded `.gitignore` files ignore `__pyreon-zero-ssg-entry*.js` / `__pyreon-zero-ssr-entry*.js`, which covers both forms.
- Updated dependencies [[`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a), [`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78), [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`5c4ac80`](https://github.com/pyreon/pyreon/commit/5c4ac804f25a6d5824edc53d8cb0c7be20b01d97), [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af)]:
  - @pyreon/router@0.55.0
  - @pyreon/server@0.55.0
  - @pyreon/compiler@0.55.0
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/runtime-server@0.55.0
  - @pyreon/vite-plugin@0.55.0
  - @pyreon/head@0.55.0
  - @pyreon/sized-map@0.55.0

## 0.54.0

### Minor Changes

- [#4190](https://github.com/pyreon/pyreon/pull/4190) [`cb2ea6f`](https://github.com/pyreon/pyreon/commit/cb2ea6f8a76e9b02b4072ca17d7cae331fe88854) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `defineAction(schema, handler)` validates an action's input with any Standard Schema (zod, valibot, arktype, `@pyreon/validate`) before the handler runs. The handler receives the parsed output, typed; an invalid input returns `fail(422, { error, issues, fields })` without running the handler, so a `<Form>` page can show per-field messages from `useSubmission(action).result()?.fields`. JSON calls validate the body; form posts validate the fields as an object (repeated names become arrays). The one-argument `defineAction(handler)` is unchanged.

  Upgrade: none

- [#4700](https://github.com/pyreon/pyreon/pull/4700) [`aae80e5`](https://github.com/pyreon/pyreon/commit/aae80e5067b8e172113d7f23a90c03a084eb7f1d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createFsStore` is now bounded like `createMemoryStore`. Behaviour change: a file-store cache keeps at most `maxEntries` entries (default `1000`); pass `createFsStore(dir, { maxEntries })` to change it. It used to keep one file per cache key forever, so distinct query strings could fill the disk.

  - Past the cap, the least recently written or read entry is evicted, together with its tags. A new store counts the entries already in `dir` and trims to the cap, so the bound holds across restarts.
  - Tags live in a small sidecar per entry instead of one shared `_tags.json`, so a tagged cache miss writes O(1) bytes. An existing `_tags.json` is migrated at start and removed.
  - Writes go to a temporary file renamed into place (a crash never leaves a torn entry; leftover temporary files are removed at start), and writes and removals for one key run in call order: concurrent `set`s keep the last value and a later `delete` always wins.
  - A key longer than a file name allows, or one containing upper-case letters, is stored under a SHA-256 file name. Long keys used to fail to cache silently, and on a case-insensitive file system `/About` and `/about` shared one file. Existing entries for such keys are re-rendered once.

  Upgrade: manual — a file-store cache that should hold more than 1000 entries passes `createFsStore(dir, { maxEntries: n })`; nothing else changes.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Offline and installable apps: fix precached module chunks missing offline, and add the install and update helpers.

  Fixed: a precached asset never matched a module-script request when the server sent `Vary: Origin` (`vite preview` and many CDNs do). The page loaded offline but its lazy route chunks failed with `ERR_FAILED`. The worker now matches precached files by URL (`ignoreVary`).

  Added: `useInstallPrompt()` (`{ canInstall, prompt, isInstalled }`, one shared listener set), `useServiceWorkerUpdate()` (`{ updateReady, apply }`, works with or without `onUpdate`), `unregisterServiceWorkers()` for a stale worker on a dev origin, all from `@pyreon/zero` and `@pyreon/zero/client`. SPA builds now precache the app shell and answer every failed navigation with it, so any route loads offline. `pwa.offlineFallback` (SSG) names a prerendered page used as the shell for routes that were never prerendered or visited; it is a build error in the other modes.

  Upgrade: none

- [#4208](https://github.com/pyreon/pyreon/pull/4208) [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server-island fragments are signed and gated as the page that declared them. Every marker the server renders now carries `data-page` and `data-sig` — an HMAC-SHA256 signature over the island name, the page's pathname, the encoded props and an expiry — and the client sends them back with the fragment request. `GET /_pyreon/fragment/<name>` verifies the signature before it decodes the props or renders anything (a missing, tampered or expired signature is a 403), runs the declaring page's route middleware, and answers `private, no-store` when that middleware ran or the request carried credentials. Previously the endpoint rendered any registered island with caller-chosen props and none of the page's route middleware.

  Breaking (wire contract): an unsigned fragment request is refused. Set `PYREON_ISLAND_SECRET` (≥ 32 characters; comma-separated to rotate) or `createServer({ serverIslands: { secret } })` when more than one server instance serves the app — without it each process signs with its own random secret. Prerendered pages are signed at build time with that shared secret only (set it at build time and on the server); without it the build warns and their fragments are refused. SSR/ISR signatures last `serverIslands.maxAge` seconds (default one day); the ISR cache re-renders an entry past half that lifetime instead of serving it. A marker rendered on the client (SPA navigation) retries a 403 once with the signed marker taken from the current page's server HTML. `@pyreon/server` exports `SERVER_ISLAND_MINT` and `ServerIslandMint`; a custom handler without a mint keeps emitting unsigned markers.

  Upgrade: manual — set `PYREON_ISLAND_SECRET` (≥ 32 characters) on every server instance, and at build time when prerendered pages contain server islands; a custom fragment client must send the marker's `page` and `sig` back.

- [#4286](https://github.com/pyreon/pyreon/pull/4286) [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an `onError(error, { request, phase })` hook to `createHandler` and zero's `createServer`, so server errors can be forwarded to Sentry, OpenTelemetry or a log shipper. It receives a throwing middleware or API route (`'middleware'`), a failed render (`'render'` / `'stream'`), a throwing server action (`'action'`) and errors a middleware reports through the new `ctx.reportError`. The hook runs after the existing console line, never changes the response, and a failing hook is caught.

  Upgrade: none

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sitemap `exclude` string entries now match on a segment boundary (`'/blog'` drops `/blog` and `/blog/post`, not `/blogroll`), and `exclude` accepts `RegExp` entries that drop exactly the matched path. `exclude` now also applies to `additionalPaths` and SSG-enumerated paths.

  Upgrade: manual — a string entry that relied on matching any path that merely starts with it (`/blog` dropping `/blogroll`) now needs a RegExp such as `/^\/blog/`.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Upgrade: none

  Zero's development error overlay is redesigned and now shows real, actionable data. An SSR render error, a loader error or a middleware error answers 500 with a self-contained page (no app CSS, system fonts) that names what failed and where: a status chip (`Server render failed`, `Loader threw`, `Middleware threw`), the matched route and phase, the message, the first stack frame in your own code as a link with **Open in editor** (Vite's `/__open-in-editor`), that file's lines around the error with the failing line marked, the stack with framework and dependency frames dimmed, a **How to fix it** box filled from the diagnose catalog when an entry matches (left out otherwise), **Copy for your AI assistant** (the whole report as plain text) and **Reload**. Hydration mismatches the runtime reports now open the same overlay over the running page, with the server value, the client value and the DOM path. The overlay is a dialog (`role="alertdialog"`): focus moves to it and stays inside, Esc dismisses it and gives focus back, it follows the stored `zero-theme` preference or the OS colour scheme, respects reduced motion, and fits a 320 px viewport. Development only: the browser half loads through a module zero injects into dev-server pages (new internal subpath `@pyreon/zero/dev-overlay`), and none of it reaches a build.

  `@pyreon/router`: in development, `router.preload` tags a loader's error with the route whose loader threw (a non-enumerable `Symbol.for('pyreon.router.loaderErrorRoute')` property) before rethrowing the same error, so a dev host can tell a loader failure from a render failure. Folded out of production builds.

  `@pyreon/compiler`: the diagnose catalog answers `window is not defined` (and `document`, `localStorage`, `navigator` and other browser globals) with the server-rendering cause and the `onMount` / `isServer` fix. These messages used to reach the generic `X is not defined` entry, which explains a compiler scope leak and advised updating `@pyreon/compiler`.

- [#4286](https://github.com/pyreon/pyreon/pull/4286) [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Route middleware now gates two paths that skipped it.

  - A server action runs only after the route middleware of the page that declares it (its layouts' and its own), on `/_zero/actions/<id>` and when posted to any page with `?_action=<id>` (that page's middleware runs too). Before, both ran an action declared on a guarded page without that page's middleware. In an app with route middleware, an action defined outside a page module (for example a shared `src/actions.ts`) is now refused with `403` instead of running without a gate: move it into the page (or the page's `.server.ts` sibling) whose middleware should guard it.
  - A `_layout` middleware now also runs for a URL under its folder that matches no page. Such a URL renders the folder's not-found page inside the layout, running the layout's loader; before, its data reached the 404 HTML and `/_pyreon/data` without the layout's middleware.

  `RouteMiddlewareEntry` gains an optional `gate` field (generated for `_layout` entries).

  Upgrade: manual — in an app with route middleware, move each action defined outside a page module (e.g. a shared `src/actions.ts`) into the page, or its `.server.ts` sibling, whose middleware should guard it; until then it answers 403.

- [#4653](https://github.com/pyreon/pyreon/pull/4653) [`330bafd`](https://github.com/pyreon/pyreon/commit/330bafdeb0476c50a5a00404c2dab32b0cfb0361) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages. `export const hydrate = 'islands'` on a route or `_layout` (cascading like `renderMode`; `'app'` opts a page back in) ships the page as static HTML plus its `island()`s: the server still runs the loader and renders its output, but leaves out the `__PYREON_LOADER_DATA__` script and the route's modulepreloads and marks the page with `<meta name="pyreon-hydrate" content="islands">`. In the browser, `startClient` and the new `startClientLazy` (`@pyreon/zero/client-lazy`, which loads the routes and the app with dynamic imports) hydrate only the islands, from the `islands` registry you pass (`import * as islands from 'virtual:pyreon/islands-registry'`), optionally wrapped in an `islandRoot` component that provides context; no router starts. A client-side navigation to an islands-only route is a full page load. `zero({ routeRules: { '/docs/**': { hydrate: 'islands' } } })` declares it centrally, with the precedence `renderMode` has (a page's or `_layout`'s own export wins). A computed or unknown `hydrate` (export or rule), or an islands-only page that renders `'spa'`, is a `[Pyreon]` error when the routes module loads. A build whose routes and rules never declare `hydrate` compiles the support out of `startClient`. Every page preloads what its client starts from: app pages the lazy entry's app chunks, islands-only pages with an island the islands runtime, under SSG, SSR (string and streaming) and ISR alike. In dev, an edit to a module the server rendered an islands-only page with reloads that page. When every page is islands-only, the production client build carries no app code (the router included), and the islands runtime is one chunk.

  `@pyreon/server`: `renderPage` and both `createHandler` modes honour `meta: { hydrate: 'islands' }` (new exports `ISLANDS_ONLY_MARKER`, `isIslandsOnlyMeta`, type `PageHydration`; `RenderPageResult` gains `hydrate`), and `hydrateIslands` / `hydrateIslandsAuto` take `{ root }`, a component loaded with the first island that wraps every island in its providers. `createHandler({ clientPreload: { app, islands } })` emits modulepreloads per page kind (new type `ClientStartPreload`). `startClient({ islandsOnly: islandsOnlyPages(start) })` (new exports `islandsOnlyPages`, `ISLANDS_ONLY_SELECTOR`, type `IslandsOnlyPages`) runs `start` instead of the app on a marked page and makes a navigation to an islands-only route a full page load; an app that does not use it pays 47 B gzip.

  Upgrade: none

- [#4554](https://github.com/pyreon/pyreon/pull/4554) [`6788072`](https://github.com/pyreon/pyreon/commit/6788072ca16c81c31048bcfdc33945bec59f0c61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove the `'dominant-color'` image placeholder strategy, a deprecated alias of `'color'`. `PlaceholderStrategy` is now `'blur' | 'color' | 'none'`, and an unknown strategy in an untyped config now throws at plugin creation instead of silently falling back to `'blur'`.

  Migration: write `placeholder: 'color'` instead of `placeholder: 'dominant-color'`; `pyreon upgrade` does it for you.

  Upgrade: codemod zero-placeholder-color

- [#4557](https://github.com/pyreon/pyreon/pull/4557) [`a6ca513`](https://github.com/pyreon/pyreon/commit/a6ca513ed9eb3d2ca00568ceb6c06bf26f4d4d66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: `vercelRevalidateHandler` reads the revalidation secret only from the `Authorization: Bearer` header. A `?secret=` query parameter is now rejected with 400, even when it is correct, because a secret in the URL ends up in access and proxy logs. `vercelAdapter().revalidate()` already sent the header, so only hand-configured webhooks are affected. Such a request is reported once per handler with a server-side `console.error('[Pyreon] vercelRevalidateHandler: …')` that names the fix and never includes the secret, because webhook senders usually discard the response body and content would otherwise stop revalidating with no trace.

  Upgrade: manual — configure the webhook caller (CMS, cron, script) to send `Authorization: Bearer <secret>` instead of `?secret=<secret>` in the URL, then rotate the secret because it has been logged. A sender that cannot set headers can POST the secret in the body to a two-line wrapper that moves it into the header (shown in the SSG docs, "`vercelRevalidateHandler` — drop-in webhook").

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `StandardSchemaV1` from `@pyreon/zero/actions` is now the official type from the types-only `@standard-schema/spec` package (a new dependency) instead of a local copy; its shape is the same. `validateEnv` now accepts a callable Standard Schema (an ArkType `type(...)`), which it previously rejected as "Invalid schema value", and both `validateEnv` and `defineAction` share one runtime guard. A Standard Schema entry passed to `validateEnv` is now typed `StandardSchemaV1`, so a hand-written schema object must declare `version: 1` and `vendor`.

  Upgrade: manual — add `version: 1` and a `vendor` string to any hand-written `~standard` object passed to `validateEnv`; zod, valibot, arktype and `@pyreon/validate` schemas need no change.

### Patch Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor`, `pyreon-lint` and the `zero build` summary now share one terminal look: one palette in truecolor (dark and light terminals) and 16 colours, plain under `NO_COLOR`, `TERM=dumb` or a pipe, with ASCII symbols when the locale is not UTF-8. `PYREON_CLI_THEME=light|dark` or `COLORFGBG` picks the light palette; `FORCE_COLOR=3` forces truecolor.

  - doctor: findings read `✗ gate/rule · message`, then `↳ path:line:col`, then `fix:`; long messages wrap at 100 columns; skipped gates list one per line; the footer says `1 gate`, not `1 gates`.
  - lint: file paths are shown relative to the working directory, messages wrap at 100 columns with the rule id kept, rule-option (config) diagnostics are printed instead of being dropped from text output, and a CLI run ends with the fixable count, file count and elapsed time (a clean CLI run prints `✓ no problems`). The watch-mode clear-screen sequence is no longer written to a pipe.
  - zero build: the summary header names the mode and adapter, asset paths are never truncated, sizes are right-aligned, and the last line is the verdict (`✓ built in 1.5 s · 82 assets · 13 prerendered pages`). `zero build` no longer prints a separate `Build completed in Nms` after it. The route-mode table is coloured when the terminal supports it.

  `--json`, `--gha` and lint's `compact` output are unchanged byte for byte.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

- [#4587](https://github.com/pyreon/pyreon/pull/4587) [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop-derived `const` whose initializer contains JSX anywhere is now referenced, never inlined, on every path and in both backends. Examples: `const el = <img alt={props.alt} />`, `const el = props.f ? <b /> : <i />`, `const row = () => <li>{props.x}</li>`. The inlined copy was un-lowered source: it read props once and rebuilt the element (and any component state in it) on every read. The const's own JSX already binds props live. Under SSR the native backend used to inline a ternary, `&&` or function initializer that the JS backend kept, so the two backends produced different output. A const that picks a branch by a prop now picks it at setup. Write the choice where it is used, as `{() => (props.f ? <b /> : <i />)}`, or make the const a function.

  `@pyreon/zero`'s image placeholder and `@pyreon/zero-content`'s `CodeBlock` line-number gutter are now function consts, so they still follow their props under this rule.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the runtime dependency floors to the latest releases: oxc-parser 0.159, vite 8.3.8, TanStack Query 5.107, TanStack Virtual 3.19, TipTap 3.34, shiki 4.6, axe-core 4.14.1, magic-string 1.4.5, and the unified/mdast helpers. No API changes.

- [#4517](https://github.com/pyreon/pyreon/pull/4517) [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments, READMEs and the loom manifest point at the grouped example paths (`examples/compat/<framework>`, `examples/fixtures/<name>`). No runtime change.

- [#4174](https://github.com/pyreon/pyreon/pull/4174) [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero dev` no longer answers a non-GET request to an `/api/*` path with 405 when no pipeline middleware, API route or page route claims it. A user plugin hosting its own dev backend through `configureServer` (registered after Zero's) never saw `POST /api/send`; the SSR and 404 handlers already skipped such paths, the request pipeline's method fallback did not.

- [#4509](https://github.com/pyreon/pyreon/pull/4509) [`41472a0`](https://github.com/pyreon/pyreon/commit/41472a0805c483d2c08291757c769cb807054b49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The self-hosted font preload now covers every family. A variable font serves all its weights from one file, so the CSS repeats that file for each weight; the preload took the first blocks and could preload one family's file twice while never preloading the next family. On pyreon.dev that left the display font (Space Grotesk) to swap in late and re-wrap the hero headings (layout shift up to 0.36). It now picks one file per family, never the same file twice.

- [#4203](https://github.com/pyreon/pyreon/pull/4203) [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Head serialisation of script and title text.

  - `@pyreon/head`: a JSON data block (`application/ld+json`, `speculationrules`, `importmap`, any `+json` / `/json` type) now escapes every `<` as `<`. The generic rewrite turned `<!--` into `<\!--`, and `\!` is not a JSON escape, so JSON-LD whose data contained `<!--` stopped parsing and its structured data was dropped. A `%s` title template now inserts the title literally on the server and the client: `$&`, `` $` ``, `$'` and `$$` in a title were expanded as replacement patterns.
  - `@pyreon/core`: new `escapeJsonForScript(json)`, the one inline-script JSON recipe `@pyreon/head` and `@pyreon/zero` share.
  - `@pyreon/zero`: `jsonLd()` uses the shared helper, and `render404Page` inserts the rendered body into the template literally.
  - `@pyreon/compiler`: `diagnoseError` explains the `JSON.parse` invalid-escape error (V8, Firefox and JavaScriptCore wordings) that a JSON `<script>` body given the `<\!--` script-code escape produces, and points at `escapeJsonForScript`.

- [#4669](https://github.com/pyreon/pyreon/pull/4669) [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ISR cold-miss coalescing no longer waits forever on a hung render. Requests that joined another request's cold-miss render now wait at most `revalidateTimeoutMs` (default 30 s, the same bound background revalidation uses). After that they render for themselves, and new requests stop joining the stuck render. Before, one render that never settled suspended every later request for that page.

- [#4669](https://github.com/pyreon/pyreon/pull/4669) [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ISR bookkeeping is now bounded by what is cached or in flight:

  - The memory store's tag index drops a key when it is deleted, evicted or cleared, so it no longer grows forever under a capped cache. `setTags` now replaces a key's tags, and `keysByTag` no longer refreshes LRU order.
  - `createFsStore` removes a deleted key from `_tags.json` and rewrites that file only when the index changes, not on every cache miss.
  - The handler keeps an invalidation epoch only while a render for that key is in flight, instead of one entry per key ever passed to `revalidateNow`.
  - `revalidateAll()` now also stops a cold-miss render already in flight from storing its pre-purge result.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4241](https://github.com/pyreon/pyreon/pull/4241) [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `notFound()` thrown from a route `loader` or `serverLoader` now renders the not-found page instead of failing. The route enters the router's not-found state: `currentRoute()` resolves to the same `notFoundComponent` / `_404.tsx` chain an unmatched URL gets (inside its layouts, `isNotFound: true`, URL, params and query kept). SSR answers HTTP 404 in string and stream mode, where it used to answer 500 ("SSR render failed … Error: Not Found"). The loader-data blob carries a `__pyreonNotFound` marker, so the hydrating client resolves the same chain. The `/_pyreon/data` endpoint answers `{ "notFound": true }` instead of HTTP 500. A client navigation, `prefetchLoaderData` and `revalidate()` land on the same page. `router.runServerLoaders` can now return `{ kind: 'notFound' }`. Behaviour change: a loader's `notFound()` no longer calls `onError` and no longer leaves the page rendering with `undefined` loader data; like `redirect()`, it is treated as flow control. The next navigation leaves the not-found state.

- [#4696](https://github.com/pyreon/pyreon/pull/4696) [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The router's server-only loader passes are free functions now, so client bundles no longer carry them (about 250–310 B gzipped off the initial JS of every routed app, measured on hn-clone, ui-showcase and collab-board). A method on the router object ships whether or not anything calls it; a free function that the client never imports is dropped.

  Breaking (`@pyreon/router`):

  - `router.preload(path, request?)` is now `preloadRoute(router, path, request?)`: initial guards, lazy route components, then the matched loaders. Every SSR/SSG host calls it before rendering.
  - `router.preload(path, request?, { skipLoaders: true })` is now `router.preloadComponents(path)`: lazy route components only, never loaders. It resolves `false` when the initial guards refuse the route. Zero's hydrating client and `<Link>` prefetch use it.
  - `router.runServerLoaders(path, request?)` is now `runServerLoaders(router, path, request?)`. Its result type is exported as `ServerLoadersResult`.

  `router.preload` is gone rather than changed, so an old call fails loudly (a type error, and `router.preload is not a function` at runtime) instead of silently rendering without loader data.

  Breaking (`@pyreon/server`): `renderPage`'s `RenderablePageRouter` is now the router's `Router` type rather than a structural `{ preload, currentRoute }` shape, because `preloadRoute` needs the whole router. Pass the router `createRouter` or zero's `createApp` returns. New `RenderPageOptions.onPreloaded` is called once the preload has settled and before the render; zero's dev SSR uses it instead of wrapping `router.preload` to tell a loader failure from a render failure.

  Upgrade: codemod router-server-loader-functions

- [#4138](https://github.com/pyreon/pyreon/pull/4138) [`5ac3683`](https://github.com/pyreon/pyreon/commit/5ac3683659150fbe2f6c232f9e2303dda1a5ac62) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Routes whose mode resolves to `'ssg'` are now prerendered in every hybrid build, however that mode was reached.

  With `mode: 'auto'`, or with a `routeRules` entry declaring `'ssg'`, the build's mode table printed `○ ssg` for a route but no HTML was written for it, so production served it with SSR. The prerender pass only ran when some route file contained a literal `export const renderMode = 'ssg'`. It now uses the same per-route resolver as the mode table (page > layout > `routeRules` > inference > app mode).

  Also fixed on the way:

  - Under `mode: 'auto'`, a `routeRules` entry or a parent `_layout`'s `renderMode` now beats the inferred mode, as documented. The inference was stamped onto the page as if the page had declared it, so it outranked both.
  - `mode: 'auto'` picks the server pipeline when a `_layout` declares `'ssr'` or `'isr'` over pages that would otherwise infer `'ssg'`.
  - The missing-`getStaticPaths` warning no longer fires for a dynamic route whose resolved mode is not `'ssg'` (a hybrid app's server-rendered routes, a layout-declared mode, an inferred `'ssr'`).
  - A second build in the same process (a programmatic or test build) no longer prerenders with the first build's routes.

- [#4491](https://github.com/pyreon/pyreon/pull/4491) [`5962200`](https://github.com/pyreon/pyreon/commit/59622007df4fbcebb33c64d7ae0be19133aaeac9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Production client bundles no longer contain the absolute path of each route file. The generated route module tagged every lazy route with `hmrId: "<absolute path>"` in every build; the id is only read by dev HMR and by the server, so a production client build now omits it. Before this, the build machine's directory layout shipped in public JavaScript and the bundle's bytes depended on where the project was checked out.

- [#4286](https://github.com/pyreon/pyreon/pull/4286) [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The node, bun and deno runners read `ORIGIN` (e.g. `https://example.com`) and use it as the origin of every request, so the client's `Host` header no longer decides where server-side code that resolves against the request origin (a relative SSR fetch under `runWithRequest`, `new URL('/api', ctx.url)`, the action origin check) sends its requests. An invalid `ORIGIN` stops the server at startup. The bun and deno runners answer a `Host` they cannot build a URL from with 400 instead of 500. Without `ORIGIN` the behaviour is unchanged; the deployment guide and the `@pyreon/http` SSR docs now say to set it.

- [#4090](https://github.com/pyreon/pyreon/pull/4090) [`7cf23ff`](https://github.com/pyreon/pyreon/commit/7cf23ffe9cc7ced5d684b1faf84c2dff1226946c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Self-hosted Google Fonts no longer collide or 404 when Google serves a dynamically subset file. Files at `fonts.gstatic.com/l/font?kit=…` used to be saved under the bare name `font`: several of them overwrote each other, and with no extension a static host routed `/assets/fonts/font` to a 404. Such files now get a content-hash name with the extension read from the font bytes; normal `*.woff2` names are unchanged. Each font file is also downloaded once instead of once per weight that shares it.

- [#4208](https://github.com/pyreon/pyreon/pull/4208) [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Route and app middleware now gate every path that serves a page or its data. The single-fetch data endpoint and its route-middleware gate read the target page through one normaliser (doubled slashes collapsed; `\`, control characters and `.`/`..` segments refused with a 400), so the gated page is always the served page. ISR runs the app and route middleware before the cache lookup, so a cached page is never served to a request the middleware would refuse; middleware still runs once per request, its headers apply to cached responses, and background revalidation re-runs it as the original requester (socket address included). The OG image endpoint `/_zero/og/<page>.png` is gated by `<page>`'s route middleware and answers `private, no-store` when the page has route middleware or the request carried credentials. Per-route SPA shells run the middleware too. Server-island fragments are documented as public endpoints (not bound to the declaring page's route middleware).

- [#4265](https://github.com/pyreon/pyreon/pull/4265) [`4f8415c`](https://github.com/pyreon/pyreon/commit/4f8415c7bbadf5bacee1378ff3424a68cb075f8a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A hybrid build (`mode: 'ssr' | 'isr' | 'auto'`) that prerenders the home page `/` now boots. The SSG pass writes the prerendered `/` to `dist/index.html`, and the SSR post-step copied that file as the server's `template.html`, so the template lost its `<!--pyreon-app-->` placeholder and the server exited with `[Pyreon] Template must contain <!--pyreon-app--> placeholder`. Every adapter (node, bun, deno, vercel, netlify, cloudflare) staged the same file. The template is now taken from the client build's own output before any post-step runs, so the `export const renderMode = 'ssr'` workaround on `/` is no longer needed.

- [#4273](https://github.com/pyreon/pyreon/pull/4273) [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The default `<Link>` is now one component rendering its `<a>` directly, with no conditional spreads, so the anchor compiles to a string template on the server and a cloned template on the client. Same markup and behaviour; `createLink` is unchanged.

- [#4593](https://github.com/pyreon/pyreon/pull/4593) [`2b64691`](https://github.com/pyreon/pyreon/commit/2b64691ad58e3e22b5502dc9d8ba3ee117f44c58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: the virtual routes module is built by one helper inside the Vite plugin. No behaviour change.

- [#4009](https://github.com/pyreon/pyreon/pull/4009) [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation only: the `ZeroConfig.middleware` doc comment said middleware passed to `zero({ middleware })` is applied to every route. It is not: middleware is code and cannot cross into the server bundle, so the option is dropped with a build warning. The comment now says so and points to `createServer({ middleware })`.

- [#4273](https://github.com/pyreon/pyreon/pull/4273) [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The node SSR/SSG/ISR sub-build now always keeps zero's optional native peers (`sharp`) external. When `sharp` resolved only from zero's own `node_modules` (a workspace layout), Vite bundled it and the server could evaluate it at startup and crash on a missing native binary, even though zero imports it lazily.

- [#4209](https://github.com/pyreon/pyreon/pull/4209) [`2298954`](https://github.com/pyreon/pyreon/commit/2298954b3f6539db6bd1a1da06ba7f93bf9707fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The request URL's origin now comes only from the transport and `Host`; the request-target contributes only a path and query. The node runner and the dev servers resolved the target as a URL relative to the origin, so a target such as `//host/x` or an absolute-form target chose the URL's origin, which the server-action same-origin check compares against. A `Host` that would re-shape the URL is answered with 400.

  The node, bun and deno runners no longer serve hidden paths (any `.`-prefixed segment except `/.well-known/`) as static files, adapter staging never copies `.vite/` into the client dir, and the SSG plugin removes the internal `.vite/manifest.json` on every exit, including SSR/ISR builds with no static route.

  `og:image` on SSR/ISR pages uses `routeOg.siteUrl` when set and is injected per response outside the ISR cache, so a request's `Host` is never stored in a cached page.

- [#4295](https://github.com/pyreon/pyreon/pull/4295) [`f6f3609`](https://github.com/pyreon/pyreon/commit/f6f360978249302ecff14c820192ad302d94851b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A hybrid build (`mode: 'ssr'` / `'isr'`, or `'auto'` resolving to a server build) now fails with a `[Pyreon]` error when a prerendered route would be written under a name the build or the deploy adapter owns in `dist/`. These names are `server`, `server-edge`, `.zero-ssg-server` and `.vite`, plus the adapter's own: `client`, `index.js` / `index.ts` / `main.js` and `package.json` for node, bun and deno; `publish`, `netlify` and `netlify.toml` for netlify; `_server`, `_worker.js` and `_routes.json` for cloudflare. Before, such a route was listed in `_pyreon-ssg-paths.json` and shown as `○ ssg`, but the SSR sub-build or the staging dropped its HTML, so it silently server-rendered. Adapters declare their names through the new optional `Adapter.reservedOutputs`. A custom adapter that stages into `outDir` should set it.

- [#4156](https://github.com/pyreon/pyreon/pull/4156) [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - RSS and sitemap fixes:

  - `generateRssFeed` emits an item's `content` (HTML) as CDATA-wrapped `<content:encoded>`, and `feedUrl` as `<atom:link rel="self">`. Each namespace is declared only when it is used.
  - The sitemap no longer lists the not-found route (`_404` or `_not-found`) as a page.
  - The sitemap no longer emits a nested index twice when the route scan finds `/posts/` and the SSG manifest lists `/posts`.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `seoPlugin({ sitemap: { exclude } })` now also leaves out excluded pages that arrive through `additionalPaths`, including every prerendered page under `useSsgPaths: true`. Before, `exclude` filtered only the route-file scan, so an excluded SSG page was listed in `sitemap.xml` anyway.

- [#4672](https://github.com/pyreon/pyreon/pull/4672) [`a595f13`](https://github.com/pyreon/pyreon/commit/a595f1330ed096df4c7fa73cdc3c0d498845729d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With several `<ThemeToggle>`s mounted, unmounting the first one no longer stops `<html data-theme>` from following theme changes. The shared effect that applies the theme was owned by whichever toggle mounted first, so it was disposed with that toggle while the others stayed mounted. It now lives in its own scope and stops only when the last toggle unmounts.
- Updated dependencies [[`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`c5a75b9`](https://github.com/pyreon/pyreon/commit/c5a75b980c3712ab9549d86826dd3356c4dc537f), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d), [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6), [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e), [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60), [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5), [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6), [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c), [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69), [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`e1ecb93`](https://github.com/pyreon/pyreon/commit/e1ecb93626b9d92ca216e0f5c25ce879a95f78c9), [`f854ab0`](https://github.com/pyreon/pyreon/commit/f854ab0432c2c1b353ea8b4b90d0aa88afde8311), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84), [`764f456`](https://github.com/pyreon/pyreon/commit/764f4563540df567a2115924b31fed812cf042ce), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989), [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`9627463`](https://github.com/pyreon/pyreon/commit/962746396dcd5d2f7b6dc951088f22dd899284b9), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`3acf603`](https://github.com/pyreon/pyreon/commit/3acf60374e846db9d16e3b5906d4488c5dbe3038), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`700a06c`](https://github.com/pyreon/pyreon/commit/700a06c75804dd488000db0cb7716f421d997823), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2575f71`](https://github.com/pyreon/pyreon/commit/2575f710fa2e1146461405c4771d45408fac4dc5), [`42343f4`](https://github.com/pyreon/pyreon/commit/42343f44de58e4ec797c1cd02685833bd4515c11), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`fb2f90b`](https://github.com/pyreon/pyreon/commit/fb2f90bf1f2c63d7cbd4508e65d4299c6966ff8e), [`f84ebc7`](https://github.com/pyreon/pyreon/commit/f84ebc7919cde856440cf0771c843eb735563d55), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`7ed6c99`](https://github.com/pyreon/pyreon/commit/7ed6c9995eb87a26aaef6b0f8c7526a6291e3b4e), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`cb149d2`](https://github.com/pyreon/pyreon/commit/cb149d203b6a8417f3dbdca2f6d0ea19bb0d1f1e), [`f703796`](https://github.com/pyreon/pyreon/commit/f703796329d51f218ea10190b95d7c3f166e41f5), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`c77b104`](https://github.com/pyreon/pyreon/commit/c77b104b9809a2c9a175b34ce8d38080d262d142), [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c), [`c5d086d`](https://github.com/pyreon/pyreon/commit/c5d086df30d65a4628525283a10bdb9ad9fb2bab), [`97a22c8`](https://github.com/pyreon/pyreon/commit/97a22c83414e885440971a4fde64c09009c8223f), [`dbe8c10`](https://github.com/pyreon/pyreon/commit/dbe8c10c84e8f3ed58cf9acdba92a6fface7b552), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`330bafd`](https://github.com/pyreon/pyreon/commit/330bafdeb0476c50a5a00404c2dab32b0cfb0361), [`2298954`](https://github.com/pyreon/pyreon/commit/2298954b3f6539db6bd1a1da06ba7f93bf9707fd)]:
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/compiler@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/runtime-server@0.54.0
  - @pyreon/server@0.54.0
  - @pyreon/vite-plugin@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/head@0.54.0
  - @pyreon/router@0.54.0
  - @pyreon/sized-map@0.54.0

## 0.53.0

### Patch Changes

- Updated dependencies [[`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5), [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424), [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4), [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`3a99132`](https://github.com/pyreon/pyreon/commit/3a9913259128893d500874f47deae69687e5e9f5)]:
  - @pyreon/compiler@0.53.0
  - @pyreon/vite-plugin@0.53.0
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/router@0.53.0
  - @pyreon/sized-map@0.53.0
  - @pyreon/head@0.53.0
  - @pyreon/runtime-server@0.53.0
  - @pyreon/server@0.53.0

## 0.52.0

### Minor Changes

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The framework-wide colour mode now reaches the rest of the framework.

  - **`@pyreon/core`:** `useProvidedColorMode()` returns the mode an app explicitly set (`<PyreonUI mode>` / `<ColorModeProvider mode>`), or `undefined` when none did. It is for components whose own default is not "follow the system", so adopting the shared mode never flips them on a page that never asked.
  - **`@pyreon/flow`:** with no `colorMode`, a flow takes the app's colour mode, and is still light when the app set none. An explicit `colorMode` still wins.
  - **`@pyreon/code`:** an editor created without a `theme` follows the app's colour mode once mounted in `<CodeEditor>`, live. An explicit `theme` still wins, and with no app mode the default is still light.
  - **`@pyreon/zero`:** the theme now also declares the CSS `color-scheme` on `<html>`, beside `data-theme`, in `setTheme`, on setup and in the pre-paint script. Native form controls and scrollbars follow it, and so does the shared colour mode, so a zero theme toggle reaches flow and the code editor with no wiring. **`themeScriptCspHash` changed with the script:** an app that pinned the old hash in its own `Content-Security-Policy` header must take the new value.
  - **`@pyreon/native-compiler`:** `useColorMode()` lowers to the platform scheme read, exactly as `useColorScheme()` does.
  - **`@pyreon/hooks`:** `useColorScheme()`'s docs point to `useColorMode()` for theming; it reads the OS only.

- [#2974](https://github.com/pyreon/pyreon/pull/2974) [`88e7dff`](https://github.com/pyreon/pyreon/commit/88e7dffbba6223c776e47bb01a0600fedf8f2fab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `startClient` marks the container `data-pyreon-hydrated` once handlers are attached

  Visible and interactive are not the same thing, and until now nothing let a
  caller tell them apart. `startClient` now sets `data-pyreon-hydrated` on the
  container AFTER mount/hydrate returns, so its presence means event handlers are
  attached — not merely that markup arrived.

  This exists because the difference is currently masked by an accident.
  `RouterView` renders its route through a reactive accessor and every fs-router
  route is `lazy()`, so the accessor's first render deletes the server range: the
  page blanks and refills when the chunk lands. Nothing clickable exists in
  between, so anything a test could match was necessarily already hydrated.

  That accident disappears the moment hydration ADOPTS the server DOM instead of
  rebuilding it — the direction the framework is moving. A caller then sees a
  fully-rendered, visible, DEAD control and interacts with it before any handler
  exists. Measured on that shape: a ~48ms window locally, unbounded on a cold
  transform or a slow network.

- [#2796](https://github.com/pyreon/pyreon/pull/2796) [`bdee35d`](https://github.com/pyreon/pyreon/commit/bdee35d2915b34a31dbf3a7e184bccaf4a014a07) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero's nested SSR/SSG build now inherits the user's `pyreon()` transform options

  `mode: 'ssg' | 'ssr' | 'isr'` runs a nested Vite build over the same source. It
  cannot forward the outer `pyreon` plugin instance — a second `configResolved`
  rewrites captured output paths — so it constructs a fresh one, and that call was
  a bare `pyreon()`. Every transform option applied to the client graph and
  silently did not apply to the SSR graph.

  `ssrTemplate` was the sharpest case: it shapes only the SSR emit, so the SSR pass
  is the one place it does anything, and the one place it was dropped.
  `pyreon({ ssrTemplate: false })` in an SSG app was a no-op — `@pyreon/loom`'s
  static-site build hit this and carried a comment saying so.

  The plugin now publishes its options on its Vite `api` field
  (`PyreonPluginApi`), and zero carries the transform-shaping subset across:
  `compat`, `ssrTemplate`, `islands`, `jsxAutoImport`, `compileValidators`,
  `optimizeValidators`.

  Deliberately withheld, because forwarding them would mis-steer the sub-build:
  `ssr.entry` (its `config()` return sets `build.rollupOptions.input`, which beats
  the inline `build({ … })` argument — it would compile the user's server entry
  instead of the synthetic one zero wrote), `collapse` (client-graph-only, and it
  spawns its own nested build), and `lpih` / `devErrorPrinter` (dev-server-only).

  The split is typed as a total `Record` over `keyof Required<PyreonPluginOptions>`,
  so a newly added option is a typecheck error until it is classified rather than
  silently inheriting the wrong default.

- [#3047](https://github.com/pyreon/pyreon/pull/3047) [`8c8c43d`](https://github.com/pyreon/pyreon/commit/8c8c43deeb2b68a4d8b29ffdfe3890f7df94a888) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security fix: ISR's default cache key is now fail-safe for credentialed requests.

  `createISRHandler`'s cacheability check previously keyed only on RESPONSE
  signals (`Set-Cookie` / `Cache-Control: private|no-store|no-cache` /
  `Authorization` response header / `Vary: Cookie|Authorization`). A loader that
  READS the request's `Cookie` / `Authorization` and renders per-user HTML but
  returns a plain `200 text/html` (no `Set-Cookie`, no `Vary`) was judged
  cacheable and stored under the URL-only default key — so one user's
  personalized page could be served to the next visitor, including anonymous
  ones. The same shape also let a credentialed background revalidation overwrite
  (poison) a public/anon cache entry.

  The default key is now request-credential-aware: when NO `cacheKey` is
  configured, a request that arrived with a `Cookie` or `Authorization` header is
  NOT cached unless the response explicitly opts in with `Cache-Control: public`.
  The request is threaded into the cacheability decision on both the miss path
  and the background-revalidation path, so the amplifier is closed too.

  **Behavior change (some previously-cached pages now correctly bypass).** A page
  that (a) receives a credentialed request AND (b) renders a plain `200 text/html`
  with no `Cache-Control: public` AND (c) has no custom `cacheKey` will now render
  per request instead of being cached. This is the confidentiality fix — such a
  render was never safe to share.

  **Migration.** If a page is genuinely public even for credentialed visitors, mark
  its response `Cache-Control: public` to keep it cached. If it is personalized,
  supply a `cacheKey: (req) => ...` that varies on the user identity to cache it
  per user. A truly-public page with no request credentials caches unchanged. The
  runtime now also emits a one-per-handler warning — in dev AND production — the
  first time it refuses a credentialed request, so the misconfiguration is visible
  where a CMS/webhook runs.

- [#3635](https://github.com/pyreon/pyreon/pull/3635) [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Router loaders can now be compiled out of the bundle. Defining `globalThis.__PYREON_ROUTER_LOADERS__` as `false` at build time removes the loader engine (cache, in-flight dedup, stale-while-revalidate, server-loader single-fetch) and the loader render path (pending components, loader-data provider, link prefetch). Leaving it undefined changes nothing.

  `@pyreon/zero` sets it for you in production builds: `false` when its scan of `src/routes` finds no `loader` export and no `.server.ts` sibling, `true` otherwise. Measured on real apps, initial JS drops by 1,020 B gz (ui-showcase) and 891 B gz (kanban); an app with loaders changes by 1 B. `zero dev` never sets it. A value you define yourself always wins.

  A route passed to `startClient`/`createApp` by hand is outside the scan. If such a route has a loader while loaders are compiled out, the app now throws a `[Pyreon]` error at startup naming the fix, instead of rendering without its data. `pyreon doctor diagnose` explains it.

- [#3671](https://github.com/pyreon/pyreon/pull/3671) [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `ssg: { workers }` — opt-in worker-thread prerendering. Each worker imports the same built SSG entry and renders paths in parallel; template injection and file writes stay on the main thread. Output is byte-identical to the single-thread build. Measured on the Pyreon docs site: 2.9× with 4 workers, 4.1× with 8. Module-level loader state exists once per worker.

- [#3662](https://github.com/pyreon/pyreon/pull/3662) [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correctness and DX fixes for `@pyreon/zero`:

  - `useLocale()` resolves the locale from the URL in production SSR, SSG and on the client (it returned `'en'` outside the dev middleware, so dev hydrated with a mismatch). Region locales such as `en-US` round-trip, and `setLocale()` keeps the base, query string and hash.
  - A page's own `error` export applies without a directory `_error.tsx`.
  - Windows backslash route paths are normalized to posix, so nested routes and generated imports work.
  - SSG redirect targets must be relative or `http(s):` (a `javascript:` target is rejected). `vercelAdapter.revalidate()` sends the secret as `Authorization: Bearer`; `vercelRevalidateHandler` still accepts `?secret=` with a deprecation warning.
  - Dotted URLs (`/api/export.csv`) reach dev API routes and the dev i18n middleware.
  - Route scans are memoized per build, and `.server.*` siblings come from the same walk.
  - `vite dev` runs the production request pipeline: the server entry's middleware, route middleware, `/_pyreon/data`, `/_zero/actions/*` and server islands (new `@pyreon/zero/pipeline` subpath).
  - `zero({...})` options are validated with did-you-mean suggestions. A missing `pyreon()` plugin, a default-only layout and a literal `loader` each fail with one error that names the file; a route file with no default export warns. Dev SSR errors are logged to the terminal.
  - A `getStaticPaths` export no longer defeats the route's code splitting (removes the `INEFFECTIVE_DYNAMIC_IMPORT` warning).
  - `zero preview` runs the built node/bun server for SSR/ISR builds, and CLI errors are `[Pyreon]`-prefixed with the stack kept.
  - `create-zero` refuses `--mode` a template cannot honor and `--adapter static` with an SSR mode, and `--pm` no longer aliases `--packages`.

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

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/router`: `stringifyLoaderData` serializes with native `JSON.stringify` and only walks the data for cycles when serialization fails. Output is byte-identical (checked against the previous implementation over 2,000 seeded payloads) and it is ~3.7× faster on a 200-item payload; the named circular-reference error is unchanged. It runs on every loader-backed SSR request, every SSG page and every data-endpoint call.
  - `@pyreon/zero`: apps that are SPA everywhere no longer ship hydration code (−6.6 KB gz, −10.6% of initial JS on the kanban example). A production build defines `__ZERO_HYDRATE__` from the app mode, `routeRules` and route files; anything that could be server-rendered keeps hydration.
  - `@pyreon/zero`: `<Link>`'s `aria-current="page"` now follows client-side navigation (it was set once and never moved).
  - `@pyreon/zero`: SSG fails the build when two different route files produce the same URL (the check never ran for auto-detected paths), and a `_redirects` file shipped in `public/` is kept, with build-time loader redirects appended after it, instead of being overwritten.
  - `@pyreon/zero`: new `@pyreon/zero/app` subpath exporting `createApp`; dev SSR loads it instead of the whole server package.
  - `@pyreon/runtime-server`: `renderToStream` accepts `nonce`, which it puts on every inline `<script>`/`<style>` it emits. `@pyreon/server` passes the request's CSP nonce to it and to the streamed loader-data script, so streaming SSR works under a strict nonce CSP.

  Upgrade: none

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ pwa })`: emits `manifest.webmanifest` (linked with `theme-color` into every page) and generates `sw.js` after the output is final — before the deploy adapter stages it — precaching exactly the emitted content-hashed assets plus, under `mode: 'ssg'`, every prerendered page. Navigations are network-first, `<base><assetsDir>/` requests cache-first; a new worker waits by default (`skipWaiting: true` opts in). New client helper `registerServiceWorker({ onUpdate })` from `@pyreon/zero` (no-op in dev and SSR). The node/bun adapters now serve `sw.js` and `*.webmanifest` with `max-age=0, must-revalidate` instead of a 1-hour cache.

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Removed the `vite` option from `ZeroConfig`. It was typed and documented but never read, so setting it did nothing. Put Vite options in `vite.config.ts` directly. Docs and JSDoc examples no longer mention a `zero.config.ts` file, which nothing reads; configuration lives in `zero({...})` in `vite.config.ts`.

  Upgrade: codemod zero-remove-vite-option

- [#2958](https://github.com/pyreon/pyreon/pull/2958) [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hydration now ADOPTS a reactive accessor's server-rendered subtree instead of rebuilding it, and `@pyreon/zero` resolves the matched route before hydrating so its pages actually hydrate in place.

  A function child's SSR output is bracketed by `<!--$-->…<!--/$-->`. Previously the general case (anything but a single text node) always deleted that range and re-mounted. `RouterView` renders its route through exactly such an accessor, so a zero app discarded its entire server-rendered page on every load — measured on the docs production build, 10 of 11,514 `<body>` nodes survived hydration (0.1%). Typed input, focus, scroll position and any listener attached by non-Pyreon code were destroyed on every page load, and the client rebuilt DOM the server had already produced.

  `hydrateReactiveChild` now hydrates the accessor's first render against that range, bounded by the end marker the same way the async-component path bounds its own. Anything the walk does not consume is swept, so a genuine divergence degrades to the previous behaviour rather than orphaning nodes.

  The SAME adoption applies to `hydrateSoleAccessorChild`, and for zero that is the load-bearing one. [#2935](https://github.com/pyreon/pyreon/issues/2935) elides the range markers when an accessor is an element's ONLY child (the tag boundary is the extent), and `RouterView` returns `h('div', …, child)` — so zero's route takes that path. Adopting in only the marked path leaves zero at 0.1%; measured, not inferred.

  That alone does not help a `lazy()` host: at hydration time the route component is not yet loaded, so the accessor's first render is the loading fallback (`null` for a route without a `loadingComponent`), which matches nothing. `startClient` therefore calls `router.preload(path, { skipLoaders: true })` before `hydrateRoot`, making the first render the real component. Loader data is unaffected — it was already seeded from `__PYREON_LOADER_DATA__`. The route chunks are `modulepreload`ed by the SSG/SSR build, so this normally resolves from cache, and the server's DOM stays visible while it does.

  Measured on the docs production build at this branch's tip, `/docs/router`: `<body>` retention 10/11,514 (0.1%) → 558/11,514 (4.8%). (An earlier cut of this branch measured 10.9%; the figure was re-measured after the later correctness commits and this is the honest current number.) The residual is NOT verifier strictness — instrumenting every adoption bail site shows zero shape/DOM-gate failures on this page. It is arming-protocol timing: compiled `_tpl` calls evaluated as h() arguments run before any DOM cursor exists, so they clone eagerly and the whole subtree below them is swapped instead of adopted. That is a separate lever — deferred `_tpl` arming — which this change makes reachable for the first time in a zero app.

  Also fixes a latent cleanup bug this exposed: `bindPolymorphicText` disposes its binding without removing the bound text node, so a NESTED accessor's adopted text survived its parent's re-emission. Invisible while every accessor re-mounted over a full range swap; caught by the SSR↔hydration parity fuzzer's post-flip oracle.

  `@pyreon/atlas`'s SSR-parity oracle now normalizes the `<input value>` attribute, which a server can only express as an ATTRIBUTE while the client sets it as a PROPERTY. A hydrated tree shows the server's attribute and a client-mounted tree shows nothing, while the live property — what the user sees, edits and submits — is identical. That check previously passed only BECAUSE hydration rebuilt every subtree, making "hydrated" and "client mount" the same code path; adoption surfaced the difference rather than causing it. Everything else the oracle compares is untouched. Scoped to `value` alone — the narrower the exemption the smaller the hole — and it should be deleted outright once [#2953](https://github.com/pyreon/pyreon/issues/2953) establishes `defaultValue` on a client mount, fixing the divergence at the source.

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-route OG images from JSX. A page route can `export const og` — a component rendering the social card as SVG JSX from `{ path, params, data }` (typed `OgImage` from `@pyreon/zero/server`). SSG paths rasterize at build time (via the optional `sharp` peer) to a content-hashed PNG under `assets/og/` with `og:image` / `og:image:width|height` / `twitter:card` injected into that page; SSR/ISR routes are served from an auto-mounted `/_zero/og/<path>.png` endpoint (CDN `s-maxage` + `stale-while-revalidate`) with an absolute `og:image` injected into the rendered page. The `og` export is only referenced from the server graph. Configure with `zero({ routeOg: { width, height, siteUrl } })`.

- [#3660](https://github.com/pyreon/pyreon/pull/3660) [`552fd97`](https://github.com/pyreon/pyreon/commit/552fd97f949f73aaaa204f044acc4ce6b65c8844) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Edge runtimes, a Deno adapter, and scheduled API routes.

  - Routes can declare `export const runtime = 'edge' | 'nodejs'`. `vercelAdapter()` splits edge routes into an Edge Function (`ssr-edge.func`); `vercelAdapter({ runtime: 'edge' })` runs the whole app on the edge. `netlifyAdapter({ edge: true })` / per-route declarations emit a Netlify Edge Function. Cloudflare honours them natively; node/bun fail the build clearly.
  - New `denoAdapter()` — a `Deno.serve()` runner over the edge bundle.
  - Edge functions ship a second server bundle built for a web-worker runtime with no `node:*` imports; `@pyreon/zero/edge` is the tooling-free server runtime it uses.
  - API routes can declare `export const schedule = '<cron>'`, validated at build time and mapped to Vercel crons, Netlify scheduled functions, `Deno.cron`, or an opt-in in-process scheduler (`nodeAdapter({ scheduler: true })` / `bunAdapter({ scheduler: true })`). Cloudflare Pages has no cron triggers, so a schedule fails the build there.

  Output is unchanged for apps without these declarations.

- [#3662](https://github.com/pyreon/pyreon/pull/3662) [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server functions for `@pyreon/zero`: a route's `action` export (a `defineAction()`) now handles a plain HTML form POST to its page WITHOUT JavaScript — the server runs it, then answers `303 See Other` for a `redirect()` or re-renders the page with the result. New `<Form>` renders that form and enhances it to `fetch` when JavaScript runs; new `useSubmission(action)` exposes `pending`, the optimistic `input`, `result`, `status` and `error`, and re-runs the current route's loaders after a successful mutation (`revalidate: false` or a list of loader keys to target). New `fail(status, data)` returns an expected failure with its HTTP status. Page form posts share the actions endpoint's same-origin check, and every action request is now capped at 1 MiB (`createServer({ actions: { bodyLimit } })`, `413` above it). A build-time action manifest lets a fresh server answer any action (JSON endpoint or form post) by loading its module on demand — previously every action 404'd until a render had loaded its module. Form actions run the same way under `vite dev`, and dev SSR now passes the page query to the router (it rendered every page as if its query were empty). A `redirect()` from an action called directly now navigates instead of failing with 500.

  `@pyreon/router`: `router.revalidate()` now re-renders the current page with the fresh loader data; previously the data was refreshed but the leaf kept rendering the old `useLoaderData()` value.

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

- [#3658](https://github.com/pyreon/pyreon/pull/3658) [`92b8701`](https://github.com/pyreon/pyreon/commit/92b87011683004bcbb26641fd9a38dd0b0414a55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add signed cookie sessions (`@pyreon/zero/session`: `sessionMiddleware`, `getSession`, `useSession`, `requireUser`), preview / draft mode (`@pyreon/zero/preview`: `createPreviewHandler`, `previewMiddleware`, `isPreview`), and `reportWebVitals` (`@pyreon/zero/web-vitals`, plus `sendToBeacon` / `webVitalsEndpoint`).

  Any response that reads or writes the session is marked `Cache-Control: private, no-store` and is never ISR-cached, even with a custom `cacheKey`. `createISRHandler` bypasses its cache for preview-mode visitors, and `@pyreon/zero-content`'s `getCollection(name, { request })` includes drafts for a verified preview request.

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vercelAdapter()` defaults the SSR function to `nodejs22.x` (it was hardcoded to `nodejs20.x`, which reached end of life in April 2026) and accepts `vercelAdapter({ runtime })` to pin another version.

  Upgrade: manual — the Vercel function now runs on nodejs22.x; pin the old runtime with `vercelAdapter({ runtime })` only if the app cannot move off Node 20.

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

- [#3503](https://github.com/pyreon/pyreon/pull/3503) [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The nested SSR sub-build forwards the new `@pyreon/vite-plugin` `include`/`exclude` options, so an app that opts a module in or out of the JSX transform sees the same decision on both build passes.

- [#3768](https://github.com/pyreon/pyreon/pull/3768) [`ddf1cd6`](https://github.com/pyreon/pyreon/commit/ddf1cd6ab111ea756a2f76a524a1e2bc5c576e90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bound Google Fonts self-hosting to one 60-second download budget covering CSS and every font response body. Abort stalled requests, report the deadline, and use the existing CDN fallback so an unavailable provider cannot leave a build waiting indefinitely. Clear the deadline after completion and keep partial downloads out of the cache.

  Update the MCP API reference with the font download and fallback contract.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3753](https://github.com/pyreon/pyreon/pull/3753) [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh to latest. `@pyreon/dnd` moves to `@atlaskit/pragmatic-drag-and-drop` 4 and `-hitbox` 3 (the auto-scroll adapter already required core 4, so v3 core would have been installed twice). Runtime deps of the other packages move to their latest in-major releases (`oxc-parser` 0.152, `magic-string`, `@tanstack/query-*` 5.104, CodeMirror, tiptap, `yjs`, `sharp`, `vite`, …).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3776](https://github.com/pyreon/pyreon/pull/3776) [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Show a visible error when a loaded Example component fails to render, and keep sibling examples interactive.

  Mark generated static 404 pages so the client mounts the requested route instead of hydrating a fallback from a different route. This prevents duplicated 404 content and stale fallback loader data on catch-all and dynamic routes.

  Render the first resolved loader data for leaf routes without a pending component. Preserve the pending component's minimum display interval when configured.

  Add a diagnostic explaining first-loader data that remains empty on affected router versions, including the upgrade path.

- [#3075](https://github.com/pyreon/pyreon/pull/3075) [`0c77007`](https://github.com/pyreon/pyreon/commit/0c770074bd90515a3203bf41d1bd8bf5e3f01bef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): escape the JSON-LD `<script>` body in `jsonLd()` (XSS)

  `jsonLd(data)` interpolated `JSON.stringify(data)` straight into a
  `<script type="application/ld+json">…</script>` string. `JSON.stringify` does
  NOT escape `<`, so a field built from user / CMS / DB content — a product name,
  review body or article headline, i.e. the overwhelmingly common JSON-LD case —
  containing `</script>` (or `<!--` / `<script`) breaks out of the element and
  injects arbitrary markup into `<head>`. `jsonLd` is a public, documented helper
  whose returned string is meant to be embedded raw, so this was reachable
  reflected/stored XSS.

  The stringified JSON is now escaped with the same recipe the framework already
  uses for `stringifyLoaderData`: `<` → `<` (makes `</script`, `<!--` and
  `<script` unformable) plus U+2028 / U+2029 (valid in JSON strings but literal
  line terminators inside a script). Every escaped form parses back to the
  original under `JSON.parse`, so the structured data is byte-identical — only its
  serialized form is neutralized.

  The sibling `<script type="speculationrules">` embed (`injectSpeculationRules`)
  is built from a hardcoded object with no user input and is unaffected.

  Bisect-verified: reverting to the raw `JSON.stringify` makes a `</script>`
  payload produce two closing tags (the breakout); the test asserts exactly one.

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

- [#3621](https://github.com/pyreon/pyreon/pull/3621) [`b47e041`](https://github.com/pyreon/pyreon/commit/b47e041753e57fb38a26c1a57f15349c770c2727) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom` now fails loudly where it used to give a wrong answer.

  - A scan that finds no workspace packages exits 1 instead of reporting "fabric clean". Run from inside a member package, the error names the workspace root to scan instead.
  - Unknown or misspelled flags and `loom` config keys are errors with a did-you-mean. Options accept `--out site` as well as `--out=site`; before, the spaced form was read as the directory argument.
  - `--port` is validated. Without it, `loom dev` uses 5230 or the next free port instead of failing.
  - `loom dev` reports with the same settings `loom scan` resolves from `pyreon.config.*`, shows an error page when a rescan fails, and keeps its own Vite dependency cache so it no longer invalidates the project's.
  - `loom build` writes to `<dir>/loom-dist` by default, prints one line, and no longer ships `.vite/` or `_pyreon-ssg-paths.json`.
  - Added `--version` and `loom <command> --help`; the help now documents `dev` and `--port`. `loom scan | head` no longer prints an EPIPE stack trace.

  In `@pyreon/zero`, informational build output (the prerender line, the route-mode table, the build summary) now goes through Vite's logger and respects `logLevel`. The SSG server bundle's chunks use `.mjs` like its entry, so Node no longer asks you to add `"type": "module"` to your own `package.json`.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#3724](https://github.com/pyreon/pyreon/pull/3724) [`c9e2e3e`](https://github.com/pyreon/pyreon/commit/c9e2e3e44c5f1a1b00cdd2861b8b5bfa48cdded4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove the dead `[[redirects]] from = "/*" to = "/.netlify/functions/ssr"` rule from the Netlify adapter's `dist/netlify.toml` and from the root `netlify.toml` that `create-zero` scaffolds for SSR/ISR. The SSR function routes itself via `config.path = "/*"` (with `preferStatic: true`), and Netlify makes a function with a custom `path` unreachable at `/.netlify/functions/<name>`, so the rewrite pointed at nothing. Existing projects can delete that block from their `netlify.toml`; routing is unchanged either way.

- [#3718](https://github.com/pyreon/pyreon/pull/3718) [`f8d6aae`](https://github.com/pyreon/pyreon/commit/f8d6aae6083c37a4d4aecde91d51979a1d3a5694) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Netlify adapter (Node function, non-edge): two production SSR fixes, both reproduced under `netlify dev` against a real zero build.

  - `/` no longer serves the unrendered SSR template. The function is `preferStatic: true`, so Netlify served `publish/index.html` for `/`, and that file is the client template with `<!--pyreon-app-->` still empty. The adapter now leaves out an `index.html` that is still unrendered. A prerendered `/` is kept.
  - SSR pages now reference the hashed client entry. When Netlify bundles a function into one module (`netlify dev` always does, and a production build does with `node_bundler = "esbuild"`), the server bundle's `import.meta.url` read of `template.html` fails. Every page therefore fell back to the dev `/src/entry-client.ts` and never hydrated. The function now inlines the built template before dynamically importing the server bundle, as the Cloudflare adapter already does.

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

- [#3767](https://github.com/pyreon/pyreon/pull/3767) [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep private session and preview HTML out of the PWA offline cache, remove the legacy runtime cache on activation, and normalize preview redirects before allowing same-origin paths. Public navigation caching now requires an explicit `Cache-Control: public` response.

  Bound generated webhook request bodies to 1 MiB by default, with a configurable `bodyLimit` enforced on both declared length and streamed bytes before authentication or dispatch. Refuse inherited property names when selecting webhook schemas and handlers.

  Preserve optional member-read types in native computed values, distinguish nested Swift structs by their complete typed shape, and emit explicitly annotated zero-argument value helpers as native functions. Flatten array spreads in WebView JSON payloads, including empty and nested spread fragments, and preserve sibling CSS declarations when tagged templates contain CSS escapes without a cooked JavaScript value. Align the native validation stubs with SwiftUI border overlays and Compose per-side padding.

- [#3150](https://github.com/pyreon/pyreon/pull/3150) [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A malformed percent-escape in a URL no longer 500s an SSR app

  `decodeURIComponent` throws `URIError` on a lone `%`, `%zz`, or a truncated multi-byte escape. Every decode in `@pyreon/router`'s matcher is applied to attacker-supplied text — a path segment, a query key, a query value — and the matcher is reached PRE-AUTH from `router.preload` inside the SSR handler. So `GET /?q=%` was an unauthenticated 500 on every server-rendered Pyreon app: one character, no auth, and a STATIC route, because the QUERY parser decodes too and no dynamic parameter is needed.

  The matcher is a pure function with no HTTP context, so it cannot answer 400; an undecodable segment now resolves to its literal text, which keeps matching total and leaks nothing. Well-formed encoding is untouched (`/posts/a%20b` still yields `a b`) — this is a guard, not a retreat from decoding. A host that wants to reject malformed URLs should validate before routing.

  `@pyreon/zero`'s server-islands fragment endpoint (`GET /_pyreon/fragment/<name>`) had the same unguarded decode on the same pre-auth path; unlike the matcher it HAS a request context and already answers 400 for a malformed name, so a malformed escape joins that branch rather than falling through as raw text.

  The adapters (`bun.ts`) and `url-guard.ts` already guarded this, so the unguarded sites were an oversight rather than a policy.

- [#2931](https://github.com/pyreon/pyreon/pull/2931) [`f904416`](https://github.com/pyreon/pyreon/commit/f9044167f2716c658cc8b68fa2c1bde763ce328e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Wire the secure-context diagnostic into every gated hook, and correct which hooks are gated.

  `https()` shipped with the diagnostic wired into three hooks — `useGeolocation`, `useShare`, `useWakeLock` — while the docs and changeset said "hooks that need a secure context now explain why they are unavailable", which reads as all of them. Five were silent: `useDeviceMotion`, `useAudioRecorder`, `useBluetooth`, `useClipboard`, `useNotifications`. All eight now report the cause.

  The list itself was also wrong in the other direction. Three hooks were described as secure-context-gated and are not: `useCamera` uses an `<input type="file" capture>` picker, which works over plain HTTP; `useSpeech` uses `speechSynthesis`, which is not gated (only SpeechRecognition is); and `usePush` is host-driven, with the app owning the PushManager flow. Warning for those would send someone to configure TLS for a problem TLS cannot fix, so they are deliberately excluded.

  A new static test (`secure-context-coverage.test.ts`) asserts the coverage in both directions: every hook that accesses a gated API must call `warnIfInsecureContext` with its own name, and the check is keyed on the API ACCESS rather than a hook-name list, so a mention in a comment does not count. It has to be static — the diagnostic fires only when `isSecureContext === false`, and a happy-dom suite is always a secure context, so no behavioural test can distinguish a wired hook from an unwired one.

- [#2794](https://github.com/pyreon/pyreon/pull/2794) [`7255d9f`](https://github.com/pyreon/pyreon/commit/7255d9f9bf04eb4a2424c89de9e051ee0cd50937) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The build summary now reports how many pages actually prerendered, and says so loudly when some did not.

  It used to derive the count by walking `dist` for `.html` files. That is wrong in exactly the case that matters: when a route fails to prerender, its untouched client shell is still on disk, so it counts as a rendered page. A build that rendered four of five printed `○ 5 prerendered pages` and exited 0, while one of those "pages" was a 356-byte empty shell — the failure existed only in a `console.error` scrolled off above and in `dist/_pyreon-ssg-errors.json`, which nothing reads.

  The prerender pass now hands its real numbers to the summary, which reports the rendered count and, on failure, a line naming how many failed, where the errors are recorded, and the consequence — those URLs serve an empty page.

  Continuing past a failed path is unchanged and deliberate: one bad route should not kill a thousand-page build, which is what `ssg.onPathError` and the errors artifact are for. Reporting it as a success was never part of that bargain.

- [#3615](https://github.com/pyreon/pyreon/pull/3615) [`a693a0f`](https://github.com/pyreon/pyreon/commit/a693a0f606597896da19d91d65cd6b7dfa447ec2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): escape data written into SSG output files

  Four build outputs interpolated route or CMS data without escaping it for their format:

  - **`_redirects`** (Netlify / Cloudflare Pages) is one rule per line. A line break in a `redirect()` target or source, for example `if (post.redirectTo) throw redirect(post.redirectTo, 301)`, added a new rule, which could send every path to another site. Line terminators are now stripped: the format has no escape syntax.
  - **`_headers`** (`ssg.earlyHints`) has the same line-oriented format. A line break in a path could add a block that sets or removes response headers such as CSP. Stripped the same way.
  - **RSS `pubDate` / `lastBuildDate`**: an unparseable date is written as its raw input, and that value was not XML-escaped, so it could close the feed and add entries. It is now escaped like every other RSS field.
  - **Sitemap `<lastmod>`** was not escaped, while `<loc>` and the hreflang links beside it were. A data-derived `additionalPaths[].lastmod` could add `<url>` entries. It is now escaped.

- [#3069](https://github.com/pyreon/pyreon/pull/3069) [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - String-mode SSR no longer leaks CSS between requests. The styler's server rule buffer was never reset, so a page's `<style>` carried every rule an earlier request had inserted (ssr-showcase `/posts/1`: 2,850 B, then 12,710 B after one `/sections` request), and prerendered page CSS depended on prerender order. `runWithRequestContext` is now a styler request scope, render sites that hand out a cached class mark it used (`sheet.markUsed`), and module-level `keyframes` / static `createGlobalStyle` rules are emitted to every request. `ssg.cssMode: 'asset'` now writes one file per distinct rule set instead of linking every page to the first page's CSS.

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

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): match API routes most-specific first

  API routes were registered in directory-read order and the dispatcher uses the first match, so `api/[...path].ts` shadowed every other API route and `api/posts/[id].ts` handled `/api/posts/new`. Routes are now ordered by specificity, segment by segment from the left: a static segment wins over a dynamic one, which wins over a catch-all. The order no longer depends on the filesystem.

- [#3665](https://github.com/pyreon/pyreon/pull/3665) [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apps deployed under a `base` path now work in production.

  - `@pyreon/server`: `createHandler` accepts `base`. The per-request router now routes the base-stripped path and renders base-prefixed links. Before this, every page of a subpath deploy answered 404 while the unprefixed URL rendered.
  - `@pyreon/zero`: `createServer` passes `base` to the handler. Under `base`, API routes, the data endpoint, server islands and actions answer at their base-prefixed URLs. The data endpoint at `<base>/_pyreon/data` now runs the target page's route middleware; it used to skip it. The node and bun adapter servers strip `base` before serving static files, so `<base>/assets/*` returns JavaScript instead of a page.

  Upgrade: none

- [#3654](https://github.com/pyreon/pyreon/pull/3654) [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/zero` (images): optimized image files are named `<name>-<hash>-<width>.<format>`. They were unhashed while served with year-long `immutable` caching, so a changed image stayed stale in browsers, and two images with the same file name in different folders overwrote each other. Variants now encode concurrently, are cached across builds in `node_modules/.cache/pyreon-zero-images/`, go straight to the bundle instead of through a temp file in the output directory, and widths that clamp to the source width produce one file instead of duplicates. A variant that fails to encode still falls back to the original bytes, but now logs which image and format failed.
  - `@pyreon/compiler` / `@pyreon/zero`: route parameters may contain hyphens. `[post-id].tsx` used to be treated as a static segment, so the page was only reachable at the literal URL `/posts/[post-id]`.
  - `@pyreon/zero-content`: heading ids keep letters from every script. A CJK heading got an empty id and Czech `Úvod` became `vod`; now they get `入门` and `úvod`. A heading with no letters or digits gets `section` (numbered when repeated) instead of an empty id.

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): give server actions the same id in the client and server bundles

  `defineAction` generated a random id each time its module was evaluated, so the client bundle and the server bundle carried different ids and every client call returned 404. Zero's Vite plugin now derives each action's id at build time from the defining module's path and the name the action is assigned to. The id is the same in both bundles, in dev, and across HMR, which also stops HMR from adding a new registry entry on every edit.

  The plugin also removes the handler from the client bundle, together with imports that only the handler used, so server-only code (a database client, secrets read in the handler) is no longer shipped to the browser.

  `defineAction` now requires `zero()` in the Vite config. Without it, a call in the browser throws in production and warns once in development. Server-only use, such as tests, still works without the plugin.

- [#3711](https://github.com/pyreon/pyreon/pull/3711) [`ffeea88`](https://github.com/pyreon/pyreon/commit/ffeea88b0ca39a8f0a1eb70051ba994ac15d8f9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Serve `public/` files as files on the Netlify Edge, Vercel and Cloudflare deploys. The adapters carved out only a hardcoded list (`/favicon.*`, `/robots.txt`, `/sitemap.xml`, `/site.webmanifest`), so any other file in `public/` — `humans.txt`, `og.png`, `/.well-known/security.txt` — reached the SSR function and came back as a server-rendered HTML page with status 200. On Netlify Edge, which runs before static files, even `robots.txt` did. The adapters now enumerate the client output at build time: Netlify Edge excludes each file from the edge function, Vercel routes each to `static/` before the SSR catch-all, and Cloudflare excludes them in `_routes.json` (within its 100-rule limit) while the worker serves any it still receives from `env.ASSETS`.

  The node and deno standalone runners now serve `.txt`, `.xml`, `.webp`, `.avif`, `.gif`, `.map`, `.wasm` and other common `public/` types with a real content type instead of `application/octet-stream`.

- [#3514](https://github.com/pyreon/pyreon/pull/3514) [`91d798e`](https://github.com/pyreon/pyreon/commit/91d798e7971c9e96c4c11070ea9843309fdee8ed) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three request-handling security fixes.

  **Server-action CSRF: compare ORIGINS, not prefixes.** `createActionMiddleware`
  matched the `Origin` / `Referer` header with `startsWith`, so any origin merely
  beginning with the request's own passed — `https://app.example.com.evil.net`,
  `https://app.example.comevil.net`, `https://app.example.com@evil.net`. The
  `corsOrigins` allowlist had the same defect. The header is now parsed and its
  origin compared by equality (a `Referer` reduced to its origin first); an
  unparseable header is rejected. `corsOrigins` entries are normalized to their origin at
  construction (so a trailing slash or an explicit default port still works)
  and then matched exactly; an unparseable entry is dropped with a warning
  instead of silently matching nothing. The JSDoc no longer says STARTS-WITH.

  **Rate limiting: `X-Forwarded-For` is only read when a proxy is declared.** The
  default key took the header's first entry, which is the caller's own claim: a
  rotating header bypassed the limit entirely, and a prepended victim address
  exhausted the victim's bucket. New `trustProxy?: boolean | number` option —
  `false` (default) reads no forwarded header at all, `true` takes the last entry,
  `n` the n-th from the right. Without it the limiter uses
  `ctx.locals.remoteAddress` when a host adapter supplies it, else one shared
  bucket plus a once-per-process warning naming the option.

  **Server actions no longer return a handler's error message to the client in
  production.** A throw returned `err.message` verbatim (connection strings,
  credentials, internal hostnames). Production now returns a generic message;
  the real error is still logged, and the detail is kept outside production.

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): detect route exports with a real parser

  Route files are now read with `oxc-parser` to find their `loader`, `guard`, `meta`, `renderMode`, `middleware`, `revalidate` and other exports. The previous character scanner treated every quote as the start of a string, so an apostrophe in JSX text (`<p>Don't miss</p>`) or a quote in a regex (`/'/g`) hid every export after it: the route lost its loader, guard or render mode without any error. Its type-assertion stripper also cut a `meta` string containing `(` in half (`'Known as the sad face :('`), which made the generated routes module a syntax error.

  New forms are recognised as well: `export * as NAME from`, destructured exports, and `.ts` files using `<T>value` casts. Type-only exports are ignored. `as const` and `satisfies` are removed from captured literals at any depth, not only at the top level. `oxc-parser` is now a direct dependency (it was already installed through `@pyreon/compiler`).

- [#3671](https://github.com/pyreon/pyreon/pull/3671) [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: a `zero()` build renders `mode: 'ssr'` buffered by default (`ssr.mode: 'string'`); the manifest and zero guide wrongly said it streams by default.

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): insert rendered pages into the HTML template verbatim

  The build-time template injector (SSG pages, the 404 page, SPA shells) and the dev SSR path inserted the rendered page, head tags and loader JSON with a string replacement, so `$$`, `$&`, `` $` `` and `$'` in the content were treated as replacement patterns. A page containing `cost $$5 and $' tail` rendered `cost $5 and` followed by a copy of the rest of the template. Both paths now use replacer functions, so the content is inserted exactly as rendered.

- [#3462](https://github.com/pyreon/pyreon/pull/3462) [`c9043d8`](https://github.com/pyreon/pyreon/commit/c9043d82a4f2902c404e26e934ea5e2f68e97bfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Point `x-default` hreflang at the default locale's real URL

  Under `strategy: 'prefix'` every route is served under a locale segment —
  `expandRoutesForLocales` emits no unprefixed form at all — but `<Meta>` still
  generated `x-default` from the bare path. `x-default` is precisely the URL a
  crawler serves to a visitor whose language matches no alternate, so it was
  pointing at a page the build never produced.

  It is now derived from the default locale's own alternate, so the two can no
  longer disagree. `prefix-except-default` is unaffected: the default locale IS
  served unprefixed there, and the emitted value is unchanged.

- Updated dependencies [[`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404), [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`890f785`](https://github.com/pyreon/pyreon/commit/890f785acfeaed76836d925a2ff61e5169b97789), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123), [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d), [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd), [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`a6e9c1a`](https://github.com/pyreon/pyreon/commit/a6e9c1a428aaec7de6d6ecd76e7601d2c7f41b48), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`bdee35d`](https://github.com/pyreon/pyreon/commit/bdee35d2915b34a31dbf3a7e184bccaf4a014a07), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`71fbf23`](https://github.com/pyreon/pyreon/commit/71fbf23042b7ae852817dfa83ebecf1c9c85cca8), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ce819ca`](https://github.com/pyreon/pyreon/commit/ce819cadd41f50af25200da1cc130a35c52ab523), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2), [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`5b93f4c`](https://github.com/pyreon/pyreon/commit/5b93f4cb70a6e210325aca3c79678b62383bc773), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`b0761a2`](https://github.com/pyreon/pyreon/commit/b0761a24e1a27e66eb7daed9bb53aeed693bd30b), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`0e434c8`](https://github.com/pyreon/pyreon/commit/0e434c89a2d317a2862d56cc8d1e623a68d9b332), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`80e2ce2`](https://github.com/pyreon/pyreon/commit/80e2ce2a77551338b3bf58c5bb6ef88236e5e285), [`6b84f8a`](https://github.com/pyreon/pyreon/commit/6b84f8aeca2303abb29e4a70b35cc664f790d256), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201), [`02905e4`](https://github.com/pyreon/pyreon/commit/02905e41eaaaf204e181abc7f8879093bb47dccf), [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`9dafed7`](https://github.com/pyreon/pyreon/commit/9dafed7a5238c057c44c00dcff3b56044f16dfa8), [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733), [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`ba24de3`](https://github.com/pyreon/pyreon/commit/ba24de3274c315abf9f3f6c90ebe38e8390090bb), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e), [`1339dbc`](https://github.com/pyreon/pyreon/commit/1339dbc85dc7e3fd87493932dde724cee59fbaac)]:
  - @pyreon/compiler@0.52.0
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/runtime-server@0.52.0
  - @pyreon/router@0.52.0
  - @pyreon/server@0.52.0
  - @pyreon/vite-plugin@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/head@0.52.0
  - @pyreon/sized-map@0.52.0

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
  - @pyreon/vite-plugin@0.51.0
  - @pyreon/runtime-dom@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/compiler@0.51.0
  - @pyreon/runtime-server@0.51.0
  - @pyreon/core@0.51.0
  - @pyreon/head@0.51.0
  - @pyreon/router@0.51.0
  - @pyreon/server@0.51.0
  - @pyreon/sized-map@0.51.0

## 0.50.0

### Minor Changes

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

### Patch Changes

- [#2417](https://github.com/pyreon/pyreon/pull/2417) [`83d1c0d`](https://github.com/pyreon/pyreon/commit/83d1c0d2a6b93285a441438c148a7d214a91c9d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - chore: dependency-hygiene fixes from the workspace dependency audit

  Declared-vs-actual dependency audit across all 88 workspace packages. No
  runtime behavior changes — every fix removes or reclassifies a dependency the
  package's shipped code never imports:

  - `@pyreon/zero`: removed unused `@pyreon/meta` dependency (legacy from the
    initial monorepo migration; zero mentions in the package).
  - `@pyreon/zero-cli`: removed unused `@pyreon/server` dependency (the CLI
    delegates to `@pyreon/cli` via dynamic import and to `@pyreon/create-zero`
    via template-path resolution — both kept; `server` was never referenced).
  - `@pyreon/document-primitives`: removed unused `@pyreon/styler` +
    `@pyreon/ui-core` dependencies (its rocketstyle dependency declares its own).
  - `@pyreon/coolgrid`: moved `@pyreon/styler` to devDependencies (only its
    browser test imports it; prod src uses core/ui-core/unistyle).
  - `@pyreon/typescript`: `@pyreon/core` dependency now uses the workspace
    protocol (`workspace:^`) instead of the pinned `>=0.13.0` range — consistent
    with every other inter-package dependency; the fixed-group release keeps the
    published range aligned with the sibling core release.

  (Private packages fixed in the same pass, no changeset needed: `ui-components`
  dropped unused `hooks`/`styler` + moved test-only `ui-core` to devDeps;
  `ui-primitives` dropped unused `elements`.)

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7), [`6029da4`](https://github.com/pyreon/pyreon/commit/6029da41bae4a4f52140cba939d778e079c89fee), [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7)]:
  - @pyreon/core@0.50.0
  - @pyreon/compiler@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/vite-plugin@0.50.0
  - @pyreon/head@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/router@0.50.0
  - @pyreon/runtime-server@0.50.0
  - @pyreon/server@0.50.0
  - @pyreon/sized-map@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/compiler@0.49.0
  - @pyreon/head@0.49.0
  - @pyreon/router@0.49.0
  - @pyreon/runtime-server@0.49.0
  - @pyreon/server@0.49.0
  - @pyreon/meta@0.49.0
  - @pyreon/vite-plugin@0.49.0
  - @pyreon/reactivity@0.49.0
  - @pyreon/sized-map@0.49.0

## 0.48.0

### Minor Changes

- [#2370](https://github.com/pyreon/pyreon/pull/2370) [`98b3726`](https://github.com/pyreon/pyreon/commit/98b3726a9f86caf160de6ebc2c175e2bae2cbb77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Branded end-of-build summary. Every production build now ends with an overview of what it actually produced — after the SSG prerender, SSR bundle, and deploy-adapter staging finish: client assets with raw + gzip sizes (entry chunks marked, sorted by gzip cost, long tails collapsed), per-kind totals, the server bundle, prerendered page count, and wall-clock time — in the Pyreon ember palette, degrading truecolor → 16-color → plain (`NO_COLOR`, non-TTY, `TERM=dumb` respected; `FORCE_COLOR` opts back in). The per-route mode table is colorized in the same palette. Informational only (can never fail a build), prints exactly once per top-level build (inner sub-builds stay silent), and `zero({ buildSummary: false })` opts out.

### Patch Changes

- Updated dependencies [[`9b3fda4`](https://github.com/pyreon/pyreon/commit/9b3fda40b3c1e107475d3f15020f8ac73ba5977d), [`0ba8da3`](https://github.com/pyreon/pyreon/commit/0ba8da3c22bdf722b5f6a6aea11ee7a9e53a2e7d), [`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`c3dab73`](https://github.com/pyreon/pyreon/commit/c3dab7368cb22ea2229b5d5a03e7f86b94098cd6), [`c1f398a`](https://github.com/pyreon/pyreon/commit/c1f398aff02411a49c922902be7721a253ba2443), [`068754c`](https://github.com/pyreon/pyreon/commit/068754caba2fbea93a794342f6d6ccdf87d047c1), [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789), [`bf97dfa`](https://github.com/pyreon/pyreon/commit/bf97dfa0f6f0f7f341625a4a4d14bf100e869163), [`a2504ff`](https://github.com/pyreon/pyreon/commit/a2504ff1f60151be605159aa0fd9d5692a879535), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/compiler@0.48.0
  - @pyreon/router@0.48.0
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/head@0.48.0
  - @pyreon/runtime-server@0.48.0
  - @pyreon/server@0.48.0
  - @pyreon/vite-plugin@0.48.0
  - @pyreon/meta@0.48.0
  - @pyreon/sized-map@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715), [`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/core@0.47.0
  - @pyreon/compiler@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/meta@0.47.0
  - @pyreon/head@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/router@0.47.0
  - @pyreon/runtime-server@0.47.0
  - @pyreon/server@0.47.0
  - @pyreon/vite-plugin@0.47.0
  - @pyreon/sized-map@0.47.0

## 0.46.0

### Patch Changes

- [#2252](https://github.com/pyreon/pyreon/pull/2252) [`b55d3c4`](https://github.com/pyreon/pyreon/commit/b55d3c405195d64586a284cb7dc3c3b144a36a70) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(server,head): thread the per-request CSP nonce onto every SSR-emitted inline tag

  `cspMiddleware` + `useNonce` generated a per-request nonce and put it in the CSP header, but the nonce never reached the inline tags the SSR pipeline emits — so a strict nonce-based CSP (`script-src`/`style-src 'nonce-…'`, no `'unsafe-inline'`) blocked the loader-data hydration script (→ `useLoaderData()` undefined after hydration) and every CSS-in-JS `<style>` (→ unstyled page). The header promised CSP support the render didn't deliver.

  Now the nonce threads end-to-end from the single string-mode choke point:

  - **`renderPage`** reads `useRequestLocals().cspNonce` once (already inside the request context) and stamps it on the loader-data + store-state inline `<script>`s, forwards it to `collectStyles(nonce)` (styler `<style>`), and passes `renderWithHead(app, { nonce })` (head-injected `<script>`/`<style>`).
  - **`@pyreon/head`**: `renderWithHead(app, { nonce })` / `serializeHead(tags, titleTemplate, nonce)` stamp the nonce on inline `<script>`/`<style>` tags (a user-supplied `nonce` on a tag wins; `<meta>`/`<link>` are never nonced). Wires the previously-declared-but-dead `HeadContext.nonce` intent.
  - **`collectStyles`** signature widened to `(nonce?: string) => string` (backward-compatible optional param); zero's SSG styler wiring forwards it.

  Lower packages stay decoupled — they _accept_ a nonce, never read request state. Everything is backward-compatible: no nonce (SSG build / no-CSP) → no attribute → byte-identical output. The client styler already inherits the nonce from the reused SSR `<style>` (`.nonce` IDL property; PR [#2173](https://github.com/pyreon/pyreon/issues/2173)). **Fundamental limits (documented):** SSG/SPA can't carry a per-request nonce (use hash-based CSP); the client-entry `<script src>` relies on `script-src 'self'` (a `'strict-dynamic'` setup needs a separate template nonce). Streaming `renderToStream` nonce threading is a tracked follow-on.

- [#2245](https://github.com/pyreon/pyreon/pull/2245) [`6164409`](https://github.com/pyreon/pyreon/commit/6164409767c2b7a9668a004ab085406ae8e2178b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): route prefetch injected `rel="modulepreload"` at the route path → strict-MIME error on every hovered link

  `<Link>` / `useLink` / `createLink` / `prefetchRoute`'s hover + viewport prefetch (`doPrefetch`) injected `<link rel="modulepreload" href={routePath}>`. The href is the navigation PATH, which an SSR server returns as `text/html`, so the browser fetched it as a module script and logged `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"` on **every** hovered link — plus a wasted HTML round-trip. Navigation still worked (the real chunk loads via the router's lazy loader on nav), so it was cosmetic-but-noisy, in dev and any SSR deployment.

  The chunk is now warmed correctly through the router's own lazy loader: `router.preload(path, undefined, { skipLoaders: true })` imports the real Vite-resolved chunk into the component cache (code only — no loader/data side effects on hover), always the correct chunk URL. Only the valid `rel="prefetch" as="document"` document hint is injected. `@pyreon/router` now exports `getActiveRouter` / `setActiveRouter` (the standalone `prefetchRoute` resolves the active router the same way the hooks do).

- Updated dependencies [[`b55d3c4`](https://github.com/pyreon/pyreon/commit/b55d3c405195d64586a284cb7dc3c3b144a36a70), [`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`f807c5e`](https://github.com/pyreon/pyreon/commit/f807c5e4e1f64da2a1786b1c3578861c77749d8d), [`cfb2862`](https://github.com/pyreon/pyreon/commit/cfb2862480f48fa3eeaf647e17e25c70e8bb5a3d), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`33d9b55`](https://github.com/pyreon/pyreon/commit/33d9b555bb501b4341c1c5cc92400b162323ced5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`1d73037`](https://github.com/pyreon/pyreon/commit/1d730373c9adcbeef3a6575e7af199f27e69c7bd), [`c213e8c`](https://github.com/pyreon/pyreon/commit/c213e8c51b896a340690e0f273ca08feb34114dc), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`6164409`](https://github.com/pyreon/pyreon/commit/6164409767c2b7a9668a004ab085406ae8e2178b)]:
  - @pyreon/server@0.46.0
  - @pyreon/head@0.46.0
  - @pyreon/compiler@0.46.0
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/router@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/runtime-server@0.46.0
  - @pyreon/vite-plugin@0.46.0
  - @pyreon/core@0.46.0
  - @pyreon/meta@0.46.0
  - @pyreon/sized-map@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`14a78e6`](https://github.com/pyreon/pyreon/commit/14a78e6a28139c4b2af62f338a5e8533f73a96a8), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/compiler@0.45.0
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/meta@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/head@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/router@0.45.0
  - @pyreon/runtime-server@0.45.0
  - @pyreon/server@0.45.0
  - @pyreon/vite-plugin@0.45.0
  - @pyreon/sized-map@0.45.0

## 0.44.0

### Minor Changes

- [#2160](https://github.com/pyreon/pyreon/pull/2160) [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Vercel deploys now actually serve the SSR function (and SSG cache headers).** Vercel's Build Output API v3 is auto-detected ONLY at `<projectRoot>/.vercel/output` — `vercelAdapter` was writing the tree inside the build `outDir` (`dist/.vercel/output`), where Vercel never looks. The SSR function was therefore never discovered (dynamic routes 404 / fell through to static), and the SSG variant's `config.json` was a dead file whose long-cache `assets` routes never applied.

  - `AdapterBuildOptions` gains a **required** `projectRoot: string` (Vite's resolved `root`) on both the `ssr` and `ssg` variants — required, not optional-with-fallback, so TypeScript rejects an omission at the call site and the bug can't silently reappear. Threaded from both invocation sites (`ssrPlugin` + `ssgPlugin`).
  - `vercelAdapter` anchors `.vercel/output` at `projectRoot`, keyed off the shared `VERCEL_ADAPTER_OUTPUT` contract constants. The SSG branch copies (never moves — `materialize`) the prerendered dist into `.vercel/output/static/`, so the original `outDir` stays intact for `vite preview` and user post-build steps.
  - Every other adapter (node/bun/netlify/cloudflare/static) is unchanged: they stage entirely inside `outDir` and never read `projectRoot`.

  Bisect-verified: anchoring reverted to `outDir` → the two project-root specs fail; restored → 76/76 adapter tests (incl. spawn-and-curl runtime contracts). zero 1653 · create-zero 102 · zero-cli 19 · verify-modes 27/27.

### Patch Changes

- [#2184](https://github.com/pyreon/pyreon/pull/2184) [`9ef1b14`](https://github.com/pyreon/pyreon/commit/9ef1b1422313b49a020b7deb1ffa0871a5cc012a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: harden user-controlled-key parsers against property injection (CodeQL `js/remote-property-injection`)

  `parseQuery`/`parseQueryMulti` (`@pyreon/router`) write user-controlled query KEYS into the result, and `parseCookies` (`@pyreon/zero` i18n routing) writes client-controlled cookie NAMES — a plain `{}` result let `?__proto__=…` / `Cookie: constructor=…` reach inherited prototype slots. All three now build a **null-prototype** result object (`Object.create(null)`, the `qs`/`query-string` standard), so every user key is a plain own data property: prototype/property injection is structurally impossible, and `?__proto__=x` becomes a retrievable own key rather than a `Object.prototype`-shadowing footgun. Public return types (`Record<string, …>`) are unchanged; consumer access (`q[key]`, `key in q`, `Object.keys`, spread) is unaffected. Regression-locked + bisect-verified in both packages.

- [#2160](https://github.com/pyreon/pyreon/pull/2160) [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(create-zero): scaffolded deploy configs now match the adapters' actual output paths (shared contract + drift-proof test)

  The scaffolder's deploy configs hardcoded paths no `@pyreon/zero` adapter has ever emitted — every scaffolded node/bun/netlify deploy was broken from inception:

  - **node/bun Dockerfiles** ran `dist/server.js`; the adapters emit `dist/index.js` (node) / `dist/index.ts` (bun). Fixed (`CMD ["node", "dist/index.js"]` / `CMD ["bun", "dist/index.ts"]`), and the runtime stage no longer copies `node_modules` + root `package.json` — the adapter's `dist/` tree is self-contained (SSR bundle externals are `node:*` builtins only).
  - **`netlify.toml`** published `dist` with functions at `dist/.netlify/functions` and a redirect to a function named `server`; the netlify adapter stages the client into `dist/publish`, the function into `dist/netlify/functions`, and names it `ssr`. The file is now **generated per render mode**: SSR/ISR → `publish = "dist/publish"` + `[functions] directory = "dist/netlify/functions"` + redirect to `/.netlify/functions/ssr`; SSG → `publish = "dist"` (the prerendered root); SPA → `publish = "dist"` + the standard SPA fallback rewrite.
  - **cloudflare**: the scaffolded root `_routes.json` is removed — Cloudflare Pages reads `_routes.json` from the deploy output dir (`pages_build_output_dir = "dist"`), where the adapter writes the authoritative one; the root copy was dead weight with misleading content (`exclude: ["/build/*"]`). `wrangler.toml` verified correct and locked.
  - **vercel**: `vercel.json` (`outputDirectory: "dist"`) verified + locked. Known limitation (disclosed, tracked): the adapter stages the Build Output API tree INSIDE `dist/.vercel/output`, but Vercel only auto-detects it at the project root — so the scaffolded config deploys `dist` statically and the SSR function isn't reachable without a manual copy; fixing that requires the adapter to learn the project root.

  `@pyreon/zero` now exports the adapter **output-path contract** (`NODE_ADAPTER_OUTPUT` / `BUN_ADAPTER_OUTPUT` / `NETLIFY_ADAPTER_OUTPUT` / `CLOUDFLARE_ADAPTER_OUTPUT` / `VERCEL_ADAPTER_OUTPUT` from `@pyreon/zero/server`); the adapters build their staging paths from it, and `create-zero`'s new `adapter-contract.test.ts` runs every scaffolder `apply()` and asserts the written configs against the same constants — drift on either side fails the test. Also fixed: the netlify adapter's emitted `dist/netlify.toml` no longer carries a `conditions = {Role = [...]}` clause on its SSR redirect (a role-gated rewrite would have gated SSR behind Netlify JWT roles), and the blog template README's stale `dist/client/` output path is now `dist/`.

  Note: the values encode the plugin-owned `zero build` layout (adapter artifacts staged into the one `dist/` tree).

- [#2154](https://github.com/pyreon/pyreon/pull/2154) [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Single-source the zero fs-route convention + island-name derivation — the project scanner reports what zero actually serves.

  `@pyreon/compiler`'s project scanner (`generateContext` — behind `pyreon context` and the MCP `get_routes`/`get_components` tools) carried comment-synced copies of `@pyreon/zero`'s fs-route functions that had diverged at birth: it accepted `api/` at ANY depth (zero's `isApiRoute` requires the top-level `api/` prefix, so a nested `posts/api/x.ts` was reported as an API route zero never serves), invented API routes for method-handler `.ts` files outside `api/` (zero registers those as page routes), and reported auto-named islands under their bare binding name (`Widget`) instead of the actual registry name (`Widget$<fnv1a6(relPath)>`).

  The convention now has ONE home:

  - New pure subpath `@pyreon/compiler/fs-route-convention` — `filePathToUrlPath`, `isApiRoute`, `apiFilePathToPattern`, `ROUTE_EXTENSIONS`, `SPECIAL_ROUTE_FILES`, `stripRouteExtension` (byte-behavior-identical ports of zero's originals; no `typescript` cold-load). `@pyreon/zero`'s `fs-router.ts`/`api-routes.ts` re-export it; identity parity tests lock against a local copy ever being reintroduced.
  - New `@pyreon/compiler` exports `deriveIslandName` / `fnv1a6` / `islandRelPath` — the island auto-name derivation, re-exported by `@pyreon/vite-plugin`'s `island-auto-name.ts` (identity-locked) and used by the scanner so reported island names match the hydration registry.
  - Scanner fixes: nested `<dir>/api/*.ts` and method-handler `.ts` outside `api/` are reported as page routes (zero parity); auto-named islands carry the derived registry name; a bindingless nameless `island()`'s basename fallback is documented as a placeholder, not a registry name.

- [#2155](https://github.com/pyreon/pyreon/pull/2155) [`550508c`](https://github.com/pyreon/pyreon/commit/550508ce30be3dbf1a93c9069b542e37237fca39) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero-cli): `zero build` is now ONE `vite build` — the zero plugin owns the whole pipeline (single SSR post-step owner, loud failures)

  `zero build` previously ran a SECOND owner on top of the `zero()` plugin's battle-tested post-step: its own `vite build --ssr` pass to `dist/server`, its own prerender pass, and its own `adapter.build()` into `dist/output` — each wrapped in a bare swallow-all `catch`. Consequences: the SSR bundle was built twice into divergent trees (up to four copies of `entry-server.js`), the deployed `dist/output` server bundle was staged **without** `template.html` (it fell back to the dev template + `/src/entry-client.ts`, so pages server-rendered but never hydrated in production), zero-config apps (no user `src/entry-server.ts`) got **no** server bundle at the documented location at all, and every one of those failures was swallowed into a green "Build completed".

  Now:

  - `zero build` runs exactly one `vite build`; the plugin chain owns client bundle, SSR/ISR server bundle + `dist/server/template.html`, SSG prerendering, and deploy-adapter staging into the one `dist/` tree (`node dist/index.js` for the node adapter). `dist/output` and the CLI's duplicate passes are gone.
  - **Breaking (pre-1.0):** the `--mode` CLI flag is removed — the render mode comes from `zero({ mode })` in `vite.config.ts` (the flag never reached the plugin instances; it only gated the CLI's now-deleted duplicate passes).
  - An **explicitly configured** adapter (`zero({ adapter })`) whose `build()` throws now **fails the build** (SSR/ISR and SSG modes); auto-selected adapters remain non-fatal with a console error — the server bundle itself is still usable.
  - The SSR/SSG plugins' inner-build recursion flags moved to one shared module (`build-flags.ts`); a flag **leaked** in from a parent process/shell (which silently disabled the whole post-step) now prints a one-line notice, and both plugins silently no-op on user-invoked server-target builds (`vite build --ssr`).
  - `zero preview` serves `dist/client/` when a node/bun-adapter build staged it, otherwise the project's `build.outDir` (previously-documented `dist/client` layouts keep working).

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`57808e6`](https://github.com/pyreon/pyreon/commit/57808e65d9b2d9823b0b054d0af0371cde078e85), [`28fbd77`](https://github.com/pyreon/pyreon/commit/28fbd7799f015503d45c8642d8822bff64e9e155), [`9ef1b14`](https://github.com/pyreon/pyreon/commit/9ef1b1422313b49a020b7deb1ffa0871a5cc012a), [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/compiler@0.44.0
  - @pyreon/router@0.44.0
  - @pyreon/vite-plugin@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/head@0.44.0
  - @pyreon/server@0.44.0
  - @pyreon/meta@0.44.0
  - @pyreon/core@0.44.0
  - @pyreon/runtime-server@0.44.0
  - @pyreon/sized-map@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.43.1
  - @pyreon/router@0.43.1
  - @pyreon/runtime-server@0.43.1
  - @pyreon/server@0.43.1
  - @pyreon/vite-plugin@0.43.1
  - @pyreon/meta@0.43.1
  - @pyreon/sized-map@0.43.1

## 0.43.0

### Minor Changes

- [#2139](https://github.com/pyreon/pyreon/pull/2139) [`cbefb07`](https://github.com/pyreon/pyreon/commit/cbefb0742e123484be6e158cfeb16c28d0d5deb9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two `@pyreon/zero` fixes:

  - **Server-only APIs are no longer re-exported (as throwing stubs) from the client-safe `@pyreon/zero` entry — import them from their subpaths.** `createServer`, `faviconPlugin`, `seoPlugin`, `defineConfig`, `validateEnv`, `ogImagePlugin`, and `aiPlugin` were re-exported from the main barrel as `(..._: unknown[]) => never` stubs that threw only at RUNTIME — so `import { createServer } from '@pyreon/zero'; createServer(cfg)` typechecked cleanly through `tsc`/`zero dev`/e2e and only crashed the built server at boot (a prod-crashing deployable shipped with every check green). The stubs are now DELETED: each symbol lives only on its subpath (`@pyreon/zero/server`, `/favicon`, `/seo`, `/config`, `/env`, `/og-image`, `/ai`). Importing one from the main entry is now a structural compile error (`TS2305: '@pyreon/zero' has no exported member '<name>'`) instead of a runtime throw, and no server-stub code reaches the client bundle. **Breaking (intentional):** code that imported one of these from `@pyreon/zero` must switch to the subpath.

  - **`zero build` no longer logs a misleading "Skipping SSR build … index.html not found" during its dedicated server build.** The CLI runs a client build (→ `dist/client`) and then a `vite build --ssr` server build (→ `dist/server`); the SSR post-step plugin fired during the server build too, probed `dist/server/index.html` (which a server-only build never produces), and printed a scary warning followed by a green "Build completed" — a success-with-a-hole. The plugin now silently no-ops on a server-target build (`build.ssr` set), which has no client assets to post-process. The client-build pass (and raw `vite build` SSR) is unaffected.

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/head@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/router@0.43.0
  - @pyreon/runtime-dom@0.43.0
  - @pyreon/runtime-server@0.43.0
  - @pyreon/server@0.43.0
  - @pyreon/vite-plugin@0.43.0
  - @pyreon/meta@0.43.0
  - @pyreon/sized-map@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/vite-plugin@0.42.0
  - @pyreon/meta@0.42.0
  - @pyreon/head@0.42.0
  - @pyreon/router@0.42.0
  - @pyreon/server@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0
  - @pyreon/runtime-server@0.42.0
  - @pyreon/sized-map@0.42.0

## 0.41.2

### Patch Changes

- [#2112](https://github.com/pyreon/pyreon/pull/2112) [`93ee46b`](https://github.com/pyreon/pyreon/commit/93ee46b03f7c13a55abd018ec27376b2b722dbea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ env })` build-gate failures now name the `ZERO_PUBLIC_` prefix fix. A missing public var previously failed with a bare "required but not set", which is confusing when the var IS set but without the prefix (so it stays private and never reaches the gate). The message now spells out that public vars need the `ZERO_PUBLIC_` prefix in `.env` and secrets belong in server-side `validateEnv()`.

- [#2113](https://github.com/pyreon/pyreon/pull/2113) [`55195ff`](https://github.com/pyreon/pyreon/commit/55195ff78e4a7e0a51af676211cc53ac880ad9d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): SSR post-step no longer emits a spurious "Skipping SSR build" warning during the SSG prerender sub-build. In `mode: 'ssr' | 'isr'`, the SSG plugin runs a nested prerender build to `<dist>/.zero-ssg-server` (which has no client `index.html`); the SSR plugin's `closeBundle` fired there and warned `[zero:ssr] Skipping SSR build — …/.zero-ssg-server/index.html not found`, even though the real (outer) SSR build succeeds and produces `dist/server/entry-server.js`. The ssg-plugin already skipped on the SSR flag; this makes the guard symmetric (ssr-plugin now also skips on `PYREON_ZERO_SSG_INNER_BUILD`). Reproduced + verified on the default `examples/ssr-showcase` build.

- Updated dependencies []:
  - @pyreon/head@0.41.2
  - @pyreon/router@0.41.2
  - @pyreon/runtime-server@0.41.2
  - @pyreon/server@0.41.2
  - @pyreon/vite-plugin@0.41.2
  - @pyreon/meta@0.41.2
  - @pyreon/sized-map@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.41.1
  - @pyreon/router@0.41.1
  - @pyreon/runtime-server@0.41.1
  - @pyreon/server@0.41.1
  - @pyreon/vite-plugin@0.41.1
  - @pyreon/meta@0.41.1
  - @pyreon/sized-map@0.41.1

## 0.41.0

### Minor Changes

- [#2104](https://github.com/pyreon/pyreon/pull/2104) [`850a76d`](https://github.com/pyreon/pyreon/commit/850a76d33296059ff9c0d03d12c8092208b3bf81) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a `zero({ env })` build-time gate for public env vars.

  Declare your public (`ZERO_PUBLIC_*`) env schema in the plugin config and the
  **build fails** when a declared var is missing or invalid — so you catch "forgot
  to set `ZERO_PUBLIC_API_URL`" before it ships to the browser as `undefined`. In
  dev it warns instead (an incomplete local `.env` doesn't block iteration).

  ```ts
  zero({ env: { API_URL: url(), ANALYTICS_ID: String } })
  ```

  Keys are un-prefixed (matching `publicEnv()`); values are any env schema entry
  (a default, `String`/`Number`/`Boolean`, `url()`/`oneOf()`, or a Standard
  Schema). This is the safety net for the "works in dev, undefined in prod" trap.

- [#2101](https://github.com/pyreon/pyreon/pull/2101) [`89457f6`](https://github.com/pyreon/pyreon/commit/89457f6a68984ca29158b8728f605b1f54f2f243) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Make `publicEnv()` work in the browser, and accept any Standard Schema for env
  validation (zero-dependency).

  **Isomorphic `publicEnv()`.** Previously `publicEnv()` read `process.env`, which
  is `undefined` in the browser — so it silently returned `{}` client-side despite
  being documented "client-safe." Now `@pyreon/zero`'s vite-plugin reads
  `ZERO_PUBLIC_*` vars from your `.env*` files at build time and inlines the
  (prefix-stripped) snapshot as a `define` into **both** the client and SSR
  bundles, so `publicEnv()` works in server AND browser code, and a value rendered
  during SSR matches after hydration (no mismatch).

  **Security boundary.** Only `ZERO_PUBLIC_`-prefixed vars are ever inlined — a
  secret without the prefix (`DATABASE_URL`, `STRIPE_SECRET_KEY`) is structurally
  unable to reach the client bundle.

  **Bring-your-own validation.** `validateEnv` and `publicEnv` now accept any
  [Standard Schema](https://standardschema.dev) directly — zod / valibot / arktype
  / `@pyreon/validate`'s `s` — duck-typed, so `@pyreon/zero` depends on no schema
  library. The raw env string is handed to the schema, so use a coercing schema
  (`z.coerce.number()`, `s.stringbool()`); async schemas are rejected.

  Note: public values are inlined at build time — changing one requires a rebuild,
  not just a redeploy.

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/head@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/router@0.41.0
  - @pyreon/runtime-dom@0.41.0
  - @pyreon/runtime-server@0.41.0
  - @pyreon/server@0.41.0
  - @pyreon/vite-plugin@0.41.0
  - @pyreon/meta@0.41.0
  - @pyreon/sized-map@0.41.0

## 0.40.0

### Patch Changes

- [#2067](https://github.com/pyreon/pyreon/pull/2067) [`92f00c2`](https://github.com/pyreon/pyreon/commit/92f00c2912cdfdd1ea75013a137d227c1ba3c1fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `zero dev` middlewares shadowing Vite's `server.proxy` (PZ-11). The dev SSR catch-all (mode: 'ssr') and the 404 handler register in `configureServer` — BEFORE Vite's internal proxy middleware — and both accept wildcard-Accept requests (fetch's default), so with a reachable `_404.tsx` any proxied request (`/api/backend/*`, `/graphql`, …) was silently swallowed with 404 HTML before the proxy ever saw it. Both middlewares now yield URLs owned by a `server.proxy` context (matched with Vite's own `doesProxyContextMatchUrl` semantics — `^`-RegExp or prefix, against the full `req.url` including query) and log `[Pyreon] zero dev: honoring vite server.proxy for: <contexts>` on boot. Companion fix: the SSR middleware now skips unmatched `/api/*` paths like the 404 handler already did (W24), so user dev middleware under `/api/*` is no longer shadowed in `mode: 'ssr'` even without a proxy; a page route under `/api/` (an `api/*.tsx` file) still SSRs. Dev precedence: fs api routes > `server.proxy` > SSR/404.

- Updated dependencies [[`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`acdf879`](https://github.com/pyreon/pyreon/commit/acdf87970792785ac9f178549a8b9fd23aa5f919), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`0ea9c60`](https://github.com/pyreon/pyreon/commit/0ea9c6006f19489eb42af9146b790ff826f2a0a3), [`0dc1f13`](https://github.com/pyreon/pyreon/commit/0dc1f1379434bbc855ee4e7a7a585759dfc2836e), [`8a7bff0`](https://github.com/pyreon/pyreon/commit/8a7bff0dda93f15afbee9a0d9ab040e2e8969ff0), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`9098141`](https://github.com/pyreon/pyreon/commit/9098141d9ffc00d5ff247aa85575ee32d9b2680f), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/vite-plugin@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/router@0.40.0
  - @pyreon/runtime-server@0.40.0
  - @pyreon/server@0.40.0
  - @pyreon/head@0.40.0
  - @pyreon/core@0.40.0
  - @pyreon/meta@0.40.0
  - @pyreon/sized-map@0.40.0

## 0.39.0

### Minor Changes

- [#2004](https://github.com/pyreon/pyreon/pull/2004) [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): zero-config conventions — favicon file-detection + auto-injected theme script

  **Favicon file convention.** Drop `src/favicon.svg` (or `.png`) in your project and zero generates the full favicon set (ICO + PNG sizes + web manifest + injected `<head>` tags) with defaults — no config, like Next's `app/icon.png`. Because the wiring is implicit, a missing `sharp` **soft-degrades to a one-time build warning** instead of the hard error explicit config keeps (you never explicitly asked, so an optional dependency must not fail your build). `zero({ favicon: false })` disables detection; explicit `zero({ favicon: { source } })` behaves exactly as before. `public/favicon.svg` is deliberately not detected (Vite copies `public/` verbatim — the generated file would collide).

  **Auto-injected theme script.** `zero({ theme: true })` injects the pre-paint `themeScript` (dark/light from localStorage / `prefers-color-scheme`, applied before first paint) into every page's `<head>` — the manual `<script>{themeScript}</script>` step disappears. Injected content is byte-identical to `themeScript`, so `themeScriptCspHash` covers it under a strict CSP unchanged. Off by default (apps not using zero's theme system shouldn't pay for a localStorage read + `data-theme` write).

- [#2004](https://github.com/pyreon/pyreon/pull/2004) [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): DX-audit follow-ups — strict-CSP theme script, auto-canonical, sitemap lastmod, font visibility, dev-cache invalidation

  Five follow-ups from the zero DX audit:

  - **Strict CSP for the theme script.** New `themeScriptCspHash` constant (precomputed `'sha256-…'`, drift-locked by a test that recomputes it from `themeScript`) lets the pre-paint theme script run under `script-src` without `'unsafe-inline'` — including on static SSG HTML where per-request nonces are impossible. For parametrized inline scripts (e.g. ui-core's `cssVariablesPrePaintScript(opts)`), new `cspHashForInlineScript(script)` in `@pyreon/zero/csp` computes the hash via Web Crypto (client-safe, Node/Bun/edge).
  - **Auto-canonical URLs.** `<Meta origin="https://example.com">` now derives `<link rel="canonical">` (and `og:url`) from the current route path — every page gets a canonical with zero per-route boilerplate. Explicit `canonical` wins; `autoCanonical={false}` opts out; no-op outside a router context.
  - **Sitemap `lastmod`.** `sitemap: { lastmod: 'build-time' | '<ISO date>' }` stamps entries that don't carry their own (per-entry `additionalPaths[].lastmod` wins). `'build-time'` is the honest automated default — file mtimes are unreliable in CI.
  - **Font failure visibility + `?font&display=`.** Google-Fonts self-hosting failure at build now warns loudly (it silently fell back to the CDN — a perf/privacy regression you couldn't see). The `?font` import accepts a `display=` query override (`swap` default unchanged).
  - **Dev-cache invalidation.** Editing a favicon source icon or an og-image background now clears the dev server's on-the-fly cache — no more stale icons until restart.

  Plus first-class docs for the og-image subsystem (previously discoverable only via TypeScript).

- [#2004](https://github.com/pyreon/pyreon/pull/2004) [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): one config surface for the whole DX suite — `zero({ seo, favicon, og, ai })` — plus parallel favicon/og generation

  **Unified auto-wiring.** `seoPlugin`, `faviconPlugin`, `ogImagePlugin`, and `aiPlugin` are now fields on `zero()` — the same pattern `image`/`font` already used — instead of four separate imports + plugin entries:

  ```ts
  zero({
    font: { google: ['Inter:wght@400;700'], fallbackAdjust: true },
    seo: { sitemap: { origin: 'https://example.com' }, robots: { … } },
    favicon: { source: './src/favicon.svg', darkSource: './src/favicon-dark.svg' },
    og: { templates: [{ name: 'default', background: { color: '[#111](https://github.com/pyreon/pyreon/issues/111)' }, layers: [{ text: 'Hi' }] }] },
    ai: { name: 'My Site' },
  })
  ```

  Unlike image/font these are NOT default-on — each needs user input to do anything meaningful (an origin, a source icon, templates), so supplying the config IS the opt-in. The standalone plugin imports keep working unchanged.

  **Parallel image generation.** `faviconPlugin` previously resized every PNG **serially** — and in dual-variant (dark) mode re-rendered the light PNGs a second time for the standard names. All sizes + locale sets now generate in parallel and the light buffers are reused (identical bytes), so a 5-locale dual-variant build drops from ~6× to ~1× the single-set wall clock. `ogImagePlugin` likewise renders all template × locale variants in parallel (3 templates × 5 locales previously paid 15× the single-image time).

  **Scaffolder alignment.** `create-zero`'s generated `vite.config.ts` now uses the unified `zero({ font, seo })` surface, `subsets: ['latin']`, and `fallbackAdjust: true` (the auto capsize-derived CLS-free fallback) instead of hand-tuned `sizeAdjust`/`ascentOverride` metrics.

- [#2006](https://github.com/pyreon/pyreon/pull/2006) [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ mode: 'auto' })` (EXPERIMENTAL) — automatic per-route static optimization. Inference is conservative ("static unless the code says otherwise"): `revalidate` export → `isr`; `getStaticPaths` → `ssg` (a static-intent signal even alongside a loader); `loader` / `.server.ts` / `guard` / `middleware` → `ssr`; otherwise `ssg`. Explicit `renderMode` exports and `routeRules` always win. The app-level pipeline (server vs pure-static) is derived from the result and announced at startup, and the build mode table shows every inferred decision — inference is never invisible magic. Implemented as inference-as-declaration: inferred modes become `renderMode` literals at route-module generation, so runtime dispatch, build filtering, and mode errors need zero auto-awareness.

- [#2006](https://github.com/pyreon/pyreon/pull/2006) [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Render-mode DX, Tier 1 — "zero decides, you override, everything is visible":

  - **Per-route mode table on every build** — `○ ssg · λ ssr · ⟳ isr · ⚡ spa` with `(declared)` marking per-route overrides (apps >40 routes collapse to the counts line). New public helpers on `@pyreon/zero/server`: `collectFileRouteModes` (file-level mode resolution with layout cascade) + `formatRouteModeTable`.
  - **`zero dev` banner mode line** — shows the app mode plus hybrid overrides (`Mode  ssr (hybrid: 2 ssg, 1 isr)`), and the route summary/table now shows TRUTHFUL resolved per-route modes (previously every route was stamped with the default).
  - **Adapter auto-detection** — `adapter` unset + building on Vercel / Netlify / Cloudflare Pages (`VERCEL` / `NETLIFY` / `CF_PAGES` env) picks that platform's adapter automatically; explicit `adapter` always wins; local builds keep `node`.
  - **No more silent missing SSG pages** — a dynamic route with no `getStaticPaths` under SSG now produces a loud build warning naming the file and the three fixes (previously the page was silently absent from `dist/`). Routes declaring a non-static `renderMode` and API routes are exempt.

- [#2023](https://github.com/pyreon/pyreon/pull/2023) [`74bbc94`](https://github.com/pyreon/pyreon/commit/74bbc9423245e0596872c9a7fb230bacdc411cca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Zero render-modes DX — the final three roadmap gaps:

  - **Build-time ISR auth-read warning** (`@pyreon/zero`): an ISR-mode route whose loader/middleware/guard reads `headers.get('cookie'|'authorization')` without a custom `isr.cacheKey` FUNCTION now gets a loud build/dev warning naming the file and the fix (the runtime already refuses to cache such responses, but only per-request in prod logs). Effective-mode resolution mirrors the file/layout/routeRules/app cascade; a custom `cacheKey` function suppresses it.
  - **Scaffolder ISR + typed routes** (`@pyreon/create-zero`): `--mode isr` (and the interactive ISR choice) scaffolds `mode: 'isr', isr: { revalidate: 60 }` and filters the `static` adapter (ISR needs a server); new `--typed-routes` / `--no-typed-routes` flags + prompt (default ON) wire `zero({ typedRoutes: true })` with the generated `src/pyreon-routes.d.ts` gitignored by the template.
  - **`pyreon/missing-get-static-paths` is now app-mode-aware** (`@pyreon/lint`): new `appMode` option — `["warn", { "appMode": "ssr" }]` flips the polarity for server apps: undeclared dynamic routes are quiet (they render per-request), and only explicit `renderMode = 'ssg'` declarations (which join the prerender pass) still require `getStaticPaths`.

- [#2006](https://github.com/pyreon/pyreon/pull/2006) [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Render-mode DX, Tier 2 — kill the remaining silent failures:

  - **Computed `renderMode` warning** — a non-literal `export const renderMode` still works at runtime (namespace-import fallback) but defeats inlining and is invisible to the build mode table / dev banner / SSG completeness checks; the build now says so once per file.
  - **Pasteable fix lines in mode errors** — the `mode: 'ssg'|'spa'` × server-route build error now carries a per-route `→ change to \`export const renderMode = '…'\`` line.
  - **`ssg.paths` precedence surfaced** — explicit paths REPLACE auto-detection (now documented on the option); when route-level `getStaticPaths` exports would be silently ignored, the build warns and names them.
  - **`revalidate` layers documented** — route `export const revalidate` (build-time platform manifest) vs `isr.revalidate` (runtime SWR TTL) cross-referenced in both JSDoc sites.
  - **ISR: `cacheKey: 'path-only'` shorthand** — keys by pathname, stripping analytics params; deliberately does NOT relax the `Vary: Cookie` auth-refusal. Suppresses the default-key dev warning (it's an explicit choice).
  - **ISR: `expireOnTimeout`** — opt-in: a timed-out background revalidation drops the stale entry so the next request renders fresh instead of serving stale forever.
  - **`ssg.format: 'both'` auto-canonical** — the duplicate-URL pair now carries a root-relative `<link rel="canonical">` to the clean URL in both copies (skipped when the page already has one, and for meta-refresh redirect stubs).

- [#2006](https://github.com/pyreon/pyreon/pull/2006) [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ routeRules })` — central per-path render-mode overrides (Nuxt's routeRules idiom, scoped v1: `renderMode`). Glob keys (`*` = one segment, `**` = any depth, most-specific wins) map to modes for every route that doesn't declare its own — precedence: route-file `export const renderMode` > `routeRules` > app `mode`. Applied uniformly across runtime dispatch, build-time route filtering, the mode table (rule-sourced modes are marked), the SSG completeness warning (a rule declaring a dynamic route non-static is as intentional as a file declaration), and the impossible-combo build errors (which now name the offending rule).

- [#1962](https://github.com/pyreon/pyreon/pull/1962) [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): typed `<Link href>` + automatic external-link handling

  `<Link>` / `useLink` / `createLink` gain the same upgrades landed for `@pyreon/router`'s `<RouterLink>`, applied to the `href` API zero apps actually use.

  **Typed `href` (typo-rejection).** `<Link>` is now generic (`Link<const T>`), with `href: CheckHref<T, RoutePath>` bound to zero's own route registry. Once `typedRoutes` codegen has run, a mistyped internal path is a compile error, concrete paths validate against `:param` patterns (`/posts/42` matches `/posts/:id`), and dynamic `string`s + external URLs are always accepted. This replaces the old `href: RouteHref = RoutePath | (string & {})`, which silently accepted every typo — the "typed routes reject typos" claim is now actually enforced. Strict superset of the old `string`-accepting behaviour.

  **Automatic external-link detection.** `<Link>` classifies `href` at runtime (`classifyHref` from `@pyreon/router`) and only intercepts INTERNAL navigations. External `http(s)` / protocol-relative URLs now auto-render `<a target="_blank" rel="noopener noreferrer">` and full-navigate (**previously** `<Link href="https://x.com">` called `router.push("https://x.com")` unless you manually added `external` — a broken-navigation footgun); `mailto:`/`tel:`/`#hash` are left to the browser; same-origin absolute URLs are internal by default (stripped to their path). New per-link `target` / `rel` overrides join the existing `external`; a per-router `createApp({ links: { sameOriginAbsolute, externalNewTab, externalRel } })` config tunes the defaults (explicit prop > config > auto-detect).

### Patch Changes

- [#2001](https://github.com/pyreon/pyreon/pull/2001) [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: kill the `__DEV__` const-alias dev gates — edge/workerd SSR bundles no longer ship dev counters + warnings

  A prod-bundle sweep across every published package (fundamentals + ui-system + core, probing minified NODE_ENV=production bundles for dev survivors) found one remaining instance class of the documented `__DEV__`-alias anti-pattern: `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` in 6 files. The alias is non-constant under a bundler's define (the `typeof process` prefix stays dynamic on non-Node platforms, and const-aliases don't propagate anyway), so **edge/workerd SSR bundles — which minify these files — shipped every perf counter and dev warning**. `@pyreon/runtime-server` was the worst: 9 counters + the Suspense-timeout warning + the tag-name validator survived in production (−423 B gz / −8% after the fix).

  Fixed to the repo-standard bare inline `process.env.NODE_ENV !== 'production'` at every site in: `@pyreon/runtime-server` (14 sites), `@pyreon/server` `handler.ts`, `@pyreon/zero` `isr.ts` + `ssg-plugin.ts`, `@pyreon/vite-plugin`, `@pyreon/zero-content` `config.ts`. Zero behavior change in dev or Node prod (the gate evaluates identically at runtime); the win is bundle-level. Locked by a bisect-verified tree-shake test that bundles the real runtime-server entry for the browser platform (the edge-bundle simulation — `platform: 'node'` masks the bug because esbuild folds `typeof process` there) and asserts counters + dev-warning strings are absent in prod / present in dev. The runtime-server bundle budget is ratcheted down 6,144 → 5,248 B. Everything else in the sweep came back clean — the `[Pyreon]` strings surviving in fundamentals bundles are all legitimate `throw` error paths that must ship.

- [#2017](https://github.com/pyreon/pyreon/pull/2017) [`6d358d4`](https://github.com/pyreon/pyreon/commit/6d358d4d97ff8185518f58ddebb52233281cb83d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix route-group special files being silently clobbered: `(group)/_layout.tsx` (and `_error` / `_loading` / `_404` inside groups) landed on the same route-tree node as the parent directory's specials because `parseFilePath` stripped `(group)` segments from `dirPath` — the group layout rendered nothing (RouterView → RouterView → page, no layout DOM). Group segments now survive in the tree key while staying URL-invisible, sibling groups are fully isolated, `placeRoute` warns loudly on any same-slot overwrite, and i18n `prefix-except-default` now duplicates group layouts per locale (root-ness is keyed on `dirPath === ''`, not `urlPath === '/'`).

- Updated dependencies [[`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522), [`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`801f5a7`](https://github.com/pyreon/pyreon/commit/801f5a758d04bde0ed3a63ae03c3f7d7af12931d), [`a401811`](https://github.com/pyreon/pyreon/commit/a40181170cad2c71efa66244aa9306b4b3f8527f), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31), [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e)]:
  - @pyreon/vite-plugin@0.39.0
  - @pyreon/runtime-server@0.39.0
  - @pyreon/server@0.39.0
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/sized-map@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/router@0.39.0
  - @pyreon/head@0.39.0
  - @pyreon/meta@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Minor Changes

- [#1892](https://github.com/pyreon/pyreon/pull/1892) [`d59f8ac`](https://github.com/pyreon/pyreon/commit/d59f8acacc0fe1dcd3abad932b0a6fbddc78a85c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the build-time per-route performance advisor (opt-in via `zero({ perfAdvisor: true })`). After the client build it reads the Vite manifest + dist and prints, per route, the perf opportunities it finds — route JS over budget (static-closure bytes, islands-safe) and `content-visibility: auto` without `contain-intrinsic-size` (CLS) — and writes `dist/_pyreon-perf-advisor.json` for CI. Advisory only: never fails the build, silent when there's nothing to report. Configure the JS budget with `perfAdvisor: { jsBudget }` (default 150 KB). `perfAdvisorPlugin` + the pure check core (`runAdvisor` / `RouteAdvisorInput` / …) are exported from `@pyreon/zero/server` for standalone use and a future `pyreon doctor --perf` gate. The `collapse-off` + `hero-not-avif` checks ship in the core (tested) and are wired into the plugin in a follow-up (they need source scanning + HTML-preload parsing).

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

- [#1936](https://github.com/pyreon/pyreon/pull/1936) [`8a221af`](https://github.com/pyreon/pyreon/commit/8a221af967dec5a2b28467423db2266456225b92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Typed route paths (foundation) — `RegisteredRoutes` / `RoutePath` / `RouteHref` + `generateRouteTypes`

  Closes the "`<Link href>` is just `string`" DX gap with the standard
  module-augmentation-of-a-registry-interface pattern (TanStack Router / Next typed
  routes):

  - `RegisteredRoutes` (empty by default; a generated `.d.ts` augments it per route),
    `RoutePath` (the path union, or `string` until routes are generated — so a fresh
    project is never broken), `RouteParams<P>` (a route's params shape), and
    `RouteHref = RoutePath | (string & {})` — which **autocompletes** registered routes
    while still accepting any string (dynamic / runtime-constructed paths never break).
  - `LinkProps.href` is now `RouteHref` (non-breaking — it's `string` until codegen runs).
  - `generateRouteTypes(routePaths)` + `extractRouteParams(path)` — the pure codegen that
    emits the augmenting `.d.ts` from the fs-router's `urlPath`s (`/posts/:id` →
    `{ id: string }`, `/blog/:slug*` → catch-all).
  - **`zero({ typedRoutes: true })` plugin wiring (opt-in).** When enabled, the zero plugin
    scans your routes at `buildStart` and on route add/remove (HMR), filters to PAGE routes
    (layouts / error / loading / 404 are skipped — they have no navigable path), and writes
    `src/pyreon-routes.d.ts` (only on a content change — no HMR churn). The app's `tsconfig`
    `include: ["src"]` picks it up automatically, so `<Link href>` autocomplete lights up.
    Off by default (no surprise file writes); add the generated file to `.gitignore`. All
    fs / scan errors are swallowed — typed routes never break the build.

### Patch Changes

- [#1945](https://github.com/pyreon/pyreon/pull/1945) [`bb3adfe`](https://github.com/pyreon/pyreon/commit/bb3adfee32bfb53161b1401fcab51b42268ae107) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix typed-routes dev regen firing on the wrong Vite hook (route add/remove was a no-op)

  `zero({ typedRoutes: true })` regenerated `src/pyreon-routes.d.ts` from
  `handleHotUpdate`, but Vite fires `handleHotUpdate` ONLY for content edits
  (`type: "update"`), never for file add/delete — and editing a route file's body
  can't change its `urlPath`. So the documented "autocomplete updates on route
  add/remove during dev" silently did nothing (only the initial `buildStart` /
  production build ever regenerated); adding a route left `<Link href>` without
  its new path, and deleting one left a stale typed path, until a dev-server
  restart.

  Moved the regen to the existing `server.watcher` add/unlink handler — the exact
  place route-SET changes actually land (it already invalidates the route virtual
  modules there). Regression-locked (bisect-verified) by a new test that drives
  the real watcher through a minimal fake dev server: an `add` event writes the
  new route into the `.d.ts`, an `unlink` drops it, and it no-ops when
  `typedRoutes` is off or the changed file is outside the routes dir.

- Updated dependencies [[`8ca64d4`](https://github.com/pyreon/pyreon/commit/8ca64d4863bfc4c01f98880e9949307fa9f354d3), [`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668), [`442cc26`](https://github.com/pyreon/pyreon/commit/442cc26728fe5704a8bc9d8782f419d7a36a683a)]:
  - @pyreon/head@0.38.0
  - @pyreon/reactivity@0.38.0
  - @pyreon/server@0.38.0
  - @pyreon/runtime-dom@0.38.0
  - @pyreon/vite-plugin@0.38.0
  - @pyreon/meta@0.38.0
  - @pyreon/core@0.38.0
  - @pyreon/router@0.38.0
  - @pyreon/runtime-server@0.38.0
  - @pyreon/sized-map@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.37.1
  - @pyreon/router@0.37.1
  - @pyreon/runtime-server@0.37.1
  - @pyreon/server@0.37.1
  - @pyreon/vite-plugin@0.37.1
  - @pyreon/meta@0.37.1
  - @pyreon/sized-map@0.37.1

## 0.37.0

### Minor Changes

- [#1859](https://github.com/pyreon/pyreon/pull/1859) [`7ee9e76`](https://github.com/pyreon/pyreon/commit/7ee9e760a024cc650b5187da7818b0da71698360) Thanks [@vitbokisch](https://github.com/vitbokisch)! - font: `fallbackAdjust.applyTo` — zero-touch auto-binding of the size-adjusted font stack

  `fallbackAdjust` now accepts an object form, `{ applyTo: 'body' | <selector> }`,
  that writes the `font-family` binding for you so the plain-CSS path is
  fully automatic — no need to add `var(--pyreon-font-<slug>)` to your own
  CSS:

  ```ts
  zero({
    font: {
      google: ['Ubuntu:wght@300;500'],
      fallbackAdjust: { applyTo: 'body' }, // → body { font-family: var(--pyreon-font-ubuntu) }
    },
  })
  ```

  `applyTo: true` is shorthand for `'body'`; any selector works
  (`':root'`, `'.app'`, …). It binds the **first configured family**
  (primary). Opt-in by design (auto-writing a global `font-family` is
  opinionated); `fallbackAdjust: true` / default is unchanged (metrics +
  the `--pyreon-font-<slug>` var, no binding).

  This covers content that **inherits** `font-family`. Components styled
  via the `@pyreon/ui-system` theme take their font from the theme, not the
  cascade — point the theme at the **same variable** for those
  (`fontFamily: { base: 'var(--pyreon-font-inter)' }`); styler passes
  `var()` through verbatim. The two are complementary; one variable per
  family drives both surfaces. Documented in
  `docs/src/content/docs/images-and-fonts.md`.

- [#1855](https://github.com/pyreon/pyreon/pull/1855) [`7a4e9c1`](https://github.com/pyreon/pyreon/commit/7a4e9c133cab77e96c455cefda801623dafef525) Thanks [@vitbokisch](https://github.com/vitbokisch)! - font: auto-compute size-adjusted fallback fonts (`fallbackAdjust`) to eliminate font-swap CLS

  `@pyreon/zero/font` now auto-computes size-adjusted fallback `@font-face`
  declarations — the `next/font` technique — to eliminate the layout shift
  (CLS) that occurs when a Google Font swaps in over a system font with
  different metrics.

  For each Google family, the build unpacks the actual downloaded `woff2`
  for ground-truth metrics (`@capsizecss/unpack`; CDN mode falls back to
  `@capsizecss/metrics`' precomputed table) and emits a paired
  `@font-face` for `"<Family> Fallback"` whose `size-adjust` +
  `ascent/descent/line-gap-override` (computed via `@capsizecss/core`'s
  `createFontStack`) make the system fallback's box match the web font, so
  the swap moves nothing.

  Crucially — so the fallback actually reaches the rendered text — the
  build also emits a `--pyreon-font-<slug>` CSS variable carrying the full
  stack (e.g. `--pyreon-font-ubuntu: Ubuntu, "Ubuntu Fallback", Arial`).
  Use it as your `font-family` (`body { font-family: var(--pyreon-font-ubuntu) }`)
  and the size-adjusted fallback renders until the web font loads.

  ```ts
  zero({ font: { google: ['Ubuntu:wght@300;500'], fallbackAdjust: true } })
  ```

  - Default: `true`. Set `false` to opt out.
  - A manual `fallbacks` entry for a family takes precedence (auto skips it).
  - A font whose metrics can't be resolved is skipped with a build warning
    — never a build failure.
  - `@capsizecss/*` runs at build time only; nothing is added to the client
    bundle.

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/head@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/router@0.37.0
  - @pyreon/runtime-dom@0.37.0
  - @pyreon/runtime-server@0.37.0
  - @pyreon/server@0.37.0
  - @pyreon/vite-plugin@0.37.0
  - @pyreon/meta@0.37.0
  - @pyreon/sized-map@0.37.0

## 0.36.0

### Minor Changes

- SSG: add `ssg.format: 'file' | 'directory' | 'both'` (default `'directory'`) (fa9d5bf)

  Controls which on-disk form each prerendered route writes, mirroring
  Astro's `build.format`:

  - `'directory'` (default): `dist/<route>/index.html` — historical behavior.
  - `'file'`: `dist/<route>.html` (Next.js `output: 'export'` style).
  - `'both'`: emit both forms with byte-identical content.

  **Why:** with `'directory'` only, a host that doesn't auto-rewrite
  slash-less URLs to the trailing-slash form (GitHub Pages, raw Cloudflare
  R2 / S3 without an index-document config, plain nginx without
  `try_files`) answers a direct hit to `/resume` — the canonical
  share/link form — with a `301 → /resume/ → 200` round-trip, a measurable
  mobile-perf cost (Lighthouse "Avoid multiple page redirects"). The file
  form lets those hosts serve `/resume` directly with no redirect.

  `'both'` is the safe recommendation when redirects matter — it keeps
  trailing-slash links / sitemap URLs working (directory form) AND serves
  slash-less share URLs with no redirect (file form). The root route always
  writes `dist/index.html` regardless of format. Default is unchanged.

### Patch Changes

- Updated dependencies:
  - @pyreon/server@0.36.0
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/vite-plugin@0.36.0
  - @pyreon/core@0.36.0
  - @pyreon/head@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/router@0.36.0
  - @pyreon/runtime-server@0.36.0
  - @pyreon/meta@0.36.0
  - @pyreon/sized-map@0.36.0

## 0.35.0

### Minor Changes

- [#1637](https://github.com/pyreon/pyreon/pull/1637) [`2042ae5`](https://github.com/pyreon/pyreon/commit/2042ae59d1e3347db146ee7bbdf1b2229eabb812) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iconsPlugin: emit tree-shakeable per-icon named exports (inline mode)

  The generated `icons.gen.tsx` now exports a per-icon PascalCase component
  for every svg — `export const CheckCircle = /*#__PURE__*/ createIcon(...)`
  (multi-set: set-namespaced, e.g. `UiArrowLeft`). Import only what you use
  (`import { CheckCircle } from './icons.gen'`) and every unused icon — plus
  the runtime registry — is dropped from the bundle by standard ESM
  dead-code elimination. A typical app declares far more icons than it
  renders, so this 100% elimination of unused glyphs is the dominant
  bundle-size win.

  Additive: the existing `<Icon name="…" />` registry is unchanged and kept
  as the deliberate escape hatch for dynamic / data-driven names
  (`<Icon name={cmsKey} />`), which can't tree-shake a runtime key. Image-mode
  sets are unchanged (registry-only) and their generated output is
  byte-identical. New exported helper `componentNameFromIconName`.

### Patch Changes

- [#1657](https://github.com/pyreon/pyreon/pull/1657) [`62f1191`](https://github.com/pyreon/pyreon/commit/62f119168078711ad4056c576805c71cff127c12) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh.

  - `@pyreon/lint`: bump the `@oxc-project/types` dependency `^0.133.0 → ^0.137.0` (aligns with the `oxc-parser`/`oxc-transform` 0.137 line).
  - `@pyreon/zero`: widen the `sharp` peer-dependency range to `^0.33.0 || ^0.34.0 || ^0.35.0` (sharp's image API is stable across these minors) and refresh the dev dependency to `0.35.2` — keeps the dev-tested and consumer-supported sharp versions in sync.

- [#1639](https://github.com/pyreon/pyreon/pull/1639) [`9967eb8`](https://github.com/pyreon/pyreon/commit/9967eb8f3396c6b1caf818f590e1ef9fe42d7387) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `node:async_hooks` "externalized for browser compatibility" warning in consumer client builds

  `i18nRouting()` (a server-only Vite plugin) held the dynamic
  `await import('./i18n-routing-als')` (the ALS module statically imports
  `node:async_hooks`), and it lived in `i18n-routing.ts` — which is
  client-safe and reachable from the main entry via `useLocale` / `setLocale`.
  A dynamic import always produces a code-split chunk, so Vite/Rolldown emitted
  the `i18n-routing-als` chunk in a consumer's CLIENT build and warned about
  `node:async_hooks` (runtime-safe — the browser never loads the server-only
  chunk — but noise + a dead chunk).

  Moved `i18nRouting()` and its `parseCookies` helper into a new server-only
  `i18n-routing-plugin.ts`, exported only from `@pyreon/zero/server` (where the
  plugin was already documented to live). `i18n-routing.ts` stays client-safe
  with no `node:async_hooks` reference, so the client graph never reaches the
  dynamic-import site and the warning is gone. No public API change —
  `i18nRouting` is still imported from `@pyreon/zero/server`.

- [#1625](https://github.com/pyreon/pyreon/pull/1625) [`b96f66e`](https://github.com/pyreon/pyreon/commit/b96f66e8ed85a14353b7e203a6e4ae5f438f977e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The node + bun deploy adapters' emitted server entry now honors `$PORT` at
  runtime, falling back to the build-time configured port (default 3000).
  Previously the port was baked into `server.listen(3000, …)` / `Bun.serve({
  port: 3000 })` and `process.env.PORT` was ignored — breaking the standard
  convention every Node/Bun PaaS relies on (Vercel, Heroku, Cloud Run, Render,
  Fly, CI runners all inject `$PORT`). A set-but-empty `PORT` falls back to the
  configured port; `PORT=0` binds an ephemeral port.
- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`368a609`](https://github.com/pyreon/pyreon/commit/368a6090c867e2dd6c37413e0656fe57a7e1e63c), [`06971cc`](https://github.com/pyreon/pyreon/commit/06971cc33850a70dbf5ab335e491a535823dd576), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`242777c`](https://github.com/pyreon/pyreon/commit/242777c871ddd54273d2e528fe1cc8eb6b45f1de), [`af85ce3`](https://github.com/pyreon/pyreon/commit/af85ce3dfc590db06838834c32d88f434e7f2769), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0), [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/runtime-server@0.35.0
  - @pyreon/router@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/vite-plugin@0.35.0
  - @pyreon/meta@0.35.0
  - @pyreon/head@0.35.0
  - @pyreon/server@0.35.0
  - @pyreon/reactivity@0.35.0
  - @pyreon/sized-map@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/sized-map@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/head@0.34.0
  - @pyreon/core@0.34.0
  - @pyreon/runtime-server@0.34.0
  - @pyreon/router@0.34.0
  - @pyreon/server@0.34.0
  - @pyreon/vite-plugin@0.34.0
  - @pyreon/meta@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/meta@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.32.0

### Minor Changes

- [#1527](https://github.com/pyreon/pyreon/pull/1527) [`75c39ea`](https://github.com/pyreon/pyreon/commit/75c39eac7cc8f4fc1f99586521c27a50bc9f9fb8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Delivery polish (Phase 6 of the render-modes plan):

  - **`ssg.speculationRules: 'prefetch' | 'prerender'`** — inject a Speculation Rules document-rules block into every prerendered page (near-instant MPA navigations; progressive enhancement).
  - **`ssg.viewTransitions: true`** — cross-document View Transitions opt-in (`@view-transition { navigation: auto }`) on prerendered pages.
  - **`ssg.cssMode: 'asset'`** — ship the styler's CSS as ONE content-hashed shared file every page links, instead of inlining the full sheet in each page's HTML.
  - **`ssg.earlyHints: true`** — per-path `Link: <chunk>; rel=modulepreload` entries in `_headers` (Cloudflare/Netlify emit HTTP 103 Early Hints from them).
  - **ISR tag-based invalidation** — `isr.tagsForRequest(req)` records tags at cache-set time; `isrHandler.revalidateTag(tag)` drops every entry carrying the tag (CMS-webhook ergonomics, no path enumeration). Both shipped stores implement the tag index.
  - **`createFsStore(dir)`** — filesystem-backed ISR store for self-hosted node/bun: the cache (and tag index) survives restarts, killing the cold-cache thundering herd. Errors degrade to cache-miss, never a request-path throw.

- [#1517](https://github.com/pyreon/pyreon/pull/1517) [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-route render modes (hybrid rendering) — `export const renderMode` is now WIRED, not just typed. Any route file (or layout — cascades to descendants) can override the app-level `mode`, which becomes the default for undeclared routes:

  - **`'ssg'` in a server app**: prerendered at build (loaders + `getStaticPaths` run), served static-first by the emitted node/bun servers via the `_pyreon-ssg-paths.json` manifest, excluded from the Cloudflare worker via `_routes.json`; missing file falls back to SSR.
  - **`'spa'`**: the opt-out-of-SSR hatch — the server responds with the CSR shell; the client mounts fresh and runs loaders on the cold-start path. In `mode: 'ssg'`, 'spa' routes emit the shell file instead of prerendered HTML.
  - **`'isr'` in an `'ssr'` app**: per-route stale-while-revalidate caching. **`'ssr'` in an `'isr'` app**: per-route cache bypass.
  - **`'ssr'`/`'isr'` in a `mode: 'ssg'` app**: a loud build error naming each route + the fix (a static deploy has no server).

  One resolver (`resolveRenderModeForPath` — leaf-first, layout cascade, app default) drives both build and runtime. Apps with no per-route declarations are byte-identical to before.

- [#1523](https://github.com/pyreon/pyreon/pull/1523) [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server islands + streaming by default (Phase 4 of the render-modes plan).

  **`serverIsland(loader, { name, fallback?, cache? })`** — the inverse of client islands: a cacheable page with per-request server-rendered holes. Every render emits only a `<pyreon-server-island>` marker (codec-encoded props); the marker self-activates on mount and fetches `GET /_pyreon/fragment/<name>` — auto-mounted by zero's `createServer` — which renders the registered component per request with full request context (`useRequestLocals()` works inside fragments). Name-allowlisted endpoint, `no-store` by default with an opt-in `cache` option, fallback-degrading failures, and cold-start registry warming for lazy routes. Registry is `globalThis`-keyed so bundle-split module duplication can't split it.

  **`mode: 'ssr'` now streams by default** — shell flushes immediately, Suspense boundaries resolve out-of-order with inline style flushes. Opt out with `ssr: { mode: 'string' }`. ISR stays buffered (the SWR cache stores complete bodies), including per-route `renderMode = 'isr'` declarations inside streaming apps (they get a buffered render automatically).

  **Fixed (`@pyreon/runtime-dom`)**: `data-*`/`aria-*` props on CUSTOM ELEMENTS now land as real attributes instead of JS properties — `getAttribute`/`dataset`/CSS attribute selectors/SSR output all agree again. (This was how the server-island marker lost its `data-name` on client mounts; bisect-locked.)

- [#1524](https://github.com/pyreon/pyreon/pull/1524) [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server loaders (Phase 5 of the render-modes plan) — `.server.ts` siblings + single-fetch.

  A route file's `.server.ts` sibling can export `serverLoader(ctx)` — it runs in-process on SSR/SSG (full `LoaderContext` incl. `request`), and on client-side navigations the router fetches the whole matched chain's data in **one** request from the auto-mounted `GET /_pyreon/data` endpoint (cookies flow; `redirect()` becomes a client navigation). The client bundle structurally excludes `.server.ts` modules — the client routes module never imports them (CI-gated by an artifact sentinel scan). A route may have `loader` OR a server-loader sibling, not both (build error names the fix).

  Also fixed: route records whose data came from a server loader rendered WITHOUT the `LoaderDataProvider` (both render-gate branches checked only `record.loader`) — `useLoaderData()` read undefined even though preload had populated the data and the hydration blob carried it.

- [#1416](https://github.com/pyreon/pyreon/pull/1416) [`b90e67c`](https://github.com/pyreon/pyreon/commit/b90e67c296cc39b2438490f4330b836b78395c8d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero`: add RSS 2.0 feed support to the SEO surface

  - New `generateRssFeed({ title, origin, items, ... })` builder
  - New `toRfc822` helper (ISO-8601 → RFC-822 date conversion)
  - `seoPlugin({ rss: {...} })` auto-emits `dist/rss.xml` at build time
  - `seoMiddleware` serves `/rss.xml` during dev
  - Exported from `@pyreon/zero/server`

  This consolidates SEO into one canonical source — RSS now lives alongside
  sitemap, robots, and JSON-LD generators in `seo.ts`.

  `@pyreon/zero-content`: deprecate duplicated SEO builders

  - `seo/rss.ts` is now a thin backward-compat adapter that delegates to
    `@pyreon/zero`'s `generateRssFeed`. Preserves the `baseUrl` field
    name. New code should import from `@pyreon/zero` directly.
  - `seo/sitemap.ts` and `seo/llms-txt.ts` marked `@deprecated`. Zero's
    `seoPlugin` (sitemap) and `aiPlugin` (llms.txt) are richer
    alternatives with i18n, hreflang, manifest-aware route enumeration,
    and dev-server middleware.

  `@pyreon/vitest-config`: add `@pyreon/zero/server` + `@pyreon/zero/client`
  subpath aliases so workspace test runs resolve them under the `bun`
  condition.

### Patch Changes

- [#1538](https://github.com/pyreon/pyreon/pull/1538) [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: replace hand-rolled `typeof window/document` environment checks with the canonical `isServer` / `isClient` primitives from `@pyreon/reactivity`. Behavior is identical (`isServer`/`isClient` ARE `typeof document {===,!==} 'undefined'`) — the framework now uses its own primitive instead of dogfooding the pattern its own `pyreon/prefer-isserver` rule flags. No public API change.

  Function-body SSR guards whose SSR branch is verified by deleting `document`/`window` at runtime in tests (e.g. `@pyreon/elements` Overlay positioning, `@pyreon/styler`'s sheet, `@pyreon/head`'s `syncDom`) intentionally KEEP the call-time `typeof` check — a module-load-time `isServer` const can't be re-evaluated by that test method, and the call-time form is equally production-correct. Those files are scoped-off from `prefer-isserver` in `.pyreonlintrc.json` with that rationale.

- [#1517](https://github.com/pyreon/pyreon/pull/1517) [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Unified string-mode render pipeline + a shipped `useRequestLocals` fix.

  **New `renderPage()` in `@pyreon/server`** — the one per-page render sequence (preload with `redirect()` catching → render with head collection → CSS-in-JS collect → loader-data script → HTTP status via the `notFoundComponent` chain), now shared by the production handler, zero's SSG prerender entry, and zero's dev SSR middleware. Pre-unification each consumer hand-copied the sequence and the copies drifted (styler tag missing from SSG, dual noindex call sites, serializer divergence). Template composition and streaming stay caller-specific by design.

  **Fixed: request-level `provide()` never reached rendered components.** `renderToString` / `renderToStream` always opened a FRESH ALS context stack, silently discarding every request-level provide — so `provideRequestLocals(ctx.locals)` in the handler never made `useRequestLocals()` resolve anything but the default inside a component, despite the documented contract. Both renderers now INHERIT an active `runWithRequestContext` scope (bare calls keep their fresh isolated stack). Bisect-verified regression specs at both the runtime-server and renderPage layers.

  Dev-SSR behavior change (zero): a loader-thrown `redirect()` in `vite dev` now produces a redirect page (meta-refresh + status) matching production's 302/307 semantics, instead of escaping to the Vite error overlay.

- [#1533](https://github.com/pyreon/pyreon/pull/1533) [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Server-loaders correctness fixes (adversarial review of the Phase 5 release):

  - **`.server.tsx`/`.server.jsx` siblings now excluded from routes.** The exclusion regex matched only `.server.[jt]s`, so a `.server.tsx`/`.jsx` server-loader module silently shipped as a client route — violating the "never reaches the client bundle" guarantee. All four extensions are now excluded, and the sibling-detection probes all four.
  - **Single-fetch no longer collides layout + page data.** The `/_pyreon/data` endpoint keyed loader data by `record.path`; a layout and its index page share a path, so the page's serverLoader data was silently overwritten by the layout's (timing-dependent, reproduced). The endpoint now runs ONLY serverLoaders (not isomorphic loaders — those run client-side; running them here double-fired their side effects) and keys by matched-chain index via the new `router.runServerLoaders(path, request)`.
  - **Render gate** — `useLoaderData()` now resolves for server-loader routes (both RouterView render-gate branches already covered by a shared `carriesLoaderData` predicate from the Phase 5 fix; this PR adds the regression locks).

  Also corrects two Phase 4 server-island docstrings that wrongly claimed zero's `startClient` auto-runs `activateServerIslands` (markers self-activate via a `ref`) and that the manual scan's cleanup aborts in-flight fetches (it doesn't — detached swaps are skipped via `isConnected`).

- [#1395](https://github.com/pyreon/pyreon/pull/1395) [`d543f36`](https://github.com/pyreon/pyreon/commit/d543f36150f11fe94b08fabed0887914fa9deb9f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): honor `vite --base=PATH` CLI flag (was silently swallowed)

  The zero Vite plugin's `config()` hook unconditionally returned
  `base: config.base` (defaulting to `/`), which empirically beat
  Vite's `--base` CLI flag in the merge order — every asset on a
  subpath deploy 404'd.

  Same bug class already fixed for `--port` via `argvHasPortFlag`.
  This adds the `--base` counterpart: `argvHasBaseFlag` plus a
  carve-out at the base-handling block so the plugin omits its base
  return when `--base` is on argv AND user didn't explicitly set
  `zero({ base })`. Also extends `configResolved` to sync
  `__ZERO_BASE__` to the FINAL resolved base, so client-side router
  matching picks up CLI overrides too.

  Precedence is now (CLI > user vite.config > zero({base}) > '/'):
  matches what the rest of the Vite ecosystem expects.

  Discovered when docs-zero's preview deploy at `/pyreon/preview/`
  shipped a white screen with 404s on every asset.

- [#1400](https://github.com/pyreon/pyreon/pull/1400) [`8a9bc52`](https://github.com/pyreon/pyreon/commit/8a9bc52318841868badf907963bf99d7937ab735) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): forward outer build's resolved base into inner SSR sub-build

  The SSG/SSR inner sub-build didn't inherit the outer build's `base`
  config. With `vite build --base=/X/`, the outer client build's
  `__ZERO_BASE__` was correctly `/X/` but the inner build's
  `__ZERO_BASE__` was `/`. Any user component that constructed asset
  URLs from `__ZERO_BASE__` (e.g. `<img src={\`${**ZERO_BASE**}brand/
  logo.svg\`} />`) baked the WRONG prefix into the prerendered SSG
  HTML — initial page load 404'd until client-side hydration patched
  the DOM.

  Fix: `BuildSsrBundleOptions.base` field, captured from each plugin's
  `configResolved` and forwarded into the inner build via BOTH (a) the
  top-level `build({base})` arg AND (b) a synthesized
  `zeroPlugin(innerZeroConfig)` instance with the base injected — the
  plugin's `config()` return BEATS the inline build arg in Vite's
  merge order (the PR [#1395](https://github.com/pyreon/pyreon/issues/1395) trap), so the synthesized config is the
  canonical path that wins.

  Discovered when docs-zero's preview deploy at `/pyreon/preview/`
  shipped brand logos at `/brand/...` (root, 404) instead of
  `/pyreon/preview/brand/...`.

- [#1397](https://github.com/pyreon/pyreon/pull/1397) [`6cdae79`](https://github.com/pyreon/pyreon/commit/6cdae79903cd00c96410dcc6bad39669d9b8898b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): propagate user plugins into SSR inner build (was hardcoded)

  `buildSsrBundle` previously hardcoded the inner SSR sub-build's plugin
  chain to `[pyreon(), zeroPlugin()]` only. This meant any non-zero Vite
  plugin in the outer config — most importantly `@pyreon/zero-content`'s
  `content()` plugin which transforms `.md` → `.tsx` and serves
  `virtual:zero-content/*` modules — was NOT available during the SSG
  path-enumeration + per-page render passes.

  Symptom: a route file that imports from a content collection (or any
  file type a user plugin handles) crashed the SSG inner build with:

  - `Cannot assign to this expression` on every `.md` file (Rolldown tried
    to parse markdown as JavaScript because the content plugin wasn't there
    to transform it)
  - `Failed to resolve import "virtual:zero-content/collections"` when a
    route imported the virtual collection registry

  Fix: both `ssgPlugin` and `ssrPlugin` now capture `resolved.plugins`
  from `configResolved` and forward them to `buildSsrBundle` via a new
  `userPlugins` field on `BuildSsrBundleOptions`. The helper filters out
  the precise plugin names the inner build re-adds itself (the main
  pyreon-zero set + pyreon-vite-plugin) using an explicit allowlist —
  not a prefix match, which would incorrectly drop `pyreon-zero-content`
  and similar third-party plugins that share the `pyreon-zero-` prefix.

  Discovered while migrating the legacy VitePress docs to docs-zero —
  the `getStaticPaths` enumeration in the catch-all docs route needed
  to read the content collection at build time and failed because the
  content plugin was absent from the inner build.

- [#1491](https://github.com/pyreon/pyreon/pull/1491) [`25ddda0`](https://github.com/pyreon/pyreon/commit/25ddda0d540199a7177cf0ccd4b0cab78912986a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hardened `injectIntoTemplate`'s `<div id="app">…</div>` matching against the polynomial-regex (ReDoS) attack class. Replaces the `/<div\s+id=["']app["']\s*>([\s\S]*?)<\/div>/` regex fallback with a linear `indexOf`-based scan (both `id="app"` and `id='app'` shapes accepted; behavior byte-identical for well-formed templates). Surfaced by CodeQL `js/polynomial-redos` on the docs-cutover PR; while consumer templates are normally framework-controlled, eliminating the regex closes the class entirely.

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd), [`a359e29`](https://github.com/pyreon/pyreon/commit/a359e2917567419655dd31c5d093d0a4479ba021), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63), [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e), [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34), [`d38bed4`](https://github.com/pyreon/pyreon/commit/d38bed4ce425f6fe804e56df84a0e80e6d22a198), [`a72f972`](https://github.com/pyreon/pyreon/commit/a72f972050edceda52888fa93b8c763a2c71b86a), [`ae3c3fd`](https://github.com/pyreon/pyreon/commit/ae3c3fd529250e7211657e4283fb5e6c3246bf00)]:
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/meta@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.31.0

### Minor Changes

- [#1372](https://github.com/pyreon/pyreon/pull/1372) [`7532eae`](https://github.com/pyreon/pyreon/commit/7532eaeff493327bb19f6c2adc94151638d61ceb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): `fontPlugin({ subsets })` — opt-in Google Font subset scoping for self-hosting

  Self-hosting a Google font previously downloaded + emitted **every** subset the
  family ships — Ubuntu returns six (`latin`, `latin-ext`, `cyrillic`,
  `cyrillic-ext`, `greek`, `greek-ext`), each a separate `@font-face` + `woff2` —
  so a Latin-only site shipped (and deployed) all of them. The new opt-in
  `font: { subsets: ['latin', 'latin-ext'] }` narrows the emitted set (≈ −40% of
  self-hosted font weight on the example `Inter:wght@400;500;600;700;800` config).

  **Zero runtime change** — the browser already skips unrequested subsets at
  runtime via `unicode-range`; the savings are build output, deploy size, and
  static-host quota.

  Mechanism: Google's `css2` API **ignores** a `&subset=` URL param (verified —
  `&subset=latin` still returns all six subset blocks), so the plugin filters the
  returned CSS by its per-subset comment labels (new exported
  `filterCssBySubsets`) **before** extracting font URLs — one spot governs
  downloads, emitted assets, and the inlined CSS.

  - **Opt-in** — omit `subsets` to keep every subset (no behavior change). A
    `['latin']` default would silently break Cyrillic / Greek / Vietnamese pages.
  - **Self-host only** — no effect with `selfHost: false` or in dev.
  - **Fail-safe** — an allowlist that matches no subset (a typo), or a CSS with no
    recognizable labels, keeps all subsets rather than ship a fontless build.
  - The subset allowlist is part of the `node_modules/.cache/zero-fonts` cache key
    (`fontCacheKey`), so two configs differing only in `subsets` can't collide on a
    stale entry.

  Also fixes a **pre-existing preload bug**: the self-host preload previously
  emitted `<link rel=preload>` for `selfHostedFontFiles.slice(0, familyCount)` —
  i.e. the FIRST file, which is css2's `cyrillic-ext` block (Google returns subsets
  cyrillic-ext → … → latin). A Latin-only site therefore preloaded a Cyrillic
  `woff2` it never renders **and** failed to preload the latin font it does. The
  preload now targets the **primary subset** (`subsets?.[0] ?? 'latin'`) via the
  exported `pickPreloadHrefs`, capped at the same one-per-family budget, falling
  back to the first files only when the primary subset is absent.

  The subset CSS parsing (`filterCssBySubsets` + `pickPreloadHrefs`, sharing an
  internal `splitSubsetBlocks`) uses a linear label-index scan rather than a
  lazy-body-plus-look-ahead regex — the latter is flagged as polynomial-ReDoS on
  untrusted fetched CSS.

### Patch Changes

- Updated dependencies [[`f56dfab`](https://github.com/pyreon/pyreon/commit/f56dfab160bfebf159c4b2a5a6cb71bc9114840d)]:
  - @pyreon/server@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/meta@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.30.0

### Minor Changes

- [#1360](https://github.com/pyreon/pyreon/pull/1360) [`c80700f`](https://github.com/pyreon/pyreon/commit/c80700f31834347db9691a74c1abcde3fe73f541) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `?font` import — auto-generated `@font-face` + hashed-URL descriptor.

  The original DX gap: even with `usePreloadFont('/fonts/display-bold.woff2')` (PR [#1359](https://github.com/pyreon/pyreon/issues/1359)), users still had to hand-write `@font-face` CSS AND keep a string path in sync with the file location. Now:

  ```tsx
  import display from './fonts/display-bold.woff2?font'

  export default function Hero() {
    return <h1 style={`font-family: ${display.family}`}>Hero</h1>
  }
  ```

  Mirrors `?optimize` for images. Build-time plugin:

  1. **Hashes + copies** to `dist/assets/fonts/<name>-<hash8>.woff2` (content-addressed; same content at different paths dedup to one file)
  2. **Auto-generates `@font-face`** — bundled as a side-effect CSS import, no user CSS needed
  3. **Auto-extracts `family` / `weight` / `style`** from filename:
     - `display-bold.woff2` → `{ family: 'display', weight: 700, style: 'normal' }` (`bold` is a known weight keyword)
     - `inter-700.woff2` → `{ family: 'inter', weight: 700, style: 'normal' }`
     - `inter-700-italic.woff2` → `{ family: 'inter', weight: 700, style: 'italic' }`
     - Override via query: `?font&family=Display&weight=900&style=italic`
  4. **Returns a typed `FontDescriptor`** with `toString()` / `valueOf()` / `Symbol.toPrimitive` all returning the family name (so `font-family: ${descriptor}` interpolation works — same compat-guardrail shape as `ProcessedImage`)
  5. **`Object.freeze`d** — accidental mutation throws `TypeError`

  **Auto-wired** by `zero({ font })` — same opt-out flag as `fontPlugin`. `zero({ font: false })` opts both out. `zero()` (default) wires `pyreon-zero-images` + `pyreon-zero-fonts` + `pyreon-zero-font-import`. No cost when no `?font` queries are used.

  **Ambient types** ship at `@pyreon/zero/font-types` — one `/// <reference types="@pyreon/zero/font-types" />` in any tsconfig-covered `.d.ts` makes all five extensions (`.woff2` / `.woff` / `.ttf` / `.otf` / `.eot`) type-check out of the box.

  **Pair with `usePreloadFont`** for LCP-critical fonts — pass `descriptor.src` directly (or the descriptor itself once PR [#1359](https://github.com/pyreon/pyreon/issues/1359) merges and the helper accepts FontDescriptor):

  ```tsx
  import display from './fonts/display-bold.woff2?font'
  import { usePreloadFont } from '@pyreon/zero'

  export default function Hero() {
    usePreloadFont(display.src) // hashed URL — never drifts
    return <h1 style={`font-family: ${display.family}`}>Hero</h1>
  }
  ```

  **56 specs** lock the contract:

  - **40 helper specs** in `font-import-plugin-helpers.test.ts`: `fontMimeType` / `fontFormat` per-extension + case-insensitive; `inferFontMeta` family/weight/style extraction (all 15 weight keywords, italic/oblique, underscore tokenizer, non-3-digit numeric edge cases, full-path stripping); `parseFontQueryOverrides` (family/weight/style/garbage-rejection/empty); `hashFontFilename` (deterministic, content-addressed dedup, extension preservation); `buildFontFace` (declarations + structure); `emitFontDescriptorModule` (side-effect import + frozen + toString chain + JSON escaping).
  - **16 plugin lifecycle specs** in `font-import-plugin.test.ts`: `resolveId` (catches `?font`, preserves overrides, ignores non-font + unknown extensions, accepts all 5, passes CSS virtual ids through); `load` build mode (emits Vite asset + descriptor); `load` dev mode (`/@fs/` src); descriptor structure (frozen, toString); filename inference vs query overrides; CSS virtual id (returns `@font-face` rule); error handling (missing file).
  - **9 auto-wire specs** in `zero-auto-wire-plugins.test.ts` updated for the new `pyreon-zero-font-import` plugin.
  - **6 packaging specs** in `font-types-export.test.ts` lock the published surface (buildable .ts source, no stray .d.ts, package.json exports, self-ref import, all 5 extensions declared, no top-level import/export).

  **Bisect-verified at 2 layers**: (a) removing the `fontImportPlugin()` push from the auto-wire block fails 2/9 auto-wire specs with `expected to include 'pyreon-zero-font-import'`; (b) flipping `resolveId`'s CSS-virtual-id branch fails the `returns CSS virtual ids as-is` spec; restored → 71/71 PR D specs pass.

  **23/23 verify-modes** cells stay green (SSG/SSR/ISR/SPA × per-adapter × islands × native).

  `@pyreon/zero/font-import-plugin` exports: `fontImportPlugin` (Vite plugin), `FontDescriptor` + `FontImportPluginConfig` (types), and the pure helpers `fontMimeType` / `fontFormat` / `inferFontMeta` / `parseFontQueryOverrides` / `hashFontFilename` / `buildFontFace` / `emitFontDescriptorModule` (exposed for testing + advanced integrations).

- [#1353](https://github.com/pyreon/pyreon/pull/1353) [`3c775b8`](https://github.com/pyreon/pyreon/commit/3c775b8debe114b6623e94c84d9ca5daf5313789) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Image DX — bi-modal `<Image>` + descriptor toString guardrail + `createImageRegistry` + priority preload.

  - **Bi-modal `<Image>`.** Accepts either a `ProcessedImage` descriptor (from `import hero from './hero.png?optimize'`) OR a URL string with required `width` + `height`. The descriptor form drops the explicit-dims requirement (the descriptor carries them) and inherits `srcset` / `placeholder` / `formats` automatically. Explicit overrides on either form win on the same key — descriptor's `width` is the default; user-supplied `width` overrides it. Reactive props survive the merge (uses `mergeProps`, not plain spread).
  - **`optimize={false}` bypass.** Drops the optimization wrapper and renders a bare `<img>` with the descriptor's `src` (or the explicit URL) plus intrinsic `width` / `height`. Useful for sub-grid icons where the wrapper would distort layout.
  - **`priority` preload.** When a priority image has either a responsive `srcset` OR a `formats[]` array (i.e. there's a non-trivial best-source to preload), `<Image>` emits a `<link rel="preload" as="image" fetchpriority="high">` into the document head via `useHead`. Carries `imagesrcset` + `imagesizes` so the preload scanner picks the same size the body's `<img>` will. For cross-origin URLs, also carries `crossorigin="anonymous"` to avoid double-fetch. Two priority `<Image>`s with the same `src` dedup to one preload via `@pyreon/head`'s LinkTag href-keying. Closes [#1351](https://github.com/pyreon/pyreon/issues/1351).
  - **Descriptor compat guardrail.** `import hero from './hero.png?optimize'` now produces a descriptor object whose `toString()` / `valueOf()` / `[Symbol.toPrimitive]` returns the URL — foreign code that does `<img src={hero}>` (a non-Pyreon component, a script that template-literals the import) continues to render the right image. Non-enumerable, doesn't show up in `JSON.stringify`. The descriptor is `Object.freeze`d so accidental mutation surfaces immediately.
  - **`createImageRegistry<K>(entries, { keyBy })`.** Build an asset registry from a directory of imports (typically `import.meta.glob({ eager: true })`). Default `keyBy: 'auto'` adds basename and basename-without-extension aliases so `<Logo image={logos('strv')}/>` works without typing the full path. `keyBy: 'path'` disables aliases. Dev-mode throws a descriptive "no image registered for X — registered keys: A, B, C" on miss; production uses the fallback parameter. The fallback can be `null` for opt-in skip-rendering.

  New tests: 35 specs across `image-bi-modal.test.tsx` (8), `image-priority-preload.test.tsx` (7, bisect-verified), `image-descriptor-tostring.test.ts` (8), `image-registry.test.ts` (12). The 7 priority-preload specs lock issue [#1351](https://github.com/pyreon/pyreon/issues/1351)'s validation matrix: positive emission with imagesrcset/imagesizes, crossorigin on cross-origin, no crossorigin on same-origin, no preload when non-priority (the negative), no preload when priority has no srcset/formats, dedup for same-src, and fallback srcset (not AVIF/WebP) when descriptor carries `formats`.

  Breaking change: the imagePlugin's emitted module for `?optimize` imports is no longer pure JSON. Anything that did `JSON.parse(emitted)` will break — use `import hero from './hero.png?optimize'` and read `hero.src` / `hero.srcset` directly (the descriptor is a real object). One test in the repo (`image-plugin-resolve.test.ts`) updated to extract via the new emit shape.

- [#1363](https://github.com/pyreon/pyreon/pull/1363) [`7b2eabf`](https://github.com/pyreon/pyreon/commit/7b2eabf34cf849b93f40da8bdf9bc679db0bec7f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<NoOptimize>` — subtree-scoped image optimization opt-out.

  Closes the third tier of the image opt-out grammar:

  | Tier         | API                                     | Shipped in                                               |
  | ------------ | --------------------------------------- | -------------------------------------------------------- |
  | **Per-call** | `<Image src={hero} optimize={false} />` | PR [#1353](https://github.com/pyreon/pyreon/issues/1353) |
  | **Subtree**  | `<NoOptimize><Image .../></NoOptimize>` | **this PR**                                              |
  | **Global**   | `zero({ image: false })`                | PR [#1356](https://github.com/pyreon/pyreon/issues/1356) |

  ```tsx
  import { NoOptimize, Image } from '@pyreon/zero'

  // Whole route renders bare <img>s (no aspect-ratio wrapper, no lazy load):
  export default function IconLibraryRoute() {
    return (
      <NoOptimize>
        <Image src={icon1} alt="Heart" width={24} height={24} />
        <Image src={icon2} alt="Star" width={24} height={24} />
      </NoOptimize>
    )
  }
  ```

  **Override grammar (any-of triggers bypass, but per-call `true` wins):**

  1. **Per-call `optimize={false}`** — local opt-out.
  2. **Surrounding `<NoOptimize>` boundary** — subtree opt-out.
  3. **Per-call `optimize={true}`** — explicit re-enable that overrides a parent `<NoOptimize>` (caller intent wins).
  4. **Inner `<NoOptimize disabled>`** — subtree-scoped opt-back-in for a region.

  ```tsx
  <NoOptimize>
    <Image src={icon} alt="bare" /> {/* bypassed by boundary */}
    <Image src={hero} alt="forced" optimize={true} /> {/* opt back IN per-call */}
    <NoOptimize disabled>
      <Image src={hero} alt="re-enabled" /> {/* opt back IN for subtree */}
    </NoOptimize>
  </NoOptimize>
  ```

  **Use cases:**

  - Whole routes that render only icons / sub-grid images (the optimization wrapper would distort the layout).
  - Subtrees server-rendered + statically cached (HTML emails, PDF documents, share cards) — wrapper overhead is wasted.
  - Hand-crafted `<picture>` markup where Pyreon's auto-`<picture>` would compete.

  **Type-level surface change**: `ImageDescriptorProps.optimize` and `ImageUrlProps.optimize` widen from `false` to `boolean`. `optimize={true}` was previously a TypeScript error; it now means "force optimization ON inside an outer `<NoOptimize>`." Existing `optimize={false}` callers are unaffected.

  **8 specs** lock the contract:

  - Drops every `<Image>` in subtree to bare `<img>` (no `aspect-ratio:` container)
  - Respects descriptor `src` in the bare img
  - Handles string-URL Image inside the boundary
  - Does NOT affect `<Image>`s OUTSIDE the boundary (positive both, isolation negative)
  - Inner `<NoOptimize disabled>` re-enables optimization for its subtree
  - Per-call `optimize={true}` overrides parent boundary (caller wins)
  - No boundary → behaves as before (default optimization)
  - Empty `<NoOptimize>` renders cleanly (no throw)

  **Bisect-verified** — replacing `useNoOptimize()` with `false` fails 3 of 8 specs (the boundary-dependent ones); 5 boundary-independent specs still pass.

  `23/23` verify-modes • `1271/1272` zero tests pass (+8 new) • typecheck + lint + 11/11 validate-fast clean.

  Subpath export at `@pyreon/zero/no-optimize`. Main entry re-exports `NoOptimize` + `useNoOptimize`. `NoOptimizeContext` is exported from the subpath only for advanced consumers wiring custom render paths.

- [#1366](https://github.com/pyreon/pyreon/pull/1366) [`75af4aa`](https://github.com/pyreon/pyreon/commit/75af4aac41cc60abecfd0a25f9522f4850bf9ece) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Resource hint primitives — `usePreconnect` / `useDnsPrefetch` / `usePreload`.

  Three documented Web Vitals resource hints with type-safe ergonomics. Each wraps `useHead` with the correct defaults + dedup behavior.

  ```tsx
  import { usePreconnect, useDnsPrefetch, usePreload } from '@pyreon/zero'

  export default function HomeRoute() {
    // Strong connection hint: full DNS + TCP + TLS handshake
    // (~100-300ms saved per origin). Use for 1-3 most-critical origins.
    usePreconnect('https://fonts.gstatic.com')
    usePreconnect('https://cdn.example.com')

    // Weak hint: DNS resolution only. Cheap fallback for older browsers
    // OR for origins that are likely-but-not-certain to be hit.
    useDnsPrefetch('https://analytics.example.com')

    // Strong fetch hint: tells the browser "fetch this NOW with this
    // priority bucket." Use for non-Image-priority LCP resources.
    usePreload('/hero.jpg', { as: 'image' })
    usePreload('/critical.css', { as: 'style' })
    usePreload('/api/critical.json', {
      as: 'fetch',
      type: 'application/json',
      crossorigin: 'anonymous',
    })

    return <h1>Home</h1>
  }
  ```

  **Correctness contracts handled automatically:**

  - **`usePreconnect`** defaults to `crossorigin="anonymous"` — without it the connection isn't reused by the credentialed fetch (defeats the hint for cross-origin fonts/APIs). Pass `{ credentials: true }` for the rare credentialed case.
  - **`useDnsPrefetch`** intentionally does NOT emit `crossorigin` — DNS resolution is scheme-agnostic.
  - **`usePreload`** REQUIRES `as` at the type level — the preload scanner ignores `<link rel="preload">` without it. Optional fields are only emitted when supplied.
  - **Dedup** — multiple calls with the same href emit ONE tag (via `@pyreon/head`'s LinkTag keying).

  **Why three primitives instead of one mega-hook**: each has different semantics. `preconnect` opens the full TLS connection (~3KB memory per origin); `dns-prefetch` is the cheaper-but-weaker fallback; `preload` requires per-resource type info (`as`, `type`, `imagesrcset`). Splitting prevents API soup.

  **Pairs with existing primitives:**

  - `usePreloadFont` (PR [#1359](https://github.com/pyreon/pyreon/issues/1359)) — font-specific preload with auto-MIME + CORS default
  - `<Image priority>` (PR [#1351](https://github.com/pyreon/pyreon/issues/1351) / [#1357](https://github.com/pyreon/pyreon/issues/1357)) — auto-preload of LCP images
  - `usePreload` — generic primitive for everything else (CSS at runtime, fetch responses, Web Workers, ServiceWorker scripts)

  **Combined Web Vitals impact** (with PR [#1356](https://github.com/pyreon/pyreon/issues/1356) image+font auto-wire + PR [#1365](https://github.com/pyreon/pyreon/issues/1365) script defer default + this PR's resource hints): a Pyreon app declaring 2-3 preconnects + 1 LCP preload via `usePreload` in its layout typically scores 95+ on Lighthouse's Performance category WITHOUT manual `<link>` plumbing.

  **API**:

  ```ts
  function usePreconnect(origin: string, opts?: { credentials?: boolean }): void
  function useDnsPrefetch(origin: string): void
  function usePreload(href: string, opts: PreloadOptions): void

  interface PreloadOptions {
    as:
      | 'script'
      | 'style'
      | 'image'
      | 'font'
      | 'fetch'
      | 'document'
      | 'audio'
      | 'video'
      | 'track'
      | 'object'
      | 'embed'
      | 'worker'
    type?: string
    crossorigin?: 'anonymous' | 'use-credentials'
    media?: string // mobile-only preload, etc.
    imagesrcset?: string // responsive image preload
    imagesizes?: string
    fetchpriority?: 'high' | 'low' | 'auto'
  }
  ```

  **14 specs** lock the contract:

  - usePreconnect: default crossorigin, credentials override, dedup
  - useDnsPrefetch: rel/href shape, no-crossorigin contract, dedup
  - usePreload: basic shape, type emit, responsive image attrs, fetchpriority, media, no-extra-attrs negative, dedup
  - Cross-hint composition: three hooks coexist with three distinct link tags

  **Bisect-verified**: replacing the `crossorigin: 'anonymous'` default in `usePreconnect` with `undefined` fails the load-bearing default spec; 13 other specs continue to pass.

  Subpath export at `@pyreon/zero/use-resource-hints`. Main entry re-exports all three hooks + the `PreloadOptions` type.

  23/23 verify-modes • 1278/1279 zero tests pass (+14 new) • 11/11 validate-fast • typecheck + lint clean.

- [#1358](https://github.com/pyreon/pyreon/pull/1358) [`2226a27`](https://github.com/pyreon/pyreon/commit/2226a2729de1fbc793cb5c79c082a743a0d1c5b6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): SSG injects per-route `<link rel="modulepreload">` (islands-safe) — closes [#1355](https://github.com/pyreon/pyreon/issues/1355)

  Vite already modulepreloads the single ENTRY's static graph, and the SSG
  pipeline preserves those links — but a route's own component chunk is
  lazy-imported, so the browser discovers it LATE in the network waterfall
  (each chunk only after the previous one parses). SSG now pre-declares the
  **per-route delta** in each prerendered page's `<head>`: the matched route
  chain's chunk(s) + their STATIC import closure, minus the entry graph the
  template already loads. The browser fetches the whole route graph in parallel
  from t=0.

  **Islands-safe by construction — the load-bearing constraint.** The closure
  follows only the Vite manifest's `imports` (static), NEVER `dynamicImports`.
  A route's `dynamicImports` are exactly the chunks the author DEFERRED — islands
  (`hydrate: 'never' | 'visible' | …`), `lazy()` components, heavy-module-in-handler.
  Preloading those would pull deferred code onto the first-paint critical path and
  defeat the islands model (a net perf regression). Following only `imports`
  structurally excludes them — verified end-to-end: an `island-demo` route's own
  chunk + the `island()` runtime are preloaded, but the deferred `IslandProbe`
  component chunk never is.

  - Default-on in `mode: 'ssg'`. Opt out with `zero({ ssg: { modulePreload: false } })`.
  - Enables Vite's `build.manifest` on the client build; the manifest is read +
    deleted post-build (internal artifact, never shipped to the host — unless the
    user enabled the manifest themselves, in which case it's left alone).
  - Degrades gracefully at every step: a missing/malformed manifest or an
    unresolvable route just yields no preload for that path. `modulepreload` is a
    non-load-bearing hint, so the page always still works.

  Gated by `verify-modes` (ssr-showcase × ssg): per-route delta present, per-route
  specificity (home page does NOT preload the about chunk), the IslandProbe chunk
  NEVER appears in any modulepreload (bisect-verified — making the closure follow
  `dynamicImports` fails the gate), and the build manifest is cleaned up. Plus 19
  unit specs over the resolver. Font preload was already shipped (`font.ts`); this
  PR is modulepreload only.

- [#1359](https://github.com/pyreon/pyreon/pull/1359) [`0eae5c8`](https://github.com/pyreon/pyreon/commit/0eae5c88fe01fc5129c2bef09135c325d7eb0337) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePreloadFont(href, opts?)` — runtime font-preload primitive.

  For fonts NOT in the global `zero({ font: { google, local } })` declaration — a route-specific display face, a conditionally-loaded variable font, a CDN-hosted brand font — `usePreloadFont` emits a `<link rel="preload" as="font">` into the document `<head>` at render time (via `useHead`, SSR-visible to the preload scanner).

  ```ts
  import { usePreloadFont } from "@pyreon/zero";

  export default function HeroRoute() {
    usePreloadFont("/fonts/display-bold.woff2");
    return <h1 style="font-family: 'Display Bold'">…</h1>;
  }
  ```

  Emitted:

  ```html
  <link
    rel="preload"
    as="font"
    href="/fonts/display-bold.woff2"
    type="font/woff2"
    crossorigin="anonymous"
  />
  ```

  **Three correctness contracts handled automatically:**

  1. **`crossorigin="anonymous"` by default** — the CSS Fonts spec requires CORS for every font fetch. Without `crossorigin`, the preload double-fetches (preload bypass + refetch under CORS, defeating the purpose). The helper sets it by default; override via `opts.crossorigin: 'use-credentials'` for the rare credential-bearing case.

  2. **`type` auto-inferred from extension** — preload scanner ignores `as=font` preloads without a matching MIME type. Mapping: `.woff2 → font/woff2`, `.woff → font/woff`, `.ttf → font/ttf`, `.otf → font/otf`, `.eot → application/vnd.ms-fontobject`. Case-insensitive; strips query string + fragment before matching. Unknown extension falls back to `font/woff2`. Pass `opts.type` to override.

  3. **Dedup** — two `usePreloadFont(href)` calls with the same href emit ONE preload (via `@pyreon/head`'s LinkTag href-keying).

  Exports: `usePreloadFont` (helper), `PreloadFontOptions` (options interface), `inferFontMimeType` (the pure MIME-inference fn — exposed for testing + custom integrations).

  **Bisect-verified.** 19 unit tests (10 `inferFontMimeType` cases + 9 SSR `renderWithHead` round-trips). Dropping the `crossorigin: 'anonymous'` default fails 2 of 9 SSR specs with `expected to contain crossorigin="anonymous"`.

  Documented in `docs/docs/zero.md` → Font Optimization → `usePreloadFont`.

- [#1356](https://github.com/pyreon/pyreon/pull/1356) [`960d075`](https://github.com/pyreon/pyreon/commit/960d075e71df0bb1830777157cc0f7dd39a2ba85) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ image, font })` — auto-wire imagePlugin and fontPlugin out of the box.

  `@pyreon/zero` now auto-wires `imagePlugin()` and `fontPlugin()` into the Vite plugin chain. The original "out of the box optimization" goal — a user adds `pyreon()` + `zero()` to vite.config and `<Image src={import('./hero.png?optimize')} />` Just Works without knowing the imagePlugin API.

  ```ts
  // vite.config.ts — before: 4 plugins, must know each one
  import { pyreon } from '@pyreon/vite-plugin'
  import { zero } from '@pyreon/zero'
  import { imagePlugin } from '@pyreon/zero/image-plugin'
  import { fontPlugin } from '@pyreon/zero/font'

  export default {
    plugins: [
      pyreon(),
      zero(),
      imagePlugin({ formats: ['avif', 'webp'] }),
      fontPlugin({ google: ['Inter:wght@400;700'] }),
    ],
  }

  // After: 2 plugins, config flows through zero()
  export default {
    plugins: [
      pyreon(),
      zero({
        image: { formats: ['avif', 'webp'] },
        font: { google: ['Inter:wght@400;700'] },
      }),
    ],
  }
  ```

  Opt-out:

  - `zero({ image: false })` — skip the imagePlugin entirely (no `?optimize` import handling, no AVIF/WebP, no sharp pulled in)
  - `zero({ font: false })` — skip the fontPlugin

  `{}` (or omitted) auto-wires with the plugin's own default config. Pass a config object to override. Same shape every Vite-plugin auto-wire follows — no special API.

  Verified across all 23 verify-modes cells (SSG / SSR / ISR / SPA / per-adapter / islands / native) — no mode is affected by the auto-wire. Bisect-verified at the unit layer: the 9-spec `zero-auto-wire-plugins.test.ts` gate fails with `expected names to include 'pyreon-zero-images'` when the auto-wire branch is removed.

  The previous `mode → companion plugin wiring` tests in `vite-plugin-config.test.ts` were updated to pass `image: false, font: false` so they keep asserting the mode-companion contract (orthogonal to auto-wire).

### Patch Changes

- [#1361](https://github.com/pyreon/pyreon/pull/1361) [`1cfb381`](https://github.com/pyreon/pyreon/commit/1cfb3811bff4986e23965e1ec60c22ed7c3e369d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): adapters scope immutable cache to the served `<base><assetsDir>` URL prefix, not a hardcoded `/assets/`

  Every deploy adapter pinned its 1-year `immutable` cache rule to `/assets/*` —
  the _default_ Vite `build.assetsDir` at the root `base`. Two real deploy shapes
  silently lost the long-cache treatment (hashed chunks re-fetched every release,
  even though the hashes never change):

  - a **custom `assetsDir`** (`build: { assetsDir: 'static' }`) → chunks at `/static/`
  - a **subpath deploy** (`zero({ base: '/blog/' })`) → chunks at `/blog/assets/`

  The resolved `assetsDir` (from `configResolved`) is now threaded into
  `adapter.build(options)` via `AdapterBuildOptions.assetsDir`, and the **CDN
  adapters** scope their rule to the full served URL prefix `<base><assetsDir>`
  (via a new exported `assetUrlPrefix(base, assetsDir)` helper):

  - **vercel** — `config.json` route `src: '<base><assetsDir>/(.*)'` (SSG + SSR)
  - **netlify** — `netlify.toml [[headers]] for = "<base><assetsDir>/*"` (SSG + SSR)
  - **cloudflare** — `_headers` `<base><assetsDir>/*` + `_routes.json` exclude (SSG + SSR)

  **node / bun stay `assetsDir`-only (no base) by design** — their self-hosted
  handler serves files by raw `url.pathname` with no base-stripping, so a subpath
  deploy isn't supported there regardless; threading `base` into only the cache
  check would imply support that doesn't exist (documented inline).

  Defaults to root `/` + `'assets'` when absent — **no behavior change for the
  common case**. Bisect-verified by `adapters.test.ts` (custom `assetsDir` and
  `base: '/blog/'` each scope every CDN adapter; node/bun honor `assetsDir` but
  NOT `base`; default stays `/assets/`) + two end-to-end `examples/ssr-showcase`
  builds — one with `assetsDir: 'static'` asserting `/static/(.*)`, one with
  `base: '/blog/'` + `assetsDir: 'static'` asserting `/blog/static/(.*)` matches
  the actual asset URLs in the rendered HTML.

- [#1352](https://github.com/pyreon/pyreon/pull/1352) [`52c6d2b`](https://github.com/pyreon/pyreon/commit/52c6d2b23e2c886a6156a0bc19ed58598f2672d7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): node/bun adapters cached `immutable` by file EXTENSION, not by hashed-asset path — deploy-poisoning bug

  The self-hosted `nodeAdapter` / `bunAdapter` emitted-server handlers set
  `Cache-Control: public, max-age=31536000, immutable` for **any** `.js`/`.css`
  file, keyed on the extension. Vite only content-hashes files under `/assets/`;
  a non-hashed root file — `public/sw.js` (service worker), `public/config.js`,
  any unhashed `.css` — therefore got a **1-year immutable cache**, making a stale
  copy effectively **unevictable** (a poisoned service worker is the classic
  deploy-breaking case). The platform adapters (vercel / netlify) were already
  correct — they scope immutable to `/assets/(.*)`.

  The handlers now immutable-cache **only** paths under `/assets/` (Vite's hashed
  output dir, matching vercel/netlify), serve `*.html` with
  `public, max-age=0, must-revalidate` (prerendered pages change every deploy —
  previously they could be served stale for up to an hour), and fall back to
  `public, max-age=3600` for everything else (non-hashed `.js`/`.css`, images,
  fonts, public assets).

  Bisect-verified by the node + bun spawn-and-curl runtime-contract tests
  (`adapters.test.ts`): a `/assets/*.js` returns `immutable` while a root `/sw.js`
  must NOT — reverting to the extension-keyed handler fails both.

- [#1354](https://github.com/pyreon/pyreon/pull/1354) [`18bb9ce`](https://github.com/pyreon/pyreon/commit/18bb9ce8324cd6975fd7ce9e3a8061ea191f1b15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): cloudflareAdapter emits `_headers` pinning `/assets/*` immutable

  The Cloudflare adapter emitted `_routes.json` (function routing) but **no cache
  config** — so content-hashed `/assets/*` chunks inherited Cloudflare Pages'
  short default and got re-fetched on every release window, even though they never
  change. Vercel (`config.json` routes) and Netlify (`netlify.toml [[headers]]`)
  already emit the `/assets/*` immutable rule; Cloudflare was the gap.

  `cloudflareAdapter().build()` now writes `dist/_headers` (Cloudflare Pages +
  Netlify format) for both SSG and SSR:

  ```
  /assets/*
    Cache-Control: public, max-age=31536000, immutable
  ```

  Only `/assets/*` (Vite's content-hashed output) is immutable — HTML, favicon,
  sitemap, robots all fall through to the host's revalidating default, so a deploy
  is never served stale. A **user-provided `_headers`** (e.g. copied from
  `public/_headers`) is respected: if it already declares an `/assets/` policy
  it's left untouched; otherwise the framework block is appended so user and
  framework rules coexist.

  The `staticAdapter` deliberately stays a no-op (it's host-agnostic; a
  Netlify/CF-specific `_headers` would be scope-creep — static deploys to GitHub
  Pages / S3 don't read it).

  Bisect-verified by `adapters.test.ts` (cloudflare SSG: `_headers` carries the
  `/assets/*` immutable rule and does NOT target favicon/sitemap/`.html`; user
  `/assets/` policy preserved; user `/api/*` rule + framework `/assets/*` rule
  coexist).

- [#1346](https://github.com/pyreon/pyreon/pull/1346) [`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: Cloudflare (workerd) SSR deploy — guard singleton sentinel against undefined import.meta.url + inline the built SSR template

  Cloudflare Pages SSR (`mode: "ssr"` / `"isr"` with `adapter: "cloudflare"`) ran in workerd, where two assumptions of the SSR path broke (verified in the real runtime via `wrangler pages dev` — a Node-side test can't catch either):

  - **`@pyreon/reactivity`** — `normalizeLocation` no longer crashes when a runtime passes `undefined`/empty `import.meta.url` (workerd does). A bare `url.indexOf('?')` threw `Cannot read properties of undefined (reading 'indexOf')` at module init, taking down every `@pyreon`-based Cloudflare Worker at startup. The guard returns `"<unknown>"`; duplicate detection keys on the package name + location, so a single re-registering instance is idempotent (same-location early-return) and the only degraded case (two genuinely-distinct `<unknown>` instances → missed duplicate) is the documented safe failure mode and structurally unreachable in workerd's single bundle.
  - **`@pyreon/zero`** — the cloudflare adapter inlines the built `index.html` (with the hashed client entry) into `globalThis.__PYREON_SSR_TEMPLATE__` in `_worker.js` and dynamic-imports the handler, so the global is set before `createServer → readBuiltTemplate` evaluates. workerd has no filesystem, so the prior `readFileSync` template path couldn't reach the staged sibling → SSR rendered but shipped the dev `entry-client.ts` and never hydrated. `readBuiltTemplate` now reads the global first, falling back to `readFileSync` for Node runtimes (node/bun/vercel/netlify). Requires the `nodejs_compat` flag (the create-zero cloudflare scaffold sets it).

  Both `patch` — bug fixes, no public API change.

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

- [#1339](https://github.com/pyreon/pyreon/pull/1339) [`1b1f4d3`](https://github.com/pyreon/pyreon/commit/1b1f4d326dc18c84672db82699f592869831bf0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): SSR/ISR deploy follow-ups from code review (static .html, no double client-entry, adapter dedup)

  Post-review quality fixes to the SSR/ISR deploy path:

  - **Static `.html` assets are served again.** The node/bun production servers
    excluded ALL `.html` from static serving to stop `/` shipping the SSR
    template shell — but that also 404'd legit `public/*.html` assets (they fell
    through to the SSR handler with no matching route). Removing the `/` →
    `index.html` mapping already makes `/` server-render; the servers now serve
    any existing file (incl. `.html`), so a static `/legal.html` works while `/`
    still SSRs.
  - **No double client-entry script.** `createServer` only auto-loads the built
    production template (`dist/server/template.html`) when the caller customized
    NEITHER `template` NOR `clientEntry` — previously an explicit `clientEntry`
    alongside the auto-template injected two module scripts. JSDoc now documents
    pairing a hand-supplied built `template` with `clientEntry: false`. (A missing
    template in the zero-config path is a build error the SSR plugin reports at
    build time + verify-modes / the ssr-node·isr-node e2e gate it — no runtime
    warning needed.)
  - **Shared `stageClientThenServer` adapter helper.** All six deploy adapters
    staged client+server with a hand-maintained `'server'` entry in each
    `preserve` list (a silent-stomp foot-gun if one forgot it). The new helper
    derives the server segment from `serverEntry` and always preserves it,
    removing that duplication across node/bun/vercel/netlify/cloudflare.

  Pure refactor + edge-case fixes — no change to the happy-path deploy output
  (verify-modes + ssr-node/isr-node e2e unchanged green); adds a static-`.html`
  runtime test (bisect-verified) + `stageClientThenServer` unit tests.

- [#1364](https://github.com/pyreon/pyreon/pull/1364) [`102617b`](https://github.com/pyreon/pyreon/commit/102617b06110394a9c32b7de9cf01da0286489ee) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePreloadFont` (PR [#1359](https://github.com/pyreon/pyreon/issues/1359)) — verify-modes cell + real-Chromium e2e coverage.

  Closes the coverage gap disclosed in PR [#1359](https://github.com/pyreon/pyreon/issues/1359): previously only SSR-extraction unit tests asserted the head-string shape via `renderWithHead`. Now the runtime behavior is locked at three layers:

  1. **`examples/ssr-showcase/src/routes/font-preload-probe.tsx`** — exercises three `usePreloadFont` calls: a local-origin font, a cross-origin CDN font with explicit type override, and a duplicate of the first (forces the dedup contract).

  2. **verify-modes** `ssr-showcase × ssg` cell — asserts the prerendered `dist/font-preload-probe/index.html` contains:

     - `<link rel="preload" as="font" href="/fonts/display-bold.woff2" type="font/woff2" crossorigin="anonymous">` (×1 — dedup'd)
     - `<link rel="preload" as="font" href="https://cdn.example.com/brand.woff2" type="font/woff2" crossorigin="anonymous">`
     - **Dedup contract**: 2 calls with the same href → exactly 1 preload tag.
     - **Type contract**: `type="font/woff2"` present (scanner ignores `as=font` without matching MIME).
     - **CORS contract**: `crossorigin="anonymous"` present (CSS Fonts spec — without it the browser double-fetches).

  3. **Real-Chromium e2e** (2 specs in `e2e/ssr-showcase.spec.ts`):
     - Both distinct preloads present in the **initial HTML response** (before hydration — the preload scanner can act on them).
     - Same-href dedup: exactly 1 preload tag for the duplicated href.

  **Bisect-verified end-to-end**: removing the `crossorigin: 'anonymous'` default in `usePreloadFont` → verify-modes SSG cell fails with `font-preload-probe: preload missing crossorigin="anonymous"`. Restored → 23/23 cells + 2/2 e2e specs pass.

  Same coverage shape PR [#1357](https://github.com/pyreon/pyreon/issues/1357) brought to `<Image priority>`. The combination of (a) build-artifact assertion in verify-modes + (b) real-Chromium SSR HTML inspection in e2e is the framework's regression gate for any feature emitting tags via `useHead` at render time.

  23/23 verify-modes • 2/2 new e2e specs • 11/11 validate-fast • typecheck + lint clean.

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`4c9844d`](https://github.com/pyreon/pyreon/commit/4c9844d4a408549ad48e3d93bbf686ba946032da), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`a158aba`](https://github.com/pyreon/pyreon/commit/a158abac7a04f940a56608425ab63a4c8d72fb35), [`d040055`](https://github.com/pyreon/pyreon/commit/d040055e793c3b3e68cd58a286327655aee7ab6e), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/meta@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.29.0

### Minor Changes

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

- [#1324](https://github.com/pyreon/pyreon/pull/1324) [`64b7feb`](https://github.com/pyreon/pyreon/commit/64b7feb2ea133dd67915d3c3924781cb8fc4a3c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(zero): add 31 real tests for cors / rate-limit / env helpers

  31 new tests in `branch-coverage-real.test.ts` covering:

  - `corsMiddleware` preflight (204 + credentials variants), non-matching
    origin, exposedHeaders, Vary: Origin gating, unknown-config fallback
  - `rateLimitMiddleware` first-request headers, 429 on overflow, onLimit
    callback, include/exclude filters, custom keyFn
  - `env.str/num/bool/url/oneOf` parse + required + default matrix
    (rejection cases, empty/undefined → default, invalid input throws)

  Branches lifted 87.17% → 88.84% (+1.67pp).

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

- [#1318](https://github.com/pyreon/pyreon/pull/1318) [`88a42f7`](https://github.com/pyreon/pyreon/commit/88a42f7620f4c9a4a3df0d6b730294a4f91c94ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): inner SSR/SSG sub-build inherits `build.assetsInlineLimit` + `assetsDir` from the outer config

  The SSG/SSR/ISR plugins run a programmatic inner `vite build` with `configFile:
  false` (it must not re-load and re-run the user's whole `vite.config.ts`). As a
  side effect the inner build also dropped the user's `build.assetsInlineLimit`,
  falling back to Vite's 4 KB default — so a `<= 4 KB` image the client build
  emitted as a hashed file (`/assets/logo-HASH.png`) was inlined as a `data:` URI
  in the SSR/SSG-rendered HTML. The two builds then disagreed on the `<img src>`
  of every small image: an avoidable hydration mismatch, and (combined with the
  SSR URL guard) the reason small placeholder images could vanish from static
  output.

  The plugins now capture `build.assetsInlineLimit` and `build.assetsDir` in
  `configResolved` and thread them into the inner build, so asset emission is
  identical across the client and SSR/SSG builds. Settings that are deliberately
  SSR-runtime-specific (`target: 'esnext'`, ES output, `node:` externals) are
  NOT inherited. Apps that never set `assetsInlineLimit` see no change (the inner
  build keeps Vite's default).

  Verified with a real Vite SSR build: the default inlines a sub-4 KB PNG as a
  `data:` URI; with the propagated `assetsInlineLimit: 0` it emits a file
  reference — matching the client build.

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`6b97bcc`](https://github.com/pyreon/pyreon/commit/6b97bcc78493586d7fb2134c85714a0b990ff1c9), [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770), [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484), [`99f9bad`](https://github.com/pyreon/pyreon/commit/99f9bad4df69aac46ec947e8176ff75a68722bcd), [`601ad29`](https://github.com/pyreon/pyreon/commit/601ad29f41df0bf96a50136111355b26e8fd6bfe), [`e940031`](https://github.com/pyreon/pyreon/commit/e940031e4d5f754fb47b01187e1a1016b55b965d), [`f5e6ff8`](https://github.com/pyreon/pyreon/commit/f5e6ff8d24cbf1e152717d4b192576200cd3c83d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`78feab2`](https://github.com/pyreon/pyreon/commit/78feab2aaa4d6051a4aa726a7d0f4c2a02cb6cde), [`9a863b7`](https://github.com/pyreon/pyreon/commit/9a863b71e946898ab2a8dac7051cef30adada7b4), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe), [`0ef3f45`](https://github.com/pyreon/pyreon/commit/0ef3f4591fdd7339a0dd597dabc27295eeb09669)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/meta@0.33.0
  - @pyreon/sized-map@0.33.0

## 0.28.1

### Patch Changes

- [#1224](https://github.com/pyreon/pyreon/pull/1224) [`d9cee0b`](https://github.com/pyreon/pyreon/commit/d9cee0beecf7e9718e0e8d6d763afdb9ce8230d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift node-side coverage to ≥95% statements. Exclude `src/ssr-plugin.ts` + `src/ssr-build-shared.ts` from node-side coverage — both are Vite build-time hooks for `mode: 'ssr' | 'isr'` that run only during real `vite build` (exercised by verify-modes ssr-showcase × ssr/isr cells + e2e). Bump `coverageThresholds.statements` 94 → 95, `functions` 94 → 95, `lines` 94 → 95.

- Updated dependencies [[`a8452b5`](https://github.com/pyreon/pyreon/commit/a8452b5780a19695fee8031ae625ab7c384fc3d5), [`a448ff4`](https://github.com/pyreon/pyreon/commit/a448ff4fa5b5627622be0fcd7fbe65b5f8c51991), [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0)]:
  - @pyreon/router@0.28.1
  - @pyreon/sized-map@0.28.1
  - @pyreon/head@0.28.1
  - @pyreon/server@0.28.1
  - @pyreon/vite-plugin@0.28.1
  - @pyreon/runtime-server@0.28.1
  - @pyreon/meta@0.28.1

## 0.28.0

### Minor Changes

- [#1198](https://github.com/pyreon/pyreon/pull/1198) [`889cf5a`](https://github.com/pyreon/pyreon/commit/889cf5aec04dd41a37dd4d47edcdad358e23f3a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: `<OptimizedImage source={img} />` + `pyreon/no-discarded-optimize-fields` lint rule

  Two complementary defenses against the [#1](https://github.com/pyreon/pyreon/issues/1) real-world CLS cause — pulling just
  `hero.src` off a `?optimize` import onto a raw `<img>`, silently dropping
  `width` / `height` / `srcset` / `placeholder` / `formats`.

  - **`@pyreon/zero`**: new `<OptimizedImage source={hero} alt="…" />` — a one-prop
    form of `<Image>` that spreads the WHOLE `?optimize` descriptor, so no field
    can be forgotten. `<Image {...hero} />` still works; this removes the "did I
    remember every field?" step. Display props pass through alongside `source`.
  - **`@pyreon/lint`**: new opt-in, `@pyreon/zero`-dep-gated frontend rule
    `pyreon/no-discarded-optimize-fields` flags `<img src={x.src}>` where `x` is a
    `?optimize` import, pointing at `<OptimizedImage>` / `<Image {...x}>`. Off in
    `recommended`/`strict`/`app`/`lib`; on in `best-practices`. (87 rules total.)
  - `@pyreon/mcp`: api-reference regenerated from the updated manifests.

  The audit also asked to "brand"/rename the `ProcessedImage` type — intentionally
  skipped: the type is already named and the lint rule keys off the `?optimize`
  import query, not the type name, so a rename would be churn with no detection gain.

- [#1195](https://github.com/pyreon/pyreon/pull/1195) [`bb6a0e3`](https://github.com/pyreon/pyreon/commit/bb6a0e38ae15a8f195ed6c0b975f63ebec8663cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): `sitemap.trailingSlash` option (`'always' | 'never' | 'preserve'`)

  Adds a trailing-slash policy to `SitemapConfig`, applied to every non-root
  `<loc>` and hreflang `href`. Default `'preserve'` is a no-op (no behaviour
  change). Set `'always'` when deploying SSG output to a host that 301-redirects
  `/path` → `/path/` (GitHub Pages, directory-style Netlify / Cloudflare Pages) so
  the sitemap stops emitting redirect-triggering URLs — closes the bokisch.com
  0.27.1 Lighthouse "Avoid multiple page redirects" finding (~160ms).

  Default kept `'preserve'` rather than auto-switching on adapter, since not every
  SSG host redirects — opt in to match your host. `@pyreon/mcp` api-reference
  regenerated from the updated manifest.

### Patch Changes

- [#1193](https://github.com/pyreon/pyreon/pull/1193) [`582e58a`](https://github.com/pyreon/pyreon/commit/582e58a6b65a73a292b88eb83ec64651bc856810) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): 404 pages force `noindex` over an index-permitting `<Meta>` robots default

  `ensureNoindexMeta` previously bailed out whenever the rendered 404 head already
  contained any `<meta name="robots">`. But `<Meta>` emits its `index, follow`
  default whenever the user doesn't pass an explicit `robots`, so every `_404.tsx`
  that used `<Meta>` (the common case, for title/canonical) silently shipped an
  **indexable** 404. A 404 is never indexable, so the helper now OVERRIDES an
  index-permitting robots value (`index, follow` / `all`) to `noindex, nofollow`
  while still preserving a deliberate `noindex` / `none` directive verbatim.

  Closes the bokisch.com 0.27.1 Lighthouse finding (`<meta name="robots"
  content="index, follow">` on the live `/404.html`). Applies to both the
  runtime SSR path (`render404Page`) and the SSG build path
  (`__renderNotFound`) since they share this boundary.

- [#1196](https://github.com/pyreon/pyreon/pull/1196) [`2bb68fb`](https://github.com/pyreon/pyreon/commit/2bb68fb773b86444810e7b865bc46f7da4058441) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(zero): clarify `<Image raw>` CLS contract + lock the default `<Image>` aspect-ratio reservation

  The default `<Image>` already prevents CLS by reserving `aspect-ratio` +
  `max-width` on its container — but that contract was only covered by a
  local _copy_ of the style-assembly logic in tests, so a regression in the
  real `useImage` hook would not have been caught. Adds a regression test
  asserting the **real** `useImage().containerStyle` carries the
  reserved-box declarations.

  Also clarifies the `raw` mode JSDoc: raw is still CLS-safe (the
  `width`/`height` attributes drive `aspect-ratio` via the UA stylesheet);
  the _explicit_ `aspect-ratio` CSS is deliberately omitted so it can't
  fight a custom absolute-positioned layout.

  No runtime behavior change.

- Updated dependencies [[`1aeb610`](https://github.com/pyreon/pyreon/commit/1aeb610a10ce5069b52b2882a6175a16c16483b3)]:
  - @pyreon/sized-map@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/meta@0.33.0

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
  - @pyreon/router@0.27.1
  - @pyreon/head@0.27.1
  - @pyreon/runtime-server@0.27.1
  - @pyreon/server@0.27.1
  - @pyreon/vite-plugin@0.27.1
  - @pyreon/meta@0.27.1

## 0.27.0

### Minor Changes

- [#1183](https://github.com/pyreon/pyreon/pull/1183) [`07233f0`](https://github.com/pyreon/pyreon/commit/07233f0870e3e1f3672bc7d4ca5a1b21c466fa78) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **404 pages now ship `<meta name="robots" content="noindex, nofollow">` by default.**

  The framework knows it's emitting a 404 — `render404Page()` (runtime) and the SSG plugin's per-locale `__renderNotFound` writeFile path (build-time) both go through one boundary. Pre-fix, the `<Meta>` component's default of `'index, follow'` reached `dist/404.html` unmodified because most `_404.tsx` examples don't override the robots meta. Result: search engines indexed and ranked the 404 page, blog-style 404 templates without explicit `<Meta robots="noindex">` leaked thin/canonical-conflict content into the index.

  New shared helper `ensureNoindexMeta(html)` (`packages/zero/zero/src/not-found.ts`) injects the noindex tag into the rendered head IF no `<meta name="robots">` is already present:

  - **User override always wins** — any explicit `<Meta robots="...">` (or hand-written meta in the template) is preserved verbatim. Case-insensitive regex covers single AND double quotes, any attribute order.
  - **Idempotent** — calling on already-injected HTML returns it unchanged. Safe to re-run.
  - **Safe on body-only fragments** — when no `</head>` is found, returns the input unchanged rather than emitting a stray meta outside any document structure.

  Wired at TWO emit boundaries:

  - `render404Page()` (runtime — dev SSR + production handler fallback + `handle404`)
  - SSG plugin's per-locale 404 emit path (`__renderNotFound` → `ensureNoindexMeta(injectIntoTemplate(template, result))` → writeFile)

  Apps that DO want their 404 indexed can opt in with `<Meta robots="index, follow">` in their `_404.tsx` — the framework respects the override.

- [#1181](https://github.com/pyreon/pyreon/pull/1181) [`94d8704`](https://github.com/pyreon/pyreon/commit/94d87048c270699ff8d4fd2946edb56c135c76cf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **ISR `cacheKey` default changed from `url.pathname` to `url.pathname + url.search`** + new dev-mode warning at handler init when no `cacheKey` is configured.

  **Why** — the pre-fix default silently served `/posts?id=42` HTML for `/posts?id=99` requests because both URLs collapsed to the same cache entry `/posts`. Visibly wrong content, structurally invisible to tests that probe one URL per route. M1.1's opt-in `cacheKey` was a band-aid; the unsafe default was the actual bug. The new default matches Next.js ISR + RSC conventions: query strings carry session IDs, pagination state, sort/filter selectors that all affect rendered HTML — they belong in the key.

  **Cookies / Authorization headers are still NOT included by default** — auth-gated content still requires an explicit `cacheKey`. The auth-incompatibility caveat from M1.1 survives, just narrower in scope.

  **One-time dev-mode warning** fires at handler init when `cacheKey` is undefined (gated on bare `process.env.NODE_ENV !== 'production'` so it tree-shakes in production; deduped via WeakSet so a busy CMS doesn't spam logs; per-handler-instance contract). The warning names BOTH trade-offs inline so the fix is one log away:

  - **AUTH-UNSAFE** → `cacheKey: (req) => `${pathname}::${session}`` to vary by user
  - **HIGH-CARDINALITY** → `cacheKey: (req) => new URL(req.url).pathname` to strip analytics tokens (`utm_*`, `fbclid`, `gclid`)

  **Breaking default change in a minor bump** (pre-1.0 framework convention): apps relying on `pathname`-only caching with high-cardinality URLs will see cache growth proportional to unique query strings. The warning at handler init names the fix. To preserve the pre-fix behavior: `cacheKey: (req) => new URL(req.url).pathname`.

- [#1178](https://github.com/pyreon/pyreon/pull/1178) [`a92b6f6`](https://github.com/pyreon/pyreon/commit/a92b6f64f56760b77f2c254522bfb74e4b2ffb67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Auto-build the SSR/ISR server handler bundle when `mode: "ssr"` or `mode: "isr"` is set. Previously `vite build` produced only the client bundle and no `dist/server/entry-server.js`, leaving SSR/ISR apps unable to deploy without a manual `vite build --ssr` flag or a hand-written build script. `Adapter.build({ kind: 'ssr', … })` was implemented for all 6 adapters (vercel/cloudflare/netlify/node/bun/static) but never invoked from any production code path.

  The new `ssrPlugin()` (auto-wired into `zeroPlugin()` when `mode === 'ssr' | 'isr'`) closes that gap, mirroring the SSG plugin precedent exactly: `apply: 'build'`, `enforce: 'post'`, per-mode env-flag gate (`PYREON_ZERO_SSR_INNER_BUILD`, distinct from SSG's `PYREON_ZERO_SSG_INNER_BUILD`). When `src/entry-server.ts` exists, that file is the bundle entry (preserves user-authored middleware / mode overrides / actions config). When absent, the plugin synthesizes the canonical `createServer({ routes, routeMiddleware, apiRoutes })` shape and cleans it up after the build. `adapter.build({ kind: 'ssr', … })` is invoked after the bundle lands; adapter throws are logged but not rethrown so the SSR bundle stays usable for hand-deploys.

  Shared infrastructure between SSG and SSR/ISR (env-flag set/clear, atomic-write helpers, mkdir-cache, synthetic-entry materialization) lives in `ssr-build-shared.ts` so the two plugins can never independently drift their cleanup contracts.

  `zeroPlugin()` now returns `[mainPlugin, ssrPlugin]` for SSR/ISR (same shape it already used for SSG). Consumer code `plugins: [pyreon(), zero()]` is unchanged — Vite's plugins array natively accepts nested arrays.

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/meta@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.3
  - @pyreon/router@0.26.3
  - @pyreon/runtime-server@0.26.3
  - @pyreon/server@0.26.3
  - @pyreon/vite-plugin@0.26.3
  - @pyreon/meta@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.2
  - @pyreon/router@0.26.2
  - @pyreon/runtime-server@0.26.2
  - @pyreon/server@0.26.2
  - @pyreon/vite-plugin@0.26.2
  - @pyreon/meta@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.26.1
  - @pyreon/router@0.26.1
  - @pyreon/runtime-server@0.26.1
  - @pyreon/server@0.26.1
  - @pyreon/vite-plugin@0.26.1
  - @pyreon/meta@0.26.1

## 0.26.0

### Minor Changes

- [#1115](https://github.com/pyreon/pyreon/pull/1115) [`c2d0f34`](https://github.com/pyreon/pyreon/commit/c2d0f34578624f7284842f4f8558e613e969053d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): ISR cross-user header leak — extend isCacheable + add responseFilter (PR 4)

  **Bug**: ISR's `isCacheable` checked ONLY status code + presence of `Set-Cookie`. Responses carrying `Cache-Control: private | no-store | no-cache`, `Authorization`, or `Vary: Cookie | Authorization` were happily cached and replayed to OTHER users via the default `cacheKey: url.pathname`. Cross-user data leak — an auth-gated page rendered for user Alice could be served from cache to user Bob.

  **Why security-shaped**: the default `cacheKey: url.pathname` makes this trivially exploitable. RFC 7234 explicitly lists these directives as "do not share across users"; honoring them is table-stakes for any HTTP cache.

  **Fixes**:

  1. **Extended `isCacheable` checks** (defense in depth at both cache-miss + revalidate sites):
     - `Cache-Control: private | no-store | no-cache` → refuse
     - `Authorization` response header → refuse
     - `Vary: Cookie | Authorization | *` without explicit `cacheKey` → refuse (with dev warning)
     - `Vary: Cookie | Authorization` WITH explicit `cacheKey` → ALLOW (user opted into per-cookie keying)
     - Case-insensitive directive matching throughout
  2. **New `responseFilter?: (res: Response) => Response | null` config** — final-say override. Returns `null` to bypass cache, or a NEW Response to cache instead. Runs BEFORE body consumption so re-construction with `res.body` works.

  **Bisect-verified**: 12 new regression tests in `isr.test.ts`; 9 fail with reverted source (`expected 'MISS' to be 'BYPASS'` across all the Cache-Control / Vary / Authorization disqualifiers). Restored → 1017/1018 zero tests pass.

  The remaining items from the audit's ISR cluster (auto-wire `mode: 'isr'`, AbortController for revalidation timeout, get-then-delete race, null-revalidate forever-stale) are bundled into **PR 5** (week-2 SSR correctness sprint) per the campaign plan.

- [#1112](https://github.com/pyreon/pyreon/pull/1112) [`537f0a5`](https://github.com/pyreon/pyreon/commit/537f0a5e326a6cc37dd95dd978b474c9a51867e6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero)!: drop internal RouterProvider from `createApp` — fixes production SSR loader-data drop + cross-request data leak (S1)

  **Bug (production SSR only)**: `createServer` calls `createApp({ routes })` ONCE at module init. The returned `App` wrapped itself in `<RouterProvider router={buildTimeRouter}>`. `createHandler` then wraps a SECOND time with the per-request router. `useContext` picks the innermost frame → every `RouterView` / `useLoaderData()` consumer reads the **build-time** router, not the per-request one.

  **Symptoms**:

  - SSR HTML ships with empty loader sections (loaders write to per-request router; readers see build-time router)
  - Concurrent requests cross-contaminate via the shared build-time `_loaderData` Map (request-specific data crosses users)

  **Why undetected**: dev `renderSsr` calls `createApp` per-request (masks the bug). SSG `renderPath` calls per-path (masks). Tests passed bare components to `createHandler` (bypassed `createApp`). Only production `createServer` exposed the bug.

  **Fix**: `App` is now router-agnostic. The per-request `RouterProvider` lives at every call site:

  - `createHandler` (production SSR) — unchanged
  - `renderSsr` (dev) — now wraps with `routerInst`
  - `renderPath` (SSG) — now wraps with the per-path router
  - `startClient` (browser) — now wraps with the client router

  **Breaking change**: `createApp` still returns `{ App, router }` for back-compat, but consumers must no longer rely on `App`'s internal RouterProvider — every call site must wrap with `<RouterProvider router={...}>` explicitly. The four shipped call sites are already updated.

  Bisect-verified by 2 new regression tests in `app.test.ts`: (1) `loader data reaches RouterView in production SSR via createApp→createHandler`; (2) `concurrent requests with different loaders do NOT cross-contaminate`. Both fail with the source reverted (`expected '...' to contain 'value:loader-output'` / `'who:alice'`).

  125/125 e2e tests pass (main + ssg-i18n + ssg-subpath). 1007/1008 zero unit tests pass (1 pre-existing skip). Typecheck + lint clean.

- [#1113](https://github.com/pyreon/pyreon/pull/1113) [`5ee742a`](https://github.com/pyreon/pyreon/commit/5ee742aa8a83e66664220494dc0e20a3bb16d8b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero)!: server actions security baseline — full UUID + CSRF Origin check + auto-wire (S2)

  **Bug (security-critical)**: `defineAction()` IDs were `crypto.randomUUID().slice(0, 8)` (32 bits → birthday collision at ~65k actions). The `/_zero/actions/<id>` endpoint accepted any POST with **no Origin / Referer check, no CSRF token, no SameSite enforcement**. Action IDs are bundled in client JS (trivially discoverable via DevTools). **Any malicious origin a logged-in Pyreon user visits could POST to any defined action** — classic CSRF.

  Compounded by: `createActionMiddleware` was NEVER auto-wired by `createServer()`. The endpoint just 404'd for users who didn't manually wire — but those who DID wire it got insecure-by-default.

  **Fixes (in this PR)**:

  1. **Full 128-bit UUID** for action IDs ([actions.ts:70](packages/zero/zero/src/actions.ts#L70)). Matches the registry's UUID space — was just truncated.
  2. **Same-origin Origin/Referer check** by default. Cross-origin POSTs are rejected with HTTP 403. Opt in to specific cross-origin callers via `corsOrigins: ['https://admin.example.com']`. Algorithm:
     - No Origin/Referer → ALLOW (server-to-server, curl, integration tests — the auth layer's job to gate on user identity).
     - Origin/Referer present → require same-origin OR an entry in `corsOrigins`.
     - Otherwise → 403.
  3. **Auto-wire** `createActionMiddleware()` in `createServer()` when any `defineAction()` has registered (detected via the module-level registry size). Sits between API routes and route middleware. Pass `actions: false` to opt out, or `actions: { corsOrigins: [...] }` to configure.

  **Breaking change**: Cross-origin POSTs to action endpoints now require explicit `corsOrigins` opt-in. Same-origin POSTs (the common case) work unchanged. Matches Astro Actions / SvelteKit csrf / Next Server Actions defaults.

  **Out of scope for this PR** (separate follow-up):

  - Per-session CSRF token + double-submit cookie pattern
  - Encrypted action IDs tied to session (Next.js-style)
  - Progressive-enhancement `<Form>` component

  Bisect-verified: 4 of 8 new tests fail with source reverted (`expected 'action_6faddc85' to match /full-UUID-shape/`; `expected 200 to be 403` on 3 cross-origin REJECT tests). Restored → 1012/1013 zero tests pass (1 pre-existing skip + 8 new). Typecheck + lint clean. 115 e2e green.

### Patch Changes

- [#989](https://github.com/pyreon/pyreon/pull/989) [`cbef2e7`](https://github.com/pyreon/pyreon/commit/cbef2e7b016da3ac515099f9f403807baeeb4589) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Chat audit (T4.3) — fix W24 (dev 404 handler shadowed user `/api/*`
  middleware) + document W25 (passing `computed<T>` as a child prop).

  **W24**: `@pyreon/zero`'s dev 404 handler at
  `packages/zero/zero/src/vite-plugin.ts:364` caught BOTH HTML requests
  AND wildcard-Accept requests (`*/*`) for any unmatched path, including
  `/api/*`. When a user plugin registered its own dev API middleware
  (via `configureServer`) AFTER zero in the plugin array — the typical
  order — Zero's 404 handler ran first (Vite registers middlewares in
  plugin-array order) and shadowed the user's handler for requests sent
  with `Accept: */*` (curl, `fetch()` default). The user's middleware
  NEVER ran for those paths.

  Fix: the 404 handler now skips paths starting with `/api/`, so user
  middleware registered after Zero is no longer shadowed regardless of
  plugin order. The existing dev API-route dispatcher at line ~277
  already handles fs-router `src/routes/api/*` paths; anything else
  under `/api/*` falls through to user middleware OR to Vite's terminal
  404 — both correct outcomes. `enforce: 'pre'` doesn't help because
  `configureServer` hooks fire in plugin-array order independent of
  `enforce`.

  Bisect-verified: revert the path-skip → `examples/chat`'s
  `/api/history/general` returns 404 (smoke fails with `messages
  visible: 0`); restored → 200 + history loads + 60 messages render.
  The chat audit example is the canonical test case (no prior audit
  hit this — only the streaming-primitive surface area surfaces it).

  **W25** is doc-only — when passing a `computed<T>()` declaration to
  a child as a JSX prop, the compiler auto-calls the variable
  (yielding the value, not an accessor), so the child's type signature
  should be the value type `T` not `() => T`. Documented in
  `examples/chat/WALLS.md` with the canonical call-site shape
  (`<Comp prop={visible()} />`).

- [#927](https://github.com/pyreon/pyreon/pull/927) [`5602146`](https://github.com/pyreon/pyreon/commit/5602146b7ccac45d3d9ee0b752b00a5f702821e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - T4.2 — User-walls audit + three DX fixes shipped together.

  ## What

  Built a Hacker News clone from scratch using `create-pyreon-app` to find real
  DX friction. Documented 8 walls in `examples/hn-clone/WALLS.md` + fixed the
  three highest-leverage ones in source:

  ### W4 (BLOCKER) — `_error.tsx` template now exposes the actual error in DEV

  The scaffold's default error boundary route used to render a generic "Something
  went wrong" page with **zero information** about what threw — no message in
  the rendered output, no `console.error`, no stack trace. A misuse of any
  framework API surfaced as a silent 500 page, undebuggable without bisecting.

  **Fix** in `packages/zero/create-zero/templates/app/src/routes/_error.tsx`:

  - Now accepts `error?: unknown` prop (the framework already passes it).
  - Calls `console.error("[Pyreon] route error boundary caught:", err)` so the
    browser devtools / `page.on('pageerror')` listeners see the error.
  - In `import.meta.env.DEV` mode, renders the error message + full stack trace
    inline in a styled `<details>` block. Production builds keep the generic
    message (no internal leakage) but still log to console.

  This is the single biggest DX improvement in this PR. Cost me ~15 minutes
  debugging a 3-character typo; would cost a non-fluent user hours.

  ### W1 (HIGH) — Scaffold no longer leaves dangling `app.store.X` refs

  When scaffolding with `--features` excluding `store`, the layout template's
  `useAppStore` import + `const app = useAppStore()` line were stripped but
  the next two lines were left behind:

  ```ts
  // scaffold output — broken
  const sidebarOpen = app.store.sidebarOpen // app is undefined
  const toggleSidebar = app.store.toggleSidebar // app is undefined
  ```

  These threw `ReferenceError` at render time, the error was caught by the
  framework's (then-silent) error boundary, and the dev server returned an
  empty body. Combined with W4, this was completely undebuggable.

  **Fix** in `packages/zero/create-zero/src/scaffold.ts`:

  - Added two regexes that strip `const X = useAppStore()` AND
    `const X = app.store.X` lines from the body.
  - Fixed the existing import-strip regex which only matched single-quoted
    paths (template uses double quotes).

  ### W6 — Internal `use-intersection-observer` no longer warns about itself

  The framework's own `useIntersectionObserver` helper (used by
  `<Link prefetch="viewport">`) registered `onUnmount(...)` INSIDE the
  `onMount(...)` body, which trips the "onUnmount() called outside component
  setup" dev warning. This warning fired on every page load — eroding the
  warning system's signal-to-noise: real bugs hid behind the constant noise.

  **Fix** in `packages/zero/zero/src/utils/use-intersection-observer.ts`:

  - Switched from `onUnmount(cleanup)` inside `onMount` to `return cleanup`
    from `onMount`. Pyreon supports this cleanup-return shape and it stays
    synchronous w.r.t. the setup phase, so no warning.

  ## What also landed

  `examples/hn-clone/` — a real HN clone built from scratch using the scaffold:

  - 7 routes (top / new / ask / show / jobs / item / user) with the public
    HNPWA API
  - 3 shared components (`StoryRow`, `FeedPage`, `CommentTree`)
  - HN-style CSS, all server-side prerendered for the 5 static routes
  - `WALLS.md` — 412-line live-narration of every friction point hit while
    building, with severity + fix suggestions for the 8 walls and 5
    architectural recommendations for the open-work plan

  ## Walls deliberately NOT fixed in this PR

  5 of 8 walls remain — flagged for follow-up:

  - **W2** (HIGH): `mode: 'ssg'` in dev produces client-only rendering with
    no warning. The dev startup banner labels routes "SSR" misleadingly.
  - **W3** (LOW): file deletions under `src/routes/` need dev restart.
  - **W5** (MEDIUM): `useTypedSearchParams` returns `[get, set]` tuple in a
    signal-first framework — inconsistent with other `use*` accessors.
  - **W7** (MEDIUM): SSG build output duplicates `dist/client` into
    `dist/output/client` + prints confusing "Skipping SSG" log after success.
  - **W8** (HIGH, architectural): SSG + `useQuery` = shell-only prerender.
    Content sites silently ship "Loading…" to crawlers. Needs either doctor
    check, scaffold update, or doc page on data-layer choice.

  The three fixes in this PR are the immediately-fixable, high-leverage,
  low-blast-radius ones. The other 5 need design / scope decisions before
  implementation.

  ## Tests
  - `@pyreon/zero` — 998 tests pass, 1 skipped (no regressions)
  - `examples/hn-clone` — all 7 routes render correctly in real Chromium
  - W4 verified: `/throw` test route surfaces "Intentional test error..."
    message + stack in the rendered body + `console.error`
  - W1 verified: scaffold output of `create-pyreon-app w1-test-2 --features
    query` has zero `app.store.` or `useAppStore` references
  - W6 verified: `page.on('console')` warning capture returns empty on every
    page load (previously: one warning per page)

- [#1147](https://github.com/pyreon/pyreon/pull/1147) [`95663b9`](https://github.com/pyreon/pyreon/commit/95663b943be3f02f61fce7b7532df8c2efa153b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): remove racy `localeSignal.set(locale)` from the i18nRouting middleware

  PR-S7's first cut closed the IN-ALS race via `_runInLocaleStore` but left a "best effort" `localeSignal.set(locale)` in the dev middleware so DEFERRED readers (effects scheduled inside a request but resolving after the ALS unwinds, post-render hooks, island serialization that outlives `runWithRequestContext`) could fall back to the module signal.

  That fallback was racy by construction: two concurrent SSR requests with different locales raced on the same module-global, and "last writer wins" for any deferred reader regardless of which request scheduled the deferred work. A request rendering /en/posts could see `useLocale() === 'de'` from an effect scheduled mid-render that resolved after a concurrent /de/posts request's middleware fired.

  The author of PR-S7 acknowledged it in the comment ("Pre-fix this module write WAS the bug") but kept the write for back-compat with non-ALS callers. Identified in the post v0.25.1 framework audit as the remaining surviving race.

  **Fix**: drop the module-signal write entirely. The ALS store is the authoritative SSR source. Deferred fallback callers now see the signal's CSR-set value (or initial default) — predictable + race-free, vs the previous "fresh but cross-request-contaminated". The client-side `setLocale()` write still updates the signal (single-threaded, no race on the client). `useLocale()` semantics unchanged: ALS-active → per-request value (race-free); ALS-inactive → module signal (CSR or stale default).

  No public API surface change. The middleware's behavior change is internal-only — any deferred SSR reader that previously observed a contaminated locale now observes the signal's last CSR-set value (typically `'en'` on a server with no client-side `setLocale()` calls). User code that intentionally read `useLocale()` from a deferred SSR context was already broken under concurrency; the fix surfaces that explicitly instead of silently corrupting it.

  Bisect-verified-with-restore: 3 new regression specs in `packages/zero/zero/src/tests/i18n-routing.test.ts` under "Audit [#1](https://github.com/pyreon/pyreon/issues/1): i18nRouting middleware does NOT write to module localeSignal":

  1. Single request leaves `localeSignal` at the prior sentinel value.
  2. Concurrent requests with different locales leave `localeSignal` at the prior sentinel.
  3. Concurrent requests STILL get correct per-request locale via the ALS store (regression — fix must not break PR-S7).

  Restoring the `localeSignal.set(locale)` line fails all 3 specs (the third with `expected 'cs' to be 'xx'` — proving cross-request contamination of the module signal). Removing the line → 76/76 i18n-routing specs green + 1069/1069 zero suite green.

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

- [#1114](https://github.com/pyreon/pyreon/pull/1114) [`f911be8`](https://github.com/pyreon/pyreon/commit/f911be8f4ac99f3bcecb35d93d765b8fb1ae4ca0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): parseCookies preserves values containing `=` (JWTs / base64 sessions) — S3

  **Bug**: `parseCookies` (used by the i18n middleware to read the locale cookie) did `pair.trim().split('=')` then destructured `[key, value]` — taking only the first two elements of an N-element split. Any cookie value containing `=` (every base64-encoded session ID's `=` padding, every JWT, any URL-encoded `=` in value position) got silently truncated.

  **Today's impact is bounded**: only the locale cookie is currently read via this helper. But the shared parser is a latent footgun for any future auth / session cookie consumer; the same parsing function copy-pasted into user middleware would silently corrupt every JWT it touched.

  **Fix**: split on the FIRST `=` only via `indexOf('=') + slice`. Matches the working pattern in `packages/core/router/src/match.ts:51-59` (`parseQuery`). Exposes the helper as `_parseCookiesForTesting` (internal, not part of public API) so the regression suite can exercise the parser directly.

  Audited all `split('=')` destructure patterns in `packages/zero/zero/src/`, `packages/core/server/src/`, `packages/core/router/src/` — only the just-fixed instance exists. A `pyreon/no-truncating-split-destructure` lint rule to prevent recurrence is tracked as a follow-up in the [audit-fix campaign plan](.claude/plans/jaunty-herding-kazoo.md) (PR 3 has the rule on its docket; deferred to keep this PR scope tight).

  8 new regression tests in `i18n-routing.test.ts` covering: base64 padding, multi-`=` values, JWT-shaped tokens, multi-cookie boundary safety, URL-encoded value decode, empty / malformed entries, missing header. All 8 fail with source reverted; restored → 1013/1014 zero tests pass (1 pre-existing skip).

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

- [#1101](https://github.com/pyreon/pyreon/pull/1101) [`52c1298`](https://github.com/pyreon/pyreon/commit/52c1298e0a2be04bd62b35f43416ecb9bb16b451) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(zero): dev-mode renderSsr index.html cache + SSG mkdir dedup

  Two independent zero-package optimizations:

  **1. `vite-plugin.ts` — cache index.html across dev SSR requests.** `renderSsr` re-read + transformed `index.html` from disk on every dev request. The raw file rarely changes during a dev session; cache it at module level and invalidate via `handleHotUpdate` when the file actually changes. `transformIndexHtml` is NOT cached (its output may carry per-request timestamps/nonces from other plugins). Saves a disk read per dev SSR request (~0.5-2ms/request — perceptible on multi-page apps with fast navigation).

  **2. `ssg-plugin.ts` — dedup `mkdir` across the SSG render loop.** Concurrent workers (default 4) often mkdir the SAME directory (sibling paths under `/blog/`, `/docs/`, etc.). New `mkdirOnce(dir)` helper caches the Promise per directory; first call launches mkdir, concurrent callers await the SAME Promise. After resolution the Promise stays cached — subsequent paths skip mkdir entirely. Cache reset at start of each `closeBundle` so a `vite build --watch` cycle that wipes `dist/` between builds doesn't reuse stale entries. For a 1000-page site with N shared parent dirs, saves up to N-1 mkdir syscalls per build.

  No bench harness available for zero (server/build code, not browser runtime); changes are structural with documented expected impact. 1005/1006 zero tests pass (1 pre-existing skip); typecheck + lint clean.

- [#1129](https://github.com/pyreon/pyreon/pull/1129) [`9ef3922`](https://github.com/pyreon/pyreon/commit/9ef3922a1849aa36aa012284aae6922cdf1715cd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `expandRoutesForLocales` shallow-clones every output + locale-major loop ordering (PR-S10)

  Two correctness improvements to the i18n route expansion path:

  **1. Shallow-clone the default-locale routes.** Pre-fix `expanded.push(route)` on the `prefix-except-default` default-locale pass shared the input `FileRoute` reference. A downstream consumer mutating any flat field on the returned route (e.g. a build tool that sets `route._buildId = ...`) would corrupt the original `routes` input. Real-world hazard: `expandRoutesForLocales` is called by BOTH `vite-plugin.ts`'s virtual-route module load AND `ssg-plugin.ts`'s pre-render path expansion — both pass the SAME `routes` array. One mutating the other's view is a class of cross-build corruption.

  The non-default locale path was already correct (it spreads `{ ...route, urlPath, dirPath, depth }`). The default-locale path now does the same minimal `{ ...route }` shallow clone. Shallow is sufficient: every FileRoute field is a primitive or a stable (immutable-treated) object — the only nested field is `exports`, which is a boolean-flags + literal-values record that no consumer mutates.

  **2. Locale-major loop ordering.** Pre-fix the outer loop was route-major (`for route in routes { for locale in locales }`), producing output sorted by route → locale: `/about, /de/about, /cs/about, /contact, /de/contact, /cs/contact`. Locale-major (`for locale in locales { for route in routes }`) produces `/about, /contact, /de/about, /de/contact, /cs/about, /cs/contact` — all default-locale routes first, then each non-default locale's full subtree together. More predictable for debugging and stable under route additions (a new route inserts into its own locale block instead of fanning across the whole output). The route-tree builder doesn't depend on ordering, so this is safe.

  **Regression coverage**: 6 new tests in `i18n-routing.test.ts` under the `PR-S10: expandRoutesForLocales shallow-clone + locale-major` describe block (shallow-clone identity, mutation-doesn't-affect-input, two-calls-isolated, locale-major-ordering, empty-locales no-op, single-default-locale no-op). Bisect-verified: reverting `i18n-routing.ts` fails 4 of 6 with documented error messages; restored → 73/73 i18n tests + 1028/1029 zero tests pass.

  **No public API change**: function signature unchanged; output is `FileRoute[]` shallow-cloned from input. Behavioral observable change is the ordering (consumers that asserted output order — none of which exist in the monorepo — would notice).

- [#1133](https://github.com/pyreon/pyreon/pull/1133) [`a27d7db`](https://github.com/pyreon/pyreon/commit/a27d7db43509c02b29ec59af18e5da18d7d57d41) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ISR lifecycle hygiene (PR-S5) — wire `mode: 'isr'` + AbortController + revalidation race fix + null-revalidate forever-stale fix

  Four ISR correctness bugs bundled because they share the same surface (`isr.ts` revalidate path + `entry-server.ts` mode dispatch) and the same fix shape (lifecycle hygiene). Splitting into four PRs would add review overhead with no gain.

  **1. `mode: 'isr'` was typed-but-not-wired** (Pattern D from the audit). `RenderMode` accepted `'isr'` and `ISRConfig` was fully exported, but `createServer` never inspected `config.mode` — apps that configured `mode: 'isr'` silently got plain SSR behavior with `config.isr` ignored and no signal pointing at the cause. The new `wireRenderMode(mode, baseHandler, config)` makes the dispatch explicit and exhaustive: `'isr'` wraps with `createISRHandler` (with a `revalidate: 60` default when `config.isr` is absent); `'ssr'` / `'spa'` / `'ssg'` pass-through. A compile-time `_AssertExhaustive` assertion fails typecheck if a new `RenderMode` value is added without a case, AND a runtime drift test in `entry-server.test.ts` enumerates the known modes to lock the behavior.

  **2. Revalidation timeout did NOT abort the inner handler** (Pattern C). The pre-fix `Promise.race([handler(req), setTimeout-reject])` rejected the race promise on timeout but the inner handler kept running — DB queries, network calls, etc. all continued in the background, pinning request resources. Now an `AbortController` is created per revalidation, passed into the default revalidate Request as `signal`, and `controller.abort()` fires on timeout so handlers observing the signal can cancel their work.

  **3. `revalidateNow()` had a get-then-delete race with concurrent in-flight revalidation** (Pattern C). Pre-fix: revalidate() in flight → revalidateNow() reads `existed` and calls `store.delete(key)` → meanwhile the revalidate's `handler(req)` completes and calls `store.set(key, ...)` AFTER our delete → cache is RE-POPULATED with the data we just tried to invalidate. The CMS-webhook caller saw `{ dropped: true }` but the next request served stale-thought-fresh content. Fix: per-key epoch counter (`_keyEpoch`). `revalidate()` snapshots `startEpoch` at entry, then checks `_currentEpoch(key) === startEpoch` before `store.set` — if `revalidateNow` (or `revalidateAll`) bumped the epoch mid-revalidation, the racing write is skipped. `revalidateNow` bumps the epoch BEFORE touching the store; `revalidateAll` bumps every in-flight key AND every previously-bumped key (the union of `revalidating ∪ _keyEpoch.keys()`).

  **4. `revalidateRequest: () => null` left the entry forever-stale** (Pattern B — incomplete semantics). The auth-gated opt-out use case (return `null` to skip revalidation for logged-in users) used to bail without touching the cache — so every subsequent request triggered revalidate → null → bail → stale-served → loop forever. Fix: when `revalidateRequest` returns `null`, `store.delete(key)` runs before the bail so the next request MISSes and re-renders fresh.

  **Regression coverage**: 4 new ISR tests + 10 new entry-server tests (7 `wireRenderMode` + 3 `createServer` integration). All bisect-verified — reverting `isr.ts` + `entry-server.ts` to the pre-fix state fails 12 of the new tests with the documented error messages; restoring passes all 42.

  **No public API change**: `wireRenderMode` is `@internal` (exported only for the drift gate). The `mode: 'isr'` config field now behaves as documented.

- [#1125](https://github.com/pyreon/pyreon/pull/1125) [`3ebd25f`](https://github.com/pyreon/pyreon/commit/3ebd25fbdd06f8d9f473e8a9281bce27effca209) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-request locale via `AsyncLocalStorage` + new lint rule `pyreon/no-module-signal-in-server-package` (PR-S7)

  **Pattern A from the deep-audit campaign** — module-global state in server context. The `@pyreon/zero` `localeSignal` was a module-level `signal('en')` that the dev i18n middleware wrote per-request via `localeSignal.set(locale)`. Server packages are concurrent — two simultaneous SSR requests with different locales (say `/de/about` + `/cs/about`) race the writes; the later-arriving render's `useLocale()` reads the wrong locale because the module signal is single-instance per process.

  **The fix** (Pattern A canonical shape):

  1. **Per-request locale store via `AsyncLocalStorage`**: a new `_localeAls = new AsyncLocalStorage<LocaleStore>()` tracks the locale per-request. The middleware wraps the rest of the request in `_localeAls.run(perRequestStore, next)` — `AsyncLocalStorage` propagates through async hops (Vite middleware chain, ssrLoadModule, Pyreon handler, render), so every downstream `useLocale()` call reads the right store.
  2. **`useLocale()` prefers the ALS store**: server context reads from `_localeAls.getStore()` if present, falls back to the module signal for non-ALS contexts (client, plain test harness without middleware).
  3. **`setLocale()` writes to the ALS store** when one is active, otherwise writes the module signal (CSR contract).
  4. **Module signal stays exported** as a CSR contract + best-effort fallback. The browser is single-threaded — the module signal is fully authoritative there. On the server it's now a fallback, not the source of truth.

  **New lint rule `pyreon/no-module-signal-in-server-package`** (architecture, error) catches the bug class at edit time. Flags `export const X = signal(...)` (or `computed(...)`) at module scope in source files matching the server-package roots (`packages/zero/zero/src/`, `packages/core/server/src/`, `packages/core/runtime-server/src/`). Detects both `signal` and `computed` calls; ignores nested-function-scope signals (per-call allocation = no race). Test files and configurable `exemptPaths` directories are skipped. `additionalPaths` option extends the default set for out-of-tree consumers. No auto-fix — the right shape depends on the call site (ALS vs context vs closure capture).

  **Regression coverage**: 4 new tests in `i18n-routing.test.ts` under `PR-S7: useLocale per-request isolation` (concurrent-request isolation, ALS-precedence, ALS-ignores-module-signal-writes, setLocale-writes-to-ALS); bisect-verified — reverting `i18n-routing.ts` fails 3 of 4 (the 4th is a fallback sanity check that passes either way). 7 new tests in `rule-batch-2.test.ts` for the lint rule (top-level + non-export + computed + nested-function-skip + non-server-package-skip + test-file-skip + exemptPaths + additionalPaths). All 71 zero i18n tests pass; all 903 lint package tests pass.

  **Monorepo audit** found one additional Pattern A instance (`@pyreon/zero/src/theme.tsx` — `theme` + `_osPrefersDark` module signals). Exempted in `.pyreonlintrc.json` with a follow-up audit note — the theme system currently has `setSSRThemeDefault` set at server startup, so the race doesn't materialize today, but a future PR should refactor it to per-request ALS for consistency.

  **No public API change**: `useLocale` / `setLocale` / `localeSignal` keep their existing signatures. The `_runWithLocale` ALS helper is `@internal` (exported only for regression tests).

- [#1132](https://github.com/pyreon/pyreon/pull/1132) [`eaa36d7`](https://github.com/pyreon/pyreon/commit/eaa36d720210e8bed9676692fcb819c063dd91c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `closeBundle` resets `_mkdirCache` in a finally block (defense-in-depth) (PR-S13)

  **Pattern A from the deep-audit campaign** — module-global state with eviction-on-success-only. Pre-PR-S13 `_resetMkdirCache()` was called at the START of `closeBundle` — fresh state for THIS build. But if the render loop threw mid-build, the cache stayed populated for any subsequent in-process consumer (e.g. another SSG plugin instance, a test harness running multiple builds in the same Node process). The next build's start-of-build reset would catch it in the common case, but a build that aborts BEFORE reaching `closeBundle` (e.g. a build error in a prior plugin) leaves the cache dirty.

  **The fix**: wrap the entire `closeBundle` body in `try { ... } finally { _resetMkdirCache() }`. Symmetric with the start-of-build reset (already present pre-PR-S13) — defense in depth so the cache is guaranteed clean after EVERY build attempt, regardless of crash. Structurally analogous to PR I's `try { ... } finally { delete process.env[SSG_BUILD_FLAG] }` pattern that wraps the inner SSR sub-build.

  The mkdirOnce cache exists to deduplicate concurrent `fs.mkdir` calls during the per-path write loop (with `concurrency: 4` (PR D) up to 4 paths can ask for the same dist subdirectory concurrently). Stale entries are unsafe because `dist/` may have been wiped between builds (CI pipelines, `vite build --watch` + manual clean) and the resolved Promise would point at a no-longer-existing directory creation.

  **Regression coverage**: 4 new tests in `ssg-plugin.test.ts` under the `mkdirOnce cache (PR-S13)` describe block — 3 contract tests for the cache primitive (`deduplicates per directory string`, `_resetMkdirCache() clears every entry`, `repopulates after reset`) + 1 source-level regression catcher (`closeBundle structure: finally-block reset is present`) that asserts the `try { ... } finally { _resetMkdirCache() }` pattern appears in the source. Bisect-verified: reverting `ssg-plugin.ts` fails all 4 tests (3 because the new `_internal` exports are missing, 1 because the source-level pattern is absent); restored → 115 ssg-plugin tests + 1026 zero tests pass.

  The source-level test is the load-bearing regression catcher — the contract tests cover the cache primitive's behavior; a regression that removes the finally block would leave the cache primitive correct but the closeBundle wiring broken. The source pattern check catches the wiring regression directly.

  **No public API change**: `_mkdirCache` / `mkdirOnce` / `_resetMkdirCache` are internal. The new `_internal` exports (`mkdirOnce`, `_resetMkdirCache`, `_peekMkdirCacheSize`) are `@internal` testing surface only.

- [#1130](https://github.com/pyreon/pyreon/pull/1130) [`c19018d`](https://github.com/pyreon/pyreon/commit/c19018ddad0577c82caaa63414ceea6e792d5244) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `buildRevalidateManifest` resolves each concrete path to its most-specific route (PR-S11)

  Pre-fix `buildRevalidateManifest` iterated routes outer × paths inner, setting `manifest[concretePath] = value` on every match. If two routes matched the same concrete path (a static route AND a catch-all), whichever route iterated LAST won — silently wrong because the static route is structurally more specific and should claim the path.

  **Real-world hazard**: a route tree with `/blog/special/static.tsx` (static, no revalidate export) alongside `/blog/[...slug].tsx` (catch-all, `revalidate = 3600`) would map `/blog/special/static` to `3600` in the revalidate manifest — even though the static route owns that path at runtime. The adapter (Vercel / Cloudflare / Netlify ISR) would then attempt to revalidate the path via the catch-all's TTL, but the runtime router serves the static page instead. Result: stale-vs-fresh confusion, or the adapter ignores the revalidation entirely.

  **The fix**: invert the loop direction. For each concrete path, find ALL matching candidate routes, sort by specificity (more static segments wins, more total segments breaks ties), pick the top one, and ONLY emit its `revalidateLiteral` (if any) into the manifest. If the most-specific match has no revalidate export, the path is OMITTED from the manifest — the catch-all's TTL doesn't claim a path it doesn't structurally own.

  Candidate matchers + specificities are precomputed once per `buildRevalidateManifest` call (linear in route count). Per-path resolution is `O(routes)` worst case but with cheap predicate-and-arithmetic ops. For typical SSG sites with ~50 routes and ~1000 written paths, this is microseconds total.

  **Regression coverage**: 4 new tests in `ssg-plugin.test.ts` under the `buildRevalidateManifest (PR I)` describe block (static-wins-over-catchall, static-revalidate-wins-over-catchall-revalidate, dynamic-vs-catchall-tiebreaker, declaration-order-independence). Bisect-verified: reverting `ssg-plugin.ts` fails 3 of 4 with documented assertions; the 4th is a sanity test that passes either way (no overlapping paths). Restored → 115 ssg-plugin tests + 1026 zero tests pass.

  **No public API change**: function signature unchanged; the manifest shape (`Record<string, number | false>`) is byte-identical. The observable change is the per-path resolution semantics — apps relying on the (wrong) last-route-wins behavior would notice, but that behavior was never documented or expected.

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`448073c`](https://github.com/pyreon/pyreon/commit/448073c3066bda0e54c71d85cf6bcfebc148a6f0), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e), [`dcc81a9`](https://github.com/pyreon/pyreon/commit/dcc81a98f237a46487b3a331e748423359edc7f3), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`06d66e9`](https://github.com/pyreon/pyreon/commit/06d66e976ad3e5da9777e61eb0f09c70f7b2b871), [`9275a00`](https://github.com/pyreon/pyreon/commit/9275a00f72f071edfeb66584516e093b074b6986), [`434b83f`](https://github.com/pyreon/pyreon/commit/434b83f202060c3a517e67e1ebf4d147369a69c8), [`f54cec8`](https://github.com/pyreon/pyreon/commit/f54cec8f13dffb7fdeceb05021005e342bb856a9), [`f8fbb3b`](https://github.com/pyreon/pyreon/commit/f8fbb3b240fd8aab94900b97e9bab6be3d822b28), [`4204f49`](https://github.com/pyreon/pyreon/commit/4204f49f1dad0997b77fd6a9a90d047f8621010d), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08), [`3ed3134`](https://github.com/pyreon/pyreon/commit/3ed31342e04e0c59b71240ef2b7af0038d70dddb), [`04cb153`](https://github.com/pyreon/pyreon/commit/04cb153ea454dd86d365ccbac5fd8d764aa8be01), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/vite-plugin@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/server@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/runtime-server@0.33.0
  - @pyreon/meta@0.33.0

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
  - @pyreon/runtime-dom@0.25.1
  - @pyreon/router@0.25.1
  - @pyreon/server@0.25.1
  - @pyreon/head@0.25.1
  - @pyreon/meta@0.25.1
  - @pyreon/runtime-server@0.25.1
  - @pyreon/vite-plugin@0.25.1

## 0.25.0

### Patch Changes

- [#883](https://github.com/pyreon/pyreon/pull/883) [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Singleton sentinel default-on across every `@pyreon/*` package with module-level state (PR A of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  Each package's `src/index.ts` now calls `registerSingleton('@pyreon/<name>', <version>, import.meta.url)` at module load. The first registration records a marker on `globalThis`; a second registration with a DIFFERENT normalized location triggers detection. Default mode throws an actionable Error naming both file paths and three concrete fixes (Vite `resolve.dedupe`, `npm ls`, `bun ls`). `PYREON_SINGLE_INSTANCE=warn` demotes to `console.error`; `PYREON_SINGLE_INSTANCE=silent` opts out entirely (browser extensions, micro-frontends, nested SSR via `rocketstyle-collapse`).

  **HMR-aware.** Vite re-evaluates modules with the SAME path but possibly different query params (`?v=12345`, `?t=12345`, `?import`). The sentinel normalizes the location (strips query string) before comparing — same normalized location → HMR re-eval → silently allowed; different location → genuine dual-instance → throws.

  **Per-package detection.** The earlier prototype put the sentinel only in `@pyreon/reactivity` — insufficient because `@pyreon/core` (and every other package) has its own module-level state that can be silently corrupted under dual-load. The full plan requires per-package registration, which this PR ships.

  **Zero behavior change in correct setups.** Apps that already have a single instance of each `@pyreon/*` package (the overwhelmingly common case) see no runtime change. Apps with silently-tolerated duplicates today (sub-dep version mismatch, custom bundler config) will see their app throw at startup after upgrading with an error message naming the fix. `PYREON_SINGLE_INSTANCE=warn` is the immediate mitigation for any consumer surprised by the change.

  **Test coverage.** Contract tests at `packages/core/reactivity/src/tests/singleton-sentinel.test.ts` (57 specs) exercise the sentinel directly with synthetic `file://` URLs: default-mode throw + actionable error message, HMR re-eval allowance, `PYREON_SINGLE_INSTANCE=warn` / `=silent` escape hatches, per-package coverage across all 24 registered packages, and cross-package isolation. Bisect-verified — neutralizing the throw branch fails 49 positive-case tests; restored passes all 57. The synthetic-URL approach replaces the heavier filesystem dual-load reproducer (it's the sentinel's normalized-string comparison that matters, not Node's ESM loader behaviour).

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

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`cddc592`](https://github.com/pyreon/pyreon/commit/cddc5926f2f23d1b600d01f60fa4e72513d2b6fe), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb), [`da3b768`](https://github.com/pyreon/pyreon/commit/da3b76842971d51b882549743c25e23f0171753b)]:
  - @pyreon/reactivity@0.25.0
  - @pyreon/core@0.25.0
  - @pyreon/router@0.25.0
  - @pyreon/runtime-dom@0.25.0
  - @pyreon/runtime-server@0.25.0
  - @pyreon/head@0.25.0
  - @pyreon/server@0.25.0
  - @pyreon/vite-plugin@0.25.0
  - @pyreon/meta@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/head@0.24.6
  - @pyreon/reactivity@0.24.6
  - @pyreon/router@0.24.6
  - @pyreon/runtime-dom@0.24.6
  - @pyreon/runtime-server@0.24.6
  - @pyreon/server@0.24.6
  - @pyreon/vite-plugin@0.24.6
  - @pyreon/meta@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies [[`172b366`](https://github.com/pyreon/pyreon/commit/172b3663095ac9888d59d719a545f4473d238e52)]:
  - @pyreon/vite-plugin@0.24.5
  - @pyreon/core@0.24.5
  - @pyreon/head@0.24.5
  - @pyreon/reactivity@0.24.5
  - @pyreon/router@0.24.5
  - @pyreon/runtime-dom@0.24.5
  - @pyreon/runtime-server@0.24.5
  - @pyreon/server@0.24.5
  - @pyreon/meta@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/head@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/router@0.24.4
  - @pyreon/runtime-dom@0.24.4
  - @pyreon/runtime-server@0.24.4
  - @pyreon/server@0.24.4
  - @pyreon/vite-plugin@0.24.4
  - @pyreon/meta@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/head@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/router@0.24.3
  - @pyreon/runtime-dom@0.24.3
  - @pyreon/runtime-server@0.24.3
  - @pyreon/server@0.24.3
  - @pyreon/vite-plugin@0.24.3
  - @pyreon/meta@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/head@0.24.2
  - @pyreon/reactivity@0.24.2
  - @pyreon/router@0.24.2
  - @pyreon/runtime-dom@0.24.2
  - @pyreon/runtime-server@0.24.2
  - @pyreon/server@0.24.2
  - @pyreon/vite-plugin@0.24.2
  - @pyreon/meta@0.24.2

## 0.24.1

### Patch Changes

- [#792](https://github.com/pyreon/pyreon/pull/792) [`48ac675`](https://github.com/pyreon/pyreon/commit/48ac6758f266843d9b8db679cf19cee29b3a309d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev server now renders user-provided `_404.tsx` / `_not-found.tsx` for `mode: 'ssg'` and `mode: 'spa'` apps — closes production-vs-dev drift.

  **Before**: in `mode: 'ssg'` / `mode: 'spa'` apps, the dev server emitted a hardcoded `<h1>404 — Not Found</h1>` fallback on any unmatched URL, completely ignoring the user's `_404.tsx` / `_not-found.tsx`. The SSG build output (`dist/404.html`) rendered the user's component correctly with full layout chrome — but dev didn't, so developers iterating on the 404 page locally never saw what production would actually ship.

  **Root cause**: the dev SSR middleware (`renderSsr`) was gated `if (config.mode === 'ssr')` (vite-plugin.ts:238). For ssg/spa modes the SSR middleware never registered, and unmatched URLs fell straight through to the `handle404` middleware — which called `render404Page(undefined)`, never reading the routes tree's `notFoundComponent`. An inline comment in `vite-plugin.ts:629` claimed "add `_404.tsx` to your routes tree (canonical pattern)" was the user-side fix, but that advice only worked in `mode: 'ssr'` because the SSR middleware was the only path that consulted the router.

  **Fix**: `handle404` now delegates to `renderSsr` before falling back to the bare HTML. The router's `findNotFoundFallback` (PR L5 / M1.2) walks the routes tree, finds the deepest matching layout's `notFoundComponent`, builds a synthetic chain `[...layouts, syntheticLeaf]`, and `renderSsr` produces 404 HTML wrapped in the layout's chrome — matching what `dist/404.html` ships at build time. Works for ssr / ssg / spa modes uniformly. The bare-HTML static fallback remains for apps that genuinely ship no `_404.tsx` / `_not-found.tsx`.

  For `mode: 'ssr'` apps the upstream SSR middleware is still the primary path. `renderSsr` may be called twice on a truly-unmatched URL (once by the upstream middleware, once via the `handle404` fallback). The duplicate cost is purely a no-op `resolveRoute` call that returns `matched: []` again — no extra render work.

  **Bisect-verified**: reverting `handle404` to skip the `renderSsr` delegation fails the new regression tests with `expected '<h1>404 — Not Found</h1>...' to contain 'Page Not Found'` (the bare fallback's "Not Found" doesn't match the fixture's `<h1>404 — Page Not Found</h1>` from `_404.ts`). Restored → 977/977 zero tests pass + no `TEMP BISECT` remnants.

  **Test coverage**: 5 new regression tests in `src/tests/integration/dev-404-ssg.test.ts`:

  - uses the user's `_404` component on an unmatched URL
  - emits the `_404` component WRAPPED in the layout/app chrome (doctype + html/head/body)
  - known routes still serve normally (not 404)
  - path with deeply-nested segments still routes through `_404`
  - static-asset-shaped paths fall through (don't hit `handle404`)

  No API change.

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/head@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/router@0.24.1
  - @pyreon/runtime-dom@0.24.1
  - @pyreon/runtime-server@0.24.1
  - @pyreon/server@0.24.1
  - @pyreon/vite-plugin@0.24.1
  - @pyreon/meta@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`c41aa1a`](https://github.com/pyreon/pyreon/commit/c41aa1ae90efe00d82c97f623a02ed17acb2427c), [`bc65b82`](https://github.com/pyreon/pyreon/commit/bc65b825505016e4433b50cd1276c9982ef10b8a), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`ab4d980`](https://github.com/pyreon/pyreon/commit/ab4d9806a677b2ccd28f417280e52d72be9b1bd9), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd), [`84cd28f`](https://github.com/pyreon/pyreon/commit/84cd28feba1899d70696e9a292bb078601558e8f), [`49cc686`](https://github.com/pyreon/pyreon/commit/49cc6869c42e3d3a7ef9e6568f7aade0be23edc0), [`73a6949`](https://github.com/pyreon/pyreon/commit/73a694940a0121508dee84b8a88812753e26fb10)]:
  - @pyreon/core@0.24.0
  - @pyreon/runtime-server@0.24.0
  - @pyreon/runtime-dom@0.24.0
  - @pyreon/vite-plugin@0.24.0
  - @pyreon/reactivity@0.24.0
  - @pyreon/head@0.24.0
  - @pyreon/router@0.24.0
  - @pyreon/server@0.24.0
  - @pyreon/meta@0.24.0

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

- [#742](https://github.com/pyreon/pyreon/pull/742) [`36767f6`](https://github.com/pyreon/pyreon/commit/36767f69887f8da39c2a14c57da2ca59f3780b3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero): ISR external-store interface — `ISRStore` + `createMemoryStore`; multi-instance production unlock

  `createISRHandler` was previously hard-wired to `new Map<string, CacheEntry>`
  — per-process, never shared. Multi-instance deploys (load-balanced Node,
  autoscaled containers, edge functions) hit a wall: each pod had its own
  cache, so a revalidation in pod A was invisible to pod B. Sticky
  sessions or external cache plumbing was the framework user's problem.

  New: pluggable backing store.

  ```ts
  // ISRConfig.store accepts any backing matching:
  interface ISRStore<E = ISRCacheEntry> {
    get(key: string): Promise<E | undefined> | E | undefined
    set(key: string, entry: E): Promise<void> | void
    delete?(key: string): Promise<void> | void
  }
  ```

  Sync OR async returns — in-memory stays cheap (no Promise allocation per
  request), external stores return their native promises naturally. The
  handler `await`s the result either way.

  **Default unchanged**: `createMemoryStore({ maxEntries })` (extracted
  from the previous in-place `Map` logic) — drop-in pass-through,
  behaviour-identical for existing callers. `config.maxEntries` is
  ignored when a custom `config.store` is supplied (the custom store owns
  its own eviction/TTL policy).

  New exports from `@pyreon/zero/server`:

  - `ISRStore<E>` interface
  - `ISRCacheEntry` interface (`{ html, headers, timestamp }`)
  - `createMemoryStore({ maxEntries? })` — the default factory

  Example Redis adapter:

  ```ts
  import { Redis } from 'ioredis'
  import type { ISRStore } from '@pyreon/zero/server'

  const redis = new Redis(/* ... */)
  const store: ISRStore = {
    async get(key) {
      const v = await redis.get(`isr:${key}`)
      return v ? JSON.parse(v) : undefined
    },
    async set(key, entry) {
      await redis.set(`isr:${key}`, JSON.stringify(entry), 'EX', 86400)
    },
    async delete(key) {
      await redis.del(`isr:${key}`)
    },
  }

  const handler = createISRHandler(ssrHandler, { revalidate: 60, store })
  ```

  Tests: 6 new specs in `tests/isr.test.ts` "pluggable store" describe —
  default backwards-compat, `createMemoryStore` LRU bump on `get`,
  fake-Redis call sequence, async store roundtrip, cache-hit short-
  circuit, non-cacheable response does NOT call `set`. 19/19 ISR specs
  pass total. Typecheck + lint + build clean.

  **No breaking change**: omitting `config.store` keeps prior behaviour
  exactly (`createMemoryStore` defaults `maxEntries` to 1000 just like
  the previous hard-coded Map+LRU did).

- [#758](https://github.com/pyreon/pyreon/pull/758) [`c459330`](https://github.com/pyreon/pyreon/commit/c459330e248397438892c9a8c1817bd75cfb8b3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createISRHandler` now exposes imperative cache invalidation via `revalidateNow(key)` and `revalidateAll()`. The returned handler is still callable for `Bun.serve({ fetch: handler })` — these are methods attached to the callable, not a return-shape change. Non-breaking.

  The pluggable store ([#742](https://github.com/pyreon/pyreon/issues/742)) already supported `delete?(key)` on the interface, but there was no public surface to invoke it. Runtime ISR previously relied purely on TTL-based stale-while-revalidate, which means a CMS update → ISR cache reflection always has a stale window (the TTL). The new methods close that window: a webhook fires → `revalidateNow(path)` → the very next visitor sees fresh content.

  **New surface**:

  ```ts
  import { createISRHandler } from '@pyreon/zero/server'

  const isr = createISRHandler(ssrHandler, { revalidate: 60 })

  // As before — Bun.serve({ fetch: isr }) still works
  Bun.serve({ fetch: isr })

  // CMS webhook → drop one cache entry, next request renders fresh
  const result = await isr.revalidateNow('/posts/123')
  // → { dropped: true } if entry existed AND store supports delete
  // → { dropped: false } otherwise (honest signal for TTL-only stores)

  // Admin "purge cache" endpoint → drop everything
  await isr.revalidateAll()
  // throws clear error if store has no clear() method
  ```

  **Honest no-store-support behavior**: external stores (Redis TTL-only, custom shapes) may omit `delete?` or `clear?` on the `ISRStore` interface. `revalidateNow` returns `{ dropped: false }` when the store can't physically drop the entry (instead of lying about success). `revalidateAll` throws a clear error pointing at the missing `clear()` method when called against an incompatible store.

  **`ISRStore` interface gains `clear?()`** — optional, non-breaking. The default `createMemoryStore` implements it.

  **Internal hygiene**: both methods also clear the in-flight `revalidating` flag for the dropped key(s) so the next request re-renders fresh rather than short-circuiting on the stale-revalidate guard.

  **Tests**: 7 new specs in `isr.test.ts` under `revalidateNow + revalidateAll` covering:

  1. drops a cached entry — next request MISSes
  2. dropped:false for keys that never existed
  3. idempotent (call twice — sensible flags)
  4. clears in-flight revalidation flag (the subtle one — prevents a stale-then-evicted entry's flag from blocking the next request)
  5. revalidateAll drops every entry
  6. revalidateAll throws against a store without clear()
  7. revalidateNow against a store without delete() returns dropped:false honestly

  **Bisect-verified**: replaced `revalidateNow` body with a no-op `return { dropped: false }` → 3 of 7 specs failed (the real ones — `drops a cached entry`, `idempotent`, `clears in-flight flag`); the 4 edge-case specs still passed (they were testing shapes that happen to fall through identically to a no-op). Restored → all 27 isr tests pass, full zero suite **969/969** (1 skipped pre-existing), MCP suite **497/497** (api-reference regen didn't break anything). Lint + typecheck clean. No lockfile drift. No `TEMP BISECT` remnants.

  Manifest entry for `createISRHandler` updated to document the new surface + the 5 foot-guns. `gen-docs --check` clean.

### Patch Changes

- [#759](https://github.com/pyreon/pyreon/pull/759) [`51b81f0`](https://github.com/pyreon/pyreon/commit/51b81f0d92bdbc9c4fd6acc3b5b9b0a8043078a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createActionMiddleware` — surface server-action errors to operator logs + distinguish client errors (400) from server errors (500).

  Continuation of the swallow-error audit pattern from PR [#755](https://github.com/pyreon/pyreon/issues/755) (cloud adapters) and PR [#753](https://github.com/pyreon/pyreon/issues/753) (node adapter). The same shape — `catch (err) { return 500 }` with **no `console.error(err)`** — was hiding in `executeAction` for server actions. Production crashes inside a user's action handler returned a generic 500 to the client AND emitted **zero diagnostic info** to server logs, leaving operators unable to diagnose failures.

  **Fix 1 — log handler crashes:**

  ```ts
  } catch (err) {
    console.error('[Pyreon Action] handler failed:', err)
    // ...
  }
  ```

  The same `[Pyreon SSR] handler failed:` / `[Pyreon Action] handler failed:` prefix family makes failures trivially greppable across log streams.

  **Fix 2 — distinguish parse errors (400) from runtime errors (500):**

  Pre-fix, `await req.json()` and `await req.formData()` throwing on malformed payloads (truncated JSON, invalid UTF-8, etc.) were caught by the same outer `catch` that handled handler crashes — and returned **500**. That conflated client errors (bad payload — the client's fault) with server errors (handler crashed — the server's fault).

  Now the parse step has its own try/catch and returns **400 (Bad Request)** with a generic `{ error: 'Invalid request body' }` payload. The generic message also prevents leaking parser internals (`Unexpected token X in JSON at position N` could expose sensitive offset / state info to hostile clients).

  **Tests (3 new specs in `actions.test.ts`):**

  1. **logs action runtime errors to console.error with prefix** — `vi.spyOn(console, 'error')` asserts the `[Pyreon Action] handler failed:` log fires with the error attached.
  2. **returns 400 (not 500) on malformed JSON request body** — `body: '{not valid json'` with `Content-Type: application/json` → 400 + `{ error: 'Invalid request body' }` + `console.error` captures the parse error.
  3. **does NOT leak internal parser error messages to the client** — null bytes + junk body → generic message; asserts the response body does NOT match `/position|token|offset/i` so even strict parsers (with offset reporting) can't leak.

  **Bisect-verified per fix:**

  - Drop `console.error` from the handler-error catch → "logs action runtime errors" fails; other 2 pass. Restored → 3/3.
  - Restore single outer try/catch (pre-fix shape) → "returns 400" + "leak internal" both fail (status 500 + parser internals leaked); logging spec still passes. Restored → 3/3.

  Full zero suite **965/965** pass (1 skipped pre-existing). Lint + typecheck clean for the changed files. No lockfile drift. No `TEMP BISECT` remnants.

  The 2 `no-console` lint warnings emitted are intentional and match the existing convention (`console.warn` in adapter `revalidate` methods — production logging).

- [#752](https://github.com/pyreon/pyreon/pull/752) [`1bb5988`](https://github.com/pyreon/pyreon/commit/1bb598872a7178a5c20af257c49e62a6ae82bf36) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `bunAdapter` — fix `Bun.resolveSync` crash on SSR routes + add runtime-contract gate.

  The emitted Bun.serve harness used `Bun.resolveSync(filePath, ".")` for its static-file / path-traversal check. `Bun.resolveSync` is MODULE resolution (looks for a JS module on disk), not path normalization — it throws `ENOENT` on any non-existent file. So **every GET request whose URL didn't match a literal static file** (i.e. every SSR route) crashed inside the static-file branch with `Cannot find module '<clientDir>/<route>' from '.'` and returned 500 instead of reaching the SSR handler.

  The harness now decodes the URL once, normalizes the path via `node:path.normalize`, asserts the candidate stays within `clientDir`, then checks `Bun.file(candidate).exists()`. Same security guarantees (path traversal rejected, null bytes rejected, malformed percent-encoding rejected with 400), but `normalize` is pure string arithmetic — never throws on missing files. SSR routes now correctly fall through to the handler.

  **New gate**: `bun adapter — runtime contract` describe block in `packages/zero/zero/src/tests/adapters.test.ts` spawns `bun run dist/index.ts` as a subprocess against the mock build fixture and drives real HTTP requests against the emitted server:

  1. SSR fallback: `GET /api/anything` → handler response (`"ok"`).
  2. Static file: `GET /` → mock `index.html` with `cache-control` header.

  Skipped when `bun` isn't in PATH (vitest can run under Node too); auto-detected at test time. Each spec takes ~60ms (bun spawn is fast).

  **Bisect-verified**: reverting the adapter fix to the `Bun.resolveSync` shape → both runtime-contract tests FAIL with `expected 500 to be 200` (the SSR route and the static `/` route BOTH crash with `Cannot find module`); restored → both pass × 5 stability runs. Full zero suite 957/957 (1 skipped pre-existing). Lint + typecheck clean.

  Path-traversal-specific test was deliberately NOT added: both `Bun.serve`'s HTTP parser AND the URL spec's mandatory `new Request(url)` normalization collapse `..` segments BEFORE the bytes reach the fetch handler (empirically verified — `GET /../../etc/passwd` arrives as `/etc/passwd` no matter whether the client is fetch, undici, curl, or a raw `node:net` socket). The traversal check in the harness is still useful defense-in-depth for non-Bun.serve consumers (e.g. embedding the entry into Deno / edge runtimes that don't normalize), but it can't be exercised through a spec-compliant HTTP path; the SSR-fallback test proves the load-bearing fix.

  First adapter to gain a runtime-contract gate. Cloudflare / Vercel / Netlify gates need their respective CLI emulators (`wrangler dev` / `vercel dev` / `netlify dev`) which add ~150MB install each — they're separate follow-up PRs.

- [#755](https://github.com/pyreon/pyreon/pull/755) [`5934570`](https://github.com/pyreon/pyreon/commit/59345703bcf7a4d946ace655a69514ee438e9006) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cloud adapter audit pass — fix swallow-error in Cloudflare + Netlify emitted servers, hoist per-request dynamic import in Vercel, remove dead code in Cloudflare worker.

  Follow-up to the bun ([#752](https://github.com/pyreon/pyreon/issues/752)) and node ([#753](https://github.com/pyreon/pyreon/issues/753)) adapter audits, which each found 1-2 real bugs in their emitted server harnesses under runtime-contract gates. The cloud adapter family (vercel/cloudflare/netlify) doesn't have runtime-contract gates yet (each needs its own CLI emulator install — wrangler dev / vercel dev / netlify dev, ~150 MB each), but a static audit pass surfaces four concrete production bugs that don't need runtime emulation to diagnose:

  **Cloudflare** (`packages/zero/zero/src/adapters/cloudflare.ts`)

  - **Silent catch**: the emitted `_worker.js` had `try { ... } catch (err) { return new Response("Internal Server Error", { status: 500 }) }` with NO `console.error(err)`. Production crashes shipped a bare 500 to clients AND ZERO diagnostic info to Cloudflare Tail logs (the standard Workers debugging surface). Now logs `[Pyreon SSR] handler failed:` + the full error.
  - **Dead code**: the emitted worker computed `const ext = url.pathname.split(".").pop()` then ran an `if (ext && ...) { /* comment */ }` block with an **empty body** — pure dead code that did nothing at runtime, just consumed cold-start budget per request. Removed.

  **Netlify** (`packages/zero/zero/src/adapters/netlify.ts`)

  - **Silent catch**: same shape as Cloudflare — `catch (err) { return 500 }` with no log. Now logs to Netlify Function logs panel (also reachable via `netlify functions:log`).

  **Vercel** (`packages/zero/zero/src/adapters/vercel.ts`)

  - **Per-request dynamic import**: the emitted function called `(await import("./entry-server.js")).default` inside the handler — Node's module cache makes subsequent calls near-free, but the FIRST request on every fresh serverless instance (i.e. every cold start) paid the full module evaluation cost inside the request budget, observable as a TTFB spike on cold starts. Now hoisted to module scope (`import handler from "./entry-server.js"` at the top), evaluated once at function-init before the first request.
  - **No error logging**: pre-fix the handler had NO try/catch — SSR throws propagated to Vercel's launcher which logged them generically. Now wrapped with the same `[Pyreon SSR] handler failed:` prefix so the cause is trivially greppable in the dashboard log stream.

  Shape assertions added to the existing `vercel/cloudflare/netlify adapter build` tests:

  - Cloudflare: asserts `console.error([Pyreon SSR]` present, asserts the dead `ext` computation is absent.
  - Netlify: asserts `console.error([Pyreon SSR]` present.
  - Vercel: asserts `import handler from "./entry-server.js"` is hoisted at module-scope, asserts `await import("./entry-server.js")` is absent, asserts `console.error([Pyreon SSR]` present.

  **Bisect-verified per fix**: reverting just one adapter's source (TEMP BISECT) fails ONLY that adapter's test; the other two stay green. All three restores → 957/957 zero tests pass. No `TEMP BISECT` remnants. Lint + typecheck clean. No lockfile drift.

  Out of scope (follow-up PRs): full runtime-contract gates via `wrangler pages dev` / `vercel dev` / `netlify dev` — each adds a ~150 MB CLI install to CI and likely surfaces additional bugs. The shape-level audit pass here is the cheap first cut.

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

- [#747](https://github.com/pyreon/pyreon/pull/747) [`802e88b`](https://github.com/pyreon/pyreon/commit/802e88b3d132d5c73901571c805e8987eec4612a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(perf-harness): 6 leak-class diagnostic counters across the [#725](https://github.com/pyreon/pyreon/issues/725)-[#741](https://github.com/pyreon/pyreon/issues/741) fix sites

  Adds dev-gated perf-harness counters at every site fixed during the
  8-PR leak-class sweep ([#725](https://github.com/pyreon/pyreon/issues/725)-[#741](https://github.com/pyreon/pyreon/issues/741)). The counters are zero-cost in
  production (`process.env.NODE_ENV` gate folds to `false`; the optional-
  chain on `globalThis.__pyreon_count__?.()` short-circuits when no
  consumer is installed) and free in dev unless `perfHarness.install()`
  is called by the consumer.

  Diagnostic shape: each counter emits at a load-bearing point in the
  fix's code path. If the fix regresses (clearTimeout falls out of a
  finally, refcount guard fails, sweep doesn't fire), the counter
  either stops emitting OR diverges from its expected pair. CI's
  nightly perf-results comparison via `bun run perf:diff` will surface
  the regression before it ships.

  ### 6 new counters

  | Counter                                      | Class | Fix site                                                                             | Healthy shape                        |
  | -------------------------------------------- | ----- | ------------------------------------------------------------------------------------ | ------------------------------------ |
  | `isr.revalidate.timerClear`                  | I     | [#734](https://github.com/pyreon/pyreon/issues/734) `isr.ts revalidate()`            | = revalidate-attempt count           |
  | `theme.initRefAcquire`                       | D     | [#734](https://github.com/pyreon/pyreon/issues/734) `theme.tsx initTheme()`          | bounded by # of mounted ThemeToggles |
  | `theme.initRefRelease`                       | D     | same                                                                                 | paired with acquire, monotonic       |
  | `solid-compat.createResource.staleDiscarded` | F     | [#737](https://github.com/pyreon/pyreon/issues/737) `createResource`                 | non-zero under refetch races         |
  | `solid-compat.createStore.signalEvicted`     | C     | [#737](https://github.com/pyreon/pyreon/issues/737) `createStore` sweep              | spikes during sweep cycles           |
  | `svelte-compat.subscribe.cachedRePush`       | D     | [#739](https://github.com/pyreon/pyreon/issues/739) `writable.subscribe` cached path | non-zero during parent re-renders    |
  | `vite-plugin.watchChange.delete`             | C     | [#741](https://github.com/pyreon/pyreon/issues/741) watchChange hook                 | grows with file-deletion count       |

  ### Catalog wiring

  `COUNTERS.md` gains 7 new entries (6 counters + the `theme.initRef*` pair).
  Each documents:

  - Exact source file
  - "Healthy number looks like" description (the diagnostic semantics)
  - The leak-class label + originating PR

  `catalog-drift.test.ts` `INSTRUMENTED_PACKAGE_ROOTS` adds 3 new entries:

  - `packages/tools/solid-compat/src`
  - `packages/tools/svelte-compat/src`
  - `packages/tools/vite-plugin/src`

  The existing `packages/zero/zero/src` entry is unchanged (already
  present for the `ssg.*` namespace). The bidirectional catalog gate
  (every emit must be cataloged; every cataloged name must have an
  emit) enforces the link going forward.

  ### Validation
  - 1555/1556 tests pass across the 5 modified packages (1 pre-existing
    zero skip):
    - `@pyreon/zero` 953/954
    - `@pyreon/solid-compat` 218/218
    - `@pyreon/svelte-compat` 55/55
    - `@pyreon/vite-plugin` 104/104
    - `@pyreon/perf-harness` 225/225 (including the catalog-drift gate)
  - Lint + typecheck clean across all 5 packages
  - Zero public-API surface change — counters are dev-only sink emissions

  ### Closes the MEDIUM followup recommendation

  Per the post-[#743](https://github.com/pyreon/pyreon/issues/743) review. Production monitoring stories for leak-class
  regressions are now structurally observable via the existing
  `perfHarness.snapshot()` / `perf:diff` flow. The LOW followup
  (`scripts/audit-leak-classes.ts` static-analysis tool) follows in a
  separate PR.

- [#753](https://github.com/pyreon/pyreon/pull/753) [`f0a33da`](https://github.com/pyreon/pyreon/commit/f0a33daff7826cd12bcbc5e6ae96ca161723d89a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `nodeAdapter` — fix two production bugs in the emitted server + add runtime-contract gate.

  The bun adapter PR ([#752](https://github.com/pyreon/pyreon/issues/752)) added the first adapter runtime-contract gate and found a real bug under it. Repeating the audit on the node adapter (the gap's most-similar sibling) surfaced **two more concrete bugs** in the emitted server harness:

  **Bug A — `GET /` falls through to SSR instead of serving the static `index.html`.** The harness mapped `/` → `clientDir/index.html` in its filePath builder but the next gate `if (ext && ext !== ".html")` excluded `.html` files from the static branch — so the root index was never served and every request for `/` ran through the SSR handler. For static-export-first deploys where `index.html` is an SPA shell, this broke the canonical pattern entirely (and disagreed with the bun adapter's behaviour, which DID serve `/` as static). Fix: drop the `.html` exclusion. `if (ext)` now serves any extension; SSR routes still have no extension and correctly fall through.

  **Bug B — `mode: 'stream'` SSR was silently buffered into a single chunk.** The harness called `await response.text()` to drain the entire Response body into a string BEFORE writing to the client socket. For Suspense streaming this defeats the whole point — every chunk queued server-side and arrived at the client all at once at the end (strictly worse than `mode: 'string'` because the buffering happens twice). Fix: pipe the Response body's `ReadableStream` reader directly to `res.write` chunk-by-chunk. For `mode: 'string'` the body is a single chunk and the loop runs once with identical observable behaviour. For `mode: 'stream'` chunks land at the client incrementally.

  **New gate**: `node adapter — runtime contract` describe block in `packages/zero/zero/src/tests/adapters.test.ts` adds 5 specs:

  1. SSR fallback for non-static paths.
  2. Static `.js` file served with `immutable` cache-control.
  3. **`GET /` serves the static `index.html`** (Bug A regression lock).
  4. **Streamed SSR chunks arrive incrementally** (Bug B regression lock — the 3-chunk × 150ms-spaced mock produces a >100ms gap between first and last chunk arrival; pre-fix the gap was ~0).
  5. SSR response status + headers correctly forwarded.

  **Bisect-verified per fix**:

  - Revert just Bug A's `.html` exclusion → spec [#3](https://github.com/pyreon/pyreon/issues/3) fails with `expected received string to contain "STATIC INDEX HTML"`; other 4 pass. Restored → all 5 pass.
  - Revert just Bug B's pipe → spec [#4](https://github.com/pyreon/pyreon/issues/4) fails with `Node server failed to start within 10000ms` (the buffered server can't respond to the 200ms readiness ping during the 300ms streaming delay — a great demonstration of Bug B's real impact); other 4 pass. Restored → all 5 pass.
  - Both restored together: 5/5 pass × 5 stability runs, full zero suite 962/962 (1 skipped pre-existing). Lint + typecheck clean. No lockfile drift.

  Second adapter to gain a runtime-contract gate (after bun, [#752](https://github.com/pyreon/pyreon/issues/752)). Same proven shape — spawn the emitted entry as a subprocess, drive real HTTP requests, assert on responses. Each spec ~60-370ms (300ms for the streaming spec, 60ms for the others). The four-spec pattern (SSR fallback / static asset / root index / response forwarding) generalises to the remaining cloud adapters (Cloudflare via `wrangler dev`, Vercel via `vercel dev`, Netlify via `netlify dev`) — separate follow-up PRs since each needs its own ~150 MB CLI install.

  Path-traversal-specific test deliberately omitted — same rationale as the bun PR (both `node:http`'s parser and the URL spec's `new Request(url)` normalization collapse `..` segments BEFORE the bytes reach the handler; the in-harness check is defense-in-depth that can't be exercised through a spec-compliant HTTP path).

- [#734](https://github.com/pyreon/pyreon/pull/734) [`6eb1f57`](https://github.com/pyreon/pyreon/commit/6eb1f5745dde032dd94b91965f5299ea54ab5a63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): post-[#725](https://github.com/pyreon/pyreon/issues/725)/[#729](https://github.com/pyreon/pyreon/issues/729)/[#730](https://github.com/pyreon/pyreon/issues/730)/[#733](https://github.com/pyreon/pyreon/issues/733) leak-class sweep — `<ThemeToggle>` matchMedia/effect pile-up + ISR `revalidate` orphaned setTimeout

  Audit pass across `packages/zero/*` (4 packages) for the same patterns
  behind [#725](https://github.com/pyreon/pyreon/issues/725) (position-based pop on shared module-level stack),
  [#729](https://github.com/pyreon/pyreon/issues/729) (sibling-unmount LIFO violation), [#730](https://github.com/pyreon/pyreon/issues/730) (refcount under-count +
  inflight-cache rejection), and [#733](https://github.com/pyreon/pyreon/issues/733) (vue-compat context-stack leak +
  lint AstCache unbounded).

  Surface area is large (~5,500 lines of plugin + runtime code across
  zero, zero-cli, create-zero, meta) but the **zero packages are
  structurally clean** — no `[#725](https://github.com/pyreon/pyreon/issues/725)`-shape position-based stack ops on
  shared mutable state, no `[#730](https://github.com/pyreon/pyreon/issues/730)`-shape promise-queue rejection bugs,
  and every module-level cache (`prefetched` Map in `link.tsx`, ISR
  LRU + revalidating Set, rate-limit store, `entry-server` request
  WeakMap, vite-plugin WeakMap caches) is already bounded.

  This PR fixes the 2 real-impact bugs the audit surfaced and
  documents 1 minor dev-only HMR consideration.

  ### 1. `<ThemeToggle>` — N instances → N matchMedia listeners + N effects

  `initTheme()` was non-idempotent. Each `<ThemeToggle />` instance
  called `initTheme()` in its render body, and `initTheme()` registered
  an `onMount(() => …)` callback. The callback added one
  `matchMedia('(prefers-color-scheme: dark)').change` listener AND one
  `effect()` to mirror the resolved theme to the document — both
  pointed at the SAME module-level `_osPrefersDark` signal and the
  SAME `document.documentElement`.

  Real-app symptom: an app with 2+ `<ThemeToggle>` widgets (header +
  footer is the canonical shape) — or `<ThemeToggle>` mounted
  alongside an explicit `initTheme()` call in `_layout.tsx` (which
  the JSDoc literally recommends) — registers N media-query listeners

  - N effects. Each OS color-scheme flip then fires N redundant
    updates writing the SAME value to `document.documentElement.dataset.theme`
    and the SAME value to N favicon links. Class D event-listener pile-up.

  Fix: refcount-based idempotent setup. First mount runs the real
  setup (localStorage read + matchMedia listener + effect); subsequent
  mounts only bump the refcount. Each unmount decrements; when the
  count returns to 0 the shared teardown runs. The fix preserves the
  "all instances unmounted, new instance mounts" symmetry — the
  refcount can return to 0 and re-arm.

  ### 2. `createISRHandler.revalidate()` — orphaned timeout per success

  `revalidate()` set a 30s `setTimeout` via `Promise.race` to bound
  hung handlers, then did NOT clear the timer when `handler(req)` won
  the race (the success path — i.e. every healthy revalidation). Each
  background revalidation therefore left one pending timer for up to
  `REVALIDATE_TIMEOUT_MS` (default 30s), each pinning a closure + the
  rejection callback. Under sustained revalidation traffic on a
  high-RPS deployment, hundreds of pending timers pile up before
  they self-clear.

  Fix: capture the timer id and `clearTimeout` in `finally` so the
  success path tears down the rejection branch immediately.

  ### 3. `actionRegistry` — dev-only HMR caveat (documented, not coded)

  `defineAction()` mints a fresh `crypto.randomUUID()` and stores
  `{ id, handler }` in a module-level Map. Under Vite HMR, the module
  re-runs → new UUID → orphaned entry. Bounded by the count of
  distinct UUIDs minted in the session; a realistic dev session sees
  <50 entries, total dev-memory cost <5KB. **Production registers
  each module exactly once at startup — no leak.** A
  FinalizationRegistry-based purge is tracked as a follow-up; the
  current cost is too small to justify the WeakRef/finalizer
  complexity (the playbook precedent — [#733](https://github.com/pyreon/pyreon/issues/733)'s `lint/AstCache` —
  fixed a leak that grew to hundreds of MB).

  Documented inline in `actions.ts` so future contributors see the
  trade-off before reaching for a "fix."

  ### Regression tests + bisect
  - `packages/zero/zero/src/tests/theme-init-leak-repro.test.ts`
    (2 specs) — 3 and 5 mounted ThemeToggles register exactly ONE
    matchMedia listener. **Bisect-verified**: reverted refcount logic
    in `initTheme` → both specs fail with `expected 1 times, but got
    3 times` / `got 5 times`; restored → 2/2 pass.
  - `packages/zero/zero/src/tests/isr-revalidate-timer-leak-repro.test.ts`
    (1 spec) — 5 successful revalidations leave zero pending revalidate
    timers (instruments `globalThis.setTimeout` / `clearTimeout`).
    **Bisect-verified**: removed `clearTimeout(timeoutId)` from the
    `finally` block → spec fails with `expected 5 to be 0`; restored
    → 1/1 pass.

  ### Validation
  - `@pyreon/zero` 947/948 tests pass (1 pre-existing skip, +3 new
    regression specs)
  - Lint + typecheck clean across all 4 zero packages
  - Zero public-API breakage; `_resetInitThemeForTests` is `@internal`

  ### Audit byproducts (NOT in this PR — deliberately scoped follow-ups)

  The audit also surfaced several LOW patterns worth noting:

  1. **`@pyreon/zero` `ssg-plugin.ts` 3× same `Promise.race` shape** —
     lines 517, 1159, 1402 (build-time SSG render timeouts, mode
     switch timeouts). Lower impact than `isr.ts` because each runs
     during `vite build`, not per-request — total pending-timer count
     is bounded by the route count + finished within the build window.
     Worth fixing for consistency; deferred to keep this PR small.
  2. **`@pyreon/zero` `csp.ts` `_clientNonce` cross-request mutation** —
     mutable module-level variable used as a request-scoped fallback.
     Correctness hazard (cross-request bleed) more than a leak; the
     primary read path uses the per-request locals object so the
     fallback is rare. Worth a follow-up to remove the module-level
     mutation entirely.
  3. **`@pyreon/zero` `actions.ts` FinalizationRegistry purge** — as
     described above, the WeakRef/finalizer treatment of `actionRegistry`
     for HMR cleanup. Tracked, deferred for cost/benefit.

  Plus several confirmed-bounded patterns NOT changed: `link.tsx`
  `prefetched` Map (200-entry FIFO cap), `isr.ts` cache (LRU-capped),
  `rate-limit.ts` store (10000-cap + expired sweep), `entry-server.ts`
  request-keyed WeakMap (GC-safe), `vite-plugin.ts` per-instance
  WeakMap caches (GC-safe).

  ### `pyreon doctor` baseline

  Saved at `/tmp/doctor-zero-baseline.json`. 25 findings across
  `packages/zero/*`: 0 errors + 20 warnings + 5 infos. Top patterns:
  `no-error-without-prefix` (8), `no-unbatched-updates` (4),
  `no-raw-addeventlistener` (2), `process-dev-gate` (2),
  `raw-remove-event-listener` (2). Separate hardening pass; this PR
  addresses the structural bugs not caught by static lint rules.

- [#735](https://github.com/pyreon/pyreon/pull/735) [`1a23287`](https://github.com/pyreon/pyreon/commit/1a23287ebd180aeae14a31eca21fd490145b989e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): ssg-plugin Promise.race timer leaks (×2, same shape as [#734](https://github.com/pyreon/pyreon/issues/734)) + csp.ts `_clientNonce` cross-request bleed

  Follow-up to [#734](https://github.com/pyreon/pyreon/issues/734)'s leak-class sweep, closing 2 of the 3 LOW patterns
  disclosed in that PR's "audit byproducts" section.

  ### 1. `ssg-plugin.ts` — orphaned 30s timeout per successful render (×2)

  Same exact shape as [#734](https://github.com/pyreon/pyreon/issues/734)'s `isr.ts revalidate()` fix. Two sites in
  `ssg-plugin.ts` ran `Promise.race([work, new Promise((_, reject) =>
  setTimeout(reject, 30_000))])` without clearing the timer when `work`
  won the race:

  - `renderOne(p)` — per-path SSG render (line 1156)
  - 404 render loop — per-locale 404 emission (line 1399)

  Each successful render left one pending 30s timer pinning a closure +
  rejection callback. Bounded by route count + finished within the build
  window so the production impact is small (every modern Node GC handles
  N pending timers fine until they self-clear), but worth fixing for
  consistency with the isr.ts repair AND because the per-path concurrent
  worker pool (default `concurrency: 4`) can have up to 4 timer closures
  in flight simultaneously on large sites.

  Fix: capture the timer id and `clearTimeout` in a new `finally` block
  on each try/catch. Identical pattern to the isr.ts fix.

  The audit's prior "3 sites" disclosure was off — line 517 is the
  `_atomicSeq` variable, not a Promise.race timer. Only 2 sites needed
  fixing.

  ### 2. `csp.ts` — `_clientNonce` cross-request bleed

  `cspMiddleware` wrote per-request nonces to a module-level
  `_clientNonce` variable, then `useNonce()` read that variable as a
  "client-side fallback" when `locals.cspNonce` was undefined. Two
  problems:

  1. **Server-side cross-request bleed**: with concurrent SSR requests,
     request A's nonce would overwrite `_clientNonce` before B finished
     rendering. If any render path bypassed the locals-context plumbing
     (a custom middleware order, a route renderer that didn't go through
     `provideRequestLocals`), B's `useNonce()` could read A's nonce.
  2. **Client-side fallback was always-`''`**: the "Client/dev: falls
     back to module-level variable set by middleware" JSDoc claim was
     broken-by-design. Middleware doesn't run in the browser, so
     `_clientNonce` was always the build-time initial value `''` on
     the client.

  Fix: remove the module-level variable entirely. `useNonce()` returns
  `''` when no per-request locals context is active. Nonces are SSR-only
  by design — a script-tag nonce should be rendered during SSR through
  `useNonce()` so the value the browser sees IS the value the response's
  `Content-Security-Policy` header authorized. JSDoc updated to clarify
  this contract.

  ### Regression tests + bisect
  - `packages/zero/zero/src/tests/csp.test.ts` updated. Removed the
    "useNonce returns the nonce set by middleware" test (it was
    inadvertently exercising the bug — it called `useNonce()` outside
    any request context and asserted it returned `localsA.cspNonce`,
    which only worked via the `_clientNonce` cross-request bleed).
    Added: "useNonce returns empty string outside any request context
    (no cross-request bleed)" — runs the middleware TWICE with
    different nonces, asserts `useNonce()` returns `''` between and
    after both. **Bisect-verified**: restored `_clientNonce` + module
    writes → spec fails with `expected '<base64 nonce>' to be ''`;
    restored → 16/16 csp tests pass.
  - ssg-plugin fix is **mechanical copy-paste** of the same `let
    timeoutId; try { ... } finally { if (timeoutId) clearTimeout }`
    shape proven by [#734](https://github.com/pyreon/pyreon/issues/734)'s `isr-revalidate-timer-leak-repro.test.ts`.
    A dedicated test would require extracting `renderOne` from inside
    `closeBundle`'s closure (significant refactor); the isr.ts test
    already proves the pattern works, and full `@pyreon/zero` 947/948
    tests still pass.

  ### Validation
  - `@pyreon/zero` 947/948 tests pass (1 pre-existing skip)
  - Lint + typecheck clean across all 4 zero packages
  - No public-API breakage — `useNonce()` signature unchanged

  ### Remaining `actions.ts` follow-up

  The 3rd LOW pattern from [#734](https://github.com/pyreon/pyreon/issues/734) (`actionRegistry` HMR FinalizationRegistry
  purge) stays deferred — <5KB dev-only ceiling is too small to justify
  the WeakRef/finalizer complexity. The JSDoc note added in [#734](https://github.com/pyreon/pyreon/issues/734) already
  documents the trade-off.

- Updated dependencies [[`6454cb7`](https://github.com/pyreon/pyreon/commit/6454cb794bb82db11e7842cb4a62a3765e3dd3ac), [`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`97b0e19`](https://github.com/pyreon/pyreon/commit/97b0e19533056e9cb3d9997401effc79b0f6760b), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`f833a99`](https://github.com/pyreon/pyreon/commit/f833a997bbc04aa5ba94d0d5dd334628871aaa9a), [`1d825c2`](https://github.com/pyreon/pyreon/commit/1d825c2374a39833881c490887602354a7d590af), [`e1939bd`](https://github.com/pyreon/pyreon/commit/e1939bd49d185c6522b61f06c5a27cf2b91392a4), [`0036dfc`](https://github.com/pyreon/pyreon/commit/0036dfcb58a0ad33bce8118a3d927f1c09c63b27), [`2976aa8`](https://github.com/pyreon/pyreon/commit/2976aa84213b479b4d045a83143b3a4a3d89aedf), [`802e88b`](https://github.com/pyreon/pyreon/commit/802e88b3d132d5c73901571c805e8987eec4612a), [`7632934`](https://github.com/pyreon/pyreon/commit/763293492a26d48e4a7b1b28e42a519677702b35), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d), [`f40c1eb`](https://github.com/pyreon/pyreon/commit/f40c1eb35055e86fbac273352904bc2b04542f1f)]:
  - @pyreon/vite-plugin@0.23.0
  - @pyreon/core@0.23.0
  - @pyreon/server@0.23.0
  - @pyreon/runtime-server@0.23.0
  - @pyreon/head@0.23.0
  - @pyreon/runtime-dom@0.23.0
  - @pyreon/reactivity@0.23.0
  - @pyreon/router@0.23.0
  - @pyreon/meta@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies [[`33ce726`](https://github.com/pyreon/pyreon/commit/33ce726710d776abc563f7a0fed6a8ac93c9213d)]:
  - @pyreon/head@0.22.0
  - @pyreon/server@0.22.0
  - @pyreon/meta@0.22.0
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/router@0.22.0
  - @pyreon/runtime-dom@0.22.0
  - @pyreon/runtime-server@0.22.0
  - @pyreon/vite-plugin@0.22.0

## 0.21.0

### Patch Changes

- [#713](https://github.com/pyreon/pyreon/pull/713) [`95ff116`](https://github.com/pyreon/pyreon/commit/95ff1160e43adceb024c0a897353fb675d20c7bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(favicon): SVG favicon now follows the theme toggle (was silently dead)

  `faviconPlugin({ source: 'x.svg', darkSource: 'x-dark.svg' })` emitted a single static `<link rel="icon" type="image/svg+xml" href="/favicon.svg">` with no `data-favicon-theme`/`media`. The theme-swap script + `initTheme()` only toggle `[data-favicon-theme]` links, and browsers prefer an SVG favicon over PNG when both are present — so the carefully theme-toggled PNG variants were never displayed and the favicon never changed with the app theme, in dev or prod, in every modern browser. The `darkSource` JSDoc also documented a `prefers-color-scheme` mechanism that was unimplemented (and would only track the OS, not a manual in-app toggle).

  Fix — the SVG favicon now participates in the same `data-favicon-theme` contract as the PNG dual-variant, across every surface:

  - `transformIndexHtml` + `faviconLinks` (SSR): when `darkSource` is set, emit two theme-aware SVG links — `/favicon-light.svg` (`data-favicon-theme="light"`) and `/favicon-dark.svg` (`data-favicon-theme="dark"`, `media="not all"`) — instead of one static link. The existing swap script / `initTheme()` already toggle them; the `?v=` cache-bust loop already stamps them.
  - Build (`generateFaviconSet`) emits `favicon-light.svg` (source) + `favicon-dark.svg` (darkSource) alongside the existing wrapped `favicon.svg` (kept as the no-JS / direct-`/favicon.svg`-reference OS-`prefers-color-scheme` fallback only).
  - Dev (`configureServer`) serves `/favicon-light.svg` → source and `/favicon-dark.svg` → darkSource (locale-aware; dev-badge / `devSource` applies to the light/active variant, matching the `/favicon.svg` handler).
  - `darkSource` JSDoc rewritten to describe the actual app-toggle behaviour.

  No-dark and PNG sources are unchanged (single `/favicon.svg`, no `data-favicon-theme`). Bisect-verified regression tests added (`favicon-plugin-hooks.test.ts` transform path + `favicon.test.ts` SSR `faviconLinks`).

- [#711](https://github.com/pyreon/pyreon/pull/711) [`82b2e3b`](https://github.com/pyreon/pyreon/commit/82b2e3b983d97039999da8d5a1518a387ad683a3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(image-plugin): dev-mode `?optimize` served raw filesystem paths → 404

  `loadDevImage` decided the dev URL with `rawPath.startsWith('/') ? rawPath : '/@fs/' + absPath`. Since the build-mode `resolveId` fix made `rawPath` an absolute filesystem path for relative/aliased imports (`/Users/…/img.png`), `startsWith('/')` was `true`, so the browser fetched `http://localhost:5173/Users/…/img.png` → 404 / broken image in `vite dev`. Build mode was unaffected (separate `processImage` path, emits hashed `dist/` assets).

  `loadDevImage` now uses the same `existsSync(rawPath)` discriminator the `absPath` derivation already uses: a real on-disk file (relative/aliased import) is routed through Vite's `/@fs/` prefix; only an unresolved `/foo.png`-style public-dir web path is served as-is (Vite serves `public/` at the web root). Bisect-verified regression test added covering both branches.

- [#714](https://github.com/pyreon/pyreon/pull/714) [`9204800`](https://github.com/pyreon/pyreon/commit/9204800d79b5c8167ff176e78ba5f324f43de9e2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero): ship the `?optimize` / `?component` / `?raw` ambient types out of the box

  `@pyreon/zero` documents `import hero from './x.jpg?optimize'` and exports the exact `ProcessedImage` return type, but shipped no resolvable ambient `declare module` for its custom Vite import queries — so the documented usage failed `tsc --noEmit` for every consumer, each forced to hand-author a `declare module "*?optimize"` and keep it manually in sync with `ProcessedImage` (silent drift). Ecosystem precedent: `vite/client`, `vite-imagetools/client`, `vite-plugin-pwa/client` all ship their query ambients.

  Root cause was a **packaging gap, not missing types**: the correct ambient declarations (covering `*.{jpg,jpeg,png,webp,avif}?optimize` → `ProcessedImage`, `*.svg?component` → `ComponentFn`, `*.svg?raw` → `string`) already existed, but there was no `exports["./image-types"]`, so the documented `/// <reference types="@pyreon/zero/image-types" />` could not resolve.

  Fix:

  - Wire `./image-types` as a real build entry — `{ "bun": "./src/image-types.ts", "import": "./lib/image-types.js", "types": "./lib/types/image-types.d.ts" }` (mirroring `./client`). `vl_rolldown_build` derives a build **entry** from every exports subpath, so the source must be a buildable `src/image-types.ts` — a hand-authored `.d.ts` with no `.ts` failed the zero build with `[UNRESOLVED_ENTRY] src/image-types.ts`. The build compiles it to an empty `lib/image-types.js` and DTS-emits the ambients verbatim to `lib/types/image-types.d.ts` (a real `.d.ts` → always ambient + `moduleDetection`-exempt for consumers).
  - `src/image-types.ts` is excluded from zero's own `tsc --noEmit`: the repo tsconfig sets `moduleDetection: force`, which would read `declare module '*.svg?raw'` in a `.ts` as an augmentation of a non-existent module (TS2664). It carries no logic; the emitted `.d.ts` is the contract (covered by the build's DTS emit + the regression test).
  - The internal `ProcessedImage` import uses the package self-ref `import('@pyreon/zero/image-plugin')` — resolution-stable in the published layout (resolves through the consumer's `./image-plugin` export to the clean `lib/types` declaration, not the full `src` `.ts`) and re-uses the plugin's own type so the ambient **can never drift**.

  Consumers now add one line to any tsconfig-covered `.d.ts`:

  ```ts
  /// <reference types="@pyreon/zero/image-types" />
  ```

  Additive, non-breaking. Packaging regression test added (`image-types-export.test.ts`, 7 specs) pinning the build-entry export shape, the deleted `.d.ts`, exclusion from zero's tsc, every declared query module, and the resolution-stable self-ref.

- Updated dependencies [[`2b39231`](https://github.com/pyreon/pyreon/commit/2b3923112e6b06b5fd2cd3a3daa1425e7a6f755c), [`d04eca2`](https://github.com/pyreon/pyreon/commit/d04eca2eb8a91da3e660253a2f1cb47a96280adc)]:
  - @pyreon/head@0.21.0
  - @pyreon/meta@0.21.0
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/router@0.21.0
  - @pyreon/runtime-dom@0.21.0
  - @pyreon/runtime-server@0.21.0
  - @pyreon/server@0.21.0
  - @pyreon/vite-plugin@0.21.0

## 0.20.0

### Patch Changes

- [#655](https://github.com/pyreon/pyreon/pull/655) [`cc3003c`](https://github.com/pyreon/pyreon/commit/cc3003c3e7ab2e8b9649c3aa6b5e001506916a0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `faviconPlugin`: (1) fail the production build loudly when `sharp` is missing instead of silently shipping zero favicons; (2) cache-bust injected favicon `<link>` hrefs with a content-hash `?v=` query so a changed icon is actually re-downloaded by returning visitors.

  Previously, if a `source` was configured but `sharp` wasn't installed, the plugin emitted a single swallow-able `console.warn` and generated nothing — `vite build` "succeeded" and the deployed site had **no favicons at all**, with no signal. That's the footgun.

  Now: **dev** keeps the soft one-time warning (favicons just don't appear locally — iteration isn't blocked). A **production `vite build`** with a configured `source` and `sharp` missing is a **hard, actionable error** (`this.error` in `generateBundle`) — the build aborts with the install command, the source path, and the opt-out. To intentionally build without favicons, remove `faviconPlugin()`.

  Bisect-proven via real `vite build`:

  - `sharp` missing → build aborts with the actionable message, **no `dist`** (won't silently ship faviconless).
  - `sharp` installed → build succeeds; all 8 assets (`favicon.ico/.svg`, 16/32 png, apple-touch-icon, icon-192/512, `site.webmanifest`) emitted **and** every `<head>` tag injected (`icon` svg+png, `apple-touch-icon`, `manifest`, `theme-color`).

  **Cache-busting (same PR):** browsers cache favicons extremely aggressively, so a changed icon was never re-fetched by returning visitors (stable URLs, no hash). The injected `<link>` hrefs now carry a `?v=<hash>` derived from the source file content (FNV-1a) — same bytes → identical query (no cache churn), changed bytes → new query → browser re-downloads. The dev middleware strips the query before name-matching (dev serves fresh anyway). Theme-reactive favicons are unaffected — the light/dark swap toggles the `media` attribute, not `href`, so it's orthogonal. Documented caveat: the bare `/favicon.ico` convention request (no `<link>`) and the `site.webmanifest`'s internal icon entries keep stable URLs (host cache headers / re-resolved on PWA reinstall). Proven: real 3-build stable→change→revert; bisect-verified (stamp removed → 0 stamped links); pure unit test `favicon-version.test.ts` locks the hash contract.

  Docs: new **Favicons** section in `docs/docs/zero.md` (one-source → full set + auto-injected head tags; `sharp` requirement + the dev-warn vs build-fail contract; cache-busting + caveats). No API change.

- [#655](https://github.com/pyreon/pyreon/pull/655) [`cc3003c`](https://github.com/pyreon/pyreon/commit/cc3003c3e7ab2e8b9649c3aa6b5e001506916a0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `imagePlugin`: resolve `?optimize` / `?component` imports importer-relative + alias-aware (the way Vite resolves `?url`).

  `resolveId` embedded the raw, unresolved import id into the virtual id, so `load()` had to guess the path with cwd/`public` string math. Two documented patterns were broken (reported on bokisch.com, `@pyreon/zero@0.19.0`):

  - `import x from './img.png?optimize'` — `load()` resolved `./img.png` against **cwd** (project root), not the **importer's** directory → `ENOENT` for the exact src-tree pattern the JSDoc advertises. (`?url` worked because Vite resolves it itself.)
  - `import x from '~/assets/img.png?optimize'` (alias) — arrived already-absolute, then `join(root,'public',absPath)` **doubled** the path → `ENOENT`.

  Only an image physically in `public/` imported as `/foo.png?optimize` worked.

  Fix: `resolveId(id, importer)` now resolves the bare specifier via `this.resolve(bare, importer, { skipSelf: true })` (importer-relative + alias + extension resolution, identical to `?url`) and carries the **absolute** path through the virtual id. `load()` trusts an existing absolute path and only falls back to `<root>/public/…` for an unresolved leading-slash web path (`/foo.png?optimize`, where `this.resolve` returns null) — so that case keeps working. The same fix covers the SVG `?component` branch (same bug class).

  Regression test `image-plugin-resolve.test.ts` (sharp-free): asserts the resolveId contract for relative + alias + public-path, and exercises `load()` end-to-end through the `?component` branch. Bisect-verified: reverting `resolveId` to the raw-id form fails 3/4 (the relative, alias, and load cases); restored → 4/4.

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`2f38584`](https://github.com/pyreon/pyreon/commit/2f3858453c00e901b134dd4c15dad1eb3f793189), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7), [`9aa21a0`](https://github.com/pyreon/pyreon/commit/9aa21a0ae858c9ca88744f4c0d3a730a5d35a29f), [`e348599`](https://github.com/pyreon/pyreon/commit/e3485990cb52c414efb4217d40d3ed24e9c461b7)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/runtime-dom@0.20.0
  - @pyreon/vite-plugin@0.20.0
  - @pyreon/core@0.20.0
  - @pyreon/head@0.20.0
  - @pyreon/router@0.20.0
  - @pyreon/runtime-server@0.20.0
  - @pyreon/server@0.20.0
  - @pyreon/meta@0.20.0

## 0.19.0

### Minor Changes

- [#595](https://github.com/pyreon/pyreon/pull/595) [`0b3e2b3`](https://github.com/pyreon/pyreon/commit/0b3e2b387d4cd6debe6a466877d2100a96ceceb9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `imagePlugin` — implement the `'color'` placeholder strategy + add per-format quality. Closes a typed-but-unimplemented bug.

  **Closed bug (the `audit-types` class):** `PlaceholderStrategy` typed `'dominant-color'` from the plugin's inception but no code path ever implemented it — the CDN, dev, and build paths each open-coded `generateBlurPlaceholder`, so `placeholder: 'dominant-color'` silently produced a blur and `placeholder: 'none'` was silently ignored in build mode (only the CDN path honored it). All three paths now route through one `generatePlaceholder` dispatcher:

  - `'blur'` (default, unchanged) — downscaled + blurred WebP base64
  - `'color'` — sharp `.stats().dominant` → ~200-byte flat-fill SVG data URI (instant paint, zero layout shift, constant size regardless of source complexity)
  - `'dominant-color'` — **deprecated alias of `'color'`**, normalized via `normalizePlaceholder`
  - `'none'` — now honored in every path, not just CDN

  **Better API — per-format quality.** `quality` now accepts a per-format map in addition to a single number:

  ```ts
  imagePlugin({ formats: ['avif', 'webp'], quality: { avif: 55, webp: 75 } })
  ```

  AVIF reaches WebP-equivalent perceived quality at a much lower number, so one flat value either over-spends bytes on AVIF or under-delivers on WebP. Formats omitted from the map fall back to 80. A bare number still works unchanged (backward-compatible). Resolved once into a per-format lookup (`resolveQuality`) threaded through the CDN / dev / build paths.

  Backward-compatible: default placeholder stays `'blur'`, default quality stays `80`, the `placeholder` string contract is unchanged so `<Image>` consumes every strategy identically. `generatePlaceholder` / `resolveQuality` / `normalizePlaceholder` are `@internal` exports for unit testing (19 specs, including the bisect-locking `'none' produces no placeholder` regression that fails against the pre-dispatcher build path).

  ThumbHash placeholders, rich import queries (`?inline` / `?url` / `?meta`), and a wasm sharp-fallback are deliberately deferred to follow-up PRs.

- [#607](https://github.com/pyreon/pyreon/pull/607) [`5d40b3f`](https://github.com/pyreon/pyreon/commit/5d40b3f70ba50ecd5adbff505db45e38975f61a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Icon>` + `createIcon` — renders a FULL loaded SVG (Image/Link/Script family).

  `<Icon>` does **not** synthesize its own `<svg>` around hand-authored `<path>`
  children. You load a complete svg (it already contains the `<svg>` root) and
  Icon makes it container-sizable + theme-aware. Two source props:

  - `as` — an imported SVG **component** (`import X from './x.svg?component'`).
    Rendered **directly, no host wrapper**; svg attributes forward. Recommended.
  - `svg` — the raw `<svg>…</svg>` **markup string**
    (`import x from './x.svg?raw'`). Inlined via a single `<span>` host (a markup
    string can't mount without a parent — this one host is unavoidable).

  ```tsx
  import { Icon, createIcon } from '@pyreon/zero'
  import Check from './check.svg?component'
  import checkRaw from './check.svg?raw'

  <span style="width:2rem"><Icon as={Check} /></span>      // no wrapper
  <span style="width:2rem"><Icon svg={checkRaw} /></span>  // one <span> host

  export const Star = createIcon(Check)      // component → rendered directly
  export const Tick = createIcon(checkRaw)   // raw string → inlined
  ```

  Container-fill defaults (`fill="currentColor"`,
  `display:block;width:100%;height:100%`) spread-overridable; no fixed size (the
  consumer's wrapper sizes it); `fill="currentColor"` themes via CSS `color`.
  Two layers (mirrors `createLink`/`Link`, `createImage`/`Image`):
  `createIcon(source)` per-glyph factory + `Icon` one-off. Intentionally **no
  `useIcon` hook** — an icon has no composable behaviour. New exports: `Icon`,
  `createIcon`, `IconProps` (extends `SvgAttributes`), `SvgComponent`.
  Backward-compatible; no existing API changed.

  Verification: real-`h()` happy-dom mount tests in
  `packages/zero/zero/src/tests/icon.test.ts` (component form renders direct / no
  host, raw form inlines via `<span>`, defaults + prop override, `createIcon`
  both source kinds, no-source → null); manifest entries (`Icon`, `createIcon`) +
  regenerated MCP api-reference; snapshot count 25 → 27.

- [#609](https://github.com/pyreon/pyreon/pull/609) [`7eaa4f0`](https://github.com/pyreon/pyreon/commit/7eaa4f03c6a9e0d48f38647127e1fd5998dc09d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `iconsPlugin` named multi-sets — per-set typed components, no `IconName` clash.

  Builds on `iconsPlugin` (single-set). New `sets` form:

  ```ts
  iconsPlugin({
    sets: {
      ui: { dir: './src/icons/ui' },
      brand: { dir: './src/icons/brand', mode: 'image' },
    },
  })
  ```

  ```tsx
  import { UiIcon, BrandIcon } from './icons.gen'
  <UiIcon name="arrow-left" />     // typed UiIconName
  <BrandIcon name="logo-mark" />   // typed BrandIconName — independent union
  ```

  One generated file, one `createNamedIcon` import, a strictly-typed component
  PER set under **namespaced** names so two sets never clash: `ui` →
  `<UiIcon>` + `type UiIconName`, `brand` → `<BrandIcon>` + `type
  BrandIconName`. Per-set binding prefixes (`ui_check` / `brand_check`) keep two
  sets sharing a glyph filename collision-free. `mode` is per-set (a colorful
  brand set can be `image` while the system set stays `inline`).

  `dir` and `sets` are mutually exclusive — the plugin throws `[Pyreon]
  iconsPlugin: provide EXACTLY ONE of dir or sets` at config time if both or
  neither is given. The dev watcher watches every set's folder; regeneration is
  still idempotent. New exports: `IconSetConfig`, `NamedSetInput`,
  `generateNamedIconSetsSource`, `componentNameFromSetKey` (server entry);
  `IconsPluginConfig.dir` is now optional alongside the new `sets` field.
  Backward-compatible — the single-`dir` form is unchanged.

  **Not in this PR (explicit follow-up):** monorepo package-sourced sets +
  copy-to-public for `mode: 'image'` assets (Vite `emitFile` / stable-URL
  contract — its own design).

  Verification: pure-generator unit tests (`src/tests/icons-plugin.test.ts` —
  `componentNameFromSetKey` PascalCase + sanitize, `generateNamedIconSetsSource`
  namespaced-per-set + one shared import + no bare `Icon`/`IconName` + per-set
  binding-prefix collision-freedom, `iconsPlugin` dir/sets XOR throw + both
  accept-forms); manifest `iconsPlugin` entry updated for the multi-set form +
  regenerated MCP api-reference; CLAUDE.md updated. typecheck 0, lint 0,
  gen-docs --check clean.

- [#607](https://github.com/pyreon/pyreon/pull/607) [`5d40b3f`](https://github.com/pyreon/pyreon/commit/5d40b3f70ba50ecd5adbff505db45e38975f61a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `iconsPlugin` + `createNamedIcon` — point at a folder of SVGs, get a strictly-typed `<Icon name="…" />`.

  `iconsPlugin({ dir })` (from `@pyreon/zero/server`) scans `*.svg`, derives a
  kebab `name` from each filename, and writes a gitignored generated
  `icons.gen.tsx` that exports a strictly-typed `<Icon>`. Add an svg → the `name`
  union widens; remove one → an invalid `name` fails typecheck. Regenerates on
  add/unlink in dev (idempotent — never rewrites identical content).

  ```ts
  // vite.config.ts
  import { iconsPlugin } from '@pyreon/zero/server'
  plugins: [iconsPlugin({ dir: './src/icons' })]
  ```

  ```tsx
  // app — autocompletes, rejects typos, real go-to-definition:
  import { Icon } from './icons.gen'
  ;<span style="width:2rem">
    <Icon name="check-circle" />
  </span>
  ```

  The generated file calls `createNamedIcon(REGISTRY)`, so `keyof typeof
  REGISTRY` IS the type surface — zero per-app wiring. It writes a **real file**
  (not a virtual module) deliberately: the published `@pyreon/zero` can't
  `import` a plugin virtual module (Rolldown resolves static imports before
  plugin `resolveId` — the same constraint that makes islands need
  `hydrateIslandsAuto(registry)` with an explicit import).

  Two render modes per the colorful-vs-system split:

  - `mode: 'inline'` (default) — **system icons**. Each svg inlined as `?raw`
    markup via `Icon`; `currentColor`-themeable, recolor via CSS `color`.
  - `mode: 'image'` — **colorful / brand icons**. Each svg emitted as a static
    asset, rendered `<img>`. NO mutation, original colors preserved.

  `createNamedIcon<R>(registry, { mode? })` is the exported runtime half (typed
  by `keyof R`) — normally called by the generated file, callable directly for a
  hand-maintained set. New exports: `iconsPlugin`, `iconNameFromFile`,
  `scanIconDir`, `generateIconSetSource`, `IconsPluginConfig` (server entry);
  `createNamedIcon`, `IconMode`, `NamedIconProps` (client entry). Builds on the
  `Icon` / `createIcon` leaf; backward-compatible, no existing API changed.

  **Not in this PR (explicit follow-up):** named multi-sets (per-set typed
  `<UiIcon>` / `<BrandIcon>`, no `IconName` clash) + monorepo package-sourced
  sets + copy-to-public for `mode: 'image'` assets.

  Verification: pure scanner/generator unit tests
  (`src/tests/icons-plugin.test.ts` — `iconNameFromFile` kebab cases,
  `scanIconDir` filter/sort/missing-dir, `generateIconSetSource` inline vs image

  - binding-collision guard + empty set) and real-`h()` happy-dom mount tests for
    `createNamedIcon` both modes (`src/tests/icon.test.ts`); manifest entries
    (`iconsPlugin`, `createNamedIcon`) + regenerated MCP api-reference; snapshot
    count 27 → 29.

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

- [#641](https://github.com/pyreon/pyreon/pull/641) [`078b1e7`](https://github.com/pyreon/pyreon/commit/078b1e72343828b2d73f97c03e0b5b0f335fe979) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Repo sweep: duplication removal + two SSG correctness/robustness fixes.

  **`@pyreon/document` — duplication removal (behaviour-preserving).**

  - `getTextContent` (recursive node-tree → text flatten) was copy-pasted **byte-identically into 13 of the 18 renderers** (svg/pdf/pptx/xlsx/docx + every chat target). Consolidated into the package's `nodes.ts` as the single source of truth; the 13 copies replaced with an import. (text/markdown/html deliberately walk the tree differently and were left untouched.)
  - The HTML/XML escape function (`& < > "`) was copy-pasted **4×** under three names (`escapeHtml`/`escapeXml`/`esc`) into html/svg/email/telegram. Consolidated into `sanitize.ts` as `escapeXml`; renderers import it (aliased to their local names — zero call-site churn). The intentionally-distinct escapes (csv quoting, runtime-server's 5-char+perf-counter variant, the standalone compiler escapes) were correctly left alone — different algorithm/layer.
  - Net: ~80 LOC of true duplication removed, no API/behaviour change. Proven by the full `@pyreon/document` suite (441/441) — the per-renderer text/escape tests exercise the consolidated path; identical-body removal verified by `diff` (0 lines).

  **`@pyreon/zero` — sitemap duplicate `<url>` (correctness bug).** `generateSitemap` built `allPaths = [...routeScan, ...additionalPaths]` with **no dedup**. The i18n cluster path dedups via `byUnPrefixed`, but the non-i18n branch is a raw 1:1 map — so a static route present in BOTH the route scan AND `additionalPaths` (routine: SSG-emitted paths merged via `seoPlugin`) emitted a **duplicate `<url>`/`<loc>`**. (The nearby "merge dedups" comment was itself inaccurate — that merge is a plain spread.) Now deduped by path (first-wins, order-preserving) at the single source, covering both branches. Regression test: a path in both inputs → exactly one `<loc>`, `<url>` count correct. Bisect-verified.

  **`@pyreon/zero` — SSG path-escape + duplicate-path robustness (edge cases).**

  - `expandUrlPattern` substituted `getStaticPaths` param values verbatim into what becomes a `dist/<path>/index.html` write target. An unsanitized CMS slug containing `/` (in a single non-catch-all `:slug`) or `.`/`..` traversal segments would escape the intended structure. Now rejected with a clear error (catch-all `:rest*` still spans segments but still rejects `.`/`..`). Bisect-verified.
  - `autoDetectStaticPaths` had no dedup — a `getStaticPaths` returning a duplicate slug (CMS dup, pagination overlap) or i18n fan-out collision rendered the same `dist/<path>/index.html` twice (wasted work + last-write race) and fed a duplicate into the SSG→sitemap merge. Now order-preserving deduped. Bisect-verified.

  Validation: lint 0 errors; typecheck clean (document + zero); `bun run coverage` exit 0 (document 94.27 %, zero 89.24 %, all thresholds met); `verify-modes` 16/16 (all SSG cells incl. `cpa-pw-blog × ssg` which exercises `getStaticPaths` dynamic-slug enumeration end-to-end through the changed path); zero suites seo 40/40 + ssg-plugin 111/111; document 441/441.

  **Deferred (own focused PRs — analysis preserved):** router `findNotFoundFallback` cache — my earlier "just add a WeakMap" estimate was WRONG; its result depends on `urlPath` (not a pure fn of `routes`), so a correct cache needs an enumerate-candidates / pick-by-urlPath refactor, too risky for a sweep. `react-compat`/`preact-compat` `shallowEqual` + React-attr-mapping duplication → core consolidation (medium-risk cross-package). The [#626](https://github.com/pyreon/pyreon/issues/626)-documented styler `insertCache`/DOM-rule unbounded growth + `internElementBundle` css-prop. No new memory leak found this round (prior sweeps already fixed signal.\_d / computed.direct / useSortable / ISR).

- [#596](https://github.com/pyreon/pyreon/pull/596) [`e8e95bc`](https://github.com/pyreon/pyreon/commit/e8e95bc2d6785d397f4b8f85039ce76c2a7f6cea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component-level HMR for zero/router apps — editing a route/page component now updates the DOM in place without a manual refresh, preserving module-scope signal state.

  Previously `@pyreon/vite-plugin`'s `injectHmr` emitted a bare `import.meta.hot.accept()` (no callback): Vite re-evaluated the edited module but nothing re-rendered the mounted tree, and the self-accept suppressed Vite's full-reload fallback — so every component/JSX edit produced a silently-stale UI until a manual browser refresh.

  Now the accept callback hands the fresh module to `globalThis.__pyreon_hmr_swap__` (registered by `@pyreon/router` in a dev browser, zero import coupling). The coordinator finds every active matched lazy route whose `_hmrId` matches (emitted by `@pyreon/zero`'s fs-router as `lazy(() => import(…), { hmrId })`), swaps the component, and bumps the loading signal so `RouterView` re-renders only that subtree in place — no page reload, so module-scope signals keep their values via the existing `__pyreon_hmr_registry__`. Edits outside the active route tree (nested components, unrelated routes, signal-only modules) or apps without the coordinator fall back to `import.meta.hot.invalidate()` → an automatic full reload (still no manual refresh). Production is unaffected (dev+browser gated).

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`b4de7e0`](https://github.com/pyreon/pyreon/commit/b4de7e0f0eb9134325eb6d87db6250064a494d51), [`8e4b607`](https://github.com/pyreon/pyreon/commit/8e4b607b01c6399153bd504f1411f213db987a9a), [`7150368`](https://github.com/pyreon/pyreon/commit/7150368f85daa783e55f05541d0c45356c13b00d), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`8a300bf`](https://github.com/pyreon/pyreon/commit/8a300bf0e6fe7532bb6ae4670a8d64258d64e25f), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838), [`2ee82eb`](https://github.com/pyreon/pyreon/commit/2ee82eb340c515c16aaa7a652ffc5b0c97b59ed6), [`4f410b6`](https://github.com/pyreon/pyreon/commit/4f410b6403ce1c033f049aa6cd2700f64193b2d1), [`e8e95bc`](https://github.com/pyreon/pyreon/commit/e8e95bc2d6785d397f4b8f85039ce76c2a7f6cea)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/router@0.19.0
  - @pyreon/server@0.19.0
  - @pyreon/core@0.19.0
  - @pyreon/head@0.19.0
  - @pyreon/runtime-server@0.19.0
  - @pyreon/vite-plugin@0.19.0
  - @pyreon/runtime-dom@0.19.0
  - @pyreon/meta@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`f35e69b`](https://github.com/pyreon/pyreon/commit/f35e69b2ab53474ecf0ffb792866bc27215b68c3)]:
  - @pyreon/vite-plugin@0.18.0
  - @pyreon/runtime-dom@0.18.0
  - @pyreon/core@0.18.0
  - @pyreon/head@0.18.0
  - @pyreon/reactivity@0.18.0
  - @pyreon/router@0.18.0
  - @pyreon/runtime-server@0.18.0
  - @pyreon/server@0.18.0
  - @pyreon/meta@0.18.0

## 0.17.0

### Minor Changes

- [#583](https://github.com/pyreon/pyreon/pull/583) [`af6faf7`](https://github.com/pyreon/pyreon/commit/af6faf78ce02dae1973ed845459bf714adad4fac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - SSG mode now does route-level code splitting by default — parity with SSR/SPA/ISR modes which already had it.

  Pre-this-PR, SSG mode hardcoded `staticImports: true` in the route generator, bundling every route component into the main client chunk. Trade-off was instant post-hydration navigation, but the initial bundle grew linearly with route count — a 50-route docs site shipped all 50 route components on first paint. The pre-existing 3-tier `generateRouteEntry` already handled `lazy(() => import(...))` correctly for SSR/SPA; SSG was an outlier that opted out.

  Now SSG uses the same lazy-splitting logic by default. Only the landing route + its deps load up front; other routes fetch on navigation. Crossover point is ~5-8 routes: below that, single-chunk is fine and the navigation chunk-fetch is the only cost; above that, lazy splitting shrinks the initial bundle by a meaningful amount.

  New opt-out: `ssg.splitChunks: false` restores the pre-2026-Q3 single-chunk behaviour for tiny sites (2-5 pages) that prefer the bundle-everything-then-instant-nav trade.

  ```ts
  // vite.config.ts — opt out for a 3-page marketing site
  zero({
    mode: 'ssg',
    ssg: { splitChunks: false },
  })
  ```

  Verified end-to-end against all 7 SSG verify-modes cells including `cpa-pw-blog` (dynamic routes + `getStaticPaths` — the case that exercises the lazy-route + namespace-import-for-build-time-export path). ISR, SSR, SPA modes are unchanged — they already had lazy splitting.

  **Migration**: zero behavior change for existing apps. To preserve the pre-this-PR behaviour, set `ssg.splitChunks: false`. The default flip is the win.

### Patch Changes

- [#582](https://github.com/pyreon/pyreon/pull/582) [`53b264b`](https://github.com/pyreon/pyreon/commit/53b264b87897a35d8418ad37ce85c805a5b7874f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero` Vite plugin now defaults to port 3000 — matching `zero dev` / `zero preview` (already 3000), the runtime adapter (already 3000), and Next.js / Remix / Astro convention.

  Precedence (verified end-to-end against a running example):

  1. **Vite CLI `--port N` flag** — the plugin's `config()` hook detects `--port` / `--port=N` / `-p N` / `-p=N` in `process.argv` and omits its `server.port` entirely so Vite's CLI parsing wins (proven empirically: `vite --port 5174 --strictPort` binds 5174, not 3000).
  2. **User `vite.config.ts` `server: { port: N }`** — user config beats plugin in Vite's merge order.
  3. **`zero({ port: N })`** — resolved into `config.port` and applied unconditionally (even when CLI has `--port` — explicit user intent in vite.config.ts wins over the argv detection).
  4. **Default 3000** — applied when no other source set a port (proven empirically: bare `vite` against `zero({})` binds 3000).

  The argv-detection layer is load-bearing — PR [#579](https://github.com/pyreon/pyreon/issues/579) closed because returning `server.port: 3000` from `config()` unconditionally clobbered `vite --port 517N --strictPort` in the e2e webServer (Vite's CLI flag does NOT override a plugin `config()` hook's `server.port` return — counterintuitive but empirically confirmed). The new approach uses `argvHasPortFlag(process.argv)` at the hook's firing point to decide whether to apply the default.

  Bisect-verified across 7 unit tests + 6 helper-fn tests + 2 real-Vite end-to-end runs (no flag → 3000, `--port 5174` → 5174).

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/head@0.17.0
  - @pyreon/router@0.17.0
  - @pyreon/runtime-dom@0.17.0
  - @pyreon/runtime-server@0.17.0
  - @pyreon/server@0.17.0
  - @pyreon/reactivity@0.17.0
  - @pyreon/vite-plugin@0.17.0
  - @pyreon/meta@0.17.0

## 0.16.0

### Patch Changes

- [#555](https://github.com/pyreon/pyreon/pull/555) [`f82584b`](https://github.com/pyreon/pyreon/commit/f82584b3dfb1362d376065354d023647fdbdfa02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `router.preload(path, request?, options?)` gains an optional third `options` argument with `skipLoaders: true` — bypasses the loader-running step while keeping lazy-component resolution intact (so the synthetic chain still renders cleanly). The SSG plugin's `__renderNotFound` now passes `{ isNotFound: true }` through `renderPath` → `router.preload(probePath, undefined, { skipLoaders: true })`, so auth-touching parent-layout loaders (`fetchUser`, session reads, private APIs) no longer fire during static 404 generation. Closes the documented "Loaders on parent layouts run during 404 render" limitation. Runtime SSR intentionally still runs loaders for 404 — analytics / audit-logging hooks that fire per-request should keep firing even when the request resolves to a not-found. Bisect-verified at the unit layer (4 new specs in `router.preload — PR C — skipLoaders`). Back-compat: the new arg is positional and optional, so 2-arg callers (`router.preload(path, request)`) continue to work unchanged.

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8), [`321bac0`](https://github.com/pyreon/pyreon/commit/321bac062b68cabf66357f0362385384a96b5692), [`f82584b`](https://github.com/pyreon/pyreon/commit/f82584b3dfb1362d376065354d023647fdbdfa02)]:
  - @pyreon/core@0.16.0
  - @pyreon/router@0.16.0
  - @pyreon/meta@0.16.0
  - @pyreon/server@0.16.0
  - @pyreon/head@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/runtime-dom@0.16.0
  - @pyreon/runtime-server@0.16.0
  - @pyreon/vite-plugin@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`c97783a`](https://github.com/pyreon/pyreon/commit/c97783a85b6f7ffc5d25ad16fd280c92808b5ea6), [`12dbf14`](https://github.com/pyreon/pyreon/commit/12dbf14c92ea3e107c89039a269181a500cb60d4), [`83aa9ab`](https://github.com/pyreon/pyreon/commit/83aa9abbc52d423dfc9d45a3b0a4e048b161186d)]:
  - @pyreon/runtime-dom@0.14.0
  - @pyreon/runtime-server@0.14.0
  - @pyreon/vite-plugin@0.14.0
  - @pyreon/core@0.14.0
  - @pyreon/head@0.14.0
  - @pyreon/reactivity@0.14.0
  - @pyreon/router@0.14.0
  - @pyreon/server@0.14.0
  - @pyreon/meta@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`ec30b4e`](https://github.com/pyreon/pyreon/commit/ec30b4e2188fb493fdde77a77f521abe000beae0), [`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/router@0.13.0
  - @pyreon/core@0.13.0
  - @pyreon/meta@0.13.0
  - @pyreon/head@0.13.0
  - @pyreon/reactivity@0.13.0
  - @pyreon/runtime-dom@0.13.0
  - @pyreon/runtime-server@0.13.0
  - @pyreon/server@0.13.0
  - @pyreon/vite-plugin@0.13.0

## 0.12.15

### Patch Changes

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero/isr): bound the in-memory ISR cache with LRU eviction

  `createISRHandler` kept an unbounded `Map<pathname, CacheEntry>` — on
  parametrised routes like `/user/:id` where `:id` is free-form, the
  cache grew without limit over the server's lifetime. Long-running
  deployments accumulated one entry per distinct URL forever.

  Fix: added `ISRConfig.maxEntries` (default: `1000`) with LRU eviction.
  Every cache read `.delete()` + `.set()`s the entry to bump it to newest
  (preserving insertion-order LRU). Writes evict the oldest entries
  until size is under the cap.

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero/link): evict DOM `<link>` nodes when the prefetch cache rolls over

  `doPrefetch` injected `<link rel="prefetch">` and `<link rel="modulepreload">`
  elements into `document.head` with NO cleanup. The in-memory `prefetched`
  Set was capped at 200 with FIFO eviction, but the matching DOM nodes
  stayed forever. Long SPA sessions accumulated thousands of stale
  `<link>` nodes in `<head>`.

  Fix: `prefetched` is now a `Map<href, Element[]>` — when the cache
  evicts the oldest href, its matching `<link>` elements are also
  `.remove()`d from `document.head`.

- [#256](https://github.com/pyreon/pyreon/pull/256) [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero/theme): make `resolvedTheme()` reactive to OS color-scheme changes

  `resolvedTheme()` read `window.matchMedia('(prefers-color-scheme: dark)').matches`
  as a one-shot check — no signal tracked the OS preference. Components
  reading `resolvedTheme()` subscribed only to the `theme` signal (explicit
  user choice). When the user flipped dark mode at the OS level, the
  `<html data-theme>` attribute updated (via the `onChange` handler in
  `initTheme`), but every component using `resolvedTheme()` stayed on
  stale state — inverse theme effectively not reactive.

  Fix: introduced an `_osPrefersDark` signal that `initTheme` seeds from
  `matchMedia.matches` and updates on every `'change'` event. When
  `theme === 'system'`, `resolvedTheme()` reads `_osPrefersDark()` —
  subscribing components to both the user preference AND the OS
  preference. Changing either now re-renders the whole tree.

- Updated dependencies [[`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa)]:
  - @pyreon/router@0.12.15
  - @pyreon/runtime-dom@0.12.15
  - @pyreon/runtime-server@0.12.15
  - @pyreon/core@0.12.15
  - @pyreon/head@0.12.15
  - @pyreon/reactivity@0.12.15
  - @pyreon/server@0.12.15
  - @pyreon/vite-plugin@0.12.15
  - @pyreon/meta@0.12.15

## 0.12.14

### Patch Changes

- [#251](https://github.com/pyreon/pyreon/pull/251) [`290ea64`](https://github.com/pyreon/pyreon/commit/290ea64ee90b5e749008d2b437084fc001ad24f1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Zero meta-framework anti-pattern cleanup + lint rule precision

  `@pyreon/zero`:

  - `link.tsx` `doPrefetch`: added `typeof document === 'undefined'` early-return.
    Prefetch only fires from browser-mounted Link interactions but the explicit
    guard documents the SSR-safety contract.
  - `client.ts` `startClient`: added `typeof document === 'undefined' → throw`
    early-return. Browser entry point hard-fails in SSR with a clearer error
    than `document is not defined`.
  - `script.tsx` `loadScript`: typeof-document early-return at function entry
    (the function is only invoked from `onMount` but the rule can't
    AST-trace the indirect call).
  - Error prefix normalisation: `[zero]` / `[zero:adapter]` / `[zero:image]` /
    etc. → `[Pyreon]` across 9 source files. Test assertions updated.
  - `font.ts`: added `[Pyreon] ` prefix to two `Failed to fetch / download`
    errors.

  `@pyreon/lint`:

  - `no-window-in-ssr` and `no-dom-in-setup`: early-return-guard heuristic
    now recognises `throw` as a function-terminating statement (in addition
    to `return`). Common in entry-point functions like `startClient` that
    hard-fail in SSR rather than silently no-op.
  - `no-dom-in-setup`: added the same early-return-on-typeof-document/window
    guard tracking that `no-window-in-ssr` already had — `if (typeof document
    === 'undefined') return …` at function head implicitly guards the rest
    of the body for both rules now.
  - `BROWSER_GLOBALS`: removed `fetch`. It's a universal global in Node 18+,
    Bun, Deno, browsers, and edge runtimes. Code using `fetch` isn't
    browser-specific. (`XMLHttpRequest` and `WebSocket` remain DOM-only.)

  5 new bisect-verified regression tests for the rule changes.

- Updated dependencies [[`95e7e00`](https://github.com/pyreon/pyreon/commit/95e7e00bd3e3b3926bd8348cf91f88494605ccc6), [`779f61f`](https://github.com/pyreon/pyreon/commit/779f61f99e1f403485871c1848fc82489d20960f)]:
  - @pyreon/router@0.12.14
  - @pyreon/server@0.12.14
  - @pyreon/core@0.12.14
  - @pyreon/head@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/runtime-dom@0.12.14
  - @pyreon/runtime-server@0.12.14
  - @pyreon/vite-plugin@0.12.14
  - @pyreon/meta@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/head@0.12.13
  - @pyreon/reactivity@0.12.13
  - @pyreon/router@0.12.13
  - @pyreon/runtime-dom@0.12.13
  - @pyreon/runtime-server@0.12.13
  - @pyreon/server@0.12.13
  - @pyreon/vite-plugin@0.12.13
  - @pyreon/meta@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/head@0.12.12
  - @pyreon/reactivity@0.12.12
  - @pyreon/router@0.12.12
  - @pyreon/runtime-dom@0.12.12
  - @pyreon/runtime-server@0.12.12
  - @pyreon/server@0.12.12
  - @pyreon/vite-plugin@0.12.12
  - @pyreon/meta@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/head@0.12.11
  - @pyreon/reactivity@0.12.11
  - @pyreon/router@0.12.11
  - @pyreon/runtime-dom@0.12.11
  - @pyreon/runtime-server@0.12.11
  - @pyreon/server@0.12.11
  - @pyreon/vite-plugin@0.12.11
  - @pyreon/meta@0.12.11

## 0.5.0

### Minor Changes

- Bump ecosystem to latest, UI system ^0.3.0, Dependabot, template fixes
  - Bump UI system to ^0.3.0, core ^0.7.12, fundamentals ^0.10.0
  - Add Dependabot for automated dependency updates
  - Fix template for @pyreon/store 0.10.0 API (useAppStore returns { store })
  - Use `latest` in static template to prevent version drift
  - Fix camelCase JSX attributes in templates (onClick, srcSet)

### Patch Changes

- Updated dependencies []:
  - @pyreon/meta@0.5.0

## 0.4.1

### Patch Changes

- Pin GitHub Actions to SHA hashes, add security policy

- Updated dependencies []:
  - @pyreon/meta@0.4.1

## 0.4.0

### Minor Changes

- Bump to Pyreon 0.7.5 core + 0.9.0 fundamentals, add state-tree, strict types
  - Bump core @pyreon/\* to ^0.7.5, fundamentals to ^0.9.0, UI system ^0.2.0
  - Use @pyreon/typescript preset for strict type checking
  - Add @pyreon/state-tree to meta re-exports
  - Fix all noUncheckedIndexedAccess and exactOptionalPropertyTypes errors
  - Add VNodeChild return types to JSX components
  - Fix integration tests with pyreon() compiler plugin
  - Bump TypeScript to 6.0.2, vitest to 4.1.1
  - Add explicit jsxImportSource + customConditions to root tsconfig (bun compat)

### Patch Changes

- Updated dependencies []:
  - @pyreon/meta@0.4.0

## 0.3.0

### Minor Changes

- Bump Pyreon ecosystem to 0.7.0 core, add charts/hotkeys/storage/flow/code
  - Bump all core @pyreon/\* deps to ^0.7.0
  - Bump fundamentals to ^0.6.0, UI system to ^0.2.0
  - Add @pyreon/charts, @pyreon/hotkeys, @pyreon/storage to meta re-exports
  - Add @pyreon/flow and @pyreon/code to meta re-exports
  - Add package strategy choice in create-zero (meta barrel vs individual packages)
  - Add charts, hotkeys, storage, flow, code as create-zero feature options
  - Use pinned version ranges instead of 'latest' in scaffolded projects
  - Fix signal setter API for Pyreon 0.7.0 (count.set/count.update)
  - Document provide() helper and onCleanup() in anti-patterns
  - Add Pyreon MCP server config (.mcp.json)

### Patch Changes

- Updated dependencies []:
  - @pyreon/meta@0.3.0

## 0.2.0

### Minor Changes

- ## @pyreon/zero

  ### New Features
  - **API routes** — file-based `.ts` handlers in `src/routes/api/` with HTTP method exports (GET, POST, PUT, DELETE)
  - **Server actions** — `defineAction()` with automatic client/server boundary detection (direct execution on server, fetch on client)
  - **Per-route middleware** — route files export `middleware` dispatched via `virtual:zero/route-middleware`
  - **Per-route renderMode** — `renderMode` export wired into route `meta.renderMode`
  - **CORS middleware** — configurable origins (string/array/function), credentials, preflight
  - **Rate limiting** — in-memory per-client limiting with `X-RateLimit-*` headers
  - **Compression** — gzip/deflate via native `CompressionStream`
  - **Testing utilities** — `createTestContext`, `testMiddleware`, `createTestApiServer`, `createMockHandler`
  - **Dev error overlay** — styled HTML overlay with source-mapped stack traces for SSR errors
  - **Dev route table** — `zero dev` prints page + API routes on startup

  ### Improvements
  - Bumped all @pyreon/\* core deps to ^0.5.4
  - Added `./actions`, `./api-routes`, `./cors`, `./rate-limit`, `./compression`, `./testing` subpath exports
  - Fixed static adapter build skip for SSG mode
  - 238 unit tests + 11 integration tests (boot real Vite dev server)

  ## @pyreon/zero-cli

  ### New Commands
  - `zero doctor` — detect React patterns (proxies @pyreon/cli)
  - `zero context` — generate AI project context
  - `zero create <name>` — scaffold a new project

  ### Improvements
  - Dev server prints route table on startup (page routes + API routes)

  ## @pyreon/create-zero

  ### New Features
  - **Interactive scaffolding** with @clack/prompts — pick rendering mode, features, AI toolchain
  - Generates customized package.json, vite.config.ts, entry files based on selections
  - AI toolchain opt-in: .mcp.json, CLAUDE.md, doctor scripts

  ## @pyreon/meta

  ### New Packages
  - `@pyreon/machine` — reactive state machines (`createMachine`)
  - `@pyreon/permissions` — reactive permissions (`createPermissions`, `usePermissions`)

  ### Updates
  - All fundamentals: query ^0.5.0, virtual ^0.5.0
  - All UI system: ^0.1.1 (styler, hooks, elements, coolgrid, kinetic, etc.)
  - 75 export verification tests

### Patch Changes

- Updated dependencies []:
  - @pyreon/meta@0.2.0

## 0.2.0

## 0.1.0

### Minor Changes

- Initial public release of Pyreon Zero meta-framework with SSR/SSG/ISR/SPA modes, file-system routing, optimized components (Image, Link, Script), theme system, font optimization, SEO utilities, cache middleware, and Node/Bun/static deployment adapters.
