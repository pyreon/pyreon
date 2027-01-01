# @pyreon/vite-plugin

## 0.64.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/compiler@0.64.0

## 0.63.0

### Patch Changes

- [#5858](https://github.com/pyreon/pyreon/pull/5858) [`48c3c8a`](https://github.com/pyreon/pyreon/commit/48c3c8ac8b189af1f17fcc439b97bc24554d6920) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A package that has a copy of Pyreon in its own file, for example a widget built as one minified file, keeps all it needs in an app that only mounts. Until now such a widget lost the code that takes over the query data of a server-rendered page, and loaded that data again.

  Upgrade: none.

- [#5876](https://github.com/pyreon/pyreon/pull/5876) [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element, and a function of a Pyreon package, lowers for iOS and Android as what its name stands for, however a file names it:

  - `import { Container as Grid } from '@pyreon/coolgrid'`, `import * as P from '@pyreon/primitives'` with `<P.Stack>`, and `const Row = Stack`
  - `signal`, `computed`, `effect` and `batch` from `@pyreon/store`, and every other export that one Pyreon package takes from another
  - the same through a file of the app: `export const Row = Stack` in `./ui`
  - `attrs({ component: P.Stack })`, and a base imported under another name because the component has the name of the element (`const Stack = attrs({ component: Base })`)

  What your app itself calls like an export is yours, in every scope: a prop `effect`, a store key `batch`, a constant `signal`, a function `announce`, a type `useOnline`. It keeps its name in Swift and Kotlin, and an alias of the export beside it (`announce as say`) is lowered.

  Where a native runtime or the platform has a function of that name itself (`compact`, `step`, `useParams`; `max`, `print`, `run`, `listOf`), yours has a `_` at its end in Swift and Kotlin: `compact_`. So `format={compact}` with your own function and `format={short}` with `import { compact as short } from '@pyreon/charts'` are two formats, and a `max` of yours can use `Math.max`. Swift or Kotlin that you write by hand and that calls such a function of your app needs the `_`.

  A prop, a store key and a type keep their name. A prop `max` or a store key `print` can stand beside `Math.max` and `console.log`. Where a component has a prop, or a store or model a key, with the name of a runtime's function that its own native code calls (a prop `compact` beside an axis with `format={compact}`), the build for iOS stops and says which one to rename.

  A prop with the name of an array or signal method (`reverse`, `join`, `peek`) is the function that the component gets: `props.reverse()` calls it.

  A component that takes its props apart with another name or a default (`function Card({ label: title = 'a' }: Props)`) lowers also where a function or a block inside declares `title` again. An `effect` that reads such a prop runs once, as on the web: what the parameter takes apart is the value from the start. Read `props.title` in the effect to follow it.

  An import of `fillBy` or `shadeBy` from `@pyreon/charts` no longer warns that it has no native lowering: both have one.

  Warnings and errors have the names of the file: `<Grid …>` and `cell(…)`, not `<Stack …>` and `signal(…)`.

  An element from another package that has the name of a built-in one (`import { Text } from '@acme/kit'`), and a component of another file that a constant gives another name, stop the build with the name and what to write. On Android, a built-in element under another name (`import { Text as Label }`) beside a component of the app that has its name stops too. So does an element that is neither imported nor declared: a native build does not read `jsxAutoImport.mappings` of the Vite config.

  Upgrade: manual — for authors of plugins of the native compiler. An element is claimed by the package and the export it stands for, so remove `ElementLowering.aliasable` and `ElementClaimGuard`. `namedTag` reads `P.Stack` too. `ElementRegistry.find` takes the element instead of its tag, `hasTag` is gone, and `rewriteElement` sees the name of the export in `el.tag`. `calls`, `identifiers` and `tier2Calls` mean the exports of the plugin's own `modules`: a function of the same name from another package is not reported as the plugin's. To hold a declaration of the app against a key that the app wrote, compare with `authorsNames(name)` from `@pyreon/native-compiler/plugin-api`.

- [#5899](https://github.com/pyreon/pyreon/pull/5899) [`dac8acc`](https://github.com/pyreon/pyreon/commit/dac8acc6d0adb1391eb27cf55a2ec7aaaf3e66a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The dev server finds the packages of an app at its start also when no `tsconfig.json` sets `jsxImportSource`, as in a JavaScript app. It looked for React's JSX runtime there, printed "Failed to run dependency scan", and bundled the packages at the first request. The plugin gives the setting for this, as it does for the files that are served and built: a value that an app has for `optimizeDeps.rolldownOptions.transform.jsx` is replaced.
- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a)]:
  - @pyreon/compiler@0.63.0
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

- [#5725](https://github.com/pyreon/pyreon/pull/5725) [`0816330`](https://github.com/pyreon/pyreon/commit/0816330e18bdfeb6663ecb5d73407ee2ddbd8ec7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The build says why the code for signing a user out stays in an app, when it stays only because the build cannot tell whether the app has users. One line in the build log names the file and the reason, for example a script beside the app that loads what it is told to.

  `users: false` in the options of `pyreon()` or `zero()` says that nobody signs out, and the build leaves the code out. The finished files are checked as before: if `resetScope` or `<UserScope>` is in one of them, the build stops and names the file. Without the option nothing changes: what the build cannot tell keeps the code.

  Upgrade: none

- [#5786](https://github.com/pyreon/pyreon/pull/5786) [`f8f4366`](https://github.com/pyreon/pyreon/commit/f8f4366386330b05ff33ea04dfd9c2846a5cc18a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `pyreon({ ssr: { entry } })` your server entry answers every page in `vite dev`, also beside an `index.html`. `appType: 'custom'` in the Vite config is no longer needed: the plugin sets it in dev, unless the app or another plugin sets an `appType`.

  The handler gets the address that the browser asked for, with the query and with Vite's `base`, as on the production server. Only a `text/html` response gets Vite's dev client. JSON, an image or a redirect arrives as the handler wrote it. An entry that exports no handler is named in the terminal.

  Upgrade: manual — only for an app with a Vite `base` other than `/`. In dev the URL of the request now starts with the base, as in production. If `createHandler` has no `base` yet, add the same one: `createHandler({ base: '/app' })`. A handler of your own that reads the path from `request.url` has to expect the base there. You can remove `appType: 'custom'`.

### Patch Changes

- [#5785](https://github.com/pyreon/pyreon/pull/5785) [`1ad98e5`](https://github.com/pyreon/pyreon/commit/1ad98e59b90ef84872e85a659bf70e5971e57a03) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `mode: 'auto'` and the favicon by convention (`src/favicon.svg`, `src/favicon.png`) look for their files below Vite's `root`. `vite build apps/web` in the root of a monorepo writes the same app as `vite build` inside `apps/web`. The plugin of `@pyreon/vite-plugin` finds the installed `@pyreon/*` packages for a relative `root` too, so the app gets one copy of each of them from every folder.

  `mode: 'auto'` builds a server also when every page is static, if something in `src/` needs one: an API route, a server action or a server island. The line that announces the mode names the file. With `adapter: 'static'` the pages alone decide, as before.

  Upgrade: manual — An app with `mode: 'auto'`, static pages only, and an API route, a server action or a server island was built as files and is now built with a server, so its output has a server to start or to deploy. To keep the static output, write `mode: 'ssg'`.

- [#5781](https://github.com/pyreon/pyreon/pull/5781) [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a visitor typed, ticked or chose before the page was hydrated is kept, and your app gets it. Until now hydration put every field that has a `value` or `checked` from the app back to the app's value, so a form that was filled in while the JavaScript was loading lost it ([#5583](https://github.com/pyreon/pyreon/issues/5583)).

  The field keeps what the visitor did and gets its `input` and `change` events once the handlers are attached. This also works in islands and in `lazy` or async components, when they are hydrated, and every handler of your app hears of a change once. A field that nobody changed has the value of the app, as before, also when the browser filled it in again after Reload or Back.

  Not carried over: text in a `contenteditable` element, and a handler that only listens to `click`.

  Only an app that hydrates and has a form field carries the code, about 0.5 KB (gzip). The compiler asks for it with a call of the new `trackVisitorChanges()`, also for the fields of our packages: `Field`, `Select` and `Toggle` of `@pyreon/primitives`, the `Field` of a feature, and `<Playground>`. In React, Preact, Vue, Solid and Svelte mode the compat package makes the call, so an app in one of these modes carries the code whenever it hydrates.

  Upgrade: none for an app that is compiled or uses a compat package. Manual for one without the compiler, or whose only fields have a tag that is known when the app runs, like `<Dynamic component={kind} />`: call `trackVisitorChanges()` once before `hydrateRoot()`. In development a warning names such a field. A package that is built without the compiler calls it at the top of the module that holds the field.

- [#5821](https://github.com/pyreon/pyreon/pull/5821) [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A text from your source that the compiler or the Vite plugin writes into code (a `key`, the `value` of a `<select>`, the name of an island) has `<`, `>` and the two Unicode line separators as escapes. It is the same text, and the code can also stand in a `<script>` of a page.

- [#5739](https://github.com/pyreon/pyreon/pull/5739) [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A select that is made from the name of its tag keeps its value when the options come later: `styled('select')`, `h('select', { value })`, a component with `tag="select"` or `component="select"`, and a rocketstyle component with `tag: 'select'`. `form.reset()` goes back to its first value. Before, that worked only when the app also had a `<select value>` in its JSX.

  A range that is a component, such as a styled input used with `type="range"`, keeps its value when `max` or another limit comes later.

  The select may be made in a `.ts` file, for example a `styles.ts` with `export const Select = styled('select')`.

  Upgrade: none

- [#5787](https://github.com/pyreon/pyreon/pull/5787) [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On your machine, server code reads the app's `.env` files from `process.env`: loaders, API routes, actions, middleware and prerendered pages, with `zero dev`, `zero build` and `zero preview`, and with `vite` itself. The files are Vite's (`.env`, `.env.local`, `.env.[mode]`, `.env.[mode].local`, in `envDir`), a variable of your shell wins, and the dev server has a changed value after the restart it does by itself. A deployed server has what its host sets, a test has what it sets, and no value without a public prefix gets into the files of a build.

  `publicEnv()` reads the files in Vite's `envDir`. The server's part of a build uses the `mode`, `envDir` and `envPrefix` of the app, so `publicEnv()` and `import.meta.env` have the same values in the page as in the browser.

  A new project with the Supabase or email integration has no `loadEnv` block in its `vite.config.ts`.

  Upgrade: manual — look at what `.env`, `.env.local` and `.env.production` set, because a prerendered page of `zero build` has these values now. If your `vite.config.ts` has the block `Object.assign(process.env, loadEnv(…))`, remove it with its import: with the block, a changed value needs a new start of the dev server.

- [#5814](https://github.com/pyreon/pyreon/pull/5814) [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The HTML of a page links the stylesheets of the islands that it shows, so an island has its styles from the first paint and without JavaScript, also one with `hydrate: 'never'`. Islands that the code of the page only imports are not among them. The stylesheet of a `lazy()` component is linked where its script may never load: anywhere on a page with `hydrate = 'islands'`, in its layouts too, and in an island that waits for an interaction or a media query, or never starts. The build finds `island()` and `lazy()` also under another name (`import { lazy as onDemand }`), and gives an island its name there.

  In a stream, the link of an island that renders after the head went out stands in front of the island, and the browser shows the island when its stylesheet has loaded, or has failed to.

  They come after the stylesheets of the page, where the browser added them until now, so the same rule wins as before.

  For your own server, `clientStyles` of `createHandler` and `renderPage` takes `islands`: the stylesheets of each island, by its name, and `lazy`: what `lazy()` loads in the layouts and the routes. `renderToStream` takes `beforePart`, which writes markup, as it is, in front of each part that the stream waited for.

  Upgrade: none

- [#5769](https://github.com/pyreon/pyreon/pull/5769) [`254f8a4`](https://github.com/pyreon/pyreon/commit/254f8a4eebb6b32e52ae4f016c12bfc53199fa66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The build says which file keeps the code for signing out by its path in the project, also when the project folder is reached through a link, as everything below `/tmp` is on a Mac.

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

- [#5730](https://github.com/pyreon/pyreon/pull/5730) [`eaf9d6e`](https://github.com/pyreon/pyreon/commit/eaf9d6e49054b32ceb35c058e403c740d721f44f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app with `@pyreon/query` that only mounts in the browser is about 0.4 KB (gzip) smaller when `@pyreon/vite-plugin` builds it: the code that takes over the query data of a server-rendered page is left out. It stays in every app that calls `hydrateRoot`, also from a chunk that is loaded later, and in every app with `@pyreon/server` or `@pyreon/zero` among its dependencies.

  Upgrade: if your app calls `mount()` on pages that `@pyreon/server` renders from another project, name `@pyreon/server` in the app's `package.json`, or start with `hydrateRoot`. Otherwise the page loads its queries again.

- Updated dependencies [[`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/compiler@0.62.0
  - @pyreon/reactivity@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.61.1
  - @pyreon/reactivity@0.61.1

## 0.61.0

### Minor Changes

- [#5672](https://github.com/pyreon/pyreon/pull/5672) [`30f5088`](https://github.com/pyreon/pyreon/commit/30f50880a846a114b66b4b806afec1724780e438) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) is read from that source by each import and `require()`: in the browser, on the dev server, in a web worker and in every server bundle. In browser code, `new URL('@acme/ui/work', import.meta.url)` leads to it too. The package need not be built, except for what a stylesheet takes from it: `url()` and `@import` lead to the built file, and without one a picture or a font is missing. On the dev server, an installed package that imports a linked one shares the copy of the app.

  Does a package of yours keep a real build for the Bun runtime under `bun`, one that imports `bun:sqlite` for example? Give it a `node` entry beside that one. Then `bun` counts as a choice of the runtime, and the browser and the dev server take the file for the place the code runs in too. The names that a package gives itself in `imports` work in the same way, and in the package that is the root of the build `bun` under such a name is always a choice of the runtime. A package counts as linked when its real path is outside `node_modules`, so in a workspace that lies below a folder of that name none does.

  An installed package gives the file for the place the code runs in. A browser gets its `browser` file, or the one under `import`, and no longer the one for the Bun runtime, as with `react-dom/server`. The plugins do not add `bun` to `resolve.conditions` any more.

  `atlas scan` and `atlas verify` mount components with the copy of the framework that the project has, in the files that Node takes, or Bun when Atlas runs with it.

  Upgrade: manual — an app that wants the `bun` files of installed packages in its browser bundle sets `resolve: { conditions: ['bun'] }` in its own Vite config.

### Patch Changes

- [#5635](https://github.com/pyreon/pyreon/pull/5635) [`8fd10a5`](https://github.com/pyreon/pyreon/commit/8fd10a59ef86b543af675a2ff8aee2ea4e6447d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A library that uses `@pyreon/zero/session`, or that declares a `serverIsland`, is found by the build also when the app reaches it only through a package that does not depend on Pyreon itself. Before, the build left out the client half, and `sessionMiddleware()` threw when the server started.

  The search for users (`resetScope`, `<UserScope>`) counts the `devDependencies` of a workspace package too, because its sources may use them. Before, the build of an app stopped when such a package had Pyreon only there and signed out.

- [#5661](https://github.com/pyreon/pyreon/pull/5661) [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite build --ssr`: a package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) gives that source to the server bundle, as it does to the browser. The server used to get the built file, which could be older, and the build stopped when there was none.

  Does a package of yours keep a real build for the Bun runtime under `bun`? Give it a `node` entry beside that one (`"exports": { "bun": "./dist/bun.js", "node": "./dist/node.js" }`). Then `bun` counts as a choice of the runtime and not as the source, and a server that runs in Node gets the file for Node. The names that a package gives itself in `imports` work in the same way (`"#driver": { "bun": "bun:sqlite", "node": "better-sqlite3" }`). In the package that is the root of the build, `bun` under such a name is always a choice of the runtime, with or without a `node`.

  When a linked package names a file under `bun` that does not exist, the build still takes the built one, and now warns about it.

- [#5645](https://github.com/pyreon/pyreon/pull/5645) [`93539f0`](https://github.com/pyreon/pyreon/commit/93539f0a7c42b7a66a06e66971362bc96f5abd0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that uses `@pyreon/auth` without signing anybody in with it is built without the code of a sign-out

  The build looks at what is imported from `@pyreon/auth`. `createAuth`, `useOidc`, all of the package (`import *`, `export *`, `import()`) and an entry it does not know keep the code, as before. `createGuard`, `signSession`, `totp` and the rest have nothing to clear, so an app that uses only those gets smaller: a small zero app with `createGuard` by 1.9 KB gzipped, a plain Vite app by 0.2 KB. When the `package.json` lists `@pyreon/auth` and no source names it (an alias, a virtual module, a script in the HTML), the code stays. `zero({ users: true })` and `pyreon({ users: true })` always keep it.

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/compiler@0.61.0
  - @pyreon/reactivity@0.61.0

## 0.60.1

### Patch Changes

- [#5608](https://github.com/pyreon/pyreon/pull/5608) [`5c393da`](https://github.com/pyreon/pyreon/commit/5c393daea0f7e5445dc2408d2d005b43e10d0c15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `pyreon({ collapse })` and `vite build --watch`, a build that starts while the one before it is closing its collapse resolver gets a new one, so its components are collapsed too. A resolver whose code failed to load is tried again by the next build, and one that is still starting when a build ends is closed.
- Updated dependencies []:
  - @pyreon/compiler@0.60.1
  - @pyreon/reactivity@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - **Breaking:** `useMode()` is removed from `@pyreon/ui-core` and `@pyreon/meta`: use `useColorMode()` from `@pyreon/core`, which returns an accessor, so get it in setup and call it where you need the mode; `pyreon upgrade` rewrites the calls directly in a component's body, its JSX or its `effect` and `onMount`, and lists every other use of it, and each `export *` of the two packages, for you to change by hand (codemod `ui-core-use-color-mode`). Without a provider the mode now follows the page and the system, where `useMode()` always said `'light'`, so on a dark system the first render in the browser can differ from the server's HTML ([#5425](https://github.com/pyreon/pyreon/issues/5425), [#5474](https://github.com/pyreon/pyreon/issues/5474)).
  - `PyreonUI` without a `mode` takes the mode of a `ColorModeProvider` above it, not only of another `PyreonUI`.
  - `useColorMode()` warns once in development when it is called while no component is active.
  - **Breaking:** the vite plugin's `collapse.mode` is gone, and the plugin warns when a config still has it; the compiler's `collapseRocketstyle.mode` is replaced by `modeContext`, the context to read the mode from. A collapsed component reads the same mode as the component itself, now also below rocketstyle's own `Provider`.
  - `pyreon upgrade` lists code that a codemod found and did not change, with file, line and what to write, and prints a note when a result changes.
  - `pyreon upgrade` does not write a file whose result would not parse, and lists it. The codemod `zero-remove-vite-option` no longer comments out what stands behind the `vite` option on the same line, which broke a config on one line.
  - `pyreon upgrade` runs its codemods on `src/lib/` too. It skipped every folder with the name `lib` or `dist`; now it skips `lib`, `dist` and `build` only beside a `package.json` or a `src` folder, where they are build output.
  - The compiler refuses a `collapseRocketstyle` without a complete `modeContext`, with a message that says what is missing.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pages that use `@pyreon/dnd` work on the dev server of an app installed from npm. They stayed empty in the browser, with "does not provide an export named 'bind'" in the console: the library behind the package is CommonJS, and Vite does not convert what a package in `node_modules` imports. The Excel, PDF and PowerPoint exports of `@pyreon/document` failed on the dev server for the same reason and work now too, and so does `@pyreon/testing` in Vitest's browser mode ("does not provide an export named 'elementRoles'"), and the axe audit in `atlas dev`. A `<Mermaid>` diagram of `@pyreon/zero-content` is drawn when the installed Mermaid has CommonJS behind it, as 11 does; it stayed source text. Built apps were not affected. If you added these libraries to `optimizeDeps.include` yourself, you can remove them.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - With `pyreon({ compat })` the server never loads the original framework, also when it is installed. The dev server rendered with the real `react` whenever it was in `node_modules` ("Cannot read properties of null (reading 'useState')"), and a React library was loaded with the real `react` in the dev server and in a built one. The plugin now finds the framework and the libraries on top of it, CommonJS ones included, also when only a path of them is imported (`use-sync-external-store/shim` under SWR, `react-redux` and `zustand/traditional`). It finds them in a linked install (pnpm, Bun) too, and leaves out a path that leads nowhere on a server, such as one for types or for React Native. A package of your own workspace stays source, so an edit is seen; if it is CommonJS, list it in `ssr.optimizeDeps.include`, as in any Vite app. The same holds for Preact, Vue, Solid and Svelte.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `zero dev` works under a base path (`zero({ base: '/app/' })`). The browser gets Vite's client and every module the page imports (`/app/@vite/client`, `/app/@id/…`), so the page hydrates, hot reload runs and the error overlay is there. Before, zero answered these URLs with its 404 page and the page stayed static in development; builds were not affected. API routes with a dot in the URL (`/app/api/files/report.csv`) and an API that a plugin serves under the base are reached, too. In `spa`, `ssg` and `isr` mode a page is left to the browser, as it is without a base, so a page that reads `window` works, and `/app` leads to `/app/`. A page in a file under `src/routes/api/` is rendered in `ssr` mode.

  A page whose address starts with `@` (`/@ada` of `src/routes/[handle].tsx`) runs its middleware in `zero dev`, and `ssr` mode renders it.

  `@pyreon/vite-plugin` loads its development error messages from under the base path.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page that uses `@pyreon/dnd` renders on a built Node server. In a project installed with npm the drag library behind it stayed outside the server bundle, and Node refuses its folder imports (`ERR_UNSUPPORTED_DIR_IMPORT`): the page answered 500, and a server that loads every page at its start did not start. The dev server did not show it. The library is bundled into the server now, like the `@pyreon/*` packages. Only the server files of an app that uses `@pyreon/dnd` grow.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `island()` without a `name` gets its name in `.ts` files as well as in `.tsx` files, and in an app on a compat layer.

  An island is named and put into the browser's registry however its call is written: with a comma behind the last argument, a type argument, a typed variable, a type assertion, an `async` loader or one with a body, a `name` in quotes or backticks, and with comments anywhere. A commented-out `name` is no name.

  Islands and exported signals are found in an app whose `root` is a link, as in `node_modules` of a Bun or pnpm workspace, and in a source folder that is a link.

  A page that shows the code of its own files through `?raw`, `?url` or `?worker` keeps the islands and signals of those files. Files ending in `.mts` and `.mjs` are read at the start as well.

  When an app starts its islands from the registry, the build names each island whose loader the registry cannot repeat, and says how to write it.

  Server actions: the action's id goes in front of the handler, also with a comment between `defineAction` and its arguments.

  The project map (`.pyreon/context.json`) shows the registry name of an island with a type assertion around its call.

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dev server: `const x = signal()` without a value works inside a component; it was a syntax error in dev.

  The debug name and source location of a `signal()`, `computed()` or `effect()` call always go to that call. The plugin now reads the end of the arguments from the syntax tree, so an apostrophe, bracket or comma in a comment, a string, a template literal, a regex literal or JSX text cannot move them into another call, where they arrived as an extra argument or, after a trailing comma, were a syntax error.

  Module-scope signals keep their value across a hot reload whatever comes before them in the file, and example code inside a template literal stays as written. Calls with a trailing comma, or with a comma inside their argument, now show their name in devtools. A module that does not parse is left untouched. Production builds never had these edits.

  `@pyreon/vite-plugin/internal` no longer exports `_extractBalancedArgs`, `_reactiveCalleeStarts` and `_skipStringLiteral`, and the `internal-exports-subpath` codemod does not list them any more.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A primitive used without an import (`<Text>`, `<Stack>`, `<For>`, …) gets its import whatever the text around it looks like. A URL or an apostrophe in JSX text, as in `<div>See https://pyreon.dev <Text>docs</Text></div>`, hid the tags behind it, and the built page ended in "Text is not defined". `<For<Row> …>` with a type argument is found as well.

  A parameter, a loop variable, an enum or a second name in one `const` that is called like a primitive keeps its meaning; the import used to be added next to it. A name declared inside one function no longer hides the primitive from the rest of the file.

  A commented-out `export const count = signal(0)`, or one in a template literal, no longer counts as an exported signal. Modules that import a plain function `count` pass it on instead of calling it.

  Dev server: a signal with a type argument, `signal<User | null>(null)`, shows its name in devtools.

  A module that does not parse is left as it is, and the build reports its syntax error. `@pyreon/vite-plugin/internal` no longer exports `_collectImportedNames`, `_maskComments`, `_maskCommentsAndStrings`, `_maskStringsAndComments` and `plainMarkerLocalNames`; the `internal-exports-subpath` codemod does not list the first four any more.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README imports the islands registry in the form that works: `import * as islands from 'virtual:pyreon/islands-registry'`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A page that uses the `innerHTML` prop shows up in a production build in every browser. In a browser without a sanitizer of its own (`Element.prototype.setHTML`; measured: WebKit 27.2, the engine of Safari) the built page stayed empty, with "The sanitized `innerHTML` prop needs a sanitizer" in the console, while the dev server showed it. Chromium 159 and Firefox 159 clean the value themselves and were not affected.

  The import of the sanitizer no longer depends on the text around the prop. An apostrophe, a backtick or a URL in JSX text, as in `<main><h1>Don't</h1><p innerHTML={html()} /></main>`, hid the prop from the plugin, in dev too, and so did a shorthand, quoted or computed key such as `{...{ innerHTML }}`.

  `import '@pyreon/code/languages-all'` registers its 14 languages in a production build. In 0.59.1 a build registered none of them, so the editor showed those languages without colours.

  Nothing has to change in an app. An app with `innerHTML` grows by the sanitizer, about 0.7 kB gzipped; other apps stay the same.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/reactivity@0.60.0
  - @pyreon/compiler@0.60.0
  - @pyreon/runtime-dom@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - README: build the client into `dist/client` and the server bundle into `dist/server`, so a web server can serve the client folder alone. The SSR setup also sets `appType: 'custom'`, which development needs once the project has an `index.html`.
- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e)]:
  - @pyreon/reactivity@0.59.1
  - @pyreon/compiler@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641), [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858), [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/compiler@0.59.0
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Minor Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hot reload keeps the value of top-level signals in your app's `.ts` / `.mts` / `.js` / `.mjs` modules too, not only in the files the plugin compiles. `export const count = signal(0)` in `src/stores/app.ts` used to reset on every edit of that file. In dev, such a module's top-level `signal(…)` declarations are rewritten like a component's, read from the AST: a type annotation (`const user: Signal<User | null> = signal(null)`), type arguments and several declarators per statement are kept, in `.ts` stores and now in components too (a typed binding in a `.tsx` reset before). A signal inside an object (`{ items: signal([]) }`) still resets: declare it at the top level. The module self-accepts (so its values are saved) and then invalidates, so every module that imports it re-executes against the new module and sees one signal. Only modules inside the Vite root that import `signal` from a Pyreon package and declare one at the top level are touched; dependencies, tests, config and declaration files, compat projects and production builds are not, and a file without `signal` costs one `includes` check. The guidance `create-zero` and `create-multiplatform` scaffold says so.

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

- Updated dependencies [[`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a)]:
  - @pyreon/compiler@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc), [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/compiler@0.57.0
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/reactivity@0.57.0

## 0.56.0

### Minor Changes

- [#5021](https://github.com/pyreon/pyreon/pull/5021) [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`'s server request scoping no longer ships to browsers. The package has two entries with the same exports, classes and types: the default entry installs the request scoping at load, and the `browser` export condition resolves a build without it (browser bundles: about 5965 B to 4915 B gzipped). The default entry is what Node, Bun and Deno resolve, Vite SSR and Vitest through `@pyreon/vite-plugin`, and Cloudflare / Vercel Edge / Netlify Edge through `workerd`, `worker`, `edge-light` and `deno`. A plain custom server needs no extra import.

  Behaviour changes:

  - `@pyreon/query`: a process that loads the browser build AND `@pyreon/runtime-server`, even indirectly (a server bundle or a test runner that resolved `browser`), now throws `[Pyreon] @pyreon/query's browser build is running on a server` from every `QueryClient` / `QueryCache` / `MutationCache` method, hook, `useQueryClient`, `dehydrate`, `defineQueryClient` getter and constructor, inside and outside requests, including in purely client-side tests in that process. On main such a setup was request-scoped. `diagnoseError` from `@pyreon/compiler` explains it. Setups that need action, each fixed by adding the `pyreon-server` export condition where that code is bundled or resolved:
    - esbuild `platform: 'browser'` for a Worker or server bundle: `conditions: ['pyreon-server']` (or `platform: 'node'` / `'neutral'`).
    - Rollup with `@rollup/plugin-node-resolve` `browser: true`: `exportConditions: ['pyreon-server']`.
    - webpack with a browser or webworker target for server code: `resolve.conditionNames: ['pyreon-server', '...']`.
    - `Bun.build({ target: 'browser' })` for a Worker: `conditions: ['pyreon-server']`, or `target: 'bun'`.
    - Vite `ssr.target: 'webworker'` WITHOUT `@pyreon/vite-plugin`: `ssr.resolve.conditions: ['pyreon-server', 'module', 'browser', 'development|production']`. With the plugin nothing is needed.
    - Jest with `testEnvironment: 'jsdom'` (or any DOM test runner that does not run through `@pyreon/vite-plugin`) whose suite loads `@pyreon/runtime-server`: `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }`. Vitest with `@pyreon/vite-plugin` needs nothing, whatever `--mode`.
  - `@pyreon/query`: the package's `exports` gain the conditions `pyreon-server`, `workerd`, `worker`, `edge-light`, `deno` and `browser`, and a `./browser` subpath. `sideEffects` now lists the default entry.
  - `@pyreon/query`, browser build only: `shareAcrossRequests` has no effect there, as before. Giving one cache to a `shareAcrossRequests` client and a request-scoped one no longer throws when both clients are built through the browser build before the default entry loads (it still throws on a server, and when either client is built after it).
  - `@pyreon/vite-plugin`: client builds keep Vite's default resolve conditions (`module`, `browser`, `development|production`) next to `bun`. Setting `resolve.conditions` to `['bun']` replaced them, so Pyreon client bundles resolved every dependency's server build instead of its `browser` build. Dependencies now resolve as in plain Vite, including their `development` builds in dev and `production` builds in a build.
  - `@pyreon/vite-plugin`: every non-client environment (Vite SSR on node and on `ssr.target: 'webworker'`) gets the `pyreon-server` condition. So does the client environment when Vitest runs Vite (detected from the runner: `process.env.VITEST` on a dev server, whatever `--mode`), because a DOM test suite may also render on the server. A build never gets it on the client, whatever its `--mode` or `NODE_ENV`. A webworker SSR target without Zero now resolves `@pyreon/query`'s default entry.
  - `@pyreon/reactivity`: new internal `_onRequestOwnerReader(fn)` (one-shot notification when `@pyreon/runtime-server` installs its request reader; every waiter runs even if one throws, then the first error is rethrown).

### Patch Changes

- [#5064](https://github.com/pyreon/pyreon/pull/5064) [`2726884`](https://github.com/pyreon/pyreon/commit/27268845e207d63162d16de49b9d55494abfac13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A production node SSR build no longer bundles an optional peer dependency of a `@pyreon/*` package just because the peer resolves from inside that package. Every `@pyreon/*` package is bundled into the server (`ssr.noExternal`), so its `import('exceljs')` went through Vite, and in a workspace or linked install, where the peer is only the package's devDependency, Vite inlined the peer's whole graph into `entry-server.js`. The build then failed when that graph named a module nobody installed (unzipper 0.12 under exceljs requires `@aws-sdk/client-s3` for its S3 helper). Such a peer now stays an external import, written the way Vite writes one (`pdfmake/build/vfs_fonts.js` for a package without an `exports` map). Everything else keeps Vite's behaviour, so an app installed from npm builds as before: a peer you installed is external, one you did not install is a stub that throws when used, one your `ssr.noExternal` names is bundled. Dev and edge builds (`ssr.noExternal: true`, `ssr.target: 'webworker'`) are unchanged.
- Updated dependencies [[`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/compiler@0.56.0
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/reactivity@0.56.0

## 0.55.0

### Minor Changes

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

### Patch Changes

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon({ projectContext: false })` turns off the dev server's `.pyreon/context.json` project map. A tool that runs its own app under the dev server (`atlas dev` roots at the workbench app inside its install) no longer writes a map of itself into `node_modules`.
- Updated dependencies [[`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78), [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e)]:
  - @pyreon/compiler@0.55.0
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/reactivity@0.55.0

## 0.54.0

### Patch Changes

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Compat mode now aliases more framework subpaths to the compat packages: `preact/compat` (to a new `@pyreon/preact-compat/compat` entry carrying the main entry plus the hooks, `memo` and `forwardRef`), `preact/compat/jsx-runtime`, `preact/compat/jsx-dev-runtime`, `@preact/signals-core`, `solid-js/web` and `solid-js/store` (to `@pyreon/solid-compat`, which already ships `render`, `Portal`, `createStore`, …), and `@vue/reactivity`, `@vue/runtime-core`, `@vue/runtime-dom`. Any other subpath of the compat framework (for example `svelte/transition` or `react-dom/server`) still resolves normally but now prints a one-time `[Pyreon]` warning instead of silently loading the real framework.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stack traces in compiled `.tsx` modules point at the failing line and column again ([#4418](https://github.com/pyreon/pyreon/issues/4418)).

  - `@pyreon/compiler`: the native (Rust) backend now returns a V3 source map, identical to the JS backend's, so `transformJSX` returns a map on both backends. A Plain Mode module's map now describes the text you passed in, not the pre-pass rewrite. `transformDeferInline` returns a `map`, and no longer emits `import {  from './x'` when two `<Defer>` children drop bindings of the same import. New export: `composeMappings(outer, inner)`, which composes the `mappings` of two maps (native when the binary is present).
  - `@pyreon/vite-plugin`: the `transform` hook returns one map through every pass it runs, not only the compiler's. Before, a bare `<Show>` or `<For>` (auto-imported), an inline `<Defer>`, island auto-naming, the compat `className` rename, the validator rewrite and the dev HMR and signal-name passes each shifted frames that came after them. Signal debug names (`__sourceLocation`) now report the source position instead of the compiled one.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the runtime dependency floors to the latest releases: oxc-parser 0.159, vite 8.3.8, TanStack Query 5.107, TanStack Virtual 3.19, TipTap 3.34, shiki 4.6, axe-core 4.14.1, magic-string 1.4.5, and the unified/mdast helpers. No API changes.

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4193](https://github.com/pyreon/pyreon/pull/4193) [`c77b104`](https://github.com/pyreon/pyreon/commit/c77b104b9809a2c9a175b34ce8d38080d262d142) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate/mini` no longer ships the runtime JIT: a 4-field object schema app drops from 8.72 to 5.20 KB gz, below `zod/mini`. Mini schemas compile through the interpreter, which returns identical results. The main entry (`@pyreon/validate`) still installs the JIT, so its speed is unchanged.

  Migration: if you import from `@pyreon/validate/mini` directly and want the JIT's speed, call `enableJit()` from the new `@pyreon/validate/jit` subpath once, before the first parse. `pyreon({ optimizeValidators: true })` now adds that call to every module it rewrites, so plugin users see no change.

- [#3926](https://github.com/pyreon/pyreon/pull/3926) [`c5d086d`](https://github.com/pyreon/pyreon/commit/c5d086df30d65a4628525283a10bdb9ad9fb2bab) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster dev transforms. The plugin's per-file passes no longer do full-source work on files that can't match:

  - **Signal-name injection** (dev only) skips both its string/comment mask and its AST confirmation parse unless the module contains `signal(`, `computed(` or `effect(`. The parse is now lazy, so it runs only when a regex hit needs confirming.
  - **The JSX auto-import scan** tests the raw source before masking. A file that uses none of the auto-importable primitives skips both masks.
  - **The `innerHTML` sanitizer check, the signal-export registry scan and the HMR signal detection** check for their literal keyword before scanning.

  Masking only blanks characters, so a substring absent from the source can't appear in the masked text, and output is unchanged by construction. Across 775 real `.tsx` files from the repo's examples, docs and UI packages, the dev `transform` hook went from about 310ms to about 165ms per pass (−47%), with byte-identical output.

  The two source maskers (`_maskSource` for build-mode collapse and `_maskStringsAndComments` for signal injection) now build their output from slices: one newline-preserving blank per masked run instead of one array push per character. A 300,000-case differential fuzz against the previous implementation found zero mismatches. Build-mode `transform` went from about 135ms to about 85ms per pass over the same corpus, again with byte-identical output.

  The plugin's two `oxc-parser` call sites (the signal-name confirmation parse and the AST rewrites) now use oxc's raw-transfer decoding when the runtime supports it (Node 22+ / Deno 2+, 64-bit). That replaces a JSON round-trip of the whole AST and is 3–4× faster per parse. The ASTs are deep-equal, verified over 1,271 repo files. Bun and older Node keep the default path, because the option throws there. Under Node, across all the changes in this release, the dev `transform` went from ~685ms to ~410–440ms and build from ~450–465ms to ~368ms per pass, with byte-identical output. The signal-name confirmation walk now uses oxc's generated `Visitor` instead of a reflective `Object.keys` walk over the whole AST. That's another ~7% of a dev pass once the compiler runs natively.

- [#4658](https://github.com/pyreon/pyreon/pull/4658) [`97a22c8`](https://github.com/pyreon/pyreon/commit/97a22c83414e885440971a4fde64c09009c8223f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The boot-time prescans (`island()` declarations and signal exports) no longer read build output as source. Every directory the resolved Vite config declares as output (each environment's `build.outDir`, `publicDir`, `cacheDir`) is skipped, and each build records its output directory under `cacheDir` so a later build of the same project skips it too. Before, any `build.outDir` other than `dist` (for example `dist-ssr`) was scanned, and a server bundle's `island()` calls entered the client islands registry.

- [#4633](https://github.com/pyreon/pyreon/pull/4633) [`dbe8c10`](https://github.com/pyreon/pyreon/commit/dbe8c10c84e8f3ed58cf9acdba92a6fface7b552) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In compat mode, an import of a framework's server renderer now says what to use instead. `react-dom/server` (and its `.browser`/`.node`/`.edge` builds and `react-dom/static`), `vue/server-renderer` / `@vue/server-renderer` and `svelte/server` are not provided by the compat packages and resolve to the real framework, which cannot render Pyreon components. The once-per-specifier warning told you to import the equivalent from the compat package, which has none; it now names `renderToString` (or `renderToStream`) from `@pyreon/runtime-server`, and notes that Pyreon's `renderToString` is async.

- [#4273](https://github.com/pyreon/pyreon/pull/4273) [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite build` now warns (once) when the `ssrTemplate` auto mode falls back to the slower `h()` SSR path because `@pyreon/runtime-server` is not resolvable from the app; it previously warned only in `vite dev`. Likewise, an opted-in `collapse` that cannot collapse any site (the resolver server fails to start, or `@pyreon/runtime-server`, `@pyreon/core`, `@pyreon/styler` or the configured provider/theme fail to load) now warns once instead of silently keeping the normal mount.

- [#4209](https://github.com/pyreon/pyreon/pull/4209) [`2298954`](https://github.com/pyreon/pyreon/commit/2298954b3f6539db6bd1a1da06ba7f93bf9707fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The request URL's origin now comes only from the transport and `Host`; the request-target contributes only a path and query. The node runner and the dev servers resolved the target as a URL relative to the origin, so a target such as `//host/x` or an absolute-form target chose the URL's origin, which the server-action same-origin check compares against. A `Host` that would re-shape the URL is answered with 400.

  The node, bun and deno runners no longer serve hidden paths (any `.`-prefixed segment except `/.well-known/`) as static files, adapter staging never copies `.vite/` into the client dir, and the SSG plugin removes the internal `.vite/manifest.json` on every exit, including SSR/ISR builds with no static route.

  `og:image` on SSR/ISR pages uses `routeOg.siteUrl` when set and is injected per response outside the ISR cache, so a request's `Host` is never stored in a cached page.

- Updated dependencies [[`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d), [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6), [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e), [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60), [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5), [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6), [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c), [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69), [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989), [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1), [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05)]:
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/compiler@0.54.0
  - @pyreon/reactivity@0.54.0

## 0.53.0

### Minor Changes

- [#3797](https://github.com/pyreon/pyreon/pull/3797) [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/compiler`'s main entry is now TypeScript-free. Everything that parses with the TypeScript compiler API moved behind three new subpaths, so consumers that only need `transformJSX` (the Vite plugin's static graph, test harnesses, bundler integrations) no longer load `typescript`. **Breaking for direct importers — migrate the import path:**

  - `@pyreon/compiler/analyze`: `detectReactPatterns`, `hasReactPatterns`, `migrateReactCode`, `diagnoseError`, `detectPyreonPatterns`, `hasPyreonPatterns`, `migratePyreonCode`, `AUTO_FIXABLE_PYREON_CODES`, `analyzeReactivity`, `formatReactivityLens`, `firesToCreationSiteFindings`, `mergeFireDataIntoFindings` (+ types)
  - `@pyreon/compiler/audits`: `auditTestEnvironment`, `auditIslands`, `auditSsg`, `auditNative`, `detectNativePatterns`, `auditContent` and the content-audit helpers, their `format*` helpers, `generateContext` (+ types)
  - `@pyreon/compiler/validate`: `analyzeValidate`, `emitSchemaSource`, `emitValidator`, `isEmittable` (+ types)

  The main entry keeps `transformJSX`, `transformJSX_JS`, `rocketstyleCollapseKey`, `scanCollapsibleSites`, `TPL_HOLE_ATTR`, `transformDeferInline`, the Plain Mode functions, the fs-route convention and island naming. `@pyreon/compiler/diagnose`, `/plain` and `/fs-route-convention` are unchanged.

  `transformClientDirectives` (`hydrate="…"` attribute lowering) is removed: nothing in the repo used it. `@pyreon/vite-plugin` now loads its validator rewriting, the islands doctor-lite and the `.pyreon/context.json` scanner lazily, only when those features run. `@pyreon/cli`, `@pyreon/mcp`, `@pyreon/lint` and `@pyreon/atlas` import from the new subpaths.

### Patch Changes

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Apply prop-derived expression substitutions and signal auto-calls together using original source positions in both compiler backends, and terminate static JSX hoists before following statements. Discover and auto-name only real island calls, preserving diagnostic examples in strings, comments and regular expressions so they cannot inject nonexistent hydration imports.

- [#3800](https://github.com/pyreon/pyreon/pull/3800) [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Audit islands within the nearest application package, support flat projects and author source directories, and retain explicit workspace audits. Cancel deferred dev audits and context regeneration on server close or replacement so closed Vite servers cannot keep scanning or writing files. Update diagnostic guidance and generated API documentation.

- [#3809](https://github.com/pyreon/pyreon/pull/3809) [`3a99132`](https://github.com/pyreon/pyreon/commit/3a9913259128893d500874f47deae69687e5e9f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Production SSR `process.env.NODE_ENV` fold no longer corrupts quoted occurrences. The fold was a raw `code.replaceAll`, so the define key `"process.env.NODE_ENV"` in zero's own server module (and any string, comment, regex literal or template text spelling it) became invalid JavaScript. It now folds only real `process.env.NODE_ENV` member-expression reads found by the parser, by position, and leaves assignment/update/delete targets alone; a module that does not parse keeps its runtime read. The react/preact compat `className`/`htmlFor` rename had the same raw-text flaw (it rewrote `const className = …`) and now renames only JSX attribute names.
- Updated dependencies [[`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5), [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424), [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4), [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5)]:
  - @pyreon/compiler@0.53.0
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#3503](https://github.com/pyreon/pyreon/pull/3503) [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - New `include`/`exclude` options (the `createFilter` convention); by default third-party `node_modules` JSX is no longer transformed (only `@pyreon/*` packages are), so an untranspiled React `.jsx` dependency is not reinterpreted as Pyreon JSX.
  - A signal store under `src/lib/` reaches the cross-module registry (the prescan skipped every `lib`/`dist`/`build` directory at any depth; only a package-root one is build output), and a plain `.ts` store is registered when transformed, not only by the boot-time prescan.
  - The sanitizer auto-import is decided on the masked source in prop position only (a comment, a string or `el.innerHTML = ''` no longer pins the side-effect import) and is appended, so the compiler's source map is no longer shifted by a line.
  - The signal-export registry recognises aliased Plain Mode markers (`import { state as s } from '@pyreon/core/plain'`) — an aliased store's exports were never registered, so a classic importer rendered the signal's source text; `.js`/`.mjs`/`.cjs`/`.cts` plain stores are transformed (only `.ts`/`.mts` were, while the prescan walked `.js`).
  - Framework-file detection for compat mode is by package identity, so npm consumers are handled like the monorepo; the `ssrTemplate` capability probe resolves from the project root; the LPIH dev endpoint rejects cross-origin POSTs and validates `fires` entries.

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

### Patch Changes

- [#3593](https://github.com/pyreon/pyreon/pull/3593) [`890f785`](https://github.com/pyreon/pyreon/commit/890f785acfeaed76836d925a2ff61e5169b97789) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct the documented speed of `pyreon({ compileValidators: true })`. It was described as 1.6–3× faster than the default `.is()`; measured today it is ~2× slower (0.42–0.63× across four schemas, two load-gated runs), because the runtime `.is()` has since gained its own verdict-only JIT while the build still emits an issues-array validator. The option now documents that it is only useful where runtime code generation is blocked (a CSP without `unsafe-eval`).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#2915](https://github.com/pyreon/pyreon/pull/2915) [`71fbf23`](https://github.com/pyreon/pyreon/commit/71fbf23042b7ae852817dfa83ebecf1c9c85cca8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop the JSX auto-import injecting for a primitive name written inside a string.

  `_maskCommentsAndStrings` masked only COMMENTS, despite its name and its call-site comment both claiming strings too. So a canonical primitive name appearing in any string — a diagnostic message, a doc example, a template literal — was read as real JSX usage, and the pass injected `import { … } from '@pyreon/primitives'` into a file whose package may not depend on it. That is a build break, not a warning: Rolldown fails to resolve the import.

  Found for real in `@pyreon/feature`, whose `Field` error message read `` `[Pyreon] <Field name="${…}">` `` — seven CI checks failed with `Rolldown failed to resolve import "@pyreon/primitives"`.

  Strings, template literals (including interpolations and nested templates) and comments are now all masked for usage scanning. Template interpolations are masked wholesale, so a JSX tag written inside `${…}` no longer triggers the auto-import — a false negative where the author adds an explicit import, chosen deliberately over the false positive that breaks the build.

  Import DETECTION keeps a comments-only mask, since module specifiers are strings: masking them blinded the already-imported check and the extend-existing-import splice, which emitted a duplicate import line.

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

- [#3586](https://github.com/pyreon/pyreon/pull/3586) [`02905e4`](https://github.com/pyreon/pyreon/commit/02905e41eaaaf204e181abc7f8879093bb47dccf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Production SSR builds now fold `process.env.NODE_ENV` to `"production"` inside `@pyreon/*` package files. Vite replaces that read in client builds but leaves it live in the SSR bundle, and under Node every `process.env` read is a native lookup (~145ns) — the framework's dev gates sit on hot paths (6 reads per signal create+read+write). Measured on Node 26: signal create+read+write 950ns → 158ns, and a 1,000-row SSR render whose rows hold a signal + computed 1.44ms → 0.74ms. The server bundle also drops its dev-only branches (the `cpa-pw-dash` example's server output: 404KB → 376KB). User code is untouched and keeps its runtime `NODE_ENV` semantics; rendered HTML is byte-identical.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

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

- Updated dependencies [[`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404), [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123), [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d), [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd), [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2), [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733), [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb)]:
  - @pyreon/compiler@0.52.0
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Patch Changes

- Fix four bugs that made Atlas unusable on a real monorepo, and one that broke ordinary app builds. (e252318)

  Found by running `atlas scan` against a 78-package workspace rather than a fixture.

  **`@pyreon/vite-plugin` — JSX auto-import collided with destructured bindings.**
  The shadow check required the name immediately after the keyword, so
  `const { Form, Text } = createForm(schema)` was invisible to it and the pass
  injected `import { Text } from '@pyreon/primitives'` on top of it. The build
  died with `Identifier 'Text' has already been declared`, pointing at a line the
  author never wrote. A form factory returning named components is an entirely
  ordinary shape; this broke any app using one, independently of Atlas.

  **`@pyreon/atlas` — a root `atlas.config.ts` could not import anything.**
  A package manager links a dependency only into packages that declare it, and the
  repo root declares almost none — so the file that supplies `theme` (which makes
  rocketstyle chains discoverable) and `wrapper` (which lets theme-reading
  components mount) could import neither the project's own packages nor
  `@pyreon/core`. Config imports now resolve against the workspace: by name for a
  workspace package, and otherwise as a package that declares the dependency
  would. Components are deliberately excluded from the second tier — one that
  cannot resolve an import has a real dependency bug worth surfacing.

  **`@pyreon/atlas` — `entryFromExports` answered a loading question with a types
  answer.** Reading `types` first is right for prop-type resolution and wrong for
  loading, where it lands on `index.d.ts` and fails as if the file were missing.
  Callers now say which they want.

  **`@pyreon/atlas` — a flag's value was taken as the directory to scan.**
  `atlas build --out dist/atlas` scanned `dist/atlas`, then reported
  `no components found under dist/atlas/src`. All five commands shared the line.

  **`@pyreon/atlas` — "no atlas.config.ts" was printed when there was one.**
  Both a config that failed to load and one that simply sets no `projects` got the
  message, the first contradicting the error printed directly above it.

  Measured on that workspace, with a `theme` and `wrapper` configured: 1378 → 1419
  components, 1451 → 3356 scenarios, 1055 → 3127 verified.

- The default innerHTML sanitizer (~100-tag allowlists + walker) moves behind a tree-shakeable registration seam: `@pyreon/runtime-dom/sanitizer` registers it as a side effect, and `@pyreon/vite-plugin` auto-injects that import into any module whose source uses the sanitized `innerHTML` prop — Vite apps keep zero-config semantics while apps that never use it (most) drop the machinery entirely (mount-only import: 8,028 → 7,580 gz). Non-Vite consumers using `innerHTML` add the one-line import once; without any sanitizer registered, the sanitized path THROWS naming both fixes rather than ever applying unsanitized HTML (the security-critical direction — locked by a dedicated unregistered-state spec). `dangerouslySetInnerHTML` is raw by design (React semantics) and is unaffected; `setSanitizer(...)` custom sanitizers work without the default. (9729e91)
- Updated dependencies:
  - @pyreon/runtime-dom@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/compiler@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`6029da4`](https://github.com/pyreon/pyreon/commit/6029da41bae4a4f52140cba939d778e079c89fee), [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7)]:
  - @pyreon/compiler@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/compiler@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`9b3fda4`](https://github.com/pyreon/pyreon/commit/9b3fda40b3c1e107475d3f15020f8ac73ba5977d), [`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`39053fe`](https://github.com/pyreon/pyreon/commit/39053fefcc3a3bf1ead1e98f9c138dbde4248789), [`bf97dfa`](https://github.com/pyreon/pyreon/commit/bf97dfa0f6f0f7f341625a4a4d14bf100e869163), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/compiler@0.48.0
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/compiler@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/reactivity@0.47.0

## 0.46.0

### Minor Changes

- [#2302](https://github.com/pyreon/pyreon/pull/2302) [`c213e8c`](https://github.com/pyreon/pyreon/commit/c213e8c51b896a340690e0f273ca08feb34114dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(vite-plugin): `ssrTemplate` compile-to-string SSR fast path — default-on with a resolvability safety net

  The compile-to-string SSR fast path (`ssrTemplate`) — which lowers eligible
  static-skeleton JSX to a single `_ssr(["<li>…","</li>"], hole0, …)` string
  template (card ~9× Solid, list-50 clear lead) — is now **default-on** via
  `@pyreon/vite-plugin`, so every SSR app gets it automatically.

  Safe by construction: the emit injects `import { _ssr, … } from
  "@pyreon/runtime-server"` into app source, and `_ssr` returns an
  `instanceof`-branded `RawHtml` the app's OWN `renderToString` must recognize.
  So the plugin's new `ssrTemplate` option defaults to **AUTO** — it probes (once,
  via Vite's own resolver) whether `@pyreon/runtime-server` resolves from the app,
  enables `_ssr` when it does, and **gracefully falls back to the h() SSR path
  (never a build/500 crash) + warns once in dev** when it doesn't. This closes the
  class where a default-on transform 500s an app that can't resolve
  `@pyreon/runtime-server` (e.g. a strict/isolated dep layout where it's only a
  transitive dep). `pyreon({ ssrTemplate: true })` forces it on (you accept the
  dep requirement); `false` forces the h() path.

  The `@pyreon/compiler` primitive default stays **opt-in** (a bare
  `transformJSX({ ssr: true })` must not silently inject a hard dep) — the
  vite-plugin owns the default-on policy.

  Validated end-to-end: islands-showcase (server-based, runtime-server
  unresolvable → degrades to h(), 9/9 e2e green, no crash) vs ssr-showcase /
  ssr-node (zero-based, resolvable → `_ssr` fast path, 22/22 + 12/12 e2e green,
  `_ssr(` in the built server). Gate logic bisect-verified in
  `ssr-template-gate.test.ts`.

### Patch Changes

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

- Updated dependencies [[`7d88cbb`](https://github.com/pyreon/pyreon/commit/7d88cbb45f95d90085c67d4c24d2b0c96a4dabdf), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`4ec01d8`](https://github.com/pyreon/pyreon/commit/4ec01d8b5cd9a95b04a01deb5ac2a26605dc1974), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`1d73037`](https://github.com/pyreon/pyreon/commit/1d730373c9adcbeef3a6575e7af199f27e69c7bd), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/compiler@0.46.0
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/reactivity@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`14a78e6`](https://github.com/pyreon/pyreon/commit/14a78e6a28139c4b2af62f338a5e8533f73a96a8), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/compiler@0.45.0
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- [#2154](https://github.com/pyreon/pyreon/pull/2154) [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Single-source the zero fs-route convention + island-name derivation — the project scanner reports what zero actually serves.

  `@pyreon/compiler`'s project scanner (`generateContext` — behind `pyreon context` and the MCP `get_routes`/`get_components` tools) carried comment-synced copies of `@pyreon/zero`'s fs-route functions that had diverged at birth: it accepted `api/` at ANY depth (zero's `isApiRoute` requires the top-level `api/` prefix, so a nested `posts/api/x.ts` was reported as an API route zero never serves), invented API routes for method-handler `.ts` files outside `api/` (zero registers those as page routes), and reported auto-named islands under their bare binding name (`Widget`) instead of the actual registry name (`Widget$<fnv1a6(relPath)>`).

  The convention now has ONE home:

  - New pure subpath `@pyreon/compiler/fs-route-convention` — `filePathToUrlPath`, `isApiRoute`, `apiFilePathToPattern`, `ROUTE_EXTENSIONS`, `SPECIAL_ROUTE_FILES`, `stripRouteExtension` (byte-behavior-identical ports of zero's originals; no `typescript` cold-load). `@pyreon/zero`'s `fs-router.ts`/`api-routes.ts` re-export it; identity parity tests lock against a local copy ever being reintroduced.
  - New `@pyreon/compiler` exports `deriveIslandName` / `fnv1a6` / `islandRelPath` — the island auto-name derivation, re-exported by `@pyreon/vite-plugin`'s `island-auto-name.ts` (identity-locked) and used by the scanner so reported island names match the hydration registry.
  - Scanner fixes: nested `<dir>/api/*.ts` and method-handler `.ts` outside `api/` are reported as page routes (zero parity); auto-named islands carry the derived registry name; a bindingless nameless `island()`'s basename fallback is documented as a placeholder, not a registry name.

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`57808e6`](https://github.com/pyreon/pyreon/commit/57808e65d9b2d9823b0b054d0af0371cde078e85), [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/compiler@0.44.0
  - @pyreon/reactivity@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies [[`969dc61`](https://github.com/pyreon/pyreon/commit/969dc61b06c4cf081508e79bf3c2873e1ae08f64)]:
  - @pyreon/compiler@0.43.1
  - @pyreon/reactivity@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/runtime-dom@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`35139f6`](https://github.com/pyreon/pyreon/commit/35139f6e6bf68cac5a268fd5fa148144f4c397d3), [`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/compiler@0.42.0
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies [[`72770bb`](https://github.com/pyreon/pyreon/commit/72770bbf4453be41332f595a1aa6fa191315199e)]:
  - @pyreon/compiler@0.41.2
  - @pyreon/reactivity@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.41.1
  - @pyreon/reactivity@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/runtime-dom@0.41.0

## 0.40.0

### Minor Changes

- [#2058](https://github.com/pyreon/pyreon/pull/2058) [`acdf879`](https://github.com/pyreon/pyreon/commit/acdf87970792785ac9f178549a8b9fd23aa5f919) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a dev throw-time fix printer (`pyreon({ devErrorPrinter })`, default-on in dev). When a component/effect throws in dev and the error message matches a known Pyreon foot-gun, its cause + fix + fix-code print to the console right at throw time. The plugin injects a DEV-ONLY inline `<script type="module">` (`virtual:pyreon/dev-error-printer`) that wires `@pyreon/core`'s `registerErrorHandler` → the browser-safe `@pyreon/compiler/diagnose` `diagnoseError`. Decoupled like HMR — the runtime never imports the compiler; production never injects the script (zero cost). Opt out with `devErrorPrinter: false`.

### Patch Changes

- Updated dependencies [[`ee8cd71`](https://github.com/pyreon/pyreon/commit/ee8cd7184fa439b3fe5bc60cf45d783439707a5c), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`80c19ac`](https://github.com/pyreon/pyreon/commit/80c19ac234888ab08b0aea198c87548debebcf18), [`32e1c66`](https://github.com/pyreon/pyreon/commit/32e1c660b4d1da33c592ef5165774981843f8180), [`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/compiler@0.40.0
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/reactivity@0.40.0

## 0.39.0

### Minor Changes

- [#2012](https://github.com/pyreon/pyreon/pull/2012) [`801f5a7`](https://github.com/pyreon/pyreon/commit/801f5a758d04bde0ed3a63ae03c3f7d7af12931d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Islands DX — auto-naming + dev doctor-lite:

  - **`island()` `name` is now optional** for const-bound declarations under `@pyreon/vite-plugin` (`islands: true`, the default). The plugin derives a collision-free name from the binding (`const Counter = island(…)` → `Counter$<file-hash>`) and injects it in BOTH the transform (what the runtime receives) and the auto-registry prescan (what the client hydrates) — one derivation, so marker and registry can never disagree, and the manual-name typo class disappears. Explicit `name:` always wins. The no-options form `island(() => import('./X'))` works too. Without the plugin (or for bindingless calls) the runtime throws at declaration time with guidance instead of failing silently at hydration.
  - **Islands doctor-lite on `vite dev`**: the islands audit (duplicate-name / nested-island / dead-island / registry drift — previously CI-or-manual via `pyreon doctor --check-islands`) now runs once on dev-server boot and prints findings as plain warnings. Advisory: any audit failure is swallowed, never breaking the dev server.

### Patch Changes

- [#1992](https://github.com/pyreon/pyreon/pull/1992) [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rocketstyle-collapse resolver: strip the SSR renderer's `<!--$-->…<!--/$-->` hydration range markers from the captured HTML before baking the `_rsCollapse` template. A collapse bake is a static cloneNode template that is never range-hydrated — the markers would be dead comment nodes cloned into every mount.

- [#2001](https://github.com/pyreon/pyreon/pull/2001) [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: kill the `__DEV__` const-alias dev gates — edge/workerd SSR bundles no longer ship dev counters + warnings

  A prod-bundle sweep across every published package (fundamentals + ui-system + core, probing minified NODE_ENV=production bundles for dev survivors) found one remaining instance class of the documented `__DEV__`-alias anti-pattern: `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` in 6 files. The alias is non-constant under a bundler's define (the `typeof process` prefix stays dynamic on non-Node platforms, and const-aliases don't propagate anyway), so **edge/workerd SSR bundles — which minify these files — shipped every perf counter and dev warning**. `@pyreon/runtime-server` was the worst: 9 counters + the Suspense-timeout warning + the tag-name validator survived in production (−423 B gz / −8% after the fix).

  Fixed to the repo-standard bare inline `process.env.NODE_ENV !== 'production'` at every site in: `@pyreon/runtime-server` (14 sites), `@pyreon/server` `handler.ts`, `@pyreon/zero` `isr.ts` + `ssg-plugin.ts`, `@pyreon/vite-plugin`, `@pyreon/zero-content` `config.ts`. Zero behavior change in dev or Node prod (the gate evaluates identically at runtime); the win is bundle-level. Locked by a bisect-verified tree-shake test that bundles the real runtime-server entry for the browser platform (the edge-bundle simulation — `platform: 'node'` masks the bug because esbuild folds `typeof process` there) and asserts counters + dev-warning strings are absent in prod / present in dev. The runtime-server bundle budget is ratcheted down 6,144 → 5,248 B. Everything else in the sweep came back clean — the `[Pyreon]` strings surviving in fundamentals bundles are all legitimate `throw` error paths that must ship.

- Updated dependencies [[`514f28d`](https://github.com/pyreon/pyreon/commit/514f28da2c442e9fffd694a88a2b8fd8c9a48088), [`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`2444405`](https://github.com/pyreon/pyreon/commit/244440585f0066759a0f1bc4aec087e44b131466), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31)]:
  - @pyreon/compiler@0.39.0
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/reactivity@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`4cfd22f`](https://github.com/pyreon/pyreon/commit/4cfd22f68088f937535064e0a01a42aaf957f3e2), [`a71dfa2`](https://github.com/pyreon/pyreon/commit/a71dfa2a359b278bee6a38fa7a8a41b454adca28), [`a615f46`](https://github.com/pyreon/pyreon/commit/a615f46237685a1bf4a96f535b9375655cde2c79), [`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/compiler@0.38.0
  - @pyreon/reactivity@0.38.0
  - @pyreon/runtime-dom@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies:
  - @pyreon/compiler@0.37.1
  - @pyreon/reactivity@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/runtime-dom@0.37.0

## 0.36.0

### Minor Changes

- Add `pyreon({ optimizeValidators: true })` — opt-in, build-only compile-time tree-shaking for `@pyreon/validate` schemas. You keep writing the beautiful chainable API (`s.string().email().min(2)`); the plugin rewrites each statically-analyzable module-level `const X = s.<chain>` (in `.ts` modules) into the equivalent lean `@pyreon/validate/mini` form at build time, importing only the constructors + actions it uses — so the bundle prunes the format/range validators it doesn't. Measured: a 3-field schema drops ~11 KB → ~6.5 KB gz (−41%). Verdict-for-verdict identical to the runtime (parity-locked end to end by `@pyreon/validate`'s `compile-rewrite-equivalence.test.ts`). OFF by default; dev keeps the chainable runtime (HMR-reactive). Conservative — dynamic schemas (built in a function / conditionally / non-literal arg) and `.tsx` schemas gracefully stay full-runtime. (7852409)

### Patch Changes

- Correct the `islands` option's JSDoc `@example` for `hydrateIslandsAuto()`. It previously showed `hydrateIslandsAuto()` with no argument, which dereferences `undefined` at runtime; the example now imports the registry as a namespace (`import * as islands from 'virtual:pyreon/islands-registry'`) and passes it, and notes that a `@pyreon/zero` app doesn't need the call at all (islands self-hydrate). (29f135e)
- Updated dependencies:
  - @pyreon/compiler@0.36.0
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1839](https://github.com/pyreon/pyreon/pull/1839) [`242777c`](https://github.com/pyreon/pyreon/commit/242777c871ddd54273d2e528fe1cc8eb6b45f1de) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove the deprecated flat `{ source, names }` shape from `jsxAutoImport` options. Use the `mappings` array instead: `pyreon({ jsxAutoImport: { mappings: [{ source, names }] } })`. The flat form was a back-compat shim with no real consumers (only its own test exercised it); a single-source config is `mappings: [{ source, names }]`. Pre-1.0 cleanup — no behavior change for `jsxAutoImport: true` (the default) or the `mappings` form.

- [#1792](https://github.com/pyreon/pyreon/pull/1792) [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add opt-in `pyreon({ compileValidators: true })`. Production builds append `X._attachCompiledVerdict((v) => …)` to every module-level, fully-emittable `const X = s.<schema>` from `@pyreon/validate`, so the runtime `X.is(v)` runs an inlined monomorphic validator instead of `X.parse(v).ok`. The emitted verdict is byte-equivalent to the runtime (locked by the compiler's emit-equivalence gate) — speed only, never a different result. Runs for both `.ts` and `.tsx`; build-only (dev keeps the runtime path); composed/aliased/unsupported schemas are skipped silently and fall back to the runtime `.is()`. OFF by default. Exports `buildCompiledVerdicts(code, id)` for the same effect outside the plugin.

### Patch Changes

- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`b3957fa`](https://github.com/pyreon/pyreon/commit/b3957fa6f913410e90f917ebce560a1bf85c2dd8), [`f1e46fb`](https://github.com/pyreon/pyreon/commit/f1e46fb08da6a0fdf03f1eab8abc95ad0643def1), [`8a4e195`](https://github.com/pyreon/pyreon/commit/8a4e19519bcf3dfebb203c97f69d08e3f7ac6b50), [`d2d3cb4`](https://github.com/pyreon/pyreon/commit/d2d3cb4a6f585a59333ef5c28c1ba4eefa10e4ea), [`544c425`](https://github.com/pyreon/pyreon/commit/544c425b6bcf95f772ea04a5e740fb27fa6938d1), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0), [`e8d945f`](https://github.com/pyreon/pyreon/commit/e8d945fe7a7c23307b0b7d88eeb4cc060224b3a5), [`ee9b328`](https://github.com/pyreon/pyreon/commit/ee9b32875104b8759c2aa180cb6d00d62fa681de), [`a8a8b41`](https://github.com/pyreon/pyreon/commit/a8a8b41ae001883710cd6cd4e4c367987dd6312d)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/compiler@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`f69da36`](https://github.com/pyreon/pyreon/commit/f69da36344b8d7edfd0f530d578a0285e85d7ec5), [`ec41abf`](https://github.com/pyreon/pyreon/commit/ec41abf8c6aaf8dbf442fb6c8e194ab607238e77), [`10bdb4a`](https://github.com/pyreon/pyreon/commit/10bdb4a449151a70ae2d1ffc1bf4a30f303c5bf0), [`9335e1f`](https://github.com/pyreon/pyreon/commit/9335e1fe75df850ffa6434d3a8f956c4c3e46646), [`3ad3247`](https://github.com/pyreon/pyreon/commit/3ad32475b881b19792c010872fc31024b71b7acb), [`a9788cd`](https://github.com/pyreon/pyreon/commit/a9788cdfbebee4ea7468356c3fcea31a6857f11b), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/compiler@0.34.0
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/reactivity@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [[`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`04525e1`](https://github.com/pyreon/pyreon/commit/04525e1dfc92ff4d7182818c3e9ddaddd8648cbc), [`edaea04`](https://github.com/pyreon/pyreon/commit/edaea04231fc33b585e785bda61e63c14663c045), [`f6f54a2`](https://github.com/pyreon/pyreon/commit/f6f54a254e43f3b36a4c55581381ab582322990e), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`73436e7`](https://github.com/pyreon/pyreon/commit/73436e782319940abde41200299489a809de70d5), [`bfb813b`](https://github.com/pyreon/pyreon/commit/bfb813ba5a883c791a8df22c46fa82cf370c6ebe), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63)]:
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/compiler@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/compiler@0.33.0

## 0.29.0

### Patch Changes

- [#1323](https://github.com/pyreon/pyreon/pull/1323) [`99f9bad`](https://github.com/pyreon/pyreon/commit/99f9bad4df69aac46ec947e8176ff75a68722bcd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(vite-plugin): add 48 real tests for helper functions

  48 new tests in `branch-coverage-real.test.ts` covering the exported
  helper API: `_isTruthyEnv` truth table, `_getCompatTarget` redirect
  matrix for all 5 frameworks (react/preact/vue/solid/svelte) + jsx-runtime

  - jsx-dev-runtime variants, `_isPyreonWorkspaceFile` path filters (empty,
    query-strip, null-byte, non-packages, examples-exclusion, walk-to-root,
    cache hit), `_skipStringLiteral` end-position semantics (escaped quotes,
    single-quote, unterminated), `_extractBalancedArgs` (nested parens,
    string-with-parens, unbalanced), `_maskStringsAndComments` /
    `_maskCommentsAndStrings` length-preservation, `_computeLineStarts` /
    `_offsetToLineCol` mapping, `_collectImportedNames` named/namespace/type
    imports, `buildLpihClientScript` / `resolveLpihCachePath` smoke.

  Branches lifted 88.35% → 88.52%. Modest gain since most remaining uncov
  is in the plugin runtime hooks (config/resolveId/transform/watchChange)
  which require integration tests with a real Vite instance.

- Updated dependencies [[`8524e24`](https://github.com/pyreon/pyreon/commit/8524e24651184d275d5bf7520d65caade2ef25b8), [`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770), [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe), [`0ef3f45`](https://github.com/pyreon/pyreon/commit/0ef3f4591fdd7339a0dd597dabc27295eeb09669)]:
  - @pyreon/compiler@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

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

- Updated dependencies [[`404d266`](https://github.com/pyreon/pyreon/commit/404d266a33fd272897e70c59e6baad7f31ccab44), [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0), [`e97b8d7`](https://github.com/pyreon/pyreon/commit/e97b8d7a63a3f368c6a1e49a71eb22114b202f81), [`3fb1733`](https://github.com/pyreon/pyreon/commit/3fb173327a5cda36f4150cf8ed66d5d97be4501c), [`fccddae`](https://github.com/pyreon/pyreon/commit/fccddae860e3126640dbcbd6d5a0ef22ac419f48)]:
  - @pyreon/compiler@0.28.1
  - @pyreon/reactivity@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/compiler@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.27.1
  - @pyreon/reactivity@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.3
  - @pyreon/reactivity@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies [[`920b07b`](https://github.com/pyreon/pyreon/commit/920b07baf32770f28b5ecff2e9ea64d5d64e2bc8)]:
  - @pyreon/reactivity@0.26.2
  - @pyreon/compiler@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.26.1
  - @pyreon/reactivity@0.26.1

## 0.26.0

### Patch Changes

- [#1150](https://github.com/pyreon/pyreon/pull/1150) [`448073c`](https://github.com/pyreon/pyreon/commit/448073c3066bda0e54c71d85cf6bcfebc148a6f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(styler, vite-plugin): rocketstyle-collapse resolver serializes resolve() + resets SSR buffer per render-pair

  Two entangled bugs in the rocketstyle-collapse pipeline, both surfaced in the post v0.25.1 framework audit (findings [#7](https://github.com/pyreon/pyreon/issues/7) + [#8](https://github.com/pyreon/pyreon/issues/8)). Bundled into one PR because the fix vector is shared.

  ### Bug [#8](https://github.com/pyreon/pyreon/issues/8) — `ssrBuffer` monotonic accumulation

  `StyleSheet.ssrBuffer` is a module-level singleton (`packages/ui-system/styler/src/sheet.ts:44`). `insert()` / `insertKeyframes()` append to it during SSR; `getStyleRules()` returns the full buffer. It was reset only on `reset()` (per-request) or `clearAll()` (HMR) — **never between successive `resolve()` calls in a build**.

  Result: resolving site A populated the buffer with A's rules. Resolving site B then captured `[...A's rules, ...B's rules]`. By the Nth site, the captured payload contained all 1..N sites' rules. The FNV-1a `ruleKey` became unique-per-site, defeating the cross-site `injectedBundles` runtime dedup the design relied on. Inline CSS payload grew O(N²) in collapsed site count.

  ### Bug [#7](https://github.com/pyreon/pyreon/issues/7) — Concurrent `resolve()` cross-contamination

  `createCollapseResolver().resolve()` is async — awaits 4 `ssrLoadModule` + 2 `renderToString`. Vite `transform()` hooks fire in parallel across files. Two concurrent `resolve()` calls shared the SAME singleton sheet. Site A's `renderToString(light)` and site B's `renderToString(light)` interleaved → A's `getStyleRules()` captured rules from B's still-in-flight render → wrong rules cached under A's key. Persisted for the build's lifetime.

  ### Fix — single-flight queue + per-render-pair buffer reset

  Two surgical changes:

  1. **`StyleSheet.resetSSRBuffer()`** (new public method, `sheet.ts`): clears ONLY `ssrBuffer`. Leaves `cache` / `insertCache` / `domRules` / **`injectedBundles`** intact (the cross-site dedup guard MUST survive across resolves).

  2. **Single-flight promise chain + reset-before-renders** (`rocketstyle-collapse.ts`): every `resolve(input)` chains onto a module-level `resolveChain = resolveChain.then(success, failure)`. The body (now extracted as `doResolve`) calls `sheet.resetSSRBuffer()` AFTER the cache-hit short-circuit and BEFORE the light/dark `renderToString` pair. The `.then(success, failure)` shape ensures a single rejected resolve doesn't poison the chain.

  Combined effect: buffer is fresh per pair; concurrent calls observe the reset in strict serial order; cross-site dedup is restored. Wall-clock builds become serial in the resolver (vs the prior pseudo-parallel-but-broken behavior) — acceptable trade-off for build-time correctness; collapse is opt-in and most builds resolve only a handful of distinct sites.

  ### Bisect-verify

  3 new specs in `packages/tools/vite-plugin/src/tests/rocketstyle-collapse.test.ts` (`audit [#7](https://github.com/pyreon/pyreon/issues/7)+[#8](https://github.com/pyreon/pyreon/issues/8): resolver serialization + per-site buffer isolation` describe block):

  **Spec A — sequential, isolates bug [#8](https://github.com/pyreon/pyreon/issues/8)**: resolve 3 distinct sites sequentially. Assert each site's `.rules` array contains ONLY its own classes (no accumulated rules from prior sites). Revert ONLY the `resetSSRBuffer()` call → fails with `AssertionError: expected 0 to be greater than 0` on `expect(ruleInAnotInB.length).toBeGreaterThan(0)` — B's captured rules become a strict superset of A's (the accumulation signature).

  **Spec B — concurrent, isolates bug [#7](https://github.com/pyreon/pyreon/issues/7)**: resolve 2 sites via `Promise.all`. Assert the resulting FNV ruleKeys differ (proves no cross-contamination). Revert ONLY the chain serialization → fails with `AssertionError: expected 'ug96np' not to be 'ug96np' // Object.is equality` on `expect(a.key).not.toBe(b.key)` — concurrent renders interleave against the same singleton sheet, see the merged buffer at the same moment, produce IDENTICAL keys.

  **Spec C — sheet identity proof**: 2 consecutive resolves with unique dimension tuples both produce non-empty `rules.length` AND distinct keys. Only possible if the same singleton sheet survives between resolves (proven indirectly via the behavioral chain — direct `===` check was deliberately omitted because `ssrLoadModule` returns a wrapping module namespace, not the singleton directly).

  Reverting BOTH the reset + the chain fails Specs A and B simultaneously. Restoring → 3/3 audit specs + 255/255 vite-plugin + 428/428 styler + both typechecks clean.

  ### API contract
  - `StyleSheet.resetSSRBuffer()` is a NEW public method on the styler. Internal-use (intended for the rocketstyle-collapse resolver during SSR builds). No breaking changes — it's purely additive.
  - `CollapseResolver.resolve()` signature unchanged. Behavior change: calls are serialized via an internal chain. Wall-clock latency increases for parallel transforms (N sites → N × render latency), but dedup integrity is guaranteed.
  - No public API surface changes for end users.

- [#998](https://github.com/pyreon/pyreon/pull/998) [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - P0 element-child collapse — PR 2 (resolver wiring + emit).

  Wires PR 1's recursively-static element-child detector into the collapse
  pipeline so a `<Progress state="primary" size="medium"><div style="…" /></Progress>`
  shape now actually collapses. **No new runtime helper** — unlike partial
  (`_rsCollapseH`) and dynamic (`_rsCollapseDyn`), the resolver SSR-renders
  the REAL component WITH its child subtree and bakes the full output HTML,
  so the emit is the UNCHANGED `__rsCollapse(...)` and the cloned template
  already contains the children.

  - **Compiler** (`@pyreon/compiler`): `detectElementChildCollapsibleShape`
    (literal root props + recursively-static element children → `{ props,
    childTree, childrenKey }`); `scanCollapsibleSites` emits ONE
    `CollapsibleSite` per element-child site carrying `childTree` +
    `childrenText = serializeStaticChildren(childTree)`;
    `tryRocketstyleCollapse` falls through to `tryElementChildCollapse`
    (key match → unchanged `__rsCollapse`). `StaticChild` / `StaticChildNode`
    re-exported from the package entry for the resolver.
  - **Resolver** (`@pyreon/vite-plugin`): `ResolveInput.childTree` channel +
    `buildChildVNodes(tree, h)` rebuilds the real child VNodes via `h()` so
    the SSR render bakes the full subtree HTML (byte-faithful — the tree was
    normalized with the compiler's own `cleanJsxText`). Cache key includes
    the child tree.

  The element-child site expands to ONE resolution (no per-value fan-out,
  unlike dynamic's two), so the census trustworthiness invariant becomes
  `collapsible + 2×dynamic-addressable + 1×element-child-static-addressable
  === scanner-count`. All 1414 compiler + 207 vite-plugin tests pass.

  Bisect-verified: removing the `|| tryElementChildCollapse` emit arm fails
  the 2 positive emit specs; stubbing the scan element-child branch fails
  the 2 site-emission scan specs; restored → all green.

- [#1143](https://github.com/pyreon/pyreon/pull/1143) [`dcc81a9`](https://github.com/pyreon/pyreon/commit/dcc81a98f237a46487b3a331e748423359edc7f3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(vite-plugin): use the resolveId-returned id (`ISLANDS_REGISTRY_ID`) for HMR invalidation of the islands registry

  PR-S12 introduced transform-hook invalidation of the `virtual:pyreon/islands-registry` module so that adding / renaming / removing an `island()` declaration mid-`vite dev` updates the auto-registry without a manual full reload. The fix used `getModuleById(\`\\0${ISLANDS_REGISTRY_IMPORT}\`)`=`\\0virtual:pyreon/islands-registry`. But `resolveId`returns`ISLANDS_REGISTRY_ID = '\\0pyreon/islands-registry'`(no`virtual:`prefix — Vite stores the virtual module under the id`resolveId`returned). The lookup always missed →`invalidateModule` never fired → **PR-S12's stated bug ("the new island silently fails to hydrate until a manual full reload") shipped UNFIXED.**

  Single-character fix: use the constant `ISLANDS_REGISTRY_ID` that `resolveId` itself returns. Behaviour now matches the documented intent of PR-S12 — adding an `island()` mid-dev invalidates the virtual module and the next request triggers a fresh `load` hook.

  Surfaced by an audit of all framework commits since v0.25.1 (sequential 7-agent workflow).

  Bisect-verified-with-restore: reverting to the wrong-id form fails the new regression spec with `AssertionError: expected [Array(1)] to include '\\u0000pyreon/islands-registry'` (the stub dev server captured the constructed `'\\u0000virtual:pyreon/islands-registry'` instead). Restoring → 252/252 green.

  Regression coverage in `packages/tools/vite-plugin/src/tests/islands-registry.test.ts` (`PR-S12: hardening` describe block) — a stub `_devServer.moduleGraph.getModuleById` records every id passed to it; asserts the constant `ISLANDS_REGISTRY_ID` is among them on an island-declaration-change.

- [#1131](https://github.com/pyreon/pyreon/pull/1131) [`3ed3134`](https://github.com/pyreon/pyreon/commit/3ed31342e04e0c59b71240ef2b7af0038d70dddb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Island registry hardening — Windows path normalization + dev HMR virtual-module invalidation (PR-S12)

  Two correctness gaps in `pyreon({ islands: true })`'s auto-registry path:

  **1. Windows path normalization.** `scanIslandDeclarations` resolved `loaderAbsPath` via `pathJoin(dirname(filePath), importPath)` — which uses the native path separator. On Windows that's `\`. The resolved path goes into a JSON string in `renderIslandsRegistry`, then into `import('${path}')` in the generated registry module. **Vite's resolver expects forward slashes regardless of OS**, so backslash paths fail to resolve and the auto-registry silently breaks on Windows dev. Fix: route the resolved path through `normalizeModuleId` (which already does `id.replace(/\\/g, '/')`) before storage in the registry. The forward-slash convention is then consistent across every OS.

  **2. Dev HMR virtual-module invalidation.** When a user adds, renames, or removes an `island()` call in a `.tsx` / `.jsx` / `.pyreon` file, the transform hook re-scans declarations and updates `islandRegistry`. But the `virtual:pyreon/islands-registry` virtual module's `load` hook is only invoked on the FIRST request — Vite caches the emitted source, so subsequent requests get the STALE registry. The newly-added island silently fails to hydrate until a manual full reload. **Fix**: `scanIslandDeclarations` now returns a boolean indicating whether the registry changed (added/removed/renamed entries). The transform hook captures the dev server reference (`_devServer`) in `configureServer` and invalidates the virtual module via `_devServer.moduleGraph.invalidateModule(...)` when the scan reports a change. Identical-content scans return `false` — no spurious invalidations on every file touch.

  A new internal helper `islandDeclsEqual(a, b)` does structural comparison of `IslandDecl[]` arrays (name + hydrate + loaderAbsPath per entry).

  **Regression coverage**: 4 new tests in `islands-registry.test.ts` under the `PR-S12: hardening` describe block (Windows forward-slash assertion, simulated path normalization, transform-driven registry update, identical-content idempotence). The Windows path test asserts the absence of backslashes in the emitted source — on Linux this is trivially true for any code path, but the test serves as a Windows-shape regression catcher (a regression that re-introduces backslashes would fail on Windows even if Linux CI passes). The HMR invalidation wiring itself can't be unit-tested without a real dev server — the integration smoke is the `examples/islands-showcase` flow.

  **Deferred from this PR**: the regex → AST scanner migration (the third item in the plan). The regex is functional today and migrating to oxc-parser AST visitor is a substantial change (mirroring the `@pyreon/lint/utils/imports.ts` precedent) that warrants its own PR with thorough false-positive coverage. Tracked as a follow-up.

  **No public API change**: the plugin's user-facing surface (`pyreon({ islands: true })` + `hydrateIslandsAuto()`) is unchanged. The internal helper signatures changed (`scanIslandDeclarations` now returns `boolean`), but no external consumer references them.

- [#1137](https://github.com/pyreon/pyreon/pull/1137) [`04cb153`](https://github.com/pyreon/pyreon/commit/04cb153ea454dd86d365ccbac5fd8d764aa8be01) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(vite-plugin): move `@pyreon/runtime-dom` from `peerDependencies` → `dependencies`

  The peer relationship was triggering a `major`-bump cascade across the entire 62-package `fixed` group on every release-PR run. Root cause:

  1. `@pyreon/runtime-dom` minor-bumps (e.g. `0.25.1 → 0.26.0` from `bind-text-member-expr-widen`).
  2. In 0.x semver, that bump **leaves** the `^0.25.0` range.
  3. `@changesets/assemble-release-plan`'s peer-dependency-cascade logic (`getDependencyVersionRanges` + `incrementBumpType`) interprets "peer range left" as a breaking change for `@pyreon/vite-plugin` → cascades **MAJOR**.
  4. `@pyreon/vite-plugin` is in the `fixed` group → `matchFixedConstraint` picks the highest bump (major) and applies it to all 62 group members.
  5. Major on a 0.x package → **`1.0.0`**.

  Pyreon is explicitly 0.x pre-production-ready; the unintended `1.0.0` cascade contradicted that policy. The `scripts/cap-changeset-bumps.ts` guard catches **explicit** `: major` lines in changeset frontmatter, but the cascade above happens at the release-plan level after changesets are read — outside the script's reach.

  Why moving from `peerDependencies` to `dependencies` is the correct structural fix (not a workaround):

  - `@pyreon/vite-plugin`'s compiled output emits imports targeting `@pyreon/runtime-dom` primitives (`_tpl`, `_bind`, `_rsCollapse`, etc.). Without runtime-dom installed, those imports unresolve and the consumer's build fails. That's the contract of a regular runtime `dependencies` entry, not a peer.
  - Every Pyreon app already installs `@pyreon/runtime-dom` directly (or transitively via `@pyreon/zero`); the peer requirement added zero practical value over a direct dep.
  - The peerDep was likely an early design carryover from when vite-plugin was scoped narrower.

  Side effect: vite-plugin's `node_modules` now installs runtime-dom transitively rather than expecting the consumer to provide it. For typical Pyreon apps (which already have runtime-dom in their own dependencies), this is a no-op — npm/pnpm/bun all dedupe to a single hoisted copy.

  Verified end-to-end via `bunx changeset version` against the current 48 pending changesets:

  - Before: all 62 fixed-group packages bumped `0.25.1 → 1.0.0`.
  - After: bump levels respect the actual changeset declarations — `@pyreon/compiler` → `0.26.0` (minor), `@pyreon/runtime-dom` → `0.26.0` (minor), `@pyreon/vite-plugin` → `0.26.0` (cascaded minor via fixed-group, not major).

  Unblocks PR [#909](https://github.com/pyreon/pyreon/issues/909) (`chore: version packages`) from publishing an unintended 1.0.0.

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`ecceb71`](https://github.com/pyreon/pyreon/commit/ecceb710dc442a93818b7d60f38155a9f8cd71b9), [`f4e8b66`](https://github.com/pyreon/pyreon/commit/f4e8b66b3544b00f0ff36c1e64c37a2aec50524e), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`f27477a`](https://github.com/pyreon/pyreon/commit/f27477a681fdc131ea2904940dabb5b8b0e6b9cb), [`76ef68e`](https://github.com/pyreon/pyreon/commit/76ef68efa4daea765ca3eb512be71cc1f7db483c), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/compiler@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf), [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/reactivity@0.25.1
  - @pyreon/compiler@0.25.1

## 0.25.0

### Minor Changes

- [#884](https://github.com/pyreon/pyreon/pull/884) [`da3b768`](https://github.com/pyreon/pyreon/commit/da3b76842971d51b882549743c25e23f0171753b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Default-on `resolve.dedupe` for every `@pyreon/*` package (PR B of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  The plugin's `config()` hook now returns `resolve.dedupe: <all @pyreon/* + transitive>` unconditionally. New helper `scanPyreonDepsTransitive(root)` walks `node_modules/@pyreon` to capture the FULL transitive set — the previous `scanPyreonDeps()` read `package.json` only and missed anything a direct dep transitively pulled in (a user with only `@pyreon/zero` declared transitively pulls `@pyreon/core`, `@pyreon/router`, `@pyreon/runtime-dom`, etc. — none of which appear in their `package.json`).

  This is the BUNDLER-LAYER prevention complementing PR A's runtime DETECTION (`registerSingleton` in every `@pyreon/*` package). Together they form defense-in-depth: bundler PREVENTS duplicate resolution by construction; sentinel DETECTS anything that slips through (consumer overrode dedupe, non-Vite bundler, intentional dual-load).

  **Escape hatch**: `PYREON_DISABLE_DEDUPE=1` skips the injection — rare (browser extensions, micro-frontends).

  **Zero behavior change in correct setups.** Apps that already had a single instance of each `@pyreon/*` package see no runtime change. Apps with silently-tolerated duplicates today (sub-dep version mismatch) will get them resolved to one copy automatically — fixes the bug class WITHOUT requiring the user to hit PR A's sentinel throw.

  Test coverage: 7 new specs in `dedupe-default-on.test.ts` (transitive scan, sort order, walk-up to node_modules, conditions still set, dedupe absent when no @pyreon dir, escape hatch fires, regression spec for the transitive-coverage gap PR B closes). Bisect-verified — neutralizing the dedupe block fails 4 positive-case tests; restored passes 7/7.

  Docs: `docs/docs/zero.md` gains a "Single-instance contract" section documenting the two layers (bundler + sentinel) and the equivalent config for non-Vite consumers (Webpack `resolve.alias`, Rollup `dedupe`, esbuild).

### Patch Changes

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

- Updated dependencies [[`32ca446`](https://github.com/pyreon/pyreon/commit/32ca44676723f196cf7cde48f78d49c67a8d34d0), [`9f19029`](https://github.com/pyreon/pyreon/commit/9f190298828b4204a617d30d5b7ae4fedd2b3eb1), [`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/compiler@0.25.0
  - @pyreon/reactivity@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.24.6

## 0.24.5

### Patch Changes

- [#850](https://github.com/pyreon/pyreon/pull/850) [`172b366`](https://github.com/pyreon/pyreon/commit/172b3663095ac9888d59d719a545f4473d238e52) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Critical SSR fix**: silences the `[Pyreon] onUnmount() called outside component setup` warning storm that fired on every dev-mode unmatched-URL hit in 0.24.4 (and likely earlier).

  ## Root cause

  Vite's module resolver has TWO independent code paths for `@pyreon/*` package resolution:

  | Vite path                                  | Honors `bun` condition? | Resolves `@pyreon/core` to |
  | ------------------------------------------ | ----------------------- | -------------------------- |
  | `[bare]` (user imports)                    | yes                     | `src/index.ts`             |
  | `[package entry]` (transitive lib imports) | no                      | `lib/index.js`             |

  Real-app symptom from a consumer report (bokisch.com): the SSR dev-404 chain produces **17 warnings** per `curl /unmatched` hit. Stack trace of the smoking gun (after the 0.24.2 captureCallSite skipPatterns fix surfaced it):

  ```
  at onUnmount        (.../core/lib/index.js:68)       ← LIB
  at provide          (.../core/lib/index.js:427)      ← LIB
  at HeadProvider     (.../head/lib/provider.js:44)    ← LIB
  at runWithHooks     (.../core/src/component.ts:34)   ← SRC ❗
  at renderComponent  (.../runtime-server/lib/index.js:308)
  ```

  TWO module instances of `@pyreon/core`:

  1. **`runtime-server/lib`** resolves `@pyreon/core` → `src/component.ts` (Vite uses the `bun` condition for transitive deps under aliased packages — zero aliases runtime-server).
  2. **`head/lib`** resolves `@pyreon/core` → `lib/index.js` (Vite's `[package entry]` path ignores the `bun` condition for some import chains).

  The two instances each have their own `_current` lifecycle state. `runWithHooks` (in instance B) sets `_current` on B. `provide()` (in instance A) reads `_current` from A → null → fires the spurious warning.

  ## Fix

  Add `ssr.noExternal: [/@pyreon\//]` to the plugin's `config()` return. This forces every framework package (and every user-side `@pyreon/*` import) through Vite's transform pipeline — single module instance per package, single `_current` state.

  ```ts
  return {
    resolve: { conditions: ['bun'] },
    ssr: { noExternal: [/@pyreon\//] },   // ← new
    optimizeDeps: { exclude: ... },
    ...
  }
  ```

  Zero runtime behavior change — the fix reconciles Vite's module graph at config time.

  ## Verification

  Tested against the real bokisch.com `migrate-to-pyreon` branch at commit `46f4b43` on 0.24.4:

  | Configuration                                                        | warnings on `/xyzzy-404` (dev SSR)                         |
  | -------------------------------------------------------------------- | ---------------------------------------------------------- |
  | 0.24.4 pre-fix (full bokisch tree)                                   | **17**                                                     |
  | 0.24.4 pre-fix (minimal `<PyreonUI><RouterView /></PyreonUI>` shape) | **8**                                                      |
  | 0.24.4 + this fix (full bokisch tree)                                | **1** (residual is `useWindowResize` — separate bug class) |
  | 0.24.4 + this fix (minimal shape)                                    | **0**                                                      |

  Bisect-verified: stashed the `ssr.noExternal` block → 2 regression specs in `ssr-no-external.test.ts` fail with `expected cfg.ssr to be defined`. Restored → 2/2 pass + all 175 existing vite-plugin tests pass.

  ## Diagnostic instrumentation used to find this

  Three iterations of `process.stderr.write` injection into `node_modules/@pyreon/core/lib/index.js`:

  1. Module-load tag (caught one module instance load)
  2. `setCurrentHooks` + `runWithHooks` chronology trace (revealed setCurrentHooks NEVER fired on the warning-emitting instance)
  3. Warning-emit site stack capture (revealed the cross-module `runWithHooks(.../src/component.ts:34) ← LIB` interleave)

  Vite resolver debug log (`DEBUG=vite:resolve-details`) confirmed two distinct resolution strategies — `[bare]` → src/ and `[package entry]` → lib/.

  ## Not in scope

  The 1 residual warning in the full-bokisch test is a separate bug: `useWindowResize` from `@pyreon/hooks` calls `onMount` from a code path that runs outside a setup window in some SSR scenario. Worth a follow-up but structurally unrelated to the module-instance duplication bug this PR fixes.

  A defensive `Symbol.for('pyreon-core/lifecycle-state')` registry inside `@pyreon/core/src/lifecycle.ts` would harden against this class of bugs across ALL bundlers (Webpack/Next.js/Rolldown/etc., not just Vite). Documented as a follow-up — this PR is the smallest fix for the immediate Vite-specific regression.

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

### Minor Changes

- [#786](https://github.com/pyreon/pyreon/pull/786) [`ab4d980`](https://github.com/pyreon/pyreon/commit/ab4d9806a677b2ccd28f417280e52d72be9b1bd9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - LPIH auto-bridge — zero-config Live Program Inlay Hints in dev (R1).

  Closes the last queued recommendation from the LPIH foundation PR ([#769](https://github.com/pyreon/pyreon/issues/769)). With this PR, **Vite users get LPIH for free**: the plugin auto-injects a browser-side bridge that activates devtools + polls `getFireSummaries()` every 250ms, and registers a `POST /__pyreon_lpih__` dev-server middleware that atomically writes the cache file the LSP auto-discovers (R2, [#777](https://github.com/pyreon/pyreon/issues/777)).

  End-to-end setup is now:

  ```ts
  // vite.config.ts
  import pyreon from '@pyreon/vite-plugin'
  export default { plugins: [pyreon()] } // that's it
  ```

  ```bash
  # In your editor: run the LSP, see ghost text.
  pyreon-lint --lsp
  ```

  No `activateReactiveDevtools()` call, no `startLpihPolling()` call, no `PYREON_LPIH_CACHE` env var, no `.pyreon-lpih.json` config — the plugin wires all three layers automatically.

  **New options surface:**

  - `pyreon({ lpih: false })` — opt out (e.g. wiring `startLpihPolling()` manually from a non-browser runtime)
  - `pyreon({ lpih: { intervalMs: 500 } })` — slower poll for low-CPU environments
  - `pyreon({ lpih: { cachePath: '/abs/path.json' } })` — override the default `<projectRoot>/.pyreon-lpih.json`

  **Architecture decision** (the "scope" question from the deferred report): the auto-bridge lives in `@pyreon/vite-plugin` because (a) the plugin is already the dev-injection point for HMR / signal names / source locations (R4), (b) it's the canonical dev-server for Pyreon apps, (c) it doesn't tie LPIH itself to Vite — non-Vite consumers retain the manual `@pyreon/reactivity/lpih` API. The plugin is a thin wrapper around the same primitives, not a re-implementation.

  **Build-only**: production builds skip injection entirely (`transformIndexHtml` returns undefined in `command: 'build'`).

  **Wire format**: browser POSTs `{ fires: [{ file, line, count, kind, lastFire, rate1s }] }` — byte-identical to the on-disk format `@pyreon/reactivity/lpih`'s `writeLpihCache` produces. The server-side `writeLpihCacheFile` re-validates shape (rejects bodies missing the `fires` array) before atomic-renaming to disk; a buggy or malicious client can't corrupt the file the LSP reads.

  **Exposed surface** (`@internal`, for tests):

  - `resolveLpihCachePath(projectRoot)` — returns `<projectRoot>/.pyreon-lpih.json`
  - `writeLpihCacheFile(path, body)` — atomic-rename writer with shape validation
  - `buildLpihClientScript(intervalMs)` — generates the `<script type="module">` body

  **Bisect-verified-with-restore**: disabling both the `configureServer` LPIH gate AND the `transformIndexHtml` gate fails 7 of the 23 new R1 tests (registration + injection + interval + custom-path); restored → 23/23 (and 142/142 full vite-plugin suite). No `TEMP BISECT` remnants.

  Test coverage (23 new specs in `lpih-auto-bridge.test.ts`):

  - `resolveLpihCachePath` (2) — projectRoot → cache path resolution
  - `writeLpihCacheFile` (5) — successful write, overwrite (atomic rename), malformed JSON rejection, shape-missing-fires rejection, no tmp leftovers
  - `buildLpihClientScript` (6) — `<script type="module">` shape, interval embedding, imports, POST shape, beforeunload cleanup, payload shape
  - `transformIndexHtml` (5) — injects in dev/`lpih:true`, NOT in `lpih:false`, NOT in build, respects custom interval, default 250ms
  - `configureServer` (5) — middleware registered when `lpih:true`, NOT when `lpih:false`, rejects non-POST (405), writes valid POST to cache file, honours custom cache path

  Companion test-isolation change: existing `dev-server.test.ts` fixture now passes `lpih: false` by default in `bootstrap()` because those tests cover SSR / watcher / debounce — LPIH adding a middleware would change their `middlewares.use` call count + first-element shape. LPIH-specific coverage lives in the new test file.

  Docs updated at `docs/docs/lpih.md` — the Quick Start section is rewritten as "Vite users get it for free", with the manual `startLpihPolling()` recipe demoted to a "Manual setup (non-Vite consumers)" subsection.

- [#785](https://github.com/pyreon/pyreon/pull/785) [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - LPIH: build-time `__sourceLocation` injection now covers `computed()` and `effect()` calls (R8 — extension of R4). Previously only `signal()` got the build-time literal; `computed()` and `effect()` still paid the runtime `new Error().stack` capture cost (~2.2 µs per creation when devtools is active).

  Three forms covered by the extended `injectSignalNames`:

  - `const x = signal(...)` → `signal(..., { name: "x", __sourceLocation: {...} })`
  - `const d = computed(() => ...)` → `computed(..., { name: "d", __sourceLocation: {...} })`
  - `effect(() => ...)` (unbound) → `effect(..., { __sourceLocation: {...} })` (no `name` — anonymous effects have no binding to derive from)

  Unbound `signal()` / `computed()` are left untouched (rare anonymous patterns). The unbound-effect pass uses negative lookbehind `(?<![\w$.])` to skip member-access (`obj.effect()`) and identifier-suffix (`sideEffect()`) false-positives.

  `@pyreon/reactivity` exposes the matching surface on the runtime side:

  - `ComputedOptions<T>` gains an `@internal __sourceLocation` field; `computed()` threads it through to both internal paths (`computedLazy` / `computedWithEquals`), preferring it over `_captureCallerLocation(2)` in `_rdRegister`
  - new `EffectOptions` interface with the same `@internal __sourceLocation` field; `effect(fn, options?)` accepts the second arg

  Bisect-verified: narrowing the bound regex to `signal`-only AND disabling the unbound-effect pass fails 6 of the 11 new R8 tests with the expected error shapes (e.g. `expected to have a length of 4 but got 1` on the multi-primitive injection count); restored → 26/26 (15 R4 + 11 R8) pass. No `TEMP BISECT` remnants in source.

  Full suites green: `@pyreon/reactivity` 377/377, `@pyreon/vite-plugin` 130/130.

  Closes R8 from the LPIH foundation PR ([#769](https://github.com/pyreon/pyreon/issues/769)) followups queue.

- [#781](https://github.com/pyreon/pyreon/pull/781) [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - LPIH: build-time source-location injection via `@pyreon/vite-plugin`. Eliminates the runtime `new Error().stack` capture cost (~2.2 µs per signal creation) by embedding the source location as a compile-time literal.

  **Before** (foundation PR):

  ```ts
  // User source:
  const count = signal(0)

  // Runtime, when devtools active:
  // 1. new Error() + parse stack → ~2.2µs cost per creation
  // 2. Use parsed location for LPIH source-location capture
  ```

  **After** (this PR):

  ```ts
  // User source (unchanged):
  const count = signal(0)

  // Vite-transformed source (dev mode):
  const count = signal(0, {
    name: 'count',
    __sourceLocation: { file: 'app.tsx', line: 5, col: 14 },
  })

  // Runtime, when devtools active:
  // 1. Read options.__sourceLocation → ~0ns cost
  // 2. Use injected location directly — stack capture skipped
  ```

  **`@pyreon/reactivity`**:

  - `SignalOptions.__sourceLocation?: { file, line, col }` — new optional field (marked `@internal`, not part of the public API surface). When present, the runtime uses it directly and skips `_captureCallerLocation()` entirely.
  - 2 new tests proving the injected option is preferred over stack capture + the fallback still works when the option is absent.

  **`@pyreon/vite-plugin`**:

  - Extended `injectSignalNames` to ALSO inject `__sourceLocation` alongside the existing `name` field. Same regex, same transform pass — additive change.
  - New helpers `_computeLineStarts(code)` + `_offsetToLineCol(offset, starts)` — O(N) precompute + O(log N) per-signal binary search. Avoids O(N²) when many signals share a file.
  - The injected `file` is Vite's resolved module ID (absolute path) — the same path the runtime would have parsed from `new Error().stack`, so byte-identical behavior except for cost.
  - 15 new tests covering line/col math + injection at function-scope call sites + the 5 skip-cases (existing options, non-signal calls, multiline args, no-injection-for-doSomething, etc.).

  **Known limitation**: module-scope signals (`export const x = signal(0)`) get rewritten to `__hmr_signal()` first by the existing HMR injection pass. The location injection runs after and naturally skips them (regex matches `signal(` not `__hmr_signal(`). Module-scope signals still pay the runtime stack-capture cost. Function-scope signals (the dominant pattern in real Pyreon apps — signals declared inside components) get the full benefit. Module-scope follow-up tracked.

  **Tests** (+17 new across 2 packages, 481 total green):

  - `@pyreon/reactivity`: 362 (+2 — injected-location-preferred + stack-fallback-when-absent)
  - `@pyreon/vite-plugin`: 119 (+15 — line-starts utility, offset-to-line-col, 6 injection scenarios, existing-options skip, non-signal skip, multiline args)

  **Performance**:

  - Runtime cost (devtools active, function-scope signal): **0 ns** stack capture (was ~2.2 µs)
  - Build-time cost: ~10 µs per signal call site (one regex match + one binary search + ~80 bytes of literal output) — invisible on real-world builds
  - Bundle-budget impact: 0 (transform happens in dev-mode-only Vite plugin code path; no production bundle growth)

  **Bisect-verified**: removing the `__sourceLocation` literal from the injection emission makes the line/col-correctness tests fail with "expected to include `__sourceLocation`"; the runtime-side `signal() prefers __sourceLocation over stack capture` test verifies the runtime fast-path is actually wired (file path comes from the injected option, not the test file).

  This closes R4 from the [LPIH recommendations](https://github.com/pyreon/pyreon/blob/main/.claude/experiments/RECOMMENDATIONS.md). The 2.2 µs/creation overhead in the foundation PR's measurement is now eliminated for the majority of real-world signals.

### Patch Changes

- [#789](https://github.com/pyreon/pyreon/pull/789) [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - LPIH followups round audit — three real bugs found + fixed in lockstep:

  **1. Activation race in R1 auto-bridge (high impact)** — the injected `<script type="module">` used `import('@pyreon/reactivity').then(activate)`. Since `<script type="module">` tags execute in document order with `defer` semantics, dynamic-import-then resolves AFTER the module body completes — and the script body completed IMMEDIATELY since the `.then()` only registered a callback. Result: the app's entry script ran NEXT (document order), created its module-scope signals via `signal(0)` / `computed(...)`, those calls hit `_rdRegister` with `_active = false` (line 311 of `reactive-devtools.ts`), returned undefined → signals INVISIBLE to LPIH. The most common signal shape (top-of-file `const count = signal(0)`) was never tracked.

  Fix: top-level `await` on the dynamic import + `.catch(() => null)` for silent fallback when `@pyreon/reactivity` isn't in the dep graph. Top-level await delays module completion, so the LPIH script body doesn't finish until activation does — the next `<script type="module">` (the app entry) waits, signals get registered correctly.

  **2. Tmp file leak on `fs.writeFile` failure (low-medium impact)** — both `writeLpihCacheFile` (vite-plugin) AND `_writeToPath` (foundation `@pyreon/reactivity/lpih.ts`) had:

  ```ts
  await fs.writeFile(tmp, ...)   // outside try — partial tmp leaks if this throws
  try { await fs.rename(tmp, path) } catch { try { unlink(tmp) } catch {} }
  ```

  If `fs.writeFile` itself threw (disk full, EIO, EACCES, transient FS), the partial tmp file leaked on disk with a unique PID+seq name — accumulating forever. Fix: single try/catch covering both writeFile + rename; cleanup runs on either path's failure (ENOENT on the writeFile-failed path is swallowed, original error surfaces).

  Bisect-verifying THIS specific bug portably is hard (requires reliable disk-full or EIO reproduction), so the fix is structural — locked in by reading the diff. The companion `'cleans up tmp file when rename fails (rename onto a directory)'` test locks the pre-existing rename-failure path.

  **3. String-region false-positives in `injectSignalNames` (medium impact)** — the regexes `(?:const|let)\s+(\w+)\s*=\s*(signal|computed|effect)\(` (R4+R8 bound) and `(?<![\w$.])effect\(` (R8 unbound) matched anywhere in source text, including INSIDE string literals / template literals / comments. User code like:

  ```ts
  const docs = `effect(() => x)`
  throw new Error('effect() must be called inside a component')
  // TODO: replace effect(() => log()) with watch()
  ```

  got `, { __sourceLocation: ... }` injected INTO the string/comment, corrupting runtime values and producing syntactically-broken docstrings.

  Fix: new `_maskStringsAndComments(code)` pre-pass produces a same-length copy of `code` with strings/comments blanked to spaces (newlines preserved so line numbers don't shift). Regexes run against the masked version; args extraction reads from the original. Template-literal `${...}` interpolations are PRESERVED as code (their bodies can contain real `signal()` calls worth catching). Bisect-verified: disabling the masking pre-pass fails 5 of the new false-positive guard tests.

  Test counts:

  - vite-plugin: 154 → 173 (+19): 11 `_maskStringsAndComments` unit tests, 6 false-positive guards, 1 top-level-await structural test, 1 rename-failure tmp cleanup test
  - reactivity: 377/377 unchanged (foundation tmp-leak fix doesn't add tests; bisect-verified structurally by reading the diff)

- Updated dependencies [[`275eb20`](https://github.com/pyreon/pyreon/commit/275eb2038f32374e90c9fe0c3d55f35895f43450), [`47073eb`](https://github.com/pyreon/pyreon/commit/47073ebdd7552c63985f461a663ba98d93538606), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1), [`f22902a`](https://github.com/pyreon/pyreon/commit/f22902a9a9c5f5b8a5192da086a6b4299291dd57), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`572212f`](https://github.com/pyreon/pyreon/commit/572212f631907a18b98118f48dea3621dd5a95b1)]:
  - @pyreon/compiler@0.24.0

## 0.23.0

### Patch Changes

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

- [#741](https://github.com/pyreon/pyreon/pull/741) [`f40c1eb`](https://github.com/pyreon/pyreon/commit/f40c1eb35055e86fbac273352904bc2b04542f1f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(vite-plugin): evict per-instance caches on file delete in long-running `vite dev` sessions ([#733](https://github.com/pyreon/pyreon/issues/733) followup)

  Closes the last MEDIUM pattern from [#733](https://github.com/pyreon/pyreon/issues/733)'s audit byproducts.

  ### The leak

  Four per-instance caches accumulated entries for the lifetime of a
  `vite dev` session, with no eviction path for deleted/renamed files:

  - `signalExportRegistry: Map<moduleId, Set<signalName>>` — populated
    by `prescanSignalExports` + `scanSignalExports` on every transform.
  - `resolveCache: Map<\`${importer}::${source}\`, resolvedId>`—
    populated by`resolveImportedSignals`.
  - `islandRegistry: Map<filePath, IslandDecl[]>` — populated by
    `prescanIslandDeclarations` + `scanIslandDeclarations`.
  - `pyreonWorkspaceDirCache: Map<dir, boolean>` — populated by
    `isPyreonWorkspaceFile`.

  When the developer deleted / renamed / moved a source file during a
  long-running session, the corresponding entries stayed in memory
  until process exit. Bounded by total source-tree size in practice
  (realistic dev session: tens of MB at most), but a real Class C
  leak — every file you touch and later delete leaks one entry per
  applicable cache.

  ### Fix

  Subscribe to Vite's `watchChange(id, change)` hook (native API for
  filesystem events). On `'delete'` events, evict:

  1. `signalExportRegistry.delete(normalizedId)`
  2. `islandRegistry.delete(id)` (and `.delete(normalizedId)` if they
     differ) — covers both shapes the registry might be populated with.
  3. `resolveCache` — sweep entries where the deleted file is EITHER
     the importer (key prefix `${normalized}::`) OR the resolved value.
     Both directions matter: a deleted file's resolved imports go
     stale, AND other files importing the deleted file need to
     re-resolve (so they see `null` next time, not the now-invalid
     path).
  4. `pyreonWorkspaceDirCache` — intentionally NOT touched. Keyed by
     DIRECTORY, not file; a single file deletion doesn't invalidate
     the directory's workspace status (other files may live there).
     Bounded by source-tree directory count anyway — small + finite.

  `'create' | 'update'` events are no-ops at the hook level — the
  existing transform-time `scanSignalExports` / `scanIslandDeclarations`
  calls re-populate the registry on every transform, overwriting any
  stale entry. So watchChange only needs to handle `'delete'`.

  ### Regression tests + bisect

  `packages/tools/vite-plugin/src/tests/cache-eviction-on-delete.test.ts`
  (5 specs):

  1. **signalExportRegistry entry evicted on delete** — populates
     the registry via transform, fires delete, asserts entry gone.
  2. **resolveCache entries pointing at deleted file evicted** —
     populates both importer-side and value-side entries, asserts
     no entry references the deleted path post-delete.
  3. **islandRegistry entry evicted on delete** — defensive shape
     (passes if scanner populated registry OR if delete is a safe
     no-op).
  4. **watchChange ignores create/update events** — populates entry,
     fires create + update + delete in sequence, asserts entry only
     evicts on delete.
  5. **Deleting an untracked file is a safe no-op** — defensive.

  **Bisect-verified**: replaced the whole `watchChange` body with a
  no-op → 3/5 specs fail (signalExportRegistry survives, islandRegistry
  survives, "only delete evicts" assertion fires). Restored → 5/5
  pass.

  ### Validation
  - `@pyreon/vite-plugin` 104/104 tests pass (+5 new regression specs)
  - Lint + typecheck clean
  - No public-API surface change — `watchChange` is a Vite plugin hook,
    not user-facing
  - New `Symbol.for('pyreon/vite-plugin:caches')` debug accessor is
    `@internal` (test-only)

  ### Closes the [#733](https://github.com/pyreon/pyreon/issues/733) / [#734](https://github.com/pyreon/pyreon/issues/734) sweep

  This finishes the audit-byproducts trail from [#733](https://github.com/pyreon/pyreon/issues/733). All 4 MEDIUM
  patterns from that PR (vue-compat-A from [#733](https://github.com/pyreon/pyreon/issues/733) itself, then [#735](https://github.com/pyreon/pyreon/issues/735)'s
  ssg/csp, [#737](https://github.com/pyreon/pyreon/issues/737)'s solid-compat, [#739](https://github.com/pyreon/pyreon/issues/739)'s svelte-compat, this one) are
  now closed. The 6 LOW patterns from [#733](https://github.com/pyreon/pyreon/issues/733) remain documented but
  deliberately deferred — none have real-impact magnitude to
  justify the implementation cost.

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

### Minor Changes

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

- [#674](https://github.com/pyreon/pyreon/pull/674) [`2f38584`](https://github.com/pyreon/pyreon/commit/2f3858453c00e901b134dd4c15dad1eb3f793189) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon({ collapse: true })` is now correctly **build-only**. Pre-fix the rocketstyle-collapse `transform`-hook block was gated only `!isSsr`, so it also ran under `vite dev`: a leaked per-process nested Vite SSR server (its `closeBundle` teardown is a build-only Rollup hook) plus a class frozen against the user's theme-source HMR edits — strictly worse than the HMR-reactive normal mount.

  The block is now gated `if (collapseEnabled && isBuild && !isSsr)`. `vite dev` keeps the normal rocketstyle mount and the resolver is never constructed; the plugin surfaces the build-only contract once per dev process via `this.info` so an opted-in consumer isn't left wondering why nothing collapsed. Production `vite build` is unchanged. No public API change — `collapse` already behaved this way in build; this makes the dev no-op explicit, leak-free, and tested (stub-resolver bisect-verified `rocketstyle-collapse-dev.test.ts`).

- [#704](https://github.com/pyreon/pyreon/pull/704) [`e348599`](https://github.com/pyreon/pyreon/commit/e3485990cb52c414efb4217d40d3ed24e9c461b7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(svelte-compat): new compat layer — Svelte importable runtime API on Pyreon

  `@pyreon/svelte-compat` is the fifth compat layer (alongside
  react / preact / vue / solid). It shims the Svelte APIs code actually
  `import`s, backed by Pyreon's signal-based reactive engine:

  - **`svelte/store`** — `writable`, `readable`, `derived` (single +
    array, sync + async/cleanup forms), `get`, `readonly`. Store contract
    (`subscribe(run, invalidate?) → unsubscribe`, lazy
    `start(set, update?) → stop` notifier with `0→1` / `1→0` semantics)
    matches Svelte exactly.
  - **`svelte`** — `onMount` (returned cleanup runs on destroy, per
    Svelte's contract), `onDestroy`, `beforeUpdate`, `afterUpdate`,
    `tick`, `setContext`, `getContext`, `hasContext`, `getAllContexts`,
    `createEventDispatcher`, `mount`, `unmount`, `flushSync`.
  - Re-exports `For` / `Show` / `Switch` / `Match` / `Suspense` /
    `ErrorBoundary` for control-flow parity.

  Scope boundary (same as solid-compat draws around Solid's compiler):
  no `.svelte` SFC compiler, no Svelte 5 rune _syntax_
  (`$state` / `$derived` / `$effect` / `$store` sugar) — compiler
  constructs, not runtime imports. A component that subscribes to a store
  in its body is the faithful equivalent of `$store` auto-subscription:
  it re-renders on store change and auto-cleans on unmount.

  `@pyreon/vite-plugin` (patch): `pyreon({ compat: 'svelte' })` now
  aliases `svelte` / `svelte/store` → `@pyreon/svelte-compat` and routes
  JSX through the compat runtime.

  Covered by unit tests (51, coverage 97.7% stmts / 87.8% branch),
  real-Chromium browser smoke (4), and the compat-layers e2e gate
  (`examples/svelte-compat`, port 5182).

- Updated dependencies [[`c3df9db`](https://github.com/pyreon/pyreon/commit/c3df9dbbcf9e939c92e1c4843b59686cdd25589e), [`9a54705`](https://github.com/pyreon/pyreon/commit/9a54705c645ff2c3bee54fa8c6d411d1530b3187), [`bbccaaf`](https://github.com/pyreon/pyreon/commit/bbccaaf3ec2f5dc3eed3e7195a09023fc59575d1), [`24a063c`](https://github.com/pyreon/pyreon/commit/24a063ccfa2ef267927dfd68886be24c397ccd72), [`a086769`](https://github.com/pyreon/pyreon/commit/a0867699bdeca87f34e60fef7aa867a75a24d815), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7)]:
  - @pyreon/compiler@0.20.0

## 0.19.0

### Patch Changes

- [#596](https://github.com/pyreon/pyreon/pull/596) [`e8e95bc`](https://github.com/pyreon/pyreon/commit/e8e95bc2d6785d397f4b8f85039ce76c2a7f6cea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component-level HMR for zero/router apps — editing a route/page component now updates the DOM in place without a manual refresh, preserving module-scope signal state.

  Previously `@pyreon/vite-plugin`'s `injectHmr` emitted a bare `import.meta.hot.accept()` (no callback): Vite re-evaluated the edited module but nothing re-rendered the mounted tree, and the self-accept suppressed Vite's full-reload fallback — so every component/JSX edit produced a silently-stale UI until a manual browser refresh.

  Now the accept callback hands the fresh module to `globalThis.__pyreon_hmr_swap__` (registered by `@pyreon/router` in a dev browser, zero import coupling). The coordinator finds every active matched lazy route whose `_hmrId` matches (emitted by `@pyreon/zero`'s fs-router as `lazy(() => import(…), { hmrId })`), swaps the component, and bumps the loading signal so `RouterView` re-renders only that subtree in place — no page reload, so module-scope signals keep their values via the existing `__pyreon_hmr_registry__`. Edits outside the active route tree (nested components, unrelated routes, signal-only modules) or apps without the coordinator fall back to `import.meta.hot.invalidate()` → an automatic full reload (still no manual refresh). Production is unaffected (dev+browser gated).

- Updated dependencies [[`5fb461a`](https://github.com/pyreon/pyreon/commit/5fb461aaf9fcc8d2a624af1442f4db97fd7f33c9), [`5b69841`](https://github.com/pyreon/pyreon/commit/5b69841a6ab30963977e276d120c33d66682da23), [`e274fce`](https://github.com/pyreon/pyreon/commit/e274fceeb37d0893c7425463e443185388fce475), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`6472de0`](https://github.com/pyreon/pyreon/commit/6472de00ffdbcff1fd453c125c404b75fc5cc46d), [`0408e47`](https://github.com/pyreon/pyreon/commit/0408e475e63770996eff17bfb6ac318e89c45df4), [`7e0fe1a`](https://github.com/pyreon/pyreon/commit/7e0fe1a4f7cbb68f7647d85bef843de90d04d506), [`c5b2ea2`](https://github.com/pyreon/pyreon/commit/c5b2ea2fe0df3f52b2af21e0d79b1e391ca9fad5), [`6581f07`](https://github.com/pyreon/pyreon/commit/6581f073293a72360fe9391990d08316e0dc5b4b), [`070a0ec`](https://github.com/pyreon/pyreon/commit/070a0ec687ad598cf15963e5615bb1d8c81933a3)]:
  - @pyreon/compiler@0.19.0

## 0.18.0

### Minor Changes

- [#587](https://github.com/pyreon/pyreon/pull/587) [`f35e69b`](https://github.com/pyreon/pyreon/commit/f35e69b2ab53474ecf0ffb792866bc27215b68c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Defer>` now supports inline children — the compiler extracts the subtree into a proper chunk automatically.

  **Before (v1, PR [#585](https://github.com/pyreon/pyreon/issues/585))** — explicit `chunk` prop required:

  ```tsx
  <Defer chunk={() => import('./ConfirmModal')} when={open}>
    {(Modal) => <Modal onClose={() => setOpen(false)} />}
  </Defer>
  ```

  **After (this PR)** — inline children, compiler does the chunking:

  ```tsx
  import { Modal } from './ConfirmModal'

  ;<Defer when={open}>
    <Modal />
  </Defer>
  ```

  The compiler (`@pyreon/compiler`'s new `transformDeferInline`) detects `<Defer>` JSX with no `chunk` prop and a single bare component child, looks up that component's import, rewrites the JSX to use an explicit `chunk={() => import('./path')}` prop, and removes the static import so Rolldown actually emits a separate chunk.

  ## v1 scope (this PR)
  - Single Defer JSX element per file (multiple Defers in one file each get their own transform pass — works fine)
  - Child must be a single self-closing component element with **no props** (`<Modal />` ✓; `<Modal title="hi" />` falls back to the explicit form)
  - Named or default imports only — renamed imports (`{ Modal as M }`) and namespace imports (`* as M`) bail with a warning, user falls back to explicit form
  - The imported binding must NOT be used outside the Defer subtree (Rolldown would static-bundle the module and the dynamic import becomes a no-op; the compiler warns and bails when this is detected)
  - JS-fallback compiler path only — Rust compiler parity is a follow-up

  When the transform bails on any of the above, the user sees a soft warning at compile time. The `<Defer>` element is left unchanged; runtime then errors at chunk-load time because `chunk` is missing, prompting the user to use the explicit form.

  ## What's NOT in this PR
  - Closure capture (passing `count` signals or local state to the inline child) — requires prop-extraction analysis
  - Rust compiler implementation — JS fallback only
  - HMR for the synthetic chunk module — relies on Rolldown's standard dynamic-import HMR
  - TypeScript type-narrowing for the inline form — `<Defer>`'s props still type-check the explicit form; inline form passes through without type-narrowing the chunk relationship

  ## How it composes

  The transform runs in `@pyreon/vite-plugin`'s `transform()` hook BEFORE `transformJSX()`. By the time the JSX→runtime transform sees the source, the inline form has already been rewritten into the explicit chunk-prop form. No special-casing in the runtime, no new VNode shape, no new bundler hook — just AST rewriting before the existing pipeline.

  Verified via 13 unit tests (`@pyreon/compiler/src/tests/defer-inline.test.ts`) covering:

  - Basic rewrites: named/default imports, on="visible" / when={signal} triggers, props preservation
  - Bail-outs: chunk already provided, binding used elsewhere, child not imported, child has props, multiple children, syntax errors
  - Multi-Defer files: two independent Defers in one file get rewritten independently

  1004 `@pyreon/compiler` tests pass (13 new + 991 existing — no regressions).

  Depends on PR [#585](https://github.com/pyreon/pyreon/issues/585) (the runtime `<Defer>` primitive). Won't be useful until that merges.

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

- [#296](https://github.com/pyreon/pyreon/pull/296) [`83aa9ab`](https://github.com/pyreon/pyreon/commit/83aa9abbc52d423dfc9d45a3b0a4e048b161186d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Auto-call signals and computeds in JSX — plain JS syntax for reactivity. `const count = signal(0); <div>{count}</div>` compiles to `<div>{() => count()}</div>`. Scope-aware (shadowed variables not auto-called), cross-module (Vite plugin pre-scans exports), import-type-safe, computed-aware. 527 tests.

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

- feat(vite-plugin): auto-inject signal debug names in dev mode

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

## 0.4.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.3.1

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
  - @pyreon/compiler@0.3.0

## 0.2.1

### Patch Changes

- Release 0.2.1

  - feat(vite-plugin): add `compat` option for zero-change framework migration
  - fix: resolve `workspace:^` dependencies correctly during publish
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

- Updated dependencies []:
  - @pyreon/compiler@0.2.1

## 0.2.0

### Minor Changes

- Release 0.2.0
  - fix(vite-plugin): use `oxc` instead of deprecated `esbuild` option for Vite 8
  - fix(vite-plugin): bump vite peer dependency to `>=8.0.0`

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.2.0

## 0.1.2

### Patch Changes

- Improve compat package types (eliminate unnecessary casts), add lint/typecheck CI for all workspaces, split example apps into individual component files.

- Updated dependencies []:
  - @pyreon/compiler@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.1.1
