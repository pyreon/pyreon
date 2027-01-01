# @pyreon/mcp

## 0.64.0

### Patch Changes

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

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/lathe@0.64.0
  - @pyreon/compiler@0.64.0

## 0.63.0

### Patch Changes

- [#5896](https://github.com/pyreon/pyreon/pull/5896) [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The docs say how the steps of a route behave on the first page of a server-rendered app. `middleware` and guards run on the server and again in the browser before the page becomes interactive, so they decide and set values, and what the page shows comes from a loader. The router never sends `ctx.data`: after hydration `useMiddlewareData()` holds what the browser's own run wrote. A new section, "Who is signed in", shows a check that works for the first page and for a click, with zero and with the router alone.
- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`1dfbb5e`](https://github.com/pyreon/pyreon/commit/1dfbb5efd1272552605966c7ebc58b14d9125fad), [`ee5805d`](https://github.com/pyreon/pyreon/commit/ee5805d96cf943b56f2f7916c89957e8691dac58), [`6b2ead6`](https://github.com/pyreon/pyreon/commit/6b2ead69112ca63d7e689b991e0e89e86219751e), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/compiler@0.63.0
  - @pyreon/lathe@0.63.0
  - @pyreon/native-compiler@0.63.0

## 0.62.0

### Patch Changes

- [#5779](https://github.com/pyreon/pyreon/pull/5779) [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - "X is not installed" is said only when X is not installed. Before, every failure to load an optional package gave this message and an install command that did not help. Now the real error is shown, for example for a `sharp` whose binary is for another platform, a `docx` chunk that is gone after a deployment, or a package that Vite needs. When the package is missing, the original error is in `cause`.

  In `zero`, a picture that `sharp` cannot draw was reported as "sharp not installed" too. A damaged favicon source or a wrong background of an OG image is now named together with the reason. The build goes on as before.

  Upgrade: none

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

- Updated dependencies [[`8f0401b`](https://github.com/pyreon/pyreon/commit/8f0401b2ce3aa2c86f3d97376f95bb36e37cb4bb), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/lathe@0.62.0
  - @pyreon/compiler@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.61.1
  - @pyreon/native-compiler@0.61.1
  - @pyreon/lathe@0.61.1

## 0.61.0

### Patch Changes

- [#5629](https://github.com/pyreon/pyreon/pull/5629) [`6dde9b4`](https://github.com/pyreon/pyreon/commit/6dde9b4bc65dd77ef0d2e8cccad546a9b2b6beb7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `get_changelog` with `since` puts prereleases in their numeric order: since `1.0.0-rc.9` now includes the notes of `1.0.0-rc.10`. They were compared as text, where `rc.10` comes before `rc.9`.

  `since` also takes `v1.0.0-rc.9`. A range, a tag or other text that is no version is answered with what is expected; it returned the notes of every version before.

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server bundle holds the npm packages that the server cannot import by name, such as those that only another package installs under pnpm. Where such a package has several builds, the bundle now takes the one for its runtime: Node on Node and Netlify, a worker on Cloudflare, Bun on Bun. An adapter of your own names its runtime with `capabilities: { conditions: ['…'] }`. Without it, the bundle takes the builds for a worker when the adapter says `edgeRoutes: 'native'`, and those for Node otherwise.

  A package that is linked from your workspace and exports its source under `bun` gives that source to every server bundle, as it does to the browser. On Vercel the function used to take its built file, and the build stopped when there was none. You no longer have to build such a package before the app.

  Upgrade: none

- [#5638](https://github.com/pyreon/pyreon/pull/5638) [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Where `pyreon check --fix` and `pyreon-lint --fix` go by a name such as `signal`, `For` or `useQuery`, they change your code only when the file imports it from a `@pyreon/*` package. A `<For key>` of Chakra UI, a `<p>{count}</p>` with a signal of Preact or a `useQuery` of TanStack Query stays as it is, in every project. Where the file does not say where a name is from, for example for a `<For>` out of `./ui` or from an auto-import, the finding stays and the code too.

  `pyreon check --fix` leaves four more shapes alone that it changed into something else: a computed that is called with a value (it has no `.set`), another variable with the name of a signal, `count((n) => n + 1)` and other calls whose result is used or that mean `update`, and the `key` of a `<For>` that is itself in a list (`key={group.id}`). Both tools leave `count(next)` alone where `next` is a function, or can be one: it is from another file, its type has a name, or the variable can change. It also respects a `// pyreon-lint-ignore` comment above the line.

  `migratePyreonCode()`, `detectPyreonPatterns()` and `analyzeReactivity()` take `{ isExcerpt: true }` for code that can come without its imports, as the MCP server gets it. Without it, code that does not import `signal`, `For` or `VNodeChild` is reported and not changed. The `fixable` of a finding is now true exactly when `migratePyreonCode()` changes it; it was true for every finding of its three codes.

- Updated dependencies [[`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33)]:
  - @pyreon/compiler@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/lathe@0.61.0

## 0.60.1

### Patch Changes

- [#5609](https://github.com/pyreon/pyreon/pull/5609) [`e9977cf`](https://github.com/pyreon/pyreon/commit/e9977cf2dc267b5a93ab40680f4582b0a4c0eb02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The READMEs and the reference that the MCP server answers from say what a route's `revalidate` does, what `zero preview` runs for each kind of build, which seven deploy adapters there are, and which `include` TypeScript needs for the generated content types.
- Updated dependencies []:
  - @pyreon/lathe@0.60.1
  - @pyreon/compiler@0.60.1
  - @pyreon/native-compiler@0.60.1

## 0.60.0

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon doctor diagnose "<message>"` explains a Pyreon error: the cause, the fix and an example, the same text as the MCP `diagnose` tool. Without a message it reads standard input, so a log can be piped in. `--json` prints the answer as JSON. The exit code is 0 when the cause is known and 1 when it is not. Earlier release notes and docs already named this command, but the CLI did not have it.

  `@pyreon/compiler/diagnose` exports `formatDiagnosis`, which prints a diagnosis as Markdown.

  A log with a very long line, such as the crash of a minified bundle, is answered at once: `diagnoseError`, the command and the MCP tool read the first 1000 characters of each line.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Code in `src/lib/` is no longer skipped.** The tools treated every folder named `lib` as build output. Now a `lib` or `dist` folder is build output only beside a `src` folder or the `package.json` of a package. ([#5368](https://github.com/pyreon/pyreon/issues/5368))

  - `pyreon-lint` lints `src/lib/`. Files there are linted for the first time, so expect new findings. It still skips a `lib/` or `dist/` beside your `package.json`. When there is code in it that git does not ignore, the run now names the folder, in `--format json` under `skipped`. To lint it, pass it as well: `pyreon-lint . lib`.
  - `pyreon-lint` and `pyreon doctor` may now report code in `src/lib/` that runs only on the server, like `pyreon/no-secret-in-shared-module` in a `src/lib/db.ts` that reads `process.env.DATABASE_URL`. Mark such a file: name it `db.server.ts`, or put it into a `server/` folder. The message says so too: it no longer claims that the file runs on the client when the linter does not know that. `no-eager-import` leaves server files alone.
  - `.gitignore` and `.pyreonlintignore` patterns work as in git, including `!pattern`: `lib` followed by `!src/lib` lints `src/lib/`. The linter reads only the ignore files in the directory you run it from.
  - `no-process-dev-gate` no longer reports `import.meta.env.DEV` in an application, only in a package that others import.
  - A `package.json` that only sets `"type"`, like one in `src/`, no longer hides the dependencies of the package around it, and a `lib/` folder beside it is your own code.
  - `pyreon check` and `pyreon plain` read `src/lib/`, and name the build folders with code that they skip. `pyreon check` without paths checks every changed file that git does not ignore, in any folder. It now finds them in a subfolder of a repository and before the first commit; it reported that there were none.
  - `pyreon upgrade` migrates the code in `src/lib/`. It leaves build folders and the files git ignores as they are, and names the ones with code, so you can migrate your own code in them by hand. It no longer follows symbolic links. To migrate files an earlier upgrade missed, put the `@pyreon/*` version you upgraded from back in `package.json` and run `pyreon upgrade --write` again. Files that are already migrated stay as they are.
  - `pyreon doctor`, `pyreon context` and the native audit read `src/lib/`, and the MCP server finds an API client generated there.
  - Atlas finds a workspace package in a folder named `lib`, like `packages/lib`.

  **`pyreon check` and `pyreon-lint` fail when a path you pass does not exist.** They passed before, so a CI job with a mistyped or removed path turns red: correct the path, or remove it from the command. The other paths are still checked. `pyreon plain` is a report and names the path without failing.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `data-fetching` pattern matches the types of `useQuery` and `useSubscription`.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `form-fields` pattern declares the form inside its component.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `keyed-lists` pattern shows three ways to update a row whose item is replaced: a signal per field, a lookup by id, or the field in the key.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The reference of `get_pattern` lists every pattern, and the styling pattern is rewritten.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `reactive-spread` pattern says which value wins when a spread and an attribute have the same name. The reference of `onMount` says when to focus and measure.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference says that `addStorePlugin` returns a function which removes the plugin again.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference shows `fontPlugin` options in a complete `vite.config.ts`, with `zero` from `@pyreon/zero/server`.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference is corrected for `QueryErrorResetBoundary`, `useQueryErrorResetBoundary`, `useIsomorphicLayoutEffect` and `useMode`.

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

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/native-compiler@0.60.0
  - @pyreon/compiler@0.60.0
  - @pyreon/lathe@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`85efcf4`](https://github.com/pyreon/pyreon/commit/85efcf4d0f4e310933c55a7b0ecfa2d4c99a00bb), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e)]:
  - @pyreon/compiler@0.59.1
  - @pyreon/native-compiler@0.59.1
  - @pyreon/lathe@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641), [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858), [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b)]:
  - @pyreon/compiler@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/lathe@0.59.0

## 0.58.0

### Patch Changes

- [#5142](https://github.com/pyreon/pyreon/pull/5142) [`df19b4b`](https://github.com/pyreon/pyreon/commit/df19b4bb2ec7ed2af59628739968ab9934f9f3d3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove `useStore()` and the `FeatureStore` type. The store's `items` and `loading` signals were never filled by the feature, so the documented client-side cache was always empty and `select(id)` never found a record unless the rows were copied in by hand. The rows already live in the query cache, and `@pyreon/store` is no longer a dependency.

  Use `useList()` for data and a plain signal holding the selected id for selection:

  ```tsx
  // before
  const { store } = Posts.useStore()
  store.select(id)
  store.selected()?.title
  store.clear()

  // after
  const list = Posts.useList()
  const selectedId = signal<string | null>(null)
  const selected = computed(() => list.data()?.find((p) => p.id === selectedId()))
  selectedId.set(id)
  selected()?.title
  selectedId.set(null)
  ```

  For the full record use `Posts.useById(selectedId)`: it takes the signal as an accessor and stays idle while it is `null`, but it is its own query and sends `GET <api>/:id`; it does not read the rows `useList()` loaded.

  `store.items()` becomes `Posts.useList().data()` and `store.loading()` becomes `Posts.useList().isPending()`. To share the selection across components, keep the id signal in your own `defineStore` or a context.

- [#5131](https://github.com/pyreon/pyreon/pull/5131) [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - API reference only: the core manifest documents the `@pyreon/core/plain` markers (`state`, `state.raw`, `state.from`, `derived`, `derived.from`, `signalOf`) with signatures, examples and the usual mistakes, so MCP `get_api({ package: 'core/plain', symbol: 'state' })` answers. The zero manifest's theme entry also names `themeScript`, `themeScriptCspHash` and `setSSRThemeDefault`, so `get_api` finds them. `@pyreon/mcp` ships the regenerated API reference with these entries.

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New check for an element that spreads the `register(…)` of a `@pyreon/form` binding (`useForm`, `useFormContext`, `useField`) and also sets `id` (`<input id="email" {...form.register('email')} />`). `register()` returns its own `id`, which `labelProps()` and focus-on-error use: with the spread last a `<label for>` points at nothing; with `id` last, `labelProps().for` and `focusFirstError` miss the field. Another library's `register` (react-hook-form's, in a compat project) is not reported. `detectPyreonPatterns` (MCP `validate`, `pyreon doctor`, `pyreon check`) reports it as `register-spread-with-id`, and `@pyreon/lint` adds `pyreon/no-id-with-register-spread` to `recommended` (145 rules). Both suggest `<label {...form.labelProps('email')}>` (`field.labelProps()` for a `useField` binding). The `register()` API is unchanged.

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

- [#5142](https://github.com/pyreon/pyreon/pull/5142) [`df19b4b`](https://github.com/pyreon/pyreon/commit/df19b4bb2ec7ed2af59628739968ab9934f9f3d3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useVirtualizer` and `useWindowVirtualizer` load the next page of an infinite list: pass `more: loadMore(source)` and the virtualizer calls `fetchNextPage()` when the last visible item comes within `threshold` items of the end (`loadMore(source, { threshold })`, default `10`).

  ```tsx
  import { loadMore, useVirtualizer } from '@pyreon/virtual'

  const query = useInfiniteQuery(() => ({
    queryKey: ['items'],
    queryFn,
    initialPageParam: 0,
    getNextPageParam,
  }))
  const rows = computed(() => query.data()?.pages.flat() ?? [])

  const virtual = useVirtualizer(() => ({
    count: rows().length,
    getScrollElement: () => parentRef(),
    estimateSize: () => 50,
    more: loadMore(query),
  }))
  ```

  The source is structural (`VirtualMoreSource`: `hasNextPage()`, `isFetchingNextPage()`, `fetchNextPage()`, and optional `isFetching()` / `isError()`), so a `@pyreon/query` `useInfiniteQuery()` result fits as is and a hand-written object works too; `@pyreon/virtual` does not depend on `@pyreon/query`. The loader ships only with `loadMore`: a list that does not import it does not carry it.

  - One fetch runs at a time, and the item count is judged only when nothing is fetching, so a loading row in `count` is never mistaken for a page.
  - Short pages keep loading until the viewport is full.
  - No retry loop: a fetch that fails (rejects, throws, or `isError()` afterwards; without `isError`, any fetch that leaves the count unchanged) stops the loader until the count changes, the user scrolls away from the end and back, or the app fetches (a retry button calling `query.fetchNextPage()`). A fetch that succeeds without new items is tried at most 3 times in a row.
  - A refetch, an invalidation or a new query key during a page load is waited for, and the list loads on afterwards.
  - A scroll container without a height grows with every page; once it has grown past the window, the loader stops and warns in development (the size is read from layout at each automatic load, so page size and speed do not matter). A hidden list loads nothing.
  - The state belongs to the virtualizer, so `loadMore(...)` inside the options accessor is safe, even with a source object built there.
  - `maxPages` does not combine with `more`: the count stops changing, so the loader stops after 3 pages.
  - Nothing is fetched during a server render, and everything is disposed on unmount. Passing the source itself as `more` is a type error and, in development, a console error (once) naming `loadMore`.

  This replaces the hand-written `onChange` that inspected the last virtual item.

- [#5175](https://github.com/pyreon/pyreon/pull/5175) [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A server loader on a client navigation finds the visitor's session and preview mode again ([#5173](https://github.com/pyreon/pyreon/issues/5173)). Since the data endpoint gave loaders a `request` for the page URL, `getSession({ request })` threw and `isPreview({ request })` (and `getCollection` drafts) was always false on `/_pyreon/data`, while the same page loaded in full worked. The Requests the framework builds for a visitor (the data endpoint's page request, a form action's re-render, the dev server's page render) are now linked to the visitor's own request, and the session and preview lookups follow that link. A forged or expired preview cookie still gives no drafts.

  Cookies set while answering a data request now reach the visitor: the data endpoint's answer carries the headers the middleware set for the request, so a session the middleware rotated or a loader wrote is saved. Every data answer (a loader's data, a gate's envelope, an error) is `Cache-Control: private, no-store` and drops whatever describes another body or grants a shared cache permission: `CDN-Cache-Control`, `Surrogate-Control` and the other targeted CDN headers, `ETag`, `Last-Modified`, `Expires`, `Location`, `Content-Length`, `Content-Encoding`. An action request's gate envelope (the direct call, `useSubmission`, `<Form>`) drops the same headers.

  The Request a loader gets on a data request (and on a form action's re-render) carries what the runtime attached to the visitor's: the socket address (`remoteAddress(request)`, node, bun and dev) and Cloudflare's `request.cf`. They were `undefined` on a client navigation. `Accept`, `Sec-Fetch-*` and `Referer` stay the fetch's own. A form action's re-render sends the session a loader wrote while the page rendered, and in dev a page load sends cookies its loader set.

- Updated dependencies [[`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a), [`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a)]:
  - @pyreon/compiler@0.58.0
  - @pyreon/native-compiler@0.58.0
  - @pyreon/lathe@0.58.0

## 0.57.0

### Patch Changes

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

- [#5088](https://github.com/pyreon/pyreon/pull/5088) [`42d60d4`](https://github.com/pyreon/pyreon/commit/42d60d48fe198acb22e3575c7c779b4faf8c24ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a project's AI assistant is told about Pyreon is now correct, complete and written once.

  - `@pyreon/mcp`: every tool has a title, a description written for an assistant choosing which tool to call, a description on each input, and read-only annotations (`readOnlyHint`, `openWorldHint: false`). `get_api` now finds a symbol documented under a combined entry (`get_api({ package: 'router', symbol: 'notFound' })` used to answer "not found"), ignores letter case and the `@pyreon/` scope, and suggests same-package matches first. Before, all 24 tools reached the client as bare names. The server now also sends `instructions` at connect time: the core rules (components run once, no early returns, never destructure props, `sig.set(v)`, `<For by>`) and which tool to call first.
  - `@pyreon/create-zero` and `@pyreon/create-multiplatform` render the rules in `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot files from one shared source, so the two scaffolders no longer drift. The rules were corrected: the text no longer forbids "children as a function" beside a `<For>` render callback, no longer claims that signals survive a hot reload (top-level signals — and Plain Mode `state` — in the files Pyreon compiles do: `.tsx`, `.jsx`, `.pyreon`, and `.ts`/`.js` files importing `@pyreon/core/plain`; signals in other `.ts` modules and component state reset), and now covers early returns, captured signal reads, `when={() => …}`, `provide()` for context, the `useLoaderData()` accessor, `notFound()`, the `@pyreon/server/client` island import, Plain Mode and the MCP tools. Every example passes the `validate` detectors. A rule that imports from a package the project does not install is left out.
  - `.mcp.json` starts the project's own `@pyreon/mcp` with the package manager the scaffolder ran through (`bunx`, `npx`, `pnpm exec`, `yarn --silent run` on yarn 1, `yarn run` on yarn 2+) instead of `bunx` for everyone. Yarn 1 without `--silent` printed its banner into the server's stdout, which is the JSON-RPC channel. An unknown package manager (Deno, a direct run) now gets `npx`, which ships with Node, and its next steps say `npm`; `create-multiplatform` now installs `@pyreon/mcp` as a devDependency for it.
  - `create-zero`: `AGENTS.md` is generated by default (`--yes` and the prompt's preselection are now `mcp,claude,agents`), because Codex, Cursor, Copilot, Gemini and Aider read it; with both selected, `CLAUDE.md` is a one-line `@AGENTS.md` import instead of a second copy.
  - `create-zero` templates: the posts detail loader throws `notFound()` (with a new `_404.tsx` page) instead of `new Error`, types its data with `LoaderData<typeof loader>`; the blog and dashboard templates get a `_404.tsx` too; the Copilot file's hand-written quick-reference table is gone (it named packages the project might not install); the feature form spreads `register()` without `as any`, and the pasted theme scripts in `index.html` (which in the blog and dashboard read a key the ThemeToggle never writes) are replaced by `zero({ theme: true })`.

- Updated dependencies [[`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc), [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7)]:
  - @pyreon/compiler@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/lathe@0.57.0

## 0.56.0

### Patch Changes

- [#5001](https://github.com/pyreon/pyreon/pull/5001) [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app can now start in the user's language on the web, iOS and Android. `preferredLocales()` returns the user's preferred locales, most preferred first, as normalized BCP 47 tags (web `navigator.languages`, also in a Web Worker; iOS `Locale.preferredLanguages`; Android `LocaleList.getDefault()`; a per-app language comes first on both mobile platforms). `matchLocale(requested, supported, defaultLocale)` picks the best supported locale by the Unicode CLDR data behind ICU's `LocaleMatcher`: the user's order first, then for each preference the exact tag, the same region (written or likely: a bare `en` is `en-US`, `pt` is `pt-BR`), a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`, `zh-MO` → `zh-HK`), the region-less language, a sibling under the same parent (`en-GB` for `en-AU`), the likely region, then any other. Likely scripts are compared (`zh-TW` is Traditional, `sr` is Cyrillic), another script of the same language only when no preference matches in its own, CLDR language aliases apply (`iw`/`he`, `in`/`id`, `tl`/`fil`, `mo`/`ro`, `sh`/`sr-Latn`, `cmn`/`zh`) and `nb`/`no` match each other. An exact match of the raw strings (ASCII case-insensitive) comes first, so a supported identifier that is no BCP 47 tag still matches itself. Both are exported from `@pyreon/i18n` and `@pyreon/i18n/core`, and both tree-shake away from an app that does not call them.

  ```ts
  const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
  ```

  On iOS and Android both functions lower to the new co-located `PyreonLocales` runtime (`PyreonLocales.preferred()` and `PyreonLocales.match(requested, supported, default)`, Swift `[String]` / Kotlin `List<String>` in, `String` out), whose CLDR tables are generated from the TypeScript source and which runs the same case table as the web; a call anywhere in a component, handler or helper lowers, and `createI18n({ locale: matchLocale(…) })` seeds `PyreonI18n` with the device's match. Natively `matchLocale` returns a String, exactly as on the web, so its result renders, interpolates and concatenates as the locale string (`pt-BR`). A string-union `supported` list or default (`type Lang = 'en' | 'pt-BR'`, `const LANGS: Lang[]`), which is an enum natively, is passed as the union's member strings: written as literals when they are known at compile time, otherwise read off the enum at run time as its `rawValue` on both targets (never Kotlin's `.name`, which is not the string for a renamed entry such as `'pt-br.v2'`); a literal argument inside `lang.set(…)` on a union-typed signal stays a string. Writing the result into a signal typed as a string union (`signal<Lang>`, then `lang.set(matchLocale(…))`, or as its seed) works: the native compiler converts the String into the enum by its raw value there, as at every union-typed position (a String that is no member gives the union's first member natively, while the web keeps it). For compiler plugins, `@pyreon/native-compiler`'s `EmitContext` gains `asString(e)`: an expression for a native `String` / `[String]` parameter, with a string-union value read as its member strings. Every `matchLocale` argument there must be readable at compile time (a literal, or a `const` holding one; the requested list may be `preferredLocales()`), because iOS seeds the container in a stored-property initializer that cannot see the component; a prop, a signal or a call is named in a warning and not lowered on either target. It is a snapshot read at start, not a signal. On the server `preferredLocales()` returns `[]` and warns once in development; carry an SSR locale in the URL with `@pyreon/zero`'s `i18nRouting`. A literal `locale` emits byte-identically. The native compiler's reserved Swift names gain `PyreonLocales` and `PyreonLocaleTag`, so an app type with either name is emitted with a trailing `_` on iOS, as for every runtime type.

  `@pyreon/zero` (minor: the locale a server detects can change for an existing app): `detectLocaleFromHeader`, which `i18nRouting` uses to pick the locale from `Accept-Language`, now delegates the choice to `@pyreon/i18n`'s `matchLocale`, so the server and the device agree. It used to match the exact tag, then the first configured locale with the same base language, ignoring scripts and regions. What changes for an existing app: a `zh-TW` or `zh-HK` reader now gets `zh-Hant` instead of the first `zh-*` configured (often `zh-Hans`); `es-MX` gets `es-419` over `es-ES`, `pt-AO` gets `pt-PT` over `pt-BR`, `en-AU` gets `en-GB` over `en-US`, `en-US` gets `en` over `en-GB`; `nb` gets `no`; a reader whose first language exists only in another script falls to a later language in their own script (`zh-TW,en;q=0.5` against `['en', 'zh-Hans']` now gets `en`); and an entry with `q=0` (not acceptable) is no longer chosen. Where several regions of one language are configured and the reader names only the language, the CLDR likely region wins instead of the first one listed: `es` gets `es-ES` over `es-MX`, `ar` gets `ar-EG` over `ar-SA`, `pt` gets `pt-BR` over `pt-PT`, `en` gets `en-US` over `en-GB` (the same for `es-ES-valencia` against `['es-MX', 'es-ES']`). The header is read more fully: `en_US` reads as `en-US` and a configured `de_DE` as `de-DE` (before, an underscore spelling never matched by language), `cmn` reads as `zh`, extensions and private use (`en-US-u-ca-gregory`, `en-x-private`) are ignored, `Q=` and spaces around `;` (`de; q=0.5`) are read as the weight, and an unreadable weight (`q=abc`, `q=`) drops the entry instead of counting as 1; an `x-…` header entry no longer matches a different configured `x-…` locale by its `x` prefix. A header entry that matches a configured locale exactly (ASCII case-insensitive) detects what it did before, also for a configured identifier that is no BCP 47 tag (`x-pirate`, `pt-br.v2`); such an identifier takes no part in fallback matching. A malformed entry with an empty subtag (`en-`, `en--US`) still reads as its language. `@pyreon/zero` now depends on `@pyreon/i18n`.

  Upgrade: manual — no code change is needed; an app that configures several variants of one language (zh-Hans and zh-Hant, es-ES and es-419, en-US and en-GB, nb and no) should check which locale its Accept-Language visitors are now detected in.

- [#5073](https://github.com/pyreon/pyreon/pull/5073) [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), `@pyreon/server`'s `lib/` build puts `island()` and the encoder in an `island` chunk apart from the decoder, and zero's client build loads that chunk on demand: with an island that renders another `island()` in the browser, and on a page that activates a server island (its marker code uses the encoder). Whether the app resolves `@pyreon/server` from `src/` or `lib/`, plain island hydration ships the decoder alone: about 1,360 B gzip less JavaScript on most pyreon.dev pages.

- [#5034](https://github.com/pyreon/pyreon/pull/5034) [`8c13441`](https://github.com/pyreon/pyreon/commit/8c13441a02d6e494daf6febc1485710ee8b63d22) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lathe's multiplatform output: four fixes and one new option. Every change to generated output is listed here with its reason; anything not listed generates exactly as before.

  **Breaking for the `swift` / `kotlin` model plugins ([#4943](https://github.com/pyreon/pyreon/issues/4943)): a model's native name comes from its SPEC name, never from the TypeScript one.** The JSON and the TypeScript client are unchanged.

  Upgrade: regenerate, then list what moved with `git diff -U0 -- '**/Models.swift' | grep -E '^[-+](struct|enum|indirect enum|final class|typealias) '` (Lathe prints no rename report), and rename the types your Swift / Kotlin code uses. Where two names SWAP (below), rename in two steps, through a temporary name (`DataModel` → `DataModelTmp`, then `DataModel2` → `DataModel`, then `DataModelTmp` → `DataModel2`): a one-pass search-and-replace merges both into one name, and when the two shapes are compatible that still compiles, silently decoding into the wrong type.

  - `Any`, `Array`, `Boolean`, `Date`, `Error`, `Map`, `Number`, `Object`, `Set`, `String` were `<Name>_` (TypeScript's suffix leaked); they are `<Name>Model`, the documented rule for a name the file or an app module uses (`Error_` → `ErrorModel`).
  - `Function`, `Math`, `Record` were `<Name>_`; they are `<Name>Model` too: Kotlin has `kotlin.Function`, `java.lang.Math` and `java.lang.Record` in scope in every file without an import, and an app that imports the models with a wildcard resolved `Math.max(…)` to the model.
  - `BigInt`, `Blob`, `File`, `FormData`, `Headers`, `Infer`, `NonNullable`, `Partial`, `Promise`, `Readonly`, `ReadonlyArray`, `Request`, `Required`, `Response`, `Schema`, `Symbol` were `<Name>_`; they keep the spec's spelling (a TypeScript global, no Swift / Kotlin type in scope by default).
  - `AbortSignal`, `ApiConfig`, `ArrayBuffer`, `Awaited`, `AxiosInstance`, `Credential`, `DevAnswer`, `DevRequest`, `DevTransport`, `Endpoint`, `EndpointArgs`, `EndpointError`, `EndpointKey`, `Exclude`, `Extract`, `HttpErrorOf`, `HttpMiddleware`, `KyInstance`, `LatheHttpError`, `MockRoute`, `MockedOperation`, `MutationOptionsLike`, `Omit`, `Parameters`, `Pick`, `QueryOptionsLike`, `QueryValue`, `ReadableStream`, `RequestFailure`, `ReturnType`, `StandardResult`, `StandardSchema`, `Uint8Array`, `ValidateMode`, `WebhookHandler`, `WebhookPayloads` were `<Name>Model` (the TypeScript client binds those names); they keep the spec's spelling.
  - The request-shape (`Input`) variant of a model is named from the model's spec name too, so it follows the same change: `EndpointModelInput` → `EndpointInput` (and its inline enum `EndpointModelInputKind` → `EndpointInputKind`), likewise for each of the 36 names above, while `Error`'s variant was and stays `ErrorInput` (the variant is named `<spec name>Input`, which no platform reserves, so it never takes `Model`).
  - A spelling that TypeScript told apart with a number is named by the native rule: `error` beside `Error` was `Error_2`, and is `ErrorModel2`. A spec name `Error_` is normalized like `pet_owner` (underscores dropped): `ErrorModel`, not `Error_`.
  - When two models want one name, a spec name that IS its native name claims it first, then a PascalCase spec name, then any other spelling; the later ones take `2`, `3`, …, whatever order the spec declares them in. **Swap:** a spec that declares both `X` and `XModel`, where `X` is a name the printers write (`Hashable`, `CodingKeys`, `Json`, …) or a platform type that TypeScript does not suffix (`AnyObject`, `Bool`, `Button`, `Byte`, `Calendar`, `Char`, `Character`, `Collection`, `Color`, `Comparable`, `Data`, `Decimal`, `Dictionary`, `Double`, `Float`, `Image`, `Int`, `Int64`, `Iterable`, `List`, `Locale`, `Long`, `Never`, `Nothing`, `Notification`, `Optional`, `Pair`, `Protocol`, `Result`, `Self`, `Sequence`, `Short`, `Task`, `Text`, `Throwable`, `TimeZone`, `Triple`, `Type`, `Unit`, `View`, `Void`), had `X` → `XModel` and its own `XModel` → `XModel2`; now `XModel` keeps `XModel` and `X` is `XModel2`, so the two names trade places (rename in two steps, above). For a name TypeScript suffixed (`Error`, `Date`, …) nothing swaps: `Error` was `Error_` and is now `ErrorModel2` beside a spec `ErrorModel`.
  - Inline types named after a renamed model follow it (`Error_Status` → `ErrorModelStatus`).
  - A `naming.model` rename is the native name too.

  **Breaking only for names that did not build on Android ([#4974](https://github.com/pyreon/pyreon/issues/4974)).** A type or component name is shortened when the longest class file Kotlin writes for it would exceed 255 bytes (UTF-8): `<Name>$$serializer.class` for a struct (237 bytes left for the name), `<Name>$Companion.class` for an enum or union, `<Union>$<Case>.class` for a union's case, `PyreonZodSchema_<Name>Value$Companion.class` for a native module's model (218 bytes), `<File>Kt$<Name>$1$1$1.class` for a data component and six levels for a mutation, where `<File>Kt` is the module's file class, so a long tag leaves less room. The longest prefix that fits is kept, with a digest of the whole name. Every name that fits keeps its spelling, so nothing that built changes; the names that change could not be compiled for Android (`kotlinc`: "error while writing … .class"), but the same shortened name is used in Swift, where they did build. A stream component compiles to no class and is never shortened. Not handled: a tag so long that its file class leaves no room for any name (over about 220 bytes).

  **Native modules (`target: 'multiplatform'`):**

  - `<Op>Data`, `<Op>Mutation` and `<Op>Stream` are typed `(props) => VNodeChild` with `children` returning `VNodeChild`, so `<ListItemsData>{(data) => …}</ListItemsData>` typechecks; drop any `@ts-expect-error` you added. A `children` that returned something other than a renderable value is now a type error. The lowered Swift and Kotlin are byte-identical ([#4952](https://github.com/pyreon/pyreon/issues/4952)).
  - A read whose response is an inline object names it once, `export type <Op>Response = { … }` (a new export). Written twice, the native compiler matched the two positions to different same-shape structs when a mutation in the module had a body and result of that shape, and the module compiled on neither platform.
  - A union field's schema in the module accepts every member: one schema when the members validate alike (the same `$ref` twice is that object, strings and string enums `string()`, numbers and integer enums `number()`), otherwise a `union(…)` of them. It was `string()` for every union, and the WEB build of the module validates its responses with that schema, so every valid object, number or integer-enum value was rejected there. Natively a `union(…)` field is dropped from the schema struct with a warning; such a field is typed `Any` by the native compiler anyway (next item).
  - The verifier names every field the native compiler typed `Any` in a `Codable` struct / `@Serializable` class, read from the EMITTED Swift / Kotlin: a `oneOf` / `anyOf` of different shapes (an inline discriminated union included) and free-form JSON, which neither platform decodes and which the compiler types `Any` without a warning. Each is a "does NOT compile" warning: the module is `broken` and `--strict-native` fails, with or without `swiftc` / `kotlinc` installed. Before, a machine without a toolchain reported such a module `lowers`, so a project that used `--strict-native` with one (which never built natively) now fails there. A union the compiler collapses to one type (a string or a `uuid` string, a string or a string enum, the same `$ref` twice, two integer enums) builds and is not reported. The `native-free-form-json` note is unchanged.
  - A compile that ran and succeeded outranks every fatal warning it could have caught (still reported): a module `swiftc` / `kotlinc` compiled is no longer `broken` on a prediction it disproved. A warning about what the stub `kotlinc` cannot check ("does NOT compile on the real build", the kotlinx.serialization plugin's) still counts.
  - The native compiler's own "… so the build fails" (an imported hook it cannot lower) is now a fatal warning; it was read as informational.
  - New `nativeAuth: { bearer: { from, store, token } }`: every native module's client is written `createHttp({ …, use: [bearer(() => useAuth().store.token())] })`, importing the app's `@pyreon/store` store from `from` (a path relative to the project root; a package or alias specifier is refused, since Lathe compiles that file), which `@pyreon/http`'s native plugin lowers; `lathe generate` verifies the modules compiled WITH that store, and checks the token read against the store as the store plugin declares it: a store hook `from` does not declare with `defineStore`, a token it does not declare, or one that is not a string (`string | null` / `string | undefined` are accepted: the runtimes take `() -> String?`) is a named "does NOT compile", with or without a toolchain. Under `nativeAuth` a streaming operation stays web-only, named in the reach report (the native stream runtime does not apply client middleware). Without the option nothing changes. `@pyreon/config`'s `LatheSection` gains the same key ([#4952](https://github.com/pyreon/pyreon/issues/4952)).
  - `verifyNative` takes a fourth argument, `{ warnings, project }` (the caller's own warnings per module, and the app files the modules import); `resolveNativeCompiler` takes `{ nativeAuth }`.

  **Every target:**

  - `filters` keeps the models an included operation's ERROR responses and stream event reference: a filtered client imported an `Error_` that `schemas.ts` did not export, and did not typecheck ([#4952](https://github.com/pyreon/pyreon/issues/4952)). `naming.model` now renames those references too (it left an error body naming the old model), and `operationTypes` (exported from `@pyreon/lathe/core`) now lists error bodies and the stream event.

  `@pyreon/mcp`'s API reference for lathe is regenerated from the manifest.

- [#4999](https://github.com/pyreon/pyreon/pull/4999) [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference now says `openingWindows` and `SpecialHours` in `@pyreon/schedule`, and `openingWindows` from `@pyreon/schedule/fp`, were added in 0.55.0, the first release that has them. Before, it said 0.53.0, which was the default for every entry. The manifests of `@pyreon/calendar`, `@pyreon/money`, `@pyreon/schedule` and `@pyreon/upload` now let an entry set its own `since` instead of always getting the package default (0.53.0, the version each package was first published at). The entries added since 0.55.0 (`applyDocumentAttrs` and `prepareDocumentAttrs` in `@pyreon/head`, `CommandError` and `palette.retry` in `@pyreon/command`, `preferredLocales` and `matchLocale` in `@pyreon/i18n`) now carry `since: 'next'`, which the Version PR replaces with the version being released.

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

- [#4962](https://github.com/pyreon/pyreon/pull/4962) [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load ([#4958](https://github.com/pyreon/pyreon/issues/4958)).

  - Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has; a message from a page the host has replaced (for example from its `pagehide` handler) is dropped.
  - **No existing build changes.** androidx.webkit is a use-gated, degradable opt-in: `pyreon-native wire` adds the `native/kotlin-webview` sources, `androidx.webkit:webkit:1.18.0` and an R8 keep rule (through `pyreon-native.dependencies` and `pyreon-native-rules.pro`) only to an app whose source uses `<WebView>` (an import, a JSX element or a call, not a word in a comment or string), and only when its app module will have the artifact. An app module from create-multiplatform 0.54 or earlier, which does not read `pyreon-native.dependencies`, keeps building exactly as before: `wire` leaves the sources out, exits 0, and prints a warning with the lines that bring the document-start bridge in (`implementation("androidx.webkit:webkit:1.18.0")` in `dependencies { }`, `proguardFile("pyreon-native-rules.pro")` in the release build type; androidx.webkit 1.18 needs compileSdk 33 and minSdk 24, which every create-multiplatform app exceeds). Without them the bridge is defined after the page started and announced with `pyreonready`.
  - `pyreon-native wire` decides whether an opt-in capability is used from the app's code (oxc parse), not from the word appearing anywhere in `src/`. A Gradle artifact the app module declares itself now counts as present.
  - The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script inserted at the start of its `srcdoc` (after the doctype), so the iframe's `srcdoc` attribute is no longer equal to the `html` prop. Under an app Content-Security-Policy without `'unsafe-inline'` that script is blocked like the page's own inline scripts; the bridge then arrives on load and is announced with `pyreonready`.
  - Where it can only appear after the page started, every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
  - `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (the last 256) and send them in order on `pyreonready`, or, for a host from before that event, on the page's DOMContentLoaded / load or the next `emit`. The new `onReady(callback)` runs `callback` right after. `WEB_HOST_READY_EVENT` exports the event name.

- Updated dependencies [[`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`8c13441`](https://github.com/pyreon/pyreon/commit/8c13441a02d6e494daf6febc1485710ee8b63d22), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`eece358`](https://github.com/pyreon/pyreon/commit/eece3582648ef9d8d0c23f5e678cf0455f27b6a9), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59)]:
  - @pyreon/compiler@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/lathe@0.56.0

## 0.55.0

### Patch Changes

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4887](https://github.com/pyreon/pyreon/pull/4887) [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Page markup can no longer stand in for the server-to-client hand-over globals.

  In a browser, an element with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`, `<object name>`, `<img name>`) makes the global `X` resolve to that element or frame when no script assigned it (named access on Window). On a page whose inline script was not written, `<div id="__PYREON_LOADER_DATA__">` and its siblings were taken for server data or for a bridge function:

  - `@pyreon/zero`: `startClient` took the element for server loader data, skipped the initial loader run, and rendered the page without its data. It now runs the loaders.
  - `@pyreon/server`, `@pyreon/zero`: `startClient` and zero's islands runtime called an element shadowing `__PYREON_HYDRATE_STORES__` (no `@pyreon/store` on the page), throwing "is not a function". The bridge is now called only when it is a function.
  - `@pyreon/router`: `hydrateLoaderData(router, data)` applies only an object literal (prototype exactly `Object.prototype`) and returns whether it did. A null-prototype object is refused: a cross-origin frame's WindowProxy reports prototype `null` and throws SecurityError on the first key read, which stopped the app from starting. Its `data` parameter is now `unknown`, so pass `window.__PYREON_LOADER_DATA__` as it is; `?? {}` does not catch an element.
  - `@pyreon/store`: `hydrateStores(data)` ignores anything that is not an object literal. Its parameter is now `unknown`.
  - `@pyreon/styler`: the sheet calls the per-request SSR scope slot only when it is a function, so `reset()` on the client no longer throws on such markup.

- [#4789](https://github.com/pyreon/pyreon/pull/4789) [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh. `@pyreon/compiler` depends on `@jridgewell/sourcemap-codec` ^1.6.0, `@pyreon/table` and `@pyreon/feature` on `@tanstack/table-core` ^9.3.1, and `@pyreon/mcp` on `zod` ^4.6.7.

  New `create-zero` apps install `@tanstack/query-core` ^5.107.1, `@tanstack/virtual-core` ^3.19.11, `zod` ^4.6.7, `vite` ^8.3.7, `oxlint` ^1.93.0 and `oxfmt` ^0.78.0. The `@tanstack/table*` range it would write moved from the v8 line to ^9.3.1, which is the major `@pyreon/table` is built on. New `create-multiplatform` apps install `oxlint` ^1.93.0, `oxfmt` ^0.78.0, `typescript` ^6.0.3 and `vite` ^8.3.7.

- [#4874](https://github.com/pyreon/pyreon/pull/4874) [`11b766d`](https://github.com/pyreon/pyreon/commit/11b766dc2f86e2a64d302618b562462998ec71aa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs drift fixes ([#4307](https://github.com/pyreon/pyreon/issues/4307)), plus a new `pyreon doctor` doc-claims check.

  - cli: the doc-claims gate reports `doc-claims/unknown-document-format`: a `render(x, '<format>')` example in a docs page, README or package manifest whose format `@pyreon/document` does not register (neither an `OutputFormat` literal nor registered with `registerRenderer` in the same example).
  - connector-document: the README and manifest quick start render Markdown with `'md'` (`'markdown'` rejects with "No renderer registered").
  - document: the docs no longer describe the renderers as vendored into a ~14 MB `lib/`. Since 0.52 the four engines are optional peers, and the default PDF font comes from the installed `pdfmake`.
  - testing: the `expectSignal` JSDoc example and the testing guide count the first computation (`toHaveRecomputedTimes(2)` after one write).
  - flow / meta: the layout engine is built in. The docs no longer say elkjs lazy-loads, or that "ELK" ignores options.

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs drift fixes. lint: the VS Code `pyreonLint.preset` setting now lists every preset (`best-practices`, `readable` and `readable-strict` were missing) and actually reaches the language server, which uses it for files with no `.pyreonlintrc.json` (a project's own config still wins); before, the setting was never sent. mcp: the missing-catalog message says `bunx @pyreon/atlas scan` (an unscoped `bunx atlas` runs an unrelated npm package). loom: the cycles view says what the detector checks (declared `dependencies` + `peerDependencies`), not "runtime imports". code: the size note matches the measured figure (about 131 KB gz, at parity with `@uiw/react-codemirror`). document-primitives / connector-document: `DocHeading` takes `level="h1"`…`"h6"`.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78), [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`c5dab5e`](https://github.com/pyreon/pyreon/commit/c5dab5e4f4e9aa5e9c3154300f07151286d1a104), [`7270be8`](https://github.com/pyreon/pyreon/commit/7270be81c1c2db7bb27c74f4f9c1016eb9fc0382), [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/compiler@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/lathe@0.55.0

## 0.54.0

### Minor Changes

- [#4289](https://github.com/pyreon/pyreon/pull/4289) [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `migrateReactCode` (MCP `migrate_react`, `pyreon check --fix`, `pyreon doctor --fix`) now produces Pyreon that updates. Reads of `useState` / `useMemo` values become `count()`. Setter calls become `count.set(v)` / `count.update(fn)`, and a setter passed as a value becomes a value-or-updater function. `useReducer` becomes a signal plus a `dispatch`. A body-level `const` derived from state becomes a `computed`, and a `return` that reads state outside JSX becomes an accessor. `memo` / `forwardRef` are really unwrapped, and the ref arrives as `props.ref`. `useRef(value)` becomes `{ current: value }`, not a signal. `createRoot(el).render(app)` becomes `mount(app, el)`, `<Fragment>` becomes `<>`, and `useNavigate` / `useParams` / `Link` / `Outlet` map to `@pyreon/router`. `dangerouslySetInnerHTML` and `onChange` on selects and checkboxes are left alone. References are resolved lexically, so shadowing locals are untouched. What cannot be converted safely stays in place with its React import and is listed in the new `MigrationResult.manual` (line and column in the migrated code, reason, suggestion). `migrate_react` lists those notes together with whatever `validate` still finds in the output, and `pyreon check --fix` / `doctor --fix` report them as `not-migrated` findings.

  When two planned rewrites overlap, `migrateReactCode` now throws `[Pyreon] migrateReactCode: two rewrites overlap at offset N` instead of silently dropping one, and `diagnoseError` (MCP `diagnose` / `explain_error`) explains that error: find the construct at that offset, convert it by hand, migrate the rest, and report the input.

### Patch Changes

- [#3899](https://github.com/pyreon/pyreon/pull/3899) [`597cdf7`](https://github.com/pyreon/pyreon/commit/597cdf7d050ea8782625e360054787aaf5addb3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Marks accept a column. `line(prices)`, `bars(values)` and the other single-channel marks take a `Float64Array` or `number[]` in place of an accessor, and `<PlotChart>`'s `data` is optional when every mark is a column (the chart has one row per index of the longest column). A column resolves with an indexed read rather than a function call per row, and a plain `number[]` of the chart's length whose entries are all numbers or `NaN` is used as the series without a copy (a typed array, a short array or one holding an infinity is copied once). Against uPlot 1.6 with the same `number[]` input, a 1M-point line now mounts in a statistical tie (14.9ms each, from 22.8ms), a 10k-point line is 1.14× behind (was 1.35×), and updates are 2–2.5× faster. New `Column` and `YChannel` types are exported from `@pyreon/charts/engine`. The native lowering does not read columns yet and warns on one.

  Faster `<PlotChart>` mounts. For a chart over 200 rows, both the accessible table and the canvas's spoken description (`aria-label`) are now BUILT after the first paint rather than before it; the canvas carries its title until then, and a server render still describes in full. The y-extent scan runs as a seed pass plus a bare min/max loop (V8 1.48 → 0.53ms over 1M values). The M4 decimation scan reads the scale and band constants once instead of per point (same arithmetic, bit-identical output; 16–18% faster on V8, 35–40% on JavaScriptCore). The generated Swift and Kotlin engines carry both engine changes. Measured on a 1M-point line mount: 22.8ms → 19.6ms.

  New `density` prop on `<PlotChart>` and `<Chart>`: `'fine'` (the default, two M4 decimation columns per CSS pixel) or `'device'` (one per device pixel, uPlot's trade: about half the points on a 1× display, a faster mount, and a measurably coarser noisy line). Web only; native warns and keeps the default.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4002](https://github.com/pyreon/pyreon/pull/4002) [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party runtime dependencies to their latest releases: `magic-string` 1.4.4 (compiler), the `@tanstack/query-*` packages 5.105.0 (query), `@tanstack/virtual-core` 3.19.8 (virtual) and `@modelcontextprotocol/sdk` 1.32.2 (mcp). These are patch and minor releases with no API changes on the Pyreon side.

- [#4756](https://github.com/pyreon/pyreon/pull/4756) [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - User-facing commands are scoped: `pyreon add @pyreon/loom` / `@pyreon/atlas` print `npx @pyreon/loom …` / `npx @pyreon/atlas …`, the compiler's diagnostics say `npx @pyreon/cli upgrade`, and the MCP missing-catalog message says `bunx @pyreon/atlas scan`. An unscoped `npx loom` / `npx pyreon` runs whatever npm package has that name when ours is not installed locally. The doctor's `doc-claims` gate now checks the string text of published source for such commands, not only docs pages and READMEs.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#3946](https://github.com/pyreon/pyreon/pull/3946) [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<For>` SSR output is now about half as many DOM nodes for a typical list. A leading run of single-element rows (a table body, a list) no longer gets a `<!--k:KEY-->` comment before every row. Their keys travel once, space-separated, on the closing marker instead: `<!--/pyreon-for:k0 k1 …-->`. This covers component rows too, when the component renders one element: `<For>{(r) => <Row r={r} />}</For>` is classified by what `Row` returned, including compiled `_ssr` output and components that wrap another component. From the first row of any other shape (a fragment, an accessor such as the reactive-conditional component return, text, or an async or still-loading component), every row keeps its own marker as before, because those rows can span any number of nodes.

  The string renderer, the stream renderer and the compiled `_ssrForKeyed` fast path emit identical bytes. Hydration rebuilds the row table from both forms and still verifies every key before adopting anything. A list whose keys don't match is re-rendered, exactly as before. The previous format (a marker before every row) still hydrates, so a cached prerendered page keeps working after an upgrade.

  Measured on the 1,000-row hydration benchmark (real Chromium, n=60, the same session for both arms): Pyreon goes from 6.33 ms (a tie with Vue at 6.26 ms) to 6.11 ms, an outright first place (Vue 6.31 ms, CIs disjoint). The framework walk drops from 1.31 ms to 1.17 ms, and the browser's layout flush gets cheaper with fewer nodes to lay out. The HTML is smaller too.

  The server and client halves must be the same version. Every app already ships both from one build, and `@pyreon/*` releases as a fixed version group.

  The `runtime-server.for.keyMarker` dev counter now counts only rows that get their own marker, so it reads 0 for a plain table.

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

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `offline-and-installable-apps` pattern for `get_pattern`: per-mode offline behaviour, install prompt, update banner, persisted query cache, queued writes and their limits.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `get_pattern` takes a pattern's title from the frontmatter `title` and still serves its text starting with exactly one `# <title>` heading: the docs site renders the title itself, so pattern files no longer carry a body heading, and the loader adds one when the body has none (a body with its own heading is left as is).

- [#4661](https://github.com/pyreon/pyreon/pull/4661) [`2e9b71e`](https://github.com/pyreon/pyreon/commit/2e9b71e9c6735377511d152ada609c539fbca870) Thanks [@vitbokisch](https://github.com/vitbokisch)! - API reference: the `styled` entry lists the class-cache foot-guns (enumerating props in styles, calling a function prop to compute CSS, expecting a prop the styles read to update after mount).

- [#4558](https://github.com/pyreon/pyreon/pull/4558) [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Input that does not parse no longer gets a clean verdict.

  The detectors parse with an error-recovering parser, so on code they cannot read they found nothing, and "nothing" was reported as a pass. MCP `validate` answered `✓ No issues found` for an unclosed `<div>`, stray tokens, prose, empty input and, most often, code still wrapped in a markdown fence (the backticks parse as template literals, so the code became a string the detectors skipped).

  - `@pyreon/mcp`: `validate`, `explain_reactivity`, `migrate_react`, `migrate_pyreon` and the `componentSource` of `diagnose` / `explain_error` check the input first. A syntax error is the verdict (`✗ Syntax error at line L, column C: <message>`), with any findings from the part that parsed listed under it. A single surrounding markdown fence is stripped, the code inside is checked, and the result says so. Several fences or prose around the code, empty input, and `.vue` / `.svelte` filenames are reported as such. Output for valid input is unchanged.
  - `@pyreon/compiler`: new `findSyntaxErrors(code, filename)` in `@pyreon/compiler/analyze`, the shared "did this parse?" check, in the parse mode the filename names. `auditIslands` lists files that do not parse in `summary.unparseableFiles` and no longer reports a clean audit while there are any.
  - `@pyreon/cli`: `pyreon check` reports a file that does not parse as a `syntax-error` finding (non-zero exit), and `--fix` leaves it untouched.
  - `@pyreon/lint`: a file that does not parse gets one `pyreon-lint/parse-error` error and no rules run on it (it used to come back as "no problems").

- [#3953](https://github.com/pyreon/pyreon/pull/3953) [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three cases where native output failed to compile with no warning are fixed. All were found by compiling every package's documented `api[].example` through the real compiler and type-checking the result.

  - **A local with the same name as a prop** (for example `const edge = () => …` in a component whose props type has an `edge` field) is legal JavaScript but declares the same name twice on Swift (`invalid redeclaration of 'edge()'`). It now warns, naming the local, the prop and the fix.
  - **A helper wrapping a flow path builder** (`const curve = () => getBezierPath({…})`) was emitted on Swift as a function with no return type, so `curve().path` failed with `value of tuple type '()' has no member 'path'`. The helper is now typed. Plugin function lowerings can declare a `returns` type for this, and the five flow path builders do.
  - **A call to a Pyreon package function that nothing lowers** (`getSnapshot(model)`, `compose(…)`, `kinetic(…)` in a shape the lowering declined) was re-emitted verbatim, and the native build failed with `cannot find 'getSnapshot' in scope`. It now warns, naming the function and its package. The check reads the final emitted text, needs the source to call the name (a preset passed as a value does not count), and skips tags, hooks, web-only packages and anything an earlier warning already names. It also surfaces two documented fixtures (`feature-05`, `kinetic-03`) whose declined shapes had been silent.

  The documented `BaseEdge` example used the colliding name; it now uses `curve`, which also updates the generated reference and the MCP API reference.

- [#4123](https://github.com/pyreon/pyreon/pull/4123) [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Mount: components that receive a reactive prop are cheaper to set up. `makeReactiveProps` now builds the converted props object with a null prototype. On a plain `{}`, each per-instance getter forced V8 to mint a new hidden class per component; a null-prototype object skips that. The 2,047-component deep-tree mount went from 3.70–3.72 ms to 3.57–3.59 ms (two runs, interleaved arms, disjoint CIs).

  **Breaking:** a component that receives ANY reactive (compiler-wrapped) prop now gets a props object with no prototype, so `props.hasOwnProperty(…)`, `props.toString()` and `` `${props}` `` throw or misbehave there. This is inconsistent by design: a component whose props are all static still receives the plain object it was passed, so the same code can work at one call site and fail at another. Use `Object.hasOwn(props, key)` or `key in props`, and `String(props.x)`. Spread, `Object.keys`, `in`, JSON and descriptor copying (`mergeProps` / `splitProps`) are unchanged.

  The react, preact and vue compat layers restore `Object.prototype` on the props object once per component instance (in place, so reactive getters stay live), so third-party code written for those frameworks is unaffected. solid- and svelte-compat already pass the component a plain copy. `nativeCompat` components keep the Pyreon semantics.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4477](https://github.com/pyreon/pyreon/pull/4477) [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `<For>` row that reads a field of an item replaced under the same key is now caught before it ships.

  On the web, `<For each={todos} by={(t) => t.id}>` runs a row once per key. An update such as `todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))` keeps the key, so the row is kept and `{t.done ? …}`, `class={t.done ? …}` or `<Row todo={t} />` with `props.todo.done` keep showing the first value. iOS and Android redraw the row, so the same source was right on two targets and stale on the web.

  - `detectPyreonPatterns` has a new code, `for-stale-item-field`, so `pyreon check`, the MCP `validate` tool and the Reactivity Lens report it. It fires only when the file also replaces items under their key and the read field is one that update overrides. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so it is skipped.
  - `@pyreon/lint` has the matching rule, `pyreon/no-stale-for-item-field` (error in `recommended`, accepts `exemptPaths`). There are now 134 rules.
  - The `diagnoseError` catalog (the MCP `diagnose` tool) recognises the symptom ("my <For> row does not update").
  - The fix in each message: read the live value by key through a call (`isDone(t.id)`), which stays reactive on the web and lowers to a plain lookup on native, or give the field its own signal.
  - The `@pyreon/primitives` docs example now reads `done` by id.

- [#4211](https://github.com/pyreon/pyreon/pull/4211) [`bec92f0`](https://github.com/pyreon/pyreon/commit/bec92f01a4f6d56880d23d9798f12c64d0770f0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Validate tool arguments before they reach `git` or the filesystem. `explain_api_diff` and `lathe diff` reject a `<rev>:<path>` whose revision is not a git revision (one starting with `-` was parsed by `git show` as an option) and pass `--end-of-options` to `git`. `explain_api_diff`, `get_api_client` and `get_api_operation` now only read paths that resolve, through symlinks, inside the project root (the MCP server's working directory).

- [#4640](https://github.com/pyreon/pyreon/pull/4640) [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `detectPyreonPatterns` (MCP `validate`, `pyreon check`, `pyreon doctor`) catches two more documented "components run once" mistakes:

  - `props-early-return-conditional`: `if (props.loading) return <Skeleton/>` (or `return null`) at the top of a component body. The `if` reads the prop once, at mount, so a reactive prop never moves the component off its first branch. Use `<Show when={() => props.loading}>` or a returned accessor. It is a separate code from `static-early-return-conditional` because a single file cannot show whether the parent passes a reactive value; for a prop that never changes, silence the line with `// pyreon-lint-ignore props-early-return-conditional`.
  - `props-object-copy`: `Object.assign({}, props, …)` or `{ ...props }` in a component's setup scope copies the values, not the getters. Use `mergeProps` / `splitProps`. JSX spreads (`<div {...props}>`), copies inside JSX and copies inside handlers or effects are not flagged.

  MCP `diagnose` (`diagnoseError`) gains entries for both symptoms ("stuck on the skeleton", a props copy that never updates).

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d), [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6), [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e), [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60), [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5), [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6), [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c), [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69), [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`606d713`](https://github.com/pyreon/pyreon/commit/606d713f5265a250b078fb7481fec9c6262cca40), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`7b03ffe`](https://github.com/pyreon/pyreon/commit/7b03ffecb9471b38f37296771a1140d53a7131bb), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`529f472`](https://github.com/pyreon/pyreon/commit/529f472cdafb84f49090d7431d598f3dca5c9a11), [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989), [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1), [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`bec92f0`](https://github.com/pyreon/pyreon/commit/bec92f01a4f6d56880d23d9798f12c64d0770f0e), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/compiler@0.54.0
  - @pyreon/lathe@0.54.0

## 0.53.0

### Minor Changes

- [#3797](https://github.com/pyreon/pyreon/pull/3797) [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler`'s main entry is now TypeScript-free. Everything that parses with the TypeScript compiler API moved behind three new subpaths, so consumers that only need `transformJSX` (the Vite plugin's static graph, test harnesses, bundler integrations) no longer load `typescript`. **Breaking for direct importers — migrate the import path:**

  - `@pyreon/compiler/analyze`: `detectReactPatterns`, `hasReactPatterns`, `migrateReactCode`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `migratePyreonCode`, `AUTO_FIXABLE_PYREON_CODES`, `analyzeReactivity`, `formatReactivityLens`, `firesToCreationSiteFindings`, `mergeFireDataIntoFindings` (+ types)
  - `@pyreon/compiler/audits`: `auditTestEnvironment`, `auditIslands`, `auditSsg`, `auditNative`, `detectNativePatterns`, `auditContent` and the content-audit helpers, their `format*` helpers, `generateContext` (+ types)
  - `@pyreon/compiler/validate`: `analyzeValidate`, `emitSchemaSource`, `emitValidator`, `isEmittable` (+ types)

  The main entry keeps `transformJSX`, `transformJSX_JS`, `rocketstyleCollapseKey`, `scanCollapsibleSites`, `TPL_HOLE_ATTR`, `transformDeferInline`, the Plain Mode functions, the fs-route convention and island naming. `@pyreon/compiler/diagnose`, `/plain` and `/fs-route-convention` are unchanged.

  `transformClientDirectives` (`hydrate="…"` attribute lowering) is removed: nothing in the repo used it. `@pyreon/vite-plugin` now loads its validator rewriting, the islands doctor-lite and the `.pyreon/context.json` scanner lazily, only when those features run. `@pyreon/cli`, `@pyreon/mcp`, `@pyreon/lint` and `@pyreon/atlas` import from the new subpaths.

### Patch Changes

- [#3826](https://github.com/pyreon/pyreon/pull/3826) [`94de126`](https://github.com/pyreon/pyreon/commit/94de1260f6a345d26ba3ab4a25a6195c521410f7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Regenerated the `atlas verify-browser` API reference entry (interaction side-effect guard and `navigated-away` reporting).

- [#3789](https://github.com/pyreon/pyreon/pull/3789) [`4183200`](https://github.com/pyreon/pyreon/commit/4183200e01caee643d90b3494ad37a70991a7d3c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rewrite the bundled `multiplatform` pattern against the real capability matrix (first-party `@pyreon/charts` renders natively, `useQuery`/`useStream` lower natively while `useMutation`/`useInfiniteQuery` do not, the correct `get_api({ package, symbol })` shape) and add a reality test that cross-references every pattern's `@pyreon/*` packages, subpath imports and MCP tool names with the workspace and the real tool registry.

- [#3824](https://github.com/pyreon/pyreon/pull/3824) [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the multiplatform (PMTC) project audit out of the web compiler and into the native one, and make the web-only package map exist exactly once.

  **Breaking (`@pyreon/compiler`, 0.x minor):** `auditNative`, `detectNativePatterns` and the `Native*` types are no longer exported from `@pyreon/compiler/audits`. Import them from the new `@pyreon/native-compiler/audit` subpath instead. The web compiler no longer carries a second generated copy of the web-only package map; `@pyreon/native-compiler` owns it (`src/web-only-packages.ts`) and the parser's import warning and the audit both read that one set. The diagnose catalog gained an entry that names the new location when an importer hits the old one.

  **`@pyreon/native-compiler`:** new `./audit` subpath exporting `auditNative` and `detectNativePatterns`. It is deliberately a separate, light entry: it needs only `oxc-parser` and the package map, so it does not pull the Swift/Kotlin emitters. It parses with oxc (what PMTC itself uses); a file oxc cannot parse is skipped, where the previous TypeScript-API parser recovered from syntax errors.

  **`@pyreon/cli`:** `pyreon doctor` `native-audit` gate now loads the audit lazily from the optional peer `@pyreon/native-compiler`. When it is not installed the gate SKIPS with an install hint (never a crash, and its category is excluded from the score rather than counted as 100).

  **`@pyreon/mcp`:** `validate` loads the native detector lazily from the optional peer. When absent, a snippet that imports `@pyreon/primitives` still gets the React and Pyreon checks, and the response says the native checks were skipped and how to install them.

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Audit islands within the nearest application package, support flat projects and author source directories, and retain explicit workspace audits. Cancel deferred dev audits and context regeneration on server close or replacement so closed Vite servers cannot keep scanning or writing files. Update diagnostic guidance and generated API documentation.
- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5), [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424), [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4), [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`2bd121d`](https://github.com/pyreon/pyreon/commit/2bd121de2308305d634b4ae5bd7db7209fe76cac), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/compiler@0.53.0
  - @pyreon/lathe@0.53.0

## 0.52.0

### Minor Changes

- [#2746](https://github.com/pyreon/pyreon/pull/2746) [`ebeb330`](https://github.com/pyreon/pyreon/commit/ebeb330b6066f219644d266e1757717a691a843c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Verify findings are structured — catalog `version: 2`.**

  A finding was a prose sentence. An agent handed `"hydrateRoot threw: Cannot read properties of undefined"` could say what was wrong and never say what KIND of wrong it was — the only thing to branch on was a string free to be reworded in any release.

  Every finding is now `{ code, message, fix? }`:

  ```
  ✗ button--empty
      a11y [missing-accessible-name]: missing accessible name: "label" is empty
        → Give "label" a non-empty value, or an aria-label if the text is decorative.
  ```

  - **`code`** is a stable identifier for the CLASS of failure — `mount-threw`, `hydrate-threw`, `hydrated-dom-differs`, `reactive-nodes-retained`, `missing-accessible-name`, and one for every reason a check did not run (`browser-only`, `no-dom`, `no-gc-hook`, `no-ssr-renderer`, `not-run`, `nothing-to-check`). Permanent once shipped: a reworded message is a patch, a renamed code is a breaking change.
  - **`fix`** names the one concrete thing to change, and travels WITH the finding rather than in a lookup table a consumer has to know to consult — so the agent guide, the MCP tools and `atlas verify --json` all carry the actionable half without a second call. Absent when no single next step exists, rather than invented.

  **Fixes a silent drop the change exposed.** Both the catalog renderer and the MCP surface collected findings from a hand-written list of five check names. `ssrParity` was added as a sixth and neither list learned about it — so a hydration failure was recorded in the catalog, marked the scenario failed, and then vanished from the agent guide, the llms text and the MCP tools: the surfaces an AI assistant actually reads. Both now derive from the verdict itself, which cannot go stale. `CHECK_KEYS` moved from `plugins/registry` down to `core/types`, beside the type it enumerates, so `core` can use it without importing upward.

  **`@pyreon/mcp` refuses a stale catalog** rather than rendering blanks. At v1 findings were strings; reading one with v2 code yields `undefined` for every finding, so a component's failures display as empty — silently wrong, to a reader that cannot tell a blank is anomalous. The loader now checks the version and names the fix (`re-run atlas scan`).

- [#2751](https://github.com/pyreon/pyreon/pull/2751) [`c000667`](https://github.com/pyreon/pyreon/commit/c0006673ffb70e9a23ca08076a94a5760526f2df) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`get_api` now answers for `@pyreon/a11y` and `@pyreon/rich-text`.** Both had manifests and ZERO api-reference entries, so an agent asking about them got nothing — 53 packages were served, not 56. A manifest is the docs pipeline's INPUT; an api-reference entry is what an agent can retrieve, and nothing connected the two. Adding their marker pairs generates 7 and 3 symbols respectively from the manifests they already had.

  `check-mcp-docs` now gates that: a package with a manifest that `get_api` cannot answer for is a failure, with the marker-pair fix printed. It checks reachable KEYS rather than markers, because a package may legitimately be served by hand-written entries (`@pyreon/i18n` is) and demanding a marker would force a migration the pipeline makes optional.

  **`check-doc-claims` gained 7 claim sites (23 → 30)**, covering counts that had rotted precisely because nothing watched them: the MCP tool count (CLAUDE.md said 18, actual 19), manifest coverage ("52 of 65 published packages", actual 56 of 75), the manifest-exempt count (13, actual 19 — the six `native-*` packages joined the list), and three claims in `@pyreon/primitives`' README.

- [#3688](https://github.com/pyreon/pyreon/pull/3688) [`c41314d`](https://github.com/pyreon/pyreon/commit/c41314da54f7217a4a63cd0d6ec07583fd431001) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streams, contract diffs and MCP for generated API clients.

  - `@pyreon/http/stream` — Server-Sent Events and NDJSON over any transport: `openEventStream` / `openNdjsonStream` (typed, validated events; `Last-Event-ID` reconnection with backoff; cancellation that closes the socket; POST bodies and auth headers, which `EventSource` cannot send), the bare `readEventStream` / `readNdjson` parsers, and `streamHeaders`.
  - `@pyreon/query` — `useStream(source, options)`: any async-iterable stream as signals (`events` / `latest` / `status` / `error`, `abort` / `restart`), re-opened when a tracked input changes, aborted on unmount.
  - `@pyreon/lathe` — operations that stream (`text/event-stream`, NDJSON, or the new `streams` config) generate `<op>Stream` and `use<Op>Stream` for every client; `lathe diff <before> <after>` renders the client-contract diff of two specs, surfaces or git revisions as text, a Markdown PR comment, GitHub annotations or JSON, naming the generated symbols each change reaches; the new `mcp` plugin emits every operation as an MCP tool definition. `api-surface.json` now records each operation's stream, module, summary and generated symbols (non-diffed metadata). Fixes: `application/stream+json` was parsed as one JSON document; axios `responseType: 'stream'` returned a Node `Readable` (now uses axios's fetch adapter); the axios client emitted an unused `devResponse` (TS6133 under `noUnusedLocals`); a stream-only operation no longer gets a `useQuery` over a one-shot body.
  - `@pyreon/mcp` — `get_api_client`, `get_api_operation` and `explain_api_diff` serve the project's generated API client to assistants.
  - `@pyreon/config` — `lathe.streams` and the `mcp` plugin name.
  - Stream mocks: a generated mock for a streaming operation answers with a real SSE / NDJSON body (three fixture events with ids; an SSE mock resumes after `Last-Event-ID`), and an operation offering JSON and a stream is mocked by `Accept`. `@pyreon/http/mock` routes gain `accept` and a computed `body: (call) => string`.

- [#3522](https://github.com/pyreon/pyreon/pull/3522) [`fb15336`](https://github.com/pyreon/pyreon/commit/fb15336bdf8eb20b7918ed390f798726ee7c72b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Paginate the `get_anti_patterns` index. The catalog reached 383 entries, where the one-line-per-entry index crossed the 12,000-token single-response boundary its own budget test guards — so every PR that added an entry failed a test about a file it had not made worse. The index now returns 240 entries per page, names the next page in a footer, and takes a `page` argument; an out-of-range page clamps rather than answering empty, and paging is a split, so every entry still appears on exactly one page. Drill-in by `name` and `category` is unchanged.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3712](https://github.com/pyreon/pyreon/pull/3712) [`625c2f5`](https://github.com/pyreon/pyreon/commit/625c2f5877f2b0eb64f86a8509255d50a8a20219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `atlas verify-browser` no longer depends on `pngjs` or `pixelmatch`. Snapshot comparison runs on Atlas's own PNG decoder (the 8-bit truecolor / truecolor+alpha shapes Chromium screenshots use, with every chunk CRC and scanline filter checked) and its own perceptual diff (the same YIQ metric and anti-aliasing detector). Verdicts are unchanged: the diff is held byte-identical to pixelmatch 7.2.0 — count and diff image — by a differential corpus of real Chromium screenshot pairs plus 400 seeded synthetic pairs recorded before the dependencies were removed.

  A failing snapshot now also writes `<id>.diff.png` beside `<id>.actual.png`, marking the differing pixels in red. A baseline an image optimizer re-encoded (palette, 16-bit, sub-byte depths, interlaced) is refused with a message naming the cause instead of being decoded approximately — delete it and re-record with `--update-snapshots`.

- [#2728](https://github.com/pyreon/pyreon/pull/2728) [`073b3ae`](https://github.com/pyreon/pyreon/commit/073b3aed6389ee23de5e555d7da640d94c88ccf8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the SSR-parity verify check — does each scenario survive `renderToString` + hydrate?

  A hydration mismatch is the framework's own first-class bug class: the SSR↔hydration differential fuzz found six shipped instances, every one a cursor misalignment where the server's HTML and the client's expectation disagreed about how many DOM nodes a construct occupies. None of Atlas's other checks could see it — `interaction` mounts on the client and never renders on a server, and `snapshot` photographs one render, so a build that is consistently wrong photographs consistently. Every scenario a catalog already has now becomes a parity test at zero authoring cost.

  **Two oracles, because one is not enough.** The runtime's own mismatch channel must report nothing, AND the hydrated DOM must equal a fresh client mount. The second exists because the first can agree on broken — an SSR pass and a hydrate pass reaching the same wrong DOM produce zero mismatches, and only an independently-built third instance reveals it.

  `VerifyVerdict` gains a sixth check, `ssrParity`. Consumers reading the catalog's verdict shape see one more field; `verify-browser` carries the node-side verdict through rather than recomputing it.

  **Honest limits, stated in the source rather than discovered later.** The check is BLIND to `typeof window` branching: both renders happen in one process with DOM globals installed so components can mount at all, so the "server" pass sees a browser too and the two sides agree. What it does catch is non-deterministic renders (`Math.random()`, `Date.now()`, per-render ids), components that throw only under `renderToString`, and the framework's own cursor-misalignment class. It skips with a reason when `@pyreon/runtime-server` is not installed, since a component library with no SSR story is a legitimate project.

  Verified end to end, not just unit-tested: against the 43-scenario workshop catalog it reports 43 passes, and perturbing a real component to render non-deterministically moves the scan to 39 verified / 4 failing with a source-anchored finding (`text at root > button > reactive: expected 12, DOM had 11`).

- [#3428](https://github.com/pyreon/pyreon/pull/3428) [`7afa39c`](https://github.com/pyreon/pyreon/commit/7afa39c748f332c9717b76aa602c0685824d9cb9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - chore(deps): clear five known advisories that were fixable within existing ranges

  `bun audit` reported 7 advisories (4 high, 3 moderate) reachable from published
  packages. Five are patch bumps inside the ranges already declared, so this is a
  lockfile-only change:

  - `js-yaml` 3.15.1 -> 3.15.2 and 4.3.1 -> 4.3.2 (2 high — `maxTotalMergeKeys`
    does not limit CPU use for empty merge sources). Reached via
    `@pyreon/lathe > gray-matter`, and via `@changesets/cli` on the dev side.
  - `hono` 4.13.0 + 4.13.5 -> 4.13.7 (3 moderate — `toSSG()` path traversal,
    unbounded `parseBody()` nesting, query-parser cache-key differential).
    Reached via `@pyreon/mcp > @modelcontextprotocol/sdk > @hono/node-server`.

  Two remain and are NOT fixable this way: `image-size` (2 high, DoS via infinite
  loops in the ICNS and JXL/HEIF parsers) is fixed only above 2.0.2, and
  `pptxgenjs@4.0.1` pins `^1.2.1`. Forcing it with an override would break that
  declared range. Exposure is limited — `pptxgenjs` is an OPTIONAL peer of
  `@pyreon/document`, so only consumers who opt into pptx export resolve it at all.

- [#3768](https://github.com/pyreon/pyreon/pull/3768) [`ddf1cd6`](https://github.com/pyreon/pyreon/commit/ddf1cd6ab111ea756a2f76a524a1e2bc5c576e90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bound Google Fonts self-hosting to one 60-second download budget covering CSS and every font response body. Abort stalled requests, report the deadline, and use the existing CDN fallback so an unavailable provider cannot leave a build waiting indefinitely. Clear the deadline after completion and keep partial downloads out of the cache.

  Update the MCP API reference with the font download and fallback contract.

- [#3677](https://github.com/pyreon/pyreon/pull/3677) [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` is now a member of the compiler's canonical primitive set. It was lowered on both targets but missing from `CANONICAL_PRIMITIVES`, so an `<Audio>` the emitter could not read (a non-literal `src`) fell through to generic emit with no warning, while the same `<Video>` warned. A new test checks that the set matches `@pyreon/primitives`' exports, and the per-primitive typecheck suite now compiles `<Audio>` and `<Video>` too (it had pinned the count at 15).

  Docs: the primitive count, which had drifted to 15, 16 and 18 in different places while the package exports 17, is corrected everywhere and now checked by `check-doc-claims`. The primitives manifest fixes `<Scroll>`'s prop name (`axis`, not `direction`) and the `<Link>`, `<Layer>` and `<Modal>` descriptions, and notes that `justify`/`wrap` and `<Link external>` are ignored on iOS and Android. The `prefer-canonical-primitive` lint message no longer quotes a count.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart handle's `dispatch` (ECharts' `dispatchAction`) is now one pure reducer, `applyChartAction`, and it runs on web, iOS and Android.

  - New actions: `takeGlobalCursor` (arm the area brush) and `brush` (set or clear its areas).
  - A dispatched `brush` fires `onBrushSelected`, as a drag does.
  - On native, `createChartHandle()` lowers to a `PyreonChartHandle`. A bound `PlotChart` reads and writes its fields, and `handle.dispatch({ ... })` with an inline action object lowers too.
  - Fixed: a `PlotChart` with `selectedMode` under a zoom window no longer fails to compile on native.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3555](https://github.com/pyreon/pyreon/pull/3555) [`d3fa2c6`](https://github.com/pyreon/pyreon/commit/d3fa2c6275d6648a8aff13c6638cf203c6694db9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The shared canvas host gains `enterDuration`, `enterDelay`, `updateDelay`, `enterEasing` and `updateEasing`, with ECharts' easing table (an entrance of 1000 ms `cubicOut` and an update of 300 ms `cubicInOut` read as ECharts' defaults).

  Fixed on the way: a redraw whose content equalled a running tween's target cancelled the tween.

- [#3753](https://github.com/pyreon/pyreon/pull/3753) [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh to latest. `@pyreon/dnd` moves to `@atlaskit/pragmatic-drag-and-drop` 4 and `-hitbox` 3 (the auto-scroll adapter already required core 4, so v3 core would have been installed twice). Runtime deps of the other packages move to their latest in-major releases (`oxc-parser` 0.152, `magic-string`, `@tanstack/query-*` 5.104, CodeMirror, tiptap, `yjs`, `sharp`, `vite`, …).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3735](https://github.com/pyreon/pyreon/pull/3735) [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An int64 id can be passed back as a parameter without converting it. `@pyreon/http` accepts a `bigint` for a path, query (scalar, array or object), header and cookie parameter and writes its exact decimal digits. A query key holding one now hashes: `endpoint.key()` / `endpoint.query()` / `toQueryOptions` store its digits, because `JSON.stringify` (and so `@pyreon/query`'s key hash) throws on a bigint, which used to make the whole query fail before it fetched.

  Under `int64: 'bigint'`, `@pyreon/lathe` types every int64 path / query / header / cookie parameter `bigint | number` (it was `string | number` for a path parameter and `string` for the rest). This covers the `pyreon`, `fetch`, `axios` and `ky` clients. The `fetch` / `axios` / `ky` runtimes widen their parameter types the same way and emit the same key normalisation. In default mode the output is unchanged.

  The `@pyreon/http` browser suite can now run in WebKit and Firefox as well as Chromium (`test:browser:engines`), and it compares every lossless-JSON layer an engine supports against the others.

- [#3735](https://github.com/pyreon/pyreon/pull/3735) [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `int64: 'bigint'` — OpenAPI `format: int64` without precision loss, end to end. The default (`'number'`) is unchanged and its output byte-identical; the `int64-precision` note now names the option.

  Under `'bigint'` an int64 field is a `bigint`: its schema widens a safe integer (`preprocess(…, bigint().min(1n))`, for `@pyreon/validate` and zod alike), every other number reads back a bigint as the double `JSON.parse` would have produced, and the client decodes and encodes JSON losslessly — `@pyreon/http/json` on the `pyreon` client, an emitted copy of the same codec on `fetch` / `axios` / `ky` (held identical by a differential test). Error bodies, SSE / NDJSON events, mock fixtures (bigint literals) and faker factories follow. The contract surface names the type `int64`, so an `int32` → `int64` change is reported as breaking.

  `responseValidation: 'off'` (for the client, or for an operation whose response carries an int64) is refused under `'bigint'` — validation is what widens a small id. Int64 path / query / header parameters travel as text. Web only: PMTC has no bigint, so the native modules keep the platform integer and a new `int64-native` note says so (Kotlin's `Int` is 32-bit). `@pyreon/config` gains the matching `lathe.int64` key; `@pyreon/mcp`'s API reference documents `losslessJson`.

- [#3684](https://github.com/pyreon/pyreon/pull/3684) [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Regenerated API reference for `@pyreon/http` (typed endpoint input, `responseType`, `queryStyle`, `keyScope`, literal-colon paths), `@pyreon/query` (`useQuery` select generic) and `@pyreon/lathe` (native compile verification, `validate` option).

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#3355](https://github.com/pyreon/pyreon/pull/3355) [`c925da5`](https://github.com/pyreon/pyreon/commit/c925da5d168a76fbd504cdd1f59ffd898f33cdfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `get_anti_patterns` compact index clamps a title longer than 120
  characters on a word boundary and marks it with `…`; `name` lookup strips a
  trailing `…`, so any fragment copied from the index still resolves. The
  catalog's titles carry the whole claim and had pushed the hook-free index to
  its 12,000-token single-response boundary (12,005 with one more entry), where
  no new anti-pattern could be filed. Chosen over pagination so the discovery
  path stays one call.

- [#3309](https://github.com/pyreon/pyreon/pull/3309) [`dd49fb7`](https://github.com/pyreon/pyreon/commit/dd49fb7aa26a719a201d3f92405d8f77b748ba6f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `get_changelog` rendered a changeset body's own markdown headings at the same level as the version heading. `## <version>` is the one structural boundary in the output — the thing consumers split on — but changesets inlines a body under its bullet, indented, and the parser strips that indent, so a body written with `## Title` resurfaced at column zero, indistinguishable from a version.

  Not hypothetical: the 0.52.0 release carried five changesets whose bodies opened with `## …`, so `formatChangelog(query, { limit: 1 })` — one version — rendered six `## ` lines, and the release PR went red on a test that was right. Main was green only because its CHANGELOG had not been regenerated yet; the defect was in the formatter all along, waiting for the first body with a heading.

  Body headings are now demoted by one level and never below h3, so `## ` is reserved for versions by construction. Relative structure is kept (h2→h3, h3→h4); a body h1 floors at h3 rather than becoming a colliding h2. Bodies without headings pass through byte-identical.

- [#3668](https://github.com/pyreon/pyreon/pull/3668) [`4837605`](https://github.com/pyreon/pyreon/commit/4837605b1ee4380465f47fdbf0ccaa382b221092) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `get_anti_patterns({ category })` rejecting 8 of the catalog's 15 real categories (`islands`, `ssr`, `ssg`, `bundling`, `build`, `ci`, `best-practices`, `library-api`) — the zod `category` enum was a hand-typed literal list that had drifted since inception and only ever accepted 8 of them, failing validation for every call with one of the other 7. The enum is now derived from `ANTI_PATTERN_CATEGORIES` (the same list `parseAntiPatterns` uses), so it cannot drift out of sync again. Also corrects a batch of stale prose across the manifest, README, and docs page: outdated tool/pattern/category counts, an out-of-date detector-code count (16 → 18), a `get_anti_patterns` example using the entry TITLE (`'props-destructured'`, which never matched) instead of the correct lookup value, stale `docs/patterns/` paths (now `docs/src/content/docs/patterns/`), and a docs "Exports summary" table listing six symbols that are not actually exported from the package's only module entry.

- [#3732](https://github.com/pyreon/pyreon/pull/3732) [`7c69228`](https://github.com/pyreon/pyreon/commit/7c6922838c8c05695b320c62d5758e3379840560) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useStream`'s `enabled` and `onEvent` options, and a runtime `json` body, now lower to iOS and Android.

  - `@pyreon/native-compiler`: `enabled` (a boolean, an expression, a bare signal, or an accessor) joins the stream harness key — a flip stops or re-opens the stream, and `false` reads `idle` while keeping the events already received, the web hook's disabled branch. An inline `onEvent: (event) => …` runs after each event lands, with the event typed as the stream's item; one that reads its second (QueryClient) argument keeps the stream web by name, since native queries have no shared client. A RUNTIME `json` body (`json: { prompt: prompt() }`) is serialized per run through the `JSON.stringify` lowering with `content-type: application/json` and is part of the key, so a new value re-opens the stream as the web's tracked source does — an explicitly triggered POST stream is `enabled: () => sent()`. Before, the endpoint resolver sent such a request with NO body.
  - `@pyreon/http` native runtime: `PyreonStream.idle()` (both targets) and an `onEvent` parameter on `runSse` / `runNdjson` (Swift) and `startSse` / `startNdjson` (Kotlin). On Kotlin it runs on the stream's own thread, in wire order.
  - `@pyreon/lathe`: a stream-only non-GET operation's reach reason now names the real gap — the generated native components open on mount with params as their only props, so there is no generated trigger/body surface — instead of blaming the mutation lowering.
  - `@pyreon/query`: the `useStream` manifest entry documents the native lowering of the new options.

- [#3740](https://github.com/pyreon/pyreon/pull/3740) [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native streams behave like the web in three more places.

  - `@pyreon/http` native runtime (Kotlin): the stream loop reads on its own thread but no longer writes from it. Every state write (`events`, `latest`, `status`, `error`) and every `onEvent` call is handed to a main executor — the emit passes `PyreonStreamMain`, the Android main looper (new `PyreonStreamAndroid.kt`) — so `onEvent` code touching main-bound state behaves as it does on the web, where the whole hook runs on one thread. Each queued write re-checks that its stream is still the live one, so a write queued before `stop()` / `idle()` / `abort()` can no longer land after it. On Swift the loop already ran on the main actor; the loop parity test now asserts it.
  - `@pyreon/native-runtime-swift` / `@pyreon/native-runtime-kotlin`: `PyreonJSON.stringify` / `PyreonJson.stringify` write exactly the bytes the web's `JSON.stringify` writes for the same value — keys in source order (Swift's `JSONEncoder` did not keep it), numbers laid out by ECMAScript's `Number::toString` (`1`, not `1.0`; `1e+21`; `-0` → `0`; `NaN` → `null`), and strings escaped as `JSON.stringify` escapes them (no `\/`).
  - `@pyreon/native-compiler`: `JSON.stringify(x)` lowers to those, so a stream's runtime `json` body (and every other stringified value) is byte-identical across web, iOS and Android. The Kotlin `useStream` emit passes `main = PyreonStreamMain`.
  - `@pyreon/lathe`: a stream-only non-GET operation with a JSON body (or none) now reaches native as a TRIGGERED `<Op>Stream` component — `enabled: boolean` opens the stream while true, the body is the `json` prop — the `useStream(src, { enabled })` + runtime `json` shape the native compiler lowers. A form / multipart / text / binary body, or a path parameter named `enabled` / `json` / `children`, stays web and the reach report says which.
  - `@pyreon/query`: the `useStream` manifest entry records the main-thread `onEvent` and the byte-identical body.

- [#3720](https://github.com/pyreon/pyreon/pull/3720) [`45a04fb`](https://github.com/pyreon/pyreon/commit/45a04fb6e95af5b6d0dad9d3e76d5d756a218f02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Streaming operations now reach iOS and Android.

  - `@pyreon/http` ships a co-located native stream runtime (`native/swift/PyreonStream.swift`, `native/kotlin/.../PyreonStream.kt`, declared in `pyreon.native`): SSE and NDJSON parsers that agree with `@pyreon/http/stream` byte-for-byte, and a `useStream` container with the web's reconnect semantics — exponential backoff, a server `retry:` replacing the base delay, `Last-Event-ID` on every reconnect, 408/429/5xx/network retried and other 4xx / decode failures final — cancelled when the view goes away. Kotlin uses the JDK's `HttpURLConnection` (no new dependency); Swift uses `URLSession.bytes(for:)` over raw bytes, because `AsyncBytes.lines` drops the empty lines that dispatch SSE events.
  - `@pyreon/http/stream` web fix: the line reader stripped TWO leading BOMs (the `TextDecoder` consumed one, the reader another) where the spec strips one, and an empty chunk between the CR and LF of one CRLF reset the pending-CR state, so the LF read as a blank line and split one SSE event into two. Both found by the new cross-platform differential test.
  - `@pyreon/native-compiler` lowers `useStream<SseEvent<T>>((ctx) => openEventStream((c) => endpoint({ …, signal: c.signal, headers: c.headers }), { signal: ctx.signal, onStatus: ctx.onStatus }))` (and `openNdjsonStream` + `useStream<T>`) over a same-file endpoint to that runtime on both targets — keyed on the request URL and a restart tick, so a runtime `:param` reopens the stream and `restart()` works. `events`, `lastEventId`, `reconnect`, `data: 'text'`, `maxEvents` and a non-default `accept` lower; `parse` is ignored with a named warning; `enabled` / `onEvent` keep the stream web. A `responseType: 'stream'` endpoint consumed by `useFetch` / `useQuery` is now refused by name instead of lowering to a JSON decode of a byte stream.
  - `@pyreon/lathe`: a stream-only `GET` with a typed event (or SSE read as text) gets a `<Op>Stream` component in its tag's native module, and the reach report names it `web+native` (the report and the emitter ask one predicate). An untyped stream stays `web-only` and says which event type is missing. The verifier recognises the `PyreonStream<` marker, and a stream-only tag module no longer imports an unused validator binding (which PMTC warned on by name).

  Known limit, disclosed: URLSession reports a chunked body cut off by a graceful close as a clean end, where `fetch` and `HttpURLConnection` report an error. The Swift runtime reads an event left half-built at EOF as a dropped connection; a cut landing exactly on an event boundary still reads as a clean end on iOS.

- [#3515](https://github.com/pyreon/pyreon/pull/3515) [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: closes five README/manifest gaps against shipped 0.52-cycle APIs, found by auditing every package README against its real exports.

  - **`@pyreon/core`** — `<Async>`, `use()` (already in the manifest but undocumented in the README) and `elementRef()` (missing from BOTH the README and the manifest) are now documented. `elementRef` gets a new manifest `api[]` entry with a real `mistakes` catalog, and the package `longExample` now demonstrates all three primitives so they surface in `llms-full.txt` / the MCP `api-reference` (the manifest's `longExample`, not `api[].example`, is what drives that section).
  - **`@pyreon/sync`** — the multiplatform pure-TS CRDT engine (`pyreonAdapter`, `PyreonCrdtAdapter`, `PyreonCrdtDoc`, `createActorId`, `connectPyreonSync`, `webSocketChannel`, `createNativeSyncHost`) shipped via [#2824](https://github.com/pyreon/pyreon/issues/2824)/[#3207](https://github.com/pyreon/pyreon/issues/3207) and was undocumented everywhere — the README's own roadmap table still implied only the Yjs engine had landed. Adds a "Multiplatform engine" README section, 7 new manifest `api[]` entries, and a roadmap row.
  - **`@pyreon/table`** — `createTableState` (the dependency-free, PMTC-lowerable table-state core) was documented in the manifest but absent from the README, which reads as TanStack-only. Adds a full section + a comparison table + a gotcha distinguishing it from `useTable`.
  - **`@pyreon/router`** — `safeRedirectLocation` / `classifyRedirectTarget` (public open-redirect-guard exports) get a short "Redirect-target security" subsection under `notFound() / redirect()`.
  - **`@pyreon/hooks`** — the README's "full surface" table-count line said "55 hooks across 7 categories" against a real 65 (the prose line three lines above it was correct and already guarded by `check-doc-claims`; this second, unguarded restatement of the same number silently drifted on its own). The table itself listed three hooks that do not exist (`useRootSize`, `useSpacing`, `useThemeValue`) and was missing 19 real ones across Interaction/Data (`useBluetooth`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useDeviceInfo`, `useCamera`, `useAudioRecorder`, `useWakeLock`, `useAppState`, `useCrashReporter`, `useAuth`, `useDatabase`, `useGeolocation`, `useMap`, `useWebSocket`, `useSecureStorage`, `usePush`, `usePayments`). The table is now a verified 1:1 match against `src/index.ts`'s real exports (programmatically diffed).
  - **`@pyreon/cli`** — `check-doc-claims` gains a guarded claim site for the hooks README's table-count line, closing the exact gap that let it drift silently: `packages/tools/cli/src/doctor/gates/doc-claims.ts`'s `hook export count` check previously only watched the prose line in that file, not this second restatement a few lines below it. Bisect-verified: reverting the new claim spec makes the new regression test fail with `expected +0 to be 1` (drift undetected); restored, it passes.
  - **`@pyreon/mcp`** — `api-reference.ts` regenerated (`bun run gen-docs`) from the `@pyreon/core` / `@pyreon/sync` manifest edits above; no hand edits.

  No runtime behavior changes in any package.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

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

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero({ pwa })`: emits `manifest.webmanifest` (linked with `theme-color` into every page) and generates `sw.js` after the output is final — before the deploy adapter stages it — precaching exactly the emitted content-hashed assets plus, under `mode: 'ssg'`, every prerendered page. Navigations are network-first, `<base><assetsDir>/` requests cache-first; a new worker waits by default (`skipWaiting: true` opts in). New client helper `registerServiceWorker({ onUpdate })` from `@pyreon/zero` (no-op in dev and SSR). The node/bun adapters now serve `sw.js` and `*.webmanifest` with `max-age=0, must-revalidate` instead of a 1-hour cache.

- [#3661](https://github.com/pyreon/pyreon/pull/3661) [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-route OG images from JSX. A page route can `export const og` — a component rendering the social card as SVG JSX from `{ path, params, data }` (typed `OgImage` from `@pyreon/zero/server`). SSG paths rasterize at build time (via the optional `sharp` peer) to a content-hashed PNG under `assets/og/` with `og:image` / `og:image:width|height` / `twitter:card` injected into that page; SSR/ISR routes are served from an auto-mounted `/_zero/og/<path>.png` endpoint (CDN `s-maxage` + `stale-while-revalidate`) with an absolute `og:image` injected into the rendered page. The `og` export is only referenced from the server graph. Configure with `zero({ routeOg: { width, height, siteUrl } })`.

- [#3660](https://github.com/pyreon/pyreon/pull/3660) [`552fd97`](https://github.com/pyreon/pyreon/commit/552fd97f949f73aaaa204f044acc4ce6b65c8844) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Edge runtimes, a Deno adapter, and scheduled API routes.

  - Routes can declare `export const runtime = 'edge' | 'nodejs'`. `vercelAdapter()` splits edge routes into an Edge Function (`ssr-edge.func`); `vercelAdapter({ runtime: 'edge' })` runs the whole app on the edge. `netlifyAdapter({ edge: true })` / per-route declarations emit a Netlify Edge Function. Cloudflare honours them natively; node/bun fail the build clearly.
  - New `denoAdapter()` — a `Deno.serve()` runner over the edge bundle.
  - Edge functions ship a second server bundle built for a web-worker runtime with no `node:*` imports; `@pyreon/zero/edge` is the tooling-free server runtime it uses.
  - API routes can declare `export const schedule = '<cron>'`, validated at build time and mapped to Vercel crons, Netlify scheduled functions, `Deno.cron`, or an opt-in in-process scheduler (`nodeAdapter({ scheduler: true })` / `bunAdapter({ scheduler: true })`). Cloudflare Pages has no cron triggers, so a schedule fails the build there.

  Output is unchanged for apps without these declarations.

- Updated dependencies [[`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404), [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`7afa39c`](https://github.com/pyreon/pyreon/commit/7afa39c748f332c9717b76aa602c0685824d9cb9), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123), [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d), [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd), [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`c95ea09`](https://github.com/pyreon/pyreon/commit/c95ea0941a5a09cd9b14e817b09c857ce64b1112), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`e5567e3`](https://github.com/pyreon/pyreon/commit/e5567e3bf20fbf8d12e04a61747863a4a4e01fa2), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832), [`dd61b84`](https://github.com/pyreon/pyreon/commit/dd61b846c47db27f38cc4dadda4a2534e674bed2), [`9898029`](https://github.com/pyreon/pyreon/commit/98980295569c77ef2d1064eeb3e3fabda55041b5), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`3f29f0c`](https://github.com/pyreon/pyreon/commit/3f29f0c91c2f13de492b2ac06aff9d5e19ca196d), [`e2521d6`](https://github.com/pyreon/pyreon/commit/e2521d627d6d14aefc571541f376df1699552ee6), [`a22bb6d`](https://github.com/pyreon/pyreon/commit/a22bb6d217ed0fc8725ae0f53a1a2d74918c2827), [`dd61b84`](https://github.com/pyreon/pyreon/commit/dd61b846c47db27f38cc4dadda4a2534e674bed2), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`ca1d774`](https://github.com/pyreon/pyreon/commit/ca1d774ac00c2869defc0f08b3ffd0aa625050eb), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`d452a6c`](https://github.com/pyreon/pyreon/commit/d452a6c391cbeb4a325978fbf708a1599f524b3c), [`181eac5`](https://github.com/pyreon/pyreon/commit/181eac590c765191c38838f93093fc19c5d08e92), [`b976aa0`](https://github.com/pyreon/pyreon/commit/b976aa02bd47feceb8c3fe574edf676dc190ae37), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832), [`181eac5`](https://github.com/pyreon/pyreon/commit/181eac590c765191c38838f93093fc19c5d08e92), [`181eac5`](https://github.com/pyreon/pyreon/commit/181eac590c765191c38838f93093fc19c5d08e92), [`9ef58ed`](https://github.com/pyreon/pyreon/commit/9ef58ed9100edd53ff54a7a2ea277ea51bcfc7cc), [`dd61b84`](https://github.com/pyreon/pyreon/commit/dd61b846c47db27f38cc4dadda4a2534e674bed2), [`5c213ea`](https://github.com/pyreon/pyreon/commit/5c213ea5f6b6f9fd767c39f5c3bfe9d796151fc0), [`3603fa4`](https://github.com/pyreon/pyreon/commit/3603fa4c9c8265deb507d26798ef517156e5ce13), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`dd61b84`](https://github.com/pyreon/pyreon/commit/dd61b846c47db27f38cc4dadda4a2534e674bed2), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`2a85027`](https://github.com/pyreon/pyreon/commit/2a85027c190335e782bd581b5856ae2ef783207d), [`f74c37c`](https://github.com/pyreon/pyreon/commit/f74c37cac8b162012b6bcb8494eef3bd5c3be85b), [`2a85027`](https://github.com/pyreon/pyreon/commit/2a85027c190335e782bd581b5856ae2ef783207d), [`592c07b`](https://github.com/pyreon/pyreon/commit/592c07b848cb92cb1c0e5222b706f3c80c7c23ff), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`c41314d`](https://github.com/pyreon/pyreon/commit/c41314da54f7217a4a63cd0d6ec07583fd431001), [`3f29f0c`](https://github.com/pyreon/pyreon/commit/3f29f0c91c2f13de492b2ac06aff9d5e19ca196d), [`cf780e1`](https://github.com/pyreon/pyreon/commit/cf780e15f31bc55119be29482a0adf706cae6c54), [`a22bb6d`](https://github.com/pyreon/pyreon/commit/a22bb6d217ed0fc8725ae0f53a1a2d74918c2827), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9), [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2), [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc), [`7c69228`](https://github.com/pyreon/pyreon/commit/7c6922838c8c05695b320c62d5758e3379840560), [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c), [`45a04fb`](https://github.com/pyreon/pyreon/commit/45a04fb6e95af5b6d0dad9d3e76d5d756a218f02), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733), [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc), [`4188e73`](https://github.com/pyreon/pyreon/commit/4188e73e27514dcc22c7f1e05fbaee08a5dae426)]:
  - @pyreon/compiler@0.52.0
  - @pyreon/lathe@0.52.0

## 0.51.0

### Minor Changes

- New MCP tool: `get_dependency_fabric` — serves the workspace dependency graph (91c39d1)
  `loom scan` writes to `loom-report.json`.

  Atlas had two MCP tools; loom had none. An assistant could ask what components
  exist and what props they take, but not what the packages are, what depends on
  what, or what is wrong with the fabric — so "is it safe to change this?" got
  answered from a `package.json` read at best, when a machine-readable graph with
  blast-radius ranking was sitting on disk unread.

  Call it with no arguments for the overview (shape, runtime cycles, gating
  findings, the packages whose change reaches the most others); pass `package`
  for one package's runtime deps, dependents, depth, reach and findings.

  Reads the artifact rather than importing `@pyreon/loom`, matching `atlas.ts`
  and for one more reason: loom's scan walks every file in the workspace, so
  re-running it per tool call would make every question pay for a full scan.
  A missing report returns instructions to run `loom scan`; a corrupt one is
  named as unreadable rather than rendered as an empty fabric; a report older
  than a day is flagged with its age.

  Loom's honesty rule travels with the data: DECLARED truth only — no lockfile,
  no registry, so it cannot say what is INSTALLED — and `unused-dep` is lexical
  evidence, not proof. An agent that reads "unused" as "safe to delete" will
  delete a package a bin loads at runtime.

  Also corrects `index.ts`'s header roster, which claims to enumerate every tool
  and had been missing `get_atlas_catalog` and `get_atlas_component` since they
  landed.

- Serve the Atlas component catalog to AI agents: `get_atlas_catalog({ tag? })` returns the verified catalog `atlas scan` writes (props, allowed values, and per-component verified/failing/unverified scenario counts), and `get_atlas_component({ name })` returns prescriptive usage for one component — required and optional props with exact allowed values, which props need a signal accessor, a known-good example only when a check actually passed, and `avoid:` lines for real failures. An unverified example is labelled as such rather than presented as correct, and a missing catalog returns instructions to run `atlas scan` instead of a guess. (5da7305)

### Patch Changes

- `get_anti_patterns` was silently serving 64% of the catalog. Nine `##` sections of `anti-patterns.md` were absent from `CATEGORY_MAP`, and `parseAntiPatterns` skips an unmapped heading with a bare `continue` — so 86 of 236 entries never reached MCP consumers or the generated troubleshooting docs, including all 27 of `Build Pipeline Mistakes`, while the response header kept advertising a total. A second silent drop sat one level down: the title regex excluded literal asterisks, so a bullet titled with `` `node:*` `` was rejected outright. Both are fixed, all 236 entries are now served across 14 categories (7 new public troubleshooting pages), and a test asserts every catalog heading is mapped plus every bullet is parsed — so the next section added to the file fails a test instead of quietly shrinking the catalog. (ccb60cf)
- MCP `get_api` now serves `@pyreon/atlas` — the manifest's marker pair was (9ffcb6c)
  missing, so the workbench's API reference (scan / dev / verify-browser /
  createAtlas / authored scenarios, with their mistake catalogs) never reached
  AI assistants despite being generated for llms.txt.
- Fix two defects that made `atlas build` unusable against any real package, and publish the workbench at pyreon.dev/atlas. (7f8d3bd)

  `atlas build` shipped in 0.50.0 but only worked against a project that happened to declare `@pyreon/atlas` as its own dependency — in this repo, exactly one example. Two bugs, both found by pointing it at a real 108-component library:

  - **`@pyreon/atlas` itself was unresolvable.** The generated entry lives in `<project>/node_modules/.atlas-build/` and imports `@pyreon/atlas/ui`. Resolution walks up looking for `node_modules/@pyreon/atlas`, and a package manager never links a package inside its own `node_modules` — so every framework package resolved and the workbench did not (`Rolldown failed to resolve import "@pyreon/atlas/ui"`). A component library never declares the workbench; you point the tool at it. Now resolved through the workspace's own package map, and only ever for Atlas's generated modules.
  - **A subpath resolved to a directory instead of a file.** `resolveWorkspaceSpecifier` probed the bare extension first and used an existence check, so a barrel `src/ui.ts` next to its `src/ui/` folder matched the folder (`UNLOADABLE_DEPENDENCY: Could not load .../src/ui`). `@pyreon/atlas/ui` is exactly that shape.

  Both are bisect-verified. Verified end to end against `@pyreon/ui-components`: 108 components build and render in real Chromium with zero console errors, and the baked RPC is real — 108/108 source entries, 108/108 Lens verdicts, 9 carrying findings, 0 bake failures.

  Also gives the built site real URLs. `atlas build` now emits a directory per component, so `/atlas/button/` is a page a plain file server answers at — pasteable into a chat, bookmarkable, linkable from a design doc — instead of `/atlas/?c=button`. The workbench reads its own path (base-agnostic: it matches the last segment against the catalog, so it works under any `--base`) and writes the path back on navigation, with the component removed from the query so the two can never disagree.

  Opt-in via a global the host sets, because writing a path is only safe where a page answers at it: `atlas build` sets it, `atlas dev` sets it (its middleware already serves the shell for any extensionless GET), and a workbench EMBEDDED in someone else's app sets nothing and keeps the query string — writing `/button/` there would 404 on reload. Skipped for a relative `--base`, which would resolve assets against the wrong directory, and it says so rather than emitting pages that cannot load their own JavaScript.

  Honest limit: these are real URLs, not prerendered pages. The HTML body is empty until JavaScript runs, so a crawler sees the title and nothing else — rendering the component into the HTML needs SSR, which is a different change.

- `pyreon doctor --help` no longer boots the entire gates graph to print a usage string. The CLI's eager `FAST_GATES`/`SLOW_GATES` import rode the orchestrator's `./gates` module — every gate implementation, the compiler, the TypeScript API — measuring 45.8s wall for `--help`. The gate NAME registry now lives in a dependency-free `gate-names.ts` (orchestrator re-exports it, so existing imports keep working), and the three tests the Coverage (Full) diagnostic named on main carry derived budgets instead of defaults (the mcp audit specs get coverage-aware arms — the instrumented server pays a 2-5x multiplier the uninstrumented Test cells never see). (7ce09ad)
- `get_anti_patterns({})` now adds a one-line hook only where the entry's TITLE is too terse to identify it on its own. This catalog's convention is that a title carries the whole claim, so on a long title the hook was a truncated restatement of the body that cost as much as the title and added nothing to discovery. Measured over 236 entries: 8,064 index tokens instead of 11,329 (hooks kept on 88, dropped on 148), taking the index from 94% of the 12,000-token design boundary to 67% — from roughly 14 entries of headroom to 115. Discovery stays a single call; the drill-downs (`name`, `category`, `full`) are unchanged. (ccb60cf)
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

- Regenerated api-reference for `@pyreon/primitives`' `<Press>` swipe vocabulary (`onSwipeLeft`/`onSwipeRight`). (9154c8a)
- Updated dependencies:
  - @pyreon/compiler@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`6029da4`](https://github.com/pyreon/pyreon/commit/6029da41bae4a4f52140cba939d778e079c89fee), [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7)]:
  - @pyreon/compiler@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d)]:
  - @pyreon/compiler@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`9b3fda4`](https://github.com/pyreon/pyreon/commit/9b3fda40b3c1e107475d3f15020f8ac73ba5977d), [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789), [`bf97dfa`](https://github.com/pyreon/pyreon/commit/bf97dfa0f6f0f7f341625a4a4d14bf100e869163)]:
  - @pyreon/compiler@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec)]:
  - @pyreon/compiler@0.47.0

## 0.46.0

### Patch Changes

- [#2278](https://github.com/pyreon/pyreon/pull/2278) [`e667b43`](https://github.com/pyreon/pyreon/commit/e667b43196a4377e2677161d37ba09b8a70dc991) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(code): document the 5 missing editor-helper exports in the manifest — `useEditorSignal`, `getAvailableLanguages`, and the theme trio (`darkTheme`/`lightTheme`/`resolveTheme`). Source-verified: `useEditorSignal` wraps `bindEditorToSignal` with `onUnmount` auto-cleanup and returns `void` (use `bindEditorToSignal` for a manual `{ dispose }` lifecycle); `getAvailableLanguages` lists loadable grammar ids (lazy, incl. `'plain'`); `darkTheme` carries the `{ dark: true }` facet that CodeMirror's dark-aware features and the minimap key on (not a CSS class); `resolveTheme` maps `'light'`/`'dark'` and passes a custom `Extension` through. Regenerates the MCP api-reference + docs-site reference page.

- [#2244](https://github.com/pyreon/pyreon/pull/2244) [`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(compiler): source-verified `mistakes[]` foot-gun catalogs added to
  transformJSX_JS, diagnoseError, and deriveIslandName (+ one more on transformJSX);
  mistakes[] blocks 4 → 8. Every footgun verified against the worktree source:
  diagnoseError must be imported from the browser-safe `@pyreon/compiler/diagnose`
  subpath for client use (the main barrel transitively `import ts from "typescript"`
  via the AST detectors, dragging the TS compiler API into the browser bundle —
  confirmed index.ts re-exports it AND react-intercept/pyreon-intercept/ts.ts all
  import typescript); transformJSX_JS is the slow fallback with byte-identical output
  (not a lighter pass); deriveIslandName's fnv1a6 diverges if relPath isn't the
  `islandRelPath` normalization; transformJSX output isn't standalone (needs the
  Pyreon runtime helpers). Regenerates the MCP api-reference compiler region.
  Docs/manifest only — no runtime behavior change.

- [#2247](https://github.com/pyreon/pyreon/pull/2247) [`ffe82fa`](https://github.com/pyreon/pyreon/commit/ffe82fad66324137f28f8ec7ba41042c8a01ee60) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(document-primitives): source-verified `mistakes[]` foot-gun catalogs added to
  the flagship components that had none — DocDocument (3), DocTable (2), DocList (2);
  mistakes[] blocks 1 → 4. Every footgun verified against the worktree source:
  DocDocument stores title/author/subject accessors in `_documentProps` and the
  `.attrs()` callback runs ONCE at mount, so a called accessor (`title={getTitle()}`)
  captures once while a plain string is static and null is omitted; DocTable rows are
  keyed by `column.key` and columns/rows are `_documentProps`-only (filtered before
  the DOM because `HTMLTableElement.rows` is read-only); DocList's `ordered` sets the
  tag while DocListItem carries no marker (`_documentProps: {}`). Regenerates the MCP
  api-reference document-primitives region. Docs/manifest only — no runtime change.

- [#2283](https://github.com/pyreon/pyreon/pull/2283) [`e3bf73d`](https://github.com/pyreon/pyreon/commit/e3bf73dd28bae832b5b90c18b1ac3b847643eafb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(document-primitives): document `DocumentPreview` and `documentTheme` in the manifest. `DocumentPreview` is a paper-sized (A4/A3/A5/letter/legal) browser preview wrapper that ALSO serves as the extraction root (`_documentType: 'document'`, so you don't nest a separate `<DocDocument>`); `documentTheme` is the default colors/fonts/sizes/spacing config for export styling (spread-clone to override — it's a shared module-level object). Source-verified against `DocumentPreview.ts`/`theme.ts`. The re-exported `extractDocumentTree` is already content-covered by the `extractDocNode` entry. Regenerates the MCP api-reference + docs-site reference page.

- [#2271](https://github.com/pyreon/pyreon/pull/2271) [`7e81ff0`](https://github.com/pyreon/pyreon/commit/7e81ff0e5c7aad2589e7fa39547246717c2e3576) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(document): document the 17 JSX primitives + the renderer extension API in the manifest — `Heading`, `Text`, `Table`, `List`/`ListItem`, `Code`, `Link`, `Image`, `Button`, the structural set (`Page`/`Section`/`Row`/`Column`/`Divider`/`Spacer`/`Quote`/`PageBreak`), and `registerRenderer`/`unregisterRenderer`/`isDocNode`. All signatures, defaults, and footguns are source-verified (Heading `level` defaults to 1; `ListItem` discards every prop except `children`; `Table` cells are scalar `string | number` with data in props not children; `Button` has no `onClick`/`variant` and requires `href`; `registerRenderer` silently overwrites; `isDocNode` is a structural-only guard; a plain-object child throws). Regenerates the MCP api-reference + docs-site reference page.

- [#2262](https://github.com/pyreon/pyreon/pull/2262) [`c60aafd`](https://github.com/pyreon/pyreon/commit/c60aafd122bd5d80ac443069f7c6fe3aa65c27b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(elements): source-verified mistakes[] for Text + a Util doc-bug fix.
  Text had no mistakes — added three verified against Text/component.tsx: `tag`/
  `paragraph` are STATIC (mount-time, reactive tag swap unsupported — remount to
  change); `children` takes precedence over `label` (`children ?? label`); `css` is
  reactive while `tag` is not. Util was MISCHARACTERIZED as an "Element-family
  structural wrapper without layout semantics" — the source (Util/component.tsx)
  shows it adds NO DOM node of its own: it CLONES its child, injecting
  `className`/`style` (props are `{ children, className, style }`, no `tag`/layout).
  Corrected the signature + summary + added two mistakes. mistakes[] blocks 6 → 9.
  Regenerates the MCP api-reference + llms-full elements sections + docs reference
  page. Docs/manifest only — no runtime behavior change.

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2270](https://github.com/pyreon/pyreon/pull/2270) [`0b73239`](https://github.com/pyreon/pyreon/commit/0b73239fe3603b1e47454c4fb893f4519ef1ef6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(flow): document 5 missing public exports in the manifest — `NodeResizer`, `NodeToolbar`, the `MarkerType`/`Position` enums, the edge-path helpers (`getBezierPath`/`getSmoothStepPath`/`getStraightPath`/`getStepPath`/`getWaypointPath`/`getEdgePath`/`getHandlePosition`/`getSmartHandlePositions`), and `computeLayout` — with source-verified signatures, examples, and footgun catalogs (object-not-tuple edge-path return, NodeToolbar is not a portal, computeLayout is async + non-mutating). Regenerates llms/MCP api-reference.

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

- [#2277](https://github.com/pyreon/pyreon/pull/2277) [`4483a64`](https://github.com/pyreon/pyreon/commit/4483a647f8cb7444b800ed1eb775bf3794291c3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(hotkeys): document the 7 missing imperative + utility exports in the manifest — the reference-counted scope API (`enableScope`/`disableScope`/`getActiveScopes`), `getRegisteredHotkeys`, and the combo utilities (`parseShortcut`/`matchesCombo`/`formatCombo`). All signatures and footguns are source-verified: scope enable/disable is refcounted (`'global'` immutable, server no-op, must balance acquire/release); `getActiveScopes` returns the live signal; `getRegisteredHotkeys` is a snapshot; `matchesCombo` skips Shift-enforcement for symbol keys (so `?` matches Shift+/); `parseShortcut`'s `mod` is META on Mac / CTRL elsewhere; `formatCombo` renders the ⌘ glyph on Mac and is display-only (not round-trippable). Regenerates the MCP api-reference + docs-site reference page.

- [#2249](https://github.com/pyreon/pyreon/pull/2249) [`a2f4ce5`](https://github.com/pyreon/pyreon/commit/a2f4ce5f88d6c5fbfc4ce8ecfbd732a6d0fb6801) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(i18n): source-verified `mistakes[]` foot-gun catalogs + two previously-undocumented
  public exports. Added `resolvePluralCategory` and `parseRichText` to the manifest api[]
  (both are exported from index.ts/core.ts but were absent). Enriched mistakes[]
  (5 → 10 blocks) on createI18n (plural key naming / CLDR-category-not-count===1 /
  reserved `count` key), interpolate (missing value stays literal / bare call ignores
  format specs / `\w+`-only placeholders — signature also corrected to include the
  `options.format` param), I18nProvider (`value` prop / JSX-only entry), useI18n
  (throws without provider / `locale` is a signal). Every fact verified against source
  (pluralization.ts Intl.PluralRules, interpolation.ts literal-passthrough,
  trans.tsx flat-tag regex, context.ts throw). Regenerates the MCP api-reference
  i18n region. Docs/manifest only — no runtime behavior change.

- [#2254](https://github.com/pyreon/pyreon/pull/2254) [`356a9d6`](https://github.com/pyreon/pyreon/commit/356a9d6f4cdcb3f0b3ad50994cd28e0ff6c35fbb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(machine): document the instance query + control surface. The manifest was
  already excellent (dense summaries + 5 gotchas), but four reactive public methods
  were only mentioned in passing — now a grouped api[] entry: `matches(...states)`
  (variadic OR), `nextEvents()` (declared `on` keys — NOT guard-filtered, excludes
  `always`, verified machine.ts:182), `reset()` (initial + its `always` cascade),
  `dispose()` (clears all listeners; the machine still transitions afterward). Each
  carries a source-verified foot-gun. Regenerates the MCP api-reference machine
  region + snapshot test (entry count 4 → 5). Docs/manifest only — no runtime change.

- [#2280](https://github.com/pyreon/pyreon/pull/2280) [`ac1e2f4`](https://github.com/pyreon/pyreon/commit/ac1e2f445468139132b32f1e27f0f21f2d0d3a08) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(primitives): document `init`/`resetPrimitivesConfig` and name the full escape-hatch trio in the manifest. Adds the router-agnostic runtime-config entry (`init({ navigate })` upgrades `<Link>` from a full-reload `<a href>` to SPA navigation; `resetPrimitivesConfig` clears it for tests) — a real footgun that was undocumented. Also renames the escape-hatch entry `Web` → `Web / NativeIOS / NativeAndroid` so all three components are discoverable by name, with a source-verified summary (`<NativeIOS>`/`<NativeAndroid>` return null on web; PMTC emits their children only on the native target). Regenerates the MCP api-reference + docs-site reference page.

- [#2258](https://github.com/pyreon/pyreon/pull/2258) [`421ca82`](https://github.com/pyreon/pyreon/commit/421ca82e6d0ab950ff7c47bfc0870142c6308526) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(rocketstyle): document the `context` export. The rocketstyle manifest was
  already excellent (13 mistakes blocks + 5 gotchas covering useBooleans-false,
  \_rsMemo cache-key-post-normalization, component-swap chain reset, layout/CSS
  split, introspection surface — all flagship entries verified accurate, no doc
  bug). The one gap was the `context` public export (mentioned in Provider's summary
  but not its own api[] entry). Documented it: the raw reactive context re-exported
  from `@pyreon/ui-core` (the SAME object `<PyreonUI>`/Provider write), whose
  `useContext(context)` returns a `() => { theme, mode, isDark, isLight }` accessor.
  Verified against context/context.ts. Regenerates the MCP api-reference rocketstyle
  region + snapshot (count 13 → 14). Docs/manifest only — no runtime behavior change.

- [#2240](https://github.com/pyreon/pyreon/pull/2240) [`f807c5e`](https://github.com/pyreon/pyreon/commit/f807c5e4e1f64da2a1786b1c3578861c77749d8d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(router): source-verified `mistakes[]` foot-gun catalogs added to the flagship
  APIs that had none — RouterView, useLoaderData, useRoute, useSearchParams,
  onBeforeRouteLeave. Every entry verified against the worktree source: RouterView's
  SSR-blank-on-lazy (`prefetchLoaderData` runs loaders only; the handler must also
  `router.preload`), the single atomic `depthEntry` computed (param changes don't
  remount the layout), useLoaderData's non-reactive context read + per-depth
  provider, useRoute's accessor/destructure trap, useSearchParams' tuple shape, and
  the guard return-value inversion vs useBlocker (guard `false`=cancel/string=redirect
  vs blocker `true`=block — confirmed at router.ts:756-757). Regenerates the MCP
  api-reference router region. Docs/manifest only — no runtime behavior change.

- [#2274](https://github.com/pyreon/pyreon/pull/2274) [`cfb2862`](https://github.com/pyreon/pyreon/commit/cfb2862480f48fa3eeaf647e17e25c70e8bb5a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(router): document 6 missing public exports in the manifest — `useNavigate`, `useParams`, `useValidatedSearch`, the `notFound`/`NotFoundBoundary` 404 pair, and `lazy`. `useNavigate`+`useParams` are two of the most-used router hooks framework-wide and had no api[] entry. All signatures, return shapes, and footguns are source-verified: `useNavigate` returns a `void`-typed pusher (drops the NavigationResult); `useParams` returns a string SNAPSHOT (not a live accessor); `useValidatedSearch` is an argument-less READ-ONLY accessor distinct from `useTypedSearchParams`/`useSearchParams`; `notFound()` throws a `Symbol.for('pyreon.notFound')`-branded error and `NotFoundBoundary` re-throws non-notFound errors; `lazy()` returns an inert descriptor cached by the router (not `lazy` itself). Regenerates the MCP api-reference + docs-site reference page.

- [#2238](https://github.com/pyreon/pyreon/pull/2238) [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(runtime-dom): source-verified `mistakes[]` foot-gun catalogs added to render,
  KeepAlive, \_bindText, \_tpl, sanitizeHtml — and TWO doc-bug fixes caught by
  source-verification: KeepAlive's signature/summary/example were documenting Vue's
  `include`/`exclude`/`max` API when the real prop is `active={() => boolean}`
  (CSS-hides children, keeps them mounted); sanitizeHtml's summary claimed an
  "identity function" fallback when the real fallback is a tag-allowlist sanitizer.
  Regenerates the MCP api-reference runtime-dom region. Docs/manifest only — no
  runtime behavior change.

- [#2250](https://github.com/pyreon/pyreon/pull/2250) [`f813643`](https://github.com/pyreon/pyreon/commit/f81364338273f6664c1c236f76fd0424b50d3fe2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(state-tree): source-verified `mistakes[]` + a missing public export + two
  doc-bug fixes. Added `resetHook`/`resetAllHooks` to api[] (exported from index.ts
  but absent — the `.asHook(id)` singleton test-isolation footgun). Enriched
  mistakes[] (11 → 15 blocks): applyPatch (REPLACE-ONLY — throws `unsupported op` on
  add/remove, verified patch.ts), getSnapshot (non-reactive peek; recurses
  arrays-of-instances), applySnapshot (partial MERGE not wholesale; in-place array
  reconcile up to overlap; schema mode re-validates + rejects). Fixed two stale
  claims caught by verifying against source: the `reference` mistake said "getSnapshot
  v1 does not recurse arrays-of-instances" (snapshot.ts now DOES) and applySnapshot's
  summary said "wholesale" (it's a partial merge — `Partial<Snapshot>`, absent keys
  preserved). Regenerates the MCP api-reference state-tree region + snapshot test
  (entry count 20 → 21). Docs/manifest only — no runtime behavior change.

- [#2267](https://github.com/pyreon/pyreon/pull/2267) [`176983a`](https://github.com/pyreon/pyreon/commit/176983ae452c8d0789371ef6bda742e80ba8ba6a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(storage): document the two missing public exports `removeStorage` and
  `clearStorage` (both exported from index.ts but absent from api[]). Verified
  against clear.ts: `removeStorage(key, { type? })` removes a single key and RESETS
  its signal to the default (not undefined); `clearStorage(type = 'local' | 'all')`
  clears only keys MANAGED by @pyreon/storage (NOT `localStorage.clear()` — unmanaged
  keys are untouched) and resets each managed signal to its default. Documented the
  real API asymmetry (removeStorage takes `{ type }` as an options object, clearStorage
  takes the backend positionally). The `_reset*` exports are underscore-internal →
  correctly excluded. Regenerates the MCP api-reference storage region + snapshot
  (entry count 7 → 9). Docs/manifest only — no runtime behavior change.

- [#2256](https://github.com/pyreon/pyreon/pull/2256) [`3471a7f`](https://github.com/pyreon/pyreon/commit/3471a7fd609fc47c318aa06d206a6ed122f3c7fc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(styler): document the two remaining public exports missing from the manifest.
  The styler manifest was already at a high bar (12 mistakes blocks, 5 gotchas
  covering descriptor-copy prop forwarding, CSP nonce, singleton sheet, theme
  reactivity). This closes the "every public export in api[]" gap: the FNV-1a hash
  primitives (`hash`/`hashUpdate`/`hashFinalize`/`HASH_INIT` — the class-name/rule
  dedup hash, with the streaming-vs-one-shot contract + the non-cryptographic
  caveat) and `setStyleExtraction` (the internal CPSE dependency-injection seam that
  `@pyreon/ui-core`'s `init({ styleExtraction: true })` uses to thread in
  `@pyreon/unistyle`'s rewriter — apps enable CPSE via the init flag, not this call).
  Both verified against source (hash.ts, styled.tsx). Regenerates the MCP
  api-reference + llms-full styler sections + snapshot key list. Docs/manifest only —
  no runtime behavior change.

- [#2269](https://github.com/pyreon/pyreon/pull/2269) [`1dc9cce`](https://github.com/pyreon/pyreon/commit/1dc9cce9d0ca8b5376f581b41edb0f6f2630b779) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(testing): migrate @pyreon/testing to the manifest-driven docs pipeline (the
  last real-API package without a manifest — 51 → 52 manifests). Adds
  `src/manifest.ts` documenting the 7 Pyreon-native APIs (render / cleanup /
  renderHook + the reactive-graph matchers expectSignal / expectEffect /
  expectGarbageCollected / expectNoReactiveLeak) with source-verified footguns —
  including that render's queries bind to `baseElement` not `container`, cleanup is
  NOT auto-registered without the `/vitest` setup entry, renderHook runs the hook
  ONCE (Pyreon semantics), expectSignal's two matchers are the same check, and the
  GC matchers require `--expose-gc` — plus one grouped entry for the verbatim
  @testing-library/dom re-exports. Wires it into gen-docs (llms.txt / llms-full.txt /
  MCP api-reference), adds the @pyreon/manifest devDep + a manifest-snapshot test.
  Docs/manifest only — no runtime behavior change.

- [#2264](https://github.com/pyreon/pyreon/pull/2264) [`43c6912`](https://github.com/pyreon/pyreon/commit/43c69129e24f8ef8f9390428218b2619b1559486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(toast): source-verified mistakes[] for the flagship `toast()` API (4 → 8).
  Added four footguns verified by reading toast.ts: `toast.loading()` never
  auto-dismisses (created with `duration: 0` — must be resolved via update/dismiss/
  remove or `toast.promise`); `duration: 0` means PERSISTENT not instant (the timer
  is skipped for `duration <= 0`; use `toast.remove` to clear now); `toast.update()`
  only changes message/type/duration/description (NOT icon/action); `toast.promise()`
  returns the ORIGINAL promise so a rejection still propagates (add your own catch),
  and its success/error may be functions receiving the resolved value/error. The
  existing summary (dismiss soft vs remove hard, methods list) verified accurate —
  no doc bug. Regenerates the MCP api-reference toast region + snapshot (mistakes
  4 → 8). Docs/manifest only — no runtime behavior change.

- [#2236](https://github.com/pyreon/pyreon/pull/2236) [`f1bcdf2`](https://github.com/pyreon/pyreon/commit/f1bcdf23baf538154f43f6eba995e862e62d958e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(validate): source-verified foot-gun catalogs (`mistakes[]`) added to 11 flagship
  APIs (serverCheck, catch, stringbool, formatErrors, or/union, superRefine, instanceof,
  getMeta, preprocess, parseReactiveAsync, nonoptional). Regenerates the MCP api-reference
  validate region. No runtime behavior change — manifest/docs only.

- [#2243](https://github.com/pyreon/pyreon/pull/2243) [`87ba16e`](https://github.com/pyreon/pyreon/commit/87ba16e3dc9cfa44ef03f8e2cb229a3b6fd11d47) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(validation): `isStandardSchema` accepts callable schemas (raw ArkType works framework-wide)

  `isStandardSchema` bailed with `typeof value !== 'object'` before reading `~standard` — but **ArkType schemas are FUNCTIONS** (`type("string")(input)` validates) that also carry `~standard`. So a raw ArkType schema failed Standard-Schema detection, and every consumer that routes "is this a Standard Schema? then validate through it" (`@pyreon/store` / `@pyreon/state-tree` via `extractParseFn`, the `standardSchemaToValidator` bridge, `@pyreon/validate`, `@pyreon/feature`) silently SKIPPED validation for it — a store/state-tree declared with a raw ArkType schema either reported VALID while the schema would REJECT or threw at definition time (raw ArkType was unusable).

  The guard now accepts a value whose `typeof` is `object` **or** `function`, as long as it carries a well-formed `~standard.validate`. Purely additive: object schemas (Zod/Valibot) behave exactly as before; only a function-carrying-`~standard` (ArkType) is newly accepted, and a plain function without `~standard` is still rejected. The return type narrows from the deprecated `StandardSchemaShape` to the canonical `StandardSchemaLike` (identical type — no consumer cascade). The sibling bridges (`standardSchemaToValidator` / `wrapStandardSchema`) already invoked `schema['~standard'].validate` (the Standard-Schema entrypoint, not a Zod-specific `.safeParse`), so only DETECTION was broken.

  Regenerates the MCP api-reference validation region. Known residual (separate consumer bug, follow-up): `@pyreon/form`'s `resolveSchemaValidator` short-circuits `typeof === 'function'` before `isStandardSchema`, so a raw ArkType schema passed to `useForm({ schema })` is still mistreated as a `SchemaValidateFn`.

- Updated dependencies [[`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`1d73037`](https://github.com/pyreon/pyreon/commit/1d730373c9adcbeef3a6575e7af199f27e69c7bd), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728)]:
  - @pyreon/compiler@0.46.0

## 0.45.0

### Patch Changes

- [#2185](https://github.com/pyreon/pyreon/pull/2185) [`d9b8af4`](https://github.com/pyreon/pyreon/commit/d9b8af4450615f0f6ed0ac58abcd4dca2f36ab97) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct 3 drifted `@pyreon/hooks` manifest `@example` blocks so they typecheck against the shipped export types, and gate-enforce them.

  - **`useFocusReturn`**: the sibling `useFocusTrap` call in the example passed 2 args but `useFocusTrap` takes one `(getEl)` — dropped the extra arg.
  - **`useBreakpoint`**: the signature + example claimed a flags object (`Signal<{ xs, sm, md, lg, xl }>` / `bp().md`), but the shipped hook returns `() => string` (the active breakpoint NAME accessor). Rewrote both (and the longExample comment) to compare `bp()` against a name.
  - **`useUpdateEffect`**: the signature + example used React's `(effect, deps)` shape, but the shipped hook is watch-style `(source, callback)`. Rewrote the api example and the longExample line to the real shape.

  `@pyreon/hooks` is removed from the `check-manifest-examples` gate's `NON_ENFORCED` list, so every hooks manifest example is now typecheck-enforced against the live exports (regenerated `@pyreon/mcp`'s api-reference accordingly). No runtime change.

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`14a78e6`](https://github.com/pyreon/pyreon/commit/14a78e6a28139c4b2af62f338a5e8533f73a96a8)]:
  - @pyreon/compiler@0.45.0

## 0.44.0

### Patch Changes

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

- [#2180](https://github.com/pyreon/pyreon/pull/2180) [`757893e`](https://github.com/pyreon/pyreon/commit/757893e05129efb91feb3f06eac5465d4175e8e0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix manifest↔shipped-API drift across 15 packages + ship a prevention gate.

  Package manifests' `api[].example` / `signature` blocks render VERBATIM into the MCP `api-reference` (what AI coding assistants read) and into `llms-full.txt`, but are hand-maintained and had silently drifted from the shipped exports — teaching code that wouldn't typecheck. Corrected the drift and added a gate so it can't recur.

  **Real drift fixed** (example/signature corrected to match the shipped export; the shipped runtime is the source of truth):

  - **@pyreon/core** — `ErrorBoundary` (no `onCatch` prop; `fallback` is `(err, reset) => VNodeChild`, `err` is `unknown`); `cx` is SINGLE-arg (`cx(["a","b"])`, not `cx("a","b")`); `mapArray` takes THREE args (`source, getKey, map`); removed the bogus `untrack` entry (it's a `@pyreon/reactivity` export, not `@pyreon/core`).
  - **@pyreon/head** — `renderWithHead` is imported from the `@pyreon/head/ssr` subpath (not the main entry); `htmlAttrs`/`bodyAttrs` are `Record<string,string>` (serialize them, don't interpolate raw); `createHeadContext()` returns a value with `resolve()`/`resolveHtmlAttrs()`/`resolveBodyAttrs()`, not a `{tags, htmlAttrs, bodyAttrs}` object.
  - **@pyreon/runtime-dom** — `hydrateRoot(container, root)` takes the container FIRST (reverse of `mount(root, container)`); `<Transition>` uses a required `show` accessor and has NO `mode` prop; `<TransitionGroup>` drives the list via `items`/`keyFn`/`render` props (not `<For>` children).
  - **@pyreon/router** — `useTypedSearchParams` returns a `[get, set]` TUPLE (not an object); `RouterLink to` is a string; `onBeforeRouteUpdate`/`onBeforeRouteLeave` return an unregister fn; per-route `middleware` lives on a `RouteRecord`, not `createRouter` options; a redirect route still needs `component`.
  - **@pyreon/compiler** — audit-finding locations expose `.relPath`/`.path`, not `.file`.
  - **@pyreon/reactivity** — `effect(...)` callbacks in examples return `void` (a value-returning body doesn't typecheck).
  - **@pyreon/dnd** — `For` is imported from `@pyreon/core`, not `@pyreon/reactivity`.
  - **@pyreon/zero** — env helpers import from `@pyreon/zero/env`; `expandRoutesForLocales` from `@pyreon/zero/i18n-routing`; `cspMiddleware` from `@pyreon/zero/csp` with camelCase directive keys; `aiPlugin(config)` requires a config; `SitemapConfig` requires `origin`.
  - **@pyreon/unistyle** — `makeItResponsive` is a styled-interpolation factory; `styles` requires `css`; `alignContent`/direction use the real unions; `extendCss` is single-arg; `breakpoints` is a const object; `createMediaQueries` takes an object and returns tagged-template fns.
  - **@pyreon/virtual** — virtualizer options are FUNCTION types (`useVirtualizer(() => ({ count, ... }))`).
  - **@pyreon/state-tree** — `getType(instance): unknown`; instances have no `.store`; corrected the lifecycle example.
  - **@pyreon/connector-document** / **@pyreon/document-primitives** — `DocHeading level` is a tag string (`"h1"`), not a number.
  - **@pyreon/sync** — `FakeCrdtAdapter.createDoc()` returns the concrete fake doc for `connectFakeDocs`.
  - **@pyreon/query** — `QueryErrorResetBoundary` takes a plain subtree; use `useQueryErrorResetBoundary()` inside the fallback (no render prop).

  **Prevention gate** — `scripts/check-manifest-examples.ts` (wired into `validate-fast` + CI): for every package with a `src/manifest.ts`, it typechecks each `api[].example`/`longExample` against the LIVE shipped types (subpath-aware resolution, validated symbol injection, syntax-fragment-tolerant, synthetic missing-export detection). A drift fails the gate, naming the package + api entry + TS error. Harness-limited packages (untyped ambient example data, DOM-global name collisions, alt-JSX namespaces, strict-mode-only schema libs) sit in a `NON_ENFORCED` ratchet with a per-package rationale (report-only; can only shrink). One runtime line changed: `@pyreon/url-state`'s `UrlRouter.replace` return type is widened from `void | Promise<void>` to `void | Promise<unknown>` — the gate surfaced a real type regression (since `@pyreon/router` [#2171](https://github.com/pyreon/pyreon/issues/2171) made `replace()` return `Promise<NavigationResult>`, the narrow bridge broke `setUrlRouter(useRouter())` at the type level; url-state ignores the return value, so the wider type is correct). Aside from that one line, the regenerated MCP `api-reference` + `llms-full` are the only shipped artifacts affected.

- [#2146](https://github.com/pyreon/pyreon/pull/2146) [`7870ebd`](https://github.com/pyreon/pyreon/commit/7870ebd9f2042bc83d5c4d86bc13776ea6e711c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(mcp): `pyreon-mcp` starts on Node 20/22 LTS (was a silent no-op there)

  The stdio server was gated on `import.meta.main` alone, which Node only
  defines from v24.2 (it's `undefined` on 20/22 LTS) — so `npx pyreon-mcp` under
  Node LTS started nothing and exited silently (it worked under Bun/`bunx`, which
  masked it). The entry check is now cross-runtime: it uses `import.meta.main`
  when it's a boolean, else falls back to comparing the resolved process-entry
  URL to the module URL. The comparison is a pure exported helper
  (`matchesProcessEntry`) so the LTS path is unit-tested without an old Node.

- [#2168](https://github.com/pyreon/pyreon/pull/2168) [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate` excellence pass — async-composition correctness, a fuzz-found `.catch` bug, JSON Schema emit, and a valid-path perf sweep that wins back the scalar-email benchmark row.

  **Fixes (all bisect-verified, locked by three JIT↔interpreter differential fuzz suites):**

  - Async members (`.refine(async)` / `.transform(async)` / registered `.serverCheck`) now work inside EVERY composition — `union`, `discriminatedUnion`, `intersection`, `map`, `set`, `record`, `tuple` previously hard-errored "async member in sync parse" even under `parseAsync` (and Map/Set silently DROPPED async entries). A sync `parse()` of an async tree now reports the one canonical "use parseAsync" issue at the root.
  - The runtime JIT is async-aware: an async fallback subtree defers onto a pending list the root return awaits (previously any Promise from a fallback hard-errored — `parseAsync` was broken for JIT'd objects with async-refine fields). `serverCheck` no longer disqualifies a tree from the JIT.
  - **`.catch` no longer eats sibling issues under `parseAsync`** (fuzz-found): the catch window snapshotted the shared ctx's issue count across an await, so a concurrent sibling failure could misfire the fallback AND truncate the sibling's issue — an invalid object parsed `ok: true`. `.catch` now runs against a private child ctx.
  - `parseReactiveAsync` supersedes stale in-flight results (the file header claimed this but the implementation didn't do it): an awaited stale frame resolves to the LATEST run's verdict — typing fast can never apply a stale validation.
  - `s.discriminatedUnion` registers `s.enum(...)` / `s.nativeEnum(...)` discriminant values (previously only literals — enum-tagged members were unreachable) and dev-throws at construction on a non-registrable discriminant field or a duplicate tag value.
  - Union members now run against the shared parse ctx: a winning member's `pending` serverCheck entries propagate (previously silently dropped), and per-member result-envelope allocation is gone.
  - `schema['~standard']` is memoized — repeated reads return the same object (was a fresh object + closure per access).

  **New:**

  - `toJsonSchema(schema, { unrepresentable? })` — JSON Schema draft 2020-12 emission from the new `@pyreon/validate/json-schema` subpath (input-shape contract; unrepresentable kinds throw or emit `{}`; cyclic `s.lazy` throws — no `$defs` in v1).
  - `@pyreon/validate` now serves MCP `get_api` (api-reference region migrated).

  **Performance** (process-isolated bench, pooled CI95): scalar-email valid-parse is now 🤝 TIED with ArkType (was 1.4× behind) via a table-driven email scanner (~1.6× the Zod-parity regex, exhaustive+fuzz equivalence-locked); array rows now win 1.9–2.3× vs ArkType (were ~1.1–1.2×) via JIT static-path elision (`ctx.path` untouched on the valid path, full issue paths reconstructed only at failure sites); flat-object narrows to ~1.2× (ArkType aliases the input; Pyreon keeps immutable strip-clone semantics — documented Pareto). Error-path dominance kept on every row (33–44× Zod, 20–53× ArkType).

  **Security hardening:** numeric check bounds (`.min`/`.max`/`.length`/`.gt`/`.lt`/`.between`/`.multipleOf`) are now rendered into the JIT-generated source through `Number`-coercion (`numLit`), so the interpolated token is always a numeric literal — byte-identical for every real bound (incl. `Infinity`), and injection-proof for any non-numeric a raw-JS caller could sneak past the `number` types. Closes the CodeQL code-construction finding at its root (all runtime values were already closure-captured; literals `JSON.stringify`'d — this was the sole raw-value interpolation). Regression-locked by `jit-codegen-safety.test.ts` (bisect-verified: the payload executes at compile time without it).

  **Breaking (pre-1.0):** the never-implemented `ParseCtx.abortOnFirst` field is removed; JIT-compiled schemas now report field-level async-in-sync errors at the ROOT (interpreter parity) instead of a per-field message.

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`57808e6`](https://github.com/pyreon/pyreon/commit/57808e65d9b2d9823b0b054d0af0371cde078e85), [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95)]:
  - @pyreon/compiler@0.44.0

## 0.43.1

### Patch Changes

- [#2142](https://github.com/pyreon/pyreon/pull/2142) [`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cap the `typescript` dependency range to `>=5.0.0 <7.0.0` so a fresh install no longer resolves TypeScript 7.

  **The bug this fixes:** `@pyreon/compiler`'s detectors, audits, and migrators parse with the classic Compiler API (`ts.createSourceFile(f, code, ts.ScriptTarget.ESNext, …)`). TypeScript 7 ("tsgo", the native preview now published as `latest` on npm) REMOVED that API — `ts.ScriptTarget` is `undefined` there, so parsing throws the cryptic `Cannot read properties of undefined (reading 'ESNext')`. Because `@pyreon/mcp`/`@pyreon/compiler`/`@pyreon/cli` declared `typescript` with an uncapped `>=5.0.0` range, a fresh `bunx @pyreon/mcp` (or any clean install) pulled TS7 and every TS-backed tool (`validate` / migrate / audit) crashed, while a project pinned to 5.x/6.x worked. Capping `<7` keeps installs on the working classic-API 6.x line (the project's supported TypeScript).

  Also:

  - `@pyreon/compiler` now declares `typescript` as a real **dependency** (was a peer) — its shipped `lib` unconditionally imports it and calls the classic Compiler API, so consumers (including `bunx`/`npx` runs of `@pyreon/mcp`) get a working TypeScript without relying on peer auto-install.
  - Added a self-diagnosing guard (`assertClassicTs()`, `@pyreon/compiler`): if a project force-pins TypeScript 7 anyway, parse paths now fail with an actionable `[Pyreon]` message ("needs TypeScript 5.x or 6.x … pin `>=5.0.0 <7.0.0`") instead of the mystifying `undefined.ESNext`. It's a plain function (not an import-time check), so importing `@pyreon/compiler` never throws and the MCP server + non-parsing tools stay up.

- Updated dependencies [[`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64)]:
  - @pyreon/compiler@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.43.0

## 0.42.0

### Minor Changes

- [#2136](https://github.com/pyreon/pyreon/pull/2136) [`88f2815`](https://github.com/pyreon/pyreon/commit/88f281514bd34a700191fda8a6d8131288df184c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Make `@pyreon/mcp` fully usable in a consumer project via `bunx @pyreon/mcp` (the shipped `.mcp.json` config). Two fixes:

  - **`typescript` is now a runtime dependency (was a peer).** The code-analysis tools (`validate`, `explain_reactivity`, `diagnose`, `migrate_react`, `migrate_pyreon`) call into `@pyreon/compiler`, which uses the TypeScript compiler API. In a `bunx` isolated env the peer wasn't installed, so those tools threw (`Cannot find package 'typescript'` / `Cannot read properties of undefined (reading 'ESNext')`). Declaring `typescript` as a dependency makes `bunx` install it alongside the compiler.
  - **Doc/content tools now ship a bundled snapshot.** `get_pattern`, `get_anti_patterns`, and `get_changelog` read from monorepo files (`docs/src/content/docs/patterns/*.md`, `.claude/rules/anti-patterns.md`, `packages/**/CHANGELOG.md`) that don't exist in a consumer checkout — so they returned empty. The published package now includes a `content/` snapshot of those files (regenerated on every build via `scripts/copy-content.ts`). The loaders prefer the live monorepo source when present (in-repo dev sees the latest) and fall back to the bundled snapshot otherwise, so the tools return real content in consumers.

### Patch Changes

- Updated dependencies [[`35139f6`](https://github.com/pyreon/pyreon/commit/35139f6e6bf68cac5a268fd5fa148144f4c397d3), [`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/compiler@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies [[`72770bb`](https://github.com/pyreon/pyreon/commit/72770bbf4453be41332f595a1aa6fa191315199e)]:
  - @pyreon/compiler@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.41.0

## 0.40.0

### Patch Changes

- [#2070](https://github.com/pyreon/pyreon/pull/2070) [`80c19ac`](https://github.com/pyreon/pyreon/commit/80c19ac234888ab08b0aea198c87548debebcf18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `detectPyreonPatterns` code `static-early-return-conditional`: flags `if (loading()) return <Skeleton/>` at the top of a component body when the condition reads a tracked `signal()`/`computed()` binding. Components run ONCE — the branch is evaluated exactly once at mount and the component is pinned to it forever (verified end-to-end: the compiler emits the shape unchanged with zero warnings, and TS2774 does not cover it because the signal IS called). The message prescribes `<Show when={() => loading()} fallback={…}>` or a returned reactive accessor. Signal-binding-gated only (helper-call / props / env conditions stay unflagged); the `return null` shape stays with `static-return-null-conditional`, so the two codes never double-fire. Surfaced automatically by MCP `validate`, `pyreon check`, and `pyreon doctor`. Also fixes stale manifest prose (detector count 14 → 16; the "every diagnostic reports `fixable: false`" invariant claim, superseded when `migratePyreonCode` shipped).

- Updated dependencies [[`ee8cd71`](https://github.com/pyreon/pyreon/commit/ee8cd7184fa439b3fe5bc60cf45d783439707a5c), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`80c19ac`](https://github.com/pyreon/pyreon/commit/80c19ac234888ab08b0aea198c87548debebcf18), [`32e1c66`](https://github.com/pyreon/pyreon/commit/32e1c660b4d1da33c592ef5165774981843f8180), [`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d)]:
  - @pyreon/compiler@0.40.0

## 0.39.0

### Minor Changes

- [#1970](https://github.com/pyreon/pyreon/pull/1970) [`1e8ed00`](https://github.com/pyreon/pyreon/commit/1e8ed002acdeb4b1abfd7a5f5469f7077dd9b318) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(mcp): `explain_reactivity` tool — the compiler's per-expression reactivity verdict for AI agents

  New MCP tool `explain_reactivity({ code, filename? })`. The Pyreon compiler already decides, while emitting codegen, whether each JSX expression is reactive or baked static — this surfaces that ground truth (via `analyzeReactivity`) so an AI coding agent sees the map BEFORE it commits. Every expression is classified `live` / `live prop` / `live attr` / `baked once` / `hoisted static`, merged with the `detectPyreonPatterns` footguns, over an annotated source view.

  Where `validate` reports _bugs_, `explain_reactivity` reports the whole _map_: an agent sees that `<div>{qty}</div>` (from destructured props) compiled to `baked once` (dead) right at the source — so it can't ship the stale-closure / destructured-props / static-when-meant-reactive bug even when no footgun fires. The reactivity "type-check" surface for agents.

  Brings the MCP server to 17 tools (15 manifest-listed).

- [#1971](https://github.com/pyreon/pyreon/pull/1971) [`2444405`](https://github.com/pyreon/pyreon/commit/244440585f0066759a0f1bc4aec087e44b131466) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat: `migrate_pyreon` — auto-fix the mechanically-safe Pyreon footguns

  Closes the documented gap that kept every `detectPyreonPatterns` diagnostic `fixable: false` ("no migrate_pyreon tool yet"). New `migratePyreonCode(source, filename?)` in `@pyreon/compiler` + the `migrate_pyreon` MCP tool (parallel to `migrate_react`) rewrite Pyreon-footgun → correct-Pyreon for the three UNAMBIGUOUS, purely-mechanical codes:

  - `signal-write-as-call` — `sig(v)` → `sig.set(v)`
  - `for-with-key` — `<For key={k}>` → `<For by={k}>`
  - `as-unknown-as-vnodechild` — `x as unknown as VNodeChild` → `x`

  Every other footgun (props-destructured, on-click-undefined, raw-add-event-listener, …) needs human judgement and is returned in `remaining`, untouched. The codemod is span-based (exact `getStart`/`getEnd`), applied back-to-front, non-overlapping, and idempotent — so an agent can apply the result verbatim. This makes those three `detectPyreonPatterns` codes report `fixable: true` (kept in sync via the new `AUTO_FIXABLE_PYREON_CODES` set); every other code stays `fixable: false`.

### Patch Changes

- Updated dependencies [[`514f28d`](https://github.com/pyreon/pyreon/commit/514f28da2c442e9fffd694a88a2b8fd8c9a48088), [`2444405`](https://github.com/pyreon/pyreon/commit/244440585f0066759a0f1bc4aec087e44b131466), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31)]:
  - @pyreon/compiler@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`4cfd22f`](https://github.com/pyreon/pyreon/commit/4cfd22f68088f937535064e0a01a42aaf957f3e2), [`a71dfa2`](https://github.com/pyreon/pyreon/commit/a71dfa2a359b278bee6a38fa7a8a41b454adca28), [`a615f46`](https://github.com/pyreon/pyreon/commit/a615f46237685a1bf4a96f535b9375655cde2c79)]:
  - @pyreon/compiler@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies:
  - @pyreon/compiler@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies:
  - @pyreon/compiler@0.36.0

## 0.35.0

### Minor Changes

- [#1636](https://github.com/pyreon/pyreon/pull/1636) [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (multiplatform / PMTC) build-hazard detection across the doctor + MCP surfaces, so an AI/dev catches code that compiles for web but silently breaks the iOS/Android build.

  - **`pyreon doctor --check-native`** (new `native-audit` gate, also in the default fast set) scans `.tsx` files importing `@pyreon/primitives` for two hazards the `swiftc -parse` / `kotlinc`-stub gate can't catch: **web-only-package imports** (`@pyreon/charts`/`flow`/`code`/`dnd`/`document`/`query`/`table`/`virtual` + the CSS-in-JS UI stack — fix: host in `<WebView>` or use `@pyreon/primitives`) and **native-dropped top-level `interface`/`enum`/`class`** (fix: `type X = {…}` / string-literal union / functions). Scoped to multiplatform projects (skips gracefully otherwise); warnings only.
  - **MCP `validate`** now runs the same native detector per-snippet (the AI's per-keystroke feedback loop), firing only when the snippet imports `@pyreon/primitives`.
  - **`@pyreon/compiler`** exports `auditNative(cwd)` (project scan) + `detectNativePatterns(code, filename)` (snippet) + their types.

  Pairs with `get_pattern({ name: "multiplatform" })` and the `@pyreon/primitives` `get_api` entries so an AI has both the reference and the feedback to build a correct multiplatform app one-shot.

### Patch Changes

- [#1828](https://github.com/pyreon/pyreon/pull/1828) [`f107ee9`](https://github.com/pyreon/pyreon/commit/f107ee9951cc6e17fe8e4f41b4f3e19606a887fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(manifests): correct API inaccuracies that feed llms.txt / llms-full.txt / MCP `get_api`

  Several package manifests carried inaccuracies that would break copied code. Corrected
  against source + regenerated the AI-facing doc surfaces (`@pyreon/mcp`'s `api-reference.ts`
  ships the corrected `get_api` data):

  - **rx**: removed the fabricated "curried operators" model — `pipe(source, ...fns)` threads
    the value through plain `(value) => value` transforms; `filter`/`map`/`sortBy` are always
    2-arg `(source, …)` (no 1-arg curried form).
  - **hotkeys**: the real option is `enableOnInputs` (not the fabricated `enableOnFormElements`);
    scopes are not reference-counted.
  - **url-state**: options are `debounce` / `replace` (not `debounceMs` / `replaceState`); SSR
    initializes to the default value (it does not read the request URL).
  - **storage**: custom-backend methods are `get` / `set` / `remove`; serializer options are
    `serializer` / `deserializer`.
  - **document**: the format string is `google-chat` (not `gchat`).

- [#1634](https://github.com/pyreon/pyreon/pull/1634) [`243ed9a`](https://github.com/pyreon/pyreon/commit/243ed9a1876867dbf67d61c0879a6738c81808a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/primitives` now has a manifest, so the 15 canonical multiplatform primitives (Stack/Inline/Layer/Scroll/Spacer/Text/Heading/Image/Icon/Button/Press/Link/Field/Toggle/Modal) plus `<WebView>` and the `<Web>`/`<NativeIOS>`/`<NativeAndroid>` escape hatches are queryable via the MCP `get_api` tool (and appear in `llms.txt` / `llms-full.txt`). Each entry documents the real props, the per-target mapping (DOM / SwiftUI / Compose), and the native gotchas (e.g. `<Inline>` is a non-wrapping `Row` on Android, `onPress`/`onChangeText` canonical handlers). This is the AI-facing primitive reference for building multiplatform apps one-shot; pair it with `get_pattern({ name: "multiplatform" })`.

- Updated dependencies [[`b3957fa`](https://github.com/pyreon/pyreon/commit/b3957fa6f913410e90f917ebce560a1bf85c2dd8), [`f1e46fb`](https://github.com/pyreon/pyreon/commit/f1e46fb08da6a0fdf03f1eab8abc95ad0643def1), [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50), [`d2d3cb4`](https://github.com/pyreon/pyreon/commit/d2d3cb4a6f585a59333ef5c28c1ba4eefa10e4ea), [`544c425`](https://github.com/pyreon/pyreon/commit/544c425b6bcf95f772ea04a5e740fb27fa6938d1), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0), [`e8d945f`](https://github.com/pyreon/pyreon/commit/e8d945fe7a7c23307b0b7d88eeb4cc060224b3a5), [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de), [`a8a8b41`](https://github.com/pyreon/pyreon/commit/a8a8b41ae001883710cd6cd4e4c367987dd6312d)]:
  - @pyreon/compiler@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`ec41abf`](https://github.com/pyreon/pyreon/commit/ec41abf8c6aaf8dbf442fb6c8e194ab607238e77), [`10bdb4a`](https://github.com/pyreon/pyreon/commit/10bdb4a449151a70ae2d1ffc1bf4a30f303c5bf0), [`9335e1f`](https://github.com/pyreon/pyreon/commit/9335e1fe75df850ffa6434d3a8f956c4c3e46646), [`3ad3247`](https://github.com/pyreon/pyreon/commit/3ad32475b881b19792c010872fc31024b71b7acb), [`a9788cd`](https://github.com/pyreon/pyreon/commit/a9788cdfbebee4ea7468356c3fcea31a6857f11b)]:
  - @pyreon/compiler@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0

## 0.32.0

### Minor Changes

- [#1388](https://github.com/pyreon/pyreon/pull/1388) [`04525e1`](https://github.com/pyreon/pyreon/commit/04525e1dfc92ff4d7182818c3e9ddaddd8648cbc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `get_content_collection` + `get_content_entry` MCP tools. Lets AI agents navigate a `@pyreon/zero-content` corpus structurally — enumerate collections, list every entry's slug + title, drill into one entry's frontmatter + heading outline — without scraping `import.meta.glob` patterns or reading raw markdown files one at a time.

  ## get_content_collection
  - No args → lists every declared collection across all `content.config.{ts,mts,js,mjs}` in the project (one bullet each: name, type, entry count, content dir).
  - With `name` → returns that collection's metadata + every entry's slug + title + path.

  ## get_content_entry
  - `collection: string` + `slug: string` → returns the entry's relative path, frontmatter (parsed key→value), heading outline (level + text, code-fence-aware), and source size in bytes.
  - Missing-slug case returns nearest-match suggestions filtered against the collection's known slugs.

  ## Implementation

  Pure syntactic walker — reuses `parseContentConfig` + `findContentConfigs` + `deriveSlug` + `readFrontmatter` + `readTitleFromFrontmatter` from `@pyreon/compiler`'s content audit (same module that powers `pyreon doctor --check-content`). No runtime dep on `@pyreon/zero-content`. Works on any project that ships a `content.config.{ts,mts,js,mjs}` declaring `defineCollection({...})` shapes.

  64 unit specs in `content.test.ts` (collection enumeration, entry detail, frontmatter parsing, heading outline + fence-aware extraction, error paths) + 5 server-roundtrip specs in `content-server.test.ts` (empty-project + arg validation). 531/531 MCP specs pass. `tools/list` payload stays under the 1,300 token regression budget.

### Patch Changes

- [#1491](https://github.com/pyreon/pyreon/pull/1491) [`25ddda0`](https://github.com/pyreon/pyreon/commit/25ddda0d540199a7177cf0ccd4b0cab78912986a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Path updates in `pyreon doctor`'s doc-claims gate + the MCP `get_pattern` tool: the docs site moved from `docs/docs/<topic>.md` to `docs/src/content/docs/<topic>.md` (legacy VitePress → Pyreon-native cutover). The doc-claims gate now reads from the new location; the MCP `get_pattern` candidate paths list includes the new `docs/src/content/docs/patterns/` location while keeping legacy locations as fallbacks for downstream consumers on older repo layouts.

- [#1442](https://github.com/pyreon/pyreon/pull/1442) [`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926) Thanks [@vitbokisch](https://github.com/vitbokisch)! - MCP `get_api` now covers `@pyreon/zero-content`'s `<Example>` docs primitive + `registerExamples` + `getOrCreateSharedSignal` helpers. Plus a manifest-renderer fix: literal backslashes in `example` / `mistakes` strings are now escaped during template-literal serialization, so manifest entries containing markdown-fenced code (` ```bash ... ``` `) round-trip without prematurely closing the generated template literal. Affects 9 api-reference regions that previously skipped this escape pass.

- Updated dependencies [[`04525e1`](https://github.com/pyreon/pyreon/commit/04525e1dfc92ff4d7182818c3e9ddaddd8648cbc), [`edaea04`](https://github.com/pyreon/pyreon/commit/edaea04231fc33b585e785bda61e63c14663c045), [`f6f54a2`](https://github.com/pyreon/pyreon/commit/f6f54a254e43f3b36a4c55581381ab582322990e), [`73436e7`](https://github.com/pyreon/pyreon/commit/73436e782319940abde41200299489a809de70d5), [`bfb813b`](https://github.com/pyreon/pyreon/commit/bfb813ba5a883c791a8df22c46fa82cf370c6ebe)]:
  - @pyreon/compiler@0.33.0

## 0.31.0

### Patch Changes

- [#1367](https://github.com/pyreon/pyreon/pull/1367) [`932a54a`](https://github.com/pyreon/pyreon/commit/932a54abc12ba9374e6d28704677df59b388485c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(mcp): expand api-reference coverage for recent zero/head/reactivity APIs

  The published MCP server's `get_api` now answers for the image / font /
  resource-hint / head-defer / wrapSignal features merged since 2026-06-01.
  Adds entries — zero: `createImageRegistry`, `NoOptimize`, `useNoOptimize`,
  `imagePlugin`, `usePreloadFont`, `inferFontMimeType`, `PreloadFontOptions`,
  `fontPlugin`, `fontImportPlugin`, `FontDescriptor`, `usePreconnect`,
  `useDnsPrefetch`, `usePreload`, `PreloadOptions`; reactivity: `wrapSignal`,
  `WrapSignalOptions`; head: `ScriptTag` — and refreshes the stale `<Image>`
  entry to the bi-modal `src` (descriptor | URL) + `optimize` form. Generated
  from the source manifests via `bun run gen-docs`.

  (The companion `src/manifest.ts` changes in `@pyreon/head` / `@pyreon/reactivity`
  / `@pyreon/zero` are gen-docs-only — `manifest.ts` is tree-shaken from each
  package's published `lib/`, so those packages ship no consumer-facing change.)

- Updated dependencies []:
  - @pyreon/compiler@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`8524e24`](https://github.com/pyreon/pyreon/commit/8524e24651184d275d5bf7520d65caade2ef25b8), [`0ef3f45`](https://github.com/pyreon/pyreon/commit/0ef3f4591fdd7339a0dd597dabc27295eeb09669)]:
  - @pyreon/compiler@0.33.0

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

- Updated dependencies [[`404d266`](https://github.com/pyreon/pyreon/commit/404d266a33fd272897e70c59e6baad7f31ccab44), [`e97b8d7`](https://github.com/pyreon/pyreon/commit/e97b8d7a63a3f368c6a1e49a71eb22114b202f81), [`fccddae`](https://github.com/pyreon/pyreon/commit/fccddae860e3126640dbcbd6d5a0ef22ac419f48)]:
  - @pyreon/compiler@0.28.1

## 0.28.0

### Patch Changes

- [#1201](https://github.com/pyreon/pyreon/pull/1201) [`7f446f2`](https://github.com/pyreon/pyreon/commit/7f446f279e344b7db68eaf7c91ddd1a255f89a1f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(lint): `pyreon/color-contrast` rule — flag low-contrast literal-hex pairs (a11y)

  New opt-in frontend accessibility rule. When a style object literal sets BOTH
  `color` and `background`/`backgroundColor` to LITERAL hex colours, it computes
  the WCAG 2.1 relative-luminance contrast ratio and warns when it's below AA
  (4.5:1 for normal text). Catches the exact bokisch.com Lighthouse pairs
  (`#6b7280` on `[#212121](https://github.com/pyreon/pyreon/issues/212121)` = 3.33:1, `#f8f8f8` on `#06b6d4` = 2.28:1).

  **Scope — literal hex pairs only.** It does NOT resolve theme tokens
  (`color: t.color.muted`), CSS template strings, `rgb()`/`hsl()`/named colours,
  or alpha hex. Theme-token contrast (the more common real-world shape) is
  impossible for a static AST walker — it would need to evaluate the theme object
  at its definition site. That belongs in a theme-loading audit, not a syntactic
  lint rule; this covers the hardcoded-hex case it can prove with zero guessing.
  Documented prominently in the rule's JSDoc.

  Off in `recommended`/`strict`/`app`/`lib`; on in `best-practices`. (87 rules
  total; frontend category 7 → 8.) `@pyreon/mcp` api-reference regenerated.

- [#1200](https://github.com/pyreon/pyreon/pull/1200) [`cc4b6b6`](https://github.com/pyreon/pyreon/commit/cc4b6b683e1c1450432f97fc708abda067818e2e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(lint): `pyreon/heading-order` rule — flag skipped heading levels (a11y)

  New opt-in frontend accessibility rule. Flags a heading whose level jumps by
  more than one from the previous heading in the same scope (e.g. `<h1>` followed
  by `<h3>`, skipping `<h2>`) — the axe-core "heading-order" check. Screen-reader
  users navigate by the heading outline; skipped levels break it.

  **Function-scoped** so two sibling components in one file each get their own
  outline (no false positive when component B opens at `<h3>` after component A
  ended at `<h1>`). Off in `recommended`/`strict`/`app`/`lib`; on in
  `best-practices`. (87 rules total; frontend category 7 → 8.)

  Limitations (the "80% case"): only literal `<h1>`–`<h6>` in a single file's
  source order; dynamic-level components (`<Heading level={n}>`) and
  cross-component document order are out of reach for a static walker.
  `@pyreon/mcp` api-reference regenerated from the updated manifest.

- [#1194](https://github.com/pyreon/pyreon/pull/1194) [`1aeb610`](https://github.com/pyreon/pyreon/commit/1aeb610a10ce5069b52b2882a6175a16c16483b3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - chore: move @pyreon/sized-map to packages/core/ + enrich mcp/feature/storage manifests

  **@pyreon/sized-map** — package moved from `packages/internals/` to `packages/core/`
  alongside the other foundational primitives every Pyreon package depends on. The
  package is now published to npm at 0.27.1 with OIDC trusted publishing, so the
  "internal-by-convention" location no longer fits. Updated:

  - `repository.directory` in package.json → `packages/core/sized-map`
  - `bun.lock` workspace dep entry rewritten

  Zero source/runtime changes — every consumer imports `@pyreon/sized-map` by package
  name, never by path. This is a path-only repackage; the published artifact is
  byte-identical.

  **@pyreon/feature** — manifest enriched from 2 → 5 api[] entries:

  - Added `isReference`, `extractFields`, `defaultInitialValues` (helpers exported
    from the package but not in the MCP `get_api` surface before this PR)
  - Added `mistakes[]` to the existing `reference()` entry

  `get_api({ package: 'feature', symbol: 'extractFields' })` now returns a real
  entry instead of 404. No runtime change.

  **@pyreon/mcp** — manifest enriched: 9 of 14 tool entries lacked `mistakes[]`.
  Added foot-gun catalogs for `get_api`, `validate`, `migrate_react`, `get_routes`,
  `get_components`, `get_pattern`, `get_changelog`, `audit_test_environment`,
  `audit_islands`. All 14 tools now have 3-4 documented mistakes grounded in real
  failure modes. No runtime change.

  **@pyreon/storage** — manifest enriched from 4 → 7 api[] entries:

  - Added `useSessionStorage`, `useMemoryStorage`, `setCookieSource` (helpers exported
    but not in the MCP `get_api` surface before this PR)
  - Added `mistakes[]` to existing `useCookie`, `useIndexedDB`, `createStorage`
    entries (e.g. cookie maxAge unit traps, IDB async-init flash-of-default, custom
    backend `undefined` vs `null` return contract)

  No runtime change.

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

- Updated dependencies []:
  - @pyreon/compiler@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`ecceb71`](https://github.com/pyreon/pyreon/commit/ecceb710dc442a93818b7d60f38155a9f8cd71b9), [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e), [`f27477a`](https://github.com/pyreon/pyreon/commit/f27477a681fdc131ea2904940dabb5b8b0e6b9cb), [`76ef68e`](https://github.com/pyreon/pyreon/commit/76ef68efa4daea765ca3eb512be71cc1f7db483c)]:
  - @pyreon/compiler@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/compiler@0.25.1

## 0.25.0

### Patch Changes

- Updated dependencies [[`32ca446`](https://github.com/pyreon/pyreon/commit/32ca44676723f196cf7cde48f78d49c67a8d34d0), [`9f19029`](https://github.com/pyreon/pyreon/commit/9f190298828b4204a617d30d5b7ae4fedd2b3eb1)]:
  - @pyreon/compiler@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`275eb20`](https://github.com/pyreon/pyreon/commit/275eb2038f32374e90c9fe0c3d55f35895f43450), [`47073eb`](https://github.com/pyreon/pyreon/commit/47073ebdd7552c63985f461a663ba98d93538606), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1), [`f22902a`](https://github.com/pyreon/pyreon/commit/f22902a9a9c5f5b8a5192da086a6b4299291dd57), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1)]:
  - @pyreon/compiler@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`6454cb7`](https://github.com/pyreon/pyreon/commit/6454cb794bb82db11e7842cb4a62a3765e3dd3ac), [`eea2972`](https://github.com/pyreon/pyreon/commit/eea29723e36088ec32d3e817e0f5f61606c9b949)]:
  - @pyreon/compiler@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`c3df9db`](https://github.com/pyreon/pyreon/commit/c3df9dbbcf9e939c92e1c4843b59686cdd25589e), [`9a54705`](https://github.com/pyreon/pyreon/commit/9a54705c645ff2c3bee54fa8c6d411d1530b3187), [`bbccaaf`](https://github.com/pyreon/pyreon/commit/bbccaaf3ec2f5dc3eed3e7195a09023fc59575d1), [`24a063c`](https://github.com/pyreon/pyreon/commit/24a063ccfa2ef267927dfd68886be24c397ccd72), [`a086769`](https://github.com/pyreon/pyreon/commit/a0867699bdeca87f34e60fef7aa867a75a24d815), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7)]:
  - @pyreon/compiler@0.20.0

## 0.19.0

### Minor Changes

- [#600](https://github.com/pyreon/pyreon/pull/600) [`81553e2`](https://github.com/pyreon/pyreon/commit/81553e210d64f8ea6639fd9fe08c5b0ba1411dbe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `diagnose` MCP tool v2 — structured-context enrichment (backward-compatible).

  The original `diagnose` took only an error string and matched it against a fixed regex table. That's the "known error message → canned fix" tier — it can't reason about _why_ the app reached the bad state because it never sees the component or the reactive run-up.

  v2 keeps the string-only path **byte-identical** (verified — every existing `diagnose` test passes unchanged) and adds optional structured context:

  - **`componentSource`** → runs `detectPyreonPatterns` over it and maps each hit to the documented `.claude/rules/anti-patterns.md` entry via the `AntiPatternEntry.detectorCodes` bridge. The agent gets "here's the static foot-gun in this component + its catalog explanation," not just the raw error.
  - **`reactiveTrace`** → the causal sequence of signal writes leading to the crash (`ErrorContext.reactiveTrace` from `@pyreon/core`, shipped [#598](https://github.com/pyreon/pyreon/issues/598)). Formatted as a chronological run-up.
  - `filename` / `phase` — optional hints.

  Architecture: the tool is **deterministic and embeds no LLM**. An MCP tool's job is to assemble the richest structured failure context; the agent calling it does the reasoning. This removes model/prompt risk from the framework entirely and keeps the enrichment unit-testable. The pure `enrichDiagnosis(input, deps)` function takes injected dependencies (detector + parsed anti-patterns) so it has no filesystem/server coupling.

  Backward compatibility is a hard contract, not a hope: when no structured context is supplied, `contextLevel` is `'string-only'` and `formatEnrichedDiagnosis` returns exactly the v1 block (the "Could not identify…" fallback or the `**Cause:** / **Fix:** / **Code:** / **Related:**` block). The enrichment sections are appended _only_ when `componentSource` / `reactiveTrace` are present.

  When structured context is supplied but yields nothing (clean component, empty trace) the tool says so explicitly ("no additional findings") rather than implying the base diagnosis is enriched — honest about its own confidence.

  Bisect-verified: forcing `hasStructuredContext = false` made all 7 v2 tests fail while all 14 v1/string-only tests still passed (proving backward-compat is structural, not coincidental); restored → 21/21 pass, no remnant.

  Pairs with [#598](https://github.com/pyreon/pyreon/issues/598) — `reactiveTrace` is the input that makes causal diagnosis possible; this is the consumer of that substrate, sequenced as a separate PR (same [#585](https://github.com/pyreon/pyreon/issues/585)→[#587](https://github.com/pyreon/pyreon/issues/587) layering).

- [#599](https://github.com/pyreon/pyreon/pull/599) [`872f083`](https://github.com/pyreon/pyreon/commit/872f083c6036aa34974abbe425c90d9e0cbbdb66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `explain_error` MCP tool — assembles a structured failure dossier from a full Pyreon error report.

  The rich-context sibling of `diagnose`. `diagnose` matches an error _string_ against known footguns; `explain_error` takes a full `ErrorContext`-shaped report — crucially the **`reactiveTrace`** (the causal sequence of signal writes from `@pyreon/core`'s error reports) — and assembles:

  - The **reactive run-up** (the write sequence, oldest → newest)
  - **Heuristic findings** over that sequence: `empty-trace` (crash is NOT state-driven — don't chase a reactive bug), `last-write-correlation` (the write whose signal name is in the error message), `nullish-then-crash` (a signal set null/undefined that the error references), `write-storm` (same signal written past a loop threshold), `type-flip` (value shape changed: `Array(3)` → `null`)
  - Optional **static detection** (`detectPyreonPatterns` / `detectReactPatterns`) when the component source is supplied
  - **Correlated anti-pattern catalogue** entries (matched via the finding → detector-code mapping, reusing the `get_anti_patterns` loader)

  ```ts
  explain_error({ report: JSON.stringify(errorContext) })
  // errorContext captured via registerErrorHandler(ctx => …) in dev
  ```

  **Architecture (deliberate):** the server only _assembles_ + applies cheap heuristics — it does not call an LLM, hold API keys, or mutate anything. The consuming agent reasons over the dossier; a human gates any patch _by construction_ (the tool returns text only, no write capability). This is the sound, distinctive core of "AI-native self-healing" — self-_explaining_, not autonomous-repairing. The rejected idea (autonomous in-production repair) is structurally impossible here.

  **Why Pyreon can do this and incumbents can't:** the dossier's highest-signal section is the reactive write sequence — _how_ the app reached the failing state, which a stack trace alone can't show. That input only exists because of `@pyreon/core`'s `reactiveTrace` (companion PR [#598](https://github.com/pyreon/pyreon/issues/598)). `explain_error` does not import [#598](https://github.com/pyreon/pyreon/issues/598) — it parses the serialized shape structurally, so it works standalone and gets more useful once apps capture real reactive traces.

  Bisect-verified: disabling the `last-write-correlation` heuristic fails the `explain-error-server.test.ts > assembles a dossier` round-trip; restored → 24 tests pass (19 unit + 5 JSON-RPC). No `TEMP BISECT` remnant. Full `@pyreon/mcp` suite: 473 pass. Manifest-driven — `mcp_overview` + `api-reference.ts` + `llms-full.txt` + `docs/docs/mcp.md` regenerate from the new manifest entry; `gen-docs --check` clean; manifest-snapshot key list updated.

- [#604](https://github.com/pyreon/pyreon/pull/604) [`364d2bd`](https://github.com/pyreon/pyreon/commit/364d2bd49aa3a1a82002408c1eb100c620999249) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Cut MCP consumer token cost — `get_anti_patterns` default ≈76% smaller, plus a per-session-tax trim and a regression gate.

  **Measured** (≈4 chars/token; reproducible via `src/tests/token-budget.test.ts`):

  | surface                                              |  before |  after |    delta |
  | ---------------------------------------------------- | ------: | -----: | -------: |
  | `get_anti_patterns({})` (the common orient call)     |  13,976 |  3,292 | **−76%** |
  | `tools/list` (paid by every consumer, every session) |   1,228 |  1,097 |     −11% |
  | `diagnose` schema (in `tools/list`)                  |     280 |    212 |     −24% |
  | blended working session\*                            | ~17,440 | ~6,620 | **−62%** |

  \* tools/list + mcp_overview + 2×get_api + one `get_anti_patterns({})`.

  **`get_anti_patterns` is now token-frugal by default:**

  - **no args → a COMPACT INDEX** — one line per entry (title + `[detector: <code>]` tag + one-sentence hook). Keeps the per-category `## <Heading>` markers so an agent still discovers categories in one call; only the prose body is elided.
  - `{ name }` → the single matching entry's full body (cheapest drill-in).
  - `{ category }` → that category's full bodies — **unchanged contract** (the existing filtered tests pass untouched).
  - `{ full: true }` → the entire catalog (≈14K), explicit expensive opt-in.

  The old behaviour (no-arg = full dump) was the bloat: an agent calling `get_anti_patterns()` to orient itself ate ~14K tokens to read every full body when it needed the map plus one or two entries. That call is now ~3.3K and the full bodies are one deliberate call away.

  **Per-session tax trim:** schema `.describe()` strings ship in `tools/list` to every consumer on every connection whether or not the tool is ever called. The verbose prose (including the `diagnose` describes I over-wrote in [#600](https://github.com/pyreon/pyreon/issues/600)) is trimmed to terse one-liners; the full param semantics live in the manifest, served on demand via `get_api` / `mcp_overview`. Honest note: this lever is smaller than I estimated — the JSON-Schema _structure_ (param names, types, the nested `reactiveTrace` shape) dominates `tools/list`, not description text — so it's −11%, not the ~40% I projected.

  **Regression gate:** `src/tests/token-budget.test.ts` stands up the real client↔server (in-memory JSON-RPC, the MCP e2e shape) and pins `tools/list` < 1,300 tokens, `get_anti_patterns({})` < 5,000, the index ≥60% smaller than `full`, and `{ name }` cheaper than the index. Bisect-verified: reverting the default to the old full dump fails 4 of these; restored → all pass, no remnant. Budgets sit above the post-PR numbers with head-room so normal catalog growth doesn't trip them — it's a ratchet against re-bloat, not a snapshot.

  No capability lost: every full body is still reachable, just behind an explicit, intentional call instead of being the default firehose. `@pyreon/mcp` suite: 473 tests pass (7 new: 4 token-budget + 3 drill-in paths). gen-docs in sync (manifest entry rewritten, api-reference regenerated).

### Patch Changes

- [#622](https://github.com/pyreon/pyreon/pull/622) [`5fb461a`](https://github.com/pyreon/pyreon/commit/5fb461aaf9fcc8d2a624af1442f4db97fd7f33c9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/compiler` onto the manifest-driven docs pipeline.

  `@pyreon/compiler` was the last core-layer package with NO `src/manifest.ts` — its `llms.txt` / `llms-full.txt` / MCP `api-reference.ts` surfaces did not exist at all (it was simply absent from every generated doc, and `get_api(compiler, …)` 404'd for the entire public surface including the Reactivity-Lens). This is the cause-level fix behind the "Lens docs enrichment" follow-up: the Lens couldn't be documented because the package it lives in wasn't on the pipeline.

  **Added** `packages/core/compiler/src/manifest.ts` via `defineManifest()` — 18 `api[]` entries (the full public surface from `src/index.ts`): `transformJSX`, `transformJSX_JS`, `analyzeReactivity`, `formatReactivityLens`, `detectReactPatterns`, `migrateReactCode`, `hasReactPatterns`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `auditTestEnvironment`, `formatTestAudit`, `auditIslands`, `formatIslandAudit`, `auditSsg`, `formatSsgAudit`, `transformDeferInline`, `generateContext`. Every entry carries an accurate `signature` + dense `summary`; the real foot-guns get `mistakes[]` (the dual-backend invisibility trap, the SSR-needs-`h()`-not-`_tpl()` trap, `knownSignals` cross-module seeding, the Lens asymmetric-precision contract, the enforced `fixable: false` invariant); `analyzeReactivity` / `formatReactivityLens` are flagged `stability: 'experimental'`; 3 package-level `gotchas` (dual backend, Lens is editor-only, detectors are not codemods).

  **Wiring:** added `@pyreon/manifest` as a `workspace:*` devDependency on `@pyreon/compiler` (matches the `@pyreon/lint` convention — `manifest.ts` is gen-docs-only, never imported by `src/index.ts`, so it's tree-shaken from the published `lib/`). Added the `// <gen-docs:api-reference:start/end @pyreon/compiler>` marker pair to `packages/tools/mcp/src/api-reference.ts` (core-layer slot, between `@pyreon/core` and `@pyreon/router`). `bun run gen-docs` regenerated the `llms.txt` bullet, the `llms-full.txt` `## @pyreon/compiler` section, and the 18-entry MCP api-reference region; updated the hand-prose `## Core Framework` count 6 → 7.

  **No runtime or API change** — purely additive doc-pipeline metadata. `gen-docs --check` in sync; lint 0 errors; typecheck clean (compiler + mcp); compiler 1053 tests, mcp 497, manifest 135 all green; `check-manifest-depth` passes (compiler enters at port-grade density and is intentionally NOT added to `LOCKED` — it's the visible migration backlog, not yet at flagship density). New `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + the experimental-flag and foot-gun-catalog assertions locally in addition to the CI `Docs Sync` gate.

- [#629](https://github.com/pyreon/pyreon/pull/629) [`29788dc`](https://github.com/pyreon/pyreon/commit/29788dc7ae5a52daab204b6205fe39f56703d980) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/elements` onto the manifest-driven docs pipeline.

  `@pyreon/elements` is the structural layer every styled / rocketstyle component renders through (`Element` / `Text` / `List` / `Overlay` / `useOverlay` / `Portal` / `Iterator`), but it had only a one-line hand-written `llms.txt` bullet and **no `src/manifest.ts`, no `llms-full.txt` section, and no MCP api-reference region** — `get_api(elements, Element|Overlay|useOverlay|…)` 404'd. PR D of the recommended manifest-coverage follow-up sequence (PR A = the doc-claim correction [#623](https://github.com/pyreon/pyreon/issues/623); [#622](https://github.com/pyreon/pyreon/issues/622) = compiler; [#624](https://github.com/pyreon/pyreon/issues/624) = runtime-server; PR C = styler [#628](https://github.com/pyreon/pyreon/issues/628) — all merged; this branch rebased onto post-[#628](https://github.com/pyreon/pyreon/issues/628) `origin/main`).

  **Added** `packages/ui-system/elements/src/manifest.ts` via `defineManifest()` — **10 `api[]` entries** (`Element`, `Text`, `List`, `Overlay`, `useOverlay`, `OverlayProvider`, `Portal`, `Iterator`, `Util`, `Provider`) with accurate signatures + dense summaries + the real elements foot-guns in `mistakes[]`: `direction="row"` is invalid (`inline` / `rows` / `reverseInline` / `reverseRows`); layout props are primitive ATTRS not styler `.theme()` CSS; the 2026-Q2 simple-path fast path moves the tag to `props.as` and layout under `props.$element.*`; void-tag children are dropped; `Overlay`'s positioning/flip/ESC/click-outside/scroll/hover-delay all live in `useOverlay` (never reimplement); `Portal` nests a per-instance wrapper inside the DOMLocation (DOM assertions traverse one level deeper); `Iterator`'s four-overload Simple/Object/Children/Loose type system. 4 package `gotchas`.

  **Wiring:** `@pyreon/manifest` `workspace:*` devDep (the `@pyreon/lint` / `@pyreon/compiler` / `@pyreon/runtime-server` / `@pyreon/styler` convention — gen-docs-only, tree-shaken from published `lib/`). Surgical 1-line bun.lock add; `bun install --frozen-lockfile` verified (fresh-worktree version-field churn reverted to base). api-reference marker pair added in the ui-system group (after `@pyreon/styler`, before `@pyreon/storybook`). `bun run gen-docs` regenerated the `llms.txt` bullet (in place — elements already had one), the `llms-full.txt` `## @pyreon/elements` section, and the 10-entry MCP region.

  **`@pyreon/mcp` bundle budget — no bump needed in this PR.** The 10-entry api-reference region is bundled into `@pyreon/mcp`'s main entry, but the focused single-package bump PR [#627](https://github.com/pyreon/pyreon/issues/627) (`chore(ci): bump @pyreon/mcp bundle budget — RED on main`) already raised the budget to `142848` on `main`. This branch's measured `@pyreon/mcp` gzipped main entry is `122629` bytes — comfortably under `142848` — so the elements region fits within [#627](https://github.com/pyreon/pyreon/issues/627)'s headroom and no further `scripts/bundle-budgets.json` change is required here. (An earlier revision of this branch carried its own `153344` bump; rebasing onto post-[#627](https://github.com/pyreon/pyreon/issues/627) `main` made it redundant and it was dropped in favour of [#627](https://github.com/pyreon/pyreon/issues/627)'s value.)

  **No runtime or API change** — purely additive doc metadata. `gen-docs --check` in sync; lint **0 errors** (303 pre-existing warnings, same class as prior PRs); typecheck clean (elements + mcp); elements 461 tests, mcp 497 all green; new `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + the layout-in-attrs and Portal-wrapper foot-gun assertions locally; `check-manifest-depth` passes (elements enters at port-grade density, intentionally NOT added to `LOCKED` — visible migration backlog, not yet flagship).

  The `renderStringLiteral` backslash hazard documented by [#628](https://github.com/pyreon/pyreon/issues/628) in `.claude/rules/anti-patterns.md` was applied from the start here — manifest prose is backslash-free (plain single-backtick code spans, no nested backtick escapes), so no serializer-escape parse error and no further anti-patterns.md change was required for this PR.

- [#643](https://github.com/pyreon/pyreon/pull/643) [`b4de7e0`](https://github.com/pyreon/pyreon/commit/b4de7e0f0eb9134325eb6d87db6250064a494d51) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useHead({ speculationRules })` — declarative Speculation Rules support (E12).

  **Origin: the Qwik architecture analysis.** A deep Pyreon-vs-Qwik review concluded the famous "resumability / zero-JS-for-free" thesis was already measured-and-shelved here (the Tier-2 spike: ~28% ceiling, depth-invariant, demo-vs-prod 38× variance — see `SPIKE.md` on `spike/tier2-resumability`). Decomposing Qwik into its separable ideas, **exactly one** cleared the "worth implementing" bar: native speculative loading (Q4) — and `@pyreon/head` already emits `<script>` tags with a body, so it collapses to a thin, idiomatic helper that mirrors the existing `jsonLd` convenience line-for-line. The resumability spike itself was NOT re-run (it would contradict its own measured verdict); the dead bytes thesis was NOT touched.

  **What this adds.** A new opt-in `speculationRules?: SpeculationRules` field on `UseHeadInput` (plus exported `SpeculationRules` / `SpeculationRule` / `SpeculationEagerness` types). It auto-wraps the object as a single `<script type="speculationrules">` tag — supported browsers prefetch or fully prerender the next document(s) for near-instant navigation; unsupported browsers ignore it (no polyfill). Both `source: 'list'` (explicit URLs) and `source: 'document'` (CSS-selector predicate — the Qwik "prefetch by intent" shape) are typed. **Zero runtime JS, opt-in (nothing emitted unless called), SSR + client for free** (rides the existing head pipeline, including its `</script>`-breakout escaper), deduplicated by a single key. No default behavior change.

  **Run as a bounded spike with kill-criteria fixed first** (the codebase's own Tier-2 methodology), shipped only because both load-bearing criteria passed:

  1. **Correctness & SSR-safety — ✅ 0 defects.** 7 unit specs: SSR single-block emission + valid-JSON round-trip, CSR `document.head` sync, key dedup (innermost wins, never two blocks), reactive regen on signal change, `document`-source predicate round-trip, opt-in absence, and XSS-safety (`/x</script><b>pwn` URL → escaped, JSON still parses back to the original).
  2. **Real-Chromium browser acceptance — ✅.** A `*.browser.test.tsx` spec asserts in real Chromium: the script lands in `<head>`, `HTMLScriptElement.type === 'speculationrules'`, the body is valid JSON that round-trips, and Chromium raises **zero** speculation-rules parse errors. (Whether Chromium then prefetches/prerenders is browser-discretionary + headless-flag-dependent and is **intentionally not asserted** — the framework's contract is "emit a correct, valid declarative hint", same as `<link rel=prefetch>`. The docs + manifest mistakes state this explicitly; no measured-TTI claim is made.)
  3. **Net value over existing prefetch — qualitatively yes, honestly framed.** `RouterLink prefetch=intent` warms loader _data_ for in-app client-side nav; Speculation Rules warm the _document_ at the platform level for full navigations — a strictly additional, complementary capability the framework didn't expose. Not overclaimed as a guaranteed perf win.

  **Validation.** `@pyreon/head`: 107 unit + 10 real-Chromium browser tests pass (+7/+1 new). Typecheck clean (head + mcp). `bun run lint` 0 errors. `gen-docs --check` in sync (manifest feature + mistakes added; `api-reference.ts` head region regenerated → the `@pyreon/mcp` patch). `@pyreon/mcp` 497 tests pass. Docs surfaces updated in-PR: `manifest.ts`, `docs/docs/head.md` (intro + `UseHeadInput` interface + a new `## Speculation Rules` section with the honest hint-not-guarantee framing), `index.ts` type exports. No new anti-pattern or lint rule discovered (the hint-not-guarantee caveat is documented as a manifest `mistakes[]` entry).

  No bug fixed → the bisect-verify mandate (revert fix → assert failure) does not apply; this is a new additive capability, stated plainly rather than fabricating a regression.

- [#615](https://github.com/pyreon/pyreon/pull/615) [`8e4b607`](https://github.com/pyreon/pyreon/commit/8e4b607b01c6399153bd504f1411f213db987a9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: reconcile manifest doc-metadata with source

  `useTransition()` / `useMiddlewareData()` manifest entries documented the
  wrong shape (`{ isTransitioning }` / `<T>(): T`); source returns reactive
  accessors (`() => boolean`, `() => Record<string, unknown>`). The mcp
  `get_pattern` summary said "Eight foundational patterns" — actually 16.
  Manifest-only / regenerated-api-reference; no runtime behavior change.

- [#606](https://github.com/pyreon/pyreon/pull/606) [`fde0f41`](https://github.com/pyreon/pyreon/commit/fde0f41ad6312ad0ee45d8e70ece965d7c4fec41) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix the biggest MCP `get_api` quality gap: enrich + correct the two thinnest fundamentals manifests, and add a ratchet so density can't silently erode.

  **The gap (measured, via the authoritative `findManifests` loader — the same one `get_api` uses):**

  - `@pyreon/rx`: **3** `api[]` entries for 37 functions. `get_api(rx, sortBy)` / `(rx, debounce)` / `(rx, search)` / `(rx, groupBy)` all **404'd** — agents got nothing for the most-used transforms.
  - `@pyreon/store`: `StoreApi` referenced **3× in `seeAlso`** with no `api[]` entry — `get_api(store, StoreApi)` 404'd despite being the central return type.

  **Plus four real inaccuracies in the existing rx manifest** that were actively _misleading_ AI agents (found by grounding every claim in source, not assuming):

  1. "signals detected by checking for a `.subscribe` method" — false; detection is purely `typeof source === "function"` (`rx/src/types.ts`).
  2. "pass `items` not `() => items()`" — backwards; an accessor wrapper _is_ a function and works. The real mistake is passing a resolved `items()` (static path, never updates).
  3. `groupBy` documented as returning `Computed<Map<…>>` — it returns `Record<string, T[]>` (keys `String()`-coerced).
  4. `search` documented as `{ keys: [...] }` options + "fuzzy" — it's a positional `keys` array and plain case-insensitive `String.includes` (not fuzzy).

  **Fixed (delta, authoritative counts):**

  - `@pyreon/store`: 5 → **6** entries, 2 → **6** with `mistakes[]` (added `StoreApi` entry; added grounded foot-gun catalogs to `addStorePlugin` / `resetStore` / `resetAllStores`; expanded `defineStore`). Every foot-gun traced to real source behaviour (plugin-runs-once-at-creation, silent `patch({typoKey})` no-op, `__proto__` guard, registry-detach semantics, `store.pluginRun` O(stores×plugins)).
  - `@pyreon/rx`: 3 → **9** entries, 2 → **9** with `mistakes[]` (added `map`/`sortBy`/`groupBy`/`search`/`debounce`/`throttle`; beefed `filter`/`pipe`/`rx`) **and the 4 inaccuracies corrected** across summary, longExample, gotchas, and per-entry notes.

  **Proven end-to-end:** a real MCP client↔server round-trip confirms `get_api(rx, sortBy|debounce|search|groupBy)` and `get_api(store, StoreApi)` now resolve with `Common mistakes` sections (were 404), and `get_api(rx, groupBy)` returns `Record`, not `Map`, through the live tool.

  **Structural fix so this can't recur:** new `scripts/check-manifest-depth.ts` ratchet + required `Check Manifest Depth` CI job. `LOCKED` records each migrated package's _achieved_ `{ minEntries, minWithMistakes }` (store 6/6, rx 9/9, query 16/11, form 7/7 — counted via `findManifests`). The gate fails if a locked package erodes; not-yet-migrated packages are intentionally absent (the visible backlog) so it never flag-days CI. Bisect-verified: removing the `StoreApi` entry fails the gate on `@pyreon/store`; restored → passes.

  Per-package `manifest-snapshot` tests updated (regenerated inline snapshots now capture the _corrected_ content; regression-guard assertions added so the 4 inaccuracies can't reappear). `gen-docs` regenerated `llms.txt` / `llms-full.txt` / `api-reference.ts` — in sync.

- [#624](https://github.com/pyreon/pyreon/pull/624) [`8a300bf`](https://github.com/pyreon/pyreon/commit/8a300bf0e6fe7532bb6ae4670a8d64258d64e25f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/runtime-server` onto the manifest-driven docs pipeline.

  `@pyreon/runtime-server` is the SSR/SSG renderer (`renderToString` / `renderToStream` / `runWithRequestContext` / `configureStoreIsolation` / `decodeKeyFromMarker`) — a real server API surface AI agents query — but it had NO `src/manifest.ts`, no api-reference markers, and was entirely absent from `llms.txt` / `llms-full.txt` / MCP `api-reference.ts`. `get_api(runtime-server, …)` 404'd for the whole surface. PR B of the recommended manifest-coverage follow-up sequence (PR A = the doc-claim correction, [#623](https://github.com/pyreon/pyreon/issues/623); [#622](https://github.com/pyreon/pyreon/issues/622) = compiler).

  **Added** `packages/core/runtime-server/src/manifest.ts` via `defineManifest()` — all 5 public exports as `api[]` entries with accurate signatures + dense `summary` + the real SSR foot-guns in `mistakes[]`: SSR is one-shot (no server reactivity; signals snapshot at render time), Suspense streams out-of-order with a 30s-timeout-keeps-fallback contract, `runWithRequestContext` must wrap the whole `prefetch + render` sequence or loader data is lost, `configureStoreIsolation` MUST be called once at startup or concurrent requests share one global store registry (cross-user SSR state bleed), `<head>` flushes before Suspense resolves. 3 package gotchas (no server reactivity / usually consumed via `@pyreon/server` / the server `typeof process` dev-gate convention).

  **Wiring:** `@pyreon/manifest` added as a `workspace:*` devDependency (the `@pyreon/lint` / `@pyreon/compiler` convention — `manifest.ts` is gen-docs-only, tree-shaken from published `lib/`). Surgical 3-line bun.lock add; `bun install --frozen-lockfile` verified (unrelated fresh-worktree version-field churn reverted to base). api-reference marker pair added between the `@pyreon/runtime-dom` and `@pyreon/store` regions; `bun run gen-docs` regenerated the `llms.txt` bullet, the `llms-full.txt` `## @pyreon/runtime-server` section, and the 5-entry MCP region; hand-prose `## Core Framework` count 6 → 7.

  **No runtime or API change** — purely additive doc metadata. `gen-docs --check` in sync; lint 0 errors; typecheck clean (runtime-server + mcp); runtime-server 143 tests, mcp 497, manifest 135 all green; `check-manifest-depth` passes (runtime-server enters at port-grade density and is intentionally NOT added to `LOCKED` — visible migration backlog, not yet flagship). New `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + the foot-gun-catalog assertions locally in addition to the CI `Docs Sync` gate.

- [#628](https://github.com/pyreon/pyreon/pull/628) [`5431467`](https://github.com/pyreon/pyreon/commit/5431467ac41ccd1374359120b3e71f4af5d6745e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Migrate `@pyreon/styler` onto the manifest-driven docs pipeline.

  `@pyreon/styler` is the CSS-in-JS engine (`styled` / `css` / `keyframes` / `createGlobalStyle` / `useCSS` / theming / `StyleSheet`) — one of the most-queried real-API surfaces in the ui-system, but it had only a one-line hand-written `llms.txt` bullet and **no `src/manifest.ts`, no `llms-full.txt` section, and no MCP api-reference region**. `get_api(styler, styled|css|useTheme|…)` 404'd. PR C of the recommended manifest-coverage follow-up sequence (PR A = the doc-claim correction [#623](https://github.com/pyreon/pyreon/issues/623); [#622](https://github.com/pyreon/pyreon/issues/622) = compiler; [#624](https://github.com/pyreon/pyreon/issues/624) = runtime-server — all merged).

  **Added** `packages/ui-system/styler/src/manifest.ts` via `defineManifest()` — **19 `api[]` entries** covering the consumer-facing surface (`styled`, `css`, `keyframes`, `createGlobalStyle`, `useCSS`, `useTheme`, `useThemeAccessor`, `ThemeProvider`, `ThemeContext`, `createSheet`, `StyleSheet`, `sheet`, `resolve`, `normalizeCSS`, `resolveValue`, `clearNormCache`, `buildProps`, `filterProps`, `isDynamic`) with accurate signatures + dense summaries + the real CSS-in-JS foot-guns in `mistakes[]`: `$`-transient props are not forwarded to the DOM; `css`/`keyframes`/`createGlobalStyle` return lazy/name/component values (not strings, not side-effecting); `useTheme()` snapshots vs `useThemeAccessor()` tracks; `buildProps`/`filterProps` copy DESCRIPTORS not values to preserve the `_rp` reactive-prop contract; singleton-sheet-vs-`createSheet` isolation. 4 package `gotchas`.

  **Wiring:** `@pyreon/manifest` `workspace:*` devDep (the `@pyreon/lint` / `@pyreon/compiler` / `@pyreon/runtime-server` convention — gen-docs-only, tree-shaken from published `lib/`). Surgical 1-line bun.lock add; `bun install --frozen-lockfile` verified (fresh-worktree version-field churn reverted to base). api-reference marker pair added in the ui-system group (between `@pyreon/unistyle` and `@pyreon/storybook`). `bun run gen-docs` regenerated the `llms.txt` bullet (in place — styler already had one), the `llms-full.txt` `## @pyreon/styler` section, and the 19-entry MCP region.

  **No runtime or API change** — purely additive doc metadata. `gen-docs --check` in sync; lint **0 errors** (303 pre-existing warnings, same class as prior PRs); typecheck clean (styler + mcp); styler 410 tests, manifest 135 all green; new `manifest-snapshot.test.ts` (5 specs) locks the rendered bullet/section/api-reference shape + foot-gun-catalog assertions locally; `check-manifest-depth` passes (styler enters at port-grade density, intentionally NOT added to `LOCKED` — visible migration backlog, not yet flagship).

  **Authoring note for the next ui-system migration**: `@pyreon/manifest`'s `renderStringLiteral` serializer escapes backtick + `${` when emitting MCP entries into `api-reference.ts`, but does NOT escape literal backslashes. A `summary`/`mistakes` string whose RESOLVED value contains a literal `\` (e.g. from over-escaped nested ``\`…\``` code spans) emits `\\\`` → the raw backtick prematurely closes the generated template literal → `api-reference.ts` parse error. Keep manifest prose backslash-free: use plain single-backtick code spans for identifiers, never nested backtick-in-backtick escapes; `${`-in-prose is fine (serializer-escaped, round-trips). Documented in `.claude/rules/anti-patterns.md`.

- Updated dependencies [[`5fb461a`](https://github.com/pyreon/pyreon/commit/5fb461aaf9fcc8d2a624af1442f4db97fd7f33c9), [`5b69841`](https://github.com/pyreon/pyreon/commit/5b69841a6ab30963977e276d120c33d66682da23), [`e274fce`](https://github.com/pyreon/pyreon/commit/e274fceeb37d0893c7425463e443185388fce475), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`6472de0`](https://github.com/pyreon/pyreon/commit/6472de00ffdbcff1fd453c125c404b75fc5cc46d), [`0408e47`](https://github.com/pyreon/pyreon/commit/0408e475e63770996eff17bfb6ac318e89c45df4), [`7e0fe1a`](https://github.com/pyreon/pyreon/commit/7e0fe1a4f7cbb68f7647d85bef843de90d04d506), [`c5b2ea2`](https://github.com/pyreon/pyreon/commit/c5b2ea2fe0df3f52b2af21e0d79b1e391ca9fad5), [`6581f07`](https://github.com/pyreon/pyreon/commit/6581f073293a72360fe9391990d08316e0dc5b4b), [`070a0ec`](https://github.com/pyreon/pyreon/commit/070a0ec687ad598cf15963e5615bb1d8c81933a3)]:
  - @pyreon/compiler@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`f35e69b`](https://github.com/pyreon/pyreon/commit/f35e69b2ab53474ecf0ffb792866bc27215b68c3)]:
  - @pyreon/compiler@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/compiler@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.16.0

## 0.14.0

### Minor Changes

- [#311](https://github.com/pyreon/pyreon/pull/311) [`602446b`](https://github.com/pyreon/pyreon/commit/602446bb49e6ea95fe9d2dbc7774bbf9a66da80d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Test-environment audit (T2.5.7) — scans every `*.test.ts(x)` under `packages/` for mock-vnode patterns (the PR [#197](https://github.com/pyreon/pyreon/issues/197) bug class: tests that construct `{ type, props, children }` literals or a custom `vnode()` helper instead of going through the real `h()` from `@pyreon/core`). Classifies each file as HIGH / MEDIUM / LOW based on the balance of mock literals, helper definitions, helper call-sites, real `h()` calls, and the `@pyreon/core` import.

  Scanner lives in `@pyreon/compiler` (`auditTestEnvironment`, `formatTestAudit`) so both `@pyreon/mcp` and `@pyreon/cli` can use it without pulling in each other.

  - **MCP**: new `audit_test_environment` tool. Options `minRisk` (default `medium`) and `limit` (default 20). Scans 400+ test files in ~50ms.
  - **CLI**: `pyreon doctor --audit-tests` appends the audit output. `--audit-min-risk high|medium|low` to filter. Honors `--json` for machine-readable output.

- [#310](https://github.com/pyreon/pyreon/pull/310) [`94c63f9`](https://github.com/pyreon/pyreon/commit/94c63f9426ef0ce64ad8883dd571fd87b0401f88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New MCP `get_changelog` tool (T2.5.8). AI agents can fetch recent release notes for any `@pyreon/*` package without scraping `git log` or reading raw markdown. Parses changesets-populated `CHANGELOG.md` files, filters out ceremonial version bumps (pure dependency-update releases), and returns the N most recent substantive versions. Accepts the short slug (`"query"`) or the fully-qualified name (`"@pyreon/query"`). Options: `limit` (default 5), `includeDependencyUpdates` (default false), and `since` (filter to versions strictly newer than a floor — useful when an agent knows the version it was trained against and wants just the delta). Complements the existing `get_pattern` + `get_anti_patterns` proactive-docs trio — `get_changelog` answers "what changed recently" while `get_api` answers "what is it now".

- [#309](https://github.com/pyreon/pyreon/pull/309) [`7313617`](https://github.com/pyreon/pyreon/commit/731361719e4ab6fb29bd13265802b36382149a7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two new MCP tools for AI coding assistants (T2.5.3 + T2.5.4). `get_pattern({ name })` fetches a "how do I do X in Pyreon" pattern body from `docs/patterns/<name>.md` — 8 foundational patterns ship today (dev-warnings, controllable-state, ssr-safe-hooks, signal-writes, keyed-lists, reactive-context, event-listeners, form-fields). `get_anti_patterns({ category? })` parses `.claude/rules/anti-patterns.md` and returns per-category listings with detector tags surfaced inline. Complements the reactive `validate` tool from T2.5.2: patterns + anti-patterns are proactive (called BEFORE writing code), `validate` is reactive (called AFTER). Both tools walk up from `process.cwd()` to locate the source files so they work across worktrees and monorepo layouts; a helpful miss message prints when running outside the Pyreon repo.

- [#307](https://github.com/pyreon/pyreon/pull/307) [`4638c27`](https://github.com/pyreon/pyreon/commit/4638c2761ec34b1102a36c4675cfcfa805c2168c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pyreon-specific anti-pattern detector for the MCP `validate` tool (T2.5.2). `@pyreon/compiler` exports a new `detectPyreonPatterns(code, filename)` AST walker catching 9 "using Pyreon wrong" mistakes — `for-missing-by` / `for-with-key` on `<For>`, `props-destructured` at component signatures, `process-dev-gate` (dead code in Vite browser bundles), `empty-theme` no-op chains, `raw-add-event-listener` / `raw-remove-event-listener`, `date-math-random-id` ID schemes, and `on-click-undefined`. `@pyreon/mcp`'s `validate` tool now merges these diagnostics with the existing React detector output, sorted by source line. Every detected pattern is grounded in `.claude/rules/anti-patterns.md` — each bullet there carries a `[detector: <code>]` tag so contributors see what runs statically vs what remains doc-only.

### Patch Changes

- Updated dependencies [[`aa8e61b`](https://github.com/pyreon/pyreon/commit/aa8e61b873b7d42c60a613f57841a75293080c8a), [`602446b`](https://github.com/pyreon/pyreon/commit/602446bb49e6ea95fe9d2dbc7774bbf9a66da80d), [`4638c27`](https://github.com/pyreon/pyreon/commit/4638c2761ec34b1102a36c4675cfcfa805c2168c), [`83aa9ab`](https://github.com/pyreon/pyreon/commit/83aa9abbc52d423dfc9d45a3b0a4e048b161186d)]:
  - @pyreon/compiler@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.12.11

## 0.7.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.6.0

## 0.5.7

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.7

## 0.5.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.6

## 0.5.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.5.2

## 0.5.1

### Patch Changes

- Unify project scanner into @pyreon/compiler, fix JSX type declarations for published packages, update dependencies, and resolve build compatibility with rolldown 1.15.0.

- Updated dependencies []:
  - @pyreon/compiler@0.5.1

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
  - @pyreon/compiler@0.5.0
