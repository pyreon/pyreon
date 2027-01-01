# @pyreon/native-cli

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0

## 0.63.0

### Patch Changes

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

- [#5900](https://github.com/pyreon/pyreon/pull/5900) [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Each type of an app has one name in Swift and Kotlin, whatever the files call it:

  - Two files can each have their own `interface Props` or `type Row`.
  - A type can have the name of a component (`interface Card` beside `function Card`).
  - A type can be imported or passed on under another name: `import type { Item as Row } from './models'`, `export { type Item as Row } from './models'`, enums as well. It can be the default of its file: `export default interface Row { … }`, and `import Entry from './row'` elsewhere.
  - A type can be read through its file: `import type * as models from './models'`, then `models.Row`, also where another file passes `models` on, and `import('./models').Row`.
  - A constant of a `.tsx` file can have the name of a type in the files that import it too: `export const Mode = 'dark'` beside `export type Mode`. The constant is `ModeValue` in native code. A constant of a `.ts` file has no native code, as before: the build stops where one is read, and says to move it.
  - A type can have a name that Swift or Kotlin cannot: `type Mode$ = 'a' | 'b'`, `interface open`, `type val`.

  A type keeps your name where it can. `Mode$` is `Mode_`. A type gets the name of its file at the end where a component, a function or another type has its name (`Props_Card`), or where a file that uses it has its name for something else: `import { Row } from '@pyreon/coolgrid'` beside `import type { Row as Entry } from './models'` makes it `Row_models`. The other name can also come from a file in between (`export type { Row as Entry } from './models'`); where that file has an `export *` of a package too, whose names the build does not know, the type always gets the name of its file. Where the type is declared in a `.tsx` file, the code generated for that file says so in a comment at its top.

  On iOS, state of a module that has a name of the platform or a word of the language (`const open = signal(true)`) has one name in its class and in every read.

  Upgrade: manual — Swift or Kotlin that you write by hand and that uses such a type needs the new name. A plugin for the native compiler has no `items[type].bindings`, `exprs[type].rename` and `decls[type].rename` any more: it reads each constant under its native name.

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [[`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe)]:
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/native-compiler@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761)]:
  - @pyreon/native-compiler@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/native-compiler@0.60.1

## 0.60.0

### Patch Changes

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

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking:** the functions that run `swiftc` and `kotlinc` over emitted code moved from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer carries the Swift and Kotlin stubs they compile against, which makes it about a fifth smaller. `pyreon-native` and Lathe import from the new entry.

  `validateSwift`, which only parsed the source, is removed: use `validateSwiftWithStubs`. `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

  Lathe reports a compile it could not run as not compiled, with the reason, when the installed `@pyreon/native-compiler` has no validators entry.

  Upgrade: codemod `native-compiler-validators` (`pyreon upgrade --write`) moves the static imports. By hand: namespace and dynamic imports, `export * from`, `require()`, and `vi.mock('@pyreon/native-compiler', …)`.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/native-compiler@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`85efcf4`](https://github.com/pyreon/pyreon/commit/85efcf4d0f4e310933c55a7b0ecfa2d4c99a00bb)]:
  - @pyreon/native-compiler@0.59.1

## 0.59.0

### Patch Changes

- [#5250](https://github.com/pyreon/pyreon/pull/5250) [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which used to ship in `@pyreon/hooks`, a package such an app does not install, so the build failed with "cannot find 'PyreonWebView' in scope".

  `@pyreon/primitives` now ships those hosts itself, and each one is compiled only into an app that uses it: `native/swift-webview` and `native/kotlin-webview-host` for `<WebView>` (and the Flow, Code and RichText web views), `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`. The `androidx.webkit` document-start opt-in moved with them. An app that renders only text and layout compiles exactly the same Swift and Kotlin files as before. `@pyreon/primitives` does not depend on `@pyreon/hooks`, so a primitives app does not compile the hooks native code (Bluetooth, location, purchases and the rest) either.

  **Breaking: `@pyreon/hooks` no longer ships these sources.** Migration:

  - An app that wires native sources BY PATH (an Xcode `project.yml` source list or a Gradle `srcDir` list, as the native examples in this repo do) must add the new `@pyreon/primitives` dirs for what it uses: `native/swift-webview` + `native/kotlin-webview-host` + `native/kotlin-webview` for `<WebView>` (and Flow, Code and RichText web views), `native/swift-audio` + `native/kotlin-audio` for `<Audio>`, `native/swift-video` + `native/kotlin-video` for `<Video>`. Drop `@pyreon/hooks/native/kotlin-webview`, which no longer exists. Without this the build fails with "cannot find 'PyreonWebView' in scope" (Swift) or "unresolved reference 'PyreonWebView'" (Kotlin).
  - Upgrade `@pyreon/hooks`, `@pyreon/primitives` and `@pyreon/native-cli` together. The Swift hosts are wired through the new `swiftOptIn`, which an older `pyreon-native` does not read, and an older `@pyreon/primitives` ships no hosts at all.
  - An app built with `pyreon-native wire` (the `create-multiplatform` scaffold) needs no change beyond the upgrade. An app that added `@pyreon/hooks` only to make a WebView, Video or Audio build can remove it.
  - The Swift and Kotlin type names (`PyreonWebView`, `PyreonVideoPlayer`, `PyreonAudioPlayer`, the `com.pyreon.runtime` package) are unchanged; only the package and directory that ship them moved.

  `@pyreon/native-cli`: a package can declare use-gated Swift with `pyreon.native.swiftOptIn` (`{ dir, whenUses, module? }`), the Swift counterpart of `kotlinOptIn`. `pyreon-native wire` and `pyreon-native check --typecheck` include such a dir only when the app source uses one of its `whenUses` names, and `check --typecheck` now resolves co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0)]:
  - @pyreon/native-compiler@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90)]:
  - @pyreon/native-compiler@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07)]:
  - @pyreon/native-compiler@0.57.0

## 0.56.0

### Minor Changes

- [#4989](https://github.com/pyreon/pyreon/pull/4989) [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A string-literal union value now reaches every position typed by the union. A binding annotated with the union (`const m: Mode = 'off'`, `'on' as Mode`, `computed<Mode>(…)`) stays the String it was before, so every existing String use of it compiles and prints as before; where a parameter, prop, struct field, `.set(…)`, signal seed, array element, return or default is typed by the union, a literal is the case and any other String is looked up by its raw value (`Mode(rawValue:)` / `Mode.entries.firstOrNull { it.rawValue == … }`). Before, `show(m)` with `show(m: Mode)` did not compile. A string that is no member of the union (only reachable through a cast) becomes the union's first member natively; the web keeps the string. When that string is known at compile time (a literal, `'tiles' as Mode`, or a module `const` holding one) the build warns at the site, naming the union, the value and the first member. An optional union with a string fallback no longer fails to compile: read as a string, `m ?? 'none'` is the value's string or `'none'`, and in a position typed by the union the fallback is looked up like any other string.

  An enum value (a `signal<Mode>`, a `Mode` parameter or prop, a struct field) read as a string is its original string on both targets: on iOS a text child rendered the case name (`listView` for `'list-view'`), and concatenation, a `string` parameter or prop, `String(x)` and String methods did not compile.

  Upgrade notes (Android unless a bullet names iOS):

  - Every generated enum class changes its declaration line: `enum class Filter { all, active }` is now ``enum class Filter(val rawValue: String) { `all`("all"), `active`("active"); override fun toString(): String = this.rawValue }``. For a union of plain identifiers that line is the only change: same entry names, same JSON and storage format, same uses. The generated `PyreonChartEngine.kt` changes the same way for its four enums.
  - A value that is not an identifier gets a plain entry name and `@SerialName` with the original string (``@SerialName("list-view") `listView`("list-view")``), so generated Kotlin that holds such a union names `@SerialName`, and `pyreon-native build`'s header now imports `kotlinx.serialization.SerialName` (plus `kotlinx.serialization.ExperimentalSerializationApi` and `kotlinx.serialization.json.JsonNames` in a file whose enum carries `@JsonNames`, below). A file compiled without that header needs those imports.
  - Wire format: a value holding `. / : ; < > [ ] \` was written by 0.55 under its mangled entry name (`text_plain`, `v1_0`, `_settings`). It is now written as the original string (`text/plain`), what the web and iOS always wrote. The old name is still READ (`@JsonNames`), so JSON and `useStorage` data stored by an older build decodes. Residual: an older build cannot read data written by this one for such values, and an old name that equals another value of the same union, or another value's old name, is not accepted (it was a duplicate entry before, which did not compile).
  - A value named like a member the enum declares itself (`name`, `ordinal`, `entries`, `rawValue` on Android; `rawValue`, `Type`, `Protocol` on iOS) gets a `_` suffix on its case name (`name_`) and keeps its raw value; such unions did not compile before. Every Kotlin entry is declared backticked, so a soft or modifier keyword (`context`, `open`, `value`, …) is a valid entry.
  - A union with an empty-string value (`'' | 'asc'`) is now an enum on both targets (its case is `empty`); before, the whole union was dropped with a warning and every annotation naming it failed to compile. Two values that mangle to the same name (`'a.b' | 'a_b'`) get distinct names.

### Patch Changes

- [#4938](https://github.com/pyreon/pyreon/pull/4938) [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `target: 'multiplatform'`: component shapes the native modules dropped while still naming them now lower to Swift and Kotlin ([#4923](https://github.com/pyreon/pyreon/issues/4923), [#4924](https://github.com/pyreon/pyreon/issues/4924)).

  - **Nullable components** (`type: ['object', 'null']`, 3.0 `nullable: true`, `anyOf: [{…}, { type: 'null' }]`) are declared natively as their object and referenced as `Name | null` (`Name?`). PMTC declares a struct only for a named object with fields and drops every other alias silently, so every non-struct component a field names (an array, scalar, enum, map or nullable alias) is now expanded where it is used, and an inline object as an array item or map value gets a named declaration of its own.
  - **Maps** (`additionalProperties`) are `record(string(), V)` on the native path too, instead of `object({})`, which PMTC read as an empty nested object and dropped, taking a map-only model's whole struct with it. Only struct models get a native schema binding.
  - `@pyreon/validation`'s native recogniser lowers `z.record(z.string(), V)` and `@pyreon/validate`'s `s.record(V)` / `s.record(s.string(), V)` (V a scalar, with per-value constraints, or an object, either one optionally `.nullable()`) to `[String: V]` / `Map<String, V>` (`V?` for a nullable value, whose `null` `parse()` keeps as the web does) with a `parse()` that checks every value; any other record is reported by field, naming the value it could not read.
  - A property name can no longer inject code into the Swift or Kotlin output. The types the recogniser synthesizes for a nested object, an array item, a map value or a union case are built from identifier-safe segments, unique across the module (`'x-m'` is `Thing_XM_Value`, a second key reducing to the same name gets `_2`, and a name a module binding or another schema already holds is skipped), and at most 96 characters, also after the schema is renamed (a digest replaces the rest, so `kotlinc` can write the class file); lathe caps the native type it declares for an inline object the same way.
  - In the native schema struct, a property is renamed when its key would clash, and every property is still read and written under its key: two keys one target spells alike (`'x-m'` beside `xM` is `xM_2` in Swift; `A` beside `a` is `A_2` in Kotlin, whose getters would clash), and a key that names something the struct itself declares or calls (`Self`, `CodingKeys`, `URL`, `UUID`, `Double`, `Int`, `abs`, `PyreonSchemaError`, … in Swift; `Companion` in Kotlin) takes a trailing `_`. Kotlin's `safeParse` names `kotlin.Result`, so a model named `Result` cannot shadow it.
  - Wherever PMTC rewrites a name into an identifier, a leading digit (`2fa`) is prefixed with `_`, a name with no identifier character (the empty key, `é`) becomes `_empty` / `__empty` instead of `_`, and `Type` and `Protocol` are backticked in Swift (a type member may not take either name).
  - A string-literal union as a map value or a nullable field (`tags: Record<string, Mode>`, `m: Mode | null`): a String written into the map (an object literal, `new Map([[k, v]])`, `new Map(xs.map(…))`) goes through the same raw-value lookup as every other `Mode`-typed position, and a value read back (`tags[k]`) is the optional enum, so it reads as its original string where a String is expected and compares against a literal (`tags[k] === 'list-view'`). Both failed to compile before. Reading any map entry (`r[k]`) where a String is expected now prints `undefined` for a missing key, as the web does, instead of not compiling in Swift.
  - A Kotlin `@Serializable` property whose name PMTC had to rewrite (the empty key, or a key Kotlin cannot quote, such as `posts.edit`, which was `posts_edit`) now carries `@SerialName` with the original key (the generated file's header imports it), so JSON from the server decodes. **Upgrade note:** data a Kotlin app already SAVED with such a struct (local storage, a cache, a file written by kotlinx) holds the rewritten name (`posts_edit`) and no longer decodes, because the property now reads the original key (`posts.edit`). Clear or migrate that stored data. Swift is unaffected (its `CodingKeys` already used the original key).
  - A model whose OWN struct cannot be declared still does not build, because renaming a field would change the type the app reads: two keys one member spells (`x-m` and `xM` in Swift, `a` and `A` in Kotlin), a key `_`, a key `CodingKeys` (Swift), or a key `Companion` (Kotlin, where kotlinx-serialization generates the companion object). The compiler now names the keys in a "does NOT compile" warning instead of leaving an unexplained compile error (or, for `Companion`, one only the real Android build would show).
  - An entry of a schema shape the recogniser cannot read (a spread such as `...base.shape`, or a computed key) is reported by name as dropped, so `lathe --strict-native` fails on it; a spread-only shape used to become an empty struct with no warning. The empty key `''` lowers as a field.
  - A schema whose every field is dropped lowers to an empty struct (a plain `class` in Kotlin) and a warning naming the dropped fields, instead of reproducing `zodSchema(…)` verbatim under a warning that blamed a non-inline argument. An empty `z.object({})` / `s.object({})` lowers the same way, silently, as it accepts any object on the web.
  - `@pyreon/native-compiler`'s Swift typecheck now resolves `@pyreon/native-runtime-swift` by package name (from the compiler, where it is now an optional peer, then from the project), independent of where the bundler puts the code, so `PyreonMap` / `PyreonSet` resolve in an installed project; when the runtime cannot be found it says so by name instead of `cannot find type 'PyreonMap' in scope` (a remembered location is re-checked, so a moved package is found again or named).
  - A free-form JSON value (no schema, a bare `type: object`, `additionalProperties: true`) in a model a native module declares, or in the response, request body or stream event of an operation that reaches native, is reported as a new `native-free-form-json` note naming each field: PMTC has no native type that decodes arbitrary JSON.

- [#4994](https://github.com/pyreon/pyreon/pull/4994) [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native builds now resolve what each file's imports point to across the whole app, through one module index per build that every cross-file pass shares. A project that compiled before still compiles.

  - An imported component receives its `on*` callbacks, spreads, render props and children like a same-file one (Swift arguments in declaration order, its inline prop structs by their own names).
  - An exported `const`, `let` or view helper that another compiled file imports is declared module-visible (Swift `let`, Kotlin `internal val`) and typed in the importer. Every other export stays file-private, so two files exporting a common name (`TITLE`, `styles`, `config`) still build.
  - A store imported from the `.tsx` file that defines it reads that file's singleton, inline or bound, including inside a `bearer(() => …)` token.
  - A type imported from another file is declared once per build. A type from a module the build does not compile (a shared `types.ts`) is declared by the first compiled file that uses that type, so files importing different types of one module each declare their own.
  - Imports through `tsconfig.json` / `jsconfig.json` `paths` and `baseUrl` resolve like relative imports, as TypeScript resolves them (`extends`, and a `references` layout such as Vite's `tsconfig.app.json`).
  - A call of a module function or closure const keeps its call exactly where TypeScript's lexical scope resolves the name to it: a closer signal, computed, const, destructured prop, callback or loop parameter, handler local or `catch` parameter of that name is read instead, and a prop read as `props.fmt` shadows nothing (the function is then called through a file-private alias, since natively the prop is a bare name). A computed named like a helper was emitted as a call of the helper; a Swift `props.fmt + fmt()` did not compile.
  - A `use*` function that does not return JSX is always treated as a hook, never as a component. A hook that no component inlines (in its own file or another compiled file of the build) is named instead of emitted as an uncompilable View.
  - The Android nested-scroller check judges a component imported from another compiled file by the frames it really puts around its children, slots and render props, like a same-file one: a `<For>` passed into an imported wrapper that adds no bound inside a kept `<Scroll>`, a `<For>` row, a conditional or a render-prop callback (the [#4970](https://github.com/pyreon/pyreon/issues/4970) screen with its data component in another file) is named, and one passed into an imported wrapper that caps its height (`maxHeight`) is no longer named. A component from a package or a plugin is judged as before.
  - `pyreon-native check --source=<file or subdirectory>` knows the whole app source tree (`--app-source`, else the package's `src/` or the top-level folder holding the file, such as `app/`) and reports only on what `--source` names.
  - Named instead of emitted as uncompilable code: an import under another name, a namespace import read as `UI.Panel`, a value from a `.ts` module or a file outside the build, an alias that resolves to no file, a hook call that no compiled file declares, and (in `build` and `check`) a name or type that two files declare.
  - `pyreon-native check --typecheck` typechecks the app's whole Swift module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK, falls back to the macOS SDK and says so when the simulator SDK is missing, and reports a compiler timeout as a named result.
  - The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.

- [#4962](https://github.com/pyreon/pyreon/pull/4962) [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load ([#4958](https://github.com/pyreon/pyreon/issues/4958)).

  - Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has; a message from a page the host has replaced (for example from its `pagehide` handler) is dropped.
  - **No existing build changes.** androidx.webkit is a use-gated, degradable opt-in: `pyreon-native wire` adds the `native/kotlin-webview` sources, `androidx.webkit:webkit:1.18.0` and an R8 keep rule (through `pyreon-native.dependencies` and `pyreon-native-rules.pro`) only to an app whose source uses `<WebView>` (an import, a JSX element or a call, not a word in a comment or string), and only when its app module will have the artifact. An app module from create-multiplatform 0.54 or earlier, which does not read `pyreon-native.dependencies`, keeps building exactly as before: `wire` leaves the sources out, exits 0, and prints a warning with the lines that bring the document-start bridge in (`implementation("androidx.webkit:webkit:1.18.0")` in `dependencies { }`, `proguardFile("pyreon-native-rules.pro")` in the release build type; androidx.webkit 1.18 needs compileSdk 33 and minSdk 24, which every create-multiplatform app exceeds). Without them the bridge is defined after the page started and announced with `pyreonready`.
  - `pyreon-native wire` decides whether an opt-in capability is used from the app's code (oxc parse), not from the word appearing anywhere in `src/`. A Gradle artifact the app module declares itself now counts as present.
  - The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script inserted at the start of its `srcdoc` (after the doctype), so the iframe's `srcdoc` attribute is no longer equal to the `html` prop. Under an app Content-Security-Policy without `'unsafe-inline'` that script is blocked like the page's own inline scripts; the bridge then arrives on load and is announced with `pyreonready`.
  - Where it can only appear after the page started, every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
  - `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (the last 256) and send them in order on `pyreonready`, or, for a host from before that event, on the page's DOMContentLoaded / load or the next `emit`. The new `onReady(callback)` runs `callback` right after. `WEB_HOST_READY_EVENT` exports the event name.

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59)]:
  - @pyreon/native-compiler@0.56.0

## 0.55.0

### Minor Changes

- [#4788](https://github.com/pyreon/pyreon/pull/4788) [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android remote images now use Coil 3. A remote `<Image src="http…">` emits `import coil3.compose.AsyncImage` instead of `coil.compose.AsyncImage`, and the `create-multiplatform` Android template depends on `io.coil-kt.coil3:coil-compose:3.6.3` and `io.coil-kt.coil3:coil-network-okhttp:3.6.3` instead of `io.coil-kt:coil-compose:2.7.0`.

  Breaking for existing scaffolded Android apps that render a remote `<Image>`: in `android/app/build.gradle.kts`, replace `implementation("io.coil-kt:coil-compose:2.7.0")` with:

  ```kotlin
  implementation("io.coil-kt.coil3:coil-compose:3.6.3")
  implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
  ```

  The network artifact is required: Coil 3 has no HTTP fetcher by default, so without it an http(s) image renders nothing.

- [#4904](https://github.com/pyreon/pyreon/pull/4904) [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useBackgroundTasks()`: named deferred work from one shared source, run by each platform's own mechanism. `schedule(name, run)` runs a task once as soon as the platform allows, `schedulePeriodic(name, everyMinutes, run)` repeats it (clamped to 15 minutes on every target), `cancel(name)` unschedules, and `isScheduled(name)`, `runs` and `lastRun` are reactive. Scheduling a name again replaces the earlier task.

  - Android: WorkManager (unique one-off and periodic work per name). The task survives the app leaving the foreground; a run whose screen is not mounted is retried. The WorkManager edge is USE-gated: it lives in `native/kotlin-background`, declared under the new `pyreon.native.kotlinOptIn` field, and `pyreon-native wire` wires it, its artifact (`androidx.work:work-runtime`) and its R8 rule (keep the Room database constructor WorkManager opens by reflection) only into an app whose source uses `useBackgroundTasks`. An app that never calls the hook gets no WorkManager, no startup initializer and no keep rule.

  `pyreon-native wire --android-out=<dir>/pyreon-native.srcdirs` now also writes `pyreon-native.dependencies` (Maven artifacts) and `pyreon-native-rules.pro` (R8 rules) beside it, for the opt-in capabilities the app's source (`--app-source`, default `<app>/src`) uses. When the app uses one and its `build.gradle.kts` reads neither file, `wire` exits 2 and names the two blocks to add.

  Upgrade: nothing changes for an app that does not use `useBackgroundTasks`. An existing Android app (scaffolded before this release) that starts using it must add the two blocks a new app has in `android/app/build.gradle.kts`: in `dependencies { }`, read `pyreon-native.dependencies` and call `implementation(it)` for each line; in the release build type, `proguardFile("pyreon-native-rules.pro")` when the file exists. `wire` refuses the build with that instruction until it does.
  - iOS: tasks run in-process (the main queue, a run-loop timer) while the screen is shown and are cancelled when it goes away. BGTaskScheduler is not used, and the compiler says so with a named warning.
  - Web: idle time and an interval while the page is open, with a one-time development warning that the web has no background execution.

  The native compiler's Swift and Kotlin type-gate stubs gain `PyreonBackgroundTasks` and `PyreonPayments.connectStore`, and the Swift reserved-name list is regenerated for the new runtime types.

- [#4883](https://github.com/pyreon/pyreon/pull/4883) [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app type named like a name the Swift runtime spells bare (`Task`, `Error`, `Data`, `URL`, `Color`, `State`, `Group`, `Binding`, `Button`, `User`, `View`, `Text`, `Date`…) no longer breaks the iOS build. An iOS app compiles each dependency's `native/swift` sources into its own target, so such a type shadowed the runtime's name. The Swift emit now spells a user declaration with a reserved name `Name_` (a user `Name_` becomes `Name__`, so the two never collide), renames a type the compiler synthesizes with a reserved name (`interface Video { player: { … } }` no longer emits a `struct VideoPlayer`) (the first line of the emitted file lists each rename, and warnings keep the source spelling). The reserved list is generated from the shipped runtime Swift sources and the Swift stub surface. Kotlin is unchanged: generated code lives in its own package, and `pyreon-native build` now refuses a `--kotlin-package` that names a Pyreon runtime package (`com.pyreon.runtime`, `com.pyreon.router`).

### Patch Changes

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4886](https://github.com/pyreon/pyreon/pull/4886) [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native wire` no longer follows a dependency's `devDependencies` ([#4849](https://github.com/pyreon/pyreon/issues/4849)). Installing a library does not install its devDependencies, so the native source directories wire found through them could not be resolved by a published app (adding a test-only devDependency to one `@pyreon/*` package wired its Swift and Kotlin sources into every app that used the package). The walk now follows the app's own `dependencies`, `devDependencies` and `optionalDependencies`, and from each `@pyreon/*` package only its `dependencies`, `optionalDependencies` and non-optional `peerDependencies`.

  Upgrade: an app that relied on a native source reaching it through a library's devDependency must declare that package itself.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition easing="spring" bounce={…}>`: a physical spring on every target, using the SwiftUI definition. `duration` is the spring's response and `bounce` (0 to 1, default 0) is how far it overshoots.

  - iOS emits `.spring(duration:bounce:)`.
  - Android emits `spring(dampingRatio = 1 - bounce, stiffness = (2π / response)²)`, which is the same spring.
  - The web runs a CSS `linear()` curve sampled from that spring, for as long as the spring takes to settle.

  A dynamic `bounce` is named with a warning and falls back to no overshoot.

  Also fixed: a `<Transition name="scale">` or any slide preset never imported its Compose `scaleIn` / `slideIn…` function, so the Android build failed with "Unresolved reference". The CLI now derives the import from the emit.

- Updated dependencies [[`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/native-compiler@0.55.0

## 0.54.0

### Minor Changes

- [#3953](https://github.com/pyreon/pyreon/pull/3953) [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The CodeMirror and TipTap editors now work in a native app. `<CodeWebView>` and `<RichTextWebView>` previously compiled to Swift and Kotlin with no warning but called a function that does not exist on either platform, so a native build failed. They now lower to a native `<WebView>` hosting the same editor, and the page it loads is built for you.

  - **`@pyreon/code`, `@pyreon/rich-text`:** new `./native-plugin` entry. `<CodeWebView state onChange onError>` and `<RichTextWebView …>` lower to `<WebView src data onMessage>`. `pyreon-native assets` builds `pyreon-code-host.html` / `pyreon-richtext-host.html` from the CodeMirror or TipTap installed in the app (CodeMirror uses whichever `@codemirror/lang-*` grammars are installed; TipTap uses StarterKit). Every other export of each package warns by name, so `createEditor(...)` no longer compiles to nothing in silence.
    - New `onError` prop on both components. A host failure (engine missing, a throwing extension) now reaches the app instead of leaving a blank frame.
    - Without `html` or an engine script the components load the same conventionally named page on every target, so `pyreon-native assets --target=web` serves it on the web.
    - **Breaking, rich-text:** `onChange` now receives the document as TipTap JSON **text** (a string), not an object, and `state.content` accepts that string (or HTML) back. A native handler cannot hold a JSON object, so the string is the one shape identical on every target. Use `JSON.parse(text)` on web if you want the object.
    - The reverse channel uses plain `v:` / `c:` / `e:` prefixes instead of a JSON envelope; a custom `html` host that still posts the old envelope keeps working.
  - **`@pyreon/native-compiler`:** plugins can declare `webHosts` to contribute the pages a lowered `<WebView src>` loads. The builder receives `bundleScript` on its context (bundles a host entry with the app's `esbuild` or `rolldown`; also exported as `bundleWebHostScript` from the main entry) and the plugin API gains `retagHostedWebView`. The bundler is injected rather than imported because loading the app's bundler is a computed dynamic import, which a plugin's scanned dependency graph must not contain.
  - **`@pyreon/native-cli`:** `pyreon-native assets` also builds the web-host pages of every plugin the app source imports (`--app`, `--app-source`, `--no-plugins`). A missing bundler fails the command with the install instruction.
  - **Fix, `@pyreon/native-compiler`:** the parameter of `<WebView onMessage={(m) => …}>` is now a `String`. `m.slice(2)` and similar were emitted verbatim on Swift (`value of type 'String' has no member 'slice'`) with no warning, while Kotlin compiled.

- [#3964](https://github.com/pyreon/pyreon/pull/3964) [`a59a409`](https://github.com/pyreon/pyreon/commit/a59a4090c8108d1b7fa92eaf60aed465d81f0e73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `pyreon-native dev --target=ios|android` command: the on-device edit loop. It watches the shared source, compiles it in memory (warnings and errors in milliseconds), and on a real change runs an incremental `xcodebuild` / `gradle installDebug`, installs on the booted simulator or emulator and relaunches the app. The native build is skipped when the emitted Swift or Kotlin is unchanged, a failed build never ends the session and is retried on the next save, and `--once` runs a single build-install-launch cycle and exits non-zero on failure (for scripts and E2E setup). It is a rebuild loop, not hot reload. Measured on the scaffolded app: about 31 s for the first iOS build, about 3 s for a warm edit-to-relaunch.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New command: `pyreon-native symbolicate <report.json>` turns a `useCrashReporter()` report from a release build back into a readable stack.

  It finds the build's symbols under `--symbols` (default `./symbols`, where release builds now keep them). It matches the report's R8 map id or dSYM UUID, then runs the standard tool: R8 `retrace` for Android (Android SDK command-line tools, any OS) or `atos` for iOS (Xcode, macOS). `--mapping`, `--dsym` and `--retrace` name a file or tool directly. A mapping or dSYM from a different build is refused with exit 2, because retrace and atos would print a plausible but wrong stack for it.

  `build` no longer starts emitted Swift with `#sourceLocation(file: "<App>.tsx", line: 1)`. The emit has no per-line map, so that directive labelled generated line N as `.tsx` line N. Compile errors and symbolicated frames then pointed at unrelated `.tsx` lines. Both targets now start with a `// pyreon-source: <path>` comment, and Swift errors and frames name the generated file at its real line.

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

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An Android build that uses a `slide-*` or `scale-in` `<Transition>` now compiles. The Kotlin emit called `slideInHorizontally`, `scaleIn` and the other enter/exit builders without importing them, so the real Gradle build failed with "Unresolved reference". Every Compose transition builder the emit names is now imported.

- [#4062](https://github.com/pyreon/pyreon/pull/4062) [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Gesture>` primitive and transform props ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Gesture onPan onPinch onRotate>` reports continuous gestures with cumulative values (`dx`/`dy`/`x`/`y`, `scale`/`centerX`/`centerY`, `degrees`) and a `start` / `change` / `end` phase. Pan, pinch and rotate run at the same time, and nothing is reported until the pointer passes the touch slop, so a button inside the region still receives taps. It lowers to pointer events on the web, simultaneous `DragGesture` / `MagnifyGesture` / `RotateGesture` on iOS (`PyreonGesture`), and one `pointerInput` loop on Android (`PyreonGesture`).

  Every primitive now accepts `translateX`, `translateY`, `scale` and `rotate`. Values can be signal reads and update in place: CSS `transform` on the web, `.offset` / `.scaleEffect` / `.rotationEffect` on iOS, `Modifier.offset` / `.scale` / `.rotate` on Android. The order is the same on every target (rotate, then scale, then translate).

  The native compiler now honours a closure parameter's declared type when it widens signals to `Double`, so `x.set(e.dx)` in a gesture handler no longer leaves `x` an `Int`.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0

## 0.53.0

### Minor Changes

- [#3812](https://github.com/pyreon/pyreon/pull/3812) [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `build` and `check` now discover compiler plugins shipped by an app's dependencies (`pyreon.native.plugin` in the package's `package.json`) and load each one lazily, only when the source imports one of its `pyreon.native.modules` (default: the package name). `--no-plugins` disables discovery; explicit `--plugin` is unchanged. New `pyreon-native plugins [--verify]` lists built-in and discovered plugins and the owner of each service hook (and verifies service types against the package's own native sources), and `pyreon-native explain <file.tsx>` prints, per service hook, the owning plugin and the Swift/Kotlin declaration emitted.

- [#3854](https://github.com/pyreon/pyreon/pull/3854) [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native lowering for permissions, storage, url-state, sized-map, kinetic, elements, coolgrid, rx, feature and `useFetch` moves out of the compiler into package-owned plugins, and `@pyreon/hooks` is discovered like every other library: the compiler no longer carries a generated copy of the hooks service table, ships no built-in plugin, and `SERVICES` / `BUILT_IN_SERVICE_OWNER` are removed. A bare `transform()` / `createCompiler()` with no plugins now lowers only the core's own contract; a plugin package that fails to load is a hard error (the CLI's built-in fallback is gone) and `pyreon-native plugins` no longer prints a built-in section. New library-agnostic plugin members: `declCalls` (with `{ computed }` / `{ signal }` verdicts), `tier2Calls`, `persistence`, `rewriteElement`, `DeclEmitter.typing.member`, `ExprEmitter.reduce`, `typing.type(e, infer)`, and the `declarations` item slot. `@pyreon/native-compiler` is an optional peer of each plugin-bearing package.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

### Patch Changes

- [#3850](https://github.com/pyreon/pyreon/pull/3850) [`dc01c10`](https://github.com/pyreon/pyreon/commit/dc01c10835d4287d9a5bbccd596aafffd2506018) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin build now imports `androidx.compose.ui.text.input.KeyboardType` when a `<Field kind="number|email|tel|url|search">` emits `KeyboardOptions(keyboardType = KeyboardType.…)`. The header imported only `ImeAction` from that package, so a real Compose compile failed with `Unresolved reference 'KeyboardType'` (the kotlinc stub gate cannot see a missing import).

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- [#3838](https://github.com/pyreon/pyreon/pull/3838) [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/charts` native plugin moves out of `@pyreon/native-compiler` into `@pyreon/charts` itself (`@pyreon/charts/native-plugin`), and the compiler no longer depends on `@pyreon/charts`. Emitted Swift and Kotlin are byte-identical for every golden entry (394, none updated).

  `@pyreon/native-compiler` gains what a package-owned plugin of that size needs: a published plugin-author entry `@pyreon/native-compiler/plugin-api` (the IR types, the `EmitContext` / `ParseContext` facades, `forEachExpr`, `substituteIdentifier` and the pure spelling helpers — a plugin imports nothing else from the compiler); `CompilerPlugin.scopes` (compile-time colour-scope providers: the core keeps the `<PyreonUI mode>` / `<ColorModeProvider mode>` plumbing, the plugin supplies the scope value and may declare a scope-only element such as `<ChartThemeProvider>`); and `CompilerPlugin.stubs` + `ValidateOptions.augment` on `validateSwiftWithStubs` / `validateSwiftFilesWithStubs` / `validateKotlin` / `validateKotlinFiles` (the chart engine's type-gate stubs now come from the plugin). `pyreon-native plugins` lists the colour-scope providers.

  `@pyreon/charts` ships the plugin (manifest `pyreon.native.plugin`, optional peer on `@pyreon/native-compiler`), so `pyreon-native build|check` loads it when a source file imports the package. Behaviour change: a bare `transform()` / `createCompiler()` call with no discovery no longer lowers `@pyreon/charts` hosts, and `--no-plugins` turns them off — load `@pyreon/charts/native-plugin` yourself in that case. The engine generator moved with the registry it writes (`bun packages/fundamentals/charts/scripts/gen-native-engine.ts`); the generated runtime engine files only change their header comment.

  `@pyreon/native-cli`: plugin discovery now defaults the app to the package containing `--source` (not the working directory), so a monorepo example built from the repo root finds the libraries ITS package declares; and the source entry (`bun …/cli.ts build`, what the repo's example build scripts run) now goes through `mainWithPlugins` like the shipped bin, instead of the plugin-less `main` — which would have compiled every plugin-owned library as if it had no native lowering.

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A package whose native plugin the compiler already carries a built-in copy of (today `@pyreon/hooks`) no longer breaks a native build when its declared plugin file is missing or fails to load: discovery warns and the build uses the compiler's built-in copy. A third-party plugin has no such fallback, so a bad plugin file from it is still an error naming the package and file.

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native plugins` lists the call recognizers (hook, owning plugin, declaration types) and a discovered plugin's `calls`; `pyreon-native explain` attributes each plugin-recognized declaration to its owner and type.

- [#3819](https://github.com/pyreon/pyreon/pull/3819) [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native explain` parses against the compiler's own registries, so a plugin-supplied service or element is lowered and attributed to its owning plugin (element lowerings are listed per file), and `plugins` lists the registered element lowerings with their owners.

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native plugins` lists member-call lowerings and unlowered-module metadata (and a discovered plugin's `memberCalls` / `unlowered`); `pyreon-native explain` attributes each member call on a plugin-owned binding (`chart.dispatch(...)`) to its owner.

- [#3833](https://github.com/pyreon/pyreon/pull/3833) [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The last chart knowledge leaves `parse.ts`: it no longer imports `chart-hosts` or `chart-engine-structs`. Two additive plugin fields replace it. `CompilerPlugin.runtimeTypes` declares the type names a plugin's runtime provides, so a helper typed against one (`(c: TooltipContent) => string`) resolves; two plugins declaring one name is a load-time error naming both. `CompilerPlugin.refineParse` is an IR edit that runs inside parse, before helper return types are inferred, which is why it is not a `transformIR` pass (a post-parse widening of a helper parameter would leave its return inferred over the old type). The charts plugin now owns the formatter-parameter widening and its engine struct names. Emitted Swift and Kotlin are byte-identical (golden corpus, plus a new fixture recorded from the previous parser for the formatter-helper shape). `forEachExpr` moves to `expr-walk.ts` so plugins can use it. `pyreon plugins` lists runtime types and parse refinements. API version stays 1.
- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0

## 0.52.0

### Minor Changes

- [#3777](https://github.com/pyreon/pyreon/pull/3777) [`82e9bb1`](https://github.com/pyreon/pyreon/commit/82e9bb1b04a728647d640086d914229a384e1c75) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an experimental, versioned compiler instance API with ordered shared-IR passes and explicitly registered backends. Keep the existing Swift/Kotlin transform API, reject unknown targets, and detect chart runtime imports from parsed declarations rather than source text.

  Load explicit local ESM plugins through repeatable `pyreon-native build/check --plugin` flags, including watch and editor diagnostics. Programmatic build/check entry points accept the same configured compiler. Unsupported check targets fail with a usage error instead of silently checking both platforms.

  Parse native Flow SVG numeric attributes in linear time, preserving supported decimal/exponent/px spellings and warning on invalid or overflowing values instead of emitting non-finite dimensions.

- [#2930](https://github.com/pyreon/pyreon/pull/2930) [`1abcaef`](https://github.com/pyreon/pyreon/commit/1abcaef257b9f33b266bde3527ba1c34fcd1ba77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): `JSON.stringify(x)` lowers to native serialization

  `JSON.stringify(x)` — the SAFE half of the JSON gap — now lowers to SwiftUI + Compose instead of warning: Swift `String(data: try! JSONEncoder().encode(x), encoding: .utf8) ?? ""`, Kotlin `Json.encodeToString(x)`. Emitted structs are already `Codable` / `@Serializable`, and scalars/arrays conform too, so serialization has a target on both platforms; `try!` is safe because a Codable value never throws on encode. The native-cli adds `import kotlinx.serialization.encodeToString` for the real device build (the kotlinc stub fakes it as a `Json` member, so the validate gate passed without it — the classic stub-masks-a-missing-import case).

  `JSON.parse` still emits a named warning: it throws on malformed input, which needs a native error model (`try`/`throw` lowering) PMTC does not carry yet — a tracked follow-up. Decode typed API responses via `useFetch<T>` instead.

  Verified end-to-end against real swiftc + kotlinc (object and array-of-structs); bisect-verified.

- [#2778](https://github.com/pyreon/pyreon/pull/2778) [`ff73c97`](https://github.com/pyreon/pyreon/commit/ff73c97c74a8d668acc7b6a8ad74aa2484c77c49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native-source resolve-and-scan toolchain — the monorepo Gap-1 fix, and the keystone for per-package native co-location.

  The scaffold hard-coded the native runtime location into the app build (iOS `project.yml` `packages:` and Android Gradle `srcDir` both pointed at a fixed `../node_modules/@pyreon/native-runtime-*` path). npm/yarn HOISTING and pnpm's symlinked store both break that: in a monorepo the runtime is usually installed at the workspace root, not the app's local `node_modules`, so the fixed path dangles and the build cannot find the runtime sources.

  `@pyreon/native-cli` gains a `wire` command and a resolver:

  - `resolveNativeSources(appDir)` walks the app's declared `@pyreon/*` deps and resolves each one's install location by walking `node_modules` upward — the same algorithm Node's resolver uses, so it is hoisting- and pnpm-symlink-safe.
  - Each package declares its native sources via a `pyreon.native` field in `package.json`, or the zero-config default dirs `native/swift/` and `native/kotlin/`. The four base runtime/router packages now declare the field pointing at their existing `Sources/PyreonRuntime` / `Sources/PyreonRouter` / `src/main/kotlin` layout, so they resolve through the SAME convention as a co-located feature package — no name-based special-casing. This is what makes per-package native co-location possible: a feature package can ship `native/{swift,kotlin}/` and it aggregates into the app build with zero config, and a third-party package opts in by declaring the field.
  - `pyreon-native wire [--app=<dir>] [--android-out=<file>] [--json]` emits the resolved build wiring: the Gradle srcDirs list (base runtime/router + every co-located feature `native/kotlin/`, deduped, absolute), the iOS SwiftPM package paths (resolved absolute), and the co-located Swift target sources grouped by module. A DECLARED-but-missing native dir is surfaced as a broken declaration (exit 2).

  Scaffolded Android apps now resolve their Kotlin source roots through this: `scripts/build-android.sh` runs `pyreon-native wire --android-out=android/app/pyreon-native.srcdirs` after the emit (before Gradle configures), and `build.gradle.kts` prefers that resolved list, falling back to the legacy fixed `node_modules` paths for a flat layout. Existing flat apps are unaffected; monorepo apps now build.

  iOS co-location target wiring (compiling co-located feature `native/swift/` into the runtime target) is a follow-up that pairs with relocating the first feature runtime; the base Swift packages already resolve through `wire` today.

- [#2866](https://github.com/pyreon/pyreon/pull/2866) [`cce02b3`](https://github.com/pyreon/pyreon/commit/cce02b3a351cc70939b73756715fd1d165aa3580) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Text truncate>` lowers to iOS + Android; four inert props now say they are

  Three documented props on the canonical primitives reached the native emit and
  produced NOTHING, on either target, with no diagnostic:

  - `<Text truncate>` → a plain `Text`, so a label that should ellipsize wrapped
    instead and reflowed the layout around it.
  - `<Stack justify="between">` → a bare `VStack` / `Column`.
  - `<Inline wrap>` → a plain `HStack` / `Row`.
  - `<Link external>` → an ordinary in-app route push, so a link to an external
    site is matched as an app route instead of opening the browser.
  - `<Button variant="danger">` → the default style, so a destructive button is
    indistinguishable from a confirm button.

  `truncate` now lowers exactly on both — `.lineLimit(1).truncationMode(.tail)`
  on SwiftUI, `maxLines = 1, overflow = TextOverflow.Ellipsis` on Compose (both
  halves are required on each: a line bound alone clips mid-glyph).

  The other four now WARN. `<Link external>` is the sharp one — not a layout
  nicety but a link that silently does the wrong thing. Compose could express `justify` on its own
  (`Arrangement.SpaceBetween`), but SwiftUI's stacks have no equivalent, and
  shipping one platform's half would put the two out of agreement — the failure
  `<Transition name>` already taught us to avoid. The warning names the tag the
  author wrote and points at the escape hatches that do lower.

- [#3093](https://github.com/pyreon/pyreon/pull/3093) [`31f09b3`](https://github.com/pyreon/pyreon/commit/31f09b35659b395a0a0fa8adc33bc39e141910b3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView src="page.html">` can finally be given a file

  Both native runtimes have always resolved a `<WebView src>` as a BUNDLED file —
  `Bundle.main` on iOS, `file:///android_asset/<src>` on Android — and nothing
  could put a file there. The assets pipeline handled images and fonts only, so
  the runtimes advertised a capability the build had no way to feed, and every
  `<WebView>` in shared source had to inline its whole page as a string.

  `assets/webhost/*.{html,js,css}` now materializes to the place each target's
  resolver actually reads. The filename is preserved verbatim on every target,
  because it IS the contract: `src="chart.html"` must find `chart.html`.

  This is the missing route for the three webview-hosted packages (code / flow /
  rich-text), whose host page is produced at BUILD time and so cannot
  appear in lowered source.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onSelectIndex` — selection on the family hosts in the form that crosses to native. Every lowered host (`<SankeyChart>`, `<GraphChart>`, `<TreemapChart>`, `<SunburstChart>`, `<TreeChart>`, `<RiverChart>`, `<GanttChart>`, `<PolarChart>`) takes `onSelectIndex`, which receives the engine's INDEX hit (`SankeyHitIndex` `{ node, link }`, `PolarHitIndex`, or a plain index with -1 for a miss) beside the web-shaped `onSelect`. On the web it fires from the same click; on iOS/Android the compiler lowers it to a tap gesture (`DragGesture(minimumDistance: 0)` / `detectTapGestures`) that hit-tests the same layout the canvas painted — the tap position divided by the display density on Android, where the draw list is laid out in dp. New engine exports `hitTreemapIndex`, `hitSunburstIndex`, `hitTreeIndex`, `hitRiverIndex` (the existing object-returning hits now wrap them); `@pyreon/native-cli` adds the `detectTapGestures` / `LocalDensity` Kotlin imports when the emit uses them.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart navigator>` — the slider dataZoom — lowers natively. The strip is now an engine module (`navigator.ts`: `renderNavigator` over the first series across every row, `navigatorHit` for what a press grabs — band, left or right handle — and `navigatorDrag` for the window a drag produces) that the web host consumes unchanged and that generates into `PyreonChartEngine.swift/.kt`. On iOS and Android the drag rides a dedicated overlay above the strip (a clear SwiftUI layer / a Compose Box with `detectDragGestures`), so it never competes with the plot's pinch and pan, and it writes the same host window the pinch, the presets and the row slice read. The Android build now imports `detectDragGestures` (and `detectTransformGestures` for the pinch) for the real Gradle build — both live outside the star-imported packages and the stub gate could not see them missing.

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

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A literal `<ColorModeProvider mode="light" | "dark">` now pins the platform colour scheme for its subtree on iOS and Android. On iOS it adds SwiftUI's `.environment(\.colorScheme, …)`; on Android it provides a `LocalConfiguration` whose night bit is set. A component's own `useColorMode()` below it, and every system control, now agree with the pinned mode, as on the web; before, they read the device's setting. `'system'` and a reactive mode pin nothing. The Android build imports `android.content.res.Configuration` when the emit needs it.

- [#3003](https://github.com/pyreon/pyreon/pull/3003) [`5f9c82c`](https://github.com/pyreon/pyreon/commit/5f9c82c34ac43870d1f768050174ca46139a898a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useHotkey` now lowers to a real keyboard shortcut on iOS and Android

  The manifest used to say touch platforms have no hardware-shortcut surface.
  That was false — iPads with keyboards, Chromebooks, DeX and keyboard-equipped
  tablets all reach one, and both toolkits expose it. What was missing was the
  lowering.

  ```tsx
  useHotkey('mod+s', () => save())
  ```

  ```swift
  .background(Button("") { save() }.keyboardShortcut(KeyEquivalent("s"), modifiers: [.command])…)
  ```

  ```kotlin
  Box(modifier = Modifier.focusRequester(__hkFocus).focusable().onPreviewKeyEvent { e -> … })
  ```

  The two emits are structurally different because the toolkits are: SwiftUI's
  `.keyboardShortcut` attaches to a CONTROL and fires its action, so the handler
  becomes a hidden zero-size Button's action; Compose delivers key events only to
  a FOCUSED node, so the root is wrapped focusable with a FocusRequester that
  actually requests focus.

  `mod` stays symbolic in the IR and resolves per platform — Command on iOS, Ctrl
  on Android.

  Three shapes are refused BY NAME rather than emitted wrong: a computed shortcut
  (neither toolkit can bake one in), a handler taking the KeyboardEvent (no native
  equivalent — silently ignoring it would run event-dependent logic wrongly), and
  a comma-separated combo list (one binding cannot carry two).

  Every Compose `Key` constant and SwiftUI `KeyEquivalent` in the mapping was
  verified to resolve against the real artifacts, with negative controls: Compose
  spells it `Key.Spacebar` not `Key.Space`, digits are `Key.Zero`…`Key.Nine`, and
  `Key.Home` is the Android home BUTTON — `MoveHome`/`MoveEnd` are the caret pair.

  Native app-runtime coverage: 35/37 → 36/37.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart navigator>` and `<PlotChart brush>` on Android now classify the gesture from the touch-DOWN point. Compose's `detectDragGestures` reports the point where touch slop was crossed, and slop (8dp) is wider than the navigator handle's grab (6dp), so dragging the left handle was read as a band drag and the brush anchored one slop past the press. Both surfaces are emitted as `awaitEachGesture { awaitFirstDown(); drag(id) { … } }`; the CLI adds the matching imports. Inside the drag the movement is read from `positionChange()` BEFORE `consume()` — Compose reports the unconsumed movement, so the other order reads zero on every step and the window never moves.

- [#3585](https://github.com/pyreon/pyreon/pull/3585) [`465b906`](https://github.com/pyreon/pyreon/commit/465b90663d7da27de61ade349d94b79fcce58d42) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native check` no longer backtracks polynomially when parsing a diagnostic's source position. A message containing `[` followed by a long run of spaces took ~13 s to scan; the position parser now takes each bracket group in one linear pass, with the same result for every real compiler/oxc message (CodeQL js/polynomial-redos).

- [#3291](https://github.com/pyreon/pyreon/pull/3291) [`6b54a0c`](https://github.com/pyreon/pyreon/commit/6b54a0c1b326facbe5a6cf65922958305aaaae3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Derive the androidx import for every `detect*Gestures` detector rather than
  enumerating them. The hand-maintained arm covered `detectHorizontalDragGestures`
  and neither `detectTapGestures` nor `detectTransformGestures`, so a chart host
  emitting a tap handler failed the real Android build with `Unresolved reference
  'detectTapGestures'` — invisible to the kotlinc stub gate, which concatenates
  its stubs into one compilation unit where a symbol resolves with or without an
  import.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useStorage` now builds on Android — `rememberSaveable` was missing its import

  The hook lowers to `rememberSaveable { … }`, which lives in
  `androidx.compose.runtime.saveable` — a SUB-package the unconditional
  `androidx.compose.runtime.*` star import cannot reach, since Kotlin star imports
  are single-package. So `useStorage` had never built in a real Android app.

  The kotlinc stub declares `rememberSaveable`, so every validate-loop check
  resolved it, and no gated example used the hook — the device gate was the only
  thing that could catch it, and did:
  `Unresolved reference 'rememberSaveable'`.

- [#2839](https://github.com/pyreon/pyreon/pull/2839) [`f0146a8`](https://github.com/pyreon/pyreon/commit/f0146a8398649999a6ddceab5deea64eda99a18a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `useDebouncedValue` — a debounced field never updated on device

  The call emitted verbatim, so a debounced search field compiled clean and
  never updated.

  The web contract was **measured before this emit was written**, because
  "leading or trailing edge?" is exactly the question two native ports would
  answer the same wrong way and agree with each other. Four properties, all
  now asserted on the web side:

  - the value is available IMMEDIATELY — no first-delay gap
  - updates are TRAILING-edge
  - a burst collapses to the LAST value
  - the timer RESTARTS on each change rather than firing on a fixed cadence

  That last one is what makes the lowering exact rather than approximate:
  `.task(id:)` and `LaunchedEffect(key)` both cancel and restart when their key
  changes, which IS a restarting trailing-edge debounce. No runtime, no stored
  timer handle.

  Two details that took a compile to find:

  - The seed comes from the SOURCE SIGNAL's own initial, not the source
    property. A `@State` initializer runs before `self` exists, so
    `@State var d = query` is "cannot use instance member within property
    initializer" — and a type-default seed would leave the field empty for the
    whole delay on every mount, which the measured immediate-seed contract
    forbids.
  - The element type is inferred at EMIT time, where the component's inference
    context knows the source signal's type. Parse-time inference produced
    `Any`, which breaks every use site.

  The Swift stubs gained the id-keyed `task` overload — without it the stub
  matched the un-keyed one and reported "extra trailing closure", rejecting a
  correct emit. That is the stub-narrower-than-reality trap again.

  Non-literal delays and block-body getters decline by name.

  Note: the `kotlinx.coroutines.delay` stub and its conditional import also
  appear in the `useInterval`/`useTimeout` PR. Either merge order resolves
  trivially — both add the same three lines.

- [#2832](https://github.com/pyreon/pyreon/pull/2832) [`06c618f`](https://github.com/pyreon/pyreon/commit/06c618f4c871f00bdc0258aac87fb8bd0932cd0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `useInterval` and `useTimeout` — a ticking clock did nothing on device

  Both are pure timing over a callback, with no platform capability behind
  them. Neither lowered: they are called at STATEMENT position, and the
  component walker's bare-statement arm DROPPED them. So a ticking clock or a
  delayed action compiled clean and did nothing on device.

  They lower to the idiom that already carries each target's
  auto-cancellation — SwiftUI's `.task`, Compose's `LaunchedEffect(Unit)` —
  which is what reproduces the web hooks' `onUnmount` cleanup with no runtime
  and no stored handle.

  Two details that are load-bearing rather than stylistic:

  - The Swift interval loop consults `Task.isCancelled` instead of `while
    true`. A cancelled sleep returns immediately, so an unguarded loop would
    SPIN rather than stop.
  - The `.task` attaches to the ZStack-wrapped body, not a transparent Group.
    A modifier on a Group is redistributed onto the conditional branches inside
    it, so it would be cancelled and restarted on every state flip — the
    device-found bug the fetch harness already guards against.

  What cannot be baked declines BY NAME: a `null` (paused) delay, a reactive
  getter delay, and a non-inline callback. Silently treating a paused timer as
  a running one would be worse than declining it.

  `delay` is emitted unqualified, because the Kotlin stub file is a single
  default-package unit and cannot declare `package kotlinx.coroutines`. The
  real build gets it from a conditional import in `@pyreon/native-cli`, with
  specs in both directions — without that, the device build would fail on
  `unresolved reference 'delay'` while the stub gate stayed green.

- [#3395](https://github.com/pyreon/pyreon/pull/3395) [`9dc1fd4`](https://github.com/pyreon/pyreon/commit/9dc1fd49eea29ff7bcadb3890b353fbec3a8117e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A scaffolded iOS app can now reach its native Swift runtimes under any install layout. `pyreon-native wire --ios-out=<dir>` stages every co-located `native/swift` source into one directory that the Xcode project lists as a static source group, and the scaffold runs it on each build before the TSX compile. Previously 16 packages shipping Swift — including `PyreonForm`, `PyreonAuth` and `PyreonDatabase` — were wired on Android and unreachable on iOS, so the same shared source built on one platform and failed on the other with `cannot find 'PyreonForm' in scope`. The same command also links the two SwiftPM runtimes to wherever the install actually put them; the previous hardcoded `../node_modules/@pyreon/native-runtime-swift` exists only in a flat install, and under hoisting or pnpm `xcodegen generate` failed the spec outright with `Invalid local package`.

- [#3694](https://github.com/pyreon/pyreon/pull/3694) [`6250032`](https://github.com/pyreon/pyreon/commit/6250032a88299dbf1208904ac7596afa0cd0be83) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rewrote all six READMEs against current source. Every one still described a Phase-0/A4/C1/C2 implementation state and claimed `PRIVATE / EXPERIMENTAL, not published to npm` — false since the native stack was made publishable. No runtime changes.

- [#3454](https://github.com/pyreon/pyreon/pull/3454) [`2a7ece1`](https://github.com/pyreon/pyreon/commit/2a7ece1be0b6de20a1762383ce5885c8733ee6e0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two silent failures in the native toolchain: a syntax error passing `check`, and the LSP dropping any non-ASCII document.

  **A file that does not parse no longer lowers to nothing.** `parseSync` reports
  syntax errors in `ast.errors` and PMTC ignored that array, so an unparseable
  file produced an EMPTY program that every pass below walked without complaint —
  `transform` returned `{ code: '', warnings: [] }`, a _successful_ result. Empty
  output is legitimate for other reasons (a types-only module, a re-export
  barrel), so nothing downstream could tell "there was nothing to emit" from
  "this is not TypeScript", and both tools reported success: `pyreon-native
  check` exited 0 on a file with a syntax error, and `pyreon-native build` wrote
  an empty `.swift`/`.kt` and exited 0, so the failure surfaced later as a
  missing symbol in Xcode or Gradle with nothing pointing back at the file.
  Parse errors now throw as `file:line:col: message` — the form `extractPosition`
  already parses — so `check` records an error finding and exits 2.

  `EmitOptions` gains an optional `filename`, used only in diagnostics; without
  it the message named the compiler's in-memory default (`input.tsx`), a path
  that does not exist.

  **The LSP server no longer drops documents containing non-ASCII characters.**
  Its stdio frame parser accumulated a string and compared `buffer.length` —
  UTF-16 code units — against `Content-Length`, which is a count of BYTES. Any
  multi-byte character made the two disagree, the body slice came up short,
  `JSON.parse` threw into a catch that swallows malformed frames, and the
  document was dropped with no error. In practice diagnostics stopped working
  for any file containing an accent, a curly quote or an emoji. The parser now
  buffers bytes and decodes once a whole body is in hand.

- [#2727](https://github.com/pyreon/pyreon/pull/2727) [`2b5be05`](https://github.com/pyreon/pyreon/commit/2b5be059737e000aa8ccd7d481242816f235075e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `repository` field npm provenance requires. All six packages were
  rejected from the 0.51.0 release with a 422 (`"repository.url" is "",
  expected to match "https://github.com/pyreon/pyreon"`) — `--provenance`
  publishing validates the field against the OIDC attestation, so its absence
  is a publish blocker, not cosmetic metadata.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Gate an example's Gradle srcDirs against what `pyreon-native wire` resolves

  The CLI resolves native co-source by walking an app's dependencies — the
  mechanism a scaffolded consumer app uses. The repo's own examples instead
  hardcode a `srcDir(...)` list, so the two can drift, and **no gate ran `wire` at
  all**: the path consumers depend on shipped unproven.

  Drift in the missing direction fails a real `gradle assembleDebug` with an
  unresolved reference, which no stub, unit test or coverage check can see — that
  happened for real with `PyreonSizedMap` and `PyreonCrdtDoc`, ~50 minutes into CI.

  The new gate found drift in the other direction immediately: seven stale
  `srcDir`s across two examples, for packages those apps no longer import or
  declare. Removed.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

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

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b), [`4cae873`](https://github.com/pyreon/pyreon/commit/4cae873e6e08f785b4d7616611325e14c7421fb1), [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd), [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`e83a9bf`](https://github.com/pyreon/pyreon/commit/e83a9bfd2ce0d1697ee25618ba01d9840a1e6415), [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`fbb41d9`](https://github.com/pyreon/pyreon/commit/fbb41d9c02351d6986cc579034a3290d2b37cc2e), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`6f79b9d`](https://github.com/pyreon/pyreon/commit/6f79b9d8ed021ec4f069009b95e26cb1a647d922), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9f271ae`](https://github.com/pyreon/pyreon/commit/9f271aeb2c28c58a04d443c945d30c8114a355ff), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e669817`](https://github.com/pyreon/pyreon/commit/e6698175ffe21651057be52086b2706177e854d0), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`6c32d06`](https://github.com/pyreon/pyreon/commit/6c32d06f66afbb7fd50613e757c0b7c8dcaff957), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`d4e3a2f`](https://github.com/pyreon/pyreon/commit/d4e3a2ff77159bdfffb386313c4a7854fd07f7dd), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`0295aaa`](https://github.com/pyreon/pyreon/commit/0295aaaac118b3f8716a09b2549179be3110e8a0), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b), [`8e098c3`](https://github.com/pyreon/pyreon/commit/8e098c347a9670b083261cfabf67dc04b251f641), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`37e05d6`](https://github.com/pyreon/pyreon/commit/37e05d686f157a30d4839e4d168270a441e49f1f), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`9a323c2`](https://github.com/pyreon/pyreon/commit/9a323c2a9b5e5cde271b1e69cec84b002a774d39), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`7e489de`](https://github.com/pyreon/pyreon/commit/7e489de122f59b4e4e8db032a61a254ed0e10019), [`74e9151`](https://github.com/pyreon/pyreon/commit/74e9151bd2ee24171e3239f0e187842521c0e582), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`c19fb0d`](https://github.com/pyreon/pyreon/commit/c19fb0d9ca1b5457ecefd9e4d99473214468dfec), [`52b0b60`](https://github.com/pyreon/pyreon/commit/52b0b60e4a7739b8811aeaa75425326e59630ae6), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`59123f2`](https://github.com/pyreon/pyreon/commit/59123f278a88563c81ce781282d650bfe311879f), [`fee8cf9`](https://github.com/pyreon/pyreon/commit/fee8cf96d1f28457a8cad768d304b151f42f9dd0), [`da12179`](https://github.com/pyreon/pyreon/commit/da12179167ebedb7058462e5261a4efc6b2d2435), [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f), [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`26e1837`](https://github.com/pyreon/pyreon/commit/26e1837c562b35887a5b3866fc0251f086f32063), [`5ff6d4a`](https://github.com/pyreon/pyreon/commit/5ff6d4a1ea651d28b262a0b1250faaee71027c3c), [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`faeb942`](https://github.com/pyreon/pyreon/commit/faeb942b9d87b67d0510faf894974cd123b1ce35), [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`1e03f8b`](https://github.com/pyreon/pyreon/commit/1e03f8bb4428acd88166d7d4dd0cc429048c211e), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c), [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`a39f457`](https://github.com/pyreon/pyreon/commit/a39f45733c464f908ddb05108d738b430ea82a84), [`9d6ca3d`](https://github.com/pyreon/pyreon/commit/9d6ca3d705b555a2bb52d6dfd0c5fe231ff69f5c), [`4e8a34d`](https://github.com/pyreon/pyreon/commit/4e8a34d62a644b7449f62ff853853a96812b2170), [`5f9c82c`](https://github.com/pyreon/pyreon/commit/5f9c82c34ac43870d1f768050174ca46139a898a), [`8abff03`](https://github.com/pyreon/pyreon/commit/8abff031996482ce254217d84370b2ec5e0d89a2), [`2eb07b2`](https://github.com/pyreon/pyreon/commit/2eb07b28dc0f64f5c65a809edc4ffcf2befe703f), [`b5bbce2`](https://github.com/pyreon/pyreon/commit/b5bbce23dcda3b05c17ba7a97eb596b97a10c2de), [`b7b499e`](https://github.com/pyreon/pyreon/commit/b7b499e61d65cdaedeea977a2a1d5daf278353ae), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`b976aa0`](https://github.com/pyreon/pyreon/commit/b976aa02bd47feceb8c3fe574edf676dc190ae37), [`a9fe413`](https://github.com/pyreon/pyreon/commit/a9fe41379e385c6b1fdddeedea62891d29108398), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`1275e17`](https://github.com/pyreon/pyreon/commit/1275e1726fed67b467377db956fda44827161589), [`ae94355`](https://github.com/pyreon/pyreon/commit/ae94355b40dc371a558c7d923eee646c20148a62), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`02c2bd9`](https://github.com/pyreon/pyreon/commit/02c2bd9140968826fb1251f818dc5bb919e5ba78), [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732), [`9ef58ed`](https://github.com/pyreon/pyreon/commit/9ef58ed9100edd53ff54a7a2ea277ea51bcfc7cc), [`cce02b3`](https://github.com/pyreon/pyreon/commit/cce02b3a351cc70939b73756715fd1d165aa3580), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`39db4ce`](https://github.com/pyreon/pyreon/commit/39db4ce30422821ac781e72d7cc27f43ac523e17), [`ed6518a`](https://github.com/pyreon/pyreon/commit/ed6518a68ec678e546713abf4e2551a3297a794f), [`dfdb7f4`](https://github.com/pyreon/pyreon/commit/dfdb7f4952d6f61dfe22fadab1e7bc31175d619f), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`dfc7231`](https://github.com/pyreon/pyreon/commit/dfc7231c48b58fb2fcd90f066d847f2c0d4faf36), [`a73f4e1`](https://github.com/pyreon/pyreon/commit/a73f4e1c992d3e5b801fdef4f7c2a69226c5f175), [`1265d08`](https://github.com/pyreon/pyreon/commit/1265d080ca5abec0702682ffc6b8967eb6f41cef), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e1161d6`](https://github.com/pyreon/pyreon/commit/e1161d6ec1446d826c0c46108376a27fe34831aa), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`5228a4f`](https://github.com/pyreon/pyreon/commit/5228a4ffcec534f2aa81197c30fecaa3b3e5632d), [`2d2a0f5`](https://github.com/pyreon/pyreon/commit/2d2a0f5d5df6816c7996012ab1535e05ffd17b4f), [`82e9bb1`](https://github.com/pyreon/pyreon/commit/82e9bb1b04a728647d640086d914229a384e1c75), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`fc67b63`](https://github.com/pyreon/pyreon/commit/fc67b6322a2e15a7dc8ad464370109c1218ef35a), [`f0146a8`](https://github.com/pyreon/pyreon/commit/f0146a8398649999a6ddceab5deea64eda99a18a), [`8b49de2`](https://github.com/pyreon/pyreon/commit/8b49de2f440c9e4be30402a499b91e53bf7705f1), [`cc2467b`](https://github.com/pyreon/pyreon/commit/cc2467bc24af0bab7821e96188ac6d35bc50e5b1), [`6dc4d21`](https://github.com/pyreon/pyreon/commit/6dc4d21d337a53d6da54c8ce0026fc9b98e1d348), [`cb67b5f`](https://github.com/pyreon/pyreon/commit/cb67b5f40aabf2f585d8285784122ec7584dbc1c), [`9b1f957`](https://github.com/pyreon/pyreon/commit/9b1f9570a0f6cefb5844db9db53b1a2da4935f05), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`0f89399`](https://github.com/pyreon/pyreon/commit/0f89399bace3aced249b79a5d1bd8bfde76b19db), [`cbb7c29`](https://github.com/pyreon/pyreon/commit/cbb7c29bcec79e45be426d95c72f2f4f5556a89c), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`d873013`](https://github.com/pyreon/pyreon/commit/d873013b7c3ba8f4e2bc5984b974e684009a287d), [`5a31e4e`](https://github.com/pyreon/pyreon/commit/5a31e4e42c420fbeb5c61ea6455df721c4f7d66b), [`33388e8`](https://github.com/pyreon/pyreon/commit/33388e8ded998f953e864ed863e0bff42de2ac8f), [`06c618f`](https://github.com/pyreon/pyreon/commit/06c618f4c871f00bdc0258aac87fb8bd0932cd0b), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`1abcaef`](https://github.com/pyreon/pyreon/commit/1abcaef257b9f33b266bde3527ba1c34fcd1ba77), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981), [`3d22293`](https://github.com/pyreon/pyreon/commit/3d22293f162c78920fcdc7cd898c19859152ba53), [`83983ab`](https://github.com/pyreon/pyreon/commit/83983ab52f0c44acf902cc70167a5eb860231b47), [`cbb7c29`](https://github.com/pyreon/pyreon/commit/cbb7c29bcec79e45be426d95c72f2f4f5556a89c), [`70f069f`](https://github.com/pyreon/pyreon/commit/70f069f9828deb0f55699d3638bc5087e06a8950), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`ab42b2c`](https://github.com/pyreon/pyreon/commit/ab42b2c82195ad8a875a3a639454a7d836926489), [`6250032`](https://github.com/pyreon/pyreon/commit/6250032a88299dbf1208904ac7596afa0cd0be83), [`2a7ece1`](https://github.com/pyreon/pyreon/commit/2a7ece1be0b6de20a1762383ce5885c8733ee6e0), [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e), [`4be7791`](https://github.com/pyreon/pyreon/commit/4be7791afaf86864ce03a4548c30b295292e7833), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`ce75e18`](https://github.com/pyreon/pyreon/commit/ce75e187df03a33ae92f151dd17c8a8023eeb90a), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732), [`0e79cef`](https://github.com/pyreon/pyreon/commit/0e79cef29253a2d98627403d0873aa2e04b686ff), [`290a386`](https://github.com/pyreon/pyreon/commit/290a38675f6363ac6f8f8d24cab47a70ca081af9), [`ab42b2c`](https://github.com/pyreon/pyreon/commit/ab42b2c82195ad8a875a3a639454a7d836926489), [`2b5be05`](https://github.com/pyreon/pyreon/commit/2b5be059737e000aa8ccd7d481242816f235075e), [`eed8fe9`](https://github.com/pyreon/pyreon/commit/eed8fe99d184bdb0695085e5ec06d17310d4593a), [`27bffa7`](https://github.com/pyreon/pyreon/commit/27bffa76e7d83da12f9c76b4285d88737e8c4640), [`35bd5ae`](https://github.com/pyreon/pyreon/commit/35bd5ae1a62642d0a7c1f51152ff51fcd034afb8), [`f109aea`](https://github.com/pyreon/pyreon/commit/f109aea0486d04500a3d5914ad48563b5c4803bf), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`f26322a`](https://github.com/pyreon/pyreon/commit/f26322ac0220016834d52176c2c5c3d352471601), [`1ac1477`](https://github.com/pyreon/pyreon/commit/1ac1477fdebad50d3ba15acebbf123ed6dda6339), [`1ac1477`](https://github.com/pyreon/pyreon/commit/1ac1477fdebad50d3ba15acebbf123ed6dda6339), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`71c4409`](https://github.com/pyreon/pyreon/commit/71c440942f4befc60b3abd74c503cc6c4b5d80eb), [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732), [`7c69228`](https://github.com/pyreon/pyreon/commit/7c6922838c8c05695b320c62d5758e3379840560), [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c), [`45a04fb`](https://github.com/pyreon/pyreon/commit/45a04fb6e95af5b6d0dad9d3e76d5d756a218f02), [`7ee508e`](https://github.com/pyreon/pyreon/commit/7ee508efc3f5ed559a5ecfd7bbbefd8bb6785fc2), [`2eb6540`](https://github.com/pyreon/pyreon/commit/2eb6540c024529b2b26bd1bd9d97aeda64a48323), [`cce02b3`](https://github.com/pyreon/pyreon/commit/cce02b3a351cc70939b73756715fd1d165aa3580), [`5fc3b9f`](https://github.com/pyreon/pyreon/commit/5fc3b9fda70b8d96a412b08f7e58e6e0df35e8fe), [`8f53bc7`](https://github.com/pyreon/pyreon/commit/8f53bc76c600458ad950b29c6c7929f5f30225e2), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`0dbf4ac`](https://github.com/pyreon/pyreon/commit/0dbf4ac9e16589dca6d6090fb2787992f019f190), [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513), [`a4ad301`](https://github.com/pyreon/pyreon/commit/a4ad3015e4e949466969175d5a2f9533dc2b9b67), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`2d4cbfc`](https://github.com/pyreon/pyreon/commit/2d4cbfc1ad7c2943699765d9682dec6fb4b011f9), [`2d7a108`](https://github.com/pyreon/pyreon/commit/2d7a1089c6afb3d4dbdbbc4a2434e12ade317449), [`5b93f4c`](https://github.com/pyreon/pyreon/commit/5b93f4cb70a6e210325aca3c79678b62383bc773), [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066), [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`14978a9`](https://github.com/pyreon/pyreon/commit/14978a9c423dbd96570ca3a8f31d108ca47e6734), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`1025315`](https://github.com/pyreon/pyreon/commit/1025315701d7eb0a2bea2958252c3a0efda34b29), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`41abe4d`](https://github.com/pyreon/pyreon/commit/41abe4d2eb07b2440ada7ae236fe8c8146888000), [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574), [`67a41a6`](https://github.com/pyreon/pyreon/commit/67a41a62260183c93c1b77de8713650e600ccb0d), [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574), [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`9ae3ff0`](https://github.com/pyreon/pyreon/commit/9ae3ff0d972bb7525671d49c63a1e50a4aaa9a53), [`e87159b`](https://github.com/pyreon/pyreon/commit/e87159b0724e41d7bf41856f7bf877e49bab1379), [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052), [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574), [`fc30001`](https://github.com/pyreon/pyreon/commit/fc3000145376beb855a3caa659fdaa260f0b15b2), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`79bffbc`](https://github.com/pyreon/pyreon/commit/79bffbc7795aba43950760146152105dec2b389c), [`e290d40`](https://github.com/pyreon/pyreon/commit/e290d404b0f571dd2eb0179056811b19933e7842), [`000ab87`](https://github.com/pyreon/pyreon/commit/000ab8774394bcb25b1d9d7d1ea6f57c48aa0a0f), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`9ae3ff0`](https://github.com/pyreon/pyreon/commit/9ae3ff0d972bb7525671d49c63a1e50a4aaa9a53), [`49f9787`](https://github.com/pyreon/pyreon/commit/49f97872fd338519f91b7860643f77e757a224ba), [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574), [`2eb07b2`](https://github.com/pyreon/pyreon/commit/2eb07b28dc0f64f5c65a809edc4ffcf2befe703f), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`d191e35`](https://github.com/pyreon/pyreon/commit/d191e35e4cca3e11bd38cff2ab39ecd3d2cf2651), [`6ff12da`](https://github.com/pyreon/pyreon/commit/6ff12daac8f97c36ddc5c083810718a551a588f5), [`2a05853`](https://github.com/pyreon/pyreon/commit/2a05853c4e1e2e6a6c5b95b4fdbc7fbf8bf5c9f8), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`af19db0`](https://github.com/pyreon/pyreon/commit/af19db0cdb402d1b95f7b3c04c44fd465f107b80), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`8ffcd44`](https://github.com/pyreon/pyreon/commit/8ffcd4407b4ec02c33d011e2be7d1a3710a91155), [`20110e3`](https://github.com/pyreon/pyreon/commit/20110e389a3816098272d125be1ac8544fe65044), [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337), [`b5bbce2`](https://github.com/pyreon/pyreon/commit/b5bbce23dcda3b05c17ba7a97eb596b97a10c2de), [`88fe476`](https://github.com/pyreon/pyreon/commit/88fe47672df01382e43a11df50adf579fac16a1a), [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240), [`da12179`](https://github.com/pyreon/pyreon/commit/da12179167ebedb7058462e5261a4efc6b2d2435), [`44e0a17`](https://github.com/pyreon/pyreon/commit/44e0a17cc2d11e5ec19c5f34a64fd6a5452facc2), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`8ab41a7`](https://github.com/pyreon/pyreon/commit/8ab41a79dda725f7ab4b68b3bd65e91893e4864a), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`62417b9`](https://github.com/pyreon/pyreon/commit/62417b9cf49986e0d35f071a8ce562896eda6706), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`e506bcf`](https://github.com/pyreon/pyreon/commit/e506bcf796a930094e5f5665b72e7efa4967a62c), [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240), [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd), [`080752b`](https://github.com/pyreon/pyreon/commit/080752b16be8a67bd0ed51eb25bbe8b3dd134f80), [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`69b6ad5`](https://github.com/pyreon/pyreon/commit/69b6ad5b50760aff91ad9917bdbe00f6aee02a35), [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2), [`687d0eb`](https://github.com/pyreon/pyreon/commit/687d0eb483619c77411ea2385ea1dd702ae6ffce), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d)]:
  - @pyreon/native-compiler@0.52.0

## 0.51.0

### Patch Changes

- Make the native stack publishable — it was `private: true` while `pyreon new --native` shipped and advertised it. (6378982)

  A scaffolded multiplatform app declares five `@pyreon/native-*` packages and
  resolves the Swift/Kotlin runtimes **out of `node_modules`** — XcodeGen consumes
  `../node_modules/@pyreon/native-runtime-swift` as a local SPM package, Gradle
  adds `../../node_modules/@pyreon/native-runtime-kotlin/src/main/kotlin` as a
  source set. So npm is not an incidental channel, it is the required one. With
  every package private, `npm install` could never fetch them: the paths did not
  exist and the native build could not run. That is why multiplatform was
  unusable outside a workspace checkout, regardless of compiler capability.

  Two of the six needed real work, not just a manifest flag:

  **`@pyreon/native-cli` shipped a `.ts` bin.** `bin` pointed at `./src/cli.ts`,
  and the scaffolded builds invoke it as `npx pyreon-native build …` — i.e. under
  **node**. Measured: node cannot execute it even on v26's type-stripping path,
  because the source uses extensionless relative imports (`./build`) that bun
  accepts and node's ESM resolver rejects. Now builds to `lib/` and ships a
  hand-written `bin/pyreon-native.js` that calls `main()` **explicitly** rather
  than relying on `cli.ts`'s `import.meta.main` guard — that guard is Bun-only
  (undefined on Node < 24.2) _and_ is dropped by the bundler, the exact
  combination that shipped `pyreon-lint` as a silent no-op in every published
  version.

  **`@pyreon/native-compiler` had no build at all** — its exports pointed straight
  at `src/index.ts`, so publishing would have shipped raw TypeScript to a
  consumer resolving `import`. Now builds to `lib/` with proper types.

  The four runtime/router packages ship SOURCE by design (Swift files for SPM,
  Kotlin for Gradle) and needed only `publishConfig.access` + `sideEffects`;
  tarball contents verified (Package.swift + Sources; 65 `.kt` files).

  Also fixes `--help`, which exited **1** and printed to **stderr**. For a
  published CLI that breaks any script or CI step checking exit codes, and hides
  usage from a plain `| grep`. Now exit 0 on stdout; error paths unchanged.

  Verified end to end: the built bin runs under **both node and bun**, produces
  byte-identical Swift and Kotlin for both targets, and `check-bin-liveness` now
  covers it — the gate caught the new bin as uncovered and failed closed, which is
  what it exists to do. `publish.ts --dry-run` completes with all six included.

  Nothing is published by this change; it only makes publishing possible.

- `<Transition>` gains configurable `duration` (ms, static literal) + `easing` (9154c8a)
  (`linear | ease-in | ease-out | ease-in-out`) on both native targets:
  `.animation(.linear(duration: 2.5), value:)` on SwiftUI,
  `AnimatedVisibility(enter/exit = fadeIn/fadeOut(tween(ms, easing)))` on
  Compose, with the CSS easings mapped to the canonical curves. Absent props
  emit byte-identically to the previous default shape (spec-locked); a
  non-literal duration warns + falls back. The CLI's conditional-import table
  learns the animation sub-package symbols (fadeIn/fadeOut/tween/easings) —
  the stub-masked-symbol class, caught by the real gradle build.
- Updated dependencies:
  - @pyreon/native-compiler@0.51.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`7c47672`](https://github.com/pyreon/pyreon/commit/7c47672dd27274ba39fcca2d8d54740db6376f66)]:
  - @pyreon/native-compiler@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`099f574`](https://github.com/pyreon/pyreon/commit/099f5746a8069326e9dccf5c46c405afa2220e46)]:
  - @pyreon/native-compiler@0.1.0

## 0.1.0

### Minor Changes

- [#1268](https://github.com/pyreon/pyreon/pull/1268) [`33642a8`](https://github.com/pyreon/pyreon/commit/33642a8ed8ffbbfaed1509fdbf4e4cd6cc1d8253) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Emit import preamble in build output — the `pyreon-native build`
  command now prepends a per-target import block to each emitted file
  (`import SwiftUI` / `import PyreonRuntime` / `import PyreonRouter` on
  Swift; the full Compose + Pyreon-runtime wildcard set on Kotlin).

  Pre-fix every emitted file failed to compile standalone — the user
  had to wrap each output in a hand-written file that supplied the
  missing imports. Generated code now compiles directly against the
  real SwiftUI / Compose toolchain.

  Unused imports are harmless on both targets.

### Patch Changes

- Updated dependencies []:
  - @pyreon/native-compiler@0.0.0
