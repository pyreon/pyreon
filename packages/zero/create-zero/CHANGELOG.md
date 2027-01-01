# create-zero

## 0.64.0

No changes in this release.

## 0.63.0

### Patch Changes

- [#5901](https://github.com/pyreon/pyreon/pull/5901) [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. Until now it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. An address that only such a layout had goes to another route now that matches it, for example `[page].tsx`, or the `index.tsx` of another route group. In development the console names the missing file once.

  The not-found page of a folder that has only a `_layout.tsx` and a `_404.tsx` stands in that layout now, as in any other folder.

  A route table you write by hand works as before: a record with a `component` and `children` is a page at its own address. New is `layout: true` on a record, which says that the component is only the frame of its children.

  `createServer({ notFoundComponent })`, for an app without a `_404.tsx`, asks the router which addresses are pages. It answered 404 for a page below a layout, such as `docs/start.tsx`, and at an address without its optional parameter.

  The dashboard template of `create-zero` sends `/app` to its overview.

  Upgrade: manual — a folder with a layout needs an `index.tsx` for its own address; an empty one is enough. In a route table by hand nothing changes.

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

## 0.62.0

### Minor Changes

- [#5767](https://github.com/pyreon/pyreon/pull/5767) [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `--preset` sets the rendering mode and the deployment target that belong to it, as its documentation says. `npm create @pyreon/zero@latest my-app -- --preset minimal --yes` makes a client-only app for a static host now; before, only the features came from the preset, and the app was rendered on a server and set up for Vercel. The presets `standard`, `dashboard` and `full` give the same project as before.

  `--mode` and `--adapter` win over the preset, and a template with a fixed mode (`blog`, `dashboard`) keeps its own mode and target.

  Upgrade: manual — for the project that `--preset minimal` made before, add `--mode ssr-stream --adapter vercel`.

- [#5787](https://github.com/pyreon/pyreon/pull/5787) [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On your machine, server code reads the app's `.env` files from `process.env`: loaders, API routes, actions, middleware and prerendered pages, with `zero dev`, `zero build` and `zero preview`, and with `vite` itself. The files are Vite's (`.env`, `.env.local`, `.env.[mode]`, `.env.[mode].local`, in `envDir`), a variable of your shell wins, and the dev server has a changed value after the restart it does by itself. A deployed server has what its host sets, a test has what it sets, and no value without a public prefix gets into the files of a build.

  `publicEnv()` reads the files in Vite's `envDir`. The server's part of a build uses the `mode`, `envDir` and `envPrefix` of the app, so `publicEnv()` and `import.meta.env` have the same values in the page as in the browser.

  A new project with the Supabase or email integration has no `loadEnv` block in its `vite.config.ts`.

  Upgrade: manual — look at what `.env`, `.env.local` and `.env.production` set, because a prerendered page of `zero build` has these values now. If your `vite.config.ts` has the block `Object.assign(process.env, loadEnv(…))`, remove it with its import: with the block, a changed value needs a new start of the dev server.

### Patch Changes

- [#5767](https://github.com/pyreon/pyreon/pull/5767) [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The "GitHub" button on the start page of a new project opens `github.com/pyreon/pyreon`. It opened an archived repository.

  Upgrade: manual — in a project you made before, change the link in `src/routes/index.tsx`.

- [#5767](https://github.com/pyreon/pyreon/pull/5767) [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The question about typed routes and `--help` of `@pyreon/create-zero` name the prop of `<Link>` as it is, `to`.

  Upgrade: none

## 0.61.1

No changes in this release.

## 0.61.0

### Patch Changes

- [#5631](https://github.com/pyreon/pyreon/pull/5631) [`acfb68e`](https://github.com/pyreon/pyreon/commit/acfb68e450a0b40eb4788c6c6bc311d953fdc0a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Repairs to the types an app gets for its content, once its `tsconfig.json` includes `.pyreon/**/*`:

  - The types that `dev` and `build` write into `.pyreon/` declare `virtual:zero-content/collections` and `virtual:zero-content/components`. Only the blog starter declared them before, so with TypeScript 6 any other app got TS2882 for `import 'virtual:zero-content/collections'`.
  - `defineConfig` keeps the types of its collections. The `data` of an entry from `getCollection`, `getEntry` or `getEntries` has the type of the collection's schema; it was `unknown`. A cast that contradicts the schema is a type error now. A config that you annotate as `ContentConfig` yourself keeps `unknown`: remove the annotation.
  - The blog starter includes `.pyreon/**/*`. In an existing blog, add it to `include` in `tsconfig.json`.
  - `dev` and `build` no longer write `.pyreon/tsconfig.json`. A project that extended it did not get the content types: TypeScript replaces an inherited `include` and does not add to it.

  Upgrade: manual — if your `tsconfig.json` extends `./.pyreon/tsconfig.json`, remove the `extends` entry and add `.pyreon/**/*` to `include`. A cast of an entry's `data` that contradicts the collection's schema is a type error now.

- [#5615](https://github.com/pyreon/pyreon/pull/5615) [`d77aec0`](https://github.com/pyreon/pyreon/commit/d77aec0cd73a22b414e7ed58509e3ce9e221dfc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A table in Markdown stands in a `<div class="table-scroll">`. Give that box `overflow-x: auto`, and a wide table scrolls in it instead of widening the page, while the `<table>` keeps its columns and its role for screen readers. The blog template has the rule.

  Upgrade: manual — if your stylesheet gives `table` itself `display: block` and `overflow-x: auto`, move the two to that box.

## 0.60.1

### Patch Changes

- [#5613](https://github.com/pyreon/pyreon/pull/5613) [`d0a3a74`](https://github.com/pyreon/pyreon/commit/d0a3a74491aefd60d676e55e9683c81fc280cbfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lists in Markdown have the markup of CommonMark. In a list without blank lines the text of an item stands directly in its `<li>`; only a list with blank lines has a `<p>` in its items. If your stylesheet sets the space between items through `li > p`, set it on `li` too.

  A checklist (`- [x]`) has GitHub's class names, `contains-task-list` on the list and `task-list-item` on the item, and the text of an item is the `<label>` of its checkbox. The blog template shows the box where the bullet would be.

  A callout or `:::details` inside another one keeps its text, and so do formatted words in a `[label]`. The excerpt of a page is its first paragraph outside a callout; a page with no other paragraph takes the first one in a callout.

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **A new `dashboard` project works without any account.** `--template dashboard --yes` creates the version with in-memory users and data, and you can sign in with the demo account right away. Supabase and Resend are no longer default answers. To get them, choose them: `--integrations supabase,email`, or the question about integrations.

  With an integration whose keys are not set yet:

  - **Supabase**: nobody can sign in, and the sign-in page says which keys go into which file. A deployed app tells visitors only that signing in is not available, and writes the details to the server's log.
  - **Email**: `sendEmail()` returns an `error` that names the missing key.
  - The next steps after `create` include the one that fills in the keys.

  Existing projects keep their files.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept in Zero: the colour mode, rate limits, image paths

  - The colour mode is called that everywhere: `colorMode`, `setColorMode`, `toggleColorMode`, `resolvedColorMode`, `initColorMode`, `ColorModeToggle`, `colorModeScript` and `setSSRColorModeDefault`, from `@pyreon/zero/color-mode` (it was `@pyreon/zero/theme`), and `zero({ colorMode: true })`. The stored key and the `data-theme` attribute are the same, so a visitor keeps the choice and your CSS keeps working.
  - `rateLimitMiddleware({ windowMs, key })`: the window is in **milliseconds** (it was `window`, in seconds), and `keyFn` is `key`. The middleware throws when it is created with one of the former names, or with a `max` or `windowMs` that is not a number in range, and warns in development about a `windowMs` below 1000.
  - `ogImagePath(name, { locale, outDir, format })` and `loadSearchIndex(url, { fetch })` take one options object, and `fetchFn` of `useSearch` is `fetch`.

  The codemod multiplies a number that is written in `window`. A window from a variable, and every place that reads or sets one, stays as it is and is listed with the factor.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

  Upgrade: codemod one-name-per-concept

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A project made with `--compat react`, `preact`, `vue` or `solid` has the types of that framework. `import { useState } from 'react'` worked in the browser, but the editor and `typecheck` said "Cannot find module 'react'", and a `<button>` refused the props that `ButtonHTMLAttributes` describes.

  An existing compat project needs two changes by hand, here for React. In `tsconfig.json`, name the layer as the source of the JSX types:

  ```json
  "jsxImportSource": "@pyreon/react-compat"
  ```

  And add `src/compat.d.ts`, which declares the imports that the Vite plugin redirects:

  ```ts
  declare module 'react' {
    export * from '@pyreon/react-compat'
  }

  declare module 'react-dom' {
    export * from '@pyreon/react-compat/dom'
  }

  declare module 'react-dom/client' {
    export * from '@pyreon/react-compat/dom'
  }

  // Libraries name these in their types; your own code does not need them.
  declare module 'react/jsx-runtime' {
    export * from '@pyreon/react-compat/jsx-runtime'
  }

  declare module 'react/jsx-dev-runtime' {
    export * from '@pyreon/react-compat/jsx-runtime'
  }
  ```

  The TypeScript page of the docs lists the imports of the other layers.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README of a new project links to the package catalog and to the section about navigation guards. A test holds every link to the docs in the templates to a page and a section that exist.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **The `email` and `supabase` integrations mark their server files.** A new project gets `src/lib/email.server.ts` and `src/lib/supabase.server.ts`, so that `pyreon-lint` and `pyreon doctor` know that they run only on the server. They reported `pyreon/no-secret-in-shared-module` for `src/lib/email.ts` and `src/lib/supabase.ts`.

  In an existing project, rename the two files the same way and change their imports: `./supabase` in `src/lib/auth.ts` and `src/lib/db.ts`, and `../../../lib/email` in `src/routes/api/email/welcome.ts`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The dashboard starter installs `pdfmake`, so "Export to PDF" on an invoice gives a file. `@pyreon/document` declares pdfmake as an optional peer, which no install adds. In a project made before this, run `npm install pdfmake` (or the same with your package manager).

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server-rendered page now carries its query data to the browser. When a component reads a query while the page renders (Zero, `createHandler`, `renderPage`; string and streamed), the browser's `QueryClient` starts with that data. `staleTime` counts from when the server fetched it, so with a `staleTime` set, fresh data is not fetched a second time; with the default of `0` it is shown at once and then refetched. There is nothing to wire up.

  - Only what the page shows is sent: a succeeded query of a request-scoped client whose hook is called, and its data read, by components that also run in the browser (not in a `hydrate: 'never'` island, in the route of a page that loads only islands, or in a `renderToString` of your own such as an e-mail), on a page that answered 200 with no error or timed-out fallback. Never an error, a query of a `shareAcrossRequests` or plain TanStack client, or a key or data JSON would change.
  - `transfer: true` on a query also sends it when only a loader fetched it; `transfer: false` keeps it on the server. Hooks, the client's fetch methods, `defaultOptions.queries` and `setQueryDefaults` take it.
  - `transferKey` on `QueryClient` tells an app's clients apart, and `transferKey: false` sends and receives nothing.

  **To change in your app:** delete a hand-written `dehydrate` script and `hydrate` call if you use Zero or `createHandler`. If a loader returns a query's data (`loader: () => client.ensureQueryData(q)`), await it and return nothing (`loader: async () => { await client.query({ ...q, staleTime: 'static' }) }`), or the page carries the data twice; dev mode warns. Query keys travel with the data: put no token or cookie value in one.

  The server sends what the `queryFn` returned, not what `select` keeps. If a `queryFn` can read more on the server than the visitor may see, check access inside it or set `transfer: false`.

  `renderToStream`: the `interleave` hook gets `last` (`true` for the final call), and a page with a `<Suspense>` boundary that timed out counts as a page that showed a fallback, so ISR does not store it.

  A `renderToString` or `renderToStream` started inside a request's render or loader now has a context stack of its own, with everything provided so far. Two of them at once keep their own providers, and one in a loader no longer moves the page's `createUniqueId()` numbers, which did not match the browser's then. An effect or a signal listener runs with the context of the render that created it, and a module-level `computed` over a context has a value of its own in a render that starts while another one of the request is open.

  `defineStore` / `defineSchemaStore`: in untyped code, an `ssr` that is falsy but not `false` (`null`, `0`) now keeps the store on the server too.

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

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New projects get updated Supabase and email integrations. **Upgrading the packages does not change a project you already have**: its files are yours. If you created it with `--integrations supabase` or `email`, follow the steps below.

  **What is new**

  - **Supabase**: a client belongs to one visitor. `src/lib/supabase.ts` exports `supabaseFor(request)`, which builds a client that queries as the visitor who sent the request, and `supabaseAuth()`, which builds one for a single auth call. `src/lib/db.ts` documents the row-level security its tables need, with starting policies.
  - **Signing out** ends the visitor's session at Supabase. It no longer needs `SUPABASE_SERVICE_ROLE_KEY`.
  - **Dashboard**: the pages load their rows on the server, in `.server.ts` loaders, and the `/app` layout's `middleware` checks the session before every page and its data.
  - **Email**: the welcome route exists only in development; a production build answers 404. Links in emails use the new `APP_URL` setting.
  - **Development**: with an integration, `vite.config.ts` gives server code the values in `.env.local`.
  - `.gitignore` covers every `.env` file and `.dev.vars`; `.env.example` stays tracked.
  - `--help`, usage errors and the comments in generated files show the scoped commands: `bun create @pyreon/zero` and `bun create @pyreon/multiplatform`.

  **Update an existing project**

  **Upgrade the `@pyreon/*` packages of your app to this release first.** Then create a fresh project next to yours, with the template and integrations you used, and copy files from it. In a monorepo project the paths are under `apps/web/`.

  ```bash
  npm create @pyreon/zero@latest reference -- --template dashboard --integrations supabase,email --yes
  ```

  With the Supabase integration:

  1. Copy `src/lib/supabase.ts` and `src/lib/visitor-token.ts`. The shared `supabase` export is gone.
  2. Change your own server code that imported it. `request` is the request being answered: `ctx.request` in a loader or an API route.

     | Before                                | After                                   |
     | ------------------------------------- | --------------------------------------- |
     | `supabase.from('invoices')`           | `supabaseFor(request).from('invoices')` |
     | `supabase.auth.signInWithPassword(…)` | `supabaseAuth().signInWithPassword(…)`  |

  3. On the `dashboard` template, also copy the files below. If you edited one, carry your edits over.
     - `src/lib/auth.ts`, `src/lib/db.ts`, `src/lib/models.ts`
     - `src/routes/app/_layout.tsx`
     - `src/routes/app/dashboard.tsx`, `users.tsx`, `invoices/index.tsx`, `invoices/[id].tsx`, and the `.server.ts` file next to each
     - If you created the project before 0.54.0: `src/lib/session-cookie.ts`, `credentials.ts` and `post-credentials.ts`, `src/routes/api/*.ts`, `src/routes/login.tsx` and `signup.tsx`
  4. For a page of your own that reads from `lib/db.ts`, move the call into a `.server.ts` loader next to the page and read it with `useLoaderData()`, as `users.tsx` does.
  5. Set up row-level security on `users` and `invoices`, in this order.

     First, give each invoice an owner. `on delete cascade` removes a visitor's invoices together with their account. Without it, an account that has invoices cannot be deleted.

     ```sql
     alter table public.invoices
       add column owner_id uuid default auth.uid()
         references auth.users (id) on delete cascade;
     -- set owner_id on the rows you already have, then:
     alter table public.invoices alter column owner_id set not null;
     ```

     Next, list the policies you already have, and drop the ones on these two tables that allow more than you want. Postgres allows a row if any one policy allows it, so a new policy does not narrow an old one.

     ```sql
     select tablename, policyname, roles, cmd, qual, with_check
     from pg_policies where schemaname = 'public';
     ```

     `qual` is the rule for reading and changing rows, `with_check` the rule for new values.

     Then run the statements from the comment in `src/lib/db.ts`, from the first `alter table … enable row level security` to the end. Skip the `create table` statements above them, because your tables exist.

     Visitors now see their own profile and their own invoices. `users.id` must be the visitor's id in `auth.users`. Write wider policies for anyone who should see more. Server code that uses the service role key must set `owner_id` itself when it inserts an invoice.

  With the email integration:

  1. Copy `src/lib/email.ts` and `src/routes/api/email/welcome.ts`.
  2. Set `APP_URL` in production to the public address of the app.
  3. If your production app called `/api/email/welcome`, call `sendEmail()` from your server code instead.

  With either integration, copy the `loadEnv` import and the block below the imports from `vite.config.ts`. The dev server then gives server code the values in `.env.local`. Only the dev server loads that file.

  In every project, add these lines to `.gitignore`. If a file with keys is already in git, run `git rm --cached` on it and replace the keys it holds.

  ```text
  .env*
  !.env.example
  .dev.vars
  ```

- [#5563](https://github.com/pyreon/pyreon/pull/5563) [`215ab37`](https://github.com/pyreon/pyreon/commit/215ab3797fc3c0abbd454e6b1916b3eb548a9108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New projects start without faults on their pages.

  - The `+ New Post` link is there only with the feature that brings its page. Before, the default app project linked to a 404.
  - The posts feature is added to the app template only. Blog and dashboard projects got a form that led to a page they do not have.
  - The header of the app template wraps on a phone instead of making every page scroll sideways.
  - Every text colour has a contrast of at least 4.5:1 on every background, in light and dark mode. Links use the new `--c-accent-text`. Links inside a sentence of the dashboard template are underlined.

## 0.59.0

No changes in this release.

## 0.58.0

### Minor Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `--compat react|preact|vue|solid` projects get AI guidance that matches compat mode: a section saying the framework's hooks (or Vue/Solid API) work through `@pyreon/<x>-compat`, that `className` is renamed (React and Preact), how Pyreon primitives behave in compat JSX, and that Pyreon-style components need `nativeCompat()`. They no longer get "React hooks do not exist", "use `class`, not `className`" or the hot-reload promise. The text comes from the one shared source the other instruction files use.
  - The `monorepo` template writes `AGENTS.md`, `CLAUDE.md`, the editor rules and `.mcp.json` at the repository root, where assistants look, instead of `apps/web/`, with a section naming `apps/web` and the shared packages. The root `package.json` installs `@pyreon/mcp` (so `bunx @pyreon/mcp` runs the project's own server from the root) and gains a `doctor` script, since the guidance names it.

### Patch Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hot reload keeps the value of top-level signals in your app's `.ts` / `.mts` / `.js` / `.mjs` modules too, not only in the files the plugin compiles. `export const count = signal(0)` in `src/stores/app.ts` used to reset on every edit of that file. In dev, such a module's top-level `signal(…)` declarations are rewritten like a component's, read from the AST: a type annotation (`const user: Signal<User | null> = signal(null)`), type arguments and several declarators per statement are kept, in `.ts` stores and now in components too (a typed binding in a `.tsx` reset before). A signal inside an object (`{ items: signal([]) }`) still resets: declare it at the top level. The module self-accepts (so its values are saved) and then invalidates, so every module that imports it re-executes against the new module and sees one signal. Only modules inside the Vite root that import `signal` from a Pyreon package and declare one at the top level are touched; dependencies, tests, config and declaration files, compat projects and production builds are not, and a file without `signal` costs one `includes` check. The guidance `create-zero` and `create-multiplatform` scaffold says so.

## 0.57.0

### Minor Changes

- [#5088](https://github.com/pyreon/pyreon/pull/5088) [`42d60d4`](https://github.com/pyreon/pyreon/commit/42d60d48fe198acb22e3575c7c779b4faf8c24ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a project's AI assistant is told about Pyreon is now correct, complete and written once.

  - `@pyreon/mcp`: every tool has a title, a description written for an assistant choosing which tool to call, a description on each input, and read-only annotations (`readOnlyHint`, `openWorldHint: false`). `get_api` now finds a symbol documented under a combined entry (`get_api({ package: 'router', symbol: 'notFound' })` used to answer "not found"), ignores letter case and the `@pyreon/` scope, and suggests same-package matches first. Before, all 24 tools reached the client as bare names. The server now also sends `instructions` at connect time: the core rules (components run once, no early returns, never destructure props, `sig.set(v)`, `<For by>`) and which tool to call first.
  - `@pyreon/create-zero` and `@pyreon/create-multiplatform` render the rules in `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot files from one shared source, so the two scaffolders no longer drift. The rules were corrected: the text no longer forbids "children as a function" beside a `<For>` render callback, no longer claims that signals survive a hot reload (top-level signals — and Plain Mode `state` — in the files Pyreon compiles do: `.tsx`, `.jsx`, `.pyreon`, and `.ts`/`.js` files importing `@pyreon/core/plain`; signals in other `.ts` modules and component state reset), and now covers early returns, captured signal reads, `when={() => …}`, `provide()` for context, the `useLoaderData()` accessor, `notFound()`, the `@pyreon/server/client` island import, Plain Mode and the MCP tools. Every example passes the `validate` detectors. A rule that imports from a package the project does not install is left out.
  - `.mcp.json` starts the project's own `@pyreon/mcp` with the package manager the scaffolder ran through (`bunx`, `npx`, `pnpm exec`, `yarn --silent run` on yarn 1, `yarn run` on yarn 2+) instead of `bunx` for everyone. Yarn 1 without `--silent` printed its banner into the server's stdout, which is the JSON-RPC channel. An unknown package manager (Deno, a direct run) now gets `npx`, which ships with Node, and its next steps say `npm`; `create-multiplatform` now installs `@pyreon/mcp` as a devDependency for it.
  - `create-zero`: `AGENTS.md` is generated by default (`--yes` and the prompt's preselection are now `mcp,claude,agents`), because Codex, Cursor, Copilot, Gemini and Aider read it; with both selected, `CLAUDE.md` is a one-line `@AGENTS.md` import instead of a second copy.
  - `create-zero` templates: the posts detail loader throws `notFound()` (with a new `_404.tsx` page) instead of `new Error`, types its data with `LoaderData<typeof loader>`; the blog and dashboard templates get a `_404.tsx` too; the Copilot file's hand-written quick-reference table is gone (it named packages the project might not install); the feature form spreads `register()` without `as any`, and the pasted theme scripts in `index.html` (which in the blog and dashboard read a key the ThemeToggle never writes) are replaced by `zero({ theme: true })`.

### Patch Changes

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

## 0.56.0

### Patch Changes

- [#5039](https://github.com/pyreon/pyreon/pull/5039) [`d145d36`](https://github.com/pyreon/pyreon/commit/d145d36d02aae7c45980d19eafa540833bc3d888) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Development-only: the repository now builds and tests with bun 1.4.5, and the bun type packages (`@types/bun`, `bun-types`) move to 1.4.5 with it. Nothing these packages ship changes. A new monorepo scaffolded by `@pyreon/create-zero` declares `@types/bun` `^1.4.5` in its `types` and `ui` packages.

- [#5032](https://github.com/pyreon/pyreon/pull/5032) [`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency floors raised to the current patch/minor releases so fresh installs pick up upstream fixes: `@codemirror/commands` ^6.11.2, `@codemirror/merge` ^6.13.0, `@codemirror/search` ^6.7.3, `@codemirror/view` ^6.44.2 (code); `@tanstack/query-*` ^5.108.6 (query, http); `@tanstack/store` ^0.11.3 (table); `@tanstack/virtual-core` ^3.19.17 (virtual); `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit` ^3.35.2 (rich-text); `@capsizecss/metrics` ^4.5.0 (zero); `hast-util-to-html` ^9.0.7 and `shiki` ^4.6.1 (zero-content). `create-zero` scaffolds `@tanstack/query-core` ^5.108.6 and `@tanstack/virtual-core` ^3.19.17 to match. No API changes.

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

- [#4933](https://github.com/pyreon/pyreon/pull/4933) [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite` is now a peer dependency of `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` (`^8.3.8`), no longer a regular dependency. Before, an app whose own `vite` resolved differently from Zero's got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter` ([#4926](https://github.com/pyreon/pyreon/issues/4926)).

  **Breaking for apps that did not declare `vite` themselves** and relied on Zero installing it: add it to the app's `devDependencies` (`bun add -D vite`). Apps made with `create-zero` already declare it there. `devDependencies` is enough: nothing `@pyreon/zero` or `@pyreon/zero-content` loads at runtime imports Vite (the public-env loader in `@pyreon/zero/server` now imports it lazily, inside the build-time `config` hook), so a deployed server installed with `--production`, as the scaffolded Dockerfiles do, starts without it.

  Upgrade: manual — add `vite` `^8.3.8` to the app's devDependencies if the app does not declare it yet.

  When the client build ran on a different Vite copy than the one `@pyreon/zero` resolves, the SSR/SSG sub-build now forwards your plugins with fresh copies of their object-form hooks (`transform: { filter, handler }`), so it no longer crashes with two Vite copies installed. With one Vite (the normal case) your plugins are forwarded as the same objects, as before.

  New `create-zero` and `create-multiplatform` apps install `vite` `^8.3.8` (was `^8.3.7`, which admitted a Vite below Zero's floor).

## 0.55.0

### Patch Changes

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4785](https://github.com/pyreon/pyreon/pull/4785) [`7748862`](https://github.com/pyreon/pyreon/commit/774886227c3803f3c1c5e91b277b431b45010051) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The scaffolded Node adapter's Dockerfile now pins the `node:26-alpine` base image to the Node 26.13.1 (Alpine 3.24) digest.

- [#4789](https://github.com/pyreon/pyreon/pull/4789) [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh. `@pyreon/compiler` depends on `@jridgewell/sourcemap-codec` ^1.6.0, `@pyreon/table` and `@pyreon/feature` on `@tanstack/table-core` ^9.3.1, and `@pyreon/mcp` on `zod` ^4.6.7.

  New `create-zero` apps install `@tanstack/query-core` ^5.107.1, `@tanstack/virtual-core` ^3.19.11, `zod` ^4.6.7, `vite` ^8.3.7, `oxlint` ^1.93.0 and `oxfmt` ^0.78.0. The `@tanstack/table*` range it would write moved from the v8 line to ^9.3.1, which is the major `@pyreon/table` is built on. New `create-multiplatform` apps install `oxlint` ^1.93.0, `oxfmt` ^0.78.0, `typescript` ^6.0.3 and `vite` ^8.3.7.

- [#4817](https://github.com/pyreon/pyreon/pull/4817) [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Follow `@pyreon/router`'s `useLoaderData()` accessor ([#4814](https://github.com/pyreon/pyreon/issues/4814)). `diagnose` explains the symptoms of code written for the old value-returning API: a destructure, `data.title` on the accessor, and a value read once in the body that goes stale. The `create-zero` templates and the zero docs read loader data as `data().field`.

  Native (PMTC): a bare signal, computed or `useLoaderData()` accessor passed to a component prop typed `() => T` is now wrapped in a closure (`C(d: { data })`), where it used to emit a Swift/Kotlin type error. `data.field` on the loader accessor and `useLoaderData<T>()()` (the accessor called where it is made) warn with the fix: bind it once and read `data().field`.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The synthetic SSG/SSR entry a build writes is now in Vite's `cacheDir`, not the app root, under a per-build name (`__pyreon-zero-ssg-entry-<pid>-<random>.js`); its bare imports still resolve as if from the root. The root can be read-only (an app shipped inside an installed package under Yarn PnP or a Nix store) and is the user's working tree. With one fixed name, two builds of the same root at once also shared the file, and the first to finish deleted it under the other (`Cannot resolve entry module …/__pyreon-zero-ssg-entry.js`). Scaffolded `.gitignore` files ignore `__pyreon-zero-ssg-entry*.js` / `__pyreon-zero-ssr-entry*.js`, which covers both forms.

## 0.54.0

### Minor Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `blog` template now runs on `@pyreon/zero-content/blog`, the same module as pyreon.dev/blog. Posts are markdown files in `src/content/blog/`, and the project gets a paginated index, tag pages, previous/next and related posts, reading time, scheduled posts by `date`, Open Graph / Twitter / JSON-LD tags, and an RSS feed at `/blog/rss.xml` emitted by the content plugin (it replaces the hand-written `/api/rss` route and the TSX posts).

### Patch Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - create-zero, create-multiplatform, `pyreon-native`, lathe, loom and atlas now print in the shared Pyreon terminal theme (the one `pyreon doctor`, `pyreon-lint` and `zero build` use): a header line naming what ran, findings as symbol · rule · message with a `↳ file:line:col` line, and a last line that is the verdict with counts and elapsed time. Colour is truecolor on dark or light terminals (`PYREON_CLI_THEME`, `COLORFGBG`), 16 colours otherwise, plain under `NO_COLOR`, `TERM=dumb` or a pipe, and symbols fall back to ASCII when the locale is not UTF-8. Every `--json`, lathe `diff --format github|markdown|json` and LSP payload is unchanged byte for byte.

  - create-zero honours `FORCE_COLOR` and `TERM=dumb` (it ignored both), ends with `✓ created <name> · N files · <ms>`, and no longer erases earlier answers on a terminal that reports 0 columns.
  - loom: warnings use `!`, findings point at the importing files or the declaring `package.json`, and the verdict is the last stdout line; the CLI no longer calls `process.exit()`, which cut piped output off mid-line.
  - lathe: messages wrap instead of being truncated at 120 characters; `--color` / `--no-color` still force colour on and off.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

- [#4500](https://github.com/pyreon/pyreon/pull/4500) [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffold fixes, found by testing the fixtures against fresh scaffolder output:

  - A `--compat react|vue|solid|preact` app no longer crashes on `/counter`. The app template's counter is written in Plain Mode, which only the Pyreon compiler understands, and a compat project hands its JSX to the compat runtime, so the page threw "state() from '@pyreon/core/plain' reached the runtime". Compat projects now get a signals version of the counter.
  - The dashboard template's `/app/*` auth gate is a route loader again: a signed-out visitor gets a server redirect to `/login` with no authenticated markup, and a session that ends mid-visit is caught on the next client navigation. It used to check on mount, after first paint, and never re-checked while the layout stayed mounted.
  - An SSG scaffold's `sitemap.xml` lists the pages `getStaticPaths` enumerates (every blog post). The generated config now sets `sitemap.useSsgPaths`; without it only file-system routes appeared.
  - The generated `vite.config.ts` imports `@pyreon/zero/server` once (`import zero, { vercelAdapter } from …`); two imports from the same module failed `import/no-duplicates`.
  - New projects declare `@types/bun` at `^1.4.4`.
  - The app template's post route and the dashboard's invoice route typecheck under `noUncheckedIndexedAccess` (a route param is `string | undefined` there).

- [#4001](https://github.com/pyreon/pyreon/pull/4001) [`1ba51e2`](https://github.com/pyreon/pyreon/commit/1ba51e28cfce2b35e57232a8405dc8541bfc1723) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded Dockerfiles use the current base images: `node:26-alpine` (Node 26 becomes the active LTS line on 2026-10-28) for the node adapter, and the latest `oven/bun:1` digest for the bun adapter. Both stay pinned by sha256 digest.

- [#4138](https://github.com/pyreon/pyreon/pull/4138) [`5ac3683`](https://github.com/pyreon/pyreon/commit/5ac3683659150fbe2f6c232f9e2303dda1a5ac62) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `node` and `bun` adapter Dockerfiles now build and run.

  The `node` Dockerfile ran `corepack prepare bun@latest` on `node:26-alpine`. Node 25+ no longer ships corepack and corepack never supported Bun, so `docker build` failed at the install step. It now builds in the official `oven/bun` image and runs on `node:26-alpine`.

  Both images also copy production `node_modules` next to `dist/`. The server bundle imports the app's packages (`@pyreon/*` and the rest) at runtime: the node image crashed with `ERR_MODULE_NOT_FOUND`, and the bun image only started because Bun auto-installed the missing packages from npm on the first request, unpinned and only with network access.

- [#4684](https://github.com/pyreon/pyreon/pull/4684) [`448c2d0`](https://github.com/pyreon/pyreon/commit/448c2d0e7eb0a34986ea3d97f117d923316abd1f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded projects now get a `.gitignore` when created from the published package (npm never packs a file named `.gitignore`, so the template's was missing from the tarball), and it now also ignores the files Pyreon tooling writes into the app root: `.pyreon-lpih.json` and the temporary `__pyreon-zero-ssg-entry.js` / `__pyreon-zero-ssr-entry.js`.

- [#4159](https://github.com/pyreon/pyreon/pull/4159) [`11d628e`](https://github.com/pyreon/pyreon/commit/11d628ed61551323d638acd0f80a5bb87af26cf4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Starter-app fixes in `create-pyreon-app`:

  - The code samples on the app starter's home, counter, posts and dashboard pages kept their line breaks only in source. JSX drops a line break between children (in every JSX implementation, `<pre>` included), so they rendered as `state(0)const doubled = …`. Each line now ends with an explicit `{"\n"}`.
  - The next-steps note uses the package manager the scaffolder was invoked with (`npm_config_user_agent`): `npm install` / `npm run dev` after `npm create`, `pnpm dev` after `pnpm create`, and so on. The monorepo template keeps bun, because its root scripts call `bun run --filter`.
  - The lint prompt said "59 Pyreon-specific rules"; the registry has 133. The prompt is now a `lint-rule-count` claim surface of the doc-claims gate (`@pyreon/cli`), so CI fails when it drifts again.
  - The starter footer reads "signal-based, fine-grained" instead of "blazing fast".
  - `pyreon/no-secret-in-shared-module` treats `npm_config_user_agent` as environment plumbing, not a secret. Package managers set it to name themselves.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The starter templates render lists with `<For each by>` instead of `.map()` in JSX, so a fresh app passes its own `pyreon doctor` react-patterns gate (`array-map-jsx`) now that the gate no longer skips files whose only habit is `.map()`.

- [#4076](https://github.com/pyreon/pyreon/pull/4076) [`d9a8c55`](https://github.com/pyreon/pyreon/commit/d9a8c55bf8a47e4ebfc5dc47cc9c47ab4fbd60ec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The node adapter's scaffolded Dockerfile pins the refreshed `node:26-alpine` image digest.

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#4530](https://github.com/pyreon/pyreon/pull/4530) [`5ab63c0`](https://github.com/pyreon/pyreon/commit/5ab63c0446a68b3cf9e1e570f01a3b214d4e54f9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Read a signal one way in JSX: `count()`.

  The compiler auto-calls a bare `{count}` in JSX, but only for a `const` signal or computed it can see, TypeScript rejects the bare form in expressions and typed component props, and without the Pyreon compiler (vitest's JSX transform, compat projects) the two forms behave differently. One called form is the only rule that holds in every position.

  - New rule `pyreon/consistent-signal-read` (style, on in the `readable` layer). It flags a bare known signal in JSX and fixes it to `count()` wherever the compiler emits the same code for both forms. It reports without a fix the whole value of a component prop (on iOS and Android `<Field value={draft}>` is a two-way binding). It skips Plain Mode files, files the Pyreon compiler does not lower, names bound more than once, identity uses (`{ count }`, spreads) and `on*` / `ref` values. `form: "bare"` asks for `{count}` where the bare form type-checks and compiles the same. There are now 141 rules.
  - `pyreon/no-signal-in-props` now fires only in files the Pyreon compiler does not lower (test files, compat projects, a foreign `@jsxImportSource`). In a compiled file `<Comp x={sig()} />` is a reactive prop (`_rpd(sig)`), so the rule was wrong there and pushed authors toward the bare form.
  - The `create-zero` dashboard template and the `create-multiplatform` scaffold read their signals with `count()`.

- [#4479](https://github.com/pyreon/pyreon/pull/4479) [`e195518`](https://github.com/pyreon/pyreon/commit/e195518d5ac7384a0c6cafbfc3b4b4f3c1f3a1c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/lint` gets a `readable` preset: rules about how code reads, with the spacing fixed for you.

  Turn it on with one line in `.pyreonlintrc.json`:

  ```json
  { "preset": ["recommended", "readable"] }
  ```

  `preset` now takes a list, composed left to right. `readable` and `readable-strict` are layers: they set only their own rules, so `["strict", "readable"]` keeps strict's errors and adds readability warnings. They turn on six new opt-in rules in a new `style` category and group:

  - `pyreon/padding-between-declarations` (auto-fixable): a blank line between adjacent top-level statements or class members when either spans lines.
  - `pyreon/padding-before-return` (auto-fixable): a blank line before a `return` that follows a multi-line statement or three or more statements.
  - `pyreon/padding-between-component-sections` (auto-fixable): a component reads setup → behaviour → render, with a blank line between sections. Handlers and effects share one section, because `effect()` runs when it is created.
  - `pyreon/padding-around-multiline-blocks` (auto-fixable, `readable-strict`): a blank line around multi-line `if` / `for` / `try` / `switch` blocks inside a function.
  - `pyreon/max-jsx-depth`: a component's JSX nests at most 6 deep (5 in strict), and the message names the subtree to extract. Fragments and control-flow components (`<For>`, `<Show>`, …) add no depth.
  - `pyreon/no-nested-ternary-branch`: no ternary inside another ternary's branch; flat chains are fine up to 4 outcomes (3 in strict).

  The fixes only insert blank lines between statements, which oxfmt keeps, so `--fix` and the formatter never fight. Two matching presets ship for the other tools: `@pyreon/lint/oxlint/readable.json` (function length, complexity, depth, parameters and file length, for `.oxlintrc.json` to extend) and `@pyreon/lint/oxfmt` (formatting with sorted imports, for `oxfmt.config.ts`).

  Also in `@pyreon/lint`:

  - The language server offers code actions: a quick fix for every auto-fixable finding, and `source.fixAll.pyreon` for `editor.codeActionsOnSave`. It now lints each file with the project's own `.pyreonlintrc.json` (it used a fixed `recommended` before), and diagnostic ranges are exact (they started one character early).
  - `pyreon-lint` without `--preset` now uses the config file's preset. It used to apply `recommended` and ignore the file's choice. `--preset` takes a comma list.
  - `--watch` now reads `.pyreonlintrc.json`.
  - Suppression comments accept a reason: `// pyreon-lint-disable-next-line <rule> -- <why>`. A whole file opts out with `// pyreon-lint-disable-file <rule> -- <why>`. The reason is required there, and a directive without one is ignored and reported.
  - The language server frames messages by bytes. A document containing any non-ASCII character used to be cut short and dropped.
  - The VS Code extension starts the `pyreon-lint` bin (it used to start a module that exits immediately) and declares its `vscode-languageclient` dependency.

  New `create-zero` projects with lint on, and every new `create-multiplatform` project, ship the readable setup: the preset plus block padding, `.oxlintrc.json`, `oxfmt.config.ts`, the `oxlint` and `oxfmt` dev dependencies, `lint` / `format` / `fix` scripts, and `.vscode/` settings that format and fix on save. A fresh create-zero project of every template lints with zero findings, and its first `bun run format` changes nothing: the templates use `<For>` lists, validate their API body, and are formatted with the shipped preset. The same holds for a new create-multiplatform project: every file it writes (`App.tsx`, `package.json`, the JSON configs, `index.html`, the Maestro flow and the markdown) is already in the formatter's shape. Its README no longer starts a line with `+`, which Markdown read as a list item.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4216](https://github.com/pyreon/pyreon/pull/4216) [`2c85b8d`](https://github.com/pyreon/pyreon/commit/2c85b8d6f68cc01a1bf9c38ecd43daf9b0bb5f95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `dashboard` template's generated auth is safe by default. Sign-in, sign-up, session lookup and sign-out now go through server endpoints (`/api/signin`, `/api/signup`, `/api/session`, `/api/signout`). The endpoints set the session cookie `HttpOnly; SameSite=Lax`, plus `Secure` everywhere except plain-HTTP localhost, so page JavaScript never holds a session id. The in-memory stub stores salted PBKDF2-SHA256 hashes instead of plain-text passwords and mints 256-bit random session ids instead of `Math.random`. The `demo@example.com` account exists only under `vite dev`. Credential endpoints accept JSON only, which blocks login CSRF, and sign-out is a POST.

- [#4477](https://github.com/pyreon/pyreon/pull/4477) [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `<For>` row that reads a field of an item replaced under the same key is now caught before it ships.

  On the web, `<For each={todos} by={(t) => t.id}>` runs a row once per key. An update such as `todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))` keeps the key, so the row is kept and `{t.done ? …}`, `class={t.done ? …}` or `<Row todo={t} />` with `props.todo.done` keep showing the first value. iOS and Android redraw the row, so the same source was right on two targets and stale on the web.

  - `detectPyreonPatterns` has a new code, `for-stale-item-field`, so `pyreon check`, the MCP `validate` tool and the Reactivity Lens report it. It fires only when the file also replaces items under their key and the read field is one that update overrides. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so it is skipped.
  - `@pyreon/lint` has the matching rule, `pyreon/no-stale-for-item-field` (error in `recommended`, accepts `exemptPaths`). There are now 134 rules.
  - The `diagnoseError` catalog (the MCP `diagnose` tool) recognises the symptom ("my <For> row does not update").
  - The fix in each message: read the live value by key through a call (`isDone(t.id)`), which stays reactive on the web and lowers to a plain lookup on native, or give the field its own signal.
  - The `@pyreon/primitives` docs example now reads `done` by id.

## 0.53.0

No changes in this release.

## 0.52.0

### Patch Changes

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

- [#3714](https://github.com/pyreon/pyreon/pull/3714) [`4188e73`](https://github.com/pyreon/pyreon/commit/4188e73e27514dcc22c7f1e05fbaee08a5dae426) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Drop the `@clack/prompts` dependency (and its transitive `@clack/core`, `sisteransi`, `fast-wrap-ansi`, `fast-string-width`, `fast-string-truncated-width`): the scaffolder's prompts are now a small first-party module with the same call shapes. In a terminal it is the same keyboard UI — ↑/↓ to move, space to toggle, `a` to toggle all, y/n or ←/→ for yes/no, Enter to submit, Ctrl-C or Esc to cancel. When stdin is NOT a terminal (piped answers, a script, CI) it now reads one answer per line — an empty line takes the default, a select accepts the option value or its number, a multiselect accepts a comma-separated list or `-` for none — and end of input cancels. Previously piped input drove clack's terminal UI, which could not be submitted and hung. `--yes` and the explicit flags are unchanged.

- [#3121](https://github.com/pyreon/pyreon/pull/3121) [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Closes every open finding from the lint audit, and adds the leak class nothing
  caught.

  **The 280 `querySelector(…) as HTMLX` casts are gone.** They were ratcheted
  because 92 files across 12 packages is not a safe hand-edit; a codemod with
  paren-balancing did it, and the conversion is verified rather than assumed —
  `query()` THROWS where a cast silently returned null, so a wrong conversion
  fails loudly. Typecheck clean across all 17 packages, node tests green, and
  **476 browser tests in real Chromium** covering the sites that only exist
  there. The doctor grade goes **F → A**, the ratchet drops **284 → 9**, and
  `no-query-selector-cast-in-test` is back at `error` rather than the `warn` it
  was demoted to in order to fire at all.

  **A ReDoS I introduced, caught by CodeQL.** `js/polynomial-redos`, high
  severity: `/(?:^|\/)routes\/(.+)$/` backtracks on paths with many `/routes/a`
  repetitions, and a linter is handed whatever paths its caller has. Replaced
  with linear string slicing — which also fixed a real misclassification, since
  the greedy regex anchored on the FIRST `/routes/` and mis-resolved nested
  paths. Both halves are pinned.

  **New rule — `pyreon/no-unguarded-async-signal-write`** (opt-in), for memory
  leak class F, which the catalog lists as caught by nothing. A slow earlier
  response resolves last and overwrites newer data: not a crash, not visible in
  a heap snapshot, just the wrong answer intermittently. Precision came from
  measuring — 42 findings became 9 after two narrowings the corpus taught:
  tests and benches cannot race with themselves, and `Map.set(key, value)` takes
  two arguments where a signal write takes one.

  It found two real bugs, both fixed: `<Mermaid>` and `<Math>` wrote their
  rendered output after an await with no cancellation, so unmounting mid-render
  kept the whole closure alive for a signal nothing reads.

  **Two rules stopped keying on what a thing is NAMED.** `no-mutate-store-state`
  fired only when a variable name contained "store" — renaming `cartStore` to
  `cart` disabled it silently. It now tracks the binding. `toast-a11y` exempted
  the literal spelling `Toaster`, so `import { Toaster as AppToast }` was
  reported for missing a11y it already has; the exemption follows the import.

  **`<Icon svg>` now states its contract.** It renders raw and cannot sanitize —
  the sanitized `innerHTML` prop needs a `DOMParser` and so cannot run during
  SSR, which an icon must. Rather than change that, the prop documents that it
  takes markup you control, and the new lint rule flags misuse in consumer code.

  **A bundle-budget failure now explains itself.** gzip differs between macOS and
  the ubuntu runner — measured ~177 B on a 16.5 KB package — so a budget with
  less headroom than that fails on CI while passing locally. The overage message
  now says when it is inside that band.

  Also fixes an untimed `fetch()` in `lathe pull` that could hang the CLI
  forever against a server that accepts and never answers.

  **The ratchet is now empty.** Every advisory finding is resolved rather than
  carried:

  - The five leak-class-F sites got real guards, and three were genuine
    concurrency bugs rather than style issues: `useWakeLock` and
    `useAudioRecorder` both checked their "already running" flag BEFORE the
    await, so two calls arriving during it each acquired a resource and orphaned
    the first — a wake lock held with nothing able to release it, a microphone
    stream left open. `useDeviceMotion` would attach its listener twice.
    `useClipboard` and atlas's source viewer could land a stale value.
  - `<CodeBlock>`'s line-number gutter no longer builds an HTML string at all. It
    was a workaround for a compiler bug that has since been fixed, so it was a
    raw sink in a component that never needed one; it renders real nodes now.
  - The three remaining sinks cannot be routed through the sanitized `innerHTML`
    prop, and that is verified rather than assumed: the allowlist deliberately
    excludes `foreignObject` and `<style>` (which mermaid emits for labels and
    theming) and does not cover MathML at all (which is all KaTeX emits), so
    sanitizing would strip working output. They are hardened at the library
    layer instead — `securityLevel: 'strict'` for mermaid, `trust: false` for
    KaTeX — and exempted with that reasoning recorded at each call site.

  The rule that found them also learned two things from being wrong: an in-flight
  promise shared between callers is a staleness guard just as much as a version
  counter, and a guard may live one scope out from the `async` function that
  writes.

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

- [#3724](https://github.com/pyreon/pyreon/pull/3724) [`c9e2e3e`](https://github.com/pyreon/pyreon/commit/c9e2e3e44c5f1a1b00cdd2861b8b5bfa48cdded4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove the dead `[[redirects]] from = "/*" to = "/.netlify/functions/ssr"` rule from the Netlify adapter's `dist/netlify.toml` and from the root `netlify.toml` that `create-zero` scaffolds for SSR/ISR. The SSR function routes itself via `config.path = "/*"` (with `preferStatic: true`), and Netlify makes a function with a custom `path` unreachable at `/.netlify/functions/<name>`, so the rewrite pointed at nothing. Existing projects can delete that block from their `netlify.toml`; routing is unchanged either way.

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

- [#3641](https://github.com/pyreon/pyreon/pull/3641) [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `zero create` works again: it runs `@pyreon/create-zero` with every argument forwarded. It used to look for a `templates/default` folder that no longer exists and always failed with "Template not found".
  - A mistyped command no longer starts a dev server. `zero biuld` used to treat `biuld` as a project directory; it now exits with `[Pyreon] "biuld" is not a zero command or a directory. Did you mean "zero build"?`.
  - Scaffolded apps: the server entry now passes `apiRoutes` (API routes returned an empty HTML page in production), `tsconfig` includes `vite.config.ts` so `zero()` option typos fail the typecheck, the app template passes its own `doctor:ci`, and the pages point at `bun create @pyreon/zero` instead of an unrelated package.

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

## 0.51.0

### Patch Changes

- The supabase integration temporarily EXACT-pins `@supabase/supabase-js@2.112.0`: npm's latest (2.112.1) hard-depends on a `@supabase/realtime-js` version absent from the registry (a mispublish — the version list jumps to `999.9.2-canary.0`), so every fresh scaffold failed `bun install`. 2.112.0 is the newest fully-resolvable release. The caret comes back once upstream ships a resolvable release above the broken one. (0df82be)
- Migrate to TanStack Table v9. (175a232)

  **`useTable` now returns the `Table` instance directly** instead of `Computed<Table>` — there is no `table()` call. v9 exposes a pluggable reactivity seam (`coreReactivityFeature`) and the adapter backs its atoms with Pyreon signals, so reading the table inside any reactive scope subscribes natively. The v8 version counter, the whole-`TableState` structural diff, and the `onStateChange` interception all existed only because v8 had no such seam; they are gone.

  **Features must now be registered explicitly.** v9 exposes an API only when its feature is present, and row models are feature slots rather than options: `getCoreRowModel()` is automatic (delete it), and the rest become `tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), … })`. Define the set once at module scope — it is a compile-time type parameter. Note `row.getVisibleCells()` requires `columnVisibilityFeature`.

  **Core types take a leading `TFeatures` generic** (`ColumnDef<typeof features, User>`), `table.getState()` → `table.store.state`, top-level `onStateChange` → per-slice `on<Slice>Change` (supplying one puts that slice in controlled mode), column pinning is logical (`start`/`end`, not `left`/`right`), `sortingFn` → `sortFn`, and `getIsSomeRowsSelected()` now means "at least one" including all-selected.

  **The runtime re-export surface is now an explicit curated list rather than `export *`.** Under the wildcard, table-core's public surface was literally ours — an upstream major retired 40 of 51 runtime exports and leaked internals (`noop`, `getMemoOptions`, `_getVisibleLeafColumns`). The curated list covers the full author surface (all 16 features, every row model and built-in fn) while keeping adapter-construction plumbing out; types are still re-exported wholesale. A future upstream major is now our migration rather than yours.

  `@pyreon/feature`'s `useTable` gains a fix along the way: `pageSize` was typed-but-unimplemented under v8 — it was read only as a boolean and its value discarded, so `pageSize: 25` silently paged by 10. It now sets the initial page size, and an unpaginated table is unpaginated (rather than truncated to v9's default of 10).

  Fine-grained per-cell updates are preserved and verified: a single-cell edit still re-runs only the changed row's cells (6 cell units, 1 DOM write at both N=100 and N=1000 — matching hand-memoized react-table with no memo boilerplate). See the migration section in the table docs for a before/after.

  `flexRender` and `flexRenderCell` now return a resolved-child type instead of `unknown`/`VNodeChild`. `VNodeChild` includes the accessor arm, so returning it made Pyreon's own documented `<td>{() => flexRenderCell(…)}</td>` pattern a nested accessor that the type system rejected; both functions always return already-resolved content, and the narrower type says so. `{flexRender(…)}` now typechecks directly in JSX.

## 0.50.0

## 0.49.0

## 0.48.0

## 0.47.0

### Patch Changes

- [#2333](https://github.com/pyreon/pyreon/pull/2333) [`30e0b0e`](https://github.com/pyreon/pyreon/commit/30e0b0e7bad325bd12cacb2331a93f1968657a57) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external runtime dependencies to latest (safe batch): @tiptap/\* 3.28.0, ws 8.21.1, shiki 4.3.1, @clack/prompts 1.7.0. No API changes. (vite stays held at 8.0.16 tree-wide — 8.1.x breaks the zero-content compiled-JSX test pipeline; see PR for the bisect.)

## 0.46.0

## 0.45.0

## 0.44.0

### Patch Changes

- [#2160](https://github.com/pyreon/pyreon/pull/2160) [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(create-zero): scaffolded deploy configs now match the adapters' actual output paths (shared contract + drift-proof test)

  The scaffolder's deploy configs hardcoded paths no `@pyreon/zero` adapter has ever emitted — every scaffolded node/bun/netlify deploy was broken from inception:

  - **node/bun Dockerfiles** ran `dist/server.js`; the adapters emit `dist/index.js` (node) / `dist/index.ts` (bun). Fixed (`CMD ["node", "dist/index.js"]` / `CMD ["bun", "dist/index.ts"]`), and the runtime stage no longer copies `node_modules` + root `package.json` — the adapter's `dist/` tree is self-contained (SSR bundle externals are `node:*` builtins only).
  - **`netlify.toml`** published `dist` with functions at `dist/.netlify/functions` and a redirect to a function named `server`; the netlify adapter stages the client into `dist/publish`, the function into `dist/netlify/functions`, and names it `ssr`. The file is now **generated per render mode**: SSR/ISR → `publish = "dist/publish"` + `[functions] directory = "dist/netlify/functions"` + redirect to `/.netlify/functions/ssr`; SSG → `publish = "dist"` (the prerendered root); SPA → `publish = "dist"` + the standard SPA fallback rewrite.
  - **cloudflare**: the scaffolded root `_routes.json` is removed — Cloudflare Pages reads `_routes.json` from the deploy output dir (`pages_build_output_dir = "dist"`), where the adapter writes the authoritative one; the root copy was dead weight with misleading content (`exclude: ["/build/*"]`). `wrangler.toml` verified correct and locked.
  - **vercel**: `vercel.json` (`outputDirectory: "dist"`) verified + locked. Known limitation (disclosed, tracked): the adapter stages the Build Output API tree INSIDE `dist/.vercel/output`, but Vercel only auto-detects it at the project root — so the scaffolded config deploys `dist` statically and the SSR function isn't reachable without a manual copy; fixing that requires the adapter to learn the project root.

  `@pyreon/zero` now exports the adapter **output-path contract** (`NODE_ADAPTER_OUTPUT` / `BUN_ADAPTER_OUTPUT` / `NETLIFY_ADAPTER_OUTPUT` / `CLOUDFLARE_ADAPTER_OUTPUT` / `VERCEL_ADAPTER_OUTPUT` from `@pyreon/zero/server`); the adapters build their staging paths from it, and `create-zero`'s new `adapter-contract.test.ts` runs every scaffolder `apply()` and asserts the written configs against the same constants — drift on either side fails the test. Also fixed: the netlify adapter's emitted `dist/netlify.toml` no longer carries a `conditions = {Role = [...]}` clause on its SSR redirect (a role-gated rewrite would have gated SSR behind Netlify JWT roles), and the blog template README's stale `dist/client/` output path is now `dist/`.

  Note: the values encode the plugin-owned `zero build` layout (adapter artifacts staged into the one `dist/` tree).

- [#2160](https://github.com/pyreon/pyreon/pull/2160) [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Vercel deploys now actually serve the SSR function (and SSG cache headers).** Vercel's Build Output API v3 is auto-detected ONLY at `<projectRoot>/.vercel/output` — `vercelAdapter` was writing the tree inside the build `outDir` (`dist/.vercel/output`), where Vercel never looks. The SSR function was therefore never discovered (dynamic routes 404 / fell through to static), and the SSG variant's `config.json` was a dead file whose long-cache `assets` routes never applied.

  - `AdapterBuildOptions` gains a **required** `projectRoot: string` (Vite's resolved `root`) on both the `ssr` and `ssg` variants — required, not optional-with-fallback, so TypeScript rejects an omission at the call site and the bug can't silently reappear. Threaded from both invocation sites (`ssrPlugin` + `ssgPlugin`).
  - `vercelAdapter` anchors `.vercel/output` at `projectRoot`, keyed off the shared `VERCEL_ADAPTER_OUTPUT` contract constants. The SSG branch copies (never moves — `materialize`) the prerendered dist into `.vercel/output/static/`, so the original `outDir` stays intact for `vite preview` and user post-build steps.
  - Every other adapter (node/bun/netlify/cloudflare/static) is unchanged: they stage entirely inside `outDir` and never read `projectRoot`.

  Bisect-verified: anchoring reverted to `outDir` → the two project-root specs fail; restored → 76/76 adapter tests (incl. spawn-and-curl runtime contracts). zero 1653 · create-zero 102 · zero-cli 19 · verify-modes 27/27.

## 0.43.1

## 0.43.0

## 0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

## 0.40.0

### Patch Changes

- [#2028](https://github.com/pyreon/pyreon/pull/2028) [`df5b28f`](https://github.com/pyreon/pyreon/commit/df5b28f6813381f5064531239dcdaf5e966d9bab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix scaffolded projects failing `tsc` / editor type-check out of the box, plus two real template bugs that runnable type-checking surfaced:

  - **`TS2688: Cannot find type definition file for 'bun'`** — every generated `tsconfig.json` declares `types: ["bun", …]`, but `@types/bun` was never a dependency. A standalone (non-workspace) scaffold therefore failed `tsc` and showed project-wide editor errors (the repo's own examples only compiled because the monorepo hoists the dep from root). Now `@types/bun` ships in the generated `package.json` and the monorepo `ui`/`types` package templates, the pointless `types: ["bun"]` is dropped from the code-less monorepo root tsconfig, and generated apps gain a `typecheck` script.
  - **`counter.tsx`** — `{isEven ? "true" : "false"}` used the computed as a bare ternary condition (auto-call only rewrites a bare `{isEven}` child), so it was always truthy — the demo always rendered "true". Fixed to `{() => (isEven() ? "true" : "false")}`.
  - **dashboard `login.tsx` / `signup.tsx`** — called `signIn`/`signUp` without `await`; correct against the sync in-memory stub but broken (type + runtime) once the Supabase integration swaps in the async auth implementation. Now awaited (correct for both).
  - **blog `posts.ts`** (`ComponentFn<unknown>`) and **email integration `email.ts`** (`sendEmail<TProps>`) violated `ComponentFn`'s `Props` constraint — fixed.

  Also refreshes generated dependency floors to the tested workspace versions (typescript ^6.0.3, vite ^8.0.16, @tanstack/query-core ^5.101.2, table-core ^8.21.3, virtual-core ^3.17.3, zod ^4.4.3) and adds a regression guard asserting every `types: ["bun"]` tsconfig has a matching `@types/bun` dep.

## 0.39.0

### Minor Changes

- [#2023](https://github.com/pyreon/pyreon/pull/2023) [`74bbc94`](https://github.com/pyreon/pyreon/commit/74bbc9423245e0596872c9a7fb230bacdc411cca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Zero render-modes DX — the final three roadmap gaps:

  - **Build-time ISR auth-read warning** (`@pyreon/zero`): an ISR-mode route whose loader/middleware/guard reads `headers.get('cookie'|'authorization')` without a custom `isr.cacheKey` FUNCTION now gets a loud build/dev warning naming the file and the fix (the runtime already refuses to cache such responses, but only per-request in prod logs). Effective-mode resolution mirrors the file/layout/routeRules/app cascade; a custom `cacheKey` function suppresses it.
  - **Scaffolder ISR + typed routes** (`@pyreon/create-zero`): `--mode isr` (and the interactive ISR choice) scaffolds `mode: 'isr', isr: { revalidate: 60 }` and filters the `static` adapter (ISR needs a server); new `--typed-routes` / `--no-typed-routes` flags + prompt (default ON) wire `zero({ typedRoutes: true })` with the generated `src/pyreon-routes.d.ts` gitignored by the template.
  - **`pyreon/missing-get-static-paths` is now app-mode-aware** (`@pyreon/lint`): new `appMode` option — `["warn", { "appMode": "ssr" }]` flips the polarity for server apps: undeclared dynamic routes are quiet (they render per-request), and only explicit `renderMode = 'ssg'` declarations (which join the prerender pass) still require `getStaticPaths`.

### Patch Changes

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

## 0.38.0

## 0.37.1

## 0.37.0

## 0.36.0

## 0.35.0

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

- [#1588](https://github.com/pyreon/pyreon/pull/1588) [`b59c7b0`](https://github.com/pyreon/pyreon/commit/b59c7b07f782e0ae0be2dda144e152504cdef7b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(create-zero): interactive "Custom — pick features one by one" no longer crashes

  Picking the Custom feature preset crashed with `TypeError: Cannot read
  properties of undefined (reading 'label')`. The `state` and `ui` feature
  categories (and the `full` preset) referenced `state-tree` / `coolgrid`, but
  those keys were never defined in `FEATURES` — so the grouped-multiselect builder
  dereferenced `undefined`. The `full` preset was broken the same way for any
  non-interactive run too.

  - Add `state-tree` (@pyreon/state-tree) and `coolgrid` (@pyreon/coolgrid) to
    `FEATURES` — they are real packages the categories intend to offer.
  - Extract the picker's option builder into `buildGroupedFeatureOptions`, which
    now throws a clear, named error if any category key is missing from
    `FEATURES` (instead of a cryptic `reading 'label'`).
  - Comprehensive new tests: feature-data integrity invariants (every
    category/preset/template key must exist in `FEATURES`), a scaffold matrix over
    every template × renderMode × adapter × preset (+ compat / packageStrategy /
    integrations / aiTools), and a mocked-clack interactive `runPrompts` flow that
    drives the exact Custom path — all bisect-verified to catch this bug.

## 0.33.0

### Patch Changes

- [#1566](https://github.com/pyreon/pyreon/pull/1566) [`81a296d`](https://github.com/pyreon/pyreon/commit/81a296de7666f1215e748a055ed1679967fe3251) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(create-zero): two launch-blocking scaffolder bugs

  Both made `npm create @pyreon/zero` fail for real users on 0.32.0.

  1. **Startup crash (ENOENT).** `generators/package-json.ts` read create-zero's
     own `package.json` via `resolve(import.meta.dirname, '..', '..', ...)` —
     correct for the SOURCE location (`src/generators/`) but wrong once the build
     flattens every module into one `lib/index.js` (where `import.meta.dirname`
     is `lib/`, one level under the root). The two-level `..` overshot to a
     non-existent path; as a module-level `const` it threw at IMPORT time,
     crashing EVERY invocation before any scaffold logic ran. The tests passed
     because they run against SOURCE, not the bundle. Fixed with one top-level
     `src/own-version.ts` (correct in both source-run and bundled-run), imported
     by both `generators/package-json.ts` and `scaffold.ts`.

  2. **`workspace:` deps in scaffolded projects.** The `email` integration
     hardcoded `@pyreon/document-primitives` / `document` / `connector-document`
     as `workspace:^` — the monorepo-internal protocol, which fails to resolve in
     any scaffolded (non-workspace) project. So `install` broke for every app
     that selected the email integration, incl. the **dashboard** template by
     default. Fixed to the published version range (via `own-version.ts`); added
     a regression test asserting no `@pyreon/*` dep ever uses `workspace:`.

  Verified end-to-end: all 4 templates (app/blog/dashboard/monorepo) scaffold +
  `install` + `build`, and the app template boots (`zero dev` serves HTTP 200).

## 0.32.0

## 0.31.0

## 0.30.0

## 0.29.0

## 0.28.1

### Patch Changes

- [#1219](https://github.com/pyreon/pyreon/pull/1219) [`a633067`](https://github.com/pyreon/pyreon/commit/a6330675e99fb54f5d25947670ae873b161a8cf8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift node-side coverage to ≥95% statements. Add `pathExists` helper tests covering file / directory / missing-path branches. Bump `coverageThresholds.statements` 94 → 95, `lines` 94 → 95, `functions` 94 → 95. Updates BELOW_FLOOR_EXEMPTIONS entry.

- [#1274](https://github.com/pyreon/pyreon/pull/1274) [`4d75f2d`](https://github.com/pyreon/pyreon/commit/4d75f2dc5ff6768078b60deb126f75c2dd9f8768) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift branch coverage 81.81% → 96.15% (≥ 95% target). Added `branch-coverage-edges.test.ts` covering env.example append paths, tanstack non-query/non-table dep version branch (virtual), compat-shim deps (react/vue), package strategies (meta), vite-config compat-flag emit, and unknown-feature defensive paths. Annotated structurally unreachable defensive paths in `integrations.ts` (empty envKeys, non-ENOENT readFile error rethrow) and `template-engine.ts` (non-file dirent, binary copy, listFiles non-existent dir, non-file dirent) with `/* v8 ignore */`. Bumped vitest threshold `branches: 80 → 95`, dropped `@pyreon/create-zero` from `BELOW_FLOOR_EXEMPTIONS` in `scripts/check-coverage.ts`.

## 0.28.0

## 0.27.1

## 0.27.0

## 0.26.3

## 0.26.2

## 0.26.1

### Patch Changes

- [#1155](https://github.com/pyreon/pyreon/pull/1155) [`1779b84`](https://github.com/pyreon/pyreon/commit/1779b84c2719c1e0745ce2630d8940ff3bc25ed0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(create-zero): close file-system-race TOCTOU in .env.example merge

  Previously `existsSync(envPath) ? await readFile(envPath, …) : ''` had
  a race window where the file could be removed/changed between the
  existence check and the read. Replaced with try/catch on `readFile`
  catching `ENOENT` — atomic; no race window. Semantically equivalent
  for the common case (file exists / file missing). Non-ENOENT errors
  (permissions, etc.) now propagate explicitly rather than silently
  becoming empty content.

  Closes CodeQL alert: `js/file-system-race` (high severity, warning level).

## 0.26.0

### Patch Changes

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

- [#946](https://github.com/pyreon/pyreon/pull/946) [`1385728`](https://github.com/pyreon/pyreon/commit/1385728abb19c6a51498df9dec7fc4b51136a115) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero-cli): `zero preview` now serves built output (no more HTTP 404 on the homepage)

  `zero build` writes the client bundle to `dist/client/` (see [packages/zero/cli/src/commands/build.ts](packages/zero/cli/src/commands/build.ts)), but `zero preview` was wrapping `vite preview` with no `outDir` override — so vite served from `dist/` (which only contains the `client/`, `server/`, `output/` subdirectories). Every scaffolded SSR / SSG / SPA project returned HTTP 404 from `bun run preview` on the homepage. The build artefact was correct; the preview command just looked in the wrong place.

  `zero preview` now detects `dist/client/` and passes it as `build.outDir` to vite preview. The 30 prior published `@pyreon/zero-cli` releases all had this bug; this lands as part of the next 0.x.

  **DX improvements bundled in `@pyreon/create-zero`:**

  - Every template (`app`, `blog`, `dashboard`) now ships a `README.md` with project-name substitution, getting-started commands, per-template "what's in this project" section, scripts table, deploy notes, and doc links. Previously only the `monorepo` template had a README — the flat templates landed with no documentation at the project root.

  - `scripts/scaffold-smoke.ts` gained a `previewSmoke?:` hook that spawns `bun run preview` against the built output, waits for the local URL, fetches the homepage, and asserts HTTP 200 + non-empty HTML body. Wired into 3 representative cells (app+vercel, blog+cloudflare, dashboard+vercel+full integrations). Bisect-verified: reverting the `zero preview` fix fails `cpa-smoke-app-vercel` with `preview HTTP 404 from http://localhost:NNNN (expected 200)`; restored → passes.

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

## 0.25.0

## 0.24.6

## 0.24.5

## 0.24.4

## 0.24.3

## 0.24.2

## 0.24.1

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.0

## 0.20.0

## 0.19.0

## 0.18.0

## 0.17.0

## 0.16.0

## 0.14.0

### Minor Changes

- [#305](https://github.com/pyreon/pyreon/pull/305) [`f3c3644`](https://github.com/pyreon/pyreon/commit/f3c3644499b89d4c72644ed8fad112e15fb0f7b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Enhanced project wizard: compat mode prompt (React/Vue/Solid/Preact migration), @pyreon/lint setup, 4 new features (toast, permissions, url-state, rx), Counter template showcases signal auto-call.

## 0.13.0

## 0.12.15

## 0.12.14

## 0.12.13

## 0.12.12

## 0.12.11

## 0.5.0

### Minor Changes

- Bump ecosystem to latest, UI system ^0.3.0, Dependabot, template fixes
  - Bump UI system to ^0.3.0, core ^0.7.12, fundamentals ^0.10.0
  - Add Dependabot for automated dependency updates
  - Fix template for @pyreon/store 0.10.0 API (useAppStore returns { store })
  - Use `latest` in static template to prevent version drift
  - Fix camelCase JSX attributes in templates (onClick, srcSet)

## 0.4.1

### Patch Changes

- Pin GitHub Actions to SHA hashes, add security policy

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

## 0.2.0

### Minor Changes

- Initial public release under @pyreon scope.

## 0.1.0

### Minor Changes

- Initial public release of Pyreon Zero meta-framework with SSR/SSG/ISR/SPA modes, file-system routing, optimized components (Image, Link, Script), theme system, font optimization, SEO utilities, cache middleware, and Node/Bun/static deployment adapters.
