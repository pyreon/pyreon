# @pyreon/native-compiler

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

- Updated dependencies []:
  - @pyreon/compiler@0.64.0
  - @pyreon/native-runtime-swift@0.64.0

## 0.63.0

### Minor Changes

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

### Patch Changes

- [#5891](https://github.com/pyreon/pyreon/pull/5891) [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Long names in a chart no longer lie over each other, and no longer push the bars out of it, on the web, iOS and Android.

  - Two long names beside each other slant (or are left out, with `xLabels="thin"`), also when the other names are short. They were drawn over one another.
  - Names beside a `horizontal` chart take 40 percent of its width at most, and slanted names 40 percent of the height. A longer name ends in `...`. The tooltip and the table for screen readers keep the whole name.
  - Names that begin the same are cut before the word that differs too: `Production...7`, `https:...104/reviews...`. Where two different names would still look the same, they take up to 60 percent of the chart. Past that the bars win.
  - Names of a boxplot and of `candlestickToSvg` slant as in every other chart.
  - The same holds for the rows and columns of a heatmap.
  - Task names of a Gantt chart end before the bars; they ran over them. A row of `layoutGantt` holds the drawn text in `shortLabel`; `label` is still the whole name.
  - A name is cut between two characters: an accent stays with its letter, also in Hindi or Thai, and an emoji stays whole. This holds for the labels of a pie too, which were cut through an emoji.

  Upgrade: nothing to change in your code. If you compare images of charts, take new ones of charts with long names.

- [#5876](https://github.com/pyreon/pyreon/pull/5876) [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that starts its state with a prop and also takes a function (`function Field(props: { value: string; onSave: () => void }) { const text = signal(props.value) … }`) builds for iOS.

- [#5876](https://github.com/pyreon/pyreon/pull/5876) [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component on one line that calls a hook of the app (`export function Next() { const n = useNext(1); return <Text>{n}</Text> }`) builds for iOS and Android.

- [#5876](https://github.com/pyreon/pyreon/pull/5876) [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component that `attrs()` or `rocketstyle()` builds can have the name of the element that it stands for: `const Stack = attrs({ name: 'Stack', component: Element })` compiles for iOS and Android. An `<Element>`, `<Container>` or `<Row>` beside such a component is the package's own element.

  A component that is built on itself stops the build with its name, the file and the line. An error about an element names its line and column.

  Upgrade: manual — for authors of plugins of the native compiler. What a plugin builds, with `retag` or through `ctx.emit`, is the built-in element, and `retag` has to return one (`<Stack>`). A `retag` to an element that a plugin claims stops the build: use `emit` and hand that element to `ctx.emit`.

- [#5865](https://github.com/pyreon/pyreon/pull/5865) [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS, a list of string-union values reads as its words in a text, as on the web and on Android.

  ```tsx
  type Mode = 'list-view' | 'grid'
  const modes = signal<Mode[]>(['list-view'])

  <Text>{`modes: ${modes()}`}</Text> // iOS did not compile; with `(Mode | undefined)[]` it showed `listView`
  ```

  Upgrade: none

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`39e59dd`](https://github.com/pyreon/pyreon/commit/39e59dd0715e2526f2265a2bb0593a1fe945c65f)]:
  - @pyreon/compiler@0.63.0
  - @pyreon/native-runtime-swift@0.63.0

## 0.62.0

### Minor Changes

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

### Patch Changes

- [#5747](https://github.com/pyreon/pyreon/pull/5747) [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<GraphChart>` with the force layout spreads over its chart, on the web, iOS and Android. Its nodes were bunched in the middle, on 2 to 10 % of a large chart; now they take about half of it or more, in a small chart as in a large one, and keep off the edge.

  - Nodes push each other away more strongly by default. A `repulsion` that you pass has the same meaning as before.
  - `gravity` no longer depends on the size of the chart in pixels: one value gives the same picture in a chart of 300 px and of 1200 px.

  Upgrade: manual — only for a `<GraphChart>` whose `graph` has a `repulsion` or a `gravity`. If they are there to spread the nodes, remove them. To keep a picture that you tuned with `repulsion`, multiply `gravity` (`0.05` when you pass none) by the side of the chart in px and divide by 3000: in a chart of 600 px, `0.5` becomes `0.1`, and none becomes `0.01`.

- [#5773](https://github.com/pyreon/pyreon/pull/5773) [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The names in a chart are no longer cut at its edge or drawn on top of each other, on the web, iOS and Android.

  - Graph: with `showLabels: true` the name of a node stands on its right, and on its left where the right side has no room for it.
  - Map: the names of points (`overlayOptions={{ showLabels: true }}`) do the same.
  - Heatmap: column names that are wider than their columns slant by 45 degrees, and names that still have too little room are left out, as on the axis of a `<Chart>`.
  - Slanted names, in every chart with an axis of names and in a heatmap: a name near the left edge keeps its beginning. The plot begins further to the right when a name needs that room, by half of its width at most. Charts in which no name was cut do not move.

  Upgrade: nothing to change in your code. If you compare images of charts, take new ones of heatmaps, of charts with slanted names, and of graphs and maps with names.

- [#5738](https://github.com/pyreon/pyreon/pull/5738) [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android `t()` fills a text as on the web:

  - All placeholders in one pass, so a value that contains `{{name}}` itself stays as it is.
  - Spaces inside the braces are allowed: `{{ name }}`.
  - `null` reads `null`. A placeholder without a value stays, also when the value is `undefined`.
  - A list, an object or a `Date` as a value is written as JSON, and a value of a string union as its string.

  An optional value, a string union or an object in `t(key, { … })` now also builds for iOS.

  Upgrade: a value that can be both `null` and `undefined` is a compile error in a native build that names it, because a Swift or Kotlin value has one `nil`. Give it one of the two, for example `nick ?? null`.

- [#5733](https://github.com/pyreon/pyreon/pull/5733) [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a default for a value that is always there is left out, so Xcode and Gradle no longer warn about it. `props.data.items ?? []`, `props.data?.items ?? []`, `count() ?? 0` and `row.name ?? 'x'` are written as the value alone when their type is not optional. A union of words with such a default, `props.mode ?? 'grid'`, compiles on iOS now. Whatever can be absent keeps its default.

- [#5726](https://github.com/pyreon/pyreon/pull/5726) [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `client.clear()` works on iOS and Android. It empties the native query cache and every query on screen, `useInfiniteQuery` included, and sends no request; an answer that is still on its way is dropped.

  ```tsx
  const client = useQueryClient()

  <Button onPress={() => { client.clear(); posts.refetch() }}>Load everything again</Button>
  ```

  As on the web, a query that was on screen is out of reach for `invalidateQueries` until it asks again: with its own `refetch()`, with a new key, or when its screen opens again. For `useInfiniteQuery` that is `fetchNextPage()`, which starts at the first page. One thing differs: natively the data and the error leave the screen at once.

  Before, the native build reported `clear()` as not supported.

  `fetchNextPage()` of a `useInfiniteQuery` that has no page yet loads the first one on iOS and Android, as on the web. Until now it did nothing, for example after the first page had failed.

  Upgrade: none

- Updated dependencies [[`2e767af`](https://github.com/pyreon/pyreon/commit/2e767af81f48a8d26c0315c6ff0c08d7220d410b), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`3e29d5c`](https://github.com/pyreon/pyreon/commit/3e29d5cc4a480a164c37631b976bc6de4d151487), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`4851295`](https://github.com/pyreon/pyreon/commit/485129550602116c0503a8e76ab6a0ed4cb7b34b), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/native-runtime-swift@0.62.0
  - @pyreon/compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.61.1

## 0.61.0

### Minor Changes

- [#5674](https://github.com/pyreon/pyreon/pull/5674) [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android an `effect()` runs again when something changes that it reads while it runs itself, the same rule as on the web.

  Some effects run where they did not before: when the value is read inside a function the effect calls (`effect(() => save())`), an action of a store, a method of a model, a function of another file, or a method call on a prop (`props.items.map(…)`).

  Some effects run less often: a value that is only read later, in `setTimeout`, `setInterval`, `queueMicrotask`, `.then(…)`, an event listener, after an `await` or in a function that is only defined there, does not start the effect again.

  An effect that writes what it reads settles before the view is drawn again. One that never settles is stopped after 64 rounds, as on the web, and the message names the component, the file and the line. An effect that uses the answer of a function it got as a prop (`props.get()`) gives a warning, because the compiler can't see what that function reads.

  `batch(() => count.set(0))` with a single write builds on Android.

  Upgrade: manual — if an effect relied on running again after a change it only reads later, read that value in the effect itself: `const now = count(); setTimeout(() => send(now), 100)`.

### Patch Changes

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5697](https://github.com/pyreon/pyreon/pull/5697) [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: a prop or state can be a JSX tag. `function Box({ as: Tag = 'div', ...rest }) { return <Tag {...rest} /> }` stopped with `ReferenceError: Tag is not defined`; it now renders the element or component that `as` names, and another one when `as` changes. The same holds for a member (`<ui.Row>` of a prop `ui`), a state (`let View = state.raw(Home)`, `<View />`) and a `derived`. Only the code chooses the tag, never a spread. For Swift and Kotlin, where a tag cannot be chosen at runtime, the compiler says so.

  `<Dynamic component={views[tab().kind]}>` keeps what is on the page when `tab` changes and `component` is still the same: an input in it keeps its focus and its text. It was built anew each time.

  Upgrade: none

- [#5622](https://github.com/pyreon/pyreon/pull/5622) [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode: `effect` and `derived` can read a destructured prop under a condition. `function Panel({ open, title }) { effect(() => { if (open) log(title) }) }` stopped with `ReferenceError: title is not defined`; it now runs, and runs again when `title` changes, like it does for state. The same holds for `derived(open ? title : 'closed')`, a read after an early return or an `await`, and renamed, nested and defaulted props. A read that fails while its condition does not hold (`{ user, name = user.name }`, `if (user) log(name)`) no longer stops the effect. An object in a prop is followed as a whole there: after an `await`, or behind a condition that did not hold in the last run, read `cart.count` before it if the effect should follow that key.

  For iOS and Android, an effect with a read under a condition no longer gets a stray `""` line and a warning about `void`.

- Updated dependencies [[`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`83359b1`](https://github.com/pyreon/pyreon/commit/83359b1cd27fe256e8e32660a30dc30bc334c4c2), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`9e73374`](https://github.com/pyreon/pyreon/commit/9e73374bbde4645194007009c221a50e42c499f7), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`3c74a82`](https://github.com/pyreon/pyreon/commit/3c74a82cbc13501805a61e692abda6b07241e9df), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`e9bb95b`](https://github.com/pyreon/pyreon/commit/e9bb95baae6825d923475d65e8f019e81a7eba33)]:
  - @pyreon/compiler@0.61.0
  - @pyreon/native-runtime-swift@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/compiler@0.60.1

## 0.60.0

### Minor Changes

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An endpoint imported from another file whose `createHttp` client has `use: [bearer(() => store.token())]` lowers on iOS and Android ([#5162](https://github.com/pyreon/pyreon/issues/5162)). The importing file used to decline every request of that client with a warning, yet its view still read the dropped query (swiftc "cannot find 'list' in scope") and the mutation's handler became empty, while `check` exited 0. The bearer token is now rebuilt where the request is sent, reading the same store. These shapes work:

  - `useSession().store.token()` from a `defineStore` in a third file;
  - the store imported under an alias in the client's file;
  - a screen that also imports the store itself;
  - a client re-exported through a barrel;
  - several `use` entries.

  A `use` entry that still cannot lower in the importing file is named with its reason ([#5283](https://github.com/pyreon/pyreon/issues/5283)): a custom middleware function, a token that reads a binding of the client's file, a store name the importer shadows or imports under an alias.

  **Breaking: `pyreon-native check` now fails (exit non-zero) where it used to warn and exit 0, on emits that could not build.** Each of these is a compile error naming the read, the declaration and every reason, raised only when the native build for that platform reaches it:

  - a declaration that does not lower (any plugin, same file or imported) and that the component still reads;
  - a `mutate`, `upload` or endpoint call that cannot build its request (it used to become a handler that did nothing natively);
  - an app import native code cannot reach (an aliased import, a module the build does not compile, one not found) that the file still reads;
  - a plain (non-`use*`) function that calls a hook such as `useQuery`, or a function a plugin lowers only as a declaration (`rx.filter(…)`), when the emitted code calls it, in its own file or in one that imports it.

  Code the native build does not emit is not refused: a read inside `<Web>`, inside the other platform's escape hatch (`<NativeAndroid>` refuses only the Android compile, `<NativeIOS>` only the iOS one), or in a helper or module closure nothing emitted calls. Such a helper or closure is left out of that platform's build, with a warning. A declined declaration that nothing reads stays a warning. The match is by scope: a closure parameter of the same name is another binding.

  Migration: for each error, either make the construct lower, or stop reading it in the native build. To make it lower, follow the reason listed under the error: use a middleware entry or a URL that lowers, import the declaration under its declared name, or rename a helper that calls a hook to `use*`. To stop reading it, move that read into `<Web>` (or the other platform's escape hatch), or move the component out of the files the native build compiles.

  Plugins can refuse a compile the same way through the new `ParseContext.fail` / `ModuleParseContext.fail`.

  Swift no longer emits a `??` on a non-optional left side after a narrowing. With a required `items`, `data !== undefined && !(data?.items ?? []).some(…)` lowered to `data.map { data in !((data.items ?? []))… }`, which swiftc warns about ("left side of nil coalescing operator '??' has non-optional type"). The dead fallback is now dropped when every link of the chain is declared non-optional, and kept when any link is optional. The same fix removes the warning from the ternary and `guard` forms. Values are unchanged.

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

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking:** the functions that run `swiftc` and `kotlinc` over emitted code moved from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer carries the Swift and Kotlin stubs they compile against, which makes it about a fifth smaller. `pyreon-native` and Lathe import from the new entry.

  `validateSwift`, which only parsed the source, is removed: use `validateSwiftWithStubs`. `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

  Lathe reports a compile it could not run as not compiled, with the reason, when the installed `@pyreon/native-compiler` has no validators entry.

  Upgrade: codemod `native-compiler-validators` (`pyreon upgrade --write`) moves the static imports. By hand: namespace and dynamic imports, `export * from`, `require()`, and `vi.mock('@pyreon/native-compiler', …)`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Atlas loads a component from a folder with a space or an accented letter in its name, and from a page file like `[id].tsx`. The native compiler keeps its check results in `node_modules/.cache` in such a folder too. A path with `#` or `?` in it does not work, because Vite reads those characters as part of a URL.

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

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: names and unions that did not build now lower.

  - `type Locale = (typeof LOCALES)[number]` over an `as const` string list is the same native enum as the written-out union ([#5017](https://github.com/pyreon/pyreon/issues/5017)), also with `as const satisfies …`, `Object.freeze([…] as const)`, in a wider union, and across files. An alias of a plain type (`type Ids = string[]`) is read as its body; Swift was given the bare alias name, which nothing declares.
  - A value written into a map or array of union values by index (`r['a'] = 'list-view'`), a conditional value included, a key of a record keyed by a union (`{ a: 1, 'b-x': 2 }`, `counts['b-x']`), and `new Map<K, V>(xs.map(…))` with a case literal are written against the enum ([#5022](https://github.com/pyreon/pyreon/issues/5022)). On Kotlin, a text child `{m ?? 'none'}` over an optional enum renders the raw value instead of spelling a case that does not exist.
  - `{ ...counts, b: 2 }` and `{ ...defaults, ...own }` over records build a new map in source order; a spread that has no such lowering is named. An object literal passed to a record parameter or prop is a map, and `signal<Record<string, number>>({})` starts as an empty one without a warning.
  - A component imported under another name (`import { Video as Clip } from '@pyreon/primitives'`) lowers as the exported component, from `@pyreon/core` too (`import { Show as When }`) and next to an import under its own name ([#5268](https://github.com/pyreon/pyreon/issues/5268)).
  - A type name that is not an identifier (`Book$`) is spelled the same at every use as at its declaration, on both targets; two names that spell the same on Swift are named ([#5269](https://github.com/pyreon/pyreon/issues/5269)).
  - Effect dependencies see reads inside template literals, `await`, `JSON.parse` / `JSON.stringify` and `new Map` / `new Set` arguments, and an expression kind the walker does not know fails loudly ([#5233](https://github.com/pyreon/pyreon/issues/5233)).
  - `check --typecheck` names a runtime helper it cannot link (the runtime is missing, or older than the compiler) instead of failing with `cannot find 'pyreonAdd' in scope`.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An early `return` in a callback ends that callback and nothing else on iOS and Android, as it does on web. A value it returns (`if (!ok) return error.set('…')`) is allowed when nobody reads it, and kept when somebody does: a component gets the result of its own callback prop unless the prop's type says `void`. This holds for press handlers, `onMount`, `effect`, `forEach`, `setTimeout`, `setInterval`, `useInterval`, `useTimeout`, `useDebouncedCallback`, `useThrottledCallback`, `useHotkey`, `useKeyboard`, `onSubmit`, `onReorder`, the callbacks of `useDroppable`, `onEvent` of a stream and the callbacks of a mutation. A `useUpdateEffect` callback may leave with a bare `return`.

  A cleanup that `onMount` or `effect` returns works however it is written: a closure, a function by its name, a prop (`props.stop!`), an element of a list, one of two values, a value behind a condition (`ready() && stop`), the call of a function that gives one (`onMount(() => subscribe(…))`), an action of a store or a model, a computed, a call inside `untrack`, a subscription (`flow.onConnect(…)`). It runs only when the callback returned it. When the compiler cannot see whether a returned call gives a cleanup, it says so.

  A parameter that is changed (`x = x + 1`) is named: a native parameter is a constant, so the build failed without a word from the compiler.

  An interval on iOS goes on with its next tick after an early `return`.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `Map` / `Set` locals and annotations build and are judged by the ownership check.

  - A `Map<K, V>` / `Set<T>` (or `ReadonlyMap` / `ReadonlySet`) type annotation lowers to `PyreonMap` / `PyreonSet` on Swift and `MutableMap` / `MutableSet` on Kotlin in every position (a file-scope binding, a parameter, a field, a return type), where it was emitted as written and failed to build ([#5169](https://github.com/pyreon/pyreon/issues/5169)). A file-scope `Map` / `Set` is a Swift `var`, so `set` / `add` on it builds.
  - The ownership check now knows a local holds a `Map` / `Set` from a helper with no return type, a ternary, a field of a typed parameter and a destructured field ([#5172](https://github.com/pyreon/pyreon/issues/5172)). Only a write the check PROVES reaches the only copy makes the local a Swift `var` ([#5340](https://github.com/pyreon/pyreon/issues/5340)): a collection created in the function, a ternary of such values, or a call of a file function that returns a new `Map` / `Set` on every path. A module `Map` / `Set` written itself is proven while the file never hands it on as a value. Every other `Map` / `Set` write is a compile error that names it, instead of a build that changes a copy on iOS. That covers a parameter, a module binding held by a local, a helper that returns a parameter or a module binding, a field, an element, a ternary that may pick a shared value, and a collection handed on earlier. Reference semantics are [#5305](https://github.com/pyreon/pyreon/issues/5305). A `Map` / `Set` written through a field of a fresh literal local makes that local a Swift `var`. An optional `Map` / `Set` receiver lowers `?.size`, `?.has(k)` and `?.get(k)` to optional reads (they did not build on Swift). A callback that takes the collection itself as an argument is named.
  - The collection a `forEach` callback is handed (`m.forEach((v, k, all) => all.set(…))`) is the receiver itself, so its write is named; a parameter shadows the file's array or collection of the same name ([#5178](https://github.com/pyreon/pyreon/issues/5178)).
  - An object literal in an optional position (`f({ items: [1] })` where `f(o: O | undefined)`) is built as that type, not as another interface with the same fields ([#5198](https://github.com/pyreon/pyreon/issues/5198)).

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugin API: `ctx.component().reads(body, params)` gives the component values an expression reads besides its own parameters (props, body-level declarations), by the name the author wrote and each with its owner, by scope. A declaration emitter sets `snapshot: true` when Compose reads its binding as a plain value (`useParams()`, `useColorScheme()`), so that a lowering knows it cannot follow it. A lowering that moves a callback out of the component's body uses it to refuse one that would no longer see the component's current values.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A loop over a list of functions calls them in an iOS and Android app, as on the web: `const all = [save, close]; for (const run of all) run()`. The same goes for `all.forEach((run) => run())`, `map`, `filter`, `some` and `find`, for a list at the top of the file, and for a list that a `computed` or a function returns. It holds for functions declared with `function`, for arrow functions that the component names, and for arrow functions written in the list.

  Some forms do not work yet, for example a function that a condition chooses inside the list (`[on ? save : close, close]`), and a list in a `signal` without a type (`signal([save, close])`).

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An event handler runs on iOS and Android whatever expression names it: a method (`onPress={auth.signOut}`), a member of an object (`onPress={actions.save}`), a name bound to one (`const { signOut } = auth`, `const add = cart.store.add`), a prop with a fallback (`onPress={props.onGo ?? close}`) and a choice (`onPress={isNew ? create : update}`). The generated closure held the function without calling it. A handler chosen by an expression that reads a signal has a warning, because the web makes that choice once, when the component is created.

  The parts of a store or a service can be named: `const { store } = useCart()`, `const { items, add } = cart.store`, `const copied = clipboard.copied`, and the same inside a handler. Each name reads the native object where it is used, and a second name for it (`const first = copied`) reads the same. A null check holds: `const user = auth.user` with `if (user !== null) show(user.name)` builds on both, on iOS also when `auth.user` is checked directly. A second check asks again: after `if (auth.user === null) return; await save()` another `if (auth.user === null) return` sees a sign-out, and what follows it reads the user of that moment. After an `await`, ask again before you read: without a second check the read gives the user of the first one. The same holds for a signal. A parameter, a loop variable, a `catch` or a declaration of the same name further in is that one.

  A store or a model can call a function of the file that takes no arguments (`const save = () => { note() }`), and a store can give its own action as a value on Android (`run(clear)`); neither built before. What else the setup of a store declares, such as a constant or `const other = useOther()`, has a warning that names it: the native store leaves it out, so what reads it does not build, or reads what the file has under that name. A signal of a store hides a signal of the file with the same name; an action of the store wrote the one of the file.

  A function written as a value builds on Android: in an object field, a list, a `Record`, a branch of `? :`, a spread override or a returned value (`{ id: 'name', format: label }`). A function with a default parameter, or with fewer parameters than the type it is given to, still needs an arrow function there (`format: (row) => label(row)`). A local with the name of a function is that local.

  A function that returns a function without a stated result type (`function pick() { return add }`) has a warning where it does not build: on iOS always, on Android when it has more than the `return`. State the type: `function pick(): () => void`.

  A type that holds a function further down, through another type or a `Record`, no longer claims `Codable` / `@Serializable`, which stopped the build. Such a type that is stored, fetched or parsed as JSON has a warning that names the field.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A strict comparison with `null` or `undefined` means the same in a condition as in a value ([#5310](https://github.com/pyreon/pyreon/issues/5310)). iOS and Android have one nil, so `d === undefined` over a value that may also be `null` cannot give the web's answer. As a value it was already a compile error. As the condition of an `if`, a `while`, a ternary, `&&` or `||` it was emitted as a test for either nil, with no message. It is now the same compile error, which names the value and the comparison. It also covers an optional field or parameter that may be `null` (`a?: string | null` with `p.a === null`), because an absent `a` is `undefined` on the web.

  Asking for both nils of one value is allowed in every position and lowers as the loose test: `d === null || d === undefined` is `d == null`, and `d !== undefined && d !== null` is `d != null`. Android refused most of these. The value can be a signal, a computed, a stored value (`useStorage`) or a field of a hook that is read by a call (`q.error()`), and another test can stand between the two: `s() === null || s() === 'x' || s() === undefined`.

  A ternary that reads the value past `||` builds on iOS, with two tests or more: `d === null || d === 'x' ? '' : d`, `d === null || d === '' || !on ? '-' : d`. Before, Swift rejected it, because the last branch was still optional.

  An early `return` in `onSuccess`, `onError` or `onSettled` of a mutation builds on Android.

  A file with Windows line ends (CRLF) and no semicolons compiles when its last import is a type or a hook of the app.

  An error from the Swift or Kotlin emit now starts with the file, the line and the column: `[Pyreon] src/App.tsx:12:7: …`. In errors and in warnings it is the place in the file as you wrote it, also when the file imports a type or a hook or destructures its props. In Plain Mode the line is the one you wrote, and the column can be off.

  To fix a refused comparison, compare loosely (`== null`), or give the type one kind of nil.

  The `error()` of a query, an infinite query, a mutation and a hook of `defineFeature` is typed `null` while there is none, as on the web, and so is the `error` that `onSettled` receives: `q.error() === null` compiles, and `q.error() === undefined`, which is never true on the web, is a compile error. An app with that line compiled before: write `q.error() === null` or `q.error() == null`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component of your app that has the name of a built-in element stops the native build where a screen uses it, with a message that names it. Before, the build could show the built-in element in place of yours.

  Upgrade: give a component of your own another name when it has the name of a built-in element, such as `Heading`, `Stack`, `Tabs` or `Show` (iOS and Android), or `Text`, `Button`, `Spacer`, `Gesture`, `Canvas` or `RouterView` (Android). For example `AppButton`. The compile error names the element.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An element that a file of your app only passes on is the package's element in an iOS and Android app. With `export { Button } from '@pyreon/primitives'` or `export * from '@pyreon/primitives'` in `./ui.ts`, a page can import `Button` from `./ui`. The same goes for every `@pyreon/*` package, for a name that is renamed on the way, and for a file that passes on what another file passes on.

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

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The global guards of `createRouter({ beforeEach })` cover the page an app opens on, on iOS and Android: the link that launches it and its start page (`/`, or a tab's first page).

  **What to check in your app:** if a global guard refuses `/`, the app opens on the refused view (your `*` page, or an "access denied" text) until it navigates. Send a signed-out user to the login page when the app mounts: `onMount(() => { if (!signedIn()) router.replace('/login') })`. The guide has the whole pattern: https://pyreon.dev/docs/multiplatform.

  - Guards, `beforeEnter` and `afterEach` receive the path the page is chosen by, without the query, the fragment and empty segments: `/admin` for `/admin?x=1` and `/admin/`.
  - A guard that throws refuses the navigation.
  - A page opened over a refused start page has no back button on iOS, and the system Back leaves the app on Android.
  - `router.replace(…)` and a change of tabs ask about the start page of the stack again.
  - On iOS, a link to the running app opens in the router that is on screen.
  - Two files of one app may each have an inline guard.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `signal.update(fn)` writes what `fn` gives on iOS and Android when `fn` has several statements (a constant, a loop, an early `return`), also for a field of a store.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript truthiness now follows one rule in these positions: `!v`, `!!v`, `Boolean(v)`, and the condition of an `if`, a `while` or a ternary. There, `''`, `0`, `NaN`, `false`, `null` and `undefined` are falsy on both native targets, as on the web. Not covered yet: the value of `a && b` / `a || b` over non-boolean operands, and a `filter` / `some` / `every` predicate that returns a non-boolean ([#5241](https://github.com/pyreon/pyreon/issues/5241)). Before, each covered position had its own table, and some gave wrong values with no warning:

  - `!v` and `!!v` on an optional string or boolean tested presence only, so `!''` and `!false` gave `false` ([#5191](https://github.com/pyreon/pyreon/issues/5191)).
  - `Boolean(v)` on an optional boolean did the same.
  - No position treated `NaN` as falsy.
  - A plain number used as a condition (`if (count)`, `n ? a : b`) did not build.

  A fractional number is tested through the new runtime helper `pyreonTruthy`, which evaluates its argument once. All three type gates know it (`pyreon-native check --typecheck`, the stubs gate and the Kotlin gate), and a test now requires every runtime helper the compiler or a native plugin emits to be in all three. That test also found `pyreonSchemaObjectOf` (Kotlin) and `pyreonSchemaValue` (Swift), both emitted by the validation plugin.

  A literal operand folds to its JS truth value: `!0`, `!''`, `!!'a'`, `if ('')` and `Boolean(0)` build and give the web's result. A sign on a string converts it as `Number(s)` does (`+'0'` is 0, so `!+'0'` is `true`), on its own as well: `+s` / `-s` lowered verbatim and did not build. A present object, array, map or function read by name or property path is truthy, so `!obj` is `false`.

  `Boolean(c ? a : b)` keeps the ternary's grouping. It gave `((c ? a : b ?? 0) != 0)` before, a wrong value on both targets ([#5207](https://github.com/pyreon/pyreon/issues/5207)).

  `join` on a fractional array prints a whole number as JavaScript does: `[0.5, 1.5, 2].join(',')` is `0.5,1.5,2`, not `0.5,1.5,2.0` ([#5199](https://github.com/pyreon/pyreon/issues/5199)). `toString()` on a fractional number follows the same rule. An array literal mixing whole and fractional numbers (`[0.5, 2]`) is now typed as a fractional array; before, it was untyped and Swift `joined` did not build. `indexOf` / `lastIndexOf` / `includes` on an array of numbers compare by value, as on the web, through the new runtime helpers `pyreonNumIndexOf` / `pyreonNumLastIndexOf` / `pyreonNumIncludes`: on Kotlin for every numeric list (a list spelled `listOf(1L, 2.5)` holds both kinds, and `List.indexOf` never matches `1L` with `1.0`), on Swift wherever the element type or the needle is fractional. `[1, 2.5].indexOf(1)` is 0, `[1, 2, 3].indexOf(1.5)` is -1, `includes(NaN)` finds a NaN and `indexOf(NaN)` does not, and a start position (negative counting from the end) works as on the web. A helper parameter typed `number[]` that a caller passes an array of fractions (`h([1, 2.5])`) is now stored as a fractional array, as a `number` parameter passed a fraction already was; before, it was an integer array and the call did not build. (A component prop has the same gap and keeps it for now: [#5289](https://github.com/pyreon/pyreon/issues/5289).)

  A destructured prop default that is a ternary, a logical or an arrow keeps its grouping: `({ size = COMPACT ? 10 : 20 })` read `(size ?? COMPACT) ? 10 : 20` before ([#5208](https://github.com/pyreon/pyreon/issues/5208)).

  A helper that reads or writes a module-scope signal and returns its value (`function tick() { count.set(count() + 1); return count() }`) is typed through the signal and emitted. Before, it was dropped as un-inferable, and every handler naming it failed to build ([#5151](https://github.com/pyreon/pyreon/issues/5151)).

  A camelCase function with no JSX anywhere, whose returns are all `null` / `undefined` and whose body does more than return (or whose return is annotated), is a helper, not a component that renders nothing ([#5152](https://github.com/pyreon/pyreon/issues/5152)). It returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its returns can give; a bare `return` and a path that falls off the end return `undefined`. Every read of its result lowers:

  - Reads that do not ask which nil lower for every such helper: `??`, `== null` / `!= null`, a condition, `!`, an optional parameter or prop, a declared optional return, an array element (`[maybe(1), 'x'].join('-')` is `-x`), a container child (renders nothing, also as a ternary or `&&` branch and as a `.map` result), a `<Text>` / `<Heading>` child (adds ""), a ternary arm beside a value (`` `A${on ? u(1) : 'z'}` `` prints `Aundefined`), and a statement. Swift converts the value through the new runtime helper `pyreonAbsent` where a typed optional is expected; Kotlin tests it through the new `pyreonIsAbsent`, so kotlinc does not warn that the condition is always true.
  - Reads that ask which nil (its text in a template, `String(…)`, `+` or `console.log`; `=== null` / `=== undefined`; `typeof`) take the answer from the helper's returns: an `undefined`-only helper prints `undefined`, is `=== undefined` and not `=== null`, and its `typeof` is `"undefined"`; a `null`-only one prints `null` and its `typeof` is `"object"`.
  - Where the value can be either nil, such a read is a compile error that names the value and the read: natively there is one nil, so no answer would match the web's ([#5310](https://github.com/pyreon/pyreon/issues/5310)). The nils travel with the type, through a ternary, `??`, a local, a field, a return, a parameter and an array element, so this covers any value typed `T | null | undefined`, not only the helper's own call. It printed `undefined` before, whichever nil the web held.
  - The same rule covers a strict comparison or search that may compare a `null` with an `undefined` (`maybe(1) === maybe(9)`, `xs.find(…) === null`, `[maybe(1)].includes(undefined)`: true natively, false on the web), and `JSON.stringify` of a value that may be `undefined`.
  - An always-nil value passed to a parameter or prop typed `unknown`, `Number(maybe(1))`, and a sign on a nil, a boolean or an array (`+maybe(1)`, `-true`, `-[]`) are named compile errors. They failed to build with no message.

  A local annotated optional whose first value is present (`let v: string | null = 'a'`) keeps its optional type when a later write may make it a nil. Swift did not build, and Android printed `null` where the web prints `undefined`.

  An array becomes text as on the web in every position (`` `${xs}` ``, `String(xs)`, `'a' + xs`, `xs.toString()`, and an array inside a joined array): its elements joined by `,`, with a fractional number as JavaScript prints it. It printed `[7.0, 0.5]`. On Swift, a text of several computed parts with a callback or a joined list among them (`'a' + xs + '|' + rows.map(…).join(',')`), or of more than six computed parts, is one call of the runtime's `pyreonText`, so the type checker of Swift 6.1 solves it.

  `typeof x` lowers from the static type (`"string"`, `"number"`, `"boolean"`, `"function"`, `"object"`, and for an optional `"undefined"` or `"object"` when absent). Before, it was not supported and emitted "". A value whose type the compiler cannot tell is named and still emits "". `join` prints an absent element as "" on both targets (Kotlin printed `null`). `console.log` of an optional prints `undefined` / `null` as the web does (Swift printed `nil` or `Optional(…)`).

  On Android, a `<Heading>`'s text goes through the same builder as `<Text>`, so a nil-only helper child adds "" (it printed `null`) and a whole Double prints `2` (it printed `2.0`). A container ternary with a branch that is not a view (`{on() ? maybe(1) : 'x'}`, or a nested ternary) gives each branch its own child on Android, as on iOS. The value branch was a bare string inside a Compose block, which showed nothing. On iOS, a nested ternary branch in parentheses lowers as a conditional view too (it did not build).

  A file-scope helper named like a SwiftUI `View` member (`hidden`, `padding`, `body`, …) builds when a component calls it. Inside the component's `View` struct, the bare name resolved to the member, and swiftc rejected the call. The Swift emit calls the helper through a file-scope forwarding function with the helper's own parameters, so a call that leaves a defaulted parameter out builds too (a `let` alias, which is a closure, had no defaults). The member list is generated from the iOS SDK (`swiftui-view-members.ts`). It now includes the protocol's own `body`, and a test checks that it holds every member of the installed SDK. Kotlin needs no equivalent: a Compose component is a function, so no member can capture the name. A module constant with such a name (`const padding = 8`) is read through an alias in the same way.

  A call that leaves out a defaulted argument through a function value (`const f = hidden; f()`) is a named compile error: a native function value has no defaults.

  A fractional search start (`xs.indexOf(1, xs.length / 2)`) gets the web's ToIntegerOrInfinity on both targets: NaN is 0, a fraction truncates toward zero, and ±Infinity lies past either end. It did not build on Kotlin, and on Swift a positioned search over NaN or Infinity trapped.

  Not lowered yet: an integer-typed array, struct field or prop given a fraction, a helper annotated `number[]` that returns fractions, and concat or spread of an integer list with fractions on Swift ([#5289](https://github.com/pyreon/pyreon/issues/5289)), `&&` / `||` over non-boolean operands ([#5241](https://github.com/pyreon/pyreon/issues/5241)), and the both-nils reads above.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An import from a barrel (`index.ts`) with many `export *` lines resolves on iOS and Android, whichever line it comes from. Before, only the first ones were followed, and a hook or a component from a later one was reported as not found.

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

- Updated dependencies [[`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/compiler@0.60.0
  - @pyreon/native-runtime-swift@0.60.0

## 0.59.1

### Patch Changes

- [#5295](https://github.com/pyreon/pyreon/pull/5295) [`85efcf4`](https://github.com/pyreon/pyreon/commit/85efcf4d0f4e310933c55a7b0ecfa2d4c99a00bb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, a prefix `++i` / `--i` read as a value now gives the stepped value. It used to be compiled exactly like the postfix `i++`, so `const b = ++i`, `xs[++i]`, `while (++i < n)` and `f(++i)` read the value before the step, with no warning ([#5287](https://github.com/pyreon/pyreon/issues/5287)). On iOS, an increment inside a statement condition (`while (i++ < n)`) also did not build; it does now.
- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e)]:
  - @pyreon/compiler@0.59.1

## 0.59.0

### Minor Changes

- [#5254](https://github.com/pyreon/pyreon/pull/5254) [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS, a `computed` is no longer silently typed `Any`. `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any`, `pyreon-native check` reported nothing, and Xcode then failed wherever the value was used as an array (`.count`, `ForEach`).

  - The declared type (`computed<T>(…)`, or the arrow's return annotation `computed((): T => …)`) now fills what the compiler cannot infer, where the value takes its type from context (`[]`, a literal, a nil). On Android it becomes `derivedStateOf<T>`, so a bare `listOf()` body compiles too. Every part the compiler does infer keeps its inferred type. A value the compiler cannot type for another reason (a plugin's read such as `flow.nodes()`, an untyped helper or signal) has a native type of its own, so a declaration is not used for it: `computed<N[]>(() => flow.nodes())` builds as it did before, instead of declaring a type the value is not.
  - A read of a `useQuery<T>` result is typed: `q.data()` is `T | undefined`, `q.isPending()` / `q.isFetching()` are booleans, so a computed over a query infers without a declaration.
  - `rx.map(xs, f)` is typed as `xs.map(f)` is, and `rx.unique` / `rx.compact` / `rx.flatten` keep, unwrap or flatten the element type, so those computeds are no longer `[Any]`.
  - `.length` is typed as a number whatever its receiver, so `computed(() => flow.nodes().length)` is an `Int`, not `Any`.
  - A computed whose Swift type still contains `Any` is now reported by `check` and `build`, naming the computed and a fix that works for it (it does not suggest declaring a type where the declaration would not be used).
  - A `@pyreon/validate` (or `@pyreon/validation` adapter) result is typed through its schema: `const r = Pet.parse(x); return r.ok ? r.value.owner.city : '-'` (and `safeParse`) types the computed `String` (an `s.number()` field `Double`, `.int()` an integer), so correct code draws no warning.
  - The value of `toast('…')` is the toast's id, a `String`, as on the web.
  - Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `ModuleItemTyping.structs(item)` declares the native types an item emits, with their field types, so a value of one is typed through its fields.

- [#5257](https://github.com/pyreon/pyreon/pull/5257) [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, an `@pyreon/http` endpoint imported from another file now lowers. `useQuery(() => listItems.query())` with `listItems` exported from `./data` used to warn "useQuery options function must return an object literal" and emit no `PyreonQuery`, while the same code in one file lowered.

  - An endpoint or client exported from a `.tsx` or `.ts` module lowers in the file that imports it, through barrel re-exports and renamed imports, for every reader of a request (`useQuery`, `useFetch`, mutations, `useStream`).
  - An endpoint declared on a client imported from another file lowers too, including the three-file layout (client, endpoints, screen).
  - A client whose `bearer` token is read in the declaring file stays web in an importing file, and `check` says why, instead of sending the request without the token.
  - Plugins can read another module's scan through the new `ModuleScan.importedBindings`.
  - Three files that each declare a client by the same name (`users/api.tsx`, `posts/api.tsx`, `tags/api.tsx`, each with `const http = createHttp(...)`) keep three clients: each imported endpoint calls its own base URL with its own middleware.
  - `mutation({ invalidates: [list, one] })` on imported endpoints invalidates the same `GET:` roots as in one file, with or without client middleware, instead of warning that `list` is not a `GET` endpoint.
  - A `response` schema types the decode struct wherever the schema, the type, the endpoint and the call live. In the Lathe layout (types, schema and endpoints in one file, the screen in another) and with the schema or the type in a third file, `price: s.number()` is now `Double` in the one struct the build declares, as in a single file; before, it was an integer with no warning. A schema imported into the endpoint's own file was likewise ignored and is now read.
  - A decode of a type declared in another file now gets the integer-field warning when no schema proves its number fields (before, neither file warned).
  - A request name is read through scope, in one file and across files: inside a component, `const listItems = other` requests `other`'s URL, a local `listItems` that is not an endpoint is not lowered as the module-level one, and a nested callback's parameter named like an endpoint (`(listItems) => listItems()`) is that parameter, not a request.
  - An alias of an endpoint declares nothing natively, like the endpoint itself: `const listItems = other` and `const send = ping` in a component used to emit `let listItems = other`, which did not compile (with no warning). The alias now emits no declaration, and its calls lower, `send()` in a handler included.
  - An endpoint read as a value (`run(other)`, `[other].forEach(...)`, `<Child fetcher={other} />`) is now named with a warning, "the request `other` used as a value", instead of emitting a dangling reference to a declaration that does not exist.
  - Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `RequestSource.identity(name, ctx)` and `ParseContext.requests.identity(name)` return an endpoint's declared method and path parameters (`RequestIdentity`); `ResolvedRequest.response` is a `ResponseSchemaRef`, whose optional `home` names the module that declares the schema.

### Patch Changes

- [#5200](https://github.com/pyreon/pyreon/pull/5200) [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An in-place array method on a local array the function declares, or on an array field of one, changes it in place and gives the web's result, as a statement and as a value, whatever its element type is inferred to be: `xs.reverse()` and `xs.fill(v)` as statements did nothing before ([#5160](https://github.com/pyreon/pyreon/issues/5160)), `const n = xs.push(x)` gives the new length (it was `true` on Kotlin and did not build on Swift, [#5150](https://github.com/pyreon/pyreon/issues/5150)), and `unshift`, `pop` and `shift` now lower. Any other receiver (a parameter, a callback or loop variable, a prop, a component or module constant, an optional receiver) keeps the copying form it had, and `reverse` / `sort` / `fill` there are named, because the web changes the receiver itself and the copy does not. A later write through an array a `reverse` / `sort` / `fill` result was bound to is named.

  `v !== undefined && v.length > 0`, `v != null && …`, a truthiness test in a condition (`if (v && v.length > 1)`), the `||` mirror (`v === undefined || …`, `!v || …`), chains of them, a callback parameter (`xs.filter((v) => v !== undefined && v.length > 1)`), an optional-chain subject (`o?.items !== undefined && o.items.length > 0`) and a ternary over two tests (`a !== undefined && b !== undefined ? a > b : c`) unwrap the optional where it is read, evaluating it once and in the web's order; Swift did not build before ([#5078](https://github.com/pyreon/pyreon/issues/5078)). A call between the test and the read that may change the value is not narrowed and is named: a function, a function value handed to a call, and any call whose callee is not a plain name (`fs[0]()`, `obj.f()`, `sel.set(…)`) unless it is a method of a string, number or boolean, a non-mutating array method, a `Map` / `Set` read or a pure global such as `Math`. A closure that reads the value later is not narrowed either. It is named where the read it leaves does not build: always on Swift, and on Kotlin only for a root kotlinc will not smart-cast (a `var`, a signal, a property); a parameter or `val` local builds on Kotlin as before, with no warning. A zero-argument call is narrowed only when it reads a signal, computed or service: a function value or helper (`next() !== undefined && next()!.length > 1`) is called each time, as on the web.

  A fallback after a `??` (Swift) or `?:` (Kotlin) the compiler builds itself keeps the web's grouping: both bind tighter than comparison, equality, `&&`, `||` and the ternary, so `v !== undefined ? v.length : n > 0 ? n : 0` gave `(v?.count ?? n) > 0 ? n : 0` on Swift, a wrong value with no warning, and `v === undefined ? a || b : v` likewise on Kotlin. Such an operand is parenthesized; every other emit is unchanged. A copied `reverse` / `sort` / `fill` is named once, and a write to an array while a loop or a `forEach` / `map` callback walks it has its own warning and keeps the copying form on both targets (Swift walks a copy taken before the walk; Kotlin would throw ConcurrentModificationException).

- [#5234](https://github.com/pyreon/pyreon/pull/5234) [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, `endpoint.mutation({ invalidates: [listX] })` now refreshes its targets when the client has middleware (`createHttp({ use: [bearer(…)] })`). The invalidation used to be dropped with a "does not resolve to a native request" warning, so a list never refetched after the mutation; the same file without `use` worked. An invalidation sends nothing and only needs the target's method and URL, so the client's middleware no longer decides it.

  For native plugin authors: `RequestOptions` gains `identityOnly`. Pass it to `ctx.requests.resolve(…)` when only the request's method and URL are read; the source then neither applies nor refuses for client middleware.

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`7a5bf42`](https://github.com/pyreon/pyreon/commit/7a5bf42558575a2a884c155d7ba668c271185641), [`bb72db5`](https://github.com/pyreon/pyreon/commit/bb72db5a498cb18f1ffc264c414bf6e385f97273), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`3e76168`](https://github.com/pyreon/pyreon/commit/3e7616846f2547eaa3a53b8588cd44e1621ad858), [`63c696c`](https://github.com/pyreon/pyreon/commit/63c696c3f595fdd2cb50ccf5642ce259700e5cf2), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b)]:
  - @pyreon/compiler@0.59.0
  - @pyreon/native-runtime-swift@0.59.0

## 0.58.0

### Patch Changes

- [#5192](https://github.com/pyreon/pyreon/pull/5192) [`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A call of a function value keeps its `()` on both targets: a function-typed parameter (`cb()`), an optional callback (`cb?.()`), a loop variable or callback parameter holding a function (`fs.map((f) => f())`), including over an array literal of arrows. It was dropped as if it were a signal read, so a callback never ran on Android and iOS did not build ([#5161](https://github.com/pyreon/pyreon/issues/5161)). A function-typed parameter that the body captures in a closure, stores or passes on is `@escaping` on Swift; one that is only called stays non-escaping.

- [#5145](https://github.com/pyreon/pyreon/pull/5145) [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native compiler fixes for helper functions and per-transform state:

  - A camelCase top-level `function` with no JSX in any `return` is a helper whatever its parameter count ([#5044](https://github.com/pyreon/pyreon/issues/5044)). A zero-parameter one was emitted as a SwiftUI view (`struct computeTotal: View`, which does not compile) and a Kotlin `@Composable` returning `Unit`, so its callers silently got the wrong value. Non-exported and `async` ones are covered, and a helper's return type is now inferred through calls to the file's other helpers. A zero-parameter `use*` function stays a hook. A parameterless router guard that returns a value (`function allowNone() { return false }`) now gates the navigation instead of being dropped with a warning.
  - The emitters' module-level state is reset at the start of every transform ([#5076](https://github.com/pyreon/pyreon/issues/5076)). A component `const` from one file was substituted into an unrelated helper of the next file compiled in the same process (a multi-file build, the dev server).
  - An un-annotated `let u = undefined` / `= null` takes its type from the function's optional return annotation or from the values later written to it, and is warned by name when nothing types it; it emitted `var u = nil` / `var u = null`, which did not compile ([#5077](https://github.com/pyreon/pyreon/issues/5077)). A Kotlin file of top-level functions that reads `xs.length` now gets the TS-compat prelude.
  - A function that turns out to be a helper no longer gets the component walk's warnings ("Component f: a top-level reassignment isn't emitted", a doubled "EMPTY object literal"), and an annotated empty `Record` (`const r: Record<string, V> = {}`) no longer warns.

- [#5145](https://github.com/pyreon/pyreon/pull/5145) [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler uses an inferred type only when all of its evidence fits it. A helper's return type is unified over every `return` (an `Int` beside a `Double` widens to `Double`), a local initialised to `undefined` over every value written to it, a returned object literal over every returned literal (a returned `{ ok: false }` builds as the struct the other returns name when its fields fit), a computed whose returns share no type is warned by name, and a literal is matched to a declared struct only when each value fits the property; anything else is dropped or named with its warning instead of compiling to code that fails or differs from the web. Helpers are inferred in dependency order, so declaration order no longer changes a type. A helper whose body produces views in any form (`.map` to elements, an array of elements, a call to a view function) keeps the component path and its warning instead of rendering as debug text. A router `beforeEach` guard that returns nothing allows the navigation, and one returning a helper's non-boolean value is dropped by name. An integer expression beside a `Double` return, an integer expression written to a `Double` property, element or argument, and a nil local only ever written `[]` are named instead of compiled. A write through a property or element lowers only when the written local is proven to own it (initialised from fresh literals and not read as a value before the write, loops and closures counted); every other such write, including one through a parameter, a call's result, an element or a module or component binding (only a binding holding a native reference handle, such as `ref.current` on `useLatest(…)`, is exempt; what counts as one is decided by what each framework call lowers to, so `untrack(() => v)` / `batch(() => v)` are judged as the value they return), is warned by name (Swift copies the struct, the `Map` or the `Set`). `Map.set` / `Set.add` / `.delete` / `.clear` on a `Map` or `Set` are such writes. Writes are judged wherever they sit (an initialiser, an argument, a ternary, a closure, a `case` test), from the same list that decides which locals are a Swift `var` or a Kotlin mutable list, and a `push` whose result is used is named. `[...xs]` alone is a copy on Kotlin, as on the web. A `case` test that writes (`case o.n++:`) builds on Swift, and reversing or sorting a string's `split` pieces in place is not named. Any property-written local is a Swift `var` (`const o = mk(); o.n = x`, `o.items.push(x)`, also inside an expression; Kotlin appends to a struct's read-only array field by assigning it), and a field read of a literal local written later keeps its declared type, so `o.m ?? 'none'` on an enum field names the non-member fallback as it does for a parameter.

- [#5145](https://github.com/pyreon/pyreon/pull/5145) [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native compiler fixes for return and object-literal typing:

  - An un-annotated function returning an annotated local (`const q: Q = { … }; return q`) returns `Q`; it was typed by the first struct with the same field names (`-> P`) and did not compile. Where several declared structs have a literal's field names, the literal is the one whose properties declare the nils it writes (`{ id, tag: null }` is the `Q` with `tag: string | null`), in a return, a local and the return inference alike ([#5079](https://github.com/pyreon/pyreon/issues/5079)).
  - A helper returning an object literal that no declared struct describes returns a struct of its own named after it (`mk` → `MkResult`), and one returning a literal that omits only optional properties of a declared struct returns that struct. Both were dropped with a warning and every caller failed to build ([#5111](https://github.com/pyreon/pyreon/issues/5111)).
  - `const o = { tag: 'a' as string | null }; o.tag = x` builds: the cast types the field optional (it was `String`), and a literal `const` written through a property is a Swift `var` ([#5128](https://github.com/pyreon/pyreon/issues/5128)).
  - Facts the parse keeps beside the IR are carried through a plugin pass's clone of the module (every real build loads one), so they reach the emitters.

- [#5177](https://github.com/pyreon/pyreon/pull/5177) [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A write inside a callback that a built-in runs during the call (`forEach`, `map`, `filter`, `reduce`, `some`, `every`, `find`, `flatMap`, `sort`, and `Map` / `Set` `forEach`), on a receiver known to be an array, `Map` or `Set`, is judged where the call is, once per element. `ids.forEach((i) => byId.set(i, …)); return byId` and `items.forEach((i) => out.push(i)); return out` no longer warn. A copy taken in one run, a value the callback returns, and a write to the array being walked are still named, and the last of these is now named where it was silently wrong on iOS before. A callback passed to any other function keeps the closure rule. On Kotlin, a new array from a call (`s.split(',')`, `xs.filter(f)`) that is then mutated is a mutable list, so a later `push` builds.
- Updated dependencies [[`4a3c066`](https://github.com/pyreon/pyreon/commit/4a3c0665d9ef3818906e2ada8b67ab2099ab5c3a), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a)]:
  - @pyreon/compiler@0.58.0
  - @pyreon/native-runtime-swift@0.58.0

## 0.57.0

### Minor Changes

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated Swift reserved-name list (`src/swift-reserved-names.ts`) now includes the runtime's new types, so a user type with one of these names is renamed in the emitted Swift instead of shadowing the runtime's: `PyreonHttpTimeoutError`, `PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, and the schema encoder's `PyreonSchemaArray`, `PyreonSchemaEncoder`, `PyreonSchemaIndexKey`, `PyreonSchemaKeyed`, `PyreonSchemaObject`, `PyreonSchemaSingle`, `PyreonSchemaSlot`, `PyreonSchemaUnkeyed`. The compiler's Swift and Kotlin runtime stubs mirror the schema runtime's new read helpers (`PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, `pyreonSchemaPresent` / `pyreonSchemaHasValue`, `pyreonSchemaAbsent`, `pyreonSchemaIsNull`, `pyreonSchemaNilValue`, `pyreonSchemaWithUndefined`, `pyreonSchemaSpread`) and its `missing` / `wrongType` errors.

  An interface property declared `x?: T | null` keeps its optionality in the compiler's type model (it was read as `T | null`); the emitted type is unchanged (`T?`), and so is the text it prints when nil (`null`, marked by an `optionalMember` flag on the added `undefined`). A literal `undefined` in source keeps that spelling in the IR (an `undefined: true` flag on its `null` literal) for the readers that must tell the web's two nils apart, such as a schema `parse({ f: undefined })`; `moduleTag` hashes the node as before, so no synthesized name changes.

  The type inference now types `c ? v : undefined` / `c ? v : null` (and nested, parenthesised and `as`-cast forms of them) as `T | undefined` / `T | null`, as TypeScript does, where it typed them `unknown`, and `x ?? undefined` as `T | undefined` instead of `T | null`. That changes emitted code beyond schemas; every change measured compiles where the old emit did not, or prints what the web prints:

  - A helper returning one (`function pick(b) { return b ? 'x' : undefined }`) gets a return type (`-> String?` / `: String?`); it was skipped with "return type couldn't be inferred", and its callers failed to compile.
  - A const holding one keeps its optionality, so `if (t)` on it lowers to a nil-and-empty test (Kotlin `t != null && t.isNotEmpty()`, Swift a narrowing), `t!` lowers to `t!` / `(t)!!`, `t !== null` narrows it (Swift `if let t`, Kotlin `pyreonAdd` for `t + 1`), `t?.length ?? 0` reads the JavaScript length (Swift `utf16.count`, Kotlin `.toLong()`), and `const v = b ? true : null; if (v)` is `v == true`. Each failed to compile on one or both targets.
  - In text, `` `${t}` `` / `` `${c ? v : null}` `` / `` `${x ?? undefined}` `` print the web's `undefined` / `null` when nil (`pyreonOptionalText`); Swift printed a debug description with a warning.
  - `b ? (c ? 1 : 2.5) : undefined` returned as `number` is `Double` (both targets failed).
  - `signal(b() ? 'x' : undefined)` and `computed(() => b() ? 'on' : undefined)` are `String?` in Swift (they were `Any`).
  - An object literal or `style={{ … }}` holding such a const synthesises its struct (`__Obj0`) where it emitted a tuple with a warning (Kotlin failed).
  - A local declared optional and initialised to nil (`let x: string | null = null`, `let c: number | undefined = undefined`, then reassigned) keeps its annotation in Swift (`var x: String? = nil`; it emitted `var x = nil`, which does not compile).

  No golden fixture's output moved from these.

  `a && b` / `a || b` with an OPTIONAL operand (`string | undefined`, `boolean | null`) is now warned by name like a plain non-boolean one. It was silent on the theory that the optional-condition lowering handled it, but nothing lowers an optional inside `&&` / `||`: `if (b && v)`, `const t = b && v`, `v || undefined` and the same in a schema literal all emitted verbatim and failed both compilers with no warning. The schema plugin's own `a && b` warning, which covered only an inline one in a literal, is removed.

  `@pyreon/form`: `form.values()` is typed natively as an object of the initial values' keys, each a `string` (its reads lower to `values["k"] ?? ""`, never nil). A schema literal reading `form.values().name` used to be recognised as never nil by matching its emitted text; the type now says so, and a read of a key the form does not have is warned like any untyped value. Interpolating such a read no longer wraps it in `pyreonOptionalText`.

  An object spread lowered as a copy of its source (`const o = { ...q, tag: undefined }`, natively `q` with `tag` set to nil) now warns by name when an override writes a nil the source's declared type does not hold (`undefined` into a `tag: T | null`, `null` into a `tag?: T`): the copy is a struct, whose property's nil is read as its declared type says (a schema parse of it, its JSON), where the web value holds the written nil. It was silent. The same check now covers EVERY object literal constructed as a DECLARED struct (one funnel per emitter, the new `nil-kind.ts`): a literal matched to a struct by its field names (stored, returned from an un-annotated helper, or in an expression a schema parse does not lower) that writes a nil the struct's property does not declare, or a nil into a property with none, is warned by name, with the literal's `line:col` and the function it is in. A literal whose nils are the declared ones is unchanged and silent.

  **Public API (why minor):** `@pyreon/native-compiler/plugin-api` exports `nilKind`, `writtenNil` and `NilKind` (what a nil is on the web, read from a TypeScript type or a written value), and `nilWarningTag` / `NilWarningCode`: every warning about a nil the native lowering cannot settle ends with a stable `[<code>: <subject>]` (`nil-struct`, `nil-either`, `nil-unknown`, `nil-spread-order`, `nil-condition`; the subject is the value it is about, as written), which tests and tools match instead of the prose. `EmitContext` gains `localLiteral(name)` (the object literal a body-local was initialized with and never changed from), `localShadowed(name)` (whether a body-local is declared more than once in the function, so its inferred type is not proof of what a read holds) and `helperLiteral(name)`, which returns a `HelperLiteral` (also exported): the literal a file-scope helper's whole body returns, its parameters, its return type, and `inferType(e)`, which types an expression in the helper's scope. A plugin reads what such a value holds from what its literal wrote.

  A literal that omits a property is matched to a declared struct by subset only where TypeScript lets it omit that property: `f?: T` or `f: T | undefined`, no longer `f: T | null` (`typeAdmitsAbsent`, for the subset and the expected-type rungs on both targets). `const o = { id: 'i' }` beside `interface Q { id: string; tag: string | null }` was constructed as `Q(id: "i")`, inventing a `null` the source never wrote (a schema parse of it then saw `tag: null`); it is now a synthesized struct with only `id`. Nothing else in the compiler's suite or the golden fixtures depended on the old rung.

  An empty `{}` that is a spread's operand (`{ ...(c ? { tag: null } : {}) }`) is part of the enclosing literal and contributes nothing; it is no longer warned as an "EMPTY object literal" that emits `()`.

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

- Updated dependencies [[`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`5e560da`](https://github.com/pyreon/pyreon/commit/5e560da1d5efc7e76a9289921dc7d577bfad5efc), [`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7)]:
  - @pyreon/compiler@0.57.0
  - @pyreon/native-runtime-swift@0.57.0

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

- [#5001](https://github.com/pyreon/pyreon/pull/5001) [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app can now start in the user's language on the web, iOS and Android. `preferredLocales()` returns the user's preferred locales, most preferred first, as normalized BCP 47 tags (web `navigator.languages`, also in a Web Worker; iOS `Locale.preferredLanguages`; Android `LocaleList.getDefault()`; a per-app language comes first on both mobile platforms). `matchLocale(requested, supported, defaultLocale)` picks the best supported locale by the Unicode CLDR data behind ICU's `LocaleMatcher`: the user's order first, then for each preference the exact tag, the same region (written or likely: a bare `en` is `en-US`, `pt` is `pt-BR`), a CLDR parent locale (`es-MX` → `es-419`, `pt-AO` → `pt-PT`, `en-AU` → `en-001`, `zh-MO` → `zh-HK`), the region-less language, a sibling under the same parent (`en-GB` for `en-AU`), the likely region, then any other. Likely scripts are compared (`zh-TW` is Traditional, `sr` is Cyrillic), another script of the same language only when no preference matches in its own, CLDR language aliases apply (`iw`/`he`, `in`/`id`, `tl`/`fil`, `mo`/`ro`, `sh`/`sr-Latn`, `cmn`/`zh`) and `nb`/`no` match each other. An exact match of the raw strings (ASCII case-insensitive) comes first, so a supported identifier that is no BCP 47 tag still matches itself. Both are exported from `@pyreon/i18n` and `@pyreon/i18n/core`, and both tree-shake away from an app that does not call them.

  ```ts
  const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs'], 'en'), messages })
  ```

  On iOS and Android both functions lower to the new co-located `PyreonLocales` runtime (`PyreonLocales.preferred()` and `PyreonLocales.match(requested, supported, default)`, Swift `[String]` / Kotlin `List<String>` in, `String` out), whose CLDR tables are generated from the TypeScript source and which runs the same case table as the web; a call anywhere in a component, handler or helper lowers, and `createI18n({ locale: matchLocale(…) })` seeds `PyreonI18n` with the device's match. Natively `matchLocale` returns a String, exactly as on the web, so its result renders, interpolates and concatenates as the locale string (`pt-BR`). A string-union `supported` list or default (`type Lang = 'en' | 'pt-BR'`, `const LANGS: Lang[]`), which is an enum natively, is passed as the union's member strings: written as literals when they are known at compile time, otherwise read off the enum at run time as its `rawValue` on both targets (never Kotlin's `.name`, which is not the string for a renamed entry such as `'pt-br.v2'`); a literal argument inside `lang.set(…)` on a union-typed signal stays a string. Writing the result into a signal typed as a string union (`signal<Lang>`, then `lang.set(matchLocale(…))`, or as its seed) works: the native compiler converts the String into the enum by its raw value there, as at every union-typed position (a String that is no member gives the union's first member natively, while the web keeps it). For compiler plugins, `@pyreon/native-compiler`'s `EmitContext` gains `asString(e)`: an expression for a native `String` / `[String]` parameter, with a string-union value read as its member strings. Every `matchLocale` argument there must be readable at compile time (a literal, or a `const` holding one; the requested list may be `preferredLocales()`), because iOS seeds the container in a stored-property initializer that cannot see the component; a prop, a signal or a call is named in a warning and not lowered on either target. It is a snapshot read at start, not a signal. On the server `preferredLocales()` returns `[]` and warns once in development; carry an SSR locale in the URL with `@pyreon/zero`'s `i18nRouting`. A literal `locale` emits byte-identically. The native compiler's reserved Swift names gain `PyreonLocales` and `PyreonLocaleTag`, so an app type with either name is emitted with a trailing `_` on iOS, as for every runtime type.

  `@pyreon/zero` (minor: the locale a server detects can change for an existing app): `detectLocaleFromHeader`, which `i18nRouting` uses to pick the locale from `Accept-Language`, now delegates the choice to `@pyreon/i18n`'s `matchLocale`, so the server and the device agree. It used to match the exact tag, then the first configured locale with the same base language, ignoring scripts and regions. What changes for an existing app: a `zh-TW` or `zh-HK` reader now gets `zh-Hant` instead of the first `zh-*` configured (often `zh-Hans`); `es-MX` gets `es-419` over `es-ES`, `pt-AO` gets `pt-PT` over `pt-BR`, `en-AU` gets `en-GB` over `en-US`, `en-US` gets `en` over `en-GB`; `nb` gets `no`; a reader whose first language exists only in another script falls to a later language in their own script (`zh-TW,en;q=0.5` against `['en', 'zh-Hans']` now gets `en`); and an entry with `q=0` (not acceptable) is no longer chosen. Where several regions of one language are configured and the reader names only the language, the CLDR likely region wins instead of the first one listed: `es` gets `es-ES` over `es-MX`, `ar` gets `ar-EG` over `ar-SA`, `pt` gets `pt-BR` over `pt-PT`, `en` gets `en-US` over `en-GB` (the same for `es-ES-valencia` against `['es-MX', 'es-ES']`). The header is read more fully: `en_US` reads as `en-US` and a configured `de_DE` as `de-DE` (before, an underscore spelling never matched by language), `cmn` reads as `zh`, extensions and private use (`en-US-u-ca-gregory`, `en-x-private`) are ignored, `Q=` and spaces around `;` (`de; q=0.5`) are read as the weight, and an unreadable weight (`q=abc`, `q=`) drops the entry instead of counting as 1; an `x-…` header entry no longer matches a different configured `x-…` locale by its `x` prefix. A header entry that matches a configured locale exactly (ASCII case-insensitive) detects what it did before, also for a configured identifier that is no BCP 47 tag (`x-pirate`, `pt-br.v2`); such an identifier takes no part in fallback matching. A malformed entry with an empty subtag (`en-`, `en--US`) still reads as its language. `@pyreon/zero` now depends on `@pyreon/i18n`.

  Upgrade: manual — no code change is needed; an app that configures several variants of one language (zh-Hans and zh-Hant, es-ES and es-419, en-US and en-GB, nb and no) should check which locale its Accept-Language visitors are now detected in.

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

- [#4960](https://github.com/pyreon/pyreon/pull/4960) [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A block-bodied accessor (`<For each={() => { const kept = …; return kept }}>`, `<Show when={() => { … }}>`, a block text child or primitive value prop) no longer lowers to an empty string on iOS and Android: at the component's JSX level it becomes a computed value, and anywhere it cannot be lowered it is named by a warning.

  Every native reader of an accessor (`<WebView src>`, `<Field>` bounds, `<Select options>` included) now names a block it cannot lower, as well as an `async` accessor and a block with a path that returns nothing, and `<WebView>` value props lift like a primitive's. On Android a computed that reads a prop or a plain value binding is remembered keyed on them, so it recomputes when they change.

  The chart hosts (`data` and every other accessor attribute) and Flow's `<path d>` (a custom edge's and an inline `<svg>`'s) read accessors through the same helper, `accessorBody`, now exported from `@pyreon/native-compiler/plugin-api`, so a block there is named instead of emitting an empty value in silence. A block arrow passed to a user component's prop that the component declares as a value is named on both targets.

- [#5035](https://github.com/pyreon/pyreon/pull/5035) [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Emit fixes found while restoring the native compiler's coverage floor, each with a regression test:

  - A JSX fragment used as a child (`<Stack><><A /><B /></></Stack>`) was stringified into `Text(verbatim: "\(…)")` / `Text(text = "${…}")`, which compiles on neither target. It is now views: a `Group` on Swift, and on Kotlin its children in the parent's place, also as a branch of a ternary child (`{c ? <><A /><B /></> : <C />}` inside an `<Inline>` kept A and B stacked in a `Column`).
  - A zero-argument call of a binding that holds a function was emitted without its call (`cb`): `const cb = f`, `const cb = c() ? f : g`, `let g: (() => string) | undefined` assigned later, a component value `const h = go`. Whether a binding holds a function is now decided by its declared type or by what its initialiser evaluates to, and it is called on both targets in every shape the regression test compiles. On Kotlin a function declared with `fun` (a top-level helper, a component handler) bound to a value is now its callable reference (`val cb = ::stamp`; it was `val cb = stamp`, which does not compile).
  - Kotlin: a local declared with an optional type and no initialiser (`let s: string | undefined`) starts as `null`, as on the web; a path that never assigned it did not compile ("variable 's' must be initialized").
  - An empty `<Tabs>` (no usable `<Tab>` children) renders nothing on iOS and Android; it now says so with a warning.
  - A Map's or Set's `.size` assigned to a number on Kotlin (`count.set(m.size)`) did not compile (Kotlin's `Int` against a TS integer's `Long`). It is read as `.size.toLong()`.
  - `new Map(xs.map((x) => ([k, v])))` with a parenthesised pair is now the pairs idiom, like the bare pair, instead of a warning.
  - A render callback for an OPTIONAL callback prop of a sibling's component, declared as a union (`cell?: ((item: Item) => VNodeChild) | undefined`), is now typed from that declaration like any other callback prop; the parenthesised function type was not recognised, so its parameters stayed untyped natively.
  - The Swift reserved-name rename now renames `M.Task` in an `extends` / `implements` clause through a namespace import, and `export { local as Task }` in a file with no other reserved name; two synthesized reserved types can no longer be given the same new name.

  One unreachable check is removed from custom-hook inlining (an "it returns early" refusal that no statement shape the preceding check accepts can trigger).

- [#4961](https://github.com/pyreon/pyreon/pull/4961) [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An object literal with a conditional field (`{ tags: on() ? ['x'] : ['y'] }`, `on() ? ['x'] : []`, `on() ? { a: 1 } : { a: 2 }`) and a typed empty array field (`[] as string[]`) now lower to a struct on iOS and Android instead of a tuple. A conditional whose branches share no type is named by a warning on both targets. A nested object literal in a synthesized struct's field is built as that field's struct on Kotlin too.

  Every object literal the struct synthesis rejects is now named (a field no rule explains gets a generic cause), a field read whose inferred type is an array of scalars or an optional scalar is typed, `on() ? [1.5] : [2]` widens to a `Double` array, and a struct initializer keeps the source evaluation order of effectful field values on both targets.

  The warning now says what the Swift fallback really does (a one-field or `nil`-field tuple does not compile; others compile but are not `Codable`), names a field holding a declared struct as refused with its type, and is no longer lost for a key Swift rewrites (`{ 'my-row': … }`). The native compiler reports each distinct warning once, in first-seen order.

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

- [#4939](https://github.com/pyreon/pyreon/pull/4939) [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS, an `<Image>` with a `width` or `height` and `fit="cover"` (the default) or `fit="none"` is now clipped to its frame. Before, a cover image whose aspect ratio differed from its frame drew past the frame and over neighbouring views, while web and Android both cropped.

- [#4985](https://github.com/pyreon/pyreon/pull/4985) [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreon-native check` now names a scrollable nested in an unbounded scroller of its own axis wherever it sits: a `<For>` or a vertical `<Scroll>` inside a `<Scroll>` that keeps its scroll modifier or inside a `<For>` row, and a horizontal `<Scroll>` inside a horizontal one, reached through a nested element, a render-prop callback, a conditional, `<Show>`, a slot, a same-file component, or a view helper called in any of those positions or passed by reference as a render prop. On Android each throws at measure time. A same-file component or helper is judged by the same rule as the inline shape, so a horizontal carousel in a list row, an eager `<List>`, a list under `style={{ height }}` or `maxHeight`, the content of a `<Modal open>`, a list among the children of a `<Scroll>` that sets its own `height` or `maxHeight`, and a list passed as children (or a slot or render prop) into a same-file component that caps that slot's height are not named, while a list passed into a same-file component that renders it inside its own `<Scroll>` now is; a `<For>` under a fixed-height `<Stack>` directly inside a `<Scroll>`, which was named before, no longer is. Content passed into a component imported from another file is judged as before (its frames are not known here): a `<For>` reached through the JSX children of a `<Scroll>` that keeps its scroll modifier is still named, and that content is not judged in the new positions (a `<For>` row, a render-prop callback, a conditional, a horizontal `<Scroll>`); children passed by spread (`<Page {...p} />`) stay unjudged, as before. The advice depends on the shape: a list in a `<For>` row is told to take a fixed height or `<List>`, not to drop a `<Scroll>`.

- [#4987](https://github.com/pyreon/pyreon/pull/4987) [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useSecureStorage` secrets stay on the device ([#4981](https://github.com/pyreon/pyreon/issues/4981)).

  On iOS, `KeychainSecureBackend` stored every item with `kSecAttrAccessibleAfterFirstUnlock`, so an encrypted backup or a device-to-device transfer moved session and refresh tokens to another phone. New writes now use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, which is still readable while the device is locked after the first unlock (background refresh and push handlers keep working) but is never restored onto another device and never synced to iCloud Keychain. This covers `useSecureStorage` and the `@pyreon/auth` session store.

  Items written by 0.55 and earlier are re-protected in place (`SecItemUpdate` of `kSecAttrAccessible`) the next time they are read or written. Nothing is deleted to change a class: an upgrade the Keychain refuses leaves the secret readable and is retried on the next access. A write now updates the item in place too, so a refused write no longer deletes the previous secret first.

  **Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` and `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`).

  **The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable. Such an app must choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.

  **A class the Keychain refuses** is never reported as applied: `read` still returns the value, `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (nothing is written; the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode, which includes most simulators.

  New options: `useOidc({ sessionAccessibility })` (`@pyreon/auth`, the native session store's class, same values) and `useSecureStorage({ accessibility })`, which takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

  Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.

- [#4957](https://github.com/pyreon/pyreon/pull/4957) [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` downloads a `blob:` export on Android under a page Content-Security-Policy of `connect-src 'self'`, and a download that cannot be saved is never silent. The Android host used to read a `blob:` URL with `fetch` from inside the page, which that policy refuses (`blob:` is its own scheme), so the download was dropped with only a log line. The host's page script now keeps the Blob the page passes to `URL.createObjectURL` (until the page revokes it, at most 32 Blobs and 256 MB, oldest first) and reads it with `FileReader`, which no CSP directive governs; a `data:` URL is decoded by the host instead of being fetched by the page (its `#fragment` dropped first, as the Fetch standard does). A blob URL the host does not hold (minted before its script reached the page, in another frame or a worker, or evicted) still has to be fetched; under such a policy that fails and the reason says so.

  New `onDownloadError` prop (native; ignored on the web, where the browser downloads from the `<iframe>` with its own UI): every download the host allowed that then fails, on Android and iOS, calls it with `{ url, filename, message, reason }`, `reason` being `'csp'`, `'unreadable'`, `'too-large'`, `'fetch'`, `'storage'`, `'save'` or `'navigated'`. On Android that includes an `http(s)` download that fails after `DownloadManager` queued it (a 404, the network, a full disk), which the host now watches to its end. Without the prop the failure is still logged as a `[Pyreon] <WebView>` warning. `onError` is unchanged: it reports only the page's own load outcome. Dismissing the share sheet or the "save as" picker is not an error.

- Updated dependencies [[`e0b2624`](https://github.com/pyreon/pyreon/commit/e0b26243c81a6be00c279e96939713b21042bc2a), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`e6b9c0d`](https://github.com/pyreon/pyreon/commit/e6b9c0d5530019184a4e15e2935b65ca4ac1146a), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c)]:
  - @pyreon/compiler@0.56.0
  - @pyreon/native-runtime-swift@0.56.0

## 0.55.0

### Minor Changes

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`, `@pyreon/http` and `useFetch` now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web's error. Every lowered `@pyreon/http` endpoint request (`useFetch`, `useQuery`, `useMutation`, an awaited or fired call) runs through the client's `throwHttpErrors` check, a new outermost `PyreonHttpMiddleware` layer (`.throwHttpErrors` / `ThrowHttpErrors`), so `error.message` is `[Pyreon] <METHOD> <url> — HTTP <status>` with the URL redacted, named `ClientError` / `ServerError` / `HttpError`. `useFetch(url)` rejects with `[Pyreon] useFetch <url>: HTTP <status>`; its plain GET now goes through `PyreonHttp` on both targets (it used to read any status as data on iOS). `PyreonHttpMessageError` gains `name`, and `PyreonHttpResponse` gains `httpError(method:url:)`, `fetchError(url:)` and `isNoContent`. An awaited endpoint call or a mutation on a client with `use: [...]` middleware now lowers instead of staying web.
  - An answer without JSON follows the web path by path. On an endpoint `useQuery`, and on `@pyreon/feature`'s `useList` / `useById`, a 204 FAILS the query with TanStack's `<queryHash> data is undefined` (`PyreonQueryDataUndefined`), the hash emitted from the web key. On `useFetch(endpoint(…))` it settles with no data (the harness registers the request through the new `PyreonFetch.runAllowingEmpty`, whose fetcher returns no value for such an answer, so `refetch()` keeps working), and on a `useMutation` over an endpoint it succeeds with none (204 / 205 / 304 / empty body, as `.json()` resolves `undefined`).
  - `useQueryClient()` lowers: `qc.invalidateQueries({ queryKey, exact })`, the filterless `invalidateQueries()`, and `useMutation({ invalidates: [...] })` invalidate through `PyreonQueryCache` (new `invalidateQueries(_:exact:)` and `invalidateAllQueries()`) with the web's prefix semantics over the colon-joined native key: `exact: false` matches the key or a key continuing it with `:`, while the one-argument `invalidateQueries(root)` keeps its URL-root rule for endpoint invalidation. A key part the join cannot hold, another filter, and every other client method are refused by name; so is the wait for the refetches that an awaited or returned invalidation has on the web.
  - `q.error()?.message` on a `useQuery` now lowers to the error's message on both targets.

- [#4883](https://github.com/pyreon/pyreon/pull/4883) [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app type named like a name the Swift runtime spells bare (`Task`, `Error`, `Data`, `URL`, `Color`, `State`, `Group`, `Binding`, `Button`, `User`, `View`, `Text`, `Date`…) no longer breaks the iOS build. An iOS app compiles each dependency's `native/swift` sources into its own target, so such a type shadowed the runtime's name. The Swift emit now spells a user declaration with a reserved name `Name_` (a user `Name_` becomes `Name__`, so the two never collide), renames a type the compiler synthesizes with a reserved name (`interface Video { player: { … } }` no longer emits a `struct VideoPlayer`) (the first line of the emitted file lists each rename, and warnings keep the source spelling). The reserved list is generated from the shipped runtime Swift sources and the Swift stub surface. Kotlin is unchanged: generated code lives in its own package, and `pyreon-native build` now refuses a `--kotlin-package` that names a Pyreon runtime package (`com.pyreon.runtime`, `com.pyreon.router`).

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

- [#4788](https://github.com/pyreon/pyreon/pull/4788) [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android remote images now use Coil 3. A remote `<Image src="http…">` emits `import coil3.compose.AsyncImage` instead of `coil.compose.AsyncImage`, and the `create-multiplatform` Android template depends on `io.coil-kt.coil3:coil-compose:3.6.3` and `io.coil-kt.coil3:coil-network-okhttp:3.6.3` instead of `io.coil-kt:coil-compose:2.7.0`.

  Breaking for existing scaffolded Android apps that render a remote `<Image>`: in `android/app/build.gradle.kts`, replace `implementation("io.coil-kt:coil-compose:2.7.0")` with:

  ```kotlin
  implementation("io.coil-kt.coil3:coil-compose:3.6.3")
  implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
  ```

  The network artifact is required: Coil 3 has no HTTP fetcher by default, so without it an http(s) image renders nothing.

- [#4817](https://github.com/pyreon/pyreon/pull/4817) [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Follow `@pyreon/router`'s `useLoaderData()` accessor ([#4814](https://github.com/pyreon/pyreon/issues/4814)). `diagnose` explains the symptoms of code written for the old value-returning API: a destructure, `data.title` on the accessor, and a value read once in the body that goes stale. The `create-zero` templates and the zero docs read loader data as `data().field`.

  Native (PMTC): a bare signal, computed or `useLoaderData()` accessor passed to a component prop typed `() => T` is now wrapped in a closure (`C(d: { data })`), where it used to emit a Swift/Kotlin type error. `data.field` on the loader accessor and `useLoaderData<T>()()` (the accessor called where it is made) warn with the fix: bind it once and read `data().field`.

- [#4904](https://github.com/pyreon/pyreon/pull/4904) [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useBackgroundTasks()`: named deferred work from one shared source, run by each platform's own mechanism. `schedule(name, run)` runs a task once as soon as the platform allows, `schedulePeriodic(name, everyMinutes, run)` repeats it (clamped to 15 minutes on every target), `cancel(name)` unschedules, and `isScheduled(name)`, `runs` and `lastRun` are reactive. Scheduling a name again replaces the earlier task.

  - Android: WorkManager (unique one-off and periodic work per name). The task survives the app leaving the foreground; a run whose screen is not mounted is retried. The WorkManager edge is USE-gated: it lives in `native/kotlin-background`, declared under the new `pyreon.native.kotlinOptIn` field, and `pyreon-native wire` wires it, its artifact (`androidx.work:work-runtime`) and its R8 rule (keep the Room database constructor WorkManager opens by reflection) only into an app whose source uses `useBackgroundTasks`. An app that never calls the hook gets no WorkManager, no startup initializer and no keep rule.

  `pyreon-native wire --android-out=<dir>/pyreon-native.srcdirs` now also writes `pyreon-native.dependencies` (Maven artifacts) and `pyreon-native-rules.pro` (R8 rules) beside it, for the opt-in capabilities the app's source (`--app-source`, default `<app>/src`) uses. When the app uses one and its `build.gradle.kts` reads neither file, `wire` exits 2 and names the two blocks to add.

  Upgrade: nothing changes for an app that does not use `useBackgroundTasks`. An existing Android app (scaffolded before this release) that starts using it must add the two blocks a new app has in `android/app/build.gradle.kts`: in `dependencies { }`, read `pyreon-native.dependencies` and call `implementation(it)` for each line; in the release build type, `proguardFile("pyreon-native-rules.pro")` when the file exists. `wire` refuses the build with that instruction until it does.
  - iOS: tasks run in-process (the main queue, a run-loop timer) while the screen is shown and are cancelled when it goes away. BGTaskScheduler is not used, and the compiler says so with a named warning.
  - Web: idle time and an interval while the page is open, with a one-time development warning that the web has no background execution.

  The native compiler's Swift and Kotlin type-gate stubs gain `PyreonBackgroundTasks` and `PyreonPayments.connectStore`, and the Swift reserved-name list is regenerated for the new runtime types.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/http`'s `timeout` lowers to iOS and Android. An endpoint request carries the deadline the web gives it (the call's `timeout`, else the endpoint declaration's, else the client's, else the 30 s default; `false` for none), and a request that runs past it ends in the error state. Before, `timeout` was named and ignored, so native requests waited for the platform default.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A field read through a string-keyed record (`rec.fields.title` on a `useDatabase` record, or any `Record<string, string | number | boolean>`) lowers to a subscript on iOS and Android, with the value type's empty value for an absent key. It was emitted verbatim and failed both native builds with no warning. A record whose values have no empty value, and a component binding or prop named `body` (which collides with SwiftUI's `View.body`), are now named.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Press>` gains `onSwipeUp` and `onSwipeDown`: a vertically dominant swipe of at least 40 px/pt/dp, beside the horizontal pair. On the web the polyfill sets `touch-action` (`pan-x`, or `none` with a horizontal handler) so the browser does not take the drag as a scroll. On iOS the vertical branch rides the same high-priority `DragGesture` behind a vertical-dominance guard. On Android it is a second direction-locked detector, `detectVerticalDragGestures`. Device-proven on both platforms together with `<Gesture onRotate>` and the live pan, pinch and rotate values.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4899](https://github.com/pyreon/pyreon/pull/4899) [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Swift reserved-name list includes the chart engine's newest types, so an app type named like one of them is renamed instead of colliding.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition easing="spring" bounce={…}>`: a physical spring on every target, using the SwiftUI definition. `duration` is the spring's response and `bounce` (0 to 1, default 0) is how far it overshoots.

  - iOS emits `.spring(duration:bounce:)`.
  - Android emits `spring(dampingRatio = 1 - bounce, stiffness = (2π / response)²)`, which is the same spring.
  - The web runs a CSS `linear()` curve sampled from that spring, for as long as the spring takes to settle.

  A dynamic `bounce` is named with a warning and falls back to no overshoot.

  Also fixed: a `<Transition name="scale">` or any slide preset never imported its Compose `scaleIn` / `slideIn…` function, so the Android build failed with "Unresolved reference". The CLI now derives the import from the emit.

- Updated dependencies [[`db608bf`](https://github.com/pyreon/pyreon/commit/db608bfe7acf6bf34f1bf822859d32e6d249f874), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`03f914c`](https://github.com/pyreon/pyreon/commit/03f914c94984f933c3994754a20d133779f78c78), [`5e90897`](https://github.com/pyreon/pyreon/commit/5e90897abe9804227391e75442d55d97fb4c257f), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`d3bfe2f`](https://github.com/pyreon/pyreon/commit/d3bfe2f1e6be85202da5c6e8a8774626c9ac2906), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`8d91fc7`](https://github.com/pyreon/pyreon/commit/8d91fc76afc8f128c6d5345dbc934ded524b9e7a), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e)]:
  - @pyreon/compiler@0.55.0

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

- [#4048](https://github.com/pyreon/pyreon/pull/4048) [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Field multiline>` is a text area on the web, iOS and Android.

  Add `multiline` (and optionally `lines`, the number of visible rows, default 3) to a `<Field>` to get a multi-line text input. It lowers to `<textarea rows>` on the web, `TextField(axis: .vertical)` with `.lineLimit(lines, reservesSpace: true)` on iOS, and a `TextField` with `minLines`/`maxLines` on Android. On every target the field is exactly `lines` rows tall and scrolls past them, and Return inserts a newline. `lines` can be reactive.

  A text area has no keyboard `kind` and no `onSubmit`, so the types reject both on the multiline shape, and the native compiler warns by name if they reach it anyway. `multiline` selects a different control, so it must be a static value; a dynamic one warns and renders a single-line field.

  Fixed on Android: a plain single-line `<Field>` now passes `singleLine = true`. Material's `TextField` defaults to multi-line, so before this Return inserted a newline and long text wrapped onto more rows on Android only, while the web and iOS fields were one line.

- [#4065](https://github.com/pyreon/pyreon/pull/4065) [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createHttp({ use: [...] })` middleware now crosses to iOS and Android.

  Until now the client's `use` array was never read by the native compiler, so an endpoint call on a `use: [bearer(...)]` client lowered to a native request with no `Authorization` header, and a `retry()` client to one that never retried — on both targets, with no warning.

  A literal `use` array now lowers when its entries are statically readable: `bearer(() => useSession().store.token(), { crossOrigin })`, `retry({ limit, methods, statuses, network, respectRetryAfter, maxDelay })` and `logger({ production })` become a `PyreonHttpMiddleware` list that the `useFetch` and `useQuery` harnesses pass to `PyreonHttp.send(…, middleware:)`. Both runtimes apply it as an onion with the web's semantics — array order, the same full-jitter backoff and `Retry-After` handling, the same header replacement and `baseUrl` origin boundary — and a differential test runs the web middleware and both native runtimes on 28 shared scenarios. `forwardHeaders` lowers to nothing, as it does in a browser.

  Anything that cannot lower — `refresh`, `dedupe`, a custom middleware function, a `backoff` or `log` callback, a non-literal option, a token that reads a file-scope `signal()` — now keeps every call on that client on the web, with a warning naming the entry, instead of producing a request the web would never send. `useStream` refuses a client with middleware by name.

  On Android, `logger()` cannot see the app's `BuildConfig`; set `PyreonHttpPipelineEnv.debugBuild = BuildConfig.DEBUG` at startup to silence it in release builds.

- [#4064](https://github.com/pyreon/pyreon/pull/4064) [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Canvas>` vector-drawing primitive ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Canvas width height>` is a fixed-size, clipped drawing surface. Its children are the shape primitives `CanvasRect`, `CanvasCircle`, `CanvasLine`, `CanvasPath` (full SVG path data, arcs included) and `CanvasText`, with `fill` / `stroke` / `strokeWidth` taking a colour token or a `#hex` literal. Shapes are ordinary JSX children, so `<For>`, `<Show>` and signal-driven props work inside a canvas.

  On the web each shape is an absolutely positioned `<svg>` layer. On iOS the canvas is `PyreonCanvas` (a clipped `ZStack` of SwiftUI `Path`s, with a runtime SVG path parser). On Android it is `PyreonCanvas` (a clipped `Box` of Compose `Canvas` layers, using androidx's `PathParser`).

- [#3962](https://github.com/pyreon/pyreon/pull/3962) [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: components compile however they are declared, and props destructuring lowers. Before this, only `function App()` / `export function App()` became a native component, and the other common spellings failed with no warning:

  - `export default function App()` emitted nothing at all;
  - `const Card = (props: P) => …` became a closure or a prop-less helper that `<Card title="x" />` could not construct;
  - `const { title, count: n } = props` in a component body emitted `let __pyDestr0 = props`, a `props` that does not exist natively;
  - a destructured parameter with a rename or a default (`function Card({ title, size = 'm' }: P)`) declared no props at all.

  Arrow and function-expression components and default-exported components are now rewritten into the `function` declaration the compiler lowers, and each destructured prop reads its field (`size = 'm'` becomes `props.size ?? 'm'`). The emitted Swift and Kotlin typecheck. Shapes the rewrite cannot reproduce faithfully — an anonymous default export, an async or generic component, a component typed on its name (`const Card: FC<P>`), a rest element or nested pattern in the props — are refused with a named warning instead of compiling to code that does not build.

- [#4057](https://github.com/pyreon/pyreon/pull/4057) [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Field kind="date" | "time" | "datetime">` picks a date, a time or both, on the web, iOS and Android.

  The value is the zone-free wall-clock string an `<input type="date" | "time" | "datetime-local">` produces: `YYYY-MM-DD`, `HH:mm` (24-hour) or `YYYY-MM-DDTHH:mm`. `''` means no value. `min` and `max` take strings in the same format and bound what can be picked.

  On the web it renders the matching `<input>`. On iOS it is a `DatePicker`; on Android, Material 3's date picker and time picker dialogs. With no value the native field shows the placeholder (or the locale's date pattern), and a clear button returns it to `''`. Material's time picker cannot disable hours, so on Android a time bound is applied when the choice is confirmed.

  A static `min` or `max` that is not in the kind's format, or is not a real date, is ignored by a browser; the compiler drops it on iOS and Android too and names it. `min` after `max` is kept and named. `onSubmit` is not allowed on a date kind, because a picker has no keyboard submit.

- [#4154](https://github.com/pyreon/pyreon/pull/4154) [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript `Date` now works on iOS and Android. Before, `new Date(…)` was dropped with a warning, and every date method such as `d.getFullYear()` broke the native build.

  On native, a date is its epoch milliseconds: a number, or NaN for an invalid date. That is already how `Date.now()` and the `Intl` formatters represent it, and a `Date`-typed field or parameter becomes a number. New runtime functions (`pyreonDateFrom`, `pyreonDateMake`, `pyreonDateGet`, `pyreonDateTimezoneOffset`, `pyreonDateISO`) support:

  - `new Date(x)`, from milliseconds or an ISO date string;
  - `new Date(y, m, d, h, mi, s, ms)`, in local time, with the web's roll-over;
  - `Date.parse` and `Date.UTC`;
  - the local and UTC getters;
  - `getTime`, `getTimezoneOffset` and `toISOString`.

  Each follows the web's conventions: a 0-based month, Sunday = 0, and the device's time zone. Parsing accepts only the ISO date format, so other strings that browsers guess at give NaN.

- [#4134](https://github.com/pyreon/pyreon/pull/4134) [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `effect()` in a component body now runs on iOS and Android. Until now it was dropped with a warning.

  The body runs when the view appears. It runs again whenever a signal, computed, store field or prop it reads changes, through `.onAppear` and `.onChange(of:)` on iOS and a keyed `DisposableEffect` on Android. A returned cleanup function runs before each re-run and when the view goes away, and it can use the locals of the run that created it. The re-run triggers are read from the body ahead of time, so a signal read only in a branch that did not run still triggers a re-run. The body checks its own conditions again, so a guarded effect does the same work.

  An `onMount` whose cleanup uses a local from the mount body (`const id = setInterval(…); return () => clearInterval(id)`) now lowers the same way, running once. Before, its cleanup was dropped with a warning.

  `untrack(fn)`, `batch(fn)` and `signal.peek()` now lower on iOS and Android. Each lowers to what it evaluates to, because native has no dependency tracking or batching for them to control. Before, each was copied into the output as written, and the native build failed.

- [#4081](https://github.com/pyreon/pyreon/pull/4081) [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/elements` `<List>` lowers on iOS and Android. `<List data component itemKey>` becomes a Stack (with List's own layout props) of keyed rows rendering `component` per item, its fields spread onto the component's props; `valueName` passes a primitive item as that one prop. On Android the rows lay out in the Stack itself rather than in a `LazyColumn`, because a List is a plain flex container. `itemProps`, `wrapProps`, `wrapComponent` and a non-component `component` are warned by name. Before this, `<List>` was emitted verbatim and failed the native build.

- [#4757](https://github.com/pyreon/pyreon/pull/4757) [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Emitted Swift and Kotlin compile without warnings, and an indexed read the code tests for absence no longer traps natively.

  - **Behaviour fix:** `xs[i] ?? d`, `xs[i] === undefined` and `xs[i]?.x` on an array now read bounds-checked on both targets (`xs.indices.contains(i) ? xs[i] : nil` or the new runtime helper `pyreonAt(xs, i)` on Swift, `xs.getOrNull(i)` on Kotlin), so the guard runs instead of the subscript trapping first. A NUMBER index is absent unless whole and in range (`xs[0.5]`, `xs[NaN]`, `xs[Infinity]`), as on the web. A local `const v = xs[i]` tested later becomes optional only when every use of that binding (resolved by scope) is an absence test or flow-narrowed (an early-exit guard, `if (v !== undefined)`, the matching ternary branch); `let v = xs[i]; if (v === undefined) v = d` folds to `xs[i] ?? d`; any other use keeps the plain read it compiled to before and gets a named warning.
  - `Number(n)` over a number is the documented int→double conversion: `Double(n)` / `(n).toDouble()` over an integer, the identity over a Double. Before it fell into the string lowering (`(Double(n) ?? 0)` on Swift, a compile error on Kotlin).
  - `NaN`, `Infinity` and `Number.NaN` / `POSITIVE_INFINITY` / `NEGATIVE_INFINITY` / `MAX_VALUE` / `MIN_VALUE` / `EPSILON` lower to the Double constants; they used to be emitted verbatim and failed to compile.
  - Warnings removed from every emit: an unused loop variable is bound as `_` (Swift); a `const` is no longer emitted `var` because a same-named binding elsewhere was reassigned (mutability is now resolved through block scopes); a keyword argument label is written bare (`Mark(repeat: true)`); Kotlin no longer converts a value already known to be a Double or Long (`.toDouble()` / `.toLong()`).
  - Integer arithmetic in a callback whose parameters are now typed goes through the overflow-safe helpers, as integer arithmetic elsewhere already did (`x * 2` → `pyreonMul(x, 2)` in, for example, `xs.map((x: number) => x * 2)`).
  - `x ?? null` over a non-optional `x` emits `Optional(x)` on Swift and `x` on Kotlin (a declared optional type is kept: `val m: String? = n`).
  - **Visible on iOS / Android:** number formatting follows the web where a value's type was a `Double` alias or narrowed in a ternary: `String(v === undefined ? 0 : v)`, templates and `+` concatenation print `2`, not `2.0`. Native charts change with it: generated chart-engine labels that printed `2.0`, tick labels like `10.0`, and colours like `rgba(255.0, 0.0, 0.0, 0.5)` now print `2`, `10` and `rgba(255, 0, 0, 0.5)`, exactly as the web chart does.
  - Swift: `v === undefined ? v : f(v)` where `f` returns an optional no longer turns `f`'s own `undefined` into `v`.
  - Kotlin: a top-level function passed as a value is a function reference (`::measure`).
  - Swift: a `try` whose body cannot throw drops its unreachable `catch`.
  - A warning for a tested indexed read that stays a plain subscript names the file and line, one per binding.
  - Inference: calls through a function-typed parameter or an annotated local arrow, a `let x: Double` declared without an initializer, a ternary of a struct and an object literal of that struct, annotated arrow parameters, and `Math.abs` / `min` / `max` over `Double`-alias values are now typed.
  - The generated chart engine is regenerated with all of the above (and its counting loops replaced by `Number(n)`); `PyreonChartCanvas.swift` uses the two-parameter `onChange(of:)`. The Swift runtime packages build and the generated Kotlin engine compiles with zero warnings, locked by `native-chart-engine-generated.test.ts` (kotlinc's CLI does not report unused or never-mutated variables, so the Kotlin side covers what kotlinc reports); the engine functions whose source changed run the same on the web, Swift and Kotlin (`native-chart-engine-execution-parity.test.ts`).

- [#4062](https://github.com/pyreon/pyreon/pull/4062) [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Gesture>` primitive and transform props ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Gesture onPan onPinch onRotate>` reports continuous gestures with cumulative values (`dx`/`dy`/`x`/`y`, `scale`/`centerX`/`centerY`, `degrees`) and a `start` / `change` / `end` phase. Pan, pinch and rotate run at the same time, and nothing is reported until the pointer passes the touch slop, so a button inside the region still receives taps. It lowers to pointer events on the web, simultaneous `DragGesture` / `MagnifyGesture` / `RotateGesture` on iOS (`PyreonGesture`), and one `pointerInput` loop on Android (`PyreonGesture`).

  Every primitive now accepts `translateX`, `translateY`, `scale` and `rotate`. Values can be signal reads and update in place: CSS `transform` on the web, `.offset` / `.scaleEffect` / `.rotationEffect` on iOS, `Modifier.offset` / `.scale` / `.rotate` on Android. The order is the same on every target (rotate, then scale, then translate).

  The native compiler now honours a closure parameter's declared type when it widens signals to `Double`, so `x.set(e.dx)` in a gesture handler no longer leaves `x` an `Int`.

- [#3960](https://github.com/pyreon/pyreon/pull/3960) [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: same-file custom hooks are inlined into the components that call them. A hook such as `function useMe(auth) { return useQuery(…) }` used to be skipped on iOS and Android ("return type couldn't be inferred"), because the hooks inside it lower to view state (`@State` / `remember`) that only exists inside a component. The compiler now puts the hook's body into each calling component, with arguments substituted for parameters and locals renamed under the caller's name, so every hook inside is recognised exactly as if written inline — and the emitted Swift and Kotlin are byte-identical to the inline form.

  Each call gets its own state, a hook calling another same-file hook is inlined through, and an object result is read by destructuring (`const { count, increment: bump } = useCounter(1)`). Shapes the lexical rewrite cannot reproduce faithfully — a top-level `if` or early `return`, an argument with a cost, a shadowed parameter, an async / generic hook — are refused with a named reason instead of being guessed at.

  A hook imported from a relative module (`import { useMe } from './hooks'`) is inlined the same way when the calling file is compiled from disk: its imports are added to the calling file (relative paths rebased), the types it names are copied, and a hook it calls from yet another file is inlined in turn. Before this, such a call was emitted unchanged with no warning and the native build failed on a function that does not exist natively; an imported hook that cannot be inlined (a module-level value it depends on, a name clash, a missing or unreadable module) is now always named.

  A type imported from a sibling module (`import type { Order } from './types'`) is copied into the importing file for native, with the types it names in turn, so its struct exists natively; a different same-named declaration in the importing file is refused by name.

  Re-exports are followed to the module that defines the hook — a barrel (`export { useMe } from './me'`, `export * from './hooks'`, nested barrels), a default export (named or anonymous, and `export { default as useMe }`), and an aliased export (`export { inner as useMe }`) — with a re-export cycle named rather than followed.

- [#4049](https://github.com/pyreon/pyreon/pull/4049) [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Inline global router guards now lower to iOS and Android. `beforeEach: [(to) => to.path !== '/admin']` (the most common way to write one) used to be dropped with a warning, leaving that navigation ungated natively. It now becomes a synthesized helper referenced like a named guard. The web guard shape maps too: `to.path` reads the target path and an unused `from` is dropped, for named and inline guards alike. A guard that cannot lower (one reading `to.params`, `to.query` or `from`, returning a redirect, async, or capturing a component local) is warned by name and dropped whole. The Swift and Kotlin validation stubs now declare `beforeEachGuards` / `afterEachHooks`, so guard emits are compiled in the gates rather than only string-matched.

  A route table the compiler cannot read no longer fails silently. One unreadable route costs the router its whole dispatch, since the compiler never emits a partial table, and that used to happen with zero warnings, rendering only the home page on both targets. The common trigger was `path: SOME_CONST`. A module-level string constant now resolves for `path` and `redirect`, and every remaining bail names the route and the reason.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native integer arithmetic gives the web's results. An integer `+ - *` that left the 64-bit range crashed iOS and wrapped silently on Android; it now gives the web's value, exactly up to 2^63 and saturated beyond. Integer `% 0` no longer crashes (it is 0, NaN's integer value). Bitwise operators are 32-bit as on the web (`3 << 31` is -2147483648), and `>>>` and `~` now lower. `Math.max(...xs)` / `Math.min(...xs)` return ±Infinity for an empty list, so their result is a Double on both targets.

- [#4050](https://github.com/pyreon/pyreon/pull/4050) [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Intl.DateTimeFormat`, `Intl.NumberFormat` and `toLocaleString` now work on iOS and Android.

  `new Intl.DateTimeFormat(locale, options).format(ms)`, `new Intl.NumberFormat(locale, options).format(n)`, `n.toLocaleString(locale, options)` and `new Date(ms).toLocaleDateString / toLocaleTimeString / toLocaleString(…)` lower to new runtime formatters: `PyreonDateTimeFormat` and `PyreonNumberFormat`, built on Foundation on iOS and `android.icu` on Android. A formatter can be bound to a `const` (in a component or at module scope) or used inline. The locale, the time zone, the currency and the digit counts can be runtime values. On native a date is its epoch milliseconds, so `format` takes `Date.now()`, a number, or `new Date(ms)` written at the call.

  Supported options: `dateStyle`, `timeStyle`, `timeZone`, `weekday`, `year`, `month`, `day`, `hour`, `minute`, `second`, `hour12`, `hourCycle` and `timeZoneName` for dates. For numbers: `style` (decimal, currency or percent), `currency`, `currencyDisplay` (symbol, code or name), `minimumFractionDigits`, `maximumFractionDigits`, `minimumIntegerDigits` and `useGrouping`. Component options become the same ICU skeleton V8 builds, so the native platform picks its pattern the way the web does. Numbers round half away from zero, as on the web. Every other option, `Intl` member and formatter method gets a named warning.

  The output agrees with the web except where each platform's locale data differs. On iOS it matched Safari's `Intl` on all 350 cases of the differential table. A curated set of cases matches Chrome/Node exactly on both platforms.

  `n.toLocaleString()` with no arguments used to emit a plain `String(n)` with a warning. It now formats with the device locale, as on the web.

  `toLocaleString()` on a non-number follows the web too: a string is returned unchanged and a boolean becomes `"true"` / `"false"`. On an array or an object it gets a named warning rather than a number format.

- [#4101](https://github.com/pyreon/pyreon/pull/4101) [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `JSON.parse` now lowers to iOS and Android. It decodes into the type the source names — `JSON.parse(s) as T`, `const x: T = JSON.parse(s)`, or the return type of a helper that returns it — through the new runtime `PyreonJSON.parse` (Swift `JSONDecoder`) and `PyreonJson.parse` (kotlinx-serialization, unknown keys ignored as on the web). It throws on malformed input, so it rides the `try`/`catch` lowering. An untyped call or a reviver argument is named in a warning instead of being guessed. The native decode is stricter than the web: input whose shape does not match the type throws.

- [#4053](https://github.com/pyreon/pyreon/pull/4053) [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a `Map` whose values are structs now lowers to a native dictionary on Swift and Kotlin instead of warning. `new Map<string, Todo>()` (with `Todo` declared as a `type` / `interface` / string-literal union in the same file), the group-by `Map<string, Todo[]>`, and the index-by idiom `new Map(todos.map((t) => [t.id, t]))` all typecheck on both toolchains — the index-by form lowers to Swift `Dictionary(…, uniquingKeysWith:)` / Kotlin `associate { … }.toMutableMap()`, last value wins as in JS. Inline-object and imported value types, non-scalar keys, and index-by pairs with an anonymous object value still warn by name. Also fixes a key mis-emit on enum-valued maps: `m.get('a') === 'done'` emitted the key as an enum case (`m[.a]`).

- [#4155](https://github.com/pyreon/pyreon/pull/4155) [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A module-level `signal()` or `computed()`, which holds state shared by the whole file, now works on iOS and Android. Before, it was skipped with a warning ("these belong inside a component"), and every read of it broke the native build.

  Each file gets one observable singleton: an `@Observable` class on iOS and an `object` backed by `mutableStateOf` on Android. Store state uses the same shape, so every component that reads the value re-renders when it changes. Components, handlers, helpers and the state's own computeds all read and write through the singleton, and a local with the same name takes precedence. The singleton's name includes the file's suffix, so two files never collide.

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

- [#4085](https://github.com/pyreon/pyreon/pull/4085) [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Component-scope destructuring now lowers nested patterns (`const { user: { name } } = profile()`), array holes (`const [, second] = xs()`) and a trailing array rest (`const [head, ...tail] = xs()`, lowered as `.slice(1)`) on iOS and Android. Each binding becomes a path read off one container, the same IR the explicit forms produce. An object rest, a default, and a nested pattern over a hook result (whose fields are signal accessors) still warn by name.

- [#4039](https://github.com/pyreon/pyreon/pull/4039) [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The cleanup function returned from `onMount` now runs on iOS and Android when the view goes away: SwiftUI `.onDisappear`, Compose `DisposableEffect`'s `onDispose`. It used to be stripped with a warning, so a subscription opened on mount was never closed natively.

  A cleanup that reads a variable declared inside the mount body is still reported and not emitted. On the web the returned closure captures it, but native runs mount and unmount as separate hooks, so keep that value in a signal instead.

- [#4145](https://github.com/pyreon/pyreon/pull/4145) [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Map`, `Set` and `Record` now keep insertion order on iOS, as they do on the web and on Android.

  Swift's `Dictionary` and `Set` order entries by a hash that changes on every launch. So the same `Record` rendered in a different order each time, and `Object.keys(r)` changed between runs. The iOS output now uses new runtime types, `PyreonMap` and `PyreonSet`. They use the same syntax as `Dictionary` and `Set`, and keep the web's rules:

  - setting an existing key keeps its position;
  - deleting a key and adding it again moves it to the end;
  - a string-keyed map stringifies as a JSON object in insertion order.

  Also new on both targets:

  - `m.keys()` and `m.values()` now lower. Before, they were copied into the output as written and did not compile.
  - `Object.keys(r)` and `Object.values(r)` on a map now lower. Before, they produced an empty array.
  - `new Map(other)` now copies a map.

- [#4133](https://github.com/pyreon/pyreon/pull/4133) [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript globals in native code now either lower correctly or are named, instead of compiling with no warning and failing the native build.

  - `parseInt`, `parseFloat` and `Number(text)` follow the web's rules on both targets, through new runtime functions `pyreonParseInt`, `pyreonParseFloat` and `pyreonToNumber`. A valid prefix now parses: `parseInt("3.5")` is 3 and `parseFloat("12px")` is 12 (both were 0 natively). `Number` trims whitespace and reads `""` as 0. A failed `parseFloat` or `Number` is `NaN`, as on the web (it was 0), and Swift prints it as `NaN`.
  - `isNaN(parseInt(text))` checks whether the parse failed. A native integer cannot be NaN, so a NaN test on an integer variable now warns.
  - `Number.isNaN`, `Number.isFinite`, `Number.parseInt`, `Number.parseFloat` and `isFinite` lower.
  - `a.localeCompare(b)` and `crypto.randomUUID()` lower.
  - `console.info`, `debug`, `warn` and `error` lower. On Kotlin, a `console.log` call with several arguments now compiles.
  - Any other browser global (`setTimeout`, `fetch`, `Promise`, `localStorage`, `window`, …) or JavaScript-only method (`toISOString`, `toPrecision`, …) that reaches the emitted Swift or Kotlin is now named in a warning that says what to use instead.

- [#4095](https://github.com/pyreon/pyreon/pull/4095) [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A rocketstyle `active:` (or `pressed:`) style on a `Button` or `Press` base now lowers to iOS and Android, driven by the platform's own press state: a `PyreonPressStyle` ButtonStyle reading `configuration.isPressed` on iOS, and a hoisted interaction source with `collectIsPressedAsState()` on Android. `hover` / `focus` blocks are named in a warning instead of being dropped as a "non-literal value".

- [#4061](https://github.com/pyreon/pyreon/pull/4061) [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native requests can now carry what the user entered ([#3978](https://github.com/pyreon/pyreon/issues/3978)).

  - `useMutation` lowers on iOS and Android. `useMutation<T>(endpoint.mutation())` and `useMutation({ mutationFn: (vars) => endpoint({ json: vars }) })` become a `PyreonMutation` container with `mutate`, `mutateAsync`, `reset` and `data` / `error` / `status` / `isPending` / `isSuccess` / `isError` / `isIdle`. Each request is built where `mutate` is called, so it carries the values of that moment. The latest call owns the state, and `onSuccess` / `onError` / `onSettled` run in TanStack Query's order at both layers. When the view goes away nothing is written and no callback runs; the request itself is not aborted. `invalidates`, `onMutate` and `retry` produce a named warning.
  - An endpoint awaited in an `async` event handler (`await signIn({ json: { email: email() } })`) lowers to the new `PyreonHttp.call`. A non-2xx rejects and ends the handler there; the failure is reported to the log instead of crashing the app on Android. A call that is not awaited is sent fire-and-forget. Reading the awaited value has no decode type natively and gets a warning pointing at `useMutation<T>`.
  - Endpoint calls accept runtime values: a `json` body (serialized byte for byte like the web's `JSON.stringify`), header values, and query values. Query values are serialized at request time by the new `PyreonURL.query`, which matches the web's `buildQuery`.
  - `useFetch` and a `useQuery` `fetch` accept a runtime `body` (`JSON.stringify(draft)`).
  - Per-call headers now merge over an endpoint's declared headers, as the web does. Before, they replaced them. A number or boolean header value is sent as its string, and a `null` one removes the header.
  - A string body sent without a content type now gets `text/plain;charset=UTF-8`, the Fetch standard default. Before, iOS, Android and the web each sent something different.

- [#3959](https://github.com/pyreon/pyreon/pull/3959) [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a request header value may now be any string expression, not just a literal, in `useQuery`'s `queryFn` fetch and in `useFetch`'s `init.headers`. It is evaluated each time the request is built, which is what lets a signed-in iOS / Android app send `Authorization: Bearer <token>`. In `useQuery` that is inside the harness on every run; with the user in the `queryKey`, a sign-in refetches with the new token, exactly as on the web.

  A value typed as possibly `null` is refused with a warning naming the fix (`?? ''`): native headers cannot be optional, and the web would send the literal text `null`. A non-string value is refused the same way. `useQuery` used to drop any non-literal header value with no warning at all; every value that does not cross is now named. The plugin API gains `classifyHeaderValue`, `headerValueProblem` and `sendableHeaderExprs`, so the two hooks share one rule.

- [#4102](https://github.com/pyreon/pyreon/pull/4102) [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A schema's `.parse(x)` now lowers to iOS and Android when called on a top-level binding (`const Pet = s.object({ … })`, or `zodSchema(z.object({ … }))`). It calls the emitted struct's own `parse`, which returns the validated value or throws, and goes through the same `try`/`catch` handling as a throwing helper: `try` inside a `try` block or a helper that becomes `throws`, and `try!` plus a "terminates the app" warning where nothing catches it. Before, the call was only warned about.

  Plugins can now declare a synchronous throwing expression with `ExprEmitter.throwsSync`, which gives it that handling.

  On Swift, `PyreonSchemaError` now reads as text (`Field 'sku' violated constraint 'min length 1'`), matching the message Kotlin's error already carried. The message is not the web validator's text. An inline schema's `.parse(x)` and `.parse` on a `discriminatedUnion` binding still warn by name.

- [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `<Select>` primitive: choose one value from a list with each platform's own picker.

  ```tsx
  <Select
    value={fruit()}
    options={[{ value: 'apple', label: 'Apple' }]}
    onChange={(v) => fruit.set(v)}
    placeholder="Pick a fruit"
  />
  ```

  On the web it renders a `<select>`. On iOS it lowers to `PyreonSelect`, a menu-style `Picker`. On Android it lowers to `PyreonSelect`, a Material 3 `ExposedDropdownMenuBox`. `options` is `{ value, label, disabled? }[]`, exported as the `SelectOption` type. `value` is the chosen option's value. `''`, or any value no option has, selects nothing and shows the placeholder. A disabled option is listed but cannot be chosen, and the placeholder cannot be chosen once something is. Every user choice goes through `onChange`.

  A list typed `SelectOption[]` is passed to the native runtime unchanged. A list of your own type is mapped to `SelectOption`, which reads `disabled` only when your type declares it. A type without `value` and `label` gets a named compiler warning.

  Also fixed: a signal write is now typed by the signal. `xs.set([{ value, label }])` used to build its objects from whichever declared struct matched their fields first. In a file that also imports `@pyreon/charts`, that was the chart engine's `PolarTick`, so the assignment did not compile.

- [#4055](https://github.com/pyreon/pyreon/pull/4055) [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Several dynamic rocketstyle dimensions now lower natively. A component with both `state` and `size` driven by signals used to warn and freeze every dimension at its first branch, so it never reacted on iOS or Android. Each point of the dimension product now resolves as a nested ternary, and the style connector folds that into one nested conditional value per property (Swift `cond ? … : …`, Compose `if (cond) … else …`, and a nested Compose `color` argument for Text).

  The same path makes an inline nested style ternary lower, where it used to be dropped: `style={a() ? (b() ? {…} : {…}) : {…}}`. A property present on only some leaves is still warned, as before.

- [#4059](https://github.com/pyreon/pyreon/pull/4059) [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add top-level navigation primitives: `<Tabs>` / `<Tab>` and `<Split>` ([#3983](https://github.com/pyreon/pyreon/issues/3983)).

  `<Tabs value onChange>` with literal `<Tab value label icon>` entries is a tab bar that keeps every visited tab mounted, so a tab's local state, typed text and scroll position survive switching away and back. On the web it is the WAI-ARIA tabs pattern (tablist, roving tabindex, arrow keys / Home / End) as a bottom bar below 600px and a side rail at 600px and wider. On iOS it lowers to `TabView(selection:)`, using the iOS 18 `Tab` API with `.sidebarAdaptable` where available. On Android it lowers to Material `BottomNavigation` below 600dp of window width and `NavigationRail` at 600dp and wider, the `useSizeClass()` breakpoint. A selection signal typed by a string-literal union lowers to the native enum.

  `<Split sidebar showDetail onBack>` is a list/detail layout: two panes on a wide window, one pane on a narrow one. On iOS that is `NavigationSplitView`, or on a compact width the detail pushed onto a navigation stack. Inside a `RouterProvider` it reuses the router's stack rather than nesting a second one. On Android, `BackHandler` routes the system back gesture to `onBack`.

  Both primitives are router-agnostic, like `<Link>`: the selection and the visible pane are your signals. The native tab bar is built at compile time, so a `<Tab>` produced by `<For>`, or one with a computed `value`, is dropped with a named warning.

- [#4136](https://github.com/pyreon/pyreon/pull/4136) [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `setTimeout`, `setInterval`, `clearTimeout` and `clearInterval` now work in iOS and Android code. Before, each was copied into the Swift or Kotlin output as written, and the native build failed with no warning from the compiler.

  They lower to a new runtime type, `PyreonTimers`, which behaves like the web. Callbacks run on the main thread. Ids are positive and never reused, so you can keep one in a signal and clear it later. Clearing an id that already fired or never existed does nothing. A timeout is forgotten once it has run. An interval keeps running until you clear it. On iOS, timers keep firing while the user scrolls.

- [#4063](https://github.com/pyreon/pyreon/pull/4063) [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Toaster />` now shows toasts on iOS and Android the way the web does: a screen-anchored overlay that takes no layout space and stays visible across navigation.

  - **Android:** the Toaster rendered nothing before. A `<RouterProvider>` whose routes were known replaced all of its children with the route dispatch, so every sibling of `<RouterView />` (a header, a nav bar, the Toaster) was dropped with no warning. Children now emit as written, and `<RouterView />` becomes the dispatch wherever it sits.
  - **iOS:** toasts were an inline stack in the NavigationStack's root, so they pushed the layout and were hidden on every pushed screen. They now live in a pass-through overlay window.
  - **iOS router:** the same class hit every sibling of `<RouterView />` (a header, a nav bar): they sat in the NavigationStack's root and were covered by any pushed screen. The RouterView alone now becomes the navigation stack, its siblings render around it, and the router is provided to the whole tree so a sibling can still navigate. A lone `<RouterView />` emits exactly as before.
  - **Both:** cards follow the web stylesheet (white card, colored accent per type, error and warning announced with priority), animate in and out, and carry a dismiss button unless the toast was created with a literal `dismissible: false` (lowered from `toast()`'s options; `PyreonToastItem` and `add` gain a defaulted `dismissible`). `<Toaster>`'s literal `position`, `max`, `gap`, `offset` and `duration` props are honoured; a dynamic or invalid value is warned by name and keeps its default.
  - **Compiler:** a negative number literal (`offset={-4}`) now counts as static for every lowering that needs a literal, instead of reading as dynamic.

- [#4100](https://github.com/pyreon/pyreon/pull/4100) [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `throw` and `try`/`catch`/`finally` now lower to iOS and Android in helper, handler and computed bodies, where they previously warned and were dropped. Kotlin maps them one-to-one. Swift marks a helper that lets an error escape `throws`, along with every helper that calls it without catching, and marks each call `try`. `finally` runs as a `defer`. An error that nothing catches in a closure that cannot throw, such as an event handler, terminates the app on both native targets instead of being reported as on the web, and the compiler names that position in a warning.

- [#4146](https://github.com/pyreon/pyreon/pull/4146) [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript `enum` declarations now work on iOS and Android. Before, they produced no code, so every `Filter.Done` that used one broke the native build.

  - A string enum (`enum Filter { All = 'all', Done = 'done' }`) becomes a native enum, the same way the union `type Filter = 'all' | 'done'` does.
  - A numeric enum (`enum Dir { Up, Down = 5, Left }`) becomes a number, and each member keeps the value it has on the web (`Dir.Left` is 6).

  A few cases still warn and are not compiled: an enum that mixes strings and numbers, a member whose value is computed, and a reverse lookup such as `Dir[0]`.

- [#4149](https://github.com/pyreon/pyreon/pull/4149) [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useDocumentVisibility()` now lowers to SwiftUI and Compose instead of failing the native build. It reads a new `visibility` getter on the same lifecycle container `useAppState()` uses: `"hidden"` once the app is backgrounded and `"visible"` otherwise, including while merely inactive, as an unfocused browser tab is still visible. The container is started on appear on iOS and installed by `rememberPyreonAppState()` on Android, so the value no longer sits at its initial state.

- [#4166](https://github.com/pyreon/pyreon/pull/4166) [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useKeyboard(key, handler)` now lowers to SwiftUI and Compose instead of failing the native build. It becomes the same hardware-keyboard binding `useHotkey` produces: a hidden zero-size button with `.keyboardShortcut` on iOS, and a focusable `onPreviewKeyEvent` handler on Android. The key must be a literal, the handler inline, and a native binding fires only when the key is pressed with no modifier. `event: 'keyup'`, `target`, a handler that reads the event, and an uppercase letter (Shift+letter on the web) are named warnings that drop the binding, not silent differences.

  The key-name maps, the event-suppression rule and the SwiftUI/Compose emit now live in the compiler (`keyBindingDecl`, exported from the plugin API) and are shared by `@pyreon/hotkeys` and `@pyreon/hooks`, so the two cannot disagree about what a key is. The `useHotkey` output is unchanged.

- [#4158](https://github.com/pyreon/pyreon/pull/4158) [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `usePrevious()` and `useUpdateEffect()` now lower to SwiftUI and Compose instead of failing the native build.

  `usePrevious(() => x)` becomes an optional state that starts empty and takes the old value on every change of `x`, through SwiftUI's two-argument `.onChange(of:)` on iOS and a keyed `LaunchedEffect` plus a remembered snapshot on Android. `useUpdateEffect(() => x, (next, prev) => …)` uses the same observers and, like the web hook, skips the first run. The source must be an expression-body getter and the callback inline; a callback that returns a cleanup function is a named warning that drops the hook, not a silent drop.

- [#4165](https://github.com/pyreon/pyreon/pull/4165) [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useReducedMotion()` now lowers to SwiftUI and Compose instead of failing the native build. iOS reads `UIAccessibility.isReduceMotionEnabled` and observes its change notification; Android reads the "Remove animations" (animator duration scale) setting and observes it through a `ContentObserver` delivered on the main looper. Both seed from the current setting, so a screen opened while it is already on does not render motion first.

  A bare call of a service container now has a declared value type (`callReadType`), so `'Online: ' + net()` and `'Reduced: ' + motion()` convert the Bool/String correctly instead of emitting a raw `String + Bool` that swiftc rejects. This also fixes the same latent defect for `useOnline`, `useAppState` and `useDocumentVisibility`.

  The Kotlin smoke test for `PyreonAppState.visibility` (added with `useDocumentVisibility`) was never called from `main()`, so it type-checked but did not run; it is wired in now and verified to fail when the runtime is wrong.

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

- [#4702](https://github.com/pyreon/pyreon/pull/4702) [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-tab back stacks are a value the app imports, so the tab engine (stacks, history stamps, tab planning) is bundled only by apps that use tabs: about 440–480 B gzipped off the initial JS of every routed app without tabs (measured on hn-clone, ui-showcase and collab-board).

  Breaking (`@pyreon/router`): `createRouter({ tabs: [...] })` is now `createRouter({ tabs: routerTabs([...]) })`, with `routerTabs` exported from `@pyreon/router`. The tabs themselves (`{ name, root }`) and every router method (`activeTab`, `selectTab`, `tabStack`, `withTab`) are unchanged. A plain array throws at `createRouter` with the fix in the message.

  Breaking (`@pyreon/native-compiler`): PMTC lowers `tabs: routerTabs([...])` exactly as it lowered the array before; a bare array is now refused with a warning naming the fix, matching the web router.

  `@pyreon/primitives` (`<Tabs router>` dev warning), `@pyreon/compiler` (the `selectTab` diagnose fix) and the `@pyreon/router` docs show the new form.

  Upgrade: codemod router-tabs-function

- [#4483](https://github.com/pyreon/pyreon/pull/4483) [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS output now states the cross-platform defaults instead of SwiftUI's own, so the same source looks the same on iOS as on the web and Android. This changes the generated Swift of every app:

  - `<Stack>` / `<Inline>` without `align` emit `VStack(alignment: .leading)` / `HStack(alignment: .top)` (web flex `stretch`, Compose Start / Top). Rows no longer centre and unequal columns no longer stagger.
  - `<Scroll>` puts its content in a leading-aligned stack pinned to the leading edge (a top-aligned row when horizontal).
  - Routed screens (the home route, tab roots and every `navigationDestination`) are pinned top-leading instead of centred in the screen.
  - `<Button>` with no variant or `primary` draws `.buttonStyle(.borderedProminent)` (a filled button, as on the web and Compose) instead of a text link; `ghost` is `.borderless` (tinted text, like Compose `TextButton`).
  - `<Field>` draws `.textFieldStyle(.roundedBorder)` (text, password, the `kind` ternary and multiline).

  A `<Button>` or `<Field>` whose `background` prop or `style` draws its own background or border keeps the app's look and gets no system chrome, as on the web. `<Press>` stays chrome-less. Compose output is unchanged.

- [#4052](https://github.com/pyreon/pyreon/pull/4052) [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` now hosts a whole web flow on iOS and Android: the page gets the browser chrome it would get in a browser, and the view can fill the screen.

  Browser chrome ([#3982](https://github.com/pyreon/pyreon/issues/3982)). The Android host had no `WebChromeClient`, so a hosted page's `<input type="file">` never opened a picker, `navigator.geolocation` was never answered, `alert()` / `confirm()` / `prompt()` showed nothing, and `getUserMedia` was denied. The iOS host had no `WKUIDelegate`, so the dialogs were dropped and `window.open` / `target="_blank"` did nothing. Both now answer all of them: the system file chooser (on Android the document picker, or the camera for `capture`), native dialogs titled with the page's host, a per-site prompt for location / camera / microphone followed by the runtime permission, and `http(s)` / `mailto` / `tel` / `sms` links from `window.open` / `target="_blank"` handed to the system browser instead of replacing the hosted page. Location, camera and microphone are only granted when the app declares them (Info.plist usage string, AndroidManifest permission); an undeclared one is refused, and Android logs the entry to add. The `create-multiplatform` scaffold now declares the FileProvider the camera writes through, and lists the permissions and usage strings commented out.

  Sizing ([#3956](https://github.com/pyreon/pyreon/issues/3956), item 5). An unsized `<WebView>` is now the `<iframe>` default on every target: full width and 150 high. iOS used to fill whatever a stack offered while Android was 150dp, and the web filled a sized container. The new `grow` prop takes the free main-axis space of the parent `<Stack>` / `<Inline>` (Compose `Modifier.weight(1f)`, a greedy SwiftUI frame, `flex: 1 1 150px` on the web) and fills a non-stack parent. Inside a `<Scroll>` there is no free space, so the compiler drops `grow` with a named warning. `<CodeWebView>`, `<RichTextWebView>` and `<FlowWebView>` forward `grow` too.

  Breaking for apps that relied on the old defaults: on iOS an unsized `<WebView>` in a stack is no longer stretched to fill it, and on the web the iframe no longer has `height: 100%`. Add `grow` where a web view should fill its parent.

### Patch Changes

- [#3954](https://github.com/pyreon/pyreon/pull/3954) [`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android: `useFetch` and `useQuery` requests with a method, headers or a body now work with no setup. They used to throw `NoExecutor` in any app that did not call `PyreonHttp.install(PyreonHttpOkHttp)` itself, and a scaffolded app does not. The generated code now passes the bundled OkHttp executor as a fallback (`PyreonHttp.send(request, fallback = PyreonHttpOkHttp)`); an installed executor still wins. The fallback is a direct reference rather than reflection, so R8 keeps it in minified release builds.

- [#3950](https://github.com/pyreon/pyreon/pull/3950) [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/auth` now runs on iOS and Android from shared source.

  - **`useOidc({ issuer, clientId, redirectUri, nativeRedirectUri })`** is a reactive OIDC sign-in with the same surface on web, iOS and Android. Every member is read as a call (`status()`, `subject()`, `claim(name)`, `accessToken()`, `expiresAt()`, `error()`), and the status spellings and error codes are identical on all three targets.
    - On the web it is `createAuth` with browser defaults: pending sign-ins in `sessionStorage` (new `sessionStorageFlowStore`), and the callback completed automatically on the redirect page, with the code removed from the address bar and history first.
    - On iOS and Android the compiler lowers it to the native session container `PyreonOidcAuth` (the package now ships a native plugin, `@pyreon/auth/native-plugin`):
      - the system browser (`ASWebAuthenticationSession`, or an Android Custom Tab) with S256 PKCE, state and nonce;
      - the code exchange, and ID-token verification against the provider's keys (RS256 / ES256);
      - refresh, and provider logout;
      - the session kept in the Keychain / Keystore, so the app stays signed in across relaunches.
    - Android apps declare `PyreonAuthActivity` and `PyreonAuthRedirectActivity` in their manifest (see the README).
  - **Cross-target parity is enforced:** a shared set of signed test tokens (`native/tests/vectors.json`) must get the same verdict and error code from the web, Swift and Kotlin verifiers.
  - **Fixes found while building that parity:**
    - JWS segments are now decoded as strict, canonical base64url everywhere. `atob` accepted whitespace, `+`, `/` and `=`, so a token's signature segment could be re-encoded without invalidating it.
    - The web verifier imports only a key's material. A published key carrying `"alg": ""` was rejected on the web while the native verifiers accepted it.
    - A token's `kid` and `nonce` must be strings, one explicit rule on all targets rather than JavaScript truthiness.
    - A failed request is now reported as `network_error` on every target (it was `unknown` on the web).
  - **Native auth requests refuse redirects,** as the web's `redirect: 'error'` does.
  - **The web-only package list** in `@pyreon/native-compiler` no longer includes `@pyreon/auth`.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the runtime dependency floors to the latest releases: oxc-parser 0.159, vite 8.3.8, TanStack Query 5.107, TanStack Virtual 3.19, TipTap 3.34, shiki 4.6, axe-core 4.14.1, magic-string 1.4.5, and the unified/mdast helpers. No API changes.

- [#4628](https://github.com/pyreon/pyreon/pull/4628) [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs now state the real count of `@pyreon/document` output formats (20) everywhere, and the native compiler's `Date` notes match what it does.

  The `@pyreon/document-primitives` description and README still said "14+ formats". The doctor's doc-claims gate now refuses the "N+" form of every count claim it checks, not only the claims that listed a hedge pattern, and it reads the document-primitives README and `llms-full.txt` too. The native compiler's warning for an unsupported `Date.*` static now names `Date.parse` and `Date.UTC` as supported, since both lower.

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#4500](https://github.com/pyreon/pyreon/pull/4500) [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: the verbatim-call scanner's comment skipping is its own function. Behaviour is unchanged.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/feature`'s CRUD hooks now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web helper's error, `PyreonHttpMessageError`: `error.message` is the body's non-empty string `message`, else `<METHOD> <url> failed: <status>`, plus `status` and the JSON text of a truthy `errors`. Every lowered request runs through a new `.reject` / `Reject` HTTP middleware that builds it.
  - A 204 on `useCreate` / `useUpdate` resolves with no data (status `success`, `data` absent) instead of failing to decode. `PyreonMutation` gains `orEmpty` entry points (`mutate(_:orEmpty:)`, `mutateAsync(_:orEmpty:)`; Kotlin `runOrEmpty` / `runAsyncOrEmpty`) whose callbacks receive the optional value, so read the `onSuccess` data and an awaited `mutateAsync` result with `?.`.
  - A record missing a schema field decodes that field to its `initialValues` default on Swift too, as Kotlin already did; Swift's synthesized decode used to fail the whole response.

  `<error>.message` on a value typed `Error` (`q.error()?.message`, an `onError` parameter) now compiles on both targets and reads the error's message. Swift's `PyreonHttpError` reads `HTTP <status>` there, as the Kotlin twin does.

- [#4036](https://github.com/pyreon/pyreon/pull/4036) [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useFilePicker().pick(accept)` limits which files can be chosen, on the web, iOS and Android.

  `accept` uses the `<input accept>` vocabulary: MIME types (`'application/pdf'`), wildcards (`'image/*'`) and extensions (`'.csv'`). On the web it sets the file input's `accept` attribute. On iOS each entry maps to a UTType: MIME types and extensions through UTType's own tables, wildcards to `.image` / `.movie` / `.audio` / `.text`. On Android it becomes the MIME types the system document picker takes. An entry a platform cannot resolve widens that pick to any file rather than hiding the file the user is looking for. Calling `pick()` with no argument is unchanged.

  Native pickers previously always opened with "any file", whatever the app asked for, and `pick([...])` did not compile on iOS or Android.

- [#3953](https://github.com/pyreon/pyreon/pull/3953) [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/head` now compiles for iOS and Android. A native app has no document `<head>`, so `useHead(...)` lowers to nothing and `<HeadProvider>` is transparent: shared source that sets a page title for the web build builds natively instead of failing on a web-only import. The head context and the server-render helpers have no native equivalent and still warn by name. New `./native-plugin` entry.

  `@pyreon/virtual` and `@pyreon/document` stay web-only, but their native warning now names the route: `@pyreon/virtual` points at `<Scroll>` with a lone `<For>` child (LazyVStack on iOS, LazyColumn on Android, verified by a regression spec that also compiles it on both toolchains, and by the existing warning for the nested shape Compose rejects at measure time), and `@pyreon/document` points at fetching the file from a server or handing it to the share sheet.

- [#4010](https://github.com/pyreon/pyreon/pull/4010) [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin validation daemon now starts when its build cache is on a different filesystem from the temp directory. Its server and stubs jars are built under `os.tmpdir()` and moved into the cache, and a plain rename cannot cross devices (`EXDEV`). On a cold CI cache that disabled the daemon with "server did not compile: EXDEV", which pushed every check back to one `kotlinc` process each. The jar is now copied into the cache directory and renamed there, which is still atomic.

- [#4683](https://github.com/pyreon/pyreon/pull/4683) [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin validation daemon now removes its spool directory and stops its JVM when the host process is interrupted (SIGINT, SIGTERM, SIGHUP), not only on a normal exit.

- [#4092](https://github.com/pyreon/pyreon/pull/4092) [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android: `disabled={…}` with an operator expression now compiles.

  Compose spells `disabled` as `enabled = !<expr>`, and `!` binds tighter than `==`, `&&`, `||` and `?:`. So `<Button disabled={tab() === ''}>` emitted `enabled = !tab == ""`, which applies `!` to a String and fails to build (`unresolved reference 'not' for operator '!'`). The same source built on iOS, where `.disabled(tab == "")` needs no inversion. The inversion is now parenthesised for anything but a bare read, on `Button`, `Field`, `Toggle` and `Press`.

  The Kotlin validation stub for `Modifier.clickable` now mirrors the real signature (`enabled`, `onClickLabel`, `role`, `onClick`). It took only `onClick`, so it rejected the correct `<Press disabled>` emit and that shape had never been compile-checked.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Press onSwipeLeft / onSwipeRight>` on Android now needs a 40 dp horizontal drag, as documented, instead of 40 raw pixels (about 13 dp on a 3x screen, so swipes fired three times as easily as on iOS). The emitted threshold is `40.dp.toPx()` inside `pointerInput`.

- [#4695](https://github.com/pyreon/pyreon/pull/4695) [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On Android the token padding props (`padding`, `paddingX`, `paddingY`) now sit inside a `style` background, as on iOS and the web. Compose applies a modifier chain outside-in, and the token props led the chain, so `<Stack paddingX={4} style={{ backgroundColor, borderRadius }}>` drew a tight pill with a transparent margin on Android and a padded pill everywhere else. Same cause, also fixed: a token `background` with a token `padding` had the padding outside the fill, a token `radius` clipped after the token `background` (so the fill was never rounded), and a `style` `width` excluded the token padding. The tokens are now the innermost layer on Android (`.clip().background().padding()` after the `style` modifiers), the reverse of the Swift chain.

- [#3977](https://github.com/pyreon/pyreon/pull/3977) [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component-local `async` function (`const shoot = async () => { await … }`) now lowers to a fire-and-forget `Task { … }` on iOS and `pyreonAsyncScope.launch { … }` on Android. It previously emitted a plain `func`/`fun`, which neither target lets `await` in — an uncompilable emit with no warning. An async function that returns a value, or a top-level async helper, is named in a warning instead of being mis-lowered.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native audit (`pyreon doctor --only native-audit`, MCP `validate`) no longer reports a string enum or a literal numeric enum as `native-unsupported-decl`: PMTC has lowered those since [#4146](https://github.com/pyreon/pyreon/issues/4146). It now asks the compiler's own enum classifier, so only the enums PMTC cannot lower (mixed string / number members, computed initializers, `declare enum`) are reported, with a fix that says how to make them lower.

- [#3966](https://github.com/pyreon/pyreon/pull/3966) [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a view helper with a BLOCK body now lowers. `const Row = (x: number) => { const label = …; return <Text>{label}</Text> }`, called as `{Row(1)}`, emitted a closure (`private let Row = { x in … }`) that neither `swiftc` nor `kotlinc` accepts — Kotlin dropped the body outright — while every call site rendered nothing. Only the expression-bodied form became a view function. The block body is now planned with the same planner block-bodied render callbacks use, so `const` locals, early-return `if`s, a final view and `return null` lower into `@ViewBuilder func Row(_ x: Int)` / `@Composable fun Row(x: Long)`, at file or component scope. A body with no view-builder shape (a loop, an assignment) keeps its named warning.

- [#4545](https://github.com/pyreon/pyreon/pull/4545) [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS now runs a `<Field>`, `<Toggle>` or `<Tabs>` change handler that does more than set the bound signal. With a bare signal as `value` (`<Field value={draft} onChangeText={…}>`) the Swift emit wrote SwiftUI's `$draft` projection and dropped the handler, so `onChangeText={(t) => { draft.set(t.trim()); edits.set(edits() + 1) }}` ran on Android and silently did not run on iOS. The `$draft` projection is now used only when the handler is absent or exactly `(v) => draft.set(v)`; any other inline handler goes through `Binding(get:set:)` and runs on every edit, as it does on Android and the web.

  The called read with exactly that setter, `<Field value={draft()} onChangeText={(t) => draft.set(t)}>`, is the same binding and now also emits `text: $draft` (it emitted an equivalent `Binding(get:set:)` before), so both spellings give the same SwiftUI.

- [#4059](https://github.com/pyreon/pyreon/pull/4059) [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<Button>` whose children are a text label (`Tapped {n}`) now lowers to one native Text on iOS and Android, built exactly as `<Text>` builds it. It used to emit one view per child: a Compose Button announced two fragments, and a SwiftUI Button label with several views was laid out per view instead of as one running label. Labels containing JSX (an icon plus text) keep one view per child.

- [#4267](https://github.com/pyreon/pyreon/pull/4267) [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two emit bugs that compiled with no warning ([#4251](https://github.com/pyreon/pyreon/issues/4251)):

  - A `catch` written without a binding no longer shadows your own identifiers. Swift bound a bare `catch`'s error to an implicit `error`, so a signal named `error` assigned in the catch body failed `swiftc` ("cannot assign to value: 'error' is immutable"); it now emits `catch _`. Kotlin's generated binding (`pyreonCaught`) is now named clear of every identifier the catch body uses.
  - A timer started directly in a component body (`const id = setInterval(fn, ms)`, `let t = setTimeout(…)`, or a bare `setInterval(fn, ms)`) now starts once, when the view mounts, as on the web. It used to run on every SwiftUI body evaluation / recomposition, starting a new timer each time, and on Swift a later `clearInterval(id)` cleared a freshly started timer instead of the running one. A timer nested inside another body value now warns by name.

- [#3996](https://github.com/pyreon/pyreon/pull/3996) [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component-body `let` that a closure reassigns (`let hits = 0; const bump = () => { hits++ }`) now lowers to `@State` / `mutableStateOf` state. It previously emitted an immutable `let`/`val` that Swift could not see from the helper function and Kotlin refused to reassign, with no warning.

- [#4500](https://github.com/pyreon/pyreon/pull/4500) [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal refactor: the Kotlin emitter's plugin statement hook is a named function. Emitted output is unchanged.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a struct field typed `Date` now decodes from the web's ISO string and encodes back to it.

  A `Date` is still its epoch milliseconds (a `Double`) in emitted logic. Before this fix, a decoded struct with a `Date` field failed the whole decode on iOS and Android when the JSON held the ISO string a server sends. `JSON.stringify` wrote the milliseconds.

  The field is now declared with an ISO-string codec:
  - Swift: the `@PyreonISODate`, `@PyreonOptionalISODate` and `@PyreonISODates` property wrappers.
  - Kotlin: `@Serializable(with = PyreonDateSerializer::class)` and its list twin.

  The codec covers a `Date` field, an optional `Date` field and a `Date[]` field. A `Date` nested deeper, for example in `Record<string, Date>`, gets a warning.

- [#4539](https://github.com/pyreon/pyreon/pull/4539) [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native "this `number` decodes as an integer" warning now covers every decode target, not only a declared struct's fields. `useFetch<{ price: number }>`, `useQuery<{ total: number }>`, `JSON.parse(s) as { avg: number }`, a `Record<string, number>` field and a bare `useFetch<number[]>` / `<number>` / `<Record<string, number>>` all lower `number` to Swift `Int` / Kotlin `Long`, so a fractional value (`9.99`) failed the whole decode on iOS and Android with no warning (the check returned early when the file declared no struct, and never walked inline objects, `Record` values or bare targets). Each is now named, with the `type Double = number` fix.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: every JSON decode names a `number` field that is still an integer, not only a fetch. A `useMutation<T>` reply, a `useInfiniteQuery<Page>` page, a `useStream<T>` event and a typed `JSON.parse` now get the same warning as `useFetch` / `useQuery`. A fractional value such as `1.2` fails to decode into an integer field on iOS and Android, so a mutation's `data` stays empty, a stream drops the event and `JSON.parse` throws, while the web accepts the payload. A mutation's endpoint `{ response: schema }` now types the reply's number fields the way a query's always did: `s.number()` becomes `Double` and `.int()` stays an integer. Before this change an `s.number()` field stayed an integer, and a fractional reply failed to decode even though the schema was declared.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native JSON decodes now accept what the web accepts:
  - A quoted member name in a type (`'content-type': string`) is no longer dropped from the struct.
  - Android accepts `3.0` for a field typed as an integer.
  - iOS decodes and encodes `Record<number, T>` as a JSON object.

  `@pyreon/validation`'s `number()` is a Double natively, so a fraction such as `1.5` passes, as it does on the web. Only `number().int()` is an integer.

- [#4012](https://github.com/pyreon/pyreon/pull/4012) [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A callback parameter written as a plain object pattern now lowers on iOS and Android: `<For each={todos()}>{({ title, done }) => …}</For>`, `.filter(({ done }) => !done)`, and renames such as `({ title: t }) =>` read fields of the element instead of warning and leaving the names unbound. Defaults, rest, nested and computed keys, and array patterns still warn by name.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native configuration that cannot lower is now named instead of silently dropped, and two shapes now lower. `useQuery` options other than `queryKey` / `queryFn` / `staleTime` (`enabled: false` still fetched; `refetchInterval` never polled), `useForm`'s function-reference `onSubmit` (`handleSubmit()` submitted nothing), non-string initial values and unknown options, `createMachine`'s `always` / `entry` / guarded transitions, `createI18n`'s `loader` / `onMissingKey`, and module-scope statements (`count.set(5)` after `signal(0)` — native rendered the seed) all warn by name on both targets. `createMachine` object-form transitions `{ target: 'open' }` and `createI18n` nested message groups (`t('nav.home')`) now lower.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: a string in shared source can no longer become Swift or Kotlin code in the iOS and Android output.

  Some native emitters wrote strings without the compiler's quoters (`swiftStr` / `kotlinStr`), so text from a `.tsx` file ran as native code:

  - `@pyreon/validation`: `.regex()` and `@pyreon/validate`'s `.url({ protocol })` were written into a Swift raw string (`#"…"#`), where `\#(…)` still runs Swift. A `pattern` in an untrusted OpenAPI spec could reach this through lathe's native output. Patterns are now ordinary escaped strings, so a pattern that contains `"#` now lowers instead of being refused.
  - Kotlin `$name` / `${…}` templates stayed live in strings written with `JSON.stringify`. This affected chart theme, label and toolbox strings, flow node data, toolbars, edge types and the FlowWebView HTML, `useUrlState` string defaults, and `styled()`, token and rocketstyle values.
  - `@pyreon/dnd`: `useDraggable({ data })` keys were written raw inside `"…"`.
  - Values that become an enum case or identifier are now checked against fixed lists. An HTTP `method` other than GET, POST, PUT, PATCH or DELETE warns and is sent as GET. A flow `<Handle position>` other than top, right, bottom or left warns and the handle is not attached. Theme token names and rocketstyle state, size and property names that are not plain identifiers are skipped with a warning.

- [#4503](https://github.com/pyreon/pyreon/pull/4503) [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments and the flow README no longer point at the retired `examples/native-analytics` and `examples/native-viz`; their sources now live as the native compiler's `showcase-analytics.tsx` and `showcase-viz.tsx` fixtures. No runtime change.

- [#4514](https://github.com/pyreon/pyreon/pull/4514) [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments point at the native counter, finance and router-demo examples in their new one-directory layout (`examples/native-<app>/{src,ios,android}`). No runtime change.

- [#4032](https://github.com/pyreon/pyreon/pull/4032) [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS and Android: the compiler now warns when a `useFetch` / `useQuery` response type has a `number` field that lowers to an integer (Swift `Int` / Kotlin `Long`). TypeScript's `number` does not say whether a value can be fractional, so `type Place = { name: string; km: number }` decoded `km` as an integer, and a payload carrying `1.2` failed to decode the whole response, leaving `data` empty with no diagnostic. The warning names the type and the field and gives the fix: declare `type Double = number` and type the field `km: Double`. Ids and counts can stay `number`. Array elements, optional fields and nested types are covered. Generated code is unchanged, and a request whose `@pyreon/http` endpoint has a response schema is not warned, because the schema already decides each field.

- [#4022](https://github.com/pyreon/pyreon/pull/4022) [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The "cache the bound" loop, `for (let i = 0, n = xs.length; i < n; i++)`, now lowers to a native range loop on iOS and Android. A native range evaluates its bound once, which is what caching it in a second declarator does in JavaScript, so inlining the extra declarator into the test is exact. That holds only when the extra name is read in the test and nowhere else, and its initialiser doesn't read the counter. Any other use still warns, now with a message that names the cached-bound shape and the fix.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `window.setTimeout(…)`, `globalThis.setInterval(…)` and the matching `clear*` calls (also through `self`) now lower exactly like the bare timer functions, a component-body timer included. On the web, the global object's method is the global function. Natively these calls were copied verbatim, so the build failed on `window` / `globalThis`. A file that declares its own `window`, `globalThis` or `self` is left alone.

- [#4098](https://github.com/pyreon/pyreon/pull/4098) [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The early-exit null-check narrowing (`if (v === null) continue; use(v)` → Swift `guard let v else { continue }`) now applies in every statement list: loop bodies, `switch` cases, `onMount` bodies and closure bodies, not only function bodies and `if` branches. A local declared inside a nested list is now typed, and a `for … of` item carries its element type on both targets, so the guard can see that the value is optional. Kotlin binds a mutable member subject the same way inside a loop (`val tags = b.tags ?: run { continue }`).

  Also, an integer literal beside a nullable or `Double`-aliased value now emits as a Double on Kotlin: `fmt(1)` for a `Double | null` parameter emits `fmt(1.0)` (was `1L`), and `x === 0` with `x: Double` emits `x == 0.0` (was `x == 0L`). Both were kotlinc type errors.

  The generated native chart engine is regenerated with the new emit: Swift `rectCmd` binds its optional `grad`/`corners` with `guard let`, a band annotation's optional label is bound before use on both targets, a single-axis tick label prints a whole number without a trailing `.0` on Android, and a time-tick guard compares `target <= 0.0`.

  Part of [#3956](https://github.com/pyreon/pyreon/issues/3956).

- [#4623](https://github.com/pyreon/pyreon/pull/4623) [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Heading>` is bold on Android, as it already was on the web and iOS. PMTC lowered it to a Material 2 typography role (`h4`, `h5`, …), and most of those roles are regular weight, so every Android heading rendered regular. The Compose emit now adds `fontWeight = FontWeight.Bold` at every level. The `@pyreon/primitives` docs for `<Heading>` now name the real Android mapping (they named Material 3 roles the emit does not use).

- [#4021](https://github.com/pyreon/pyreon/pull/4021) [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A helper function that returns only from inside control flow now compiles to native code. Examples are `function label(k: number) { if (k === 1) { return 'one' } else { return 'many' } }`, or a `switch` with a `return` in each case. Such helpers used to be dropped with the misleading warning "Component label: no return statement found", while the call to them stayed in the emitted code, so the file did not build on iOS or Android. Also, `switch` case bodies now go through the same statement handling as function bodies. A braced case body (`case 1: { … }`), a `const a = 1, b = 2` declaration and a flat destructure inside a case no longer get dropped.

- [#4699](https://github.com/pyreon/pyreon/pull/4699) [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A module-scope `signal()` or `computed()` imported from another file is now a named warning on iOS and Android.

  Module state lowers to one singleton per compiled file, so a file that imports it from another module emitted bare names that exist in neither Swift nor Kotlin, and `pyreon-native check` reported 0 warnings while the build failed. The warning names the import and says what to do instead (declare the state in the `.tsx` file whose components share it, or own it in one component and pass the value and a setter down as props). It covers named, aliased, default and namespace imports, and re-exports through a barrel. Cross-file module state still has no lowering.

- [#4513](https://github.com/pyreon/pyreon/pull/4513) [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An inline object type outside every component is now one named `Codable` struct / `@Serializable` data class on both targets, named after its binding (`const config: { host: string }` declares `ConfigType`; a helper's `fmt(p: { … })` declares `FmtPType`, its `: { … }` return `MkResult`). This covers module `const`/`let` annotations (including `Readonly<…>`, `T[]` and `Array<T>`), module `signal<{ … }>` and `signal({ … })`, module `JSON.parse(…) as { … }`, helper parameters, returns and body locals, and nested shapes. Before, Swift spelled a multi-field shape as a labelled tuple (not `Codable`, so a decode into it failed) with no warning, and Kotlin spelled it `Any`. Also: `const x: T = JSON.parse(s)` at module scope and as a component const now decodes into `T` (it emitted `""`, at module scope without a warning), a module `computed` returning an object literal is typed as that literal's struct instead of `Any`, and a Swift labelled-tuple fallback now always warns.

- [#4507](https://github.com/pyreon/pyreon/pull/4507) [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An inline object type written as a generic type argument now compiles to a named struct on iOS and Android, the same way a named `interface` does.

  Swift used to spell `useMutation<{ ok: boolean }>(…)` as `PyreonMutation<Bool>` and decode the reply as `Bool`, so a `{"ok":true}` response failed to decode at runtime and nothing warned. A type with more than one field became a labelled tuple, which is not `Codable`. The same happened to `useQuery`, `useInfiniteQuery`, `useStream`, `useFetch`, `useAuth`, `JSON.parse(…) as { … }` and a local's annotation. All of them now produce a `Codable` struct named after the component (`PageData`). On Kotlin, two inline type arguments in one component no longer share one data class: the second gets its own (`PageData2`). A file-scope constant annotated with an inline object type over a literal (`const R: Readonly<{ a: number }> = { a: 1 }`) now uses the literal's struct, where Swift used to annotate it `Int`. An inline object type anywhere else outside a component, such as a module-scope `signal<{ ok: boolean }>`, now produces a warning (on Swift only for a one-field shape; several fields stay a labelled tuple) that asks you to name the type. Before, it was silently retyped.

- [#3971](https://github.com/pyreon/pyreon/pull/3971) [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: an object literal passed to a prop whose type is an inline object now constructs the prop's own struct, in either declaration order. `function Card(props: { user?: { name: string } })` with `<Card user={{ name: 'a' }} />` built `CardUser` only while `Card` was being emitted, so a call site emitted earlier synthesized its own identical `__ObjN`, which the parameter rejected — on Swift whenever the caller came first in the file, on Kotlin always — with no warning. Both emitters now render every component's prop types before emitting any component, reusing the same naming and declaring the same structs as before (the emitted output of every existing example is byte-identical), so the call site finds the prop's struct regardless of order.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: on Android, the cross-target `Int` alias (`type Int = number`) is now a `Long`, the same 64-bit integer as Swift's `Int` and as a plain integer `number`. It used to be emitted as Kotlin's 32-bit `Int`, so a field, parameter or return typed `Int` rejected the `Long` values PMTC emits (`qty = 1L`, `row.qty + 1L`) and failed to compile. The integer-decode warning recommends exactly this spelling for whole-number fields.

- [#4157](https://github.com/pyreon/pyreon/pull/4157) [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A whole-valued Double stored into an integer struct field (`{ id: Math.floor(x / d) }`) no longer crashes an iOS app when the value is NaN or ±Infinity at runtime. Swift now converts through the runtime's new `pyreonInt(_:)` instead of `Int(_:)`, which traps on non-finite values. `pyreonInt` has the same semantics as Kotlin's `Double.toLong()`, which the Android output already uses: NaN is 0, ±Infinity and out-of-range values saturate to the integer's max/min, and everything else truncates toward zero. Both targets now store the same value. `Date.now()` is always finite and keeps its direct integer spelling.

- [#4147](https://github.com/pyreon/pyreon/pull/4147) [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A whole-valued Double stored into an integer struct field now converts instead of failing the native build. `todos.update((t) => [...t, { id: Date.now(), title }])` with `id: number` compiled with no warning and failed both Swift ("cannot convert value of type 'TimeInterval' (aka 'Double') to expected argument type 'Int'") and Kotlin ("actual type is 'Double', but 'Long' was expected"). `Date.now()` now lowers to integer milliseconds in that position (`Int(Date().timeIntervalSince1970 * 1000)` / `System.currentTimeMillis()`), and `Math.floor` / `ceil` / `round` / `trunc` (and `+ - * %` over them and integers) convert exactly, at both the constructor and the `{ ...t, id: … }` spread-override sites. Any other Double value stored into an integer field (for example `Math.random()` or a division) is now named with a warning instead of compiling silently into a broken build: declare the field `Double`, or round the value. An annotated local whose literal gives a field a fractional value (`const row: Row = { value: 1.5 }`) now makes that field `Double`, as a signal seed already did. Before this change, the field stayed an integer next to a `1.5` argument and failed both builds silently.

- [#3976](https://github.com/pyreon/pyreon/pull/3976) [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native emit: an integer literal in a position that expects a `Double` is now emitted as a `Double` (`0.0`), on both targets ([#3956](https://github.com/pyreon/pyreon/issues/3956)). Kotlin does not coerce an integer literal into a `Double`, so `const ZERO: Double = 0`, a `Double[]` of whole numbers, a `Double` function that returns `0`, an argument to a `Double` parameter, and the `0` in `half(geo.latitude ?? 0)` all failed `gradle` while building on the web and iOS; Swift lost the annotation on a local (`const x: Double = 0` emitted `let x = 0`, an Int). One expected-type pass now types every one of those positions, and an Int context is never touched. Also silences the Swift 6 concurrency warning in the staged `PyreonClipboard` runtime (the reset task now runs on the main actor instead of capturing a weak `self` var in a concurrently-executing closure).

- [#4003](https://github.com/pyreon/pyreon/pull/4003) [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Kotlin: `Math.round` now yields a Double, matching what PMTC infers and what the Swift emit produces. `java.lang.Math.round` returns a Long, so `const pct = computed(() => Math.round(x * 100))` shown with `{String(pct())}%` failed to compile on Android ("actual type is 'Long', but 'Double' was expected"), with no warning. Rendered text is unchanged: whole numbers still print without `.0`.

- [#4025](https://github.com/pyreon/pyreon/pull/4025) [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On Android, object literals in a component signal now use the data class the compiler generates for that signal. Before, each literal got its own throwaway class. That was harmless while every row had the same value types, but `signal([{ x: 1.5 }, { x: 3 }])` (a column mixing fractional and whole numbers, such as prices) gave the rows different classes. The list then had no common element type, and the first field read (`pts()[0].x`) failed to compile on Kotlin, while iOS compiled. Rows now share the class, and a whole number in a Double field is converted. A literal matches a class by field names only when every value fits that field's type, so a `{ id: 'id' }` column definition does not take over a `{ id: number }` row class. The emitted Kotlin is smaller and now matches the iOS output for the same source.

- [#4038](https://github.com/pyreon/pyreon/pull/4038) [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLoaderData<T>()` works on iOS and Android: field reads compile, and the destructured form lowers.

  On the web a route's loader runs before its component renders, so `useLoaderData()` always has the data. Natively the loader runs when the route appears, and the compiled read was optional: `data.title` failed to compile on both targets with no warning, and `const { title } = useLoaderData<T>()` was not lowered at all. Now:

  - Reads are non-optional, as on the web. The component renders only once its loader data exists: Kotlin returns early until then, and Swift gates the body. `PyreonRouteLoader` on iOS holds the route's component back until the loader has run, so `onMount` sees the data, the web's order.
  - `const { title, views: count } = useLoaderData<T>()` lowers to one accessor per field. A field `T` does not declare, a rest element, a nested pattern or a default is reported by name.
  - An inline type (`useLoaderData<{ x: string }>()`) names the same struct the route loader's object literal builds, which the runtime's cast needs.

  Also fixes a Swift emitter gap the destructure exposed: field lookups on a struct declared in the file (`type X = { … }`) came back empty, unlike Kotlin. That also corrects `@pyreon/table` columns over such a struct on iOS, which stringified number columns, so they sorted as text.

- [#4098](https://github.com/pyreon/pyreon/pull/4098) [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A local closure called as a statement keeps its call on iOS and Android. `const f = () => { n++ }; f()` inside a function, handler, loop or `onMount` body emitted a bare `f`, which swiftc rejected and Kotlin compiled as a silent no-op. The closure's name is now callable for the rest of the statement list that declares it, and only there, so a signal of the same name outside that list is still read, not called.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `Math.round` now gives the same result on iOS and Android, matching the web. Both targets call a new runtime function, `pyreonRound`, which uses JavaScript's rule: a tie rounds toward +Infinity, and NaN, ±Infinity and values that are already whole are returned unchanged. Before this change, Android used `java.lang.Math.round`. Its `Long` result turned NaN into 0 and capped large values at `Long.MAX_VALUE`, so `{ id: Math.round(0 / 0) + 1 }` stored 1 on Android and 0 on iOS, and `Math.round(1e300)` displayed 9223372036854775807. iOS used `floor(x + 0.5)`, which returns 1 for `Math.round(0.49999999999999994)` and gives wrong results above 2^52.

- [#4694](https://github.com/pyreon/pyreon/pull/4694) [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A local declared inside a nested block (an `if` branch, a `try` body, a loop body, a `switch` case) is now typed for inference on iOS and Android. Before, only a nested local whose type was optional was recorded, so every type-gated lowering of such a local missed: `try { const r = rec(text); return Object.keys(r).join(',') } catch { … }` over a `Record` emitted an empty array with an "Object.keys(...) has no native equivalent" warning, where the same code at function level lowers to the record's keys.

  The generated native chart engine is regenerated with the new emit: integer counters declared inside loops now add through the overflow-checked `pyreonAdd` / `pyreonSub` like function-level ones, and divisions between locals already known to be `Double` drop their redundant `Double(…)` / `.toDouble()` casts.

- [#3986](https://github.com/pyreon/pyreon/pull/3986) [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - TypeScript's non-null assertion `x!` now force-unwraps an optional natively (Swift `x!`, Kotlin `x!!`). The parser used to drop it, so `<Show when={() => u() !== null}>{u()!.name}</Show>` read a member off an optional and failed to compile on both targets, with no warning. The unwrap is emitted only when the argument's native type is optional; `names()[0]!` stays unchanged.

- [#4532](https://github.com/pyreon/pyreon/pull/4532) [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native number-to-text now prints exactly what the web prints. `String(x)` and `'text' + x` used a private helper that printed `1e15` as `1000000000000000.0` (iOS) / `1.0E15` (Android) and `0.000001` as `1e-06` / `1.0E-6`; template literals kept the native exponent form (`1e-07`, `1.0E-7`); and `x.toFixed(d)` rounded differently from the web (`(2.5).toFixed(0)` was `"2"` on iOS, `(1.005).toFixed(2)` was `"1.01"` on Android). All three now go through the runtimes' `pyreonNumberString` (ECMAScript `Number::toString`) and the new `pyreonToFixed` (the web's rounding of the exact value). A whole literal at or past 1e21 (`1e21 + x`) no longer emits the invalid `1e+21.0`.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An optional value turned into text now reads as it does on the web. `` `Picked: ${xs.find(p)}` `` printed `Picked: Optional(2)` on iOS and, when absent, `nil` (iOS) / `null` (Android) where the web prints `undefined`; the same for optional fields, `.at`, `.findLast`, `map.get`, `?.` chains, `'text' + x` and `String(x)`. These positions now go through the runtimes' new `pyreonOptionalText(value, absent)`, which spells the absent value as the TypeScript type names it (`undefined` or `null`). The Swift typecheck gates also reject any emitted interpolation of an optional (swiftc's "debug description for an optional value" warning), so a position the emitters miss fails validation instead of shipping.

- [#4541](https://github.com/pyreon/pyreon/pull/4541) [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS: a `Map` / `Record` iterates in insertion order everywhere. A seeded `new Map([[k, v], …])` or a `Record` literal in an unannotated local was emitted as a Swift `Dictionary` (hash order, different on every launch; a repeated key crashed), and a `Record` decoded from JSON (`JSON.parse`, a fetch / query body) lost the document's key order. Map literals are now typed `PyreonMap` by themselves, and every emitted decode goes through `PyreonJSON.decode`, which keeps each object's key order.

- [#3965](https://github.com/pyreon/pyreon/pull/3965) [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (Swift): a signal seeded from a prop now compiles. `const n = signal(props.start)` emitted `@State private var n: Int = start`, a stored-property initializer reading another member, which `swiftc` rejects ("cannot use instance member 'start' within property initializer") — with no warning. Seeding local state from a prop is the `initialValue` / `defaultValue` pattern, one of the most common things a component does. Such a signal is now declared without an initializer and seeded in the component's generated `init`, where the prop is the init parameter: `_n = State(initialValue: start)`. A signal chained from it (`signal(n() * 2)`) is seeded there too. A persisted (`useStorage`) signal seeded from a prop, whose declaration the persistence plugin owns, now warns by name instead of emitting the same uncompilable initializer. Kotlin was already correct and is unchanged.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a `Record` lists its keys in the web's own-property order, and a decoded JSON object keeps the web's rule for a repeated key.

  - `Object.keys(record)`, `Object.values(record)` and `JSON.stringify(record)` list array-index keys (`"0"`, `"7"`, `"42"`) first in ascending order, then the other keys in insertion order. This now holds on iOS and Android for a literal, an assignment or a decode. A `Map` keeps plain insertion order.
  - On iOS, a repeated key in decoded JSON keeps its last value at its first position, as `JSON.parse` does. Before, iOS kept the first value. This applies to records and to struct fields.
  - On iOS, `useStream` payloads and `@PyreonAppStorage` / `PyreonStorage` values now decode in document order instead of hash order. Storage now writes the web's `JSON.stringify` bytes.
  - On Swift, `const r: Record<…> = {}; r[k] = v` now compiles. The local is declared `var`.

- [#4504](https://github.com/pyreon/pyreon/pull/4504) [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `q.refetch()` on a `useQuery` compiled to iOS or Android now re-runs the request. Before, it did nothing.

  The compiled harness fetched inline and never gave the native query its request, so `refetch()` had nothing to run. The harness now hands the request to the query (`q.run { … }` on Swift, `q.run(launch = …) { … }` on Kotlin). The query fetches it when the cache is stale and keeps it, so `refetch()` re-runs it, ignoring staleness, like the web. `isFetching` is true while the refetch is in flight. Success replaces `data`, and failure sets `error` and keeps the last good `data`. Each fetch carries a generation number, so a slow, superseded response, or one for a key that has since changed, no longer overwrites newer data or the cache. A request cancelled because the view left no longer shows up as an `error`.

  Runtime API: `PyreonQuery.load(fetcher)` (synchronous) is replaced by the async `run`. A plugin's Compose `lifecycle.kotlin` now receives a `KotlinEmitContext`, so a harness can ask for the composable's coroutine scope; that scope is declared above any harness that reads it.

  The compile gate no longer caches swiftc's `input file '…' was modified during the build` as a rejection. That message describes no single version of the source. Once cached, it was served for that source forever, and an entry already stored that way now reads as a miss.

- [#4545](https://github.com/pyreon/pyreon/pull/4545) [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A compile without `@pyreon/reactivity`'s native plugin now names the missing plugin when a file imports `signal` or `computed` from `@pyreon/reactivity`. It used to print two warnings that read as if the import were wrong ("`signal` is imported here as `signal` from `@pyreon/reactivity`, not as the `signal` hook"), though that import is the documented one. The new warning is one line per package, says the plugin is not loaded, and gives the fix: declare `@pyreon/reactivity` in the app's dependencies or pass its plugin to `createCompiler({ plugins })`. The native CLI loads the plugin, so `pyreon-native check` is unchanged.

- [#4107](https://github.com/pyreon/pyreon/pull/4107) [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Four iOS/Android emit fixes, each of which shipped code that did not compile, or that crashed on one platform only, with no warning:

  - **A zero-argument helper called from another helper keeps its call.** `function label() { return 'L' + String(k()) }` emitted `String(k)` — the bare function reference — on both targets, because module scope did not treat the file's own helpers as callable. Calls from a component body were unaffected.
  - **`substring` behaves like JavaScript.** Kotlin's own `String.substring` throws for a bound past the end, a negative bound or `start > end`, where JavaScript clamps and swaps — so the everyday `title.substring(0, 10)` on a shorter title crashed an Android app. On iOS a negative or variable bound trapped or did not compile. Both now go through a new runtime helper, `pyreonSubstring`. This also fixes the generated chart engine's date formatter on Android, which read `pattern.substring(i, i + 4)` and threw `StringIndexOutOfBoundsException` near the end of every date pattern.
  - **A fractional `slice` bound compiles on iOS.** `xs.slice(0, xs.length / 2)` passed a `Double` where `pyreonSlice` takes `Int`. It now converts through `pyreonSliceIndex`, which truncates like JavaScript and reads NaN as 0 (a bare `Int(x)` would trap).
  - **A `throw` inside an array callback propagates on iOS.** `xs.map(s => { if (!s) throw new Error('bad'); … })` inside a helper became `fatalError` on iOS while the web and Android propagate it to the caller's `try`/`catch`. A callback of `map` / `filter` / `forEach` / `find` / `findIndex` / `some` / `every` / `reduce` / `flatMap` now keeps the enclosing throw context (Swift's own versions are `rethrows`), and the call is marked `try`.

  The component-body destructuring warning also stopped claiming that nesting, holes and a trailing array rest do not lower (they have since [#4085](https://github.com/pyreon/pyreon/issues/4085)); it now names what still does not: a default value, an object rest and a computed key. The real-SDK Swift typecheck links `PyreonIntl.swift` for emits that use `Intl` formatting, which it previously could not type-check at all.

- [#3969](https://github.com/pyreon/pyreon/pull/3969) [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a route component's `params` prop typed with a NAMED struct is constructed from the matched path. `function UserPage(props: { params: UserParams })` was treated as opaque, and both dispatchers passed the raw string dictionary where a `UserParams` was expected (`UserPage(params: params)`), which does not build — only an inline `{ id: string }` type was constructed. Kotlin also mis-named an inline params shape identical to a declared struct: the prop was typed `UserParams` but the dispatcher constructed a synthesized `InlinePageParam(…)`. Both now construct the type the prop actually has.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native routers: a router with a nested layout route no longer drops its redirects (the path fell through to the 404 page) or its route loaders, and the wildcard is only the fallback branch. A parameterless `beforeEach` / `afterEach` function compiles on iOS and Android. `useRouter()` lowers to a handle with `push`, `replace`, `back` and `forward`.

- [#4058](https://github.com/pyreon/pyreon/pull/4058) [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A bare `z.object({ … })` (or `v.object`, an arktype `type(…)`) outside a Pyreon adapter is no longer a silent failure. PMTC reads zod / valibot / arktype only through `zodSchema(…)` / `valibotSchema(…)` / `arktypeSchema(…)` from `@pyreon/validation` (or the first-party `s` from `@pyreon/validate`); anything else was re-emitted verbatim — `private let User = z.object((name: …))` — which neither swiftc nor kotlinc accepts, with no diagnostic from the compiler. A schema-library import that survives into the emitted file is now reported by name, with the adapter that would lower it, judged by survival exactly like an unlowered Pyreon export (so a schema an adapter consumed draws nothing, and `import * as v from 'valibot'` is covered through its namespace).

- [#4111](https://github.com/pyreon/pyreon/pull/4111) [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native schema parsing now returns each library's own web result shape.** This CHANGES the fields native code reads — read it before upgrading an app that validates on iOS/Android.

  The native lowering gave both schema libraries zod's shapes, which neither of them has:

  - `@pyreon/validate` — on the web `s.object(…).parse(x)` and `.safeParse(x)` are the SAME method: both return `{ ok: true, value } | { ok: false, issues }` and neither throws. Natively `.safeParse` returned zod's `{ success, data }` (since 0.53.0) and `.parse` THREW. Both now return `{ ok, value, issues }` (an issue's `path` an array of keys), never throwing.
  - `@pyreon/validation` — an adapter (`zodSchema(…)`, `valibotSchema(…)`, `arktypeSchema(…)`) is `{ _infer, validator, parse }`; its `parse` returns `{ ok, value } | { ok: false, issues }` (an issue's `path` a dot-string) and never throws, and it has NO `safeParse`. Natively `adapter.safeParse` returned `{ success, data }` and `adapter.parse` threw. `adapter.parse` now returns the adapter's own result (inline `zodSchema(z.object({ … })).parse(x)` lowers too), and `adapter.safeParse` is declined with a warning that names the fix — on the web it is `undefined`.

  - `@pyreon/feature` — `Todo.schema` is the schema the author passed, but every `<ns>.object({ … })` feature schema was treated as zod. An `s.object` feature schema's `.safeParse` / `.parse` now return `{ ok, value, issues }`; a valibot `v.object` schema (which has no `.safeParse` method on the web) is reported by name instead of lowering to one; a zod schema keeps `{ success, data }`. The false "`s` has NO native lowering" warning on a `@pyreon/validate` feature schema is gone.

  So code that compiled for native against the old shapes did not work on the web, and code written for the web did not compile for native. Shared source should read `r.ok` / `r.value` / `r.issues`. If you wrote `.success` / `.data` (validate) or wrapped `.parse` in `try`/`catch` for native, switch to `const r = X.parse(input); if (r.ok) use(r.value)`.

  Two honest limits remain: a native parse stops at the first failing field, so `issues` has at most one entry; and the issue `message` is the platform's own text (`Field 'sku' violated constraint 'min length 1'`), not the web validator's, so branch on `ok` and read `path`. A RAW zod/valibot schema (`z.object(…)` with no adapter) does not lower and keeps its library's own `parse` (throws) / `safeParse` (`{ success, data, error }`) on the web.

  The manifests and docs that described the old `{ success, data }` / throwing behaviour are corrected.

- [#4701](https://github.com/pyreon/pyreon/pull/4701) [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Signal-object methods and the remaining `Date` methods no longer compile silently to native code that does not build.

  - `theme.remove()` on a storage signal, and `.subscribe(fn)`, `.direct(fn)`, `.trigger()`, `.debug()` and a computed's `.dispose()`, called on the signal itself, are now named warnings on iOS and Android. Natively a signal is a plain property holding the value, so these were emitted verbatim against a `String` / `Int` with zero warnings. The warning says what to write instead.
  - `d.toJSON()` now lowers to the same ISO string as `d.toISOString()`, and `d.valueOf()` to the value itself. Both were emitted verbatim against a `Double`. An invalid date reads `Invalid Date` where the web's `toJSON()` returns `null`.
  - A `Date.prototype.…` (or any `X.prototype`) that reaches the output, and the Date setters `setTime`, `setMilliseconds`, `setUTC…`, `setYear`, plus `getYear` and `toGMTString`, are now named warnings.

- [#3953](https://github.com/pyreon/pyreon/pull/3953) [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three cases where native output failed to compile with no warning are fixed. All were found by compiling every package's documented `api[].example` through the real compiler and type-checking the result.

  - **A local with the same name as a prop** (for example `const edge = () => …` in a component whose props type has an `edge` field) is legal JavaScript but declares the same name twice on Swift (`invalid redeclaration of 'edge()'`). It now warns, naming the local, the prop and the fix.
  - **A helper wrapping a flow path builder** (`const curve = () => getBezierPath({…})`) was emitted on Swift as a function with no return type, so `curve().path` failed with `value of tuple type '()' has no member 'path'`. The helper is now typed. Plugin function lowerings can declare a `returns` type for this, and the five flow path builders do.
  - **A call to a Pyreon package function that nothing lowers** (`getSnapshot(model)`, `compose(…)`, `kinetic(…)` in a shape the lowering declined) was re-emitted verbatim, and the native build failed with `cannot find 'getSnapshot' in scope`. It now warns, naming the function and its package. The check reads the final emitted text, needs the source to call the name (a preset passed as a value does not count), and skips tags, hooks, web-only packages and anything an earlier warning already names. It also surfaces two documented fixtures (`feature-05`, `kinetic-03`) whose declined shapes had been silent.

  The documented `BaseEdge` example used the colliding name; it now uses `curve`, which also updates the generated reference and the MCP API reference.

- [#3973](https://github.com/pyreon/pyreon/pull/3973) [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native output that failed to compile with no warning now warns. A documented-example sweep (`scripts/native-example-sweep.ts`: every package's `api[].example` through the real compiler, then swiftc and kotlinc) found 134 such cases; this takes the count that names a Pyreon export to 4, all of them documentation fragments or Kotlin-specific. The "has NO native lowering" check is now decided per export instead of per module, so a module with a hand-kept `unsupported` list (`@pyreon/reactivity`, `@pyreon/core`) no longer lets `isClient`, `getCurrentScope`, `createRef<T>()` and similar through; it also covers generic calls, bare references, and a Pyreon type used as an annotation (`(s: TransitionStage) => …`). `@pyreon/http` names an imperative call on a `createHttp` client (`api.get(…)`) with the endpoint → `useFetch` alternative, and a `createHttp` declared inside a component body.

  The native compile-validation cache no longer stores a killed compiler as a real rejection (`kotlinc`'s wrapper script exits 137 when its JVM is OOM-killed; the swiftc driver exits 1 with `compile command failed due to signal N`), and evicts such entries already stored, so one loaded run can no longer turn a passing compile into a permanent red test.

- [#4047](https://github.com/pyreon/pyreon/pull/4047) [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `slice` with a bound held in a variable now behaves like JavaScript on iOS and Android, instead of crashing when the value is negative.

  Literal bounds still lower to the platform's own operations (`slice(-2)` → `suffix(2)` / `takeLast(2)`), because the sign is known at compile time. A variable bound took the same path, and `dropFirst` / `suffix` / `drop` / `takeLast` trap or throw on a negative count, while JavaScript reads a negative bound as counting from the end. `slice(n, -m)` did not lower at all. Any bound whose sign isn't known at compile time now goes through a new runtime helper, `pyreonSlice`, which has JavaScript's exact semantics: negative bounds count from the end, bounds clamp, and start ≥ end is empty.

- [#4547](https://github.com/pyreon/pyreon/pull/4547) [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `str.split('')` splits into UTF-16 code units, as on the web. Before, iOS returned the whole string as one element, and Android added an empty string at each end. `[...str]` and `Array.from(str)` now give code points on both targets: Android had counted UTF-16 units and iOS grapheme clusters.

- [#3967](https://github.com/pyreon/pyreon/pull/3967) [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: an object spread whose source is not a bare identifier now lowers. The commonest immutable update, `u.set({ ...u(), age: n })`, emitted `(age: n)` — a tuple holding only the override, with every inherited field silently dropped — on both targets, with no warning; so did `{ ...props.user, name }` and `{ ...defaults(), x }`. The shared spread planner bailed for every non-identifier source, which fell into the plain-literal path. Both lowerings evaluate their source exactly once, so the restriction protected nothing: the source may now be any expression whose type is known (Swift `{ var c = u; c.age = n; return c }()`, Kotlin `u.copy(age = n)`), and the result keeps the source's type, so a `computed` returning a spread is typed instead of `Any`. A source whose type cannot be inferred is emitted with its overrides and named by a warning.

- [#4697](https://github.com/pyreon/pyreon/pull/4697) [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reactive `style={cond ? {A} : {B}}` now flips a border and a per-side padding on iOS and Android. A border set in every branch (`borderWidth` + `borderColor`, or the `border` shorthand) folds its width, colour and corner radius into conditional values, so a light/dark card keeps its hairline colour. A padding box whose branches set the same sides (`padding: '10px 14px'`) folds side by side. Both used to fall back to the first branch, statically, with a warning. A value equal in every branch now emits as the plain value (`.padding(12)` rather than `.padding(cond ? 12 : 12)`).

- [#3968](https://github.com/pyreon/pyreon/pull/3968) [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (Swift): a callback passed to a component's `on…` prop keeps its parameters. `<Pick onPick={(x) => v.set(x)} />` emitted `Pick(onPick: { v = x })` — the parameter was dropped, so `swiftc` failed with "cannot find 'x' in scope", with no warning. The emit routed every `on…` prop through the closure builder for SwiftUI action slots, which take no arguments. It now binds the arrow's parameters (`{ x in v = x }`, `{ dx, dy in … }`); a zero-parameter callback is unchanged, and Kotlin was already correct.

- [#4013](https://github.com/pyreon/pyreon/pull/4013) [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Swift: a computed whose value is an object literal (or an array of same-shaped ones) is now typed as the struct the emit synthesizes for it, not `Any`. Before, `const stats = computed(() => ({ sum, doubled }))` followed by `stats().sum` failed the iOS typecheck ("value of type 'Any' has no member 'sum'"), with no warning. A computed reading one of its fields (`stats().sum + 1`) is now typed too.

- [#4626](https://github.com/pyreon/pyreon/pull/4626) [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<Toggle>` now sizes to its switch on iOS, as it does on the web and Android. PMTC emitted `Toggle("", isOn: …)`, and a SwiftUI `Toggle` with an empty label still lays out label, spacer and switch, so it took the free width of its row and squeezed the text beside it. The emit now chains `.labelsHidden()` on both binding shapes.

- [#4015](https://github.com/pyreon/pyreon/pull/4015) [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `useUrlState('tags', ['a', 'b'])` now lowers on iOS and Android. An array default of string, number or boolean literals of one type becomes a list binding over the web's comma format, element type taken from the literals the way the web takes it from the first element (an empty array stays strings). The codec matches the web's byte for byte, including the `,` / `%` escaping, a blank or malformed element resetting the whole list to the default, and `?tags=` reading as the empty list; it is asserted by executing the shipped Swift and Kotlin against `inferSerializer`. An Int list holds whole numbers only, like the scalar Int binding. A mixed array, a non-literal element and an object default still stay web, each with a named warning.

  To make a method chained onto the binding lower correctly (`tags().slice()` was emitted verbatim, which neither target accepts), a callable declaration can now type its bare call (`DeclEmitter.typing.value`).

  Also: a whole `Double` above 1e15 now serializes as its digits (`9007199254740991`, not `9.007199254740991E15` / `9007199254740991.0`), and Swift prints `Infinity` / `-Infinity` / `NaN` like JS rather than `inf`. Fractional values and exponent forms (below 1e-6, from 1e21) still use each target's own spelling.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `useFetch(...).refetch()` now re-runs the request on iOS and Android. The emitted harness fetched inline (`begin()` … `resolve(…)`) and never handed the request to the runtime, so `PyreonFetch.refetch()` had nothing to re-run and a compiled refresh button silently did nothing — the same shape as `useQuery`'s [#4504](https://github.com/pyreon/pyreon/issues/4504). The harness now registers the request through the new `PyreonFetch.run` (Swift `await f.run { … }`, Kotlin `f.run(launch = …) { … }`), which keeps it for `refetch()`; a slow first response can no longer overwrite a newer refetch's result.

- [#4486](https://github.com/pyreon/pyreon/pull/4486) [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin validation harness starts one warm compiler JVM per vitest worker instead of one per run, so the package's test files run in parallel (they were serialized behind the single JVM). `startSharedKotlinDaemon` is replaced by `startSharedKotlinDaemons(count, …)`, and `PYREON_KOTLIN_DAEMON_SPOOL` now carries one spool path per worker slot. The verdict cache gains the `swift-real-runtime` kind for typechecks against the real iOS SDK with the shipped runtime sources.

- [#4692](https://github.com/pyreon/pyreon/pull/4692) [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A value-change handler passed by reference now receives the value on iOS and Android. `<Field onChangeText={save}>`, `<Toggle onChange={flip}>`, `<Select onChange={props.onPick}>` and `<Tabs onChange={go}>` emitted `save()` with no argument when the function takes one, which neither swiftc nor kotlinc accepts; next to a bare signal (`value={draft}`) iOS dropped the handler for the `$draft` projection. The handler is now called with the value when the referenced function (a component function, a file-scope helper or a function-typed prop) takes a parameter. A zero-parameter callback keeps the no-argument call, and now runs on iOS next to a bare signal as it does on Android and the web. A signal's setter passed by reference (`onChangeText={draft.set}`), which emitted the uncallable `draft.set`, writes the value too.

- [#4011](https://github.com/pyreon/pyreon/pull/4011) [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A value-producing `a || b` over a number or a string now lowers on iOS and Android: `name() || 'anon'` and the parsed-field guard `Number(v) || 0` compile instead of warning. The left operand is evaluated once and the right only when the left is falsy (`""`, `0`, or `NaN`), as in JS. `&&`, an optional operand, and operands of different kinds still warn by name.

- [#4508](https://github.com/pyreon/pyreon/pull/4508) [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Name an unlowered Pyreon export (or JavaScript global / JS-only method) that is called inside a template literal. A JS template literal lowers to a Swift `\(…)` / Kotlin `${…}` string interpolation, and the verbatim-survival check stripped string literals whole, interpolations included — so `` `<script>${escapeJsonForScript(json)}</script>` `` compiled to a call to a function neither platform defines, with no warning. Interpolated expressions are now read as code, and the call gets the same named "has NO native lowering" warning as one outside a string.

- [#4035](https://github.com/pyreon/pyreon/pull/4035) [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A file-level function that returns no value now lowers to a native function instead of being dropped.

  `function notify(msg: string) { toast(msg) }` was classified as a component, reported as "Component notify: no return statement found; skipping.", and removed, while every call to it stayed in the output. The file then failed to compile on both iOS and Android. A component must return JSX, so a lowercase function with no value-returning `return` and no JSX is now a void helper: a Swift `func` / Kotlin `fun` with no result type. A PascalCase function with no return is still reported, since it is a component missing its JSX.

- [#4126](https://github.com/pyreon/pyreon/pull/4126) [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Five web↔native divergences in PMTC output, each now matching the web:

  - A string `.length` inside an array callback (`names.map((n) => n.length)`) is a `Long` on Kotlin. The callback parameter was untyped, so the emit produced a `List<Int>` where a `List<Long>` is expected, which did not compile.
  - A helper parameter typed `number` takes the storage its callers prove. `fmt(price())`, with a Double `price`, emitted `fmt(_ n: Int)` and did not compile on either target. A `number` return is re-inferred over the widened parameter.
  - `throw 'plain'` followed by `String(e)` (or `` `${e}` ``) reads `plain`, not `Error: plain`.
  - An array-destructured element that the code tests for absence (`const [first] = xs; first ?? 'none'`) reads nil-safely instead of trapping on an empty array.
  - Swift `slice`, `substring`, `charAt`, `indexOf`, the positioned `includes`, `startsWith` and `endsWith`, and `padStart`/`padEnd` count UTF-16 units, as `.length` and the web do. They previously counted Characters. `charAt` out of range returns `""` on both targets instead of trapping.

  Also fixed: a concise Kotlin helper whose returned text contained `=` (`'v=' + String(n)`) lost its `return` and failed with "missing return statement".

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `useWebSocket` and `useGeolocation` follow the web hooks' lifecycle. A socket now connects on mount even when the component also calls `ws.connect()` (for example, a reconnect button); before, that call turned the mount connect off. `{ autoConnect: false }` is honoured, and the socket closes when the component unmounts. A geolocation watch the app started stops on unmount on iOS (`.onDisappear`) and on Android (the `rememberPyreonGeolocation()` factory disposes it); it kept the GPS on before.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a whole-number literal outside the 32-bit range, such as `3000000000` or an epoch-millisecond timestamp, is now written as a Double literal on iOS and Android (`3000000000.0`), including when negative. Every typing pass already treated such a literal as a Double, but the emitters wrote it as an integer: Swift `3000000000`, Kotlin `3000000000L`. So `const big = 3000000000; String(big)` failed to compile on iOS, and a signal seeded with one held an integer.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4500](https://github.com/pyreon/pyreon/pull/4500) [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: the module-scope inline object type lifter is split into smaller functions, and `Callout` gains blank lines before its returns. Behaviour is unchanged.

- [#4652](https://github.com/pyreon/pyreon/pull/4652) [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createRouter({ mode: 'memory' })`: an in-memory history, for a router embedded in a page that already has one (a live demo, a widget, a test harness) and for hosts with no `window`.

  The location lives in an entry stack inside the router. `push`, `replace`, `back`, `forward` and `go` run the full navigation pipeline against it (blockers, middleware, guards, loaders, redirects, `afterEach`); a traversal that a guard cancels leaves the position where it was, and a step past either end does nothing. Nothing is read from or written to `window.history` or `location`, no window listener is attached, and a memory router never takes over the page router's restore of a cancelled Back, so it can share a page with a hash- or history-mode router. Start it with `initialEntries` (default `[url ?? '/']`) and `initialIndex` (default: the last entry). `<RouterLink>` renders the plain route path as `href`. A memory router leaves `document.title`, View Transitions and (unless `scrollBehavior` is set) scrolling to the page, and resolves an external `redirect('https://…')` as `'cancelled'`.

  `Router['mode']` now includes `'memory'`. `@pyreon/url-state` reads and writes a memory router's own query instead of `location.search`. The native compiler names `initialEntries` / `initialIndex` as ignored on iOS/Android (the native routers are in-memory stacks already and open on their root route).

- [#4679](https://github.com/pyreon/pyreon/pull/4679) [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Swift validation no longer leaves an empty `TemporaryDirectory.*` folder in the shared temp directory on every `swiftc` call. Each Swift toolchain spawn now gets a private `TMPDIR` that is removed when the process exits.

- [#4113](https://github.com/pyreon/pyreon/pull/4113) [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `bundleWebHostScript` no longer builds a broken web-host page through rolldown when an entry import resolves nowhere. Rolldown treats an unresolved import as external, so the build used to succeed with a page that referenced a global that does not exist, and the failure only showed up as a `ReferenceError` inside the native `<WebView>`. That shape now fails the build and names the import and the directories it searched, which is what the esbuild path already did.
- Updated dependencies [[`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`4b8ef1a`](https://github.com/pyreon/pyreon/commit/4b8ef1a994c7629e994d60177d44ec99bf566e1d), [`f69d6cf`](https://github.com/pyreon/pyreon/commit/f69d6cfeb1f3245e0c5751660401cd69980145f6), [`f2aa2d6`](https://github.com/pyreon/pyreon/commit/f2aa2d640518bbc7de093bdbe431225a61e7efe9), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`45331c6`](https://github.com/pyreon/pyreon/commit/45331c6da11881c67d3698ecda3c46aa647c73b0), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`e308885`](https://github.com/pyreon/pyreon/commit/e308885eaeb56d5e6741feab0695edcc3d13bf7e), [`afe40fb`](https://github.com/pyreon/pyreon/commit/afe40fb53e70a06e5cba99b8279765d2d9a74332), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`d4ba7e4`](https://github.com/pyreon/pyreon/commit/d4ba7e445a76b23f225cdc949926e4db04b30a60), [`d6bace6`](https://github.com/pyreon/pyreon/commit/d6bace6544a674e66315627bc73bf43c51aaafa5), [`322e7aa`](https://github.com/pyreon/pyreon/commit/322e7aaa02dba9ba08e52aa225129d8bac2e08c6), [`dfbde40`](https://github.com/pyreon/pyreon/commit/dfbde4019b6e004911904d325784e68bf15ade9c), [`6e900a6`](https://github.com/pyreon/pyreon/commit/6e900a6b521faac38acb3cf77fe897253b28ca69), [`e182184`](https://github.com/pyreon/pyreon/commit/e1821841cc91ffcd2e4aec5b29f4e985f66d2b46), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`07c831f`](https://github.com/pyreon/pyreon/commit/07c831fa40c54f39848cba4ec9e8678ea110cf82), [`2a31b90`](https://github.com/pyreon/pyreon/commit/2a31b909edc3a0d5eb86981390f7bb161d2a91da), [`7333bfa`](https://github.com/pyreon/pyreon/commit/7333bfab2baeeb8f2e90155b0f788ad28602053c), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`8ab3c24`](https://github.com/pyreon/pyreon/commit/8ab3c2429ca05366eca87a5c4575b1ccd3c78ac8), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`6b51fcf`](https://github.com/pyreon/pyreon/commit/6b51fcfbf9d7e0aa8273ed76bf720f78ea89a0c0), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`5dbb92e`](https://github.com/pyreon/pyreon/commit/5dbb92eceb5e6e824d21aef36b728cde10b221c7), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`148ce27`](https://github.com/pyreon/pyreon/commit/148ce27849e0a7e66ebbdd54639e861cdcd93fa2), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`8352284`](https://github.com/pyreon/pyreon/commit/83522844ecd1be24638f89126c25dbd0e6926e84), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`1147b4f`](https://github.com/pyreon/pyreon/commit/1147b4f0a7942ccc8ae370c1466d16e93a400989), [`5ae0b19`](https://github.com/pyreon/pyreon/commit/5ae0b1936299c729343054378c7f13227268fde1), [`f5e8ff6`](https://github.com/pyreon/pyreon/commit/f5e8ff692e6d305a80abc3f7cc6b0244d299d18f), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`739844a`](https://github.com/pyreon/pyreon/commit/739844adaecdb37d139d594793bdedf4da203a6c), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`6f6f9f5`](https://github.com/pyreon/pyreon/commit/6f6f9f5e41c874a6f865338e3877158f4550272d), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`682b41b`](https://github.com/pyreon/pyreon/commit/682b41ba9a012f5b764c6948413a7a9442606a7c), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05)]:
  - @pyreon/compiler@0.54.0

## 0.53.0

### Minor Changes

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/hooks` now owns its native lowering: the 23 platform-service hooks' descriptors live in `@pyreon/hooks/native-plugin` (declared via `pyreon.native.plugin`), importing only the plugin type from `@pyreon/native-compiler`. The compiler keeps a generated copy (`built-in-services.generated.ts`, freshness- and type-gated) so a zero-config `transform()` is unchanged and emits byte-identical output, and an app with a newer installed `@pyreon/hooks` has its plugin discovered and replacing the built-in by name. Observable change: the built-in service plugin and the registry owner of those hooks are now named `@pyreon/hooks` (was `native-compiler`), in `BUILT_IN_SERVICE_OWNER`, `pyreon-native plugins`/`explain` output and duplicate-claim errors.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- [#3824](https://github.com/pyreon/pyreon/pull/3824) [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the multiplatform (PMTC) project audit out of the web compiler and into the native one, and make the web-only package map exist exactly once.

  **Breaking (`@pyreon/compiler`, 0.x minor):** `auditNative`, `detectNativePatterns` and the `Native*` types are no longer exported from `@pyreon/compiler/audits`. Import them from the new `@pyreon/native-compiler/audit` subpath instead. The web compiler no longer carries a second generated copy of the web-only package map; `@pyreon/native-compiler` owns it (`src/web-only-packages.ts`) and the parser's import warning and the audit both read that one set. The diagnose catalog gained an entry that names the new location when an importer hits the old one.

  **`@pyreon/native-compiler`:** new `./audit` subpath exporting `auditNative` and `detectNativePatterns`. It is deliberately a separate, light entry: it needs only `oxc-parser` and the package map, so it does not pull the Swift/Kotlin emitters. It parses with oxc (what PMTC itself uses); a file oxc cannot parse is skipped, where the previous TypeScript-API parser recovered from syntax errors.

  **`@pyreon/cli`:** `pyreon doctor` `native-audit` gate now loads the audit lazily from the optional peer `@pyreon/native-compiler`. When it is not installed the gate SKIPS with an install hint (never a crash, and its category is excluded from the score rather than counted as 100).

  **`@pyreon/mcp`:** `validate` loads the native detector lazily from the optional peer. When absent, a snippet that imports `@pyreon/primitives` still gets the React and Pyreon checks, and the response says the native checks were skipped and how to install them.

- [#3838](https://github.com/pyreon/pyreon/pull/3838) [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/charts` native plugin moves out of `@pyreon/native-compiler` into `@pyreon/charts` itself (`@pyreon/charts/native-plugin`), and the compiler no longer depends on `@pyreon/charts`. Emitted Swift and Kotlin are byte-identical for every golden entry (394, none updated).

  `@pyreon/native-compiler` gains what a package-owned plugin of that size needs: a published plugin-author entry `@pyreon/native-compiler/plugin-api` (the IR types, the `EmitContext` / `ParseContext` facades, `forEachExpr`, `substituteIdentifier` and the pure spelling helpers — a plugin imports nothing else from the compiler); `CompilerPlugin.scopes` (compile-time colour-scope providers: the core keeps the `<PyreonUI mode>` / `<ColorModeProvider mode>` plumbing, the plugin supplies the scope value and may declare a scope-only element such as `<ChartThemeProvider>`); and `CompilerPlugin.stubs` + `ValidateOptions.augment` on `validateSwiftWithStubs` / `validateSwiftFilesWithStubs` / `validateKotlin` / `validateKotlinFiles` (the chart engine's type-gate stubs now come from the plugin). `pyreon-native plugins` lists the colour-scope providers.

  `@pyreon/charts` ships the plugin (manifest `pyreon.native.plugin`, optional peer on `@pyreon/native-compiler`), so `pyreon-native build|check` loads it when a source file imports the package. Behaviour change: a bare `transform()` / `createCompiler()` call with no discovery no longer lowers `@pyreon/charts` hosts, and `--no-plugins` turns them off — load `@pyreon/charts/native-plugin` yourself in that case. The engine generator moved with the registry it writes (`bun packages/fundamentals/charts/scripts/gen-native-engine.ts`); the generated runtime engine files only change their header comment.

  `@pyreon/native-cli`: plugin discovery now defaults the app to the package containing `--source` (not the working directory), so a monorepo example built from the repo root finds the libraries ITS package declares; and the source entry (`bun …/cli.ts build`, what the repo's example build scripts run) now goes through `mainWithPlugins` like the shipped bin, instead of the plugin-less `main` — which would have compiled every plugin-owned library as if it had no native lowering.

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugins can now lower code-shaped hooks, not just data descriptors. `CompilerPlugin.calls` maps a hook or function name to a recognizer that reads the call through a small `ParseContext` facade and returns the plugin's own declaration (a type plus a JSON payload) or declines with `undefined`; `CompilerPlugin.decls` maps that type to a `DeclEmitter` that renders it on Swift and Kotlin through the `EmitContext` facade (which gains `ident(name)`). The declaration is a new open `DeclIR` member, `ExtDecl`. Names are claimed from `@pyreon/*` or the plugin's `modules`, exactly like services, and two owners for one name (or a name that is also a service) fail at load naming both. `createChartHandle()` is the first lowering moved out of the core this way: it is now owned by the built-in `@pyreon/charts` plugin, with byte-identical Swift and Kotlin output. This is additive; the plugin API version stays 1.

- [#3840](https://github.com/pyreon/pyreon/pull/3840) [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/flow` native lowering moves out of `@pyreon/native-compiler` into `@pyreon/flow` itself (`@pyreon/flow/native-plugin`). The compiler no longer names `@pyreon/flow` anywhere in its source (the boundary count goes 13 → 0), and `createFlow` / `useFlow`, `<Flow>` and its satellites, the edge-path / marker / layout helpers and `<FlowWebView>` are lowered by a plugin the package ships. Emitted Swift and Kotlin are byte-identical for every golden entry (536, 142 of them flow fixtures recorded from the parent compiler before the code moved; none updated).

  `@pyreon/native-compiler` gains the hooks a code-shaped library plugin needs beyond declarations and elements, each library-agnostic and exported through `@pyreon/native-compiler/plugin-api`: `CompilerPlugin.receivers` (calls, member reads and assignments ROOTED at a plugin declaration's binding — `flow.nodes.set(x)`, `flow.config.zoom = 2`), `functions` (plain `name(args)` helpers, claimed like hooks with alias resolution), `identifiers` (library constants), `memberReads` (reads recognised by shape, `MarkerType.Arrow`), `intrinsics` (lowercase DOM tags a plugin gives meaning to inside its own renderers), `prepareEmit` + `EmitContext.fileState` (a per-file pass that may add components), `propsTypes` (a library's imported props types, with inline-type-argument struct lifting), `intrinsicAdvice`, `unlowered[module].dropped`, `ElementLowering.aliasable`, and `DeclEmitter.lifecycle` (stable host + dispose lines). The parser facade (`ParseContext`) exposes the call's arguments and the AST readers a recognizer needs, and `EmitContext` gains `component()`, `structs`, `typeText`, `inferType`, `child`, `warnOnce`, `webView`, `layoutModifiersFor` and `isFunctionName`; Kotlin lowerings receive a `KotlinEmitContext` (`intArg`). The `flow-state` declaration kind is gone from `DeclIR` (it is an `ext` declaration owned by the plugin).

  `@pyreon/flow` ships the plugin (manifest `pyreon.native.plugin` + `modules`, optional peer on `@pyreon/native-compiler`), so `pyreon-native build|check` loads it when a source file imports the package. Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers `@pyreon/flow` (load `@pyreon/flow/native-plugin` yourself; `--no-plugins` turns it off); the flow helper functions are now claimed like hooks, so a same-named user function or foreign import is left alone instead of being lowered; `<Handle>`, `<NodeResizer>`, `<NodeToolbar>` and `<EdgeLabelRenderer>` are claimed through the import guard like every other element (a same-named user component is no longer mistaken for them); and the flow-specific advice in the "DOM/SVG element has no native lowering" warning appears only when the flow plugin is loaded. The generated `<FlowWebView>` host moved with it (`bun scripts/gen-flow-webview-host.ts`).

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move form and field-array native lowering into the form package's discoverable plugin. Add generic field, iteration, callback-scope and validator hooks while preserving generated Swift/Kotlin output. Direct compiler consumers must install the form plugin explicitly.

- [#3802](https://github.com/pyreon/pyreon/pull/3802) [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks are now resolved by their import binding, not by their bare name. Three defects in how a `useX` call was matched are fixed: a function the author declared with a framework hook's name (`function useOnline() {…}`) was lowered as the framework hook; `import { useOnline } from './my-hooks'` was treated as `@pyreon/hooks`' hook, with no warning; and an aliased import (`import { useOnline as useNet } from '@pyreon/hooks'`) matched nothing, so the declaration was dropped from the emit with no warning. An aliased framework hook now lowers, and a same-named user function or a foreign import is compiled as the author's own code (a foreign import also reports why). A name that is neither imported nor declared still lowers as before, so snippets that omit imports are unchanged.
  Upgrade: if a shared source imports a framework hook through a local re-export (`import { useOnline } from './platform'`), import it from `@pyreon/hooks` instead; PMTC has no module graph, so it cannot see through the re-export.

- [#3844](https://github.com/pyreon/pyreon/pull/3844) [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/http` and `@pyreon/query` native lowering moves out of `@pyreon/native-compiler` into the packages themselves (`@pyreon/http/native-plugin`, `@pyreon/query/native-plugin`). The compiler no longer names `@pyreon/http` anywhere in its source (the boundary count goes 5 → 0; hook-name literals 142 → 136). `@pyreon/http` owns the endpoint DSL's compile-time half (the `createHttp` / `.endpoint()` scan, request resolution, the "metadata emits nothing" skip); `@pyreon/query` owns `useQuery`, `useStream`, `new QueryClient()` and `<QueryClientProvider>`, their harnesses, typing and compile-gate stubs. Emitted Swift and Kotlin are byte-identical for every golden entry (920; 192 are http / query / validate fixtures recorded from the parent compiler before the code moved; none updated).

  `@pyreon/native-compiler` gains the file-level seams a library with shared facts needs, each library-agnostic and exported through `@pyreon/native-compiler/plugin-api`: `CompilerPlugin.scanModule` (a per-file pre-pass with plugin-owned `fileState`, a `skipTopLevel` predicate for metadata-only declarations and `lowered(module, name)` for imports consumed by lowering), `requestSources` (a call of a plugin-recorded binding resolved to a concrete request, read by the core's `useFetch` and by other plugins through `ParseContext.requests` — no package edge between the plugins), `destructureCalls`, and a `null` recognizer verdict (claim a call without declaring anything, so it never falls to the generic value-const emit). `ParseContext` gains `requests`, `recordDecode`, `staticString`, `statements`, `typeArgOf` and `fileState`; `CallSite.construct` lets a recognizer claim `new Name(…)`; `DeclEmitter` gains `typing.callRead` and `asyncState` (what `<Suspense>` / `<ErrorBoundary>` read), `DeclLifecycle` gains `tailOrder` (the fetch → query → stream modifier grouping), and `EmitContext` gains `statements`. The pure AST readers the parser used (`topLevelDeclarators`, `readObjectProp`, `propName`, `staticPropKey`, `hasDynamicKey`, `literalScalar`, `readJsonLiteral`, …) are now exported for plugins. The `query`, `stream` and `query-client` declaration kinds are gone from `DeclIR` (they are `ext` declarations owned by the query plugin).

  Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers `@pyreon/query` or the `@pyreon/http` endpoint DSL (load `@pyreon/query/native-plugin` / `@pyreon/http/native-plugin` yourself; `pyreon-native` discovers them from the app's dependencies and `--no-plugins` turns them off); `<QueryClientProvider>` is claimed through the import guard (it must come from `@pyreon/query`) instead of by tag name alone. `@pyreon/lathe`'s native verifier loads the project's own `@pyreon/http` / `@pyreon/query` plugins before compiling generated output.

- [#3819](https://github.com/pyreon/pyreon/pull/3819) [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugin registries are instance-owned and reach the parser and emitters. `createCompiler` builds one `CompilerRegistries` (`services`, derived tables, `elements`) per instance from its built-in, discovered and explicit plugins, exposed as `compiler.registries`; the parser and both emitters read it through a scoped slot that `transform` installs for the duration of parse + passes + emit and restores in `finally` (re-entrant, exception-safe). `CompilerPlugin` gains an additive `elements` field (API version stays 1): a plugin's element lowerings and `services` are now lowered end to end on both targets, a hook is claimed when imported from `@pyreon/*` or a plugin's `modules`, and a `(module, tag)` pair or hook claimed by two owners is a load-time error naming both. The built-in services, `@pyreon/elements` and `@pyreon/coolgrid` lowerings are `builtIn` plugins registered through the same path (replaceable by name); the process-global `registerElementLowering`, `SERVICE_BY_HOOK` and `NATIVE_LOWERED_HOOKS` are gone (`nativeLoweredHooks()`, `createElementRegistry`, `parsePyreon(..., { registries })` replace them). Emitted Swift/Kotlin for the built-ins is byte-identical.

- [#3835](https://github.com/pyreon/pyreon/pull/3835) [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin emission of every `@pyreon/charts` host moves out of the core's `emit-kotlin.ts` into the built-in `@pyreon/charts` plugin (`plugins/charts/kotlin*.ts`, ~1,800 lines), so a chart host is claimed entirely by the element registry on both targets and neither emitter keeps a chart branch. Emitted Kotlin is byte-identical (golden corpus plus a transform-capture comparison over every chart test). `stringAttr`, `layoutModifiers`, `action`, `constExpr` and `colorScope<T>()` move from `SwiftEmitContext` up to the shared `EmitContext` (the Kotlin emitter now supplies them; the backend interface gains them), so `emit.kotlin` can read them; `SwiftEmitContext` keeps only `handlerName`, `markColorSchemeUsed()` and `hostState`, which have no Compose analogue. Two Kotlin behaviours change, both correctness fixes mirroring the Swift slice: a chart tag is claimed only when imported from `@pyreon/charts` under its own name and not shadowed (a user's own `Legend` or `Cell` component is no longer mistaken for a chart mark on Android either), and the "spread is not lowered" / "JSX-valued attribute no emitter reads" warnings run before a registry-claimed `emit.kotlin`. Additive for plugin authors (API version stays 1).

- [#3833](https://github.com/pyreon/pyreon/pull/3833) [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The last chart knowledge leaves `parse.ts`: it no longer imports `chart-hosts` or `chart-engine-structs`. Two additive plugin fields replace it. `CompilerPlugin.runtimeTypes` declares the type names a plugin's runtime provides, so a helper typed against one (`(c: TooltipContent) => string`) resolves; two plugins declaring one name is a load-time error naming both. `CompilerPlugin.refineParse` is an IR edit that runs inside parse, before helper return types are inferred, which is why it is not a `transformIR` pass (a post-parse widening of a helper parameter would leave its return inferred over the old type). The charts plugin now owns the formatter-parameter widening and its engine struct names. Emitted Swift and Kotlin are byte-identical (golden corpus, plus a new fixture recorded from the previous parser for the formatter-helper shape). `forEachExpr` moves to `expr-walk.ts` so plugins can use it. `pyreon plugins` lists runtime types and parse refinements. API version stays 1.

- [#3825](https://github.com/pyreon/pyreon/pull/3825) [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The plugin interface grows by exactly what the chart-handle lowering was measured to use, each proven by moving a real piece of it out of the core. `CompilerPlugin.memberCalls` lets a plugin claim a call EXPRESSION (`<receiver>.<method>(...)`) on a binding one of its own declarations created (receiver-keyed, so two plugins may share a method name; `undefined` declines). `EmitContext` gains `expr(e)` / `exprAs(type, e)` (emit a sub-expression, optionally steering a literal's type), `decls(plugin, type)` (the component's declarations of that kind), `state(key, init)` (memory that lives for one component and is reset between components, files and compiles), and `deferred(key, fallback?)` / `resolveDeferred(key, value)` (a value known only after the component body has emitted; an unresolved token with no fallback is an error naming the key, replacing the private `__PYREON_HANDLE_SERIES_<name>__` placeholder). `CompilerPlugin.unlowered` lets a plugin own its package's "has NO native lowering" advice and `supported` list, merged into the instance registries (`registries.unlowered`). `handle.dispatch({...})` and the `@pyreon/charts` advice now live in the built-in charts plugin; the emitters' handle-name sets, series map and placeholder regex are gone. Emitted Swift and Kotlin are byte-identical. A handle keyword-escaped by `ident` now also gets its series count (the old placeholder keyed on the raw name). This is additive; the plugin API version stays 1.

- [#3812](https://github.com/pyreon/pyreon/pull/3812) [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plugin protocol gains additive `services`, `modules`, `requires` and `builtIn` fields (API version stays 1; `SUPPORTED_PLUGIN_API_VERSIONS` is exported). `createCompiler` builds a service registry from the built-in table plus every plugin's `services`, exposed as `compiler.services` and `context.services`; two owners for one hook, a missing `requires`, or a cycle are load-time errors, and `createCompiler({ discovered })` lets a discovered plugin replace a `builtIn` one by name. New `verifyServiceTypes` checks that the types a plugin's services reference are really declared in the sources it ships, and `@pyreon/native-compiler/testing` exports `testNativePlugin`.

- [#3847](https://github.com/pyreon/pyreon/pull/3847) [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native lowering for machine, i18n, toast, a11y, table, dnd and sync moves out of the compiler into package-owned plugins. A bare transform with no plugins no longer lowers these libraries; `<Toaster/>` must be imported from `@pyreon/toast`.

- [#3854](https://github.com/pyreon/pyreon/pull/3854) [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native lowering for permissions, storage, url-state, sized-map, kinetic, elements, coolgrid, rx, feature and `useFetch` moves out of the compiler into package-owned plugins, and `@pyreon/hooks` is discovered like every other library: the compiler no longer carries a generated copy of the hooks service table, ships no built-in plugin, and `SERVICES` / `BUILT_IN_SERVICE_OWNER` are removed. A bare `transform()` / `createCompiler()` with no plugins now lowers only the core's own contract; a plugin package that fails to load is a hard error (the CLI's built-in fallback is gone) and `pyreon-native plugins` no longer prints a built-in section. New library-agnostic plugin members: `declCalls` (with `{ computed }` / `{ signal }` verdicts), `tier2Calls`, `persistence`, `rewriteElement`, `DeclEmitter.typing.member`, `ExprEmitter.reduce`, `typing.type(e, infer)`, and the `declarations` item slot. `@pyreon/native-compiler` is an optional peer of each plugin-bearing package.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

- [#3802](https://github.com/pyreon/pyreon/pull/3802) [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Eight plain service hooks (`useShare`, `useLinking`, `useHaptics`, `useNotifications`, `useBiometrics`, `useImagePicker`, `useFilePicker`, `useCamera`) are now described by data entries in a new `services.ts` and lowered through one generic `service` declaration, instead of a recognizer branch, a `DeclIR` variant and two emit branches each. The compiled Swift/Kotlin for every existing source is byte-identical (checked against the golden corpus); the only observable change is the exported `DeclIR` type: the kinds `share`, `linking`, `haptics`, `notifications`, `biometrics`, `image-picker`, `file-picker` and `camera` are gone, replaced by `{ kind: 'service', name, hook }`.
  Upgrade: a plugin that inspects `DeclIR` by those kinds should match `{ kind: 'service' }` and read `hook` (e.g. `'useShare'`).

- [#3812](https://github.com/pyreon/pyreon/pull/3812) [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fifteen more service hooks move onto the data-driven `services.ts` descriptors: `useClipboard`, `useBluetooth`, `useWakeLock`, `useDeviceInfo`, `useSafeArea`, `useScreenOrientation`, `useDeviceMotion`, `useSpeech`, `useAudioRecorder`, `useOnline`, `useAppState`, `useCrashReporter`, `useGeolocation`, `usePush` and `usePayments`. Their satellite behaviour (accessor reads that become properties, a bare-call read, Compose `.value` members, Swift start/stop lifecycle, destructure aliasing, optional-field typing) is now a small data vocabulary on the descriptor instead of per-hook module-level name sets, recognizer branches, `DeclIR` variants and emit branches. The compiled Swift/Kotlin for every source in the golden corpus is byte-identical, including the synthesized `__Obj0_<hash>` struct names.

  Observable changes: the exported `DeclIR` type loses the kinds `network-status`, `app-state`, `crash-reporter`, `geolocation`, `push`, `payments`, `clipboard`, `bluetooth`, `wake-lock`, `device-info`, `safe-area`, `screen-orientation`, `device-motion`, `speech` and `audio-recorder` (use `{ kind: 'service', hook }`). The per-binding name sets are now per component rather than file-scoped, so a binding name in one component can no longer rewrite a same-named value in another. A Compose `MutableState` member (`bt.devices`, `m.active`, `net.isOnline()`) now reads `.value` in both its member and zero-argument call forms; previously the hardware services' member form and the connectivity services' call form emitted the bare state object. `useBluetooth`/`useWakeLock`/`useDeviceInfo`/`useSafeArea`/`useScreenOrientation`/`useDeviceMotion`/`useSpeech`/`useAudioRecorder`/`useCamera` now also warn when declared inside a `<For>`/`<Show>` render callback, like every other service hook.

- [#3862](https://github.com/pyreon/pyreon/pull/3862) [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move store and state-tree native recognition, singleton emission and member rewriting into their owning package plugins. The native CLI discovers them through the package manifests; direct compiler users must explicitly load the plugins. Bare compiler transforms no longer lower these libraries. Add generic module receiver, member typing, alias-factory and scoped function emission APIs while preserving the recorded parent output.

- [#3831](https://github.com/pyreon/pyreon/pull/3831) [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Swift emission of every `@pyreon/charts` host moves out of the core's `emit-swift.ts` into the built-in `@pyreon/charts` plugin (`plugins/charts/swift*.ts`, ~2,000 lines), declared as one element lowering whose `emit.swift` entry the registry reaches. Emitted Swift is byte-identical (golden corpus plus a transform-capture comparison over every chart test); Kotlin has no `emit.kotlin` on the lowering yet and falls through to the core's chart branch. `EmitContext.expr` / `exprAs` take an optional indentation, and `emit.swift` now receives a `SwiftEmitContext` that adds the members only the Swift emitter has state for: `stringAttr`, `layoutModifiers`, `action`, `handlerName`, `constExpr`, a read-only `colorScope<T>()`, `markColorSchemeUsed()`, and a `hostState` slot (`declare` / `lines` / `replaceFrom` / `freshSuffix`) — each added only because the moved code uses it. Two behaviours change, both correctness fixes: a chart tag is claimed only when imported from `@pyreon/charts` under its own name and not shadowed (a user's own `Legend` or `Cell` component is no longer mistaken for a chart mark), and the "spread is not lowered" / "JSX-valued attribute no emitter reads" warnings now also run before a registry-claimed `emit` lowering, so `<PieChart {...props}>` and a spread on any plugin element warn instead of silently dropping props. Additive for plugin authors (API version stays 1).

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move PyreonUI and PyreonUIProvider native rendering into the ui-core package's discoverable compiler plugin. Add scoped element emission that restores provider state after nested calls and exceptions.

- [#3845](https://github.com/pyreon/pyreon/pull/3845) [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/validate` / `@pyreon/validation` native lowering moves out of `@pyreon/native-compiler` into the packages themselves (`@pyreon/validate/native-plugin`, `@pyreon/validation/native-plugin`). The compiler no longer names either package in its source (boundary baseline: `@pyreon/validate` 5 -> 0, `@pyreon/validation` 8 -> 0). Ownership follows activation: `@pyreon/validation` owns the `zodSchema` / `valibotSchema` / `arktypeSchema` recognizers and the shared schema model (walker, Swift / Kotlin emitters, URL rules, form validators, response-type evidence); `@pyreon/validate` owns `s.object`, `withField` and `safeParse`, and registers the shared model under its own plugin name, so neither needs `requires` (discovery only sees an app's DECLARED dependencies). Emitted Swift and Kotlin are byte-identical for every golden entry (964; 22 more validate fixtures were recorded from the parent compiler first, covering the schema paths the corpus never reached; none updated).

  `@pyreon/native-compiler` gains four library-agnostic module-level seams, exported through `@pyreon/native-compiler/plugin-api`: `topLevel` + `items` (the open `ExtModuleItem`: a plugin's own file-scope declaration, emitted in a plugin-declared slot, with a `legacyList` hash lane, value/type `bindings` and `fieldValidators` a `useForm({ schema })` reads), `methodCalls` + `exprs` (the open `ext-expr` node, rendered, typed, renamed and hashed by its owner; the key `'*'` sees every method call), `refineStructs` (decode types settled from items) and `finishModule`. `ParseResult.fieldMetas` / `zodSchemas` and the `schema-validate` expression kind are gone (`moduleItems` / `ext-expr`); the plugin-api also exports the pure spelling helpers the emitters share with plugins (`KOTLIN_INT`, `swiftCodingKeysLines`, `localBase`, `kotlinMember`).

  Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers schemas (load the plugins yourself; `pyreon-native` discovers them and `--no-plugins` turns them off); the Tier-2 declines (`withField`, `zodField`, …) now require the call to be imported from the package; the `useForm({ schema })` "no declaration" warning names its libraries from the loaded plugins; a rename for a value/type clash can no longer land on a name a nested schema already takes. `@pyreon/lathe`'s native verifier loads the project's own `@pyreon/validate` / `@pyreon/validation` plugins before compiling generated output.

### Patch Changes

- [#3848](https://github.com/pyreon/pyreon/pull/3848) [`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `PyreonWebView` now enables `WebSettings.domStorageEnabled` by default, so `localStorage`/`sessionStorage` work in hosted pages (they threw a `TypeError` before; iOS WKWebView already had them). New `<WebView domStorage={false}>` opt-out (native only, literal value): Android leaves DOM storage disabled, iOS uses a non-persistent data store. Default emit is unchanged; a non-literal `domStorage` warns and keeps the default.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hide file-level plugin item receivers when callback parameters shadow their bindings, and restore ownership after nested callbacks return or throw.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Retry native capability probes after interrupted compiler processes instead of caching toolchain absence. Reject failed Observation probes when native validation is required, including multi-file validation, and preserve the probe diagnostic.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Use Double storage and consistent mutation/clamp conversions when a native counter has fractional seeds, bounds, or writes. Preserve integral counter output.

- [#3818](https://github.com/pyreon/pyreon/pull/3818) [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/coolgrid` and `@pyreon/elements` lowering moves out of the emitters into element-lowering plugins (`plugins/coolgrid.ts`, `plugins/elements.ts`) that use only the new `EmitContext` facade, registered through an element-lowering registry keyed by `(module, tag)` with the same import guard as before. The compiled Swift/Kotlin for every source in the golden corpus is byte-identical. `parse.ts` now records the import source of any tag a registered lowering claims, and normalises any scoped sub-path import (not only `@pyreon/*`) to its package root. No public API change: the registry is internal for now.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower string truthiness in native conditions, count UTF-16 units for JavaScript-compatible form validator lengths on Swift, and preserve returns and side effects in form submit callbacks on Kotlin.

- [#3860](https://github.com/pyreon/pyreon/pull/3860) [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Infer fractional default arguments before helper and singleton method return types. Emit integer-to-Double conversions for known helper, store, and model signatures, including numeric arrays. Infer store computed values and cumulative model views within their own field scope so fractional state produces valid Swift and Kotlin.

  Decline top-level helpers with unsupported array/rest parameters or defaulted destructures even when default inference makes their return type known. Report the unsupported signature instead of emitting a function with missing parameters.

- [#3801](https://github.com/pyreon/pyreon/pull/3801) [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a minimal nested response (`{ data: { id } }`) generating mismatched Swift and Kotlin types, and make the native reach report honest about it ([#3784](https://github.com/pyreon/pyreon/issues/3784)).

  `@pyreon/native-compiler`: a response shape named at two sites (a render callback parameter and a `useQuery<T>` generic) now resolves to one declared type on both targets. The lifted/declared struct was keyed by its field types (`ref:Name`) while the annotation site keyed the same shape as `obj{…}`, so the lookup missed; Kotlin then synthesized a second class without asking whether the shape was already named, and Swift's single-field fallback collapsed `{ data: T }` to the inner `T`. Shape keys now expand references to declared structs, and Kotlin consults the declared shapes before synthesizing.

  `@pyreon/lathe`: a native module imports `zodSchema` only when it declares a named model binding (an unused import drew PMTC's misleading "zodSchema has NO native lowering" warning); the verifier no longer demands a schema marker for an inline `z.object(…)` response; and an operation whose module failed to lower or compile is reported `web-only` with the first real cause instead of `web+native`.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Emit rate-limited Kotlin callbacks with a local return label and Unit return semantics. Concise callbacks, returned mutations and early returns now compile without illegal non-local returns. Returned expressions still execute for their side effects.

- [#3804](https://github.com/pyreon/pyreon/pull/3804) [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: field, parameter, case and member names that are reserved words no longer produce invalid Swift/Kotlin. `zodSchema(z.object({ operator, where }))` (and every sibling spelling: `s.object`, `defineFeature`, `defineStore`/`model` members, discriminated-union cases, `<For>` item parameters and `by` key paths, Kotlin enum entries `init`/`constructor`) now escapes the name with ONE policy (`swiftIdent`/`kotlinMember`) at the declaration and every access, keeping the JSON key intact (backticked Swift properties synthesize the original `Codable` key; non-identifier keys get `CodingKeys`). Swift's `@Observable` macro rejects backticked properties, so a keyword store/model member is spelled `name_` there. The Swift keyword table also gained `precedencegroup`, `await`, `async`, `unsafe`, `willSet` and `didSet`, which swiftc rejects as identifiers.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower nested native collection transforms recursively, including namespace and standalone import aliases. Calls such as `rx.take(rx.reverse(ids), 2)` now emit Swift and Kotlin collection operations without trying to invoke an intermediate array. Lexical import recognition preserves local shadows and foreign functions, and incompatible compiler versions receive an upgrade instruction.

- [#3795](https://github.com/pyreon/pyreon/pull/3795) [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Show fallback={…}>` now lowers on Swift and Kotlin: the fallback is emitted as the `else` branch of the same condition (it was silently dropped, `warnings: []`, so the screen started empty). A JSX element, fragment, or accessor returning one lowers; `<Suspense>`/`<ErrorBoundary>` share the same fallback reading (fragments now work there too). Any fallback shape that cannot lower, and any other JSX-valued attribute on a built-in tag that no emitter reads, is now a named warning instead of a silent drop.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Preserve component-local SizedMap instances across native rerenders with SwiftUI state and Compose remember. Keep its own size, get, set, has, delete and clear surface instead of rewriting it as a platform dictionary or constructing a fresh cache inside handlers. Add an opt-in declConstructs plugin hook so mutable classes can declare their storage and types without changing existing call recognizers.

  Resolve SizedMap constructor imports by lexical identity in both declaration and expression lowering, preserving aliases while leaving shadowed parameters and local bindings alone.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Recognize aliased native UI providers and preserve their registered colour scope. Scope lookup applies the same module/import guard as the provider renderer, so foreign components with matching names remain unclaimed.

- [#3874](https://github.com/pyreon/pyreon/pull/3874) [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Warn when a `@pyreon/*` package that lowers through its own native compiler plugin is imported but its plugin is not loaded. Since the package-owned lowering migration, such imports (for example `<PieChart>` from `@pyreon/charts`) were emitted verbatim with no warning and the native build then failed with "cannot find 'PieChart' in scope". The new warning names the package and the fix: declare it in the app's dependencies so the native CLI discovers its plugin, or pass the plugin to `createCompiler({ plugins })`.

- [#3875](https://github.com/pyreon/pyreon/pull/3875) [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native validation cache no longer reuses a toolchain-availability answer across environments. The probe was keyed only on the resolved `kotlinc`/`swiftc` binary, so an answer recorded with a full `PATH` was replayed in an environment where the same launcher could not start (missing `/usr/bin` tools or a different `JAVA_HOME`). The compile then failed at launch, and that failure was cached as a compiler rejection and served to every later run, including ones with a healthy `PATH`. The probe is now keyed on `PATH` and `JAVA_HOME` too, so a broken environment reports the toolchain as unavailable and caches nothing.

  The Kotlin verdict-cache key also carried an empty compiler version: `kotlinc -version` prints to stderr and the probe read stdout, so a `kotlinc` upgrade never invalidated a stored Kotlin verdict. The probe now reads both streams.

- Updated dependencies [[`950303f`](https://github.com/pyreon/pyreon/commit/950303f0fa398fa96af02e4c22906e8aafaaf7e0), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`078f0f2`](https://github.com/pyreon/pyreon/commit/078f0f29d77f08f576ddd4360e0919ba47a983f5), [`a7753fb`](https://github.com/pyreon/pyreon/commit/a7753fbab0452c2cccfd13dbc034539d87908424), [`bdc0e22`](https://github.com/pyreon/pyreon/commit/bdc0e222f95170c41a2a6703aba3277eff09c3a4), [`514054a`](https://github.com/pyreon/pyreon/commit/514054a2fa3c946dd57ec5b894ccaf057f7714e4), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5)]:
  - @pyreon/compiler@0.53.0

## 0.52.0

### Minor Changes

- [#3503](https://github.com/pyreon/pyreon/pull/3503) [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC audit fixes: every emitted Swift/Kotlin string literal goes through one target-language quoter (`$` is escaped for Kotlin — a `'due: $total'` literal beside a signal read the signal on Android; control characters are legal on both targets; a literal `\(` in JSX text no longer becomes a live Swift interpolation). String-literal-union enum cases, quoted object keys and Kotlin named arguments are valid identifiers (`'top-left'` → `topLeft = "top-left"` / `` `top-left` ``, Swift structs gain `CodingKeys` so JSON keys round-trip). `parseInt(s, radix)` honours the radix, and a Double string-concat operand prints as JS does (`'pct=' + 250.0` → `pct=250`).

- [#3117](https://github.com/pyreon/pyreon/pull/3117) [`4cae873`](https://github.com/pyreon/pyreon/commit/4cae873e6e08f785b4d7616611325e14c7421fb1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A canonical primitive that falls through to the generic component emit now warns
  by name, on both targets.

  Generic emit writes `<Tag a={b}>` as a constructor call. That is right for a user
  component and can never be right for a canonical primitive — `Field` and
  `Toggle` are not SwiftUI types and `Field` is not a Compose composable — so the
  build failed with `cannot find 'Field' in scope` / `unresolved reference
  'Field'`, naming a symbol the author never wrote.

  Four such cases were already covered by a hand-maintained list of required props.
  The list was missing `<Field>` without `onChangeText`, `<Toggle>` without
  `onChange` and `<Modal>` without `open`: the same mistake, uncompilable in the
  same way, with nothing said. The check now keys on the OUTCOME instead — arriving
  at generic emit IS the failure — so there is no list to keep in sync and a
  primitive added tomorrow is covered the day it is added. A user component that
  shadows a primitive name is unaffected.

- [#3416](https://github.com/pyreon/pyreon/pull/3416) [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Warn when a user type shadows a generated chart-engine type

  PMTC merges the generated chart engine's 137 struct and enum declarations into
  any file importing `@pyreon/charts/plot`, and the emit constructs them by BARE
  name (`Slice(value:label:)`). A page declaring its own `interface Slice`
  therefore shadowed the pie datum's — `invalid redeclaration of 'Slice'` in the
  single-file compile gates, a type mismatch at every engine call in a real
  two-module app — with no warning at all.

  `gen-chart-engine.ts` now publishes `CHART_ENGINE_DECLARED_NAMES` beside the
  struct list, from the same parse, and `transform()` names any collision with
  the mechanism and the fix. Only TYPES are listed: engine functions can overload
  on both targets, and the engine's module constants are emitted `private`, so
  warning on either would ask a user to rename working code.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine's value and category axes draw split areas (`ChartSpec.ySplitArea`: bands between the ticks, the colours cycled from the axis start, one per category on a category axis), and a value axis draws minor ticks and minor split lines, each interval cut into a set number of pieces. Series labels take a rotation (about the anchor, with the offset turned with it, as zrender does), an offset, `align` and `verticalAlign`. All of it crosses to iOS and Android through the generated engine.

  The native chart spec printer wrote every array field as numbers, which turned a colour list into `[NaN, NaN]`. It now keeps strings.

- [#3386](https://github.com/pyreon/pyreon/pull/3386) [`e83a9bf`](https://github.com/pyreon/pyreon/commit/e83a9bfd2ce0d1697ee25618ba01d9840a1e6415) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two marks the cartesian surface was missing, and two that were unreachable.

  **`band(low, high)`** — a filled REGION between two value channels: a
  confidence interval, a min/max range, a forecast cone. Distinct from `area`,
  which closes to the axis floor; a band's two edges are both data. Distinct
  from the `errorLow`/`errorHigh` whiskers too — those decorate a value per
  datum, this is the mark. A datum joins the band only when BOTH bounds are
  finite, because half a bound is not a region.

  **`stackedArea(y)`** — `stackedBars`' continuous sibling. Each series fills
  between the running total below it and its own top, so the outline of the
  topmost series is the total. Only non-negative values stack, on the same
  reasoning as the bars.

  Both carry their own second-channel plumbing: `Series.values2` is the band's
  lower bound, kept apart from `errLow`/`errHigh` deliberately so that "draw a
  whisker" and "draw a region" are not the same request. Both lower to native,
  and both real toolchains compile the emit.

  **`waterfall` and `histogram` were documented as importable and were not
  exported.** They existed, they lowered to native, the manifest named them as
  importable bindings — and `import { waterfall } from '@pyreon/charts/plot'`
  was `undefined`. Nothing caught it because the only code importing them was
  the native compiler's own tests, and PMTC parses its input rather than
  resolving it, so those imports never had to exist. Both are exported now, and
  a TOTAL test over the marks module locks the surface: a mark added later has
  to be reachable rather than silently joining them.

  **`showValues` now works on every mark kind.** It was documented as "draw each
  value above its bar" and honoured by bars and waterfall only; on line, area,
  points, stacked, grouped and stackedArea it was a silent no-op — which reads
  as "the option does not apply here" and was really "nobody wrote the branch".
  Each kind labels where its geometry allows: outside the free edge for bars,
  grouped and waterfall, above the point for line, area and points, and INSIDE
  the segment for stacked and stackedArea, which have no free edge to hang a
  label from. A stack prints the segment's OWN value, not the running total the
  outline already shows. The lock is total over the mark kinds, so a kind added
  later has to answer the question.

  **`markers` now draw on the horizontal frame and on stacked / grouped
  series.** They were skipped on all three — a silent no-op on shapes where
  `annotations` drew perfectly well. The skip was not arbitrary: a stacked datum
  is drawn at its RUNNING TOTAL in a band-centred segment, so pushing it through
  the point-like placement would have put the marker where the data never
  appears, and refusing beat lying. The invariant worth keeping is therefore "a
  marker never lands somewhere the datum is not", not "these shapes have no
  markers" — so the anchor is now read back from the same layout the paint used:
  the top centre of a vertical segment, the right end of a horizontal one.

  **The grammar got `<Layer>` and `<Band>` too — and that gap was self-inflicted.**
  `stackedArea` was added to the native compiler's tag map first, which quietly
  claimed a `<Layer>` the web grammar had never heard of: the same source would
  have compiled natively and rendered nothing in a browser. Both tags now exist
  as components, `<Band low high>` has its own desugar branch (a region has two
  bounds and no single `y`, so the generic path rejected it), and the two copies
  of the tag set — the grammar's and the compiler's — are asserted against each
  other from both ends, since the compiler cannot import the package that really
  owns them.

- [#3446](https://github.com/pyreon/pyreon/pull/3446) [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Adds `<ChordChart>` — flows between categories as ribbons across a circle.

  It takes sankey's `{ nodes, links }` verbatim, so moving a spec between the two
  is a one-word edit. The difference is what the layout encodes: a sankey lays
  flows on an axis, so it reads a direction and wants an acyclic graph; a chord
  closes the circle and drops both, which makes a flow that goes BOTH ways
  (imports and exports, migration between regions, a confusion matrix) its
  ordinary case rather than its awkward one.

  Lowers to SwiftUI and Jetpack Compose like its neighbours, compile-proven on
  both real toolchains.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts: a horizontal bar chart (a category y axis over a value x axis) now lays out as ECharts does — it previously drew nothing, on web and native — including split areas and minor lines on the value axis. A scrolling legend clips the entry the window cuts instead of dropping it, pages vertically, and honours `pageButtonPosition: 'start'`; the draw list gains `clip` / `unclip` commands, executed by the canvas, SVG, SwiftUI and Compose painters. Rich and multi-line labels now rotate as one block, with ECharts' line height.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts look right out of the box:

  - **Legend and colour by label** (web and native). Marks sharing a label share one legend entry, which toggles all of them, and one palette colour, as ECharts treats a series name. An area under a line, both labelled Revenue, no longer shows two Revenue swatches in two colours.
  - **Area marks** fill translucent (0.3) by default instead of opaque; the new `areaOpacity` mark option sets it.
  - **Charts follow the page's declared scheme.** They read the CSS `color-scheme` on `<html>` when it names one, else the OS preference, so a site with its own theme toggle gets matching charts.
  - **Dark gauges.** Under a non-default theme a gauge takes the theme's text and label colours instead of ECharts' light-theme greys.
  - **Candlesticks.** A candlestick's x labels thin and slant to what fits instead of overlapping, and its zoom's opening window is applied.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Better chart defaults and a few long-requested grammar props.

  - **Palette.** The default palette is re-picked so every colour clears 3:1 against the background (WCAG 1.4.11, in both light and dark), and the first four series stay distinguishable under deuteranopia and protanopia. Light and dark keep the same hue per series. Charts that relied on the old default colours will change colour.
  - **`<Legend direct />`** labels each line at its last point, in the series colour, instead of drawing a legend box. Labels that would collide are nudged apart, and the plot reserves room on the right for them.
  - **`<Zoom window={{ start, end }} lock />`** opens a zoomed chart on a window and optionally pins its span.
  - **`<Cell visualMap />`** draws a continuous legend over the data's own extent in the theme's ramp; a `visualMap({ domain, … })` spec still works.
  - **`<Candle>` beside `<Zoom>`** opens its navigator on the given window.
  - **Typed marks.** `const RowBar = Bar<Row>` narrows `y` to `Row`'s keys with zero runtime cost, and the native compiler lowers the alias like the mark it names.

  All of these lower to iOS and Android.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A scrolling legend now pages as ECharts' does. When the entries overflow, they stay on one line, clipped short of the page controller at the end: a prev arrow, `{current}/{total}` and a next arrow, each arrow dimmed when there is no page that way. Pages break where ECharts breaks them, so an entry the edge cuts opens the next page. Clicking an arrow pages it.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine's default tooltip rows show what ECharts shows: a header and, per value, a round colour swatch, the name, and the value in bold at the right, comma-grouped (`2,500`) unless a `valueFormatter` shapes it. The box is edged in the series colour for an item tooltip. A pie's family tooltip no longer appends a `(100%)` share.

  The rows are built by the new engine `renderTooltipRows` / `pieTipRowsWith`, so iOS and Android draw the same rows.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The events/actions model for `<PlotChart>` (ECharts' `on(...)` / `dispatchAction`, Pyreon-shaped). `selectedMode="single" | "multiple"` pins a picked datum (click or keyboard Enter) with a heavy outline that stays and reports the pinned set through `onSelectChange` (GLOBAL indices); `onHighlight` reports the hovered datum and -1 on leave, `onLegendChange` the hidden series, `onZoom` the window — each from one source of truth, so a dispatch fires them exactly as a gesture does. `createChartHandle()` is the imperative handle: a link (`zoom`, `hover`) plus `selected` and `hidden` signals that ARE the chart's state, and `dispatch` over `highlight` / `downplay` / `select` / `unselect` / `toggleSelect` / `legendSelect` / `legendUnselect` / `legendToggle` / `dataZoom` / `restore`; a handle passed as `link` to siblings connects them. The engine draws the emphasis itself — `ChartSpec.emphasis` puts a faint band under the highlighted column and outlines its bars and points, a heavier outline on a pin — so the SVG and the generated native engines carry it in the same draw list. On native the new props warn by name (event props included, which the old filter never matched) and the chart renders without them.

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The grammar covers the row-array families. `<Plot>` takes four family marks — `<Arc value label color? innerRadius?>` (pie / donut), `<Stage value label color? sort? gap? …>` (funnel), `<Cell x y value colors? gap?>` (heatmap) and `<Candle open high low close upColor? downColor? widthRatio?>` (candlestick, the plot's `x` channel labels each period) — and renders that family's host instead of the cartesian plot, channels as accessors, the mark's options where the host keeps them; `<Tip>`, `<Legend>` and `<Axis y format>` still apply. One family per plot: a second family mark, or a cartesian mark beside one, is reported and ignored. Two more cartesian children: `<Label text at series color radius>` declares the engine's datum-anchored point markers (`at="max"` / `"min"` / an index) and `<Rule x>` a vertical reference line. On native the compiler desugars a family plot to the host it names, byte-identical to writing that host directly, so the accessor inlining, the chrome, the tap and the entrance are inherited. `Label`, not `Text`: `<Text>` is the canonical primitive and the native compiler dispatches on the tag name.

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **The grammar: `<Plot>` with mark children.** `<Plot data={rows} x="month"><Bar y="revenue" /><Line y="target" /><Axis y format={currency('$')} /><Tip /><Legend /></Plot>` — channels are FIELD NAMES (typed `keyof T`) or accessors, marks are JSX children (so layering is composition and a `<Show>` around a mark is ordinary Pyreon), and `<Rule>` / `<Axis>` / `<Tip>` / `<Legend>` / `<Zoom>` declare annotations, axes, the tooltip, the legend and zoom/navigator/presets/brush/linking as data. Marks are branded components `<Plot>` scans structurally (the `Switch`/`Match` precedent) and resolves into the `marks={[bars(…)]}` props `<PlotChart>` already takes — the array form stays the config form and the two are one spec. A `color` channel on `<Plot>` pivots long-format rows into one series per distinct value (categories from `x`, gaps where a pair is absent, bars grouped unless `stack`). `resolveGrammar` and `channel` are exported.

  Native: the compiler desugars `<Plot>` to the `<PlotChart marks>` element the plot host lowers — the grammar form emits byte-identical Swift/Kotlin to the array form — while the runtime `color` pivot and a stray mark outside `<Plot>` warn by name.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The technical indicators are now `<Chart>` marks: `<Sma y window>`, `<Ema y window>`, `<Trend y>` and `<Bollinger y window k>` (a filled envelope `k` standard deviations wide, 2 by default, plus its middle line). They draw exactly what the array form's `sma`, `ema`, `trend` and `...bollinger` factories draw. Under a `color` pivot each series gets its own indicator over its own column. A mark with no `window` is skipped with a dev warning.

  Each indicator component carries its own factory, so a `<Chart>` without one does not bundle the indicator arithmetic. The resolver code shared by all indicators adds about 0.2 KB gzipped to `<Chart>` + `<Line>` (43.9 KB to 44.1 KB).

  On iOS and Android the compiler desugars the tags to the same `sma` / `ema` / `trend` / `...bollinger` calls, and the emit is byte-identical to the array form when `window` and `k` are numeric literals. The charts import migration lists the new names.

- [#3416](https://github.com/pyreon/pyreon/pull/3416) [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Legend PLACEMENT crosses to native — `legendPosition` lowers, and an 8px divergence closes

  `chrome.ts` already crossed what a legend LISTS and what a tap SAYS. Where the
  legend GOES stayed in the web host as a four-branch block, so the native
  emitters drew every legend at the top and warned that `legendPosition` does not
  lower — and the one placement both targets did implement disagreed anyway: the
  emit drew the legend at `x: 0` across the full width while the web host inset it
  by 8 on each side and pushed the plot 8 further down.

  `placeLegend(entries, area, position, opts, measure)` in the crossing
  `legend.ts` is now the single implementation. The web host calls it, both
  emitters call it, and `legendPosition` (`top` / `bottom` / `left` / `right`)
  lowers on every host that draws its chrome through the shared seam — a side
  legend narrows and indents the plot on a phone exactly as in a browser, with the
  tap offset folded into the chrome's own `tapX` so no host can forget it.

  The four hosts whose engines draw their own frame (Gauge, Candlestick, Heatmap,
  Boxplot) do not read the prop and still say so. `legendColumnWidth` moved from
  the web host into `legend.ts` with it, and the runtime gained
  `pyreonShiftCmdsXY` for the two-axis offset a side legend needs.

  Separately, every unlowered `<PlotChart>` prop now says WHY. Sixteen of the
  nineteen warned with only their name — a status, not a reason — against this
  repo's own standard, which `<MapChart>`'s decline had a spec for and nothing
  held the rest to. The reasons divide deliberately into two kinds: a prop whose
  MECHANISM is the web platform (a DOM element, a hover, a download) and one that
  is EMIT WORK, so a reader can tell a wall from a backlog item.

  `<PlotChart>` carried its OWN copy of the four branches — a THIRD
  implementation — and the copies had already drifted: a top legend sat at
  `x: 0` there and `x: 8` in the family hosts, and a bottom one reserved
  `height + 4` against `height + 8`. Neither difference was reported by anything.
  It now calls `placeLegend` too, so the plot host, the sixteen family hosts and
  both native emitters share one placement.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native charts now expose their data to screen readers, not just a one-sentence description.

  - **iOS:** the plot host carries an `AXChartDescriptor` (`.accessibilityChartDescriptor(PyreonChartDescriptor(input))`), so VoiceOver offers the Audio Graph and its per-point data explorer.
  - **Android:** `PyreonChartPoints` places one TalkBack node per visible category over its column, labelled with the web table's row ("art, Score 91"). The nodes take no pointer input, so taps still reach the canvas. A zoomed chart labels its visible rows from the full data. Decimated and continuous-x charts keep the description alone.

  Both are built from the same `A11yInput` as the description and the web's hidden table.

- [#3376](https://github.com/pyreon/pyreon/pull/3376) [`9f271ae`](https://github.com/pyreon/pyreon/commit/9f271aeb2c28c58a04d443c945d30c8114a355ff) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every native chart canvas is now NAMED, and the plot host is DESCRIBED from its own data.

  A canvas is one opaque node to a screen reader. The web hosts have always answered that with the engine's `describeChart` sentence as the `aria-label` plus an offscreen table; natively only a `title` was ever applied — so an untitled chart was a blank rectangle to VoiceOver and TalkBack, and a titled one said its title and nothing about its data.

  - `a11y.ts` crosses with the engine (`ENGINE_FILES`), so `describeChart` / `chartTable` are generated into `PyreonChartEngine.swift` / `.kt` and both targets read the SAME sentence the web does. Its two subscript reads are bounds-checked for the native subset (a Swift subscript is never optional), which also fixes a real web edge: a series longer than the categories, or shorter than its siblings, now renders an empty cell instead of reading past the end.
  - Both emitters apply the label in the web host's order of precedence: an explicit `accessibilityLabel`, else the data description (the plot host, built from the series and categories the canvas painted and through the chart's own `format`), else `title`, else the family word (`chartDefaultLabel`: `PieChart` → "Pie chart", `PlotChart` → "Chart"). The description is emitted INSIDE the scope holding the hoisted series, which is the only place those bindings exist.
  - Device-asserted on both platforms: the tasks showcase's bar chart is queried for its label / content description and must carry the title, the series and the category count.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<FunnelChart>`, `<PieChart>` and `<GaugeChart>` lower to native. The accessor-prop hosts map their rows through the accessor bodies INLINED into one closure (`rows.enumerated().map { (i, d) in FunnelStage(value: Double(d.total), label: d.name, color: …) }` / `mapIndexed`), with the shared palette for an absent `color`; a block-bodied accessor warns by name. `onSelect` (already an index on these hosts) and `onSelectIndex` lower to the tap over `hitFunnel` / `hitArc`. `<GaugeChart>` lowers with its fixed half-circle box and the value text; `<PieChart showLegend>` renders without the legend and says so. README: the native-geometry section lists them.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart brush onBrush>` lowers natively — the last gesture surface. `brush.ts` is now a crossing engine module (`brushRange`: a pixel span → a GLOBAL inclusive datum range under the window; `brushBand`: where a committed range sits on the plot through the window; `renderBrushBand`: the translucent band with dashed edges) that the web host consumes unchanged and that generates into `PyreonChartEngine.swift/.kt`. On iOS and Android a plain drag on the plot selects (the web's rule without `dataZoom`), the band is drawn inside the chrome wrap, a plain tap clears the selection, and a NAMED `onBrush` handler receives `BrushRange | null`. With `dataZoom` on, the web brushes on Shift+drag, which touch does not have, so that one combination stays web-only and warns by name; an inline `onBrush` arrow warns by name too (the brush still selects). `@pyreon/charts/plot` also exports `brushBand`, `renderBrushBand` and the `BrushRange` / `BrushBand` types.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<CalendarChart>` and `<ParallelChart>` lower natively. Their web props have no native form — a `values` record, rows mixing strings and nulls — so the host spec gained per-prop literal adapters: `values={{ '2026-01-05': 3 }}` becomes `[CalendarValue(date:value:)]`, `rows={[['4', 30], ['8', null]]}` becomes `[[Double]]` with a category resolved to its index through the `axes` literal and every gap a NaN — exactly what the web's `calendarValues` / `parallelRows` compute at runtime. A non-literal record, a category cell without an inline `axes` literal, or an unlowerable cell warns by name and emits nothing; `rowColor` warns by name and the chart renders without it.

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native chrome parity for the family hosts.** `showTitle` / `subtitle`, `showLegend` and `tooltip` now lower on every generic and accessor host (treemap, sunburst, tree, river, sankey, graph, gantt, polar, calendar, funnel, pie) on both native targets — not only on the plot host. The legend's entries and the tooltip's lines come from ONE crossing module, `chrome.ts` (`treemapLegend`, `sankeyTip`, `pieTip`, … plus `renderTooltip`, which draws the box into the draw list), and the web canvas host now calls the same functions, so what a legend lists and what a tap says agree by construction. On native a tap shows the tooltip and a tap on nothing dismisses it; a host with a tap lays out ONCE (the paint and the hit used to compute the layout twice). `animate` is the one chrome prop still named as unlowered.

  PMTC: an annotated local (`const e: LegendEntry = { … }`) steers its object literal to the named struct — the field set alone picked a same-shaped sibling (`Slice` for a `TooltipRow`) or, with an optional field omitted, no struct at all (a tuple); `readonly T[]` / `ReadonlyArray<T>` lower like `T[]`; `keyof` / `unique` warn by name.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart dataZoom>` lowers to native: a pinch (SwiftUI `MagnificationGesture`, Compose `detectTransformGestures`) and a pan drive the engine's fraction window (`zoomWindow` / `panWindow`), the rows are sliced through `sliceRange`, accessors keep their GLOBAL index and `onSelect` reports global indices. `zoom.ts` is rewritten in the crossing subset (`sliceRange` returns a named `SliceRange` computed without `Math.floor` / `Math.ceil`) and crosses into the generated engine; `brushRange` moves to `./brush` (web). The Swift emitter gains a host-state splice: an expression host can register `@State` properties on its component.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Calendar geometry joins the generated native chart engine. `layoutCalendar` / `renderCalendar` / `calendarDomain` / `hitCalendarIndex` are rewritten Date-free (proleptic-Gregorian civil arithmetic in exact Doubles: `daysFromCivil`, `civilFromDays`, `weekdayOfDays`, `parseIsoDays`, `formatIsoDays` — all new exports) and bundled into `PyreonChartEngine.swift` / `.kt`. BREAKING for direct engine callers: `calendarDomain` and `renderCalendar` take a `CalendarValue[]` (`{ date, value }`) instead of a record — wrap a record with the new `calendarValues(record)`; `calendarDomain` returns a `Domain` (`{ min, max }`) and `CalendarOptions.domain` is a `Domain`, not a tuple; `CalendarLayout` gains `startDay` / `days`. `parseIsoDate` / `formatIsoDate` (epoch ms) and the nullable `hitCalendar` move to `engine/calendar-web.ts`, `calendarToSvg` to `family-svg.ts` — the `@pyreon/charts/plot` re-exports and `<CalendarChart values={record}>` are unchanged.

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The funnel family's geometry (`layoutFunnel` / `renderFunnel` / `hitFunnel`) joins the generated native chart engine — one TypeScript source, compiled by PMTC into `PyreonChartEngine.swift` / `.kt`, so a funnel lays out identically on iOS and Android. `funnelToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Gantt geometry joins the generated native chart engine, built on the calendar family's Date-free civil arithmetic. BREAKING (pre-1.0, clean API): time is DAYS since 1970-01-01 everywhere — `GanttTask.start` / `end` and `GanttOptions.today` are ISO `YYYY-MM-DD` strings only (epoch-ms values and the `Date.parse` fallback are gone; convert with `formatIsoDate`), `GanttOptions.domain` is a `GanttRange` (`{ start, end }`, ISO) instead of a tuple, `GanttLayout.domain` is a `Domain` (`{ min, max }` in days), `GanttRow.startMs` / `endMs` become `startDay` / `endDay`, `GanttRow.label` is the name string with `labelAt` beside it, and `GanttLayout.today` becomes `hasToday` + `todayX`. `ganttTicks` takes and returns days (`GanttTick[]`, `x` filled by the layout). The engine answers hits as an index (`hitGanttIndex`); the nullable `hitGantt` lives in `engine/gantt-web.ts` and `ganttToSvg` in `family-svg.ts` — the `@pyreon/charts/plot` re-exports and `<GanttChart>` are unchanged.

- [#3173](https://github.com/pyreon/pyreon/pull/3173) [`6c32d06`](https://github.com/pyreon/pyreon/commit/6c32d06f66afbb7fd50613e757c0b7c8dcaff957) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart engine crosses to native as GENERATED runtime source: `gen-chart-engine.ts` compiles the ten `@pyreon/charts` engine modules through the real PMTC transform (zero warnings is a hard precondition — a warning is a silently-gutted function) into committed `PyreonChartEngine.swift` / `PyreonChartEngine.kt`, with the draw-list types renamed to the canvas-owned `PyreonChartPt`/`PyreonChartRect`/`PyreonDrawCmd`. The Swift emit is publicized (explicit public memberwise inits — SPM module boundary), and `PyreonDrawCmd` gains a full defaulted-parameter init in the synthesized field order so the emitted named-subset constructions compile. Drift-locked: `native-chart-engine-generated.test.ts` regenerates, asserts byte-equality, and compiles both targets against the verbatim canvas types.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Graph geometry joins the generated native chart engine. `layoutGraph` / `renderGraph` are rewritten in the PMTC subset and bundled into `PyreonChartEngine.swift` / `.kt`. The force layout's PRNG is now a Park–Miller LCG in exact Double arithmetic (`graphNextSeed`, exported) instead of mulberry32 — still deterministic per `seed`, but a given seed produces a DIFFERENT arrangement than before. The engine answers hits as an INDEX (`hitGraphIndex`, -1 for none); the web-facing nullable `hitGraph` lives in `graph-hit.ts` and `graphToSvg` moves to `family-svg.ts` (`@pyreon/charts/plot` re-exports are unchanged). `renderGraph` no longer takes a measurer. `GraphLayoutLink` gains `index` (position among the kept links) and `GraphLayout` gains `mode` (the layout that ran) — additive, and what keeps the crossed structs distinct from sankey's.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Heatmap and candlestick geometry join the generated native chart engine. `buildHeatGrid` / `renderHeat` / `hitHeatCell` and `ohlcExtent` / `renderCandles` / `hitCandle` are bundled into `PyreonChartEngine.swift` / `.kt`. The colour ramp is now a plain function, `rampColor(stops, t)` (new export); `HeatmapOptions.ramp` (a closure) is REPLACED by `stops?: string[]` (default `HEAT_RAMP`), and the closure factory `colorRamp(stops)` moves to `engine/heat-ramp.ts` (still exported from `@pyreon/charts/plot`, built on `rampColor`). `renderCandles`' options parameter is optional instead of defaulting to `{}`; `hitCandle` is now exported from `/plot`.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Parallel coordinates join the generated native chart engine — the last chart family to cross. BREAKING (pre-1.0, clean API): the engine takes NUMERIC rows (`Double[][]`; a category as its index in the axis's `categories`, a gap as `NaN`) — the web `ParallelRow` (`(number | string | null)[]`) is converted with the new `parallelRows(axes, rows)` (`<ParallelChart>` and `parallelToSvg` do this for you); `ParallelAxis.domain` and `ParallelLayoutAxis.domain` are `Domain` structs; the per-axis `place` closure is the function `parallelPlace(axis, value)` → `{ ok, y }`; `ParallelLine.points` is `Pt[]` with a parallel `present: boolean[]` (a gap is an absent point, not `null`) and `lineRuns(points, present)` matches; `ParallelOptions.lineColor` is a string only, with the per-row callback expressed as `lineColors: string[]` (`parallelLineColors(rows, fn)`, or `<ParallelChart rowColor={fn}>`). `hitParallelIndex` is the engine's hit; the nullable `hitParallel`, `parallelRows`, `parallelLineColors` and `lineRuns` live in `engine/parallel-web.ts`; `parallelToSvg` in `family-svg.ts`. The `@pyreon/charts/plot` re-exports are unchanged.

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Polar geometry (`layoutPolar` / `renderPolar` / `hitPolarIndex` / `polarTicks`) joins the generated native chart engine. The engine's hit answers indices (`PolarHitIndex`); the web-facing `hitPolar` + `PolarHit` union live in `polar-hit.ts`; `PolarLayout.lines` / `categoryLabels` / `ticks` are the named `PolarLine` / `PolarCategoryLabel` / `PolarTick`; `renderPolar` drops its unused measurer; `polarToSvg` moved to `family-svg.ts` (all still exported from `@pyreon/charts/plot`).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sankey geometry joins the generated native chart engine. `layoutSankey` / `renderSankey` / `ribbonPoints` are rewritten in the PMTC subset (name lookups are scans, the relaxation stack/resolve steps are inlined, comparator sorts are insertion sorts, no `Infinity`) and bundled into `PyreonChartEngine.swift` / `.kt`. The engine answers hits as INDICES (`hitSankeyIndex` → `{ node, link }`); the web-facing `hitSankey` union lives in `sankey-hit.ts` and `sankeyToSvg` moves to `family-svg.ts` (`@pyreon/charts/plot` re-exports are unchanged). `renderSankey` no longer takes a measurer (labels do not need one).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Tree and theme-river geometry (`layoutTree` / `renderTree` / `hitTree` / `linkPoints`, `layoutRiver` / `renderRiver` / `hitRiver` / `smoothPoints` / `layerPolygon`) join the generated native chart engine. `TreeLink` carries the entered node's `depth`; `RiverLayout.ticks` is a named `RiverTick`; `renderTree` drops its unused measurer parameter; `treeToSvg` / `riverToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Treemap and sunburst geometry (`layoutTreemap` / `renderTreemap` / `hitTreemap`, `layoutSunburst` / `renderSunburst` / `hitSunburst`, `nodeValue`, `treeDepth`, `tintHex`) join the generated native chart engine — squarify and the radial partition run from one TypeScript source on iOS and Android. `treemapToSvg` / `sunburstToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The entrance animation crosses. On the web, `animate` was wired on `<PlotChart>` only: the fourteen canvas-host families (treemap, sunburst, tree, river, sankey, graph, gantt, polar, calendar, parallel, funnel, map, boxplot, heatmap) took the prop and never passed the tween's progress to their engine, so they painted fully formed. Each now declares `animates` and hands `progress` to its render (`renderHeatChart` takes it as an optional trailing argument). Natively, both emitters render every host whose engine takes a `progress` — the same set — inside a new `PyreonChartEntrance` runtime view (SwiftUI `TimelineView`, paused once the tween ends; a Compose `Animatable`), which hands the cubic ease-out progress into `ChartSpec.progress`, into a copy of the host's `XOptions`, or as the heatmap wrapper's argument, over `theme.enterMs`; Reduce Motion on iOS and a zero animator scale on Android render at once, like `prefers-reduced-motion`. `animate={false}` emits the host exactly as before. An engine with no entrance (Pie, Radar, Candlestick, Gauge) now names `animate` as inert on every target instead of "not lowered on native".

  Two fixes the copy exposed: an inline options literal (`tree={{ symbolSize: 8 }}`) lowered to a synthesized `__Obj0` that swiftc rejected against `TreeOptions` — it is steered to the engine struct now — and a non-nil options value was read with optional chaining in the tooltip and hit paths, an error on a non-optional in Swift.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The candlestick and heatmap frames move into the engine — `candlestickFrame` / `renderCandlestickChart` / `hitCandlestickChart` and `heatGridFrom` / `heatPlotFor` / `renderHeatChart` / `hitHeatChart` (exported from `@pyreon/charts/plot`) — so the web hosts and the native canvas paint the SAME command list; both modules cross into the generated native engine. The native runtimes gain `pyreonChartMeasure` (UIKit / `Paint` text width in engine units), the measurer a laid-out frame needs. `<CandlestickChart>`, `<HeatmapChart>` and `<RadarChart>` lower to native (accessor bodies inlined; a `theme` override, a cell-shaped heatmap `onSelect` and `showLegend` warn by name).

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `onSelectIndex` — selection on the family hosts in the form that crosses to native. Every lowered host (`<SankeyChart>`, `<GraphChart>`, `<TreemapChart>`, `<SunburstChart>`, `<TreeChart>`, `<RiverChart>`, `<GanttChart>`, `<PolarChart>`) takes `onSelectIndex`, which receives the engine's INDEX hit (`SankeyHitIndex` `{ node, link }`, `PolarHitIndex`, or a plain index with -1 for a miss) beside the web-shaped `onSelect`. On the web it fires from the same click; on iOS/Android the compiler lowers it to a tap gesture (`DragGesture(minimumDistance: 0)` / `detectTapGestures`) that hit-tests the same layout the canvas painted — the tap position divided by the display density on Android, where the draw list is laid out in dp. New engine exports `hitTreemapIndex`, `hitSunburstIndex`, `hitTreeIndex`, `hitRiverIndex` (the existing object-returning hits now wrap them); `@pyreon/native-cli` adds the `detectTapGestures` / `LocalDensity` Kotlin imports when the emit uses them.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` family hosts lower to native. `<SankeyChart>`, `<GraphChart>`, `<TreemapChart>`, `<SunburstChart>`, `<TreeChart>`, `<RiverChart>`, `<GanttChart>` and `<PolarChart>` — the hosts whose props are plain data — now emit `PyreonChartCanvas` over the generated engine (`renderX(layoutX(...))` with the web host's own box arithmetic), sized by a `GeometryReader` / `BoxWithConstraints` or by `width` / `height`, with `title` as the accessibility label and `data-testid` as the identifier. The accessor-prop hosts (`PlotChart`, `PieChart`, `GaugeChart`, `RadarChart`, `FunnelChart`, `HeatmapChart`, `CandlestickChart`), `CalendarChart` (a record) and `ParallelChart` (mixed rows) warn BY NAME on native instead of naming a view that does not exist. Importing from `@pyreon/charts/plot` no longer raises the package's web-only warning. The Swift/Kotlin stub typecheck links the REAL generated engine when a chart host is present. `PyreonChartCanvas.kt` scales its draw list by the display density so the engine's units read as dp, matching CSS px on the web and points on iOS. README: the native-geometry section names the lowered hosts.

- [#3403](https://github.com/pyreon/pyreon/pull/3403) [`d4e3a2f`](https://github.com/pyreon/pyreon/commit/d4e3a2ff77159bdfffb386313c4a7854fd07f7dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `sma`, `ema` and `trend` lower to iOS and Android

  The indicator arithmetic moves to `indicator-values.ts`, which joins
  `ENGINE_FILES`, so `smaValues` / `emaValues` / `stdevValues` / `trendValues`
  cross to Swift and Kotlin. The emitters then recognise the marks the way they
  already recognise `bubble` → `bubbleRadii`: map the rows, hand them to the
  named engine function.

  The generic mark constructors stay web-only — PMTC cannot represent a type
  parameter, and the generator refuses an emit with warnings, so one generic
  function in the file would take the whole thing with it. That is why the split
  exists, and it mirrors `boxplot.ts` / `boxplot-chart.ts`.

  `bollinger` lowers too. It returns an ARRAY of marks, so it arrives as a
  spread element rather than a call, and the emitters expand it into the two
  Series it names — the envelope as a band (upper in `values`, lower in
  `values2`) and its middle line. Its edge arithmetic moved into the crossing
  module as `bollingerEdge`, which the web form now calls as well, so the two
  cannot drift.

  A non-literal window or width still warns by name rather than lowering
  something the emit cannot type, as does a spread of anything other than
  `bollinger`.

- [#3757](https://github.com/pyreon/pyreon/pull/3757) [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Chart by>` morphs by row key on iOS and Android. `by` lowers to the new `ChartSpec.rowKeys`; with it set, the engine tags every plain, stacked and grouped bar command with its row `key` and the `enter` rect it grows from (`growEdgeRect`, the same helper the web morph uses), and a line whose points are its rows one-to-one with `pointKeys`. `PyreonChartCanvas` on both platforms matches keyed commands by key: a surviving bar slides between slots, an entering one grows from its zero-side edge, an exiting one shrinks into it, and keyed line points move by key. Unkeyed charts and the web draw byte-identically. The compile-time warning that `by` was web-only is gone.

  The Kotlin stub extractor used by the native compile checks now ignores comments, so a parenthesis in a runtime data class's doc comment no longer truncates the class.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The legend and title blocks draw natively. `renderLegend` is rewritten in the crossing subset (`legendPlan` is a named top-level plan; `LegendPager.prev` / `next` are plain rects guarded by `hasPrev` / `hasNext` instead of `Rect | null`; the page label goes through `plain`), and it crosses into the generated engine together with `renderTitle`. The native runtimes gain `pyreonShiftCmds(cmds, dy)` — the web hosts' `shiftCmd`, which sits the plot below the chrome. `<PlotChart showLegend showTitle subtitle legendMaxRows>`, `<PieChart showLegend>` and `<RadarChart showLegend>` now emit the title block, the legend, and the plot translated down by both, with the tap offset to match; a host without the flags emits exactly what it did before.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart showLegend>`'s legend tap toggle and paging lower natively. The toggle rule is now an engine module (`legend-toggle.ts`: `legendToggle` / `hideHiddenSeries` / `legendHitIndex` / `pagerHit`) that the web host consumes — a hidden series keeps its slot, stacked/grouped series are zeroed rather than emptied, exactly as before — and that generates into `PyreonChartEngine.swift/.kt`. On native the hidden set and the legend page are host state; a tap on an entry toggles it, the entries render muted, `legendMaxRows` pages through the pager arrows, and a tap is resolved pager → entry → preset → selection, the web's order. `legendToggle={false}` keeps the legend inert on every target.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart navigator>` — the slider dataZoom — lowers natively. The strip is now an engine module (`navigator.ts`: `renderNavigator` over the first series across every row, `navigatorHit` for what a press grabs — band, left or right handle — and `navigatorDrag` for the window a drag produces) that the web host consumes unchanged and that generates into `PyreonChartEngine.swift/.kt`. On iOS and Android the drag rides a dedicated overlay above the strip (a clear SwiftUI layer / a Compose Box with `detectDragGestures`), so it never competes with the plot's pinch and pan, and it writes the same host window the pinch, the presets and the row slice read. The Android build now imports `detectDragGestures` (and `detectTransformGestures` for the pinch) for the real Gradle build — both live outside the star-imported packages and the stub gate could not see them missing.

- [#3362](https://github.com/pyreon/pyreon/pull/3362) [`0295aaa`](https://github.com/pyreon/pyreon/commit/0295aaaac118b3f8716a09b2549179be3110e8a0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` on iOS/Android — the native side of the host-parity audit.

  - **A bare host follows the runtime colour scheme.** With no `theme` and no `<ChartThemeProvider>`, a chart on the web follows `prefers-color-scheme`; on a phone it was hard-wired to the light theme, silently. Every field the two built-in themes disagree on now lowers to a runtime conditional over SwiftUI's `colorScheme` environment / Compose's `isSystemInDarkTheme()`; sizes and timings stay literals; a named theme or a provider scope pins it as before.
  - **`<BoxplotChart>` crosses**: its `fiveNumber` reduction and the whole frame (`boxplot-chart.ts`) are generated into both engines; the host lowers with an entrance, a tap per band and the theme. `boxplotToSvg` moves to `boxplot-svg.ts` (same export from `/plot`); `boxplotFrame` / `renderBoxplotChart` / `hitBoxplotChart` are exported.
  - **`<RadarChart>` gets a tap on both targets** (`onSelect` / `onSelectIndex` receive the engine's `{ series, axis }` hit) — it had none on either.
  - **What does not cross says so**: a rich-hit `onSelect` on the eleven table-driven hosts warns and names `onSelectIndex` (it vanished); `<ParallelChart tooltip>` warns (the policy claimed it lowered); `<MapChart>` declines by name instead of falling into the generic component emit as a symbol no target has.
  - The Kotlin frame hosts (Heatmap, Candlestick, Boxplot, Radar) key their tap on the vals it captures, so a tap after a data change resolves against the current geometry (`pointerInput(Unit)` kept the first composition's).
  - Device assertions in the tasks showcase on both platforms: a tap on the radar's first vertex reports series 0 / axis 0, a tap per boxplot band reports its index.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart marks>` — the cartesian family — lowers to native. Each inline mark call (`bars` / `stackedBars` / `groupedBars` / `line` / `area` / `points`, literal options) becomes a `Series` over its inlined accessor, the `ChartSpec` is built inline and `renderChart` paints it; `onSelect` taps the new engine `plotHitBars`, which the web host's click now uses too (`plotHitIndex` for its tooltip), exported from `@pyreon/charts/plot` and crossing into the native engine. A `bubble` mark, a `curve` option, the legend / title / zoom / brush / navigator surfaces, formatters and a `theme` override warn by name.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The remaining `<PlotChart>` inputs lower to native: a literal `theme={{ … }}` merges over the default theme (Candlestick and Heatmap hosts too); `format` / `xFormat` / `y2Format` lower as the engine's formatter by name (`compact`), a factory call (`fixed(1)`, `currency`, `percent`) or a closure; a `bubble` mark carries area-mapped radii through the new engine `bubbleRadii` (which `resolveMarks` now uses on the web). What still warns by name on native: `dataZoom`, `brush`, `navigator`, `zoomPresets`.

- [#3346](https://github.com/pyreon/pyreon/pull/3346) [`8e098c3`](https://github.com/pyreon/pyreon/commit/8e098c347a9670b083261cfabf67dc04b251f641) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<ChartThemeProvider theme>` lowers on native as a compile-time theme scope. It was transparent: a dark-mode app rendered light charts on the phone, with a warning telling the author to theme every chart by hand. The emitter now resolves the provider — the theme for the literal colour mode in scope (a `<ColorModeProvider mode>` or `<PyreonUI mode>`), the provider's literal `theme` fields over it, an outer provider's scope under both — while it emits the children, and every chart host without its own `theme` reads that scope; a chart's own `theme` still wins, the web's three layers in the web's order, byte-identical to giving each chart `theme={chartThemes.dark}` itself. What cannot be read at compile time is named: a reactive mode (an app's signal) or none in scope (the web follows the system scheme) — the light theme applies and the compiler says so once per provider.

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `theme` lowers on every `@pyreon/charts/plot` host natively. The plot and frame hosts resolved a named theme or a literal at compile time; the family hosts (treemap, sunburst, tree, river, sankey, graph, gantt, polar, calendar, parallel) and the accessor hosts (pie, funnel, radar) ignored it silently — the manifest claimed otherwise. Their chrome hardcoded the light theme's colours (and drew the title in the label grey, where the web draws it in the text colour), the tooltip box came from the default, the theme's palette never reached the options, and `theme.background` never painted. Now, on both targets, the title takes `text` / `titleSize`, the legend `label` / `fontSize`, the tooltip box `surface` / `grid` / `text`, an options struct with a `palette` gets the theme's as its default (an explicit palette in the options wins — the web host's merge), the pie's label size follows `fontSize`, and a non-empty `background` paints behind the chart (`.background(pyreonChartColor(…))` / a `Box` with the same modifier). A host without a theme emits as before except for the title colour, now the web's `#1f2937`. A non-literal theme is reported once per host and the default applies.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine gains ECharts' default tooltip rows for cartesian charts and funnels: `tooltipAxisCells`, `tooltipItemCells` and `funnelTipRowsWith`. An item tooltip shows the series under the pointer or tap, an axis tooltip a row per series, and a series with no name shows no generated "Series 1". They are generated into the native engines, so iOS and Android show the same rows. A formatted tooltip keeps the plain lines on native, since native runs no formatter function.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart zoomPresets>` lowers natively. The preset strip is now an engine module (`presets.ts`: `renderPresets` / `presetHit` / `presetWindow` / `presetIsActive`) that the web host consumes — the strip it paints is byte-identical — and that generates into `PyreonChartEngine.swift/.kt`, so iOS and Android lay out and hit-test the same buttons. On native a tap on a preset writes the host's window (re-anchoring an active pinch when `dataZoom` is on too); presets bring the window state with them even without `dataZoom`. A non-literal `zoomPresets` value warns by name and renders the chart without the strip.

- [#3500](https://github.com/pyreon/pyreon/pull/3500) [`37e05d6`](https://github.com/pyreon/pyreon/commit/37e05d686f157a30d4839e4d168270a441e49f1f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native validation now uses an isolated Swift module cache and invalidates compiler verdicts when validator command flags change.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add backend-neutral repeating pattern fills for bar and area marks, rendered consistently by canvas, SVG, SwiftUI, and Compose.

- [#3347](https://github.com/pyreon/pyreon/pull/3347) [`9a323c2`](https://github.com/pyreon/pyreon/commit/9a323c2a9b5e5cde271b1e69cec84b002a774d39) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `tooltip` on `<PlotChart>` (and `<Tip>` in the grammar) lowers on native — the last chrome prop that still warned "not lowered on native". It is a tap, as on the family hosts: the tap that selects binds the local hit once, reads the crossing `tooltipAt` / `tooltipLines` over the sliced series and categories (the chart's `format` applied), the box is drawn by the crossing `renderTooltip` over the theme, and a tap on nothing clears it. Under a window the select still maps the same local hit to the global index. A named `tooltipFormatter` lowers (its string split on newlines); an inline arrow is reported. `crosshair`, a hover concept, is now named as web-only instead of being dropped silently.

- [#3177](https://github.com/pyreon/pyreon/pull/3177) [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PieChart>` and `<GaugeChart>` from `@pyreon/charts/plot` cross to native: PMTC lowers them to the new runtime `PyreonPieChart` / `PyreonGaugeChart` views (SwiftUI + Compose), drawn by the generated `PyreonChartEngine` — web and native render the same byte-locked geometry. Accessor props pass through as closures (the wrappers are generic over the row type, with `Number`/`Int` seams for integer columns), `data-testid` + a11y ride the special-emitter tail, and the decline paths warn by name (an `(d, index)` accessor, missing required props, the web-only legend/hit-testing surface). The charts manifest now declares `nativeFrontend`, so subpath imports of the web-only components (`PlotChart`, heatmap, candlestick) get the per-package advice instead of silence — the symbol-level warn table lookup is root-normalized (`@pyreon/charts/plot` matches the `@pyreon/charts` entry).

  The diagnose catalog teaches the unlowered-chart-tag error: `cannot find 'PieChart' in scope` / `Unresolved reference 'PlotChart'` now explains the radial decline paths and the web-only cartesian family, with the `<Web>` remedy.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3379](https://github.com/pyreon/pyreon/pull/3379) [`7e489de`](https://github.com/pyreon/pyreon/commit/7e489de122f59b4e4e8db032a61a254ed0e10019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Right-to-left charts: `rtl` on `<PlotChart>` and every canvas host, and on the
  static `chartToSvg` path.

  RTL is implemented as a MIRROR of the finished draw list about the canvas's
  vertical centreline rather than as a flag threaded through layout and every
  mark. Mirroring about the CANVAS centreline (not the plot's) is what swaps the
  gutters, so no layout code changes: a measured value-label gutter lands as a
  right gutter of the same width. Bands run from the right, the legend's swatch
  sits right of its label, and a line reads from the right — all of which are
  the same fact, which is why one seam produces them together.

  Text is repositioned, never reversed. What flips is the anchor, a rotated
  label's angle, and a rect's corner radii.

  Every pointer is mirrored back before it is hit tested, so a click, a hover,
  the legend pager, the preset strip and a brush all still report the thing
  under the finger. A chart that painted mirrored and reported unmirrored would
  name the wrong bar in one locale only.

  Native lowers through `pyreonMirrorCmds` in both runtimes, hand-written per
  target for the same reason `pyreonShiftCmds` is (the draw command is a union
  in TypeScript and a flat struct on native). All three implementations are
  executed against the same commands and compared, so they cannot drift.

  On native both halves live on the CHROME helper — `mirror` beside `tapX` —
  so every host built through it (the plot, treemap, sankey, pie, polar, gantt,
  radar, …) gets the paint and the pointer together rather than each emitter
  remembering to take both. The three hosts whose emitters bypass the chrome
  (gauge, candlestick, heatmap) name `rtl` as unlowered instead of dropping it,
  and carry explicit prop lists so that adding a prop to the shared default can
  never silently claim a host that does not read it.

  Cost: the mirror is a static import of every canvas host, so a chart that
  never sets `rtl` still carries it — measured +86 B gz on the pie import and
  +31 B on the SVG one. That is the trade for `rtl` meaning the same thing on
  every host: putting the mirror behind an opt-in import would make the prop
  silently do nothing unless the consumer also imported the seam, which is the
  typed-but-unimplemented shape this PR otherwise avoids.

  Also closes two of the three limits this batch started with:

  `<Histogram>` now crosses. It was named web-only because it is not a mark —
  it REPLACES the plot's rows with bins — so the native form is that same
  substitution expressed in the IR: the row basis becomes
  `binValues(rows.map(x), bins)`, the category is the engine's own `binLabel`
  (newly shared with the web `histogram()` helper, so the two cannot label a
  bin differently), and the mark is an ordinary bar over `count`. Everything
  downstream — tooltip, accessible table, selection — comes from paths that
  already worked. Kotlin needed the channel widened through
  `pyreonChartDouble`, which the Swift runtime already had and the Kotlin one
  now does: PMTC types a bare `number` as Int, so an un-widened map is a
  `List<Int>` that `binValues` refuses. kotlinc catches that; swiftc does not.

  `locale` and `facet` stay web-only, and now say WHY rather than "not lowered
  yet": `locale` formats through `Intl`, which the crossed engine cannot call,
  and `facet` renders a grid of sub-plots rather than a chart setting. "Yet" is
  the right word for work not done and the wrong word for a mechanism, because
  a reader waits for a release that is never coming.

- [#3368](https://github.com/pyreon/pyreon/pull/3368) [`74e9151`](https://github.com/pyreon/pyreon/commit/74e9151bd2ee24171e3239f0e187842521c0e582) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` grows the scale and mark vocabulary a production chart needs, in the engine so it crosses to iOS/Android:

  - **Log y scale** (`yScale="log"` / `<Scale y="log">` / `<Axis y scale="log">`): every left-axis mark lays out in the log view, the axis draws real decades (with 2×/5× minors under two decades), non-positive values are gaps, bars grow from the axis floor; tooltip, table and value labels keep the real values.
  - **Time y axis** (`yTime` / `<Scale y="time">`), the twin of `xTime`.
  - **100% stacked bars** (`stackNormalize` / `<Scale normalize>`): each column drawn as shares over a `{0, 1}` domain labelled as percent; raw values stay on every read surface.
  - **Waterfall** (`waterfall(y, { negativeColor })` / `<Bar waterfall>`): floating steps from running total to running total with dashed connectors, an entrance from each step's start level, hits by row.
  - **Error bars** (`errorLow` / `errorHigh` accessors on `bars`, `line`, `area`, `points` and their grammar twins): capped whiskers through each datum, the bounds joining the domain.
  - **Histogram** (`histogram(rows, x, { bins })` spread into `<PlotChart>`, or `<Histogram x bins>` in `<Plot>`) over the crossing `binValues` (nice-step edges, clamped extremes).
  - **Axis titles** (`xTitle` / `yTitle` / `y2Title`, `<Axis title>`), each in its own gutter line, the y titles rotated along their axes.
  - **Axis label thinning and rotation** (`xLabels`: `auto` slants overflowing category labels 45° and thins numeric ones; `rotate` / `thin` / `all` force one); the horizontal frame thins its category rows. The draw list's text command carries `rotate`, executed by the web canvas, the SVG serializer and both native canvases.
  - **Locale** (`locale="de-DE"` on `<PlotChart>` / `<Plot>`): numbers and, under a time axis, dates format through `Intl` on every surface; an explicit `format` wins. Web only (Intl), named on native.
  - **Facets** (`<Plot facet="region" facetColumns>`): small multiples in a grid, one titled panel per value, every panel sharing the y domain; a new value adds a panel, persisting values keep their panel.

  Native: the spec switches (`yScale`, `yTime`, `stackNormalize`, the titles, `xLabels`) lower as literals on both targets through the generated engine, `<Scale>` / `<Axis title labels scale time>` desugar, the waterfall mark lowers, and error bars lower as a second per-row accessor pair (the bubble radius channel's shape); `<Histogram>`, `locale` and `facet` are named as web-only rather than dropped. The engine regenerates with `bin.ts` and compiles on the real toolchains.

- [#3315](https://github.com/pyreon/pyreon/pull/3315) [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Every `@pyreon/charts/plot` host gets the interaction stack.** Seventeen hosts now share one canvas host (`canvas-host.tsx`): `showTitle` / `subtitle`, `showLegend`, `tooltip`, `animate` (an entrance tween honouring `prefers-reduced-motion`), the resize observer, the accessible table and the theme resolution are one implementation instead of seventeen copies — and Treemap, Sunburst, Tree, Sankey, Graph, River, Polar, Gantt, Calendar, Parallel, Map, Funnel, Pie, Radar, Boxplot, Heatmap and Candlestick all draw a title, a legend (where the family has named entries) and a pointer tooltip for the first time. Selection is uniform: every host carries `onSelectIndex` (the engine's index — what the native tap reports) beside its rich `onSelect`; `<RadarChart>` gains a hit test (`hitRadarIndex` → `{ series, axis }`) and so its first `onSelect`.

  Bars are rounded by default: `theme.radius` (3) rounds the corners AWAY from the baseline on plain bars (top for positive, bottom for negative, right/left when horizontal); a mark's own `borderRadius` still wins; `radius: 0` restores square bars. Stacked and grouped segments keep only their mark radii.

  `<PlotChart maxPoints>` thins the visible slice with LTTB on the first mark when it exceeds the cap (rows stay aligned across marks); hits, tooltips and selection report the GLOBAL index of the row actually drawn.

  `bun run --filter=@pyreon/charts bench:engine` measures layout + render throughput of the engine itself (bars/line/area/points at 1k–100k, treemap, sankey, LTTB), with a command-count correctness gate.

  Native: the compiler warns BY NAME for chrome props a target does not draw yet (`tooltip` / `animate` everywhere; `showTitle` / `showLegend` outside PlotChart / Pie / Radar) and for `maxPoints`, instead of dropping them silently; the rounded default crosses through the generated engine.

- [#3401](https://github.com/pyreon/pyreon/pull/3401) [`c19fb0d`](https://github.com/pyreon/pyreon/commit/c19fb0d9ca1b5457ecefd9e4d99473214468dfec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The static SVG helpers and the canvas hosts now read the same theme

  `gaugeToSvg` drew its value arc `#0f766e`, its track `rgba(132,150,165,0.22)`
  and its value text `#10161d`, while `<GaugeChart>` — same props, same default
  theme — drew `theme.palette[0]` (`#4f7df3`), `theme.grid` and `theme.text`.
  Three of three colours differed, so the SSR/static export of a chart did not
  match the chart the browser drew. `radarToSvg` had the same shape on its rings.

  Fifteen of the seventeen `*ToSvg` helpers also took no `theme` at all, and
  eleven families defaulted their own label / grid / axis colours to fixed
  light-mode literals on BOTH paths — `[#334155](https://github.com/pyreon/pyreon/issues/334155)` labels on a dark ground is
  roughly 1.4:1 contrast, i.e. invisible.

  Every helper now takes `theme`, and every family that draws chrome defaults
  its colours from it on both the canvas host and the SVG twin; a per-family
  option still wins. Labels drawn ON a coloured block (treemap, sunburst, river,
  funnel, pie) keep their fixed white — that is a legibility choice, not a theme
  value. Font sizes stay per-family: colour follows the theme, layout does not.

  The native emitters get the same merge, generalised from `palette` alone to
  the named theme fields, so a Compose/SwiftUI chart follows the system colour
  scheme where it previously did not.

  Graph and tree edges are themed too, and that one is a contrast bug rather than
  a parity bug: `linkColor` defaulted to a hardcoded `#94a3b8` that no host ever
  overrode, so both paths agreed and both were wrong on light. It reads 6.93:1 on
  the dark ground and **2.56:1 on white** — under WCAG 1.4.11's 3:1 for non-text
  contrast, on the DEFAULT theme. The value was clearly chosen for dark: it is
  dark's own `label` (`#9aa5b5`) to within (6, 2, -3). So it now reads `label`,
  dark is visually unchanged, and only light actually moves. A graph without
  visible edges is a scatter plot, so this is the family's meaning, not its
  chrome — which is also why it reads `label` (5.50:1 / 7.12:1) rather than
  `axis`, whose 3.05:1 / 3.14:1 clears the bar only barely.

- [#3407](https://github.com/pyreon/pyreon/pull/3407) [`52b0b60`](https://github.com/pyreon/pyreon/commit/52b0b60e4a7739b8811aeaa75425326e59630ae6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart theme swapped its palette and nothing else

  **The theme gains semantic and ramp slots, because `linkColor` was not the
  whole class.** A sweep of every `options?.X ?? '<literal>'` colour default in
  the engine, cross-checked against what the hosts actually feed, found seven
  that no host feeds at all — so the constant always shipped:

  |                                                               | on `#ffffff` | on `[#141821](https://github.com/pyreon/pyreon/issues/141821)` |
  | ------------------------------------------------------------- | -----------: | -------------------------------------------------------------: |
  | `calendar.emptyColor` / `geo.emptyColor` `#e2e8f0`            |       1.23:1 |                                                    **14.41:1** |
  | `candlestick.downColor` / `parallel.highlightColor` `#b42318` |       6.57:1 |                                                     **2.70:1** |
  | `candlestick.upColor` `#15803d`                               |       5.02:1 |                                                         3.54:1 |
  | `gantt.todayColor` `#dc2626`                                  |       4.83:1 |                                                         3.68:1 |

  Plus `HEAT_RAMP`, a module constant shared by heatmap, calendar and geo.

  Measured on a real dark render, this is worse than low contrast — the chart
  **inverts**. A dark calendar drew 40 empty cells at 14.41:1 and its
  highest-value cell at 2.04:1, because a light→dark blue ramp loses contrast as
  the value rises on a dark ground. Absence of data was the loudest mark on it.

  So `ChartTheme` gains `positive`, `negative`, `muted` and `ramp`, both themes
  get values, and the host sites feed them. `muted` cannot be one value for both
  grounds: its job is to recede into `background`, which is definitionally
  theme-relative.

  Light is deliberately unchanged, with **one** exception worth naming rather
  than burying. The new light values ARE the old constants, so no draw-list
  golden moves — except gantt's today rule, which was `#dc2626` and is now
  `negative` (`#b42318`, the down-candle red). Two near-identical reds collapsing
  into one semantic token is the point of having the token, and the survivor is
  the better of the two on white (6.57:1 vs 4.83:1); but it IS a visible change
  on the light theme, and no golden renders a today rule, so nothing would have
  told you.

  Two native bugs fell out, both found by reading the emit rather than trusting a
  green suite. `chartThemeFields`' list branch read `palette` unconditionally —
  right while palette was the only list field, so a native calendar emitted the
  ten-hue categorical palette as its four-stop value ramp. And its override loop
  `continue`d on every list field, so `theme={{ ramp: [...] }}` was dropped in
  silence; a literal now lowers and a non-literal warns by name.

  The locks are invariants rather than values: a ramp must RISE in contrast
  against its own ground (the shipped one fell, 16.32:1 → 2.04:1), `positive` and
  `negative` must clear 3:1 there, and `muted` must stay under 1.5:1 while
  remaining tellable from the ramp's floor. That last one failed on the first
  draft of the dark values — `muted` and `ramp[0]` were 1.03:1 apart, so "no
  data" and "zero" were indistinguishable — which is the test catching the
  values, not the values passing the test.

  The heatmap needed its own fix, because a FRAME host does not take its ramp
  through `themeDefaults` — the emitters build that argument themselves, and both
  hardwired `HEAT_RAMP_DEFAULT` there. So the inversion was still live on device
  after the web half was fixed. Both now emit `pyreonTheme.ramp`, reading the
  theme the emit already resolved one line above, which picks up a `theme` prop,
  a `<ChartThemeProvider>` scope and the device's colour scheme at once. An
  explicit `colors` prop still wins.

- [#3315](https://github.com/pyreon/pyreon/pull/3315) [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`@pyreon/charts/plot` gets one theme.** `ChartTheme` is now a token map — `palette`, `background`, `surface`, `text`, `label`, `axis`, `grid`, `fontFamily`, `fontSize`, `titleSize`, `radius`, `enterMs`, `updateMs` — and every host, family, legend, title and tooltip reads from it. Series colours come from `theme.palette` (the nine private copies of one hex list are gone), so "change the series colours" is finally a theme. `chartThemes.light` / `chartThemes.dark` ship built in, `palettes` exports the named sets (`pyreon`, `pyreonDark`, `echarts6`, `echarts5`, `echartsDark`, `observable10`, `tableau10`, `okabeIto`, `tailwind`), and the new default palette is Pyreon's own. `<ChartThemeProvider theme>` provides a theme to every chart below it, in the colour mode in scope (`<PyreonUI mode>`, `<ColorModeProvider>`, else the page's scheme and the OS). Breaking: `ChartTheme` gained required fields — a hand-built full `ChartTheme` needs them (a `Partial` on the `theme` prop is unchanged).

  Also on `/plot`: `<BoxplotChart>` + `fiveNumber` and the `sma` / `ema` / `bollinger` / `trend` indicator marks were built and tested but never exported — they are now.

  Native: the theme struct crosses with every field, `theme={{ palette: [...] }}` colours a plot's marks on iOS/Android, and `palette.ts` joins the generated engine.

  PMTC lowers `readonly T[]` / `ReadonlyArray<T>` exactly like `T[]` (the theme palettes are `readonly string[]` end to end, so an `as const` palette typechecks as a theme override); `keyof` / `unique` types warn by name.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The framework-wide colour mode now reaches the rest of the framework.

  - **`@pyreon/core`:** `useProvidedColorMode()` returns the mode an app explicitly set (`<PyreonUI mode>` / `<ColorModeProvider mode>`), or `undefined` when none did. It is for components whose own default is not "follow the system", so adopting the shared mode never flips them on a page that never asked.
  - **`@pyreon/flow`:** with no `colorMode`, a flow takes the app's colour mode, and is still light when the app set none. An explicit `colorMode` still wins.
  - **`@pyreon/code`:** an editor created without a `theme` follows the app's colour mode once mounted in `<CodeEditor>`, live. An explicit `theme` still wins, and with no app mode the default is still light.
  - **`@pyreon/zero`:** the theme now also declares the CSS `color-scheme` on `<html>`, beside `data-theme`, in `setTheme`, on setup and in the pre-paint script. Native form controls and scrollbars follow it, and so does the shared colour mode, so a zero theme toggle reaches flow and the code editor with no wiring. **`themeScriptCspHash` changed with the script:** an app that pinned the old hash in its own `Content-Security-Policy` header must take the new value.
  - **`@pyreon/native-compiler`:** `useColorMode()` lowers to the platform scheme read, exactly as `useColorScheme()` does.
  - **`@pyreon/hooks`:** `useColorScheme()`'s docs point to `useColorMode()` for theming; it reads the OS only.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A literal `<ColorModeProvider mode="light" | "dark">` now pins the platform colour scheme for its subtree on iOS and Android. On iOS it adds SwiftUI's `.environment(\.colorScheme, …)`; on Android it provides a `LocalConfiguration` whose night bit is set. A component's own `useColorMode()` below it, and every system control, now agree with the pinned mode, as on the web; before, they read the device's setting. `'system'` and a reactive mode pin nothing. The Android build imports `android.content.res.Configuration` when the emit needs it.

- [#2766](https://github.com/pyreon/pyreon/pull/2766) [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useCrashReporter()` — cross-platform crash capture, persistence, and rehydration. Captures uncaught errors (web `window.onerror`/`unhandledrejection`, iOS `NSSetUncaughtExceptionHandler`, Android `Thread.setDefaultUncaughtExceptionHandler` chaining to the previous handler), persists the report (localStorage / Application Support / app files dir), and rehydrates the previous session's report on the next launch — the credential-free half of crash reporting. The vendor transport (Sentry, a custom endpoint) is app-wired via `setCrashTransport` / `PyreonCrashTransportRegistry`, so the framework never fakes an upload. `useCrashReporter()` lowers to both native targets (SwiftUI + Compose); the Android factory self-installs a file-backed backend so the report survives the crash it reports. Signal crashes (iOS) and NDK crashes (Android) are disclosed out of v1 scope.

- [#3207](https://github.com/pyreon/pyreon/pull/3207) [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - CRDT: a map handle on both native runtimes, so the ordinary `doc.getMap(name)` shape lowers

  The web `CrdtDoc` hands you a `CrdtMap` you hold and call — `doc.getMap('room').set('title', v)`.
  Both native runtimes only had the flat form, where the map name is a first argument
  (`doc.set('room', 'title', v)`), and PMTC lowers these calls verbatim: shared source written
  against the documented web API emitted a call to a `getMap` that did not exist, with **no
  warning**, so the failure surfaced as a swiftc/kotlinc error inside a generated file rather
  than as a diagnostic naming the call.

  `PyreonCrdtMap` now exists on both runtimes with the full web surface — `get`, `set`, `has`,
  `keys`, `observe` — plus `set` overloads for the scalar types, because `PyreonScalar` is a
  sealed/enum type and requiring the wrapper at every call site would put platform constructors
  into files that must also compile as TypeScript.

  The validation stubs were a **subset** of the runtime they claim to mirror, which is the
  inverse defect and just as costly: a narrower stub rejects correct emit. The Swift stub was
  missing `has`/`keys`/`applyOps`/`encodeState`/`encodeMessage`/`applyMessage`/`onLocalOps`, and
  the Kotlin stub was additionally missing `PyreonScalar.Null` — while its own comment already
  claimed to mirror the surface. Both now do.

  `CrdtDoc.transact` and `CrdtDoc.destroy` are still absent on native — but they no longer
  fail silently. PMTC now WARNS by name when shared source calls a `CrdtDoc`/`CrdtMap` member
  that has no native counterpart, saying what will happen (the call is reproduced verbatim, so
  the native build fails on a method you never wrote in that language) and what to do instead.

  The classification behind that warning is TOTAL over the web contract rather than a
  hand-maintained list: a test parses `CrdtDoc`/`CrdtMap` out of `@pyreon/sync`'s own
  `crdt/types.ts` and fails if any member is unclassified. A list checked in one direction rots
  the moment the interface grows a member, and the rot is invisible — an unclassified member
  simply never warns.

  Also: `PyreonCrdtDoc.applyOps`'s `origin` parameter now defaults to `REMOTE_ORIGIN`, which its
  own docblock has always claimed. It was required, so the documented call shape did not compile
  — and that mattered beyond tidiness, because the native runtimes take `applyOps(ops)` with one
  argument, so shared multiplatform source could not write a call valid on both platforms. Every
  existing caller already passes the origin explicitly, so the default is purely additive.

- [#3207](https://github.com/pyreon/pyreon/pull/3207) [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a `defineFeature` binding is now REACHABLE from the shared source that declares it

  `const Todo = defineFeature({ name, schema })` lowered its DECLARATION on both
  targets — a `Codable` struct plus `enum PyreonFeature_Todo` / `object
  PyreonFeature_Todo` carrying `name` and `initialValues` — and emitted nothing
  called `Todo`. Since the only reason to declare a feature is to use it, every
  real shared-source app failed to build on **both** platforms the moment it wrote
  `Todo.name`: swiftc `cannot find 'Todo' in scope`, kotlinc `unresolved
  reference 'Todo'`, in a generated file the author never wrote.

  The two sibling lowerings in the same emitter (`PyreonFieldMeta`,
  `PyreonZodSchema`) have always emitted an alias under the source binding name.
  The feature one did not. It now does: `let Todo = PyreonFeature_Todo.self`
  (Swift) and `val Todo = PyreonFeature_Todo` (Kotlin).

  It survived five green specs because every one of them asserts the emitted
  DECLARATION and none ever writes the binding in a component body — and because
  this test file made **zero** `swiftc`/`kotlinc` calls, so the whole
  `@pyreon/feature` lowering had never been compiled by either toolchain. Both
  halves are closed: the specs now reference the binding, and they compile the
  result with the real compilers.

  One limit is now DECLINED BY NAME rather than shipped broken. Swift and Kotlin
  share a single namespace for types and values — unlike TypeScript, where
  `interface Todo` and `const Todo` coexist — so a shared file declaring both a
  feature binding and a TYPE of that name cannot emit both. Neither alias form
  escapes it (a `typealias` and a value binding collide identically; both were
  measured, which is why the value form is chosen for sibling symmetry and NOT
  sold as collision-safe). The compiler now warns naming the binding and the
  remedy instead of emitting a redeclaration error.

- [#3391](https://github.com/pyreon/pyreon/pull/3391) [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Flow: the edge geometry becomes crossable to Swift/Kotlin — markers split out, handle anchoring lifted into the PMTC subset, and two compiler misclassifications fixed

  Measured with the real PMTC transform, the geometry bundle went from **19
  warnings on each target to 1** (the last is a dev-only diagnostic, which has no
  native meaning). Three changes got it there:

  - `edges.ts` was two things: pure geometry, and arrowhead resolution for the SVG
    `<defs>` block. The second is web-only work and accounted for 8 of the 19
    warnings on its own — it reaches for `typeof`, a regex, the `in` operator and
    a `Map` with a non-scalar value. It now lives in `markers.ts`. No API change:
    every symbol is still exported from the package root.

  - `resolveHandleAnchor`'s two inner arrows are now top-level functions, and its
    return type is the named `HandleAnchor` (newly exported). This is a bug fix,
    not only a shape change: the native emit was **silently dropping** the spread
    in `{ ...getHandlePosition(…), position }`, so the compiled geometry would
    have returned an anchor with no coordinates, with no warning.

  - Two PMTC classification fixes, each of which made a pure helper emit as a
    view — whose top-level `if` statements are DROPPED, i.e. the logic gutted. A
    parameter typed with a locally-declared string-literal union warned that its
    props type was unresolvable (it lowers to a native enum, so it resolves
    fine), and a helper whose last statement is `return null` was classified by
    the value it returns when its return ANNOTATION had already stated its kind.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Expose Flow canvas labels to native accessibility APIs and add direct SwiftUI
  and Compose device coverage for custom nodes, handles, resizing, edges,
  backgrounds, and controls.

  Measure intrinsic custom-node content in both native hosts so edge routing,
  handles, hit targets, and node positioning use the rendered dimensions while
  preserving explicit width and height precedence.

  Match the web editor's hardware-keyboard model on SwiftUI and Compose: focused
  nodes select with Enter/Space, move by 10 units with arrows (100 with Shift),
  and the canvas handles configured deletion, Escape, select/copy/paste, and
  undo/redo shortcuts.

  Lower the reactive `nodeMap`, `edgeMap`, and `measurements` FlowInstance reads
  to native lookup maps, including shared `size`, `get`, and `has` operations.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Carry Flow scroll, zoom, deletion-key, modifier-key, and scrolling-policy
  configuration through shared-source compilation to both SwiftUI and Jetpack
  Compose runtimes instead of silently replacing it with native defaults.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower Flow marker constants and the public marker resolution, ID, edge-pair,
  and collection helpers to equivalent Swift and Kotlin implementations.

- [#3590](https://github.com/pyreon/pyreon/pull/3590) [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the remaining React Flow gaps on web, iOS and Android.

  - `getIntersectingNodes`, `isNodeIntersecting` and `getNodesBounds` on the flow instance.
  - `connectionMode: 'strict' | 'loose'`. Under the default `'strict'`, a connection may start from either handle type and drops only on the opposite type; starting from a target handle builds the edge from source to target. Check any drop logic that assumed a drag always starts from a source handle. `'loose'` connects any handle to any other.
  - `zIndex` on nodes and edges, plus `elevateNodesOnSelect` (default `true`) and `elevateEdgesOnSelect` (default `false`). **Behaviour change:** a selected node now draws above the nodes around it.
  - The context-menu listeners (`onNodeContextMenu`, `onEdgeContextMenu`, `onPaneContextMenu`) and the hover listeners (`onNodeMouseEnter` / `Leave`, `onEdgeMouseEnter` / `Leave`). While a context-menu listener is registered, the browser's own menu is suppressed for that target. On iOS and Android the context menu opens on a long-press, and hover needs a pointer.
  - Auto-pan while a node or a connection is dragged near the canvas edge: `autoPanOnNodeDrag`, `autoPanOnConnect` and `autoPanSpeed`. **Behaviour change:** it is on by default.
  - The `<BaseEdge>`, `<EdgeText>` and `<ViewportPortal>` components, and the `EdgeComponentProps` type is now exported. `<BaseEdge>` and `<EdgeText>` lower natively. `<ViewportPortal>` is web-only; the compiler names it and drops it.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `FlowWebView` to the native WebView bridge on iOS and Android, including the built-in host, live graph and command updates, reverse-channel callbacks, and static host styling. Add generated-host freshness and public-prop totality ratchets so the web and native contracts cannot silently drift.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useForm({ schema })` now wires the schema into the native form

  The schema DECLARATION always lowered — `zodSchema(z.object({…}))` emits a struct
  / data class whose `parse()` enforces every captured constraint. Nothing
  connected it to a form: `useForm({ schema })` dropped the option SILENTLY, so
  `isValid` was true on native for input the web rejects.

  Each schema now also emits a per-field `validateField`, reusing the same
  constraint generator `parse()` uses, and a form naming that schema gets one
  validator entry per string field. An explicit per-field `validators` entry still
  wins. A `schema:` naming no visible declaration warns by name instead of
  silently producing nothing.

  Found by the iOS device gate — the first thing anywhere to run a schema-validated
  form on a device.

- [#3413](https://github.com/pyreon/pyreon/pull/3413) [`4e8a34d`](https://github.com/pyreon/pyreon/commit/4e8a34d62a644b7449f62ff853853a96812b2170) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The geo geometry crosses into the native engine

  `geo.ts` is now the crossing half and `geo-web.ts` the web half, matching
  `calendar.ts` / `calendar-web.ts` and for the same reasons. `geo-web.ts` keeps
  exactly what cannot cross: GeoJSON's `Polygon | MultiPolygon` union (one field
  at two array depths), the untyped `properties` bag, the runtime name registry,
  and the record→list adapter.

  Adding it to `ENGINE_FILES` was the verification, and it took eleven distinct
  subset violations to get both toolchains compiling. They arrived in three
  tiers, and no single gate found more than one tier:

  **The generator** (it refuses any emit carrying warnings) caught a tuple return
  (`geoDomain` → the `Domain` struct the engine already had), three ring walks
  written `for (let i = 0, j = n - 1; i < n; j = i++)` — only the canonical count
  loop lowers, so `ringArea`, `ringCentroid` and `pointInRing` would all have
  generated as silently gutted functions — a spread inside a draw command
  (`points: [...ring, ring[0]!]` reads as mixed element types and dropped the
  whole polyline literal), and a `Record<string, Double>` parameter.

  **swiftc / kotlinc** caught four the generator emitted CLEANLY: `NaN` and
  `Infinity` are JS globals with no lowering that emit verbatim and produce
  `cannot find 'NaN' in scope`; `colorRamp` is the web closure factory where the
  crossing form is `rampColor(stops, t)`; `measureApprox()` likewise, where the
  crossing default is `approxTextWidth`; two `T | null` locals have no contextual
  type on either target; and a chained `a.y > py !== b.y > py` is a Swift parse
  error, since `>` and `!==` share a non-associative precedence group.

  **The native suite** caught the last, which compiled fine in isolation and only
  broke OTHER families: `GeoValue { name, value }` is structurally a subset of
  `TreeNode`, so a treemap literal started resolving to it. The field is `region`
  now — distinct, and the better name.

  Every fix came from a convention the engine already states: `heat.ts`'s header
  names `rampColor` as the crossing form, `river.ts` and `treemap.ts` both say
  "no Infinity sentinels", `gantt.ts` shows the measurer default, and
  `indicator-values.ts` spells a gap `0.0 / 0.0`.

  **Breaking**: `geoDomain` returns `Domain` rather than a tuple,
  `GeoOptions.domain` takes one, and `renderGeo`/`geoDomain` take `GeoValue[]`
  (`geoValues(record)` converts). Callers that lay out and render through
  `layoutGeo` / `geoToSvg` / `<MapChart>` are unaffected; the surface exported
  from `@pyreon/charts/plot` is the same symbols, now from two modules.

  Engine: 296,834 → 308,306 bytes of generated Swift.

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

- [#3414](https://github.com/pyreon/pyreon/pull/3414) [`ae94355`](https://github.com/pyreon/pyreon/commit/ae94355b40dc371a558c7d923eee646c20148a62) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<MapChart>` lowers to iOS and Android from a precomputed `GeoShape[]`

  `<MapChart>` was the last `@pyreon/charts/plot` host with no native lowering,
  and the recorded reason was a data shape rather than the geometry: GeoJSON's
  `geometry` is a `Polygon | MultiPolygon` union whose `coordinates` are
  `number[][][]` and `number[][][][]` — one field at two array depths, which the
  native struct lowering correctly refuses to merge.

  `map` now takes a third shape, `GeoShape[]`, which is that union already
  normalised to rings — and that shape crosses. A `<MapChart map={SHAPES}
  values={{ A: 5 }}>` emits `layoutGeoShapes` / `renderGeo` / `hitGeoIndex` /
  `geoTip` over the generated engine on both targets, with the tap, the tooltip
  and the theme defaults every other family host already had. An inline `values`
  record becomes the crossing `[GeoValue]` at compile time (the shape
  `<CalendarChart values>` already used); a `GeoValue[]` passes through.

  The two web-only `map` shapes — a `registerMap` name and a raw
  FeatureCollection — now refuse BY NAME and say which shape does cross, instead
  of the host declining wholesale. `geoShapes(json)` itself reads GeoJSON, so
  shared multiplatform source passes a precomputed const and projects on the web
  or in a build step.

  Also fixed, and visible on the web too: a geo border defaults from the page
  GROUND, and `background: ''` ("inherit the page") is the one theme field a
  chart cannot paint with. The native emit resolved it to an empty colour;
  `ChartThemeText` now carries a derived `pageGround` that resolves it to white,
  so a native map's borders read `#ffffff` on light and `[#141821](https://github.com/pyreon/pyreon/issues/141821)` on dark —
  the same values the web host computes.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Render native-safe geographic paths and point marks through `MapChart` on web, iOS, and Android.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add cross-platform point-index selection for geographic overlays.

- [#2786](https://github.com/pyreon/pyreon/pull/2786) [`02c2bd9`](https://github.com/pyreon/pyreon/commit/02c2bd9140968826fb1251f818dc5bb919e5ba78) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/a11y`'s `announce(...)` works on iOS + Android, and its native runtime is **co-located in the package** (`@pyreon/a11y/native/{swift,kotlin}/`) — the per-package architecture, not the monolithic `@pyreon/native-runtime-*`.

  **Runtime (co-located) — `PyreonA11y`:**
  - Swift: `announce(_:assertive:)` posts a VoiceOver announcement (`UIAccessibility.post(.announcement)`), raising the iOS 17+ speech priority when `assertive`.
  - Kotlin: `announce(message, assertive)` routes to a registered announcer (`PyreonA11y.setAnnouncer { rootView.announceForAccessibility(it) }`), the "Android needs a host" seam — a safe no-op before wiring.

  Ships in `@pyreon/a11y/native/`, declared via the `pyreon.native` field, so `pyreon-native wire` aggregates it from the installed package. The co-source verify gate (`scripts/check-native-cosource.ts`, wired into native-validate CI) compiles + smoke-runs it against the stub harness — the Kotlin announcer seam is asserted, the Swift wrapper typechecks.

  **Lowering:** `announce("m")` → `PyreonA11y.announce("m", assertive: false)`; `announce("m", { politeness: 'assertive' })` → `assertive: true`. Message is any expression; a renamed import (`announce as say`) is handled. A new `announce-call` ExprIR kind is threaded through `parse` (gated on the `@pyreon/a11y` import) + both emits + the `expr-utils` walkers + `infer-type`.

  The **DOM-based helpers stay web-only** — `VisuallyHidden` / `LiveRegion` / `SkipLink` / `createA11yId` still warn (per-export, `announce` excepted).

  Proven R2 (emit) + R3 (typecheck vs the compiler's `PyreonA11y` stubs on swiftc + kotlinc); `native-a11y.test.ts` 7 cases + the co-source gate. Full native-compiler suite 2818 pass (fixing two tests that had encoded the old "announce warns" behavior). No device proof yet; `politeness` isn't distinguished on Android.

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

- [#2866](https://github.com/pyreon/pyreon/pull/2866) [`cce02b3`](https://github.com/pyreon/pyreon/commit/cce02b3a351cc70939b73756715fd1d165aa3580) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Button variant>` lowers to iOS + Android

  The prop was documented (`primary | secondary | ghost | danger`, default
  primary) and inert on both native targets, so a `danger` button rendered
  identically to a confirm button — the case where the visual difference IS the
  safeguard.

  - **SwiftUI** — `.buttonStyle(.bordered)` / `.plain` /
    `.borderedProminent` + `.tint(.red)`.
  - **Compose** — the role selects the COMPOSABLE (`OutlinedButton` /
    `TextButton`) rather than a modifier; `danger` keeps `Button` and overrides
    its container colour via `ButtonDefaults.buttonColors(backgroundColor = …)`.

  Material **2** spellings throughout (`backgroundColor`,
  `MaterialTheme.colors`) — the emit's base is `androidx.compose.material.*`,
  and the Material 3 names are the trap that already shipped once with
  `<Heading>` typography. Pinned by a spec.

  `primary` and an absent variant are byte-identical to the previous output. A
  dynamic or unknown value warns and falls back rather than guessing.

- [#2790](https://github.com/pyreon/pyreon/pull/2790) [`ed6518a`](https://github.com/pyreon/pyreon/commit/ed6518a68ec678e546713abf4e2551a3297a794f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate native runtimes into their own packages.

  The Swift/Kotlin runtimes for form, store, state-tree, machine, i18n, permissions,
  and query move out of the `@pyreon/native-runtime-*` monolith into each package's
  `native/{swift,kotlin}/` (declared via the `pyreon.native` package.json field,
  aggregated by `pyreon-native wire`). Framework-base runtimes (reactivity/styling/JSON
  helpers) stay in the monolith. A new `scripts/check-native-cosource.ts` gate compiles
  and smoke-runs every co-located `.swift`/`.kt` against the stub harness so a relocated
  runtime can't rot silently. No API change — this is a source-location move.

- [#2793](https://github.com/pyreon/pyreon/pull/2793) [`dfdb7f4`](https://github.com/pyreon/pyreon/commit/dfdb7f4952d6f61dfe22fadab1e7bc31175d619f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate the @pyreon/storage native runtime.

  Moves the storage-specific Swift/Kotlin runtimes (PyreonStorage,
  PyreonSecureStorage + the Android impls) out of the monolith into
  `@pyreon/storage/native/{swift,kotlin}`. `PyreonStorageBackends.kt` — the
  shared persistence primitive (backend interface / registry / file backend /
  codec, also used by PyreonCrashReporter) — deliberately STAYS in the base
  monolith runtime; the co-located storage group references it via a new
  `@base/<File>.kt` companion in the co-source gate.

  Gate work (reusable for future batches): `verify-kotlin --files=<set>`
  (per-service-group compile) + a companion-suppression filter that drops the
  monolith companion append while keeping explicitly-listed `@base/` files;
  `check-native-cosource` grows a `pyreon.native.kotlinServices` map (each group
  compiles under one `--service` stub bundle) and a `@base/` prefix for
  framework-base companions. The `PyreonSecureStorageAndroid` stub service now
  also writes the compose-ui LocalContext stub so the whole storage graph
  verifies as one group.

  The six example apps whose shared source uses `useStorage`/`useSecureStorage`
  (finance, router-demo, todomvc × android+ios) gain the co-located storage
  source roots. No public API change — a native-source relocation.

- [#3526](https://github.com/pyreon/pyreon/pull/3526) [`dfc7231`](https://github.com/pyreon/pyreon/commit/dfc7231c48b58fb2fcd90f066d847f2c0d4faf36) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PlotChart` marks accept `gradient.shape` (a radial mark gradient) and the `focus` / `emphasisColor` / `selectColor` / `blurOpacity` state options on native.

  The six pictorialBar geometry keys lower natively (`symbolOffset` through a new array-valued mark-option kind); percent strings and an unknown `symbolPosition` are named.

- [#3324](https://github.com/pyreon/pyreon/pull/3324) [`e1161d6`](https://github.com/pyreon/pyreon/commit/e1161d6ec1446d826c0c46108376a27fe34831aa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createFlow` lowering: nothing silent inside the boundary. Every unported `FlowInstance` member and every signal write on a flow-state property now warns BY NAME (still emitted as written — the native build stays where it fails, but the author hears first); `fitView()` warns that no native host measures `containerSize` yet (it compiled and did nothing); node/edge literal fields the native types do not carry (`parentId`, `draggable`, `style`, `markerEnd`, `sourceHandle`, `waypoints`, …) and declaration-time non-literal `label`/`type` are named at declaration AND call site; the Swift emit uses the port's labeled parameters (`selectNode(id, additive:)`, `fitView(ids, padding:)` — positional emit was an iOS-only build break); and the Swift validation stub mirrors the runtime's real surface (stored `x`/`y`, node `type`/`width`/`height`, edge properties, `PyreonFlowContainerSize`) so valid reads like `getNode(id)?.position.x` are no longer rejected. One shared module (`flow-lowering.ts`) feeds the parser and both emitters.

- [#3507](https://github.com/pyreon/pyreon/pull/3507) [`2d2a0f5`](https://github.com/pyreon/pyreon/commit/2d2a0f5d5df6816c7996012ab1535e05ffd17b4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Kotlin validation runs on a warm, in-process compiler instead of one cold `kotlinc` per check.

  `validateKotlin` spawned `kotlinc` for every emit: a fresh JVM, the whole Compose stub file re-analysed, codegen to a throwaway directory — ~4s per check here, ~6s on a two-core CI runner, and ~600 checks per suite run. The compile-verdict cache could not absorb it because any stub edit legitimately invalidates every Kotlin verdict, and the stubs change most days.

  Now one compiler JVM serves the whole run (`K2JVMCompiler` kept loaded, the stubs compiled once into a jar on the classpath), fed through a spool directory so the synchronous validator can wait on it; a vitest `globalSetup` starts it once per run and workers attach by pid. Measured: ~78ms per check warm against 4.2s cold; the Kotlin share of a seven-file serial run went from ~36s to ~4s. Every failure — no `java`, no compiler jar beside `kotlinc`, a JVM that never reports ready, a request past the compile timeout — falls back to the per-check `kotlinc` path, so the verdict is never a second source of truth: a parity spec compiles the same shapes both ways and asserts identical outcomes and diagnostics. `PYREON_KOTLIN_DAEMON=0` forces the plain path.

- [#3777](https://github.com/pyreon/pyreon/pull/3777) [`82e9bb1`](https://github.com/pyreon/pyreon/commit/82e9bb1b04a728647d640086d914229a384e1c75) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add an experimental, versioned compiler instance API with ordered shared-IR passes and explicitly registered backends. Keep the existing Swift/Kotlin transform API, reject unknown targets, and detect chart runtime imports from parsed declarations rather than source text.

  Load explicit local ESM plugins through repeatable `pyreon-native build/check --plugin` flags, including watch and editor diagnostics. Programmatic build/check entry points accept the same configured compiler. Unsupported check targets fail with a usage error instead of silently checking both platforms.

  Parse native Flow SVG numeric attributes in linear time, preserving supported decimal/exponent/px spellings and warning on invalid or overflowing values instead of emitting non-finite dimensions.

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

- [#2938](https://github.com/pyreon/pyreon/pull/2938) [`8b49de2`](https://github.com/pyreon/pyreon/commit/8b49de2f440c9e4be30402a499b91e53bf7705f1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower dynamic `useQuery` to native (SwiftUI + Compose). The v1 emit only crossed a STATIC queryKey + an inline `fetch('<url-literal>')` queryFn; this closes the common real-app shapes:

  - **Runtime `queryKey`** — a `queryKey` array with non-literal parts (`['user', userId]`, `['k', id()]`) now builds a RUNTIME cache key. SwiftUI's `@State` default can't reference another property (a prop/signal), so the query constructs KEYLESS and is re-keyed in the async harness via a new `PyreonQuery.setKey(_:)`, with the harness KEYED on the computed string (`.task(id:)` / `LaunchedEffect(key)`) so a key change re-keys the cache and re-fetches — matching the web's reactive queryKey.
  - **Templated fetch URL** — `queryFn: () => fetch(`/users/${userId}`)` emits native string interpolation inside the harness (`self`/params in scope), through `URLSession`/`readText` or PyreonHttp exactly as the literal path does.
  - **Direct-value queryFn** — `() => <expr>` / `async () => <expr>` (no fetch, no await) resolves the computed value directly (no URLSession/decode).

  Both backends emit byte-identical shapes and typecheck against real `swiftc`/`kotlinc`. Static literal-key queries are unchanged (byte-identical `.task {}` / `LaunchedEffect(Unit)`). Anything still beyond scope — a non-array queryKey, a `fetch(<call-expression>)` URL, an `await`/multi-statement direct-value body, a function-reference queryFn — stays a NAMED warning rather than mis-lowering.

- [#3295](https://github.com/pyreon/pyreon/pull/3295) [`9b1f957`](https://github.com/pyreon/pyreon/commit/9b1f9570a0f6cefb5844db9db53b1a2da4935f05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/flow` starts crossing to native (iOS + Android) — the state engine
  and the edge-drawing runtime.

  `const flow = createFlow({ nodes: [...], edges: [...] })` in shared `.tsx`
  (v1: literal node/edge config) now compiles to the `@Observable`/`remember`
  PyreonFlowState engine — node/edge CRUD, selection, pan/zoom/fitView, and
  graph queries (getConnectedEdges/getIncomers/getOutgoers), mutated from
  native event handlers with the SAME method names the web `FlowInstance`
  uses.

  - **The row struct is synthesized from the first node's `data` literal**
    (every node must share one field set, the same uniform-row assumption
    `createTableState` makes about its rows) via the shared
    `synthLiteralStructName` registry — the SAME name every OTHER object
    literal in the file resolves through, so `flow.addNode({...})`'s literal
    argument constructs the real `PyreonFlowNode<Row>`, not a synthesized
    lookalike struct (Swift/Kotlin are both NOMINALLY typed, so a
    structurally-identical-but-differently-named struct does not typecheck).
  - Use-sites: `flow.nodes()`/`.edges()`/`.viewport()`/`.zoom()` drop parens
    (property reads, matching the underlying Signal/Computed); `addNode`/
    `addEdge`/`removeNode`/`selectNode`/… flow through as methods with the
    SAME names.
  - **`createFlow` owns its data** (unlike `createTableState`, which wraps an
    external reactive source) — nodes/edges seed once from literal config and
    mutate through the instance's own methods, so the Swift emit needs no
    `.onAppear` wiring dance; it is a fully self-contained `@State`
    initializer.
  - **`PyreonFlowEdgeCanvas`** (SwiftUI `Canvas` / Compose `Canvas`) draws the
    built-in edge path geometry — bezier / smoothstep / straight / step /
    waypoint all reduce to a closed 4-command vocabulary (`move`/`line`/
    `cubic`/`quad`, the new `EdgeSegment` union in `types.ts`, additive
    alongside the existing SVG `path` string with zero web behavior change) —
    from hand-written native code. It is reusable runtime infrastructure, not
    yet auto-wired from `<Flow>` JSX.
  - **The `<Flow>`/`<Background>`/`<Controls>`/`<MiniMap>`/`<Handle>`/
    `<NodeToolbar>`/`<NodeResizer>`/`<Panel>` JSX components, `useFlow`,
    `computeLayout`, and the edge-path helper functions have NO native emit
    yet** — importing them from shared native source now gets a loud,
    per-symbol compiler warning naming `PyreonFlowState`/`PyreonFlowEdgeCanvas`
    (hand-wire natively) or the `@pyreon/flow/webview` bridge (the full
    JSX-driven editor) as the fix, instead of silently emitting a reference to
    a Swift/Kotlin type that does not exist.
  - `@pyreon/flow` declares a `nativeFrontend` and leaves the derived
    `WEB_ONLY_PACKAGES` set.

  Verified: the real emit type-checks against the real SwiftUI SDK + compiles
  and RUNS against the real `@Observable`/`Compose` ports on macOS (bisect-
  verified — reverting either the row-struct-registration fix or the
  struct-literal call-site rewrite reproduces the exact compile failure this
  PR closes), and both targets validate against the compiler stubs. The
  co-located native sources pass `check-native-cosource` in isolation (no
  implicit dependency on `@pyreon/charts`' runtime, even though both end up in
  the same app-level Swift module — an app depending on `@pyreon/flow` alone
  must not need `@pyreon/charts` linked).

  v1 scope, matching the discipline `createTableState`/`useSortable` set: not
  yet ported — `updateNode` (partial merge, no faithful Swift shape without a
  builder closure), `isValidConnection`, bulk `selectNodes`, `layout()` (the
  separate layout-engine crossing — a follow-up mirroring the charts
  engine-bundle-generator tooling), `undo`/`redo`/`pushHistory`,
  `copySelected`/`paste`, `moveSelectedNodes`/snap-lines (tied to the native
  gesture layer — pan/zoom/drag/connect — the next, most uncertain phase),
  sub-flow/group queries.

- [#2859](https://github.com/pyreon/pyreon/pull/2859) [`cbb7c29`](https://github.com/pyreon/pyreon/commit/cbb7c29bcec79e45be426d95c72f2f4f5556a89c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a mixed String/non-String `+` now concatenates on both native targets.

  JS `+` where either operand is a string is string concatenation (`"count: " + 5 === "count: 5"`), but native has no such implicit coercion, so a shared `.tsx` using this everyday shape failed to compile. `"count: " + n()` emitted Swift `"count: " + n` → _binary operator '+' cannot be applied to operands of type 'String' and 'Int'_; the mirror `n() + " items"` failed the same way. Kotlin's `String.plus(Any?)` coerced a right-hand non-string so `"count: " + n` happened to compile there, but the left-hand form (`Int.plus(String)`) had no candidate and failed — so the two targets diverged and one whole idiomatic concat shape was uncompilable.

  `inferType` already types a string-concat `+` as `string`; only the emit lacked the coercion. Both backends now coerce each concrete non-string operand of a string-concat `+` — Swift `String(...)` (Int/Double/Bool conform to `LosslessStringConvertible`), Kotlin `(...).toString()` — regardless of operand order. A purely numeric `+` is untouched (arithmetic handling unchanged), and a `string + <unknown>` leaves the unknown operand alone.

- [#2842](https://github.com/pyreon/pyreon/pull/2842) [`d873013`](https://github.com/pyreon/pyreon/commit/d873013b7c3ba8f4e2bc5984b974e684009a287d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC now lowers `@pyreon/http`'s endpoint DSL onto the existing PyreonFetch machinery: a same-file `const api = createHttp({ baseUrl })` + `const getUser = api.endpoint('GET /users/:id')` lets `useFetch<T>(getUser({ params: { id: '1' } }))` resolve at compile time to a concrete templated URL + method, emitting identically to `useFetch<T>('/api/users/1', { method: 'GET' })` on both targets. Literal params only — reactive params, a computed baseUrl, and the `.query()` fetcher form warn and stay web. No new emit/IR/stub; `createHttp`/`.endpoint` are metadata and emit nothing. `@pyreon/http`'s manifest declares the `nativeFrontend` (partial crossing).

- [#2947](https://github.com/pyreon/pyreon/pull/2947) [`5a31e4e`](https://github.com/pyreon/pyreon/commit/5a31e4e42c420fbeb5c61ea6455df721c4f7d66b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two silent defects in PMTC's `@pyreon/http` endpoint lowering.

  **The same source file no longer produces different URLs per platform.** The
  native path substituted `:params` and assembled query pairs raw, while the web
  runtime encodes both — so `getUser({ params: { id: 'a b' } })` requested
  `/users/a%20b` on the web and `/users/a b` on iOS/Android, with no diagnostic. A
  literal containing `#` truncated the URL at the fragment, and `?` / `&` injected
  query structure into a path segment. Because the native path only ever
  substitutes LITERALS, encoding now happens at COMPILE time and costs nothing at
  runtime: the emitted URL is a fully-encoded constant.

  The encoders are the web's own primitives rather than a re-implementation —
  `encodeURIComponent` for a path segment, a real `URLSearchParams` for the query
  — so the two positions stay correctly DIFFERENT (a space is `%20` in a path and
  `+` in a query) and equality holds by construction. A differential test asserts
  the baked URL is byte-identical to what `@pyreon/http`'s own `buildUrl` returns,
  across space / `#` / `?` / `&` / `+` / `/` / non-ASCII / `$'`. Path substitution
  also moved to a function replacement: `String.replace` interprets `$&` / `` $` ``
  / `$'` / `$$` in a string replacement, so `id: "$'"` previously emitted
  `/users/` with the id gone entirely.

  **Options are lowered or named, never dropped.** `resolveEndpointParts` read
  only `params` and `query`, so `createUser({ json: {…} })` emitted a POST with no
  body and no warning. A literal `json` now lowers to the request body plus a
  `content-type: application/json` the caller can override, and `headers` lower
  from both the call and the endpoint declaration (a per-call object replaces the
  declared one, matching the web). `signal` / `timeout` / `meta`, a non-literal
  body or header, an unreadable spread, and unhonourable declaration options
  (`timeout`, `throwHttpErrors: false`) each warn by name. Both lower onto fields
  the fetch/query IR already carried, so there is no emit, IR or stub change.

- [#3437](https://github.com/pyreon/pyreon/pull/3437) [`33388e8`](https://github.com/pyreon/pyreon/commit/33388e8ded998f953e864ed863e0bff42de2ac8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): sma, ema and trend lower to iOS and Android

  The three indicator overlays cross into the native chart engine — `sma`, `ema`
  and `trend` emit real Swift and Kotlin rather than staying web-only, so a
  multiplatform chart carries the same indicator set as its web sibling. Charts'
  `engine/a11y.ts` gained the matching descriptions.

  (Recovered entry: this work shipped in [#3403](https://github.com/pyreon/pyreon/issues/3403) with an EMPTY changeset, which the
  Changeset gate accepted because it counted activity by path with the content
  unread — so the feature had no CHANGELOG line at all. The gate now rejects a
  changeset that declares no package.)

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

- [#2930](https://github.com/pyreon/pyreon/pull/2930) [`1abcaef`](https://github.com/pyreon/pyreon/commit/1abcaef257b9f33b266bde3527ba1c34fcd1ba77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): `JSON.stringify(x)` lowers to native serialization

  `JSON.stringify(x)` — the SAFE half of the JSON gap — now lowers to SwiftUI + Compose instead of warning: Swift `String(data: try! JSONEncoder().encode(x), encoding: .utf8) ?? ""`, Kotlin `Json.encodeToString(x)`. Emitted structs are already `Codable` / `@Serializable`, and scalars/arrays conform too, so serialization has a target on both platforms; `try!` is safe because a Codable value never throws on encode. The native-cli adds `import kotlinx.serialization.encodeToString` for the real device build (the kotlinc stub fakes it as a `Json` member, so the validate gate passed without it — the classic stub-masks-a-missing-import case).

  `JSON.parse` still emits a named warning: it throws on malformed input, which needs a native error model (`try`/`throw` lowering) PMTC does not carry yet — a tracked follow-up. Decode typed API responses via `useFetch<T>` instead.

  Verified end-to-end against real swiftc + kotlinc (object and array-of-structs); bisect-verified.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC lowers a TS integer `number` to Kotlin `Long` (64-bit) instead of `Int` (32-bit), matching Swift's `Int`. One shared source now holds the same values on both targets: `{ createdAt: 1726000000000 }` decoded on iOS and threw `Failed to parse int` on Android, and integer arithmetic past 2147483647 overflowed on Android only. Integer literals emit with the `L` suffix, and the emitter converts at every Kotlin/Compose API that takes `Int` (subscripts, `take`/`drop`/`substring`/`padStart`, `List(n)`, Compose dimensions, shift counts) and widens at every one that returns `Int` (`.size`, `.length`, `indexOf`). `parseInt` lowers to `toLongOrNull`, and a `useUrlState` integer accepts the JS safe-integer range on both targets (it was pinned to 32 bits on iOS too).

  Breaking for hand-written Kotlin against these runtime surfaces: `PyreonFieldArray` (`length`, `key`, and every index parameter) and `PyreonTableState` (`page`, `pageCount()`, `filteredCount()`, `setPage`, the `pageSize` and `rowId` index parameters) now use `Long`; the generated chart engine and `PyreonChartHandle` state (`hover`, `selected`, `hidden`, `step`, `seriesCount`) use `Long` indices and counts.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Finish the Kotlin `Int` to `Long` move for the runtime APIs emitted code reaches. `PyreonToast.maxToasts`, `PyreonSortable.moveIndex`, `PyreonRateLimit` delays and scheduler, `PyreonSizedMap` (`maxEntries`, `size`), `PyreonScreenOrientation.angle`, `PyreonStream` (`maxEvents`, reconnect `attempts`) and the chart web-view selection indices now use `Long`, and the emit adds the `L` suffix to the literals it passes them. `PyreonChartPoints` takes `Long` counts, which fixes a real `gradle assembleDebug` failure in every chart-bearing Android example. `syncedSignal` and `PyreonCrdtMap.set` now accept `Long` (a `Long` signal previously threw `unsupported value type`).

- [#3446](https://github.com/pyreon/pyreon/pull/3446) [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart onLegendChange>` now lowers to iOS and Android.

  The native legend toggle already held the hidden-series set; this was the
  observer half, and the smallest of the five plot props that were waiting on
  host state. Both emitters route the toggled set through a local before the
  state write, so the handler receives the value the state settles on rather
  than re-reading `@State` / `mutableStateOf` inside the closure that wrote it.

  Also fixes the lookup that found it: chart event attrs were matched
  case-sensitively, and the parser lowercases them — so `onLegendChange` arrived
  as `legendchange` and silently returned undefined. Every event matched before
  was a single word, so the casing had never shown.

- [#2859](https://github.com/pyreon/pyreon/pull/2859) [`cbb7c29`](https://github.com/pyreon/pyreon/commit/cbb7c29bcec79e45be426d95c72f2f4f5556a89c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower reactive `Map`/`Set` signals to native collections (iOS + Android).

  `signal(new Set<string>())` / `signal(new Map<string, number>())` previously
  inferred to `Any`, so every read (`.size`/`.has`/`.get`) passed through
  verbatim and failed swiftc/kotlinc. The signal-declaration type path
  (`inferTypeFromInitial`) now maps a `new-collection` initializer to the
  `set`/`map` TypeIR the type mapper and the already-wired Map/Set method
  vocabulary consume, so the annotation and its reads agree on one native
  collection type — `@State private var seen: Set<String>` (Swift) /
  `mutableStateOf(mutableSetOf<String>())` (Kotlin).

  v1 scope (scalar element/key/value — number/string/boolean): reads
  (`.size`→`.count`, `.has`→`.contains`/`.containsKey`, `.get`→`map[k]`),
  construction (`new Set<T>()`, `new Set([...])`, `new Map<K,V>()`), and the
  mutation vocabulary (`.add`/`.delete`/`.set`/`.clear`) all type-check on both
  real toolchains. Non-scalar element/key/value types (`Set<{...}>`,
  `Map<string, {...}>`) and seeded `new Map([...])` now WARN by name instead of
  silently mis-emitting uncompilable native code (a non-scalar Swift `Set`
  element is a hard `does not conform to Hashable` error).

- [#2852](https://github.com/pyreon/pyreon/pull/2852) [`70f069f`](https://github.com/pyreon/pyreon/commit/70f069f9828deb0f55699d3638bc5087e06a8950) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Nested anonymous-object literals now synthesize nested structs/data-classes on both native targets. A nested object field (`signal({ name, meta: { … } })`) or an array of nested objects previously degraded the outer object to `Any` on Swift / an invalid tuple on Kotlin; each all-scalar-leaf level now gets its own synthesized struct named `Parent` + capitalized-field (e.g. `CProfile` + `meta` → `CProfileMeta`), so the whole shape compiles.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine gains a `frame` module that resolves a chart's placement (`center`, `radius` and the box keys) at the device's own size; the web uses the same function, so the two targets place a chart identically. `renderDial` takes an optional palette, and the new `renderDialIn`, `pieHitWith` and `pieTipWith` are shared by web and native.

- [#3683](https://github.com/pyreon/pyreon/pull/3683) [`ab42b2c`](https://github.com/pyreon/pyreon/commit/ab42b2c82195ad8a875a3a639454a7d836926489) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Optional narrowing now lowers on iOS and Android.

  A branch TypeScript narrowed — `books === undefined ? <Loading/> : <List books={books}/>`, `{sel() && <Detail item={sel()}/>}`, `if (b.tags) { … b.tags.length }`, `if (b === undefined) return 0; return b.title.length`, `s ? s.length : -1` — reads an unwrapped binding on both targets. Swift, which never narrows through a nil test, gets `if let` / `guard let` / `x.map { x in … } ?? fallback`; Kotlin, which smart-casts only parameters and locals, binds a signal, a computed or a data-class `var` field with `when (val x = …)`, `x?.let { x -> … }` or `val x = … ?: run { … }`. The subject may be an identifier, a signal or computed read, or a member chain. Truthiness on a string, number or boolean keeps JS semantics (the empty string, `0` and `false` take the falsy branch). Before, only a bare identifier in a value ternary or a statement `if` narrowed, and only on Swift; every other shape failed to compile on one target or both.

  A branch that writes the narrowed value, or re-declares its name, is not rewritten and warns by name.

  The generated native chart engine (compiled from the same sources) is regenerated: its early-return and member guards now bind with `guard let` / `when (val ...)` instead of re-reading the optional.

- [#2849](https://github.com/pyreon/pyreon/pull/2849) [`ce75e18`](https://github.com/pyreon/pyreon/commit/ce75e187df03a33ae92f151dd17c8a8023eeb90a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a mixed Int/Double conditional (`cond ? 1 : 2.5`) now unifies to Double on both native targets — the ternary was typed by its `then` branch alone, so Swift annotated the computed `Int` while its value was `Double` and swiftc rejected it. The Int-typed branch is coerced (`Double(n)` / `(n).toDouble()`) so a non-literal Int branch compiles too.

- [#2827](https://github.com/pyreon/pyreon/pull/2827) [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `useToggle` and `useCounter` — pure state needed a lowering, not a runtime

  Both are pure state containers: a signal plus a few mutators, with no platform
  dependency at all. Neither lowered, so the call emitted verbatim and the native
  build failed with `cannot find 'useToggle' in scope`.

  That is the shape of most of the unlowered hook surface. Of `@pyreon/hooks`'
  56 exported hooks, 22 lower; roughly a dozen of the remainder are logic both
  targets already have (`usePrevious`, `useDebouncedValue`, `useInterval`,
  `useTimeAgo`, …). This closes the first two and establishes the pattern.

  The state becomes a plain `@State` / `mutableStateOf` field and every mutator
  is rewritten at its USE SITE into the arithmetic it stands for — no runtime,
  no wrapper type, and `useCounter`'s clamp visible in the emitted output. The
  clamp expression is written once and shared by both emitters, because a
  counter that clamped differently per platform is precisely the divergence a
  shared helper prevents.

  Values that cannot be baked in decline BY NAME rather than silently dropping:
  a non-literal initial value, and — the one that matters — a non-literal bound,
  which would otherwise emit a counter that simply stopped clamping on device.

  Measured against the web rather than between the two targets: the web arm in
  `@pyreon/hooks` pins the semantics both emits reproduce, including the subtle
  one — `reset()` restores the CLAMPED initial, not the raw argument, so an
  out-of-bounds seed cannot reappear. Both emits compile on real `swiftc` and
  `kotlinc`.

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

- [#3683](https://github.com/pyreon/pyreon/pull/3683) [`ab42b2c`](https://github.com/pyreon/pyreon/commit/ab42b2c82195ad8a875a3a639454a7d836926489) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Render props, function-as-children and view slots now lower on iOS and Android.

  A prop typed as a view (`children: VNodeChild`) or as a function returning one (`render: (item: Item) => VNodeChild`, or `=> unknown` when the component renders its result — the shape `@pyreon/lathe`'s generated `<Op>Data` components emit) becomes a generic `@ViewBuilder let render: (Item) -> RenderContent` on SwiftUI and `render: @Composable (Item) -> Unit` on Compose. Before, both targets typed it as a plain value (`(User?) -> Void` / a non-composable lambda) and the call site stringified the callback into a `Text`, so none of these compiled on iOS.

  Call sites accept an inline arrow (children or prop form), a JSX-returning function declared in the file, or a render prop forwarded from the enclosing component; a component declared in another file is lowered from the callback's own shape. JSX-returning functions with annotated parameters are now emitted as `@ViewBuilder func` / `@Composable fun` and can be called in view position. An inline object parameter type is lifted to one declared struct, shared across components with the same shape. A component body's `return () => …` accessor unwraps to its view (it previously emitted a closure literal).

  Named rather than emitted broken: a block-bodied render callback, a render-prop value the compiler cannot see into, a block-bodied accessor return, and — Swift only — an optional render prop.

- [#2853](https://github.com/pyreon/pyreon/pull/2853) [`eed8fe9`](https://github.com/pyreon/pyreon/commit/eed8fe99d184bdb0695085e5ec06d17310d4593a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower two-element responsive style arrays on iOS and Android

  `style={{ padding: [8, 16] }}` — unistyle's mobile-first idiom — previously
  refused on the native targets, so a responsive web layout had to be rewritten
  with an explicit `useSizeClass()` branch to cross. It now lowers directly:

  - **iOS** — `.padding((pyreonSizeClass == .regular ? 16 : 8))`, with the
    `@Environment(\.horizontalSizeClass)` injection the conditional needs.
  - **Android** — `Modifier.padding((if (LocalConfiguration.current.screenWidthDp >= 600) 16 else 8).dp)`,
    the same 600dp boundary `useSizeClass()` already uses.

  Exactly two elements, because that is the only length that maps losslessly:
  native resolves two size classes, not N breakpoints, so a three-element
  array's middle band spans both and collapsing it would silently pick a wrong
  value for part of its range. Longer arrays keep the existing refusal and its
  diagnostic.

- [#2928](https://github.com/pyreon/pyreon/pull/2928) [`27bffa7`](https://github.com/pyreon/pyreon/commit/27bffa76e7d83da12f9c76b4285d88737e8c4640) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(native): a dropped inline router guard now warns by name instead of vanishing silently

  A global router guard written inline — `createRouter({ beforeEach: [(to) => isAuthed()] })` — is not lowered to native (closure-emit is a tracked follow-up; only a NAMED function reference `beforeEach: [authGuard]` lowers today). Until now it was dropped **silently**, which is the worst failure mode for a guard: the navigation ships **ungated** on iOS/Android with no signal — a security foot-gun. It now emits a named warning pointing at the named-function fix, upholding the compiler's invariant that outside the lowered subset the failure mode is a named warning, never a silent drop. This closes the last enumerated silent-drop shape in the router surface.

- [#2825](https://github.com/pyreon/pyreon/pull/2825) [`35bd5ae`](https://github.com/pyreon/pyreon/commit/35bd5ae1a62642d0a7c1f51152ff51fcd034afb8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `@pyreon/rx`'s standalone transforms, not just the `rx.*` namespace

  `import { filter, map } from '@pyreon/rx'` emitted itself verbatim and failed
  the native build with `cannot find 'map' in scope`. Only the namespace form
  (`rx.map(src, fn)`) lowered — and rx's own manifest reaches for the standalone
  form **43 times** against 5 for the namespace, so the documented, dominant
  idiom was the broken one.

  The two are structurally identical — both source-first, `map(src, fn)` vs
  `rx.map(src, fn)` — so the recognizer only had to accept the second callee
  shape. It resolves through the IMPORT, never the bare name: `map`, `filter`
  and `first` are names a user is overwhelmingly likely to have of their own,
  and claiming them would silently rewrite their code. Aliased imports
  (`map as project`) resolve; a user's own `map` is untouched.

  `pipe()` deliberately does NOT lower, and declines by name. The natural emit
  is an immediately-applied closure per stage, which discards the parameter's
  type — compiled against both real toolchains it fails on each (Swift "value of
  type 'Any' has no member 'count'", Kotlin "cannot infer type for type
  parameter 'T'"). Inlining each stage by substituting its parameter would fix
  it and is the follow-up; shipping the closure form meanwhile would have
  emitted code that does not build. The transforms `pipe` composes DO lower, so
  the advice names a real alternative rather than an escape hatch.

  The emitted transforms are verified against real `swiftc` and `kotlinc`.

  ## `unique()` returned an arbitrary order on iOS

  Swift emitted `Array(Set(_:))`, whose comment claimed it matched rx's "set of
  unique values" semantic. Measured, rx returns **first-occurrence order**
  (`[3,1,2,3,4]` → `[3,1,2,4]`), and Kotlin's `distinct()` preserves it — so
  Swift was the only one of the three that did not, and a `<For>` over
  `unique(...)` rendered in an arbitrary order on iOS and a stable one
  everywhere else.

  The obvious replacement (`reduce(into: [])`) does not typecheck: the empty
  seed leaves the accumulator ambiguous, so `contains` resolves to
  `contains(where:)`. The shipped form needs no seed annotation and was proven
  by executing it against the same input the web arm asserts.

- [#2932](https://github.com/pyreon/pyreon/pull/2932) [`f109aea`](https://github.com/pyreon/pyreon/commit/f109aea0486d04500a3d5914ad48563b5c4803bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): seeded `new Map([[k, v], …])` lowers to a native dict literal

  The mirror of the already-supported seeded `new Set([...])`. `new Map([["apple", 3], ["pear", 2]])` now lowers instead of warning + dropping: Swift `["apple": 3, "pear": 2]` (typed `[String: Int]`), Kotlin `mutableMapOf("apple" to 3, "pear" to 2)`. Key and value must be SCALAR (a native dictionary key needs Hashable; the value is held to the same scalar bar as the empty `new Map<K,V>()` form). Any other shape — a non-pair element, a non-scalar key/value, a computed pair array — stays a named warning, never a mis-emit.

  Verified end-to-end against real swiftc + kotlinc; bisect-verified.

- [#3448](https://github.com/pyreon/pyreon/pull/3448) [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart selectedMode onSelectChange>` now lowers to iOS and Android: a tap
  pins a datum, the engine draws the pinned outline from `ChartSpec.emphasis`, and
  the change reports with global indices.

  The pin logic moved out of `<Chart>`'s `pickDatum` into `pinSelection`, a
  crossing helper beside `legendToggle`, and the web calls it too — so the three
  targets cannot come to disagree about what a second tap does.

  `emphasis` and `onHighlight` stay web-only, and their reasons are corrected:
  both are hover-driven (`mouseover`/`mouseout`), which a touch target has no
  analogue for. The old text said they were "waiting on host state", which read as
  unbuilt work. The state exists now, and they still do not lower — because a tap
  is a pick, not a hover.

- [#2945](https://github.com/pyreon/pyreon/pull/2945) [`71c4409`](https://github.com/pyreon/pyreon/commit/71c440942f4befc60b3abd74c503cc6c4b5d80eb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useSortable` lowers to a native reorder engine — list drag-and-drop crosses to iOS and Android

  `@pyreon/dnd` wraps pragmatic-drag-and-drop, which is DOM pointer machinery, so
  the package as a whole stays web. But list REORDER — the highest-value case, and
  the one users actually reach for on a phone — is gesture-shaped rather than
  DOM-shaped, and both platforms have first-class support for it.

  `useSortable({ items, by, onReorder })` now lowers to a co-located
  `PyreonSortableState<T>` engine on both targets: SwiftUI `.draggable` /
  `.dropDestination`, Compose long-press drag. The engine ships as co-located
  Swift and Kotlin source under `packages/fundamentals/dnd/native/`, verified by
  the co-source gate.

  The rest of the surface is honest about staying web: `useDraggable` /
  `useDroppable` are element-getter hooks, `useDragMonitor` is page-global, and
  `useFileDrop` is an OS file-picker concept. Each still warns BY NAME rather than
  emitting a call that does not exist natively.

  The lowering requires the full contract — `items`, a single-param `by`
  (`(item) => item.id`), and an arrow `onReorder`. Anything else warns naming the
  exact prop and the exact shape it needs, instead of silently degrading.

- [#2827](https://github.com/pyreon/pyreon/pull/2827) [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `@pyreon/storage`'s process-scoped backends; name why the other two cannot

  `@pyreon/storage` exports five backends and only `useStorage` lowered. The
  other four warned with the GENERIC line, which left an author unable to tell
  whether their backend was merely unimplemented or genuinely impossible — two
  very different pieces of news.

  Two have an exact native analogue and now lower to plain state:

  - **`useSessionStorage`** — on the web, sessionStorage survives a reload and
    dies with the tab. Native has neither a tab nor a reload: the PROCESS is the
    session, so in-memory state is the analogue rather than an approximation of
    one.
  - **`useMemoryStorage`** — definitionally process-scoped on every platform.

  Both emit a `signal` decl WITHOUT a storage key — the same IR `useStorage`
  produces, minus the `@AppStorage` / `rememberSaveable` persistence that would
  wrongly outlive the process. That negative is asserted, because persisting
  them would be the opposite of what both hooks mean.

  The remaining two have no native analogue at all and now say so by name:
  `useCookie` (a native app has no cookie jar its own UI reads from) and
  `useIndexedDB` — which points at `useDatabase()`, the hook that lowers to
  SQLite on both targets and is the answer the author actually wants.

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

- [#2835](https://github.com/pyreon/pyreon/pull/2835) [`7ee508e`](https://github.com/pyreon/pyreon/commit/7ee508efc3f5ed559a5ecfd7bbbefd8bb6785fc2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `@pyreon/sync`'s `syncedSignal` to native (iOS + Android).

  `const doc = new PyreonCrdtDoc()` + `const title = syncedSignal({ doc, key, initial })`
  in shared `.tsx` now compile to a native `PyreonSyncedSignal` over a shared
  `PyreonCrdtDoc` — scalar `string`/`number`/`boolean`, `title()` read + `title.set(v)`
  write flowing 1:1 to the facade.

  - **Swift**: the doc + signals are typed `@State` seeded in a GENERATED component
    `init()` (`_title = State(initialValue: PyreonSyncedSignal(doc: doc, …))`),
    because a synced signal's `@State` initializer references the doc and one
    `@State` cannot reference another at property init. Props thread through the
    init as parameters, so a component can still take props.
  - **Kotlin**: sequential `remember { }` blocks (no init needed).

  `@pyreon/sync` leaves `WEB_ONLY_PACKAGES` and declares a `nativeFrontend` (the
  Yjs engine + IndexedDB/WebSocket transports stay web; cross-device transport is
  tracked). Verified end-to-end: the emit type-checks against the real SwiftUI SDK
  - the real facade on macOS, and against the Swift/Kotlin validate stubs.

- [#2838](https://github.com/pyreon/pyreon/pull/2838) [`2eb6540`](https://github.com/pyreon/pyreon/commit/2eb6540c024529b2b26bd1bd9d97aeda64a48323) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `@pyreon/table`'s `createTableState` to native (iOS + Android).

  `const t = createTableState({ data: () => rows(), columns: [{ id }], pageSize })`
  in shared `.tsx` now compiles to the `@Observable` PyreonTableState engine —
  sort / filter / paginate / select, rendered with `<For each={t.rows()}>` +
  `@pyreon/primitives`.

  - **Column cell accessors are codegen'd** from the row struct's inferred field
    types: a `String` field → `.string($0.name)`, a number → `.number(Double($0.age))`.
  - **Swift** wires the reactive data source in `.onAppear` (`t.setData { rows }`),
    because a `@State` initializer can't capture the source signal; the table
    itself is a self-seeding `@State`. **Kotlin** passes it in the constructor
    (sequential `remember`).
  - Use-sites: `t.rows()`/`t.toggleSort(id)`/`t.setFilter(q)`/… flow through as
    methods; `t.page()`/`t.sortColumn()`/… drop parens (property reads).
  - The `PyreonTableState` port is now `@Observable` (Swift) / `mutableStateOf`-
    backed (Kotlin) so sort/filter/page mutations recompose.
  - `@pyreon/table` declares a `nativeFrontend` and leaves WEB_ONLY_PACKAGES; the
    TanStack-backed `useTable` (row model / faceting / virtual sizing) stays web.

  Verified: the actual emit type-checks against the real SwiftUI SDK + the real
  port on macOS, and both targets validate against the compiler stubs. v1: scalar
  columns with the default `row[id]` accessor; explicit accessors / rowId /
  filterFn are follow-ups.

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

- [#2784](https://github.com/pyreon/pyreon/pull/2784) [`5fc3b9f`](https://github.com/pyreon/pyreon/commit/5fc3b9fda70b8d96a412b08f7e58e6e0df35e8fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/toast` works on iOS + Android — and its native runtime is **co-located in the package** (`@pyreon/toast/native/{swift,kotlin}/`), the per-package architecture rather than the monolithic `@pyreon/native-runtime-*`. This is the first package to prove that model end-to-end.

  **Runtime (co-located) — `PyreonToast`** (Swift `@Observable` singleton / Kotlin `object`): a process-global observable queue (add/dismiss/remove/clear), newest-last, distinct monotonic ids, a bounded stack (drops the oldest past `maxToasts`), and an auto-dismiss timer. It ships in `@pyreon/toast/native/`, declared via the package.json `pyreon.native` field, so `pyreon-native wire` aggregates it into a native app build straight from the installed package — no monolith, native tree-shakes to what you import, and a third-party package can follow the same convention.

  **Co-source verify gate** (`scripts/check-native-cosource.ts`, wired into the native-validate CI job): scans every package's `pyreon.native` sources and compiles + smoke-runs them against the stub harness (Kotlin via `verify-kotlin --source`, which gained a path override; Swift via `swiftc -parse-as-library` + run), so a co-located `.swift`/`.kt` can't rot silently now that it lives outside `@pyreon/native-runtime-*`'s own `src/`. Toast's queue behavior is unit-tested this way on both toolchains.

  **Lowering:**
  - `toast("msg")` → `PyreonToast.shared.add("msg", type: "info")` (Swift) / `PyreonToast.add("msg", "info")` (Kotlin). The message is any expression; a renamed import (`toast as notify`) is handled; a literal `{ duration }` (ms → the auto-dismiss; `0` = persistent) lowers.
  - Preset methods `toast.success/error/warning/info/loading("msg")` select the type.
  - `<Toaster />` → a native overlay iterating the reactive queue.

  A new `toast-call` ExprIR kind is threaded through `parse` (gated on the `@pyreon/toast` import) + both emits + the `expr-utils` walkers + `infer-type`. Proven R2 (emit) + R3 (typecheck vs the compiler's `PyreonToast` stubs on swiftc + kotlinc); `native-toast.test.ts` 7 cases + the co-source gate.

  **v1 scope (disclosed):** message + preset type + literal `duration` lower; the other options (`onDismiss`/`description`/`icon`/`action`) are dropped, and `toast.promise()` / `toast.update()` aren't lowered. `<Toaster />` is a minimal message stack (positioning/styling/animation are a follow-up). No device (Simulator/Emulator) proof yet — the runtime is unit-tested by the co-source gate and the emit is stub-typechecked.

- [#2860](https://github.com/pyreon/pyreon/pull/2860) [`8f53bc7`](https://github.com/pyreon/pyreon/commit/8f53bc76c600458ad950b29c6c7929f5f30225e2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Warn when a `<Transition name>` has no native translation

  `<Transition name="fade">` and the slide/scale family lower to each platform's
  own transition. Anything else — a custom CSS animation, `zoom-in`, `bounce` —
  falls back to a fade on iOS and Android. That fallback is correct, but it was
  SILENT: on the web the author's `${name}-enter-*` CSS runs, on device it
  fades, and because a fade still plays there is no symptom to investigate.

  The translatable vocabulary now lives in ONE module both emitters consume, so
  a name can never be known to Swift and unknown to Kotlin — which would itself
  be a per-platform animation divergence. Unknown names warn once per target,
  naming the divergence and listing what does translate. Behaviour is unchanged:
  this warns, it does not refuse.

- [#2937](https://github.com/pyreon/pyreon/pull/2937) [`0dbf4ac`](https://github.com/pyreon/pyreon/commit/0dbf4ac9e16589dca6d6090fb2787992f019f190) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC now lowers STANDALONE `@pyreon/validate` schema validation. Before, only a top-level `const X = s.object({ … })` declaration lowered (the `@pyreon/form` path); an inline `s.object({ n: s.number() }).safeParse(x).success` — the shape real feature code writes to validate data — warned and emitted `s.object(...)` verbatim ("cannot find 's' in scope"). Now the inline schema is synthesized into a `PyreonZodSchema_Inline<N>` struct (reusing the Gap-4 field walker, so scalar objects, nested objects, arrays and constraint chains all lower), and `.safeParse(x)` lowers to a web-faithful `safeParseResult(<x-as-dictionary>)` returning `PyreonParseResult { success, data }` — so a wrapping `.success` / `.data` composes. The argument becomes a native dictionary (`[String: Any]` / `Map<String, Any?>`), so validation checks a runtime map the way the web `safeParse(unknown)` does; identical inline schemas dedup to one struct. Only a LITERAL `s.object({ … })` shape lowers — `s.object(someVar)`, inline `.parse(x)` (throwing), and a user's own `s` binding stay web (warned, never a silent broken emit). Verified end-to-end against real swiftc 6.x + kotlinc 2.x.

- [#2805](https://github.com/pyreon/pyreon/pull/2805) [`5b93f4c`](https://github.com/pyreon/pyreon/commit/5b93f4cb70a6e210325aca3c79678b62383bc773) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate a native runtime for `@pyreon/sized-map`, and lower its constructor

  `@pyreon/sized-map` is 102 lines of pure logic with no platform edge, and it did
  not work natively at all: `new SizedMap(...)` fell through to the generic "class
  constructors are not supported" path and emitted `let m = ""` — an empty STRING
  where a bounded map was expected.

  It now ships `native/{swift,kotlin}/PyreonSizedMap` and
  `new SizedMap<K, V>({ maxEntries, lru })` lowers to it on both targets, so the
  tier moves from `web-only` to `shared`.

  The ordering is the whole of the work. JavaScript's `Map` preserves insertion
  order, so the web gets eviction for free from `map.keys().next()`. Kotlin's
  `LinkedHashMap` does too and mirrors it almost line for line; Swift's
  `Dictionary` is explicitly UNORDERED, so the Swift runtime carries the recency
  order in a parallel array — O(n) per touch against the web's O(1), which is a
  deliberate trade for a structure whose cap is small by construction, and is
  stated in the file rather than left to be discovered.

  Three semantics are easy to get wrong and are asserted one-for-one on both
  platforms: FIFO is the DEFAULT (a read does not rescue an entry from eviction),
  LRU is opt-in, and `set` ALWAYS refreshes position in BOTH modes — otherwise a
  just-written entry is evicted on the very next call.

  The constructor recognizer gates on the IMPORT, not the bare name: `SizedMap` is
  a plausible name for a user's own class. A non-literal `maxEntries` declines
  with a reason rather than baking in a wrong constant.

- [#2798](https://github.com/pyreon/pyreon/pull/2798) [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Derive the native compiler's web-only warning set from the package manifests

  Importing a web-only `@pyreon/*` package into shared source is meant to warn at
  parse time, naming the `<Web>` escape hatch. Four packages — `@pyreon/url-state`,
  `@pyreon/head`, `@pyreon/hotkeys` and `@pyreon/feature` — declared
  `multiplatform: { tier: 'web-only' }` but were absent from the compiler's
  hand-written `WEB_ONLY_PACKAGES` literal, so importing one produced **no
  diagnostic at all**: the call emitted verbatim and the native build failed with
  `cannot find 'x' in scope`, pointing nowhere near the cause.

  The set is now derived from the manifests (`tier === 'web-only'` and no
  `nativeFrontend`) and regenerated by `check-multiplatform-tier`, which gates that
  it stays in sync. The hand-written list had already been repaired twice by hand —
  `@pyreon/sync` and `@pyreon/rich-text` were missing, `@pyreon/toast` went stale
  the other way once its core lowered — each time with a comment recording the
  incident rather than closing the class.

  A cross-check test existed but ran in one direction only (every compiler entry
  must declare web-only), and its comment waved the other direction through as
  acceptable. That was the direction that shipped the bug; it now asserts equality.

  Two supporting changes:

  - `multiplatform` gains an optional `nativeFrontend` field for packages that
    lower part of their surface. The three-value tier vocabulary could not express
    partial crossing, which is what made `@pyreon/toast` go stale. `toast`, `a11y`,
    `query` and `validation` now declare it.
  - The blanket warning defers to `UNLOWERED_PYREON_MODULES`, the finer per-symbol
    mechanism, so packages covered there (`validate`, `validation`, `http`, `rx`)
    warn exactly once with their specific advice instead of twice.

  `@pyreon/query` and `@pyreon/validation` also had factually stale rationales:
  query's said native fetching is `useFetch/PyreonFetch` although `PyreonQuery`
  shipped and `useQuery` is lowered, and validation's said per-validator lowering
  was "not shipped" although the Gap-4 schema forms emit native validators.

  ## Lower `@pyreon/validate`'s `s` DSL to native validators

  A top-level `const X = s.object({ … })` declaration now emits a Swift `Codable`
  struct and a Kotlin `data class`, each with `parse` / `safeParse` and real
  constraint enforcement — from the same source, on both targets. Before this,
  `@pyreon/validate` had no native story at all: a native app could not validate
  data, and the schema emitted verbatim.

  It reuses the existing Gap-4 schema pipeline (recognizer → IR → per-target
  emit) rather than adding a second one. The only structural difference from
  zod / valibot / arktype is that `s.object({ … })` arrives with no wrapper call —
  it already IS a Standard Schema — so the shared walker's `schemaFn` became
  nullable instead of being copied.

  Scope, stated plainly: the DECLARATION form lowers. Inline uses
  (`s.string().parse(x)`), the JIT, JSON-schema export and the v1/mini compat
  surfaces stay web, and still warn.

  The recognizer gates on the IMPORT, not the bare name: `zodSchema(...)` is a
  distinctive wrapper but a lone `s` is not, and claiming it would silently
  rewrite a user's own binding.

  ## Native router: implement the `query` it has always advertised

  `PyreonRouter`'s header has listed `query` (typed search params) since the C1
  scaffold on BOTH platforms, and neither implemented it. Worse than missing: a
  path carrying `?…` was handed to `matchPath` whole, so `/users/42?tab=a`
  captured `id == "42?tab=a"` and a static route stopped matching altogether.
  Every deep link with a query string — an OAuth callback, a shared link — hit
  that, on iOS and Android alike.

  Both routers now parse the query alongside `params`, in the same step, so the
  two always describe one navigation. New surface, identical on each side:
  `query`, `setQueryParam(key, value)` (replace semantics — changing a filter must
  not add a back-stack entry per keystroke), plus `splitPathAndQuery` /
  `parseQuery` / `serializeQuery`. `parseQuery` follows `URLSearchParams`: a bare
  key is present-with-empty-value, a repeated key keeps the last. `serializeQuery`
  sorts, so the rewritten URL is stable. The query survives an unmatched path — a
  404 page usually needs the parameters it was called with.

  ## `useUrlState` lowers to the native router's search parameters

  `const q = useUrlState('q', 'all')` now binds one search parameter on iOS and
  Android, from the same source: `q()` reads and `q.set(v)` writes, exactly as on
  the web. Built on the router `query` support above.

  The helper type is emitted INLINE rather than shipped as a co-located runtime,
  because it needs the ACTIVE router — a standalone runtime would have to import
  PyreonRouter and stop being self-contained. Same reasoning as `PyreonSchemaError`.

  Scope: string-valued keys with literal arguments. A non-string default declines
  WITH a reason rather than coercing silently, and a non-literal key declines
  because it cannot be baked into the emit — the conservative rule `useFetch`
  applies to its URL and `useStorage` to its key. History entries, `popstate`,
  `batchUrlUpdates` and the pluggable serializers stay web.

  ## `<Transition name>` resolves to a native transition instead of always fading

  The native `<Transition>` emit ignored `name` and animated every show/hide as a
  fade. An author who wrote a slide-up got a fade on device — and because an
  animation still played, nothing looked broken enough to investigate.

  `name` is the Vue-style prop `@pyreon/runtime-dom`'s Transition already honours
  on the web, and `@pyreon/kinetic` ships its presets under the same vocabulary,
  so it is the one shape an author writes once. `fade` · `scale-in` · `slide-up` ·
  `slide-down` · `slide-left` · `slide-right` now map to SwiftUI transitions and
  Compose enter/exit pairs respectively. An unknown name still falls back to a
  fade — a custom CSS animation has no native translation, and a fade beats
  refusing to compile — and a `<Transition>` with NO name emits byte-identically
  to before.

  `kinetic()` itself stays web: the chainable class/style factory has no native
  model. What crosses is the preset vocabulary.

  ## An unlowered package's diagnostic names ITS alternative

  `@pyreon/table` was told it "renders via the DOM / a browser-only library".
  TanStack Table is HEADLESS — that claim is simply false — and the message
  stopped short of naming the native answer this package's own manifest states.

  It now says the real thing: the row model (`getRowModel` / `getVisibleCells` /
  `flexRender`) is a WEB render surface with no native analogue, while sort and
  filter state is ordinary logic to hold in signals and render with
  `<For each={rows}>` + `@pyreon/primitives`.

  The hook arc now reads the same per-package advice, so this improves every
  package that has an entry (rx, validate, permissions, storage, http, table) —
  not just the one that surfaced it.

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

- [#3122](https://github.com/pyreon/pyreon/pull/3122) [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Plain Mode follow-up tier: deep state, the classic→plain codemod, readiness report, Lens verdicts, and native-target support.

  - **Deep state** — `let user = state({ … })` / `state([ … ])` (a literal object/array initializer) now lowers to `signal(createStore(...))`: member writes (`user.name = x`) and array mutations (`todos.push(t)`) notify with per-key granularity, whole reassignment replaces the store, and every JSX position stays live through the existing signal machinery. `state.raw(v)` opts a literal out to a shallow signal (replace-the-value semantics); non-literal initializers stay shallow — the split is static. Total tracking hoists conditional static member paths (`void (user().name);`), never a write target.
  - **Codemod + readiness** — `pyreon plain [paths] [--write] [--json]`: per-binding classic→plain migration (`migrateToPlain` in `@pyreon/compiler`) whose dry-run is the readiness report with a declined-shape histogram. Object-literal signals convert to `state.raw(...)` — the codemod never changes semantics. A seeded round-trip fuzz oracle (classic → codemod → compile → behavioral DOM diff) locks both directions.
  - **Reactivity Lens** — plain pre-pass warnings surface as `plain-mode` footgun findings in `analyzeReactivity`, at their source locations.
  - **Native targets** — the PMTC compiler runs the same pre-pass via the new light `@pyreon/compiler/plain` subpath; a plain shared-source file emits byte-identical Swift/Compose to its classic twin.
  - **Cross-module** — the vite-plugin signal-export registry now recognizes `state.raw(...)` exports; imported-state member-write warnings give conditional (deep vs shallow) guidance.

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

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart onZoom>` lowers on both native targets: one observer over the window state (SwiftUI `onChange` over the window's fields, Compose `LaunchedEffect(pyreonZoom)`) runs the handler with the `ZoomWindow` whenever a pinch, a pan, a preset tap or the navigator moves it — the web's single observer, mirrored. Without `dataZoom`, `zoomPresets` or `navigator` the prop warns by name, since there is no window to report.

- [#3410](https://github.com/pyreon/pyreon/pull/3410) [`41abe4d`](https://github.com/pyreon/pyreon/commit/41abe4d2eb07b2440ada7ae236fe8c8146888000) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `yDomain` lowers to iOS and Android

  `<PlotChart yDomain={{ min, max }}>` pins the y-axis range. It is a `ChartSpec`
  field the geometry engine already consumes, and its sibling `y2Domain` has
  lowered as a one-liner since the second axis landed — but `yDomain` sat in
  `PLOT_UNLOWERED_PROPS`, so a native chart warned and drew an auto-scaled axis
  instead. A fixed range is basic charting and nothing about it is web-specific.

  The position matters as much as the presence: Swift's memberwise init takes
  arguments in declaration order, and `yDomain` is `ChartSpec` field 9 — before
  `yFormat`, not appended after `progress` where the batch-2 literal props go.
  That order is read off the generated struct rather than restated, so a
  regeneration cannot silently invalidate it.

  Both toolchains compile the emit.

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

- [#3160](https://github.com/pyreon/pyreon/pull/3160) [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: annotated arrow parameters carry their types into the emit — `(p: Pt) => …` now emits the Swift typed closure form `{ (p: Pt) -> … in }` and the Kotlin typed lambda `{ p: Pt -> … }` when every parameter is annotated AND the arrow is a standalone let-bound closure (callback arguments keep the bare form — the call site supplies inference, and a typed form there can disagree with the receiver's element type), resolving the swiftc "cannot infer closure parameter type" class on callback-taking engine code. The block-body arrow constructor previously dropped the annotation (single-expression arrows kept it), so a multi-statement annotated callback silently lost its types.

- [#3391](https://github.com/pyreon/pyreon/pull/3391) [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a declaration with no initializer is no longer dropped, and an enum literal lowers in every expected-type position

  `let out: string`, assigned once per branch of an `if`, is ordinary TypeScript
  and was **dropped entirely** — the parser returned null for a declarator with no
  `init`, so every later assignment named a variable that had never been declared.
  On the generated flow geometry that was 40 errors ("cannot find 'path' in
  scope", "unresolved reference") from three lines of source, with no warning. A
  declaration with no annotation EITHER is still dropped, but now says so: there
  is genuinely nothing to declare, and guessing is worse than reporting.

  Separately, the string-literal → enum-case rewrite had been added one POSITION
  at a time — comparison, then return — and the geometry immediately produced two
  more (a `??` default and a struct field). Rather than a third and fourth branch,
  it now hangs off `withExpectedType`, which every position that knows its
  expected type already threads. A fifth position works without further change.

- [#3160](https://github.com/pyreon/pyreon/pull/3160) [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Defaulted helper parameters (`places: number = 0`) cross as native default
  parameters — Swift and Kotlin both have them, so nothing is desugared.
  Previously the parameter silently VANISHED from the emitted signature while
  the body kept reading it (`func currency(_ symbol: String)` with `places`
  unresolved inside — the chart engine's formatter shapes). Call sites omit,
  partially supply, or fully supply, all verbatim.

- [#3171](https://github.com/pyreon/pyreon/pull/3171) [`67a41a6`](https://github.com/pyreon/pyreon/commit/67a41a62260183c93c1b77de8713650e600ccb0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Descending count-loops lower natively: `for (let i = n; i >= 0; i--)` (and `i -= k` with a positive literal step) now emits Swift `stride(from:through:by: -k)` and Kotlin `downTo` instead of warn-dropping the loop body — the shape the charts engine's arc-polygon inner-edge walk uses. The test and update must agree in direction (`i < n; i--` stays a warn-bail), and fractional bounds round with the descending mirror of the ascending rule (exclusive → floor, inclusive → ceil).

  A float-typed FROM bound (the `const steps = Math.max(2, Math.ceil(...))` shape) now wraps to Int on both targets and both directions — descending `floor(f)`, ascending `ceil(f)`. Kotlin `Double downTo Int` does not resolve and a Swift Double stride mistypes the counter; identity for integral-valued Doubles.

- [#3107](https://github.com/pyreon/pyreon/pull/3107) [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Warn when an object literal cannot be given a synthesized struct, instead of
  silently emitting a tuple that is broken on both targets.

  An object literal whose fields cannot all be typed falls back to a TUPLE, and
  the two targets then fail differently — which is what kept the whole class
  hidden:

  - **Kotlin** emits `(id = "a", parent = null)` — named arguments with no
    constructor. Not valid Kotlin; the Gradle build dies on it.
  - **Swift** emits `(id: "a", parent: nil)` typed `Any` — a labelled tuple, which
    **compiles**. Tuples are not `Codable`, so `PyreonJSON.encode` and a
    `<WebView data=>` push silently produce the wrong bytes at runtime. (A
    single-field labelled tuple does not compile at all.)

  Six ordinary data-model shapes hit this with no diagnostic: an empty array
  field, a `null` or `undefined` field, a nested empty array, a mixed-type array,
  and an array of arrays. `{ id, parent: null }` is a tree node; `{ nodes, edges:
  [] }` is a graph with no edges yet.

  The warning lives at the bail site rather than pattern-matching shapes, so it
  covers the class — including shapes nobody has hit yet — and names the field and
  the reason. The remedy it gives is verified rather than suggested: annotating
  the declaration (`signal<Shape>({ … })`, `const x: Shape = { … }`) already
  lowers to a real struct on both targets, and a spec asserts it still does.

  `<WebView data={…}>` with an object or array literal now lowers to JSON
  directly. The value goes straight to `PyreonJSON.encode`, so a literal in that
  position _is_ JSON — routing it through struct synthesis was a detour that
  failed on exactly the payloads JSON exists to carry. Static parts become JSON
  text at compile time and runtime parts are interpolated, so live data still
  flows; a non-literal value keeps the plain `encode(expr)` form.

  A literal that OMITS an optional field now constructs the declared struct
  instead of a synthesized one. Both emitters indexed declared structs by their
  exact sorted field-name set, so `type T = { a: string; b?: string }` with
  `{ a: 'x' }` missed and fell through to synthesis — Swift then wrote
  `var v: T = __Obj0(a: "x")` and refused to build, while Kotlin inferred
  `__Obj0` and compiled with the wrong type, so `encode` serialized the wrong
  shape. Ambiguity (two declared structs both accepting the literal) bails rather
  than guessing.

  The Swift validation stubs gain `accessibilityAddTraits` / `AccessibilityTraits`
  and `Font.system(size:weight:design:)`, all of which real SwiftUI has and the
  stub did not — so `examples/native-router-demo-ios` failed the type gate while
  building fine on a device. Every shipped `native-*` example now compiles on both
  targets, and a discovered (not listed) test keeps it that way.

- [#3391](https://github.com/pyreon/pyreon/pull/3391) [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a string-literal union compared against a string literal now lowers to a native enum case in every operand position

  A union alias (`type Position = 'top' | 'right' | …`) lowers to a Swift/Kotlin
  enum, but the comparison emit only rewrote the literal side for ONE shape — an
  enum-typed signal read. A function parameter, a struct field, or a literal on
  the left of the comparison all emitted `p == "top"`, which neither toolchain
  accepts:

  ```
  swiftc  cannot convert value of type 'Position' to expected argument type 'String'
  kotlinc operator '==' cannot be applied to 'Position' and 'String'
  ```

  Branching on a union type is the ordinary reason to declare one, so this made
  any such shared source uncompilable on both targets. It survived because the
  only in-tree consumer of a union-alias enum is the generated chart engine,
  which declares two and compares against neither — the emit path had never run.

  The generated chart engine is byte-identical after the fix, and the new spec
  compiles its own emit with the real `swiftc` and `kotlinc`.

- [#3394](https://github.com/pyreon/pyreon/pull/3394) [`e87159b`](https://github.com/pyreon/pyreon/commit/e87159b0724e41d7bf41856f7bf877e49bab1379) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a top-level helper now infers against the file's structs, and the `Double` alias unifies with a numeric literal

  `buildInferenceCtx`'s struct table is built PER COMPONENT, and both emitters
  only assigned their inference context per component too. A file of pure
  top-level helpers — which is exactly what a generated engine is — emitted every
  expression against an EMPTY context: a member read typed as `unknown`, so every
  inference-driven lowering silently skipped inside helper bodies.

  Seeding a file-scope baseline was measured as NOT free on a first attempt: it
  made two sites of the generated chart engine stop compiling. The cause was one
  level down and is fixed here — the `Double` / `Float` alias arrives as an
  unresolved `typeRef`, and any unification comparing `kind`s read it as unrelated
  to `number`. The `binary` case already normalized it; the ternary and unary
  cases did not, so `cond ? 1.0 : someDouble` degraded to `unknown` and took every
  downstream type-gated lowering with it. The normalization is now shared, so the
  three cannot disagree about whether `Double` is a number.

  Net effect on the generated chart engine: **91 redundant `Double(...)` wraps
  removed**, 29 rearranged, and it type-checks clean — those wraps are the ones
  the emitter's own comments call out as blowing swiftc's expression budget.

  `@pyreon/flow` takes one source change the improved inference surfaced: the
  handle lookups bind through a non-optional local instead of `handles?.[0]`,
  which Swift's safe-index lowering cannot express (it names the receiver twice)
  and had been emitting as an UNGUARDED index that traps out of bounds.

- [#3160](https://github.com/pyreon/pyreon/pull/3160) [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: JS-faithful `Math.floor`/`ceil`/`round`/`trunc` — they return a NUMBER in JS, so they now infer and emit Double (bare Swift free functions / `.rounded()`; Kotlin was already faithful via java.lang.Math). The old `Int(floor(...))` wrap poisoned every downstream mixed expression (`Math.floor(min/step) * step` → 'Int * Double'). The Int contexts survive structurally: a provably-float INDEX re-wraps at the subscript (`xs[Int(floor(x))]` / `.toInt()`), Int-vs-Double comparisons coerce (`Double(page) < pageCount`), a count-loop's Double bound wraps `Int(ceil(...))` (a bare `0..<n` over Double is not a Sequence), and the loop counter is registered Int so `step * i` coerces `Double(i)`. `numericFloatness` also learned the `Double`/`Float` alias typeRef — an alias-annotated param previously defeated the Int×Double coercion entirely. `String(x)` over a float-typed value now routes through a JS-faithful formatter on BOTH targets (an integral Double prints without the trailing .0, like the web) — emitted once, only when used. `Number.isInteger`/`isNaN` now lower over alias-typed and helper-local arguments too: the binary-arithmetic inference normalizes the `Double`/`Float` alias typeRef, and helper bodies seed BOTH inference contexts (the type-gated lowerings read the one that was not being seeded). Division no longer wraps a PROVABLY-float operand in a no-op `Double(...)` - the redundant wraps stacked swiftc's overload-resolution work until chained interpolations timed out; Int/unknown operands keep the wrap (JS float division).

- [#3145](https://github.com/pyreon/pyreon/pull/3145) [`fc30001`](https://github.com/pyreon/pyreon/commit/fc3000145376beb855a3caa659fdaa260f0b15b2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function-type alias (`type Formatter = (v: Double) => string`) substitutes
  to its function type at parse.

  Previously the alias name reached both targets unresolved — the second of the
  two blockers between the chart engine and a native compile. Substitution
  rather than a `typealias` emit, deliberately: the emitters' existing
  machinery then does everything — the optional form parenthesizes
  (`((Double) -> String)?`), and `typeContainsFunction` sees a real function
  kind and drops Codable / @Serializable from structs carrying one, which a
  name-preserving emit could not do without teaching that check to chase
  aliases. Generic function aliases stay out of the subset, unchanged.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Link>` and `<Modal>` now carry `accessibilityLabel`, `accessibilityHidden` and
  `data-testid` like every other primitive.

  Both return before the generic modifier tail that applies those, so they were
  dropped silently: an `accessibilityLabel` on a link was unread by VoiceOver and
  TalkBack alike, and a `<Modal>` on Android had no test tag, making it
  unselectable by `onNodeWithTag`.

  The a11y lowering is now a shared helper rather than a copy in each emitter, and
  a matrix spec asserts all 15 primitives × 3 cross-cutting props × 2 targets — so
  a primitive that skips the tail fails at build time instead of surfacing months
  later as an accessibility bug nobody is looking for.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Image fit>` now applies to a REMOTE `src` on iOS. It applied to bundled assets
  and silently did nothing for a url — one prop, one platform, two answers
  depending on the shape of an unrelated attribute, while Kotlin implemented both.

  Two more divergences fixed with it: `fit="fill"` mapped to `.scaledToFill()`,
  which crops (that is `cover`) where CSS `fill` and Kotlin's
  `ContentScale.FillBounds` both distort; and a remote image with no `fit` rendered
  at intrinsic size on Swift while web and the bundled branch both default to
  `cover`.

- [#3134](https://github.com/pyreon/pyreon/pull/3134) [`79bffbc`](https://github.com/pyreon/pyreon/commit/79bffbc7795aba43950760146152105dec2b389c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Resolve an `interface` props type the way the equivalent `type` alias already
  resolved.

  A component whose props type was declared as an `interface` emitted a struct
  with no stored properties while its body still referenced them — uncompilable
  on both targets. The struct synthesizer already understood the interface and
  emitted it; only the props extractor ignored interfaces, so the two halves of
  the compiler disagreed about the same declaration. `interface` is the idiomatic
  TypeScript spelling for props, so this was the shape most likely to be written
  and least likely to work.

  The out-of-subset gate is unchanged: generic, `extends` and method-bearing
  interfaces are still declined, by the same predicate the synthesizer uses.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `margin`, `marginX` and `marginY` now lower on `<Stack>`, `<Inline>`, `<Layer>`
  and `<Scroll>`. They produced no native output at all before — typed and
  documented on the shared `BaseLayoutProps`, and claimed in scope by the Swift
  emitter's own docblock, but never implemented on either target. A layout written
  with margin rendered flush on iOS and Android while the web showed it spaced,
  with no warning.

  The two frameworks place it in opposite positions, and both are locked: SwiftUI
  modifiers wrap outward so margin is appended last (after background, radius and
  the `style` block); Compose's chain applies outside-in so margin is prepended,
  ahead of the content padding.

  Also fills three gaps in the Swift validation stub — `padding(_:_:)`,
  `cornerRadius`, and `ScrollView`'s axes init — which were narrower than SwiftUI,
  so `paddingX`/`paddingY`, `radius` and `<Scroll axis>` had never been compiled
  by the gate at all despite shipping for months.

- [#3160](https://github.com/pyreon/pyreon/pull/3160) [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `x === undefined ? fb : x` (and the `!==` mirror) rewrites to nil-coalescing
  — `(x ?? fb)` on Swift, `(x ?: fb)` on Kotlin.

  TS narrows the ternary; Swift does not, so the straight emit failed "must be
  unwrapped" on every optional-with-default read. The idiom IS nil-coalescing,
  and one shared pattern definition claims the same ternaries on both backends.
  The rewrite fires only when the surviving branch is STRUCTURALLY the checked
  expression; a provably non-optional check is skipped, while an
  unknown-typed one rewrites — the rewrite is value-preserving either way, and
  the failure modes are asymmetric (a non-optional coalesce is a warning, a
  missing unwrap is an error).

- [`d191e35`](https://github.com/pyreon/pyreon/commit/d191e35e4cca3e11bd38cff2ab39ecd3d2cf2651) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower three shapes that used to warn or fail on native:

  - **Optional render props on SwiftUI.** `footer?: (n: number) => VNodeChild` / `header?: VNodeChild` is stored as an optional closure (`footer?(n)`), and the component gets one initializer per combination of provided optional slots, the omitted ones pinned to `EmptyView` by a constrained extension — so a caller that leaves the slot out compiles. A presence test narrows to the unwrapped closure, and forwarding the slot (`footer={props.footer}`) splits the call on presence. Past three optional slots in one component it still falls back to required, with a warning that says why. Compose already kept them nullable.
  - **Block-bodied render callbacks and reactive-accessor returns.** `(u) => { const n = …; if (!u) return <A/>; return <B n/> }` lowers to view-builder statements on both targets (`let`/`val`, `if` / `if let`, the final view; `return null` renders nothing) instead of an empty view. A block with anything else — an assignment, a loop, a reassigned local — is still named.
  - **A value and a type sharing a name.** `const Pet = s.object(…)` beside `type Pet = {…}` (or a `const` beside an `interface` / string-union alias, or a `defineFeature` binding) emitted `let Pet` beside `struct Pet` and failed with a redeclaration on both targets. The value is now renamed (`PetValue`, references included) and the type keeps its name. A local binding of the same name makes the rename unsafe and is reported instead.

- [#3104](https://github.com/pyreon/pyreon/pull/3104) [`6ff12da`](https://github.com/pyreon/pyreon/commit/6ff12daac8f97c36ddc5c083810718a551a588f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: an `@pyreon/http` endpoint whose `:param` is a RUNTIME value now lowers to iOS and Android through `useQuery`.

  `useQuery<User>(() => getUser.query({ params: { id: props.userId } }))` previously warned and stayed web, because the URL was resolved as a compile-time constant and a signal read has no compile-time value. That made the most ordinary thing an API-backed screen does — fetch the record named by a prop — the one thing that did not cross. It now emits native string interpolation, and the runtime value is carried in the CACHE KEY as well as the URL, so the harness re-fetches when the value changes exactly as the web does.

  The value is percent-encoded at runtime by a new `PyreonURL.encodePathParam` in both runtimes, which mirrors the web's `encodeURIComponent(String(value))` — verified by executing both shipped encoders against the real `encodeURIComponent` over a 60-case corpus (delimiters, whitespace, multi-byte UTF-8, numbers).

  `useFetch` deliberately still bails: it lowers to a one-shot task with nothing to re-run it, so a runtime URL there would fetch once and freeze at that first value while the web kept re-fetching. Its warning now names `useQuery` as the fix rather than describing the limitation.

- [#3391](https://github.com/pyreon/pyreon/pull/3391) [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: four shapes that lowered to invalid Swift/Kotlin with no warning

  All four were found by generating `@pyreon/flow`'s edge geometry and then
  COMPILING the result — which the generator's own "zero warnings" precondition
  had reported as clean. Every new spec runs the real `swiftc` and `kotlinc`
  rather than asserting on the emitted string alone.

  - `a?.b?.filter(…)` dropped its second link on both targets, so a method call
    landed on an optional receiver.
  - `if (nullableObject)` emitted the bare optional as a Swift condition. It now
    binds (`if let x`). Kotlin was already correct.
  - `return 'bottom'` where the return type is an enum emitted a raw string on
    both targets. (The comparison position was fixed separately.)
  - A Swift enum is now declared `Codable`, so a struct holding an enum-typed
    field conforms. The old failure named the struct and pointed nowhere near the
    enum that caused it.

  A fifth shape — a function returning an ANONYMOUS object — now WARNS on Kotlin
  instead of emitting two different data classes and returning the wrong one. The
  remedy is a one-line source fix, so `@pyreon/flow` takes it: the return types of
  `getSmartHandlePositions` and `getFloatingEndpoints` are the newly exported
  `SmartHandlePositions`, `NodeBoxDimensions` and `FloatingEndpoints`.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A static route branch in the emitted router dispatch now resolves through the
  router's own `matchPath`, exactly as the dynamic branches already did, instead
  of comparing the current path against the route pattern.

  It used `path == "/settings"`, so writing any query param — `useUrlState`'s
  `set` rewrites the stack top to `/settings?filter=done` — made every branch miss
  and the screen render nothing. Reproduced on BOTH device gates: the page is
  present before the write and gone after it, on iOS and Android alike, with the
  Android run rendering the router's own `no route for /settings?filter=done`.

  Stripping the query before comparing would fix that shape and leave the class
  open: a comparison still disagrees with `matchPath` on a trailing slash
  (`/settings/`) and on empty segments (`//settings`), both of which are
  documented `matchPath` behaviour locked by the runtime suites on both targets.
  Sharing the one matcher means every normalization rule — including any added
  later — applies to static and dynamic routes alike.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Text size>` and `<Text weight>` now accept the two-literal ternary
  (`size={dense() ? 'sm' : 'lg'}`) that every other styling prop supports; they
  were on the static-only reader and silently dropped it.

  `<Image fit>` and `<Field kind>` warn by name instead of dropping. Both drive a
  structural choice — `fit="none"` selects a different AsyncImage initializer,
  `kind="password"` selects SecureField — so a ternary cannot lower as one
  expression. Symmetric on both targets.

- [#3141](https://github.com/pyreon/pyreon/pull/3141) [`af19db0`](https://github.com/pyreon/pyreon/commit/af19db0cdb402d1b95f7b3c04c44fd465f107b80) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A discriminated union of object shapes lowers to a fat struct.

  `type DrawCmd = { kind: 'rect'; … } | { kind: 'line'; … }` synthesizes ONE
  struct / data class: the union of every branch's fields, required where a
  field appears in all branches with the same type, optional (nil / null
  defaulted) elsewhere. That is the representation that lets a heterogeneous
  command list share one array on Swift and Kotlin — per-variant structs have
  no common supertype and tuples have different arities, which is why each
  variant literal previously fell back to a tuple and the whole list failed to
  compile.

  The emitters needed no changes: optional struct fields already default so a
  subset literal compiles, and the struct-selection subset rung already
  resolves such literals. A field with genuinely different base types across
  branches bails by name rather than merging to `Any`; a field optional in one
  branch and required in another merges optional.

  Measured against `@pyreon/charts`' plot engine, whose `DrawCmd[]` was the
  blocking shape for native chart rendering.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Video controls={false}>` now hides the transport controls on iOS and Android.
  The prop was typed and documented on all three targets and honoured on none:
  neither native runtime took the parameter, and the Kotlin one hardcoded
  `useController = true`.

  Compose needed a parameter passed through to `PlayerView.useController`. AVKit's
  `VideoPlayer` always draws controls with no way to turn them off, so the Swift
  runtime gained an `AVPlayerLayer`-backed representable for the chrome-less case
  — same player, same lifecycle, no chrome.

- [#3058](https://github.com/pyreon/pyreon/pull/3058) [`8ffcd44`](https://github.com/pyreon/pyreon/commit/8ffcd4407b4ec02c33d011e2be7d1a3710a91155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<QueryClientProvider>` lowers instead of emitting code that cannot compile

  `@pyreon/query`'s `useQuery` reads its client from `<QueryClientProvider>` on the
  web — omit it and the hook throws `No QueryClient found`. The native lowering is
  self-contained: `useQuery` becomes a `PyreonQuery` holding its own state, with no
  client anywhere.

  So the shape a web app MUST write had no dispatch entry and fell through to the
  generic path, which emitted a `QueryClientProvider(client:)` view that exists on
  neither target, plus a bare `createQueryClient` identifier reference for the
  client binding. Both silent — zero warnings — and nothing in the suite compiled
  the result. Same class as the `<RouterLink>` gap.

  The provider is now transparent (its children are the whole emit) and the client
  binding emits nothing, so a query-driven screen can be written once for all three
  targets.

- [#3107](https://github.com/pyreon/pyreon/pull/3107) [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `validateSwiftWithStubs` is exported from `@pyreon/native-compiler`. It is the
  Linux-viable TYPE gate — it strips the emit's framework imports, prepends stubs
  mirroring the real SwiftUI / PyreonRuntime surface, and type-checks — and a
  consumer that GENERATES Pyreon source needs it: `validateSwift` is parse-only,
  and `validateSwiftTypecheck` needs a real Apple SDK.

  The scaffolder now uses it. Its two specs were named "compiles to valid
  SwiftUI" / "…Compose" and asserted only that the emit contained some strings —
  a shape check wearing a compile's name. The scaffolded app is the
  highest-stakes source in the repo, so it now goes through swiftc and kotlinc,
  and is asserted to emit no warnings on either target.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One light/dark mode for the whole framework. `useColorMode()` in `@pyreon/core` returns the mode in scope: the nearest `<ColorModeProvider mode>` or `provideColorMode(mode)`, else the page's declared `color-scheme`, else `prefers-color-scheme` (light on the server). `mode` is `'light'`, `'dark'` or `'system'`, or an accessor. `systemColorMode()` is the page-and-OS half alone.

  `<PyreonUI mode>` now provides it, so everything below a PyreonUI follows the UI system's mode with no extra wiring.

  **Breaking, `@pyreon/charts`:** charts read the shared mode, so a chart below a dark `<PyreonUI>` is dark. `<ChartThemeProvider>` no longer takes `mode`: set it with `<PyreonUI mode>` or `<ColorModeProvider mode>`. `systemChartMode()` is now `systemColorMode()` in `@pyreon/core`. The provider hands down a theme per mode, so a mode set below a provider still picks that provider's `light` / `dark` override. `pyreon doctor diagnose` explains both upgrade errors.

  **Native:** a literal `<ColorModeProvider mode>` or `<PyreonUI mode>` is a compile-time scope the charts below inherit, and it re-resolves an outer provider's per-mode overrides. `'system'` keeps the platform scheme. A reactive mode on `<ColorModeProvider>` warns by name; on `<PyreonUI>` it is silent, as it was before. In both cases the charts below follow the platform scheme instead of being pinned to light.

- [#2818](https://github.com/pyreon/pyreon/pull/2818) [`8ab41a7`](https://github.com/pyreon/pyreon/commit/8ab41a79dda725f7ab4b68b3bd65e91893e4864a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `model().views().actions()` — `@pyreon/state-tree` was 1:1-inverted on native

  The source that compiled natively was the source that is wrong on web, and the
  canonical web source did not compile. Two halves, each independently broken.

  **The chain.** The web API is a builder — `model({ state }).views(f).actions(f)
  .create()`. The recognizer matched only the bare `model({ state }).create()`,
  so every model with an action — that is, every model that can change — fell
  through to a verbatim emit:

  ```swift
  private let cart = model((state: __Obj0(count: 0)))
    .actions({ `self` in (__Obj1(increment: "")) }).create()
  ```

  `model` exists on neither target, and the action became a `String` field.
  Zero warnings on either target, so the failure surfaced as `cannot find 'model'
  in scope` / `unresolved reference 'model'` inside generated code, naming
  nothing about what was unsupported. A model with no actions cannot mutate its
  own state, so the one shape that did lower was the shape a real model never has.

  **The read.** A model's state field is a signal, so the web read is
  `cart.total()`. That emitted `…shared.total()` — calling an `Int`. The only
  form that compiled was `cart.total`, which on web renders the accessor function
  rather than its value. The emit already lowered the _write_
  (`cart.total.set(1)` → `total = 1`): it knew the field was a signal when
  written and forgot when read.

  Views now emit as computed properties (Swift `var doubled: Int { total * 2 }`,
  Kotlin `val doubled get() = total * 2`), actions as methods, and member bodies
  address state through the factory's `self` the same way a component body
  addresses its props param. This mirrors `defineStore`, which had already solved
  every hard part — the model recognizer simply stopped at state.

  Two smaller fixes ride along, both consequences of the state seed having been
  stored as a raw literal plus a three-value type tag rather than the `TypeIR` /
  `ExprIR` the store uses: a fractional seed (`{ total: 2.5 }`) emitted
  `var total: Int = 2.5`, and an unsupported builder step now declines by name
  instead of falling through to the verbatim emit.

  Still deferred, and still declining loudly: `.asHook()`,
  `.create(initialOverride)`, the two-step `const M = model(...); M.create()`
  form, `getSnapshot` / `onPatch`, and nested field-models. The emitted model is
  a singleton, so multiple instances of one definition remain out of scope — the
  two-step form is the only way to reach them, and it declines.

  The web arm that measures the semantics the emit mirrors lives in
  `@pyreon/state-tree`'s `native-parity.test.ts`; the native specs compile
  through real `swiftc` and `kotlinc`.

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

- [#3107](https://github.com/pyreon/pyreon/pull/3107) [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Text size>`, `<Text weight>` and `<Field kind>`'s keyboard now lower to native.

  All three are documented props on the CANONICAL primitives that produced no emit
  on either target, with no warning:

  - a heading written `<Text size="lg" weight="bold">` rendered at body size and
    regular weight on native while the web showed it large and bold
  - `<Field kind="number">` raised a full QWERTY keyboard on a phone where the same
    source showed a numeric pad in a browser

  Same source, a visibly different screen, and nothing said so.

  Point sizes mirror the web impl's own scale (`web/Text.tsx`'s `SIZE_PX`) rather
  than a new one — a scale that drifts from the web's is a divergence that looks
  like a design choice. On Swift, size and weight emit as ONE
  `.font(.system(size:weight:))`, because two `.font` modifiers do not compose
  there (the later replaces the earlier); a custom `font` still wins. On Kotlin the
  keyboard type MERGES into the existing `KeyboardOptions` rather than pushing a
  second one, so an `onSubmit` imeAction and a keyboard type no longer displace
  each other.

  `kind="password"` continues to select masking rather than a keyboard — a masked
  field keeps the platform default.

  `<Text color>` and `<Press disabled>` now lower too. Each had a working SIBLING
  in the same file — `<Heading color>` coloured and `<Text color>` did not;
  `<Button disabled>` disabled and `<Press disabled>` did not. The Press one is
  not cosmetic: a disabled Press stayed tappable and FIRED ITS HANDLER on both
  targets.

- [#2943](https://github.com/pyreon/pyreon/pull/2943) [`080752b`](https://github.com/pyreon/pyreon/commit/080752b16be8a67bd0ed51eb25bbe8b3dd134f80) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: `useUrlState` lowers NUMBER and BOOLEAN defaults, not just strings

  `useUrlState('page', 1)` previously warned and stayed web — only a string
  default lowered to the native router's query. Number and boolean defaults now
  lower on both targets, with a codec that mirrors the web's `inferSerializer`
  rather than deferring to each platform's own string→number initializer.

  That distinction is the substance of the change. The web decodes with `+raw`
  (JS `ToNumber`), whose grammar neither `Double(_:)` nor `toDoubleOrNull()`
  matches — `""` is `0` in JS and `nil`/`null` on both targets, `"0b101"` is `5`
  in JS and unparseable on both, `"inf"` is `NaN` in JS but infinity in Swift,
  and `"1.5f"` is `NaN` in JS but `1.5` in Kotlin. Since the inputs that expose
  those cases are exactly the ones this feature exists for — a pasted deep link —
  the emit reproduces the JS grammar itself, identically on both targets.
  Booleans decode by exact `'true'` match, as the web does, so `?open=1` is
  `false` on every platform.

  An integer default lowers to `Int` and a fractional one to `Double`, following
  the same `inferTypeFromInitial` rule every other PMTC lowering uses, so
  `` `Page ${page()}` `` renders "Page 1" rather than "Page 1.0". `set` mirrors
  JS `String(v)`, so a whole `Double` round-trips as `?zoom=1`, not `?zoom=1.0`.

  A file that binds only string parameters emits byte-identically to before —
  each helper is emitted only when a binding of that type exists.

  Still web, and still warned by name: array and object defaults (the web infers
  a comma-join and a `JSON.parse`, neither of which has a native type to decode
  into at this call site), non-literal defaults and keys, and the
  `clearOnDefault` / `debounce` / custom-serializer options.

- [#3107](https://github.com/pyreon/pyreon/pull/3107) [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useUrlState` accepts a module-scope `const` key, and warns when a key cannot be
  resolved instead of dropping the declaration.

  The key is baked into the native emit, so it must be known at build time — but
  the check required an INLINE literal and anything else took a bare `return null`.
  That dropped the whole `const v = useUrlState(KEY, '')` declaration with no
  warning, leaving every later reference pointing at a binding that no longer
  existed, so both targets failed to compile (`unresolved reference 'v'`) with
  nothing naming the cause.

  Sharing the key between the reader and whatever writes the param is the ordinary
  way to write this, so a module-scope `const` (including an exported one, and a
  template with no interpolation) now resolves. `let` deliberately does not — it
  can be reassigned, and baking its initial value would emit a stale key. What
  still cannot be known warns by name and says where to move the key.

  `useStorage`, `useHotkey` and `createI18n`'s `locale` / `fallbackLocale` accept
  one too. All three already warned by name rather than dropping — the right tier —
  but "must be a string LITERAL" was never the actual requirement. Statically
  KNOWABLE is, and a module-scope const is. What still cannot be known keeps
  warning, now saying so in those terms.

  `useFetch`'s url, `createHttp`'s `baseUrl` and `defineStore`'s id take one too.
  That last group is how an app is normally written — an API base named once and
  shared, an endpoint constant reused, a store id keyed off elsewhere — and
  `createHttp({ baseUrl: API_BASE })` previously made every endpoint on that
  client decline, which is `@pyreon/http`'s whole native crossing surface.

- [#2781](https://github.com/pyreon/pyreon/pull/2781) [`69b6ad5`](https://github.com/pyreon/pyreon/commit/69b6ad5b50760aff91ad9917bdbe00f6aee02a35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useQuery` now lowers to native — `@pyreon/query`'s flagship hook emits SwiftUI + Compose (v1).

  PMTC compiles `useQuery<T>(() => ({ queryKey, queryFn, staleTime }))` to the `PyreonQuery` runtime — the useFetch lowering plus the one thing a query library adds over a bare fetch: a **keyed cache with stale-while-revalidate**.

  - **Swift** → `@State private var q = PyreonQuery<T>(queryKey:, staleSeconds:)` + an `isStale`-guarded `.task` on the stable ZStack host (`begin → resolve|reject`). Reactive reads (`q.data`/`q.isPending`/`q.isFetching`/`q.error`) are bare `@Observable` properties.
  - **Kotlin** → `remember { PyreonQuery<T>(queryKey =, staleMillis =) }` + an `isStale`-guarded `LaunchedEffect(Unit)`. Reactive reads append `.value` (Compose `MutableState`).

  The `.task`/`LaunchedEffect` runs the fetch **only when the cache is stale**, so a fresh hit skips the network and serves the hydrated value — and a background refresh flips only `isFetching`, never `isPending`, so already-shown data never blanks. `useQuery` also participates in `<Suspense>`/`<ErrorBoundary>` and the `const { data, isPending } = useQuery(...)` destructure, exactly like `useFetch`.

  A `queryFn` whose inline `fetch(url, { method, headers, body })` carries a verb/headers/body routes through `PyreonHttp` (mirroring `useFetch`) — so POST/authenticated queries work; a bare `fetch(url)` stays the GET path.

  **v1 scope** (conservative, the same literal-only rule as `useFetch`): `queryKey` is an array of string/number literals (colon-joined into the cache key); `queryFn` is an inline `() => fetch('<url-literal>'[, { method, headers, body }])` whose URL + literal request fields are baked; `staleTime` is a number literal (ms). Anything else — a reactive `queryKey` (`['todo', id()]`), a `queryFn` function reference, a non-literal fetch URL, a non-literal method/body — **warns by name and bails**, so `useQuery` still reports as unsupported rather than mis-lowering a shape it cannot honour. Tracked follow-ups: reactive keys, `queryFn` references, mutations, infinite queries, cross-instance invalidation.

  Proven at R2 (emit) + R3 (typecheck): the emitted Swift **and** Kotlin typecheck against the `PyreonQuery` stubs on both real toolchains (`swiftc`/`kotlinc`). The runtime it targets ships in `@pyreon/native-runtime-{swift,kotlin}` (`PyreonQuery` — a separate PR); a device (Simulator/Emulator) proof arrives with an example app that emits `useQuery`.

- [#2858](https://github.com/pyreon/pyreon/pull/2858) [`687d0eb`](https://github.com/pyreon/pyreon/commit/687d0eb483619c77411ea2385ea1dd702ae6ffce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The web-only import warning now explains itself per package

  Importing any web-only `@pyreon/*` package into shared source produced one
  identical sentence for all 29 of them — "render it behind a `<Web>` escape
  hatch". That set spans a linter, a `<head>` manager, a virtualization library
  and an animation engine, and the advice is wrong for most:

  - `@pyreon/lint` is dev-time tooling that never reaches a component.
  - `@pyreon/head` has no device analogue at all.
  - `@pyreon/virtual` has a BETTER native answer — native lists are lazy by
    construction, so `<For>` inside `<Scroll>` beats a WebView.
  - `@pyreon/kinetic`'s preset vocabulary genuinely DOES cross via
    `<Transition name>` (verified: it lowers to `.transition(.opacity)` on
    SwiftUI and `AnimatedVisibility(fadeIn/fadeOut)` on Compose), so the old
    advice steered users away from a working native path.

  The reason now comes from each package's manifest `rationale` — already
  required for web-only by `check-multiplatform-tier`, which generates this
  mapping, so it cannot drift from the docs tier table. The native-equivalent
  option is stated FIRST and the escape hatch second.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3759](https://github.com/pyreon/pyreon/pull/3759) [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useScreenOrientation()` / `useSafeArea()` compiled to `AndroidOrientationProbe(ctx)` / `AndroidSafeAreaProbe(ctx)` (Kotlin) and `UIKitOrientationProbe()` / `UIKitSafeAreaProbe()` (Swift), but no runtime file defined any of the four — they existed only in the validation stubs, so any app using either hook failed to build against the real SDK while every stub gate stayed green. The real probes now ship in `@pyreon/hooks` native (`PyreonSafeAreaAndroid.kt`, `PyreonSafeAreaUIKit.swift`): read-through, dp/points, orientation angle matching `screen.orientation.angle`, and on Android reactive via a `RememberObserver` (config callback + layout listener) so no emit change was needed. The Kotlin stubs now mirror the real constructor type. `emitted-runtime-types-exist` now also checks `Android*`/`UIKit*` probe names; nine other phantom probes it surfaced are pinned in a ratchet list that can only shrink.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a typed single-axis canvas host and lower static option-format calendar heatmap, parallel-coordinate, river, polar, and boxplot charts through their native engines on SwiftUI and Compose, preserving calendar range and visual settings, values, axes, categories, domains, line styles, grouped streams, multiple polar series, and five-number summaries.

- [#3473](https://github.com/pyreon/pyreon/pull/3473) [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `PlotChart` locale formatting to native number and UTC date formatters on Swift and Kotlin.

- [#3677](https://github.com/pyreon/pyreon/pull/3677) [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` is now a member of the compiler's canonical primitive set. It was lowered on both targets but missing from `CANONICAL_PRIMITIVES`, so an `<Audio>` the emitter could not read (a non-literal `src`) fell through to generic emit with no warning, while the same `<Video>` warned. A new test checks that the set matches `@pyreon/primitives`' exports, and the per-primitive typecheck suite now compiles `<Audio>` and `<Video>` too (it had pinned the count at 15).

  Docs: the primitive count, which had drifted to 15, 16 and 18 in different places while the package exports 17, is corrected everywhere and now checked by `check-doc-claims`. The primitives manifest fixes `<Scroll>`'s prop name (`axis`, not `direction`) and the `<Link>`, `<Layer>` and `<Modal>` descriptions, and notes that `justify`/`wrap` and `<Link external>` are ignored on iOS and Android. The `prefer-canonical-primitive` lint message no longer quotes a count.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Render horizontal and vertical option mark areas with labels and colours through the shared web, SwiftUI, and Compose draw-list engine.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The area brush (ECharts' `brush` model) works on web and native.

  - `PlotChart` takes `brushType` (rect, polygon, lineX, lineY), `brushMode`, `outOfBrushOpacity`, `brushSeriesIndex` and `onBrushSelected`. Datums outside the brush fade, and the callback reports the brushed data indices per series.
  - `toolbox.brush` adds the rect / polygon / lineX / lineY / keep / clear tools.
  - iOS and Android lower all of it onto the chart host. The selection geometry is one shared engine module.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis `offset` maps on web and native: the x axis and both y axes move off the plot edge by their offset, with their labels, and the gutter grows by the same amount so nothing clips. Native spec literals now accept numbers.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis `position` maps on web and native: `xAxis.position: 'top'` draws the x axis above the plot, a lone `yAxis.position: 'right'` draws the value axis on the right, and two y axes whose first is placed right swap sides with `yAxisIndex` following. Two y axes placed on the same side warn by name.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `date(pattern)` formats epoch milliseconds for a time axis, a tooltip or a table: `<Axis x time format={date('MMM YYYY')} />`. It formats in UTC, so labels never shift with the reader's timezone, and prints the same on the web, iOS and Android. Tokens: `YYYY` `YY` `MMMM` `MMM` `MM` `M` `DD` `D` `HH` `H` `mm` `ss`; `[text]` is printed as written. `formatDate(ms, pattern)` is the one-shot form.

  Numbers now print the same on iOS and Android as on the web:

  - A template literal or a `<Text>` child holding a whole-valued `Double` printed `7.0` on both native targets where the web prints `7`. The generated chart engine goes through the same path: on iOS, axis ticks read `20.0` and percentage labels `42.0%`; on both targets, calendar year labels read `2024.0`. Such values now go through a JavaScript-faithful `pyreonNumberString`.
  - A numeric `x` field used as categories (`<Chart x="year">`) did not compile on iOS. Such values are now converted to strings.
  - An integer literal outside the 32-bit range, such as an epoch-millisecond timestamp in fixture data, typed its field `Int` and failed to compile on Android. It is now a `Double`, like every other JavaScript number that cannot fit.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Decals follow ECharts' model on web and native. A decal tiles its `symbol` (rect, circle, triangle, diamond, pin or arrow) on the `dashArrayX`/`dashArrayY` pitch, scaled by `symbolSize` and turned by `rotation`. Previously every decal collapsed to diagonal, cross or dots. `aria.decal.show` gives each series without a decal a distinct default texture. Pattern geometry now lives in one engine function (`patternMarks`) that the web canvas, SVG, SwiftUI and Compose painters all draw, so a texture cannot differ by target. `ChartPattern` gains `angle`, `symbol` and `spacingY`, and a `symbols` kind.

- [#3436](https://github.com/pyreon/pyreon/pull/3436) [`fbb41d9`](https://github.com/pyreon/pyreon/commit/fbb41d9c02351d6986cc579034a3290d2b37cc2e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Decimation crosses to iOS and Android, and LTTB stops duplicating its last point

  **The bug, found by writing the differential.** LTTB's buckets were indexed one
  place to the right of the canonical formulation, with two consequences. The
  first interior bucket was never considered at all, so a spike near the start of
  a series could not be selected however prominent it was. And the last bucket
  spanned the empty range `[n-1, n-1)` — no candidates, so `best` kept its initial
  value of `n - 1` and the pinned final row was emitted TWICE. Measured across
  3,781 (size, threshold) pairs, **3,608 ended in a duplicate**, so `maxPoints={N}`
  drew `N - 1` distinct rows. The same shift made the third triangle vertex the
  centroid of the bucket being selected FROM rather than the next one, which is
  not the LTTB criterion — the comment beside it said "next bucket" while the
  indices said otherwise. All three are fixed, so the selection changes.

  **The arithmetic now crosses.** `decimate-values.ts` joins the generated chart
  engine, the same split `indicator-values.ts` made out of `indicators.ts` — the
  `Pt[]` wrapper cannot lower, and one non-crossing signature takes the whole file
  web-only. Bucket edges are advanced by integer accumulation rather than
  `Math.floor(i * every)`, because a Double cannot bound a native loop or
  subscript an array, and there is no integer division to fall back on (the
  emitters wrap both operands of `/` in `Double`). As a side effect the edges are
  now exact: the float form could floor one row early where `span / count` is
  unrepresentable, in 0.066% of edge computations.

  **The native navigator thins its strip.** It passed every row to
  `renderNavigator` on every frame; it now buckets to one min/max pair per 2px
  column, exactly as the web host has since the host-parity pass. A 36px overview
  never needed 100k points, least of all on a phone.

  `lttbIndices` is exported from `@pyreon/charts/plot` alongside `lttb`, which
  keeps its `Pt[]` signature and its real-x semantics — collapsing the two would
  silently change what "largest triangle" means for unevenly spaced data.

  Because the arithmetic now crosses, the compiler stops claiming otherwise:
  `lttbIndices` and `minMaxBuckets` are exempt from the `@pyreon/charts/plot`
  web-only warning (beside `binValues`, same reason), and the `maxPoints` decline
  names the pre-decimation remedy instead of just saying "not lowered". `lttb`
  keeps warning — it takes `Pt[]`, which is why the arithmetic was split out of it.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart handle's `dispatch` (ECharts' `dispatchAction`) is now one pure reducer, `applyChartAction`, and it runs on web, iOS and Android.

  - New actions: `takeGlobalCursor` (arm the area brush) and `brush` (set or clear its areas).
  - A dispatched `brush` fires `onBrushSelected`, as a drag does.
  - On native, `createChartHandle()` lowers to a `PyreonChartHandle`. A bound `PlotChart` reads and writes its fields, and `handle.dispatch({ ... })` with an inline action object lowers too.
  - Fixed: a `PlotChart` with `selectedMode` under a zoom window no longer fails to compile on native.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A third and later y axis (`yAxis[2]`, `yAxis[3]`, …) is now drawn on web and native, on its `position` side at its `offset`, with its own domain, tick labels and title. A series with `yAxisIndex: 2` or higher scales on it. A `yAxisIndex` that names no declared axis warns by name.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every series on a `geo` now draws. Previously only the first series rendered and the rest were silently dropped. `scatter`, `effectScatter` and `lines` combine. A `heatmap` on the geo draws soft radial blobs coloured by the visual map, a `pie` with `center: [lon, lat]` draws at that point, and a `map` series with `geoIndex` colours the geo's regions. `<MapChart>` gains `heat`, `heatRadius`, `heatStops` and `pies` on web and native. Anything else on a geo (a series off it, a pie without a centre, an unsupported type, a trail on geo lines) warns by name. `withAlpha` now applies alpha to `rgb(...)` colours; it used to return them fully opaque.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Geo lines animate an `effect` trail on web and native. `<MapChart trail>` (`period`, `trailLength`, `color`, `symbolSize`) runs it along `paths` on the same frame clock as cartesian lines: the web canvas host's clock, or `PyreonChartClock` on native. Under reduced motion the trail holds still.

- [#3359](https://github.com/pyreon/pyreon/pull/3359) [`6f79b9d`](https://github.com/pyreon/pyreon/commit/6f79b9d8ed021ec4f069009b95e26cb1a647d922) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot`: every family host gets the interaction stack `<PlotChart>` had alone, and the hosts stop re-laying out on every pointer move.

  - **Pointer events everywhere**: a finger drags, pans, brushes and pinch-zooms (`dataZoom`) as a mouse does; a tap shows the tooltip. `<PlotChart>` captures the pointer for a drag and sets `touch-action: none` only when it owns a gesture.
  - **Keyboard on every host** (`keyboard`, default on): the canvas is focusable, Arrow / Home / End walk the items the accessible table lists, each is announced in a polite live region and ringed where the family can place a ring, Enter / Space select through `onSelect` / `onSelectIndex`, Escape clears. The canvas is `aria-describedby` its table; the table stops at 1,000 rows and says so.
  - **Update animation on every host**: a same-shape data change tweens at the draw-list level (`tweenCmds`), so a treemap cell glides and a slice sweeps; a shape change snaps. `updateAnimation` / `updateDuration` on every host.
  - **Legend placement** (`legendPosition`: `top` / `bottom` / `left` / `right`) on every host and on `<Legend position>`.
  - **`yDomain`** on `<PlotChart>`; `<Axis y domain>` now pins the left domain (it was silently ignored — only `y2` read it).
  - **`dash`** on `line` marks.
  - **A missing measurement is a gap, not a zero**: `null` / `undefined` / `NaN` / an Infinity from an accessor skips the bar, breaks the line, draws no dot, stays out of the domain, and leaves the tooltip row and table cell empty (it used to plot as `0`). Write `d.v ?? 0` where zero is the truth.
  - **Toolbox on every host**: `toolbox={{ saveAsImage: true }}` saves the canvas as a PNG; `<PlotChart>` accepts `'svg' | 'png'` and `onSaveImage(data, format)`.
  - `GaugeChart` is built on the shared host (theme, title, description, table, keyboard). `CalendarChart` and `MapChart` gain `onSelectIndex`. `canvasHost` and its types are exported as the extension point for a family of your own; `RadarHitIndex`, `PointMarker`, the `*In` render/hit variants and the tween primitives are exported too.
  - `<Plot>` forwards the whole `<PlotChart>` surface (the events/actions model, `toolbox`, `seriesLabels`, `onSelectIndex`).
  - **Performance**: one `layoutChart` per frame (paint, crosshair, brush, focus ring and every hit test share it — a pointer move cost four to six); the family hosts hit-test the last draw's layout (a force-directed graph re-simulated on every mousemove); the navigator resolves its series once per data change and thins it to the strip's width; the accessible input is memoized; a decimated selection looks its row up in a map; `graphIndexOf` / `sankeyIndexOf` return at the first match; the canvas text measurer is memoized; animation frames are cancelled on unmount.
  - Native: the new props (`legendPosition`, `keyboard`, `updateAnimation`, `updateDuration`, `toolbox`, `onSaveImage`, `accessibleTable`, `yDomain`, `link`, `seriesLabels`) warn by name on iOS/Android instead of being dropped silently; the generated engine gains `renderChartIn` / `barsForIn` / `stackedHitIn` / `plotHitBarsIn` / `plotHitIndexIn` and the gap-safe bar layouts.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Image patterns and `path://` / `image://` decal symbols draw on web and native. An ECharts `color: { image, repeat }` fill (a URL, a data URI, an `<img>` or a `<canvas>`) tiles at its natural size with `repeat`, `repeat-x`, `repeat-y` or `no-repeat`; an `image://` decal tiles the image on the decal pitch; a `path://` decal draws its SVG path (`M L H V C Q Z`), fitted to the symbol size. The web canvas, SwiftUI and Compose load each image once and repaint when it arrives. A line stroke image is named, since only fills take patterns.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Chart by="id">` (and `<PlotChart by={(d) => d.id}>`) gives rows an identity for update animation, like `<For by>`. A data change then tweens each row from its own previous value, and a new row grows in from the baseline (bars, areas) or appears in place (lines, points). A row-count change with `by` now tweens instead of snapping. Without `by`, rows are matched by position, so a sliding window used to animate every bar toward its neighbour's value.

  On iOS and Android, `by` warns by name: native update animation still matches rows by position.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ECharts `lines` series are now an engine feature, and their animated `effect` trail works. The head travels each line once per `period`, trailing `trailLength` of it in `effect.color`, driven by a frame clock in the web canvas host and in new `PyreonChartClock` native views. Under reduced motion the clock holds at 0 and the chart is still.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Maps roam on web and native. `<MapChart roam>` pans on drag and zooms on the wheel or pinch, about the pointer, within `scaleLimit`. `roam: 'scale'` only zooms and `roam: 'move'` only pans. The view is part of the engine's `GeoOptions` (`zoom`, `panX`, `panY`), so regions, overlays and hit tests follow it. On native the gestures run the same `geoRoamPan` / `geoRoamZoom`.

- [#3216](https://github.com/pyreon/pyreon/pull/3216) [`e669817`](https://github.com/pyreon/pyreon/commit/e6698175ffe21651057be52086b2706177e854d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The candlestick and heatmap geometry join the generated native chart engine (`PyreonChartEngine.swift` / `.kt`): `ohlcExtent`, `renderCandles`, `buildHeatGrid`, `colorRamp`, `HEAT_RAMP` and `renderHeat` now lower with zero transform warnings and compile on both toolchains. Two engine-side idioms made it possible with no behavior change on web: `renderCandles` takes an OPTIONAL options object (an empty-object-literal default has no native lowering) and `buildHeatGrid` keys its aggregation map by an INDEX into the cells array (a Map with a struct value has no native lowering).

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: the README gains a "Native geometry" section stating that every `@pyreon/charts/plot` family is generated into `PyreonChartEngine.swift` / `.kt`, which API shapes exist because of the crossing (index hits, `{ min, max }` domains, ISO/day dates, `rampColor`, `calendarValues`, `parallelRows`, the seeded LCG), and what stays web-only (hosts, gestures, sonification, the tween); the manifest's multiplatform rationale says the same, and the derived web-only rationale in `@pyreon/compiler`'s native audit and `@pyreon/native-compiler`'s web-only warning carries the same text.

- [#3473](https://github.com/pyreon/pyreon/pull/3473) [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `PlotChart` `maxPoints` to Swift and Kotlin while preserving global accessor, selection, and tap indices.

- [#3473](https://github.com/pyreon/pyreon/pull/3473) [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `PlotChart` `seriesLabels` into VoiceOver and TalkBack chart descriptions.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PlotChart`'s zoom gains `initialZoom` (the opening window) and `zoomLimits` (`zoomLock`, `minSpan`, `maxSpan`) on web and native, with the limits applied to every gesture by a new engine function.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Presentation states — ECharts `emphasis`/`select`/`blur` — go further, on web and native.

  - A state's own stroke width (`lineStyle.width`) and area fill opacity (`areaStyle.opacity`) apply while that state is active.
  - `emphasis.scale` grows the highlighted point's radius (`true` reads as ECharts' own 1.1); `emphasis.disabled` stops a series from ever highlighting.
  - `emphasis.label` / `select.label` print the datum's label only in that state.
  - `selectedMode: 'series'` pins a whole series with one tap, on `PlotChart`, on web, iOS and Android — the bar/stacked/grouped outline and the line/area/point fill both honour it.
  - `emphasis.blurScope`'s three real values are accepted; an unknown one, `select.disabled`, `select.lineStyle`/`areaStyle`, `blur.label` and a state label's own styling are still named — a pinned datum has no line to stroke, and a blurred one keeps its own label.

  Found on the way:
  - `PlotChart` with `selectedMode` under a zoom window referenced rows a decimated chart never declares on native — fixed for the width-computed selection expressions too.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis tick density now follows the chart's size: about one value tick per 40px of plot height (per 80px of width for a horizontal chart's value axis and for a numeric x axis), between 2 and 10. A phone-width chart no longer crowds six labels into 120px, and a tall dashboard chart is no longer left with five. The value domain is rounded to the same step, so the top of the axis is always a labelled tick. Charts whose size differs from the old five-tick sweet spot will show a different number of ticks.

  `<Axis y ticks={n} />` and `<Axis x ticks={n} />` pin the target (`yTicks` / `xTicks` on the spec). Both lower to iOS and Android.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A second x axis whose `data` has the same number of categories as the first is drawn on web and native, as a second set of labels (and its `name` as a title) on the opposite edge. Series may name it with `xAxisIndex: 1`. Any other second x axis warns by name.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart toolbox (ECharts' `toolbox` model) works on web and native.

  - `PlotChart toolbox` gains `magicType` stack / tiled, a box-select `dataZoom` with a back button, and a data view of the chart's table.
  - On iOS and Android, every tool lowers onto the chart host. `saveAsImage` opens the share sheet, or hands `onSaveImage` a PNG data URL, on the plot host and on the family charts (pie, heatmap, sankey, …).
  - A custom `myTool`, whose `onclick` is a function, and a y-axis box zoom are named in a warning, not silently dropped.

  Also fixed:
  - Two charts on one native screen with zoom state no longer declare the same SwiftUI state twice.
  - `describeChart` no longer indexes past an empty category list, which crashed Android on a chart without categories.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PlotChart` takes `universalTransition`: a series or row-count change runs a command-level morph (the same `cmd-tween.ts` machinery the canvas host uses), so a shape change tweens instead of snapping. Native's runtime canvas is shape-agnostic and already emitted the flag.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A second value (or time) x axis maps on web and native: a series with `xAxisIndex: 1` is placed at its own x positions over that axis's domain, whose ticks and title sit on the opposite edge, and the accessible data table prints those positions.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The visualMap is interactive on web and native. A `calculable` continuous strip has two handles that drag the in-range interval, and a piecewise strip's swatches toggle their pieces. Values outside the selection take `inactiveColor` (`#ccc` by default). `range` and `selected` set the initial selection. The heatmap, calendar and map hosts draw the strip and own the gesture: `<HeatmapChart visualMap>`, `<CalendarChart visualMap>`, `<MapChart visualMap>` with `onVisualMapChange`, each built with the `visualMap({ domain })` builder. Native builds the strip at compile time and keeps the selection in host state. The strip geometry, hit tests and colouring rule are one engine module shared by every target.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `xAxis.inverse: true` runs the x axis right to left, on web and native. Category charts reverse every per-datum channel together, and hits still report the original datum index. A continuous x axis inverts through its domain.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `yAxis.inverse: true` draws the value axis upside down, on web and native. The engine's `Domain` gained an `inverse` flag honoured by the linear scale, so marks, ticks and hit-testing all invert together. Stacked bars and filled areas now build their geometry through the scale, so they invert too.

- [#3124](https://github.com/pyreon/pyreon/pull/3124) [`59123f2`](https://github.com/pyreon/pyreon/commit/59123f278a88563c81ce781282d650bfe311879f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The iOS `useColorScheme` device assertion now runs BOTH appearances as two CI
  legs, with the runner pinning `xcrun simctl ui <sim> appearance` instead of
  inheriting whatever the image left behind.

  It previously asserted only "Theme: light" under the ambient appearance, so a
  `colorScheme` that was a baked constant satisfied it exactly as a live
  `@Environment(\.colorScheme)` read does — the differentiating half was a manual
  local step, which is to say it was not in the gate at all. It also failed on any
  simulator left in dark mode, with a message accusing the emit of not reading the
  environment.

  No compiler behaviour changes; this makes an existing R4 claim actually
  load-bearing.

- [#3068](https://github.com/pyreon/pyreon/pull/3068) [`fee8cf9`](https://github.com/pyreon/pyreon/commit/fee8cf96d1f28457a8cad768d304b151f42f9dd0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin `PyreonSizedMap` stub was missing, so a SizedMap emit did not compile

  The Swift stub gained it earlier and the Kotlin one never did, so a snippet using
  `SizedMap` compiled on one target and not the other. Found by teaching the
  multiplatform coverage gate to compile the Kotlin emit, not just the Swift one.

- [#3002](https://github.com/pyreon/pyreon/pull/3002) [`da12179`](https://github.com/pyreon/pyreon/commit/da12179167ebedb7058462e5261a4efc6b2d2435) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native-coverage gate now proves a package's emit COMPILES

  It judged a package by transform WARNINGS and never compiled anything, so a
  warning-free uncompilable emit read as "crosses". Compiling every registry
  snippet on real toolchains found 9 Swift and 5 Kotlin failures — all invisible.

  Two checks close that:

  - **A verbatim-symbol detector, no toolchain required**, so it runs on every
    `validate-fast`. If a symbol the snippet imported reappears in the emit as a
    free call, the frontend declined silently and the emitted code names a
    function that exists on neither target. Symbols the package's own native
    co-source declares are exempt (`PyreonCrdtDoc` is deliberately the same name
    in TS, Swift and Kotlin), checked against the shipped source rather than a
    name convention.

  - **An opt-in compile pass** (`PYREON_COVERAGE_COMPILE=1`), wired into the macOS
    CI job that already owns the toolchain. Too slow for `validate-fast`, free
    where swiftc already lives.

  Six registry snippets were wrong and are corrected. None of the packages was
  broken: `createMachine` / `createI18n` / `syncedSignal` lower only inside a
  component body and were declared at module scope; `model('user', {…})` and
  `syncedSignal({key, initial})` are phantom APIs that would fail on the web too;
  `rocketstyle(Element)` and `attrs(Element)(…)` skip the curry and the options
  object their runtimes take.

  Also extends the Swift stubs with `background` and `PyreonSizedMap` — both
  NARROWER than the shipped runtime, which manufactures false failures exactly as
  a wider stub hides real ones.

  Every crossing package's emit now compiles, and the known-uncompilable ratchet
  is empty.

- [#3753](https://github.com/pyreon/pyreon/pull/3753) [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh to latest. `@pyreon/dnd` moves to `@atlaskit/pragmatic-drag-and-drop` 4 and `-hitbox` 3 (the auto-scroll adapter already required core 4, so v3 core would have been installed twice). Runtime deps of the other packages move to their latest in-major releases (`oxc-parser` 0.152, `magic-string`, `@tanstack/query-*` 5.104, CodeMirror, tiptap, `yjs`, `sharp`, `vite`, …).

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

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two bugs the device gates found, both invisible to every other check

  **`LocalPyreonRouter.current` is nullable.** The `useUrlState` lowering passed it
  into a synthesized `PyreonUrlState(router: PyreonRouter, …)`, so a real
  `gradle assembleDebug` failed with
  `actual type is 'PyreonRouter?', but 'PyreonRouter' was expected`. The Kotlin
  stub typed the CompositionLocal non-null and hid it. The synthesized classes now
  take `PyreonRouter?` and safe-call it, exactly as router-kotlin's own hooks do
  (`router?.push(path)`), and the stub is nullable so the same mistake fails
  locally.

  **`PyreonToast.swift` used a bare `Task`.** That file is compiled INTO the app
  target, so an app with its own `Task` model shadows Swift's concurrency type and
  the bare name resolves to the user's struct — `argument type '_' does not
  conform to expected type 'any Decoder'`. A tasks app is exactly the app that has
  one. Now `_Concurrency.Task`, which is what the emitter already writes for this
  reason; the shipped runtime did not, and nothing compiled it until it was put in
  a gated app.

- [#3155](https://github.com/pyreon/pyreon/pull/3155) [`26e1837`](https://github.com/pyreon/pyreon/commit/26e1837c562b35887a5b3866fc0251f086f32063) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct four documentation claims that contradicted the shipped code

  - **`dehydrateStores`'s `@example` taught an XSS.** It showed a bare `JSON.stringify` interpolated into an inline `<script>`, and store state is by definition user data. Framework code is clean — every embed site routes through a script-safe serializer — but this example propagates into `llms.txt` and the MCP api reference, so an assistant reproduces it. A doc is a call site. It now shows the escaping (the `<` class plus U+2028/U+2029) and says why.
  - **`canonical-primitives.ts` — the file the codebase treats as the single source of truth on the question — said 6 of 16 primitives were wired and named the rest as falling through to generic emit.** All 16 are wired: 15 have a dedicated per-target emit function and `Inline` deliberately shares `Stack`'s with a row default. It also listed nine names as ten and labelled a five-item group as four.
  - **`@pyreon/state-tree`'s README said live model instances "self-register".** `registerInstance` has no caller outside its own tests, so `getActiveModels()` returns `[]` forever and the snippet as written could never work. Registration is explicit by design — only the caller can name an instance — which is what the function's own docstring already said. The README now matches, and notes that the registry holds `WeakRef`s so registering never keeps an instance alive.
  - **The multiplatform matrix scored crash reporting `0.0 / "ABSENT — no vocabulary at all. No useCrashReporter"`** while `useCrashReporter()` shipped, was exported from `@pyreon/hooks`, and was wired in both emitters. The row is 0.2 now with an honest account: capture, persistence, and next-launch rehydration exist on all three platforms and the emit auto-starts them, but there is no device test on either target, symbolication is absent, and signal/NDK crashes are out of v1 scope. The matrix gate only checks that the headline equals the column sum, so it is structurally unable to catch a row that misdescribes itself.

- [#2986](https://github.com/pyreon/pyreon/pull/2986) [`5ff6d4a`](https://github.com/pyreon/pyreon/commit/5ff6d4a1ea651d28b262a0b1250faaee71027c3c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/feature` declares the native frontend it already had

  `defineFeature({ name, schema })` with the literal field-type map has been
  lowering to a Codable struct plus a module-scope const (`name`,
  `initialValues`) on both targets — but the manifest still said the package had
  NO native emit, so the compiler's derived web-only set kept warning about it and
  the coverage registry counted it as an open gap.

  The declaration half now says what it does, and the runtime half (the generated
  CRUD hooks, the fetcher, validator/form integration) is scoped honestly as the
  part that stays web. A runtime schema (Zod / Valibot / ArkType) is still not
  introspected and warns by name.

  Native app-runtime coverage: 34/37 → 35/37.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add native parity inventory gates for every public Flow runtime export and supporting-component prop so new helpers, constants, components, and chrome capabilities cannot silently bypass native handling or an explicit web-only boundary.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower the public Flow node-anchoring helpers to the native SwiftUI and Compose runtimes.

  `getFloatingEndpoints`, `getSmartHandlePositions`, and `resolveHandleAnchor` now preserve web-compatible dimensions, configured-handle precedence, perimeter intersections, tangent sides, and result field names in shared-source native builds.

  Static `<Handle>` declarations inside literal `nodeTypes` renderers now become real interactive SwiftUI and Compose connection handles, including side offsets. Explicit per-node handle arrays continue to win for their endpoint type.

  Static `<NodeResizer>` declarations now render native corner and optional edge drag handles. Resize gestures preserve the opposite edge, respect minimum dimensions and viewport zoom, and update node position and size in one undo checkpoint.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close native Flow host and chrome parity gaps. `colorMode` now reaches SwiftUI and Compose, reactive Background/Controls/MiniMap props no longer silently fall back to defaults, standalone `<Controls instance={flow}>` lowers with functional lock state and child content, and the exported `FlowProps` type cannot drift from the component's canonical props.

- [#3303](https://github.com/pyreon/pyreon/pull/3303) [`faeb942`](https://github.com/pyreon/pyreon/commit/faeb942b9d87b67d0510faf894974cd123b1ce35) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createFlow`'s config takes 17 keys. The native reader took two — `nodes` and `edges` — and the other fifteen lowered to nothing, silently. So `createFlow({ nodes, edges, minZoom: 0.5, maxZoom: 2 })` clamped zoom to 2x on web and 4x on iOS/Android from the same source line: code that compiles, runs, and is simply wrong on one target, with no diagnostic anywhere. The IR's own doc comment acknowledged the gap; nothing surfaced it to the person writing the app.

  `minZoom`/`maxZoom` now thread through when written as numeric literals. Both native constructors already accepted them, so the runtime was never the blocker — only the reader was. Kotlin renders them as Double literals, because `maxZoom: 2` emitting `maxZoom = 2` is an "argument type mismatch: actual type is 'Int', but 'Double' was expected", while Swift takes the identical source without complaint — the per-target asymmetry that hides this class until a real Kotlin compile.

  Every other key now WARNS by name (`fitView`, `snapToGrid`, `defaultEdgeType`, …), including a `minZoom`/`maxZoom` written as a non-literal, rather than being dropped in silence. Guessing a native equivalent for `snapToGrid` would be worse than saying it does not cross.

- [#3572](https://github.com/pyreon/pyreon/pull/3572) [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native flow nodes and Controls now look like the web ones. A node without a custom `type` rendered on iOS and Android as a bare text label, and Controls used the platform's filled buttons. Five palette colours were declared but never painted: node background, node text, node border, node selected and control colour.

  Both native runtimes add `PyreonFlowDefaultNode`, which matches the web's default node: palette colours, a 2px border that uses the selected colour while selected, 6px corners, 8×16 padding, 13px text and an 80px minimum width. The compiler emits it for untyped nodes. Native Controls now use the web's bordered panel box with 28px transparent buttons drawn in the control colour. A new test keeps the native palettes equal to the web's `--pyreon-flow-*` values.

- [#3590](https://github.com/pyreon/pyreon/pull/3590) [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A custom Flow node typed with an inline data shape, `NodeComponentProps<{ label: string }>`, now compiles on iOS and Android. It previously produced zero warnings and failed to compile on both: Swift typed `data()` as `String`, and Kotlin synthesized a class unrelated to the struct the flow's node literal used. One struct is now declared per distinct inline shape (nested objects included) and shared by the renderer and the flow. `<NodeResizer nodeId>` naming a node other than the one it is rendered in now warns, instead of silently resizing the host node natively.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An inline `<svg>` inside a native Flow node, edge or connection-line renderer now draws natively on iOS and Android instead of being dropped with a pointer to `<FlowWebView>`. Every SVG shape (`path`, `rect` including rounded corners, `circle`, `ellipse`, `line`, `polyline`, `polygon`, and shapes inside `<g>`) becomes path data drawn in one canvas, sized from `width` / `height` (or the `viewBox` aspect) and scaled by the `viewBox` with the default `xMidYMid meet` or `preserveAspectRatio="none"`. `fill`, `stroke` and `stroke-width` inherit from the `<svg>` and `<g>` as they do in SVG. A dynamic attribute (`cx={…}`) is interpolated into the path at runtime. What does not lower (`<text>`, gradients, `transform`, dynamic children) is named in a warning.

  Plain `<div>`, `<p>` and `<span>` in a Flow renderer now lower in the two cases where the native layout provably matches the browser's: text-only content becomes a text run, and a `<div>` of block children (or a single child) becomes a flush-left, gap-free stack. A `class`, a `style`, an event handler or inline-flow children keep the existing warning. Outside a Flow renderer, both `<svg>` and DOM elements keep their warning.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Require every natively lowered Flow operation to remain exercised by both executable native behavior fixtures or by the explicit compiler-rewrite matrix.

- [#3486](https://github.com/pyreon/pyreon/pull/3486) [`1e03f8b`](https://github.com/pyreon/pyreon/commit/1e03f8bb4428acd88166d7d4dd0cc429048c211e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Preserve Flow node and edge interaction metadata when `createFlow` crosses to Swift and Kotlin.

  Native `PyreonFlowNode` now carries per-node draggable, selectable, connectable, focusable, accessibility, visibility, deletion, and group-parent fields. `PyreonFlowEdge` now carries source/target handles plus focusable, accessibility, visibility, deletion, reconnection, and interaction-width fields. Declaration-time seeds and `addNode`/`addEdge` literals emit those fields on both targets instead of silently discarding them; unsupported fields remain named warnings.

  The native state also gains bulk node/edge removal and selection, plain state reads, multi-node movement, coordinate conversion, viewport visibility, group-child/absolute-position queries, and node focusing. Shared-source calls lower with the Swift labels, named position types, and Kotlin numeric widening each platform requires.

  Edge waypoints now survive declaration and `addEdge` lowering, and native state supports waypoint insertion, update, removal, and edge reconnection with web-compatible index behavior.

  Partial viewport updates and center-on-coordinate operations now lower to equivalent native state operations.

  Literal bulk node and edge additions/replacements now lower to native model arrays, retaining duplicate filtering, edge normalization, selection pruning, and removal of edges disconnected by node replacement.

  Node extents now constrain native position updates and shared-source extent setup, clearing, and explicit clamping lower on both targets.

  Literal `snapToGrid`, `snapGrid`, and `nodeExtent` configuration now initializes both native engines, including JavaScript-compatible rounding at negative half-grid positions.

  Native edge rendering can now derive straight, bezier, and waypoint segment lists and label anchors directly from endpoint coordinates instead of requiring precomputed bridge payloads.

  Native edge routing also covers every horizontal/vertical smooth-step orientation and zero-radius step paths.

  Native geometry now resolves node-side handle midpoints, perimeter intersections, and floating endpoints with the same coordinates and tangent sides as web.

  Configured and measured handles now resolve by ID with the web precedence rules, exact measured centers, effective node dimensions, and first-handle fallback.

  Literal source/target handle declarations now survive `createFlow` seeds and `addNode`/bulk-node lowering on Swift and Kotlin.

  A complete native edge-path dispatcher now combines handle/floating endpoint resolution with waypoint and built-in route selection, matching authoritative web geometry fixtures.

  SwiftUI and Compose now ship complete native Flow hosts that measure their container, render state-derived nodes and edges under one viewport, and support selection, node dragging, canvas pan/zoom, visibility, and accessibility labels. Real iOS and Android example targets compile the hosts, while the graph-to-stroke rules have executable Swift and Kotlin coverage.

  Shared-source `<Flow instance={flow} />` now lowers directly to those SwiftUI and Compose hosts with a default node renderer. Unsupported custom renderer maps and optional web chrome remain explicit diagnostics rather than unresolved native symbols or silent drops.

  Nested `<Background>` now lowers to native viewport-aware dots, lines, or cross patterns with matching gap, size, and color configuration.

  Nested `<Controls>` now lowers to functional native zoom-in, zoom-out, fit-view, zoom-percentage, placement, and canvas-lock controls; locking disables pan, zoom, and node dragging on both targets.

  Native MiniMap geometry now derives graph bounds, absolute child-node rectangles, scale, and the live viewport indicator identically on Swift and Kotlin, with executable coverage for hidden-node filtering.

  Nested `<MiniMap>` now lowers to native node and viewport rendering with configurable size/colors, click-to-center, drag-to-pan, and pinch zoom behavior.

  Literal `connectionRules` and `isValidConnection` callbacks now lower into both native state engines, preserving callback-first veto behavior and source-type-to-target-type validation.

  Native connection commits now validate before mutation, preserve source/target handle IDs, generate stable unique IDs when needed, and reject duplicate explicit IDs; shared `isValidConnection({...})` calls lower to nominal native connection values.

  Swift compiler validation now uses a disposable module cache, keeping hermetic and sandboxed runs independent of a writable user-level Clang cache.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<path d="…">` in a native Flow custom edge or connection line now renders natively for any path data. Before, only path-helper results and the connection line's `path()` accessor lowered, and a path string such as a template literal or a constant was dropped. The Swift and Kotlin runtimes now parse SVG path data themselves, covering every command (M L H V C S Q T A Z, absolute and relative) with arcs converted to cubic curves.

  The paint now follows the browser's rules for an SVG path: fill defaults to black, stroke to none and stroke width to 1, and a `style` declaration beats the matching attribute. Previously the native default was a grey stroke with no fill, and `style` was read by taking its first hex colour.

- [#3590](https://github.com/pyreon/pyreon/pull/3590) [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native flow view fixes found while device-testing the React Flow parity work.

  - A raised node (selected, dragged, or with a `zIndex`) no longer covers the connection handles and resize handles on iOS and Android. They now take their own node's stacking, as on the web, where they are the node's children.
  - The auto-pan loop on iOS now runs only while the pointer is in the edge band, not for the whole drag. Android had the same fix.
  - Native edge labels (the built-in label and `<EdgeText>`) use the web's 11px size. They were 12pt on iOS and the platform default on Android.
  - `flow.updateNode(id, { zIndex: 5 })` and `updateEdge(id, { zIndex: 3 })` now compile on Android. An integer literal was emitted into a `Double` field.
  - `<ViewportPortal>` on iOS and Android now gets one accurate warning (that it was dropped), not also an import-time warning saying the build fails.
  - Android flow animations (`animateViewport`, `fitView`, an animated `layout`) ran their frames on a background `Timer` thread, so `onViewportChange` / `onNodesChange` listeners were called off the main thread and any that touched a View crashed with `CalledFromWrongThreadException`. Frames now go through `PyreonFlowFrames.scheduler`, which `PyreonFlowView` sets to the main looper the first time it renders. Hand-written Kotlin that animates a flow before any view exists can call `pyreonFlowUseMainThreadFrames()`.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `form.isValid()` / `form.isSubmitting()` lower to the native property reads

  The web API exposes both as accessors, so the documented spelling is a call. The
  native `PyreonForm` exposes them as stored Bool properties, and the emit passed
  the call through verbatim — so the web-correct line failed with `cannot call
  value of non-function type 'Bool'` on swiftc and `expression 'isValid' of type
  'Boolean' cannot be invoked as a function` on kotlinc.

  Same inversion `useOnline()` and `useAppState()` already carry.

- [#3475](https://github.com/pyreon/pyreon/pull/3475) [`a39f457`](https://github.com/pyreon/pyreon/commit/a39f45733c464f908ddb05108d738b430ea82a84) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep native PlotChart accessibility summaries on the complete source dataset when paint is zoomed, decimated, or filtered by legend visibility.

- [#3651](https://github.com/pyreon/pyreon/pull/3651) [`9d6ca3d`](https://github.com/pyreon/pyreon/commit/9d6ca3d705b555a2bb52d6dfd0c5fe231ff69f5c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hardening pass across six fundamentals packages.

  **@pyreon/rx** — `groupBy` / `keyBy` / `countBy` / `mapValues` now build prototype-free records (`Object.create(null)`). A key named `constructor` made `groupBy` throw and `countBy` produce `'function Object() …1'`; a `__proto__` key was written as the result's prototype and vanished. Behaviour change: the results no longer inherit from `Object.prototype` (call `Object.hasOwn(result, k)`, not `result.hasOwnProperty(k)`). `search()` gains signal/plain overloads (a plain call is typed `T[]`, a signal call a computed) instead of `any`.

  **@pyreon/machine** — event and state names are looked up as OWN keys, so `send('toString')` is an unhandled event instead of moving the machine into an undefined state; an initial/target named after an `Object.prototype` member is rejected at creation. A throwing `onExit` / `onEnter` / `onTransition` / `onDone` listener is reported (`console.error`, `[Pyreon]` prefix) and no longer aborts the transition midway. Behaviour change: `send()` called from inside a listener is QUEUED and runs after the current macrostep completes (run-to-completion), instead of running nested in the middle of it; such a call returns the state as it is at that moment.

  **@pyreon/permissions** — behaviour change: `usePermissions([])` is a self-contained deny-all instance; it no longer falls back to the provider's instance (the mode is chosen by the presence of the argument, not its length). The native lowering makes the same choice. The resolve memo is re-enabled once `patch()` replaces the last predicate with a boolean. `can.all` / `can.any` accept an array plus a context (`can.all(['a', 'b'], post)`) so multi-checks reach context-dependent predicates; the rest-args form is unchanged.

  **@pyreon/i18n** — `<Trans>` no longer lets an interpolated value create markup: angle brackets in values are neutralised before tags are parsed, so `x</bold><link>…` renders as text instead of invoking the `link` component. Loader-returned namespaces get the same normalization as `messages` (flat dotted keys expanded, unsafe keys dropped, a store-owned deep copy). Behaviour change: locales resolve along the BCP 47 step-down chain (`en-US` → `en` → `fallbackLocale`, itself stepped down). Key paths, inline format names and custom plural rules are OWN-property lookups (`t('a.constructor.name')` no longer returns `'Object'`). `$t()` nesting no longer re-interpolates a nested result, so a value that looks like `{{x}}` is not substituted twice. The `Intl.PluralRules` cache and the per-instance resolution cache are LRU-bounded (the resolution cache used to stop caching entirely after 2000 keys).

  **@pyreon/url-state** — signals now follow navigations made through the registered router (`router.push('?page=2')`, `<RouterLink>`), including a router registered after the signal was created (`UrlRouter` gains an optional `currentRoute`, which `@pyreon/router` already provides). Behaviour changes: array params keep their element type, inferred from the default's first element (`[0]` → `number[]`), and a `,` inside an element round-trips; a lone custom `serialize` or `deserialize` is honoured (the other half is inferred), and with `arrayFormat: 'repeat'` a custom codec applies per element; `onChange` fires only when the value actually changed; an empty number param (`?page=`) and an unrecognised boolean fall back to the default, and booleans accept `1`/`0`. The native lowering decodes empty numbers and booleans the same way.

  **@pyreon/table** — `flexRenderCell` tracks the cell renderer itself (the lookup stays untracked), so a renderer reading table state such as `info.row.getIsSelected()` updates on that change; data edits still re-run only the edited row. `columnSignature` covers group columns' children and the `cell` / `header` / `footer` renderers (by source text, so an inline column literal stays stable), so a renderer swap re-renders the cells. Cleanup is registered on the owning `EffectScope` instead of `onUnmount`, so `useTable` in a store no longer warns.

  **@pyreon/atlas** — the permission-set recorder wraps the new array form of `can.all` / `can.any` too, so keys passed that way are seeded with the role's policy and recorded as consulted.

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

- [#2988](https://github.com/pyreon/pyreon/pull/2988) [`8abff03`](https://github.com/pyreon/pyreon/commit/8abff031996482ce254217d84370b2ec5e0d89a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct `@pyreon/hotkeys`'s multiplatform rationale, which was factually wrong

  The manifest said _"touch platforms have no hardware-shortcut surface"_, and the
  native compiler quotes that rationale verbatim in the warning it prints when you
  import the package — so the claim was reaching users as guidance.

  It is false. Both targets expose a hardware-shortcut surface, and both the
  control-bound and view-level iOS shapes typecheck against the real iOS SDK:

  ```swift
  Button("s") {}.keyboardShortcut("s", modifiers: .command)   // iOS 14+
  Color.clear.onKeyPress(.init("s")) { .handled }             // iOS 17+
  ```

  Compose has `Modifier.onPreviewKeyEvent`. iPads with keyboards, Chromebooks,
  DeX and keyboard-equipped tablets all reach them.

  The rationale now says what is actually true: no lowering is implemented yet.
  That is an unbuilt lowering, not a platform limitation — a distinction that
  decides whether anyone attempts it.

  No emitted code changes.

- [#3409](https://github.com/pyreon/pyreon/pull/3409) [`2eb07b2`](https://github.com/pyreon/pyreon/commit/2eb07b28dc0f64f5c65a809edc4ffcf2befe703f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The import-budget table's label now uses the same threshold as its verdict

  `check-import-budgets` tolerates `budget + VERSION_NOISE_BYTES` when deciding
  pass/fail (gzip differs by a few bytes across zlib versions), but the per-row
  LABEL used a bare `>`. So a CI run printed

  ```
  OVER @pyreon/charts::plot-svg    gz=12624  budget=12620
  [check-import-budgets] all 15 scenario(s) within budget.
  ```

  — four bytes inside the tolerance, labelled as a failure one line above the
  verdict that passed it. Anyone triaging a red Build reads the `OVER` and
  chases an entry that is not the failure.

  The tag is now a shared pure function (`budgetTag`) keyed to the same
  threshold, with a distinct `near` for the in-noise case — hiding it as `ok`
  would be the opposite error, a budget quietly absorbing growth worth a look.

- [#2999](https://github.com/pyreon/pyreon/pull/2999) [`b5bbce2`](https://github.com/pyreon/pyreon/commit/b5bbce23dcda3b05c17ba7a97eb596b97a10c2de) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `kinetic()` factory shipped uncompilable native code instead of declining

  A `const Box = kinetic('div').preset('fade')` fell through to the module-decl
  catch-all and emitted the call verbatim:

  ```swift
  private let Box = kinetic("div").preset("fade")   // error: cannot find 'kinetic' in scope
  ```

  Kotlin the same. `kinetic()` animates by toggling CSS classes and driving rAF
  over a real CSSOM, so having no native analogue is correct — but the decline
  reached the user as a failed native build rather than a message.

  The repo had already solved this shape twice: `createHttp()` metadata and
  `defineTheme()` are both skipped for exactly this reason. kinetic needed one
  extra step those two don't, because its binding is used as a JSX **tag**:
  skipping alone leaves `<Box>` unresolved, so the tag now rewrites to the
  canonical container — layout and children survive, the animation is dropped.

  The warning names the binding, says what happened to the element, and points at
  the animation that does cross (`<Transition show name>` from
  `@pyreon/primitives`, which lowers to SwiftUI `.transition`/`.animation` and
  Compose `AnimatedVisibility`).

  Also corrects the native-coverage registry's rationale for `@pyreon/hotkeys`,
  which still carried the "no native analogue on touch platforms" claim the
  manifest stopped making.

- [#3011](https://github.com/pyreon/pyreon/pull/3011) [`b7b499e`](https://github.com/pyreon/pyreon/commit/b7b499e61d65cdaedeea977a2a1d5daf278353ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `kinetic().preset()` chain now animates on iOS and Android

  The preset is what makes this possible: it NAMES an animation both targets
  already know, so the box lowers through the same `<Transition>` path the
  primitive uses — presets, durations and both emitters, all already verified.
  None of the animation is re-implemented.

  What it needs that a primitive does not is a TRIGGER. Rewriting to
  `<Transition show={true}>` is the obvious move and is wrong: it compiles and
  never animates, because `.animation(_:value:)` watches a constant and
  `AnimatedVisibility(visible = true)` starts visible. So the enter is driven by a
  synthesized flag that flips on mount, reusing the on-mount harness — which also
  carries the SwiftUI stable-identity host an `.onAppear` needs.

  ```swift
  @State private var __kineticIn: Bool = false
  … .transition(.opacity).animation(.default, value: __kineticIn)
    .onAppear { __kineticIn = true }
  ```

  ```kotlin
  var __kineticIn by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { __kineticIn = true }
  AnimatedVisibility(visible = __kineticIn, enter = fadeIn(…))
  ```

  A chain with NO `.preset()` has no animation vocabulary to carry across, so it
  still degrades to a plain container and warns by name. `<Transition name>` from
  `@pyreon/primitives` remains the portable spelling.

  Native app-runtime coverage: 35/37 → 36/37.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The preset pack's own documented form now animates on native

  `kinetic(tag).preset(fadeUp)` — an identifier from `@pyreon/kinetic-presets`,
  which is how the pack documents itself — fell through to the plain-container
  decline, because the kinetic lowering accepted only a string literal. The
  package's own example did not animate.

  Named presets now resolve. The pack ships 123 and the native vocabulary has
  seven, so the unambiguous names map (fade / fadeUp / fadeDown / fadeLeft /
  fadeRight / slideUp / slideDown / slideLeft / slideRight / scaleIn / scale) and
  everything else declines **by name**, saying which preset and what the native
  vocabulary is.

  Mapping the rest to the nearest motion would be worse than declining: a
  `bounceIn` that silently plays a fade is a bug the author cannot see. The
  diagonal (`fadeDownLeft`) and magnitude (`slideUpBig`) variants are unmapped for
  the same reason — native has neither a diagonal nor a distance parameter, so a
  mapping would drop half the intent without saying so.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PlotChart navigator>` and `<PlotChart brush>` on Android now classify the gesture from the touch-DOWN point. Compose's `detectDragGestures` reports the point where touch slop was crossed, and slop (8dp) is wider than the navigator handle's grab (6dp), so dragging the left handle was read as a band drag and the brush anchored one slop past the press. Both surfaces are emitted as `awaitEachGesture { awaitFirstDown(); drag(id) { … } }`; the CLI adds the matching imports. Inside the drag the movement is read from `positionChange()` BEFORE `consume()` — Compose reports the unconsumed movement, so the other order reads zero on every step and the window never moves.

- [#3672](https://github.com/pyreon/pyreon/pull/3672) [`b976aa0`](https://github.com/pyreon/pyreon/commit/b976aa02bd47feceb8c3fe574edf676dc190ae37) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lathe's first hour, fixed.

  - **Output that compiles.** A GET with no content (Petstore 3's `logoutUser`) no longer emits `useQuery<void>` over an endpoint typed `unknown`, and no longer gets a native data component that PMTC cannot lower; Petstore 3 is now in the strict-typecheck matrix. A discriminated union whose tag cannot be proven (a `const` tag, an optional enum tag, a duplicated value) is emitted as a plain union with a note instead of throwing when `schemas.ts` is imported.
  - **The wrong document is refused.** Swagger 2 is refused with the `swagger2openapi` conversion command; a file that is not an OpenAPI 3.x spec is refused before any output is touched. Every project is generated before any is written. A numeric YAML `info.version` is kept instead of becoming `0.0.0`.
  - **Losses are loud.** Header and cookie parameters, security schemes, response headers, error bodies, other success responses, parameter serialization, `deprecated`, an optional request body, `const`, extra tags and a shadowed description all produce notes. Notes carry a severity (`loss` / `choice`, via `NOTE_SEVERITY` / `noteSeverity`); the report leads with losses; pointers are RFC 6901. A BROKEN native verdict's warnings print in full.
  - **Orphans are pruned.** `lathe-manifest.json` records what each run generated; `generate` removes what it no longer produces and `check` reports it stale. Commit the manifest.
  - **A strict CLI.** Unknown flags/commands/values are errors with a did-you-mean (exit 2); `--version`, `--config`, `--dry-run`, `--color`/`--no-color`; the config is found upward and its paths are relative to the config file; errors go to stderr; colour respects TTY and `NO_COLOR`. **Breaking:** `--json` now has one shape, `{ ok, command, projects: [...], error? }`, for any project count (a single project used to be a flat object).
  - **`lathe pull`** works without a config (`lathe pull <url> [dest]`), sends `--token` / `--header` / `$LATHE_TOKEN`, makes conditional requests via ETag, and pulls every project with the new `source` key.
  - **The Vite plugin** reads `pyreon.config.*` itself (`lathe({ checkOnBuild: true })` is enough), generates once at boot, warns on a missing spec with a suggestion, logs breaking changes and losses, and watches the config. `--watch` watches the config too.
  - `@pyreon/config`'s `LatheSection` now matches Lathe's own type exactly (`client`, `validator`, `source`, literal plugin names), enforced by a compile-time test.
  - `@pyreon/native-compiler`: schema drop warnings for the `s` DSL read `s declaration` instead of `null declaration`, and no longer cite `z.array()`.

- [#3747](https://github.com/pyreon/pyreon/pull/3747) [`a9fe413`](https://github.com/pyreon/pyreon/commit/a9fe41379e385c6b1fdddeedea62891d29108398) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A decoded model's `number` fields now follow the endpoint's response schema: `s.number()` lowers to `Double` and `s.number().int()` stays `Int`. Previously every `number` defaulted to `Int`, so an OpenAPI `type: number` field failed to decode a fractional value like 4.5 on iOS and Android.

- [#3684](https://github.com/pyreon/pyreon/pull/3684) [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Endpoint path templates honour `@pyreon/http`'s `\:` literal-colon escape, so a custom-verb path (`/v1/:name\:cancel`) bakes the same URL natively as on the web instead of demanding a phantom `cancel` parameter and staying web.

  The Kotlin compile daemon no longer keeps its host process alive: a CLI that validated Kotlin (e.g. `lathe generate --target multiplatform`) finished its work and then hung forever on the referenced JVM child and its pipes. The child and its streams are now unreferenced; the existing `exit` hook stops the JVM.

  The endpoint call-site options `form`, `multipart`, `body` and `cookies` are named in the "no native lowering" table, with a reason each. Before, they fell through to a generic "not part of the lowered endpoint surface" warning.

- [#3729](https://github.com/pyreon/pyreon/pull/3729) [`9ef58ed`](https://github.com/pyreon/pyreon/commit/9ef58ed9100edd53ff54a7a2ea277ea51bcfc7cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Pet.safeParse(x)` on a file-scope `@pyreon/validate` schema (`const Pet = s.object({ … })`) now lowers on iOS and Android, the same way the inline `s.object({ … }).safeParse(x)` form does — `.success` and `.data` both work. It used to be emitted verbatim (a static method called through an instance, with an object argument lowered to a struct) and compiled on neither target, with no warning. `Pet.parse(x)` and `.safeParse` on an `s.discriminatedUnion` binding now warn by name instead of emitting uncompilable code.

- [#3448](https://github.com/pyreon/pyreon/pull/3448) [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An integer literal in a `Record<string, Double>` now emits as a Double.

  `values={{ '2024-01-03': 4 }}` is the natural way to write calendar counts —
  they ARE integers — and it emitted an Int-valued map against a Double-valued
  annotation, which does not compile on Android. It read fine on the web, so the
  first sign of it was a native example refusing to build.

  Applied where the value type is KNOWN (a map literal's values), deliberately not
  at the literal emit reading the ambient expected type: that type describes an
  ENCLOSING position and also covers an array index, the argument of
  `Double(n - 1)` and the operands of `level == 2`.

- [#3757](https://github.com/pyreon/pyreon/pull/3757) [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A named function passed as a chart axis formatter (`<Axis y format={kg} />`, `<PlotChart format={kg} xFormat={…} y2Format={…}>`) now compiles on iOS and Android. `function kg(v: number)` lowered its parameter to `Int`, and the formatter slot takes a `Double`, so the chart failed to build on both targets with no compile-time warning. A function passed there, module-level or declared in the component, now takes a `Double`; inline arrows, `date(…)` and formatter factories already worked and are unchanged.

- [#3448](https://github.com/pyreon/pyreon/pull/3448) [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Normalize numeric arrays passed to chart decimators so integral TypeScript `number[]` values compile as `Double` collections on Swift and Kotlin.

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

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `orient="vertical"` lowers on the Sankey, Calendar and Parallel hosts: the layout runs in the transposed box, the draw list goes through `pyreonTransposeCmds`, and a tap is reflected before its hit. A reactive `orient` is named instead of lowering as horizontal.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Chart flags the native emit honours only as literals (`dataZoom`, `navigator`, `brush`, `horizontal`, `universalTransition`, `updateAnimation`) now warn by name when present but not statically resolvable — a prop, a signal read, a computed used to lower silently as off, so the web build honoured the value and the device build quietly did not.

- [#3494](https://github.com/pyreon/pyreon/pull/3494) [`a73f4e1`](https://github.com/pyreon/pyreon/commit/a73f4e1c992d3e5b801fdef4f7c2a69226c5f175) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Seven real bugs found while raising branch coverage 82.65% -> 93.31%, all bisect-verified:

  - A sparse array literal (`[1, , 2]`, valid TS) crashed the whole `transform()` with an uncaught `TypeError` and no filename or line. Lowered to the `undefined` identifier, matching how `undefined` is represented everywhere else in the parser.
  - A computed object key (`{ [k]: v }`) in `parse-theme.ts` and `parse-rocketstyle.ts` was emitted under its VARIABLE NAME instead of being skipped, silently reading `k` as a literal theme/dimension key.
  - An unresolvable `<Text>` `color`/`fontWeight`/`textAlign` value (`'rebeccapurple'`, `'ultralight'`, `'justify'`) was accepted and then silently dropped by the emitter with zero warning.
  - A degenerate `'0 / N'` `aspectRatio` (zero or negative width) emitted a real `0` ratio, collapsing the view, instead of being rejected like the number and plain-string forms already are.
  - `@pyreon/validate`'s wrapper-less `s` DSL could not lower ANY nested schema shape (`s.object({ addr: s.object({...}) })`, `s.array(s.object({...}))`) — a synthesized re-entry wrapper built an `Identifier` callee literally named `null` instead of the required `MemberExpression`, dropping the field and then the whole schema.
  - A CSS template segment containing an escape oxc cannot interpret (`\2014`, the ordinary CSS em-dash) silently dropped every OTHER property declaration sharing that segment, because a `TemplateLiteral` splits into quasis only at interpolation boundaries.

  Several further findings are locked as self-retiring `it.fails` specs naming the fix rather than papered over (a Swift-only value-const inliner substituting through a shadowing parameter; a nested-struct name-collision in the type-path registry; `swift-stubs.ts`/`kotlin-stubs.ts` missing real SDK members and rejecting emits that compile against the real toolchains) — tracked as follow-up work.

- [#3716](https://github.com/pyreon/pyreon/pull/3716) [`1265d08`](https://github.com/pyreon/pyreon/commit/1265d080ca5abec0702682ffc6b8967eb6f41cef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a set of silent wrong-emit and silent-drop shapes found while restoring the package's coverage floor:

  - A `number` truthiness test on an optional value (`if (count)` where `count?: number`) emitted `x?.toDouble() != 0.0 == true` on Kotlin, which reads an ABSENT value as truthy. It now coalesces to 0 first, matching JS and the Swift emit.
  - A view helper passed by reference into a render slot that takes more parameters than the helper declares now pads the closure on Swift (`{ a0, _ in cell(a0) }`) instead of emitting an arity error.
  - Optional narrowing through a `switch` now rewrites the DISCRIMINANT as well as the cases, so `switch (x.kind)` inside a narrowed branch reads the unwrapped binding.
  - A single-axis datum written `{ value: 3 }` is read from `value`, and single-axis `points` literals lower to the engine's typed `SingleAxisPoint` rows.
  - A destructuring declarator inside a multi-declarator `const` (`const n = 1, { b } = o`) and a destructuring declaration in an un-braced `if`/`switch` body were dropped with no warning; the first now lowers like a lone destructure, the second warns by name.
  - A deep qualified type name (`A.B.C`) rendered as `.C`.
  - A numeric object key (`{ 1: 'a' }`), a namespaced JSX attribute (`xml:lang`, which crashed the transform), and a spread JSX child (`{...items}`) now warn by name instead of vanishing.
  - `attrs()` / `rocketstyle()` configs no longer read a COMPUTED key (`{ [component]: X }`) as the literal `component`.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Flow chrome lowering stops baking light-only colours: `<Background>` without `color` and `<MiniMap>` without a static `nodeColor` now emit `nil`/`null` so the renderer's palette decides per colour mode, and a `<Flow colorMode>` with `<Panel>` overlays wraps the stacked overlays in the same scoped colour mode. Two bugs found on the way are fixed: a block-bodied handler holding a SINGLE assignment (`() => { flow.config.reducedMotion = false }`) emitted an empty closure on both targets (the two-statement spelling worked), and a `defineStore` id that is not an identifier (`'native-flow-probe'`) emitted a class name neither compiler parses — ids are sanitised to identifiers. A flow listener subscriber that ignores its argument (`flow.onConnectStart(() => …)`) emitted a zero-parameter Swift closure where the port's callback takes one, so the same source built on Android and failed on iOS; it now emits `{ _ in … }`.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A mark's literal `gradient` option (`stops` + `direction`) lowers to the engine's `SeriesGradient` on Swift and Kotlin for `<PlotChart>` marks.

- [#3728](https://github.com/pyreon/pyreon/pull/3728) [`5228a4f`](https://github.com/pyreon/pyreon/commit/5228a4ffcec534f2aa81197c30fecaa3b3e5632d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix the silent wrong-emit and silent-drop classes the 2026-09 coverage campaign locked as known bugs. Every one either lowers faithfully now or is named in a warning; none emits the web spelling silently.

  - **Computed object keys.** Every literal-config reader (`createFlow`, `createMachine`, `createTableState`, `useSortable`, `createI18n`, `syncedSignal`, `model()`, `defineFeature`, schema shapes, `useForm`, `useFetch` / `useQuery` options and headers, `useCounter`, `createRouter` routes, `toast()` / `announce()` options, `@pyreon/http` `params`/`query`/`headers`, object-pattern destructures) read `{ [kind]: … }` as the literal key `"kind"`. They all go through one static-key helper now: a string/number literal key (computed or not) is read, and a runtime key is named in a warning. A computed type-literal member (`{ [K]: string }`) is named rather than read as a field `K`.
  - **@pyreon/flow.**
    - `updateNode` with a non-literal `position` / `sourceHandles` / `targetHandles` and `updateEdge` `waypoints` passes the expression through the way `addNode` does, instead of dropping the change.
    - `addEdge` and `updateEdge` name a marker or `pathOptions` they cannot lower.
    - Unsupported option shapes on `zoomTo` / `reconnectEdge` / `setViewport` / `setCenter` / `zoomIn` / `zoomOut` / `fitView` / `layout` are named, and `setCenter` options accept exactly `zoom` / `duration`.
    - `<path d={p.path}>` where `p` is a local path-helper result lowers to that result instead of an undefined `path()`.
    - `<NodeToolbar>` drop warnings are per toolbar and name the actual reason.
    - Node `data` rows whose field types differ unify into one Codable type by field names AND types.
  - **Methods and slots.**
    - Mapped JS methods called with arguments the mapping did not cover are lowered where the argument is expressible (`indexOf` / `includes` `fromIndex`, `startsWith` position, `endsWith` length, `split` limit, `toString(radix)`); otherwise they are named in a warning (`thisArg`, extra ignored arguments).
    - Kotlin pads a view helper passed into a wider render slot, like Swift.
    - An inline object-typed helper parameter resolves to the synthesized struct on both targets.
    - A block-bodied `<For>` row lowers its statements and returned view instead of rendering `""`.
  - **Charts.**
    - A bad `yAxisIndex` / `xAxisIndex` prints the value written; a module-constant axis index resolves.
    - A failing timeline step is reported once.
  - **Warnings.**
    - `toast.bogus(…)` is named.
    - A non-literal `SizedMap` `maxEntries` warns once.
    - `useUrlState('k', 1e999)` explains the non-finite default.
    - A lowercase helper with an unresolvable parameter type gets a helper-worded warning instead of a false "Component props" one.
  - **Dead code.** The unreachable `PieChart` / `GaugeChart` element emitters are removed (both are chart hosts).

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A polar chart with no radius extent now emits a typed `PolarAxes` natively (a `categories`-only literal used to become an untyped object neither toolchain accepted).

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native chart tooltip carries `Series.extras` through `TooltipSeries`, so extra tooltip dimensions read the same on every target.

- [#3292](https://github.com/pyreon/pyreon/pull/3292) [`fc67b63`](https://github.com/pyreon/pyreon/commit/fc67b6322a2e15a7dc8ad464370109c1218ef35a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `db.insert(collection, { id, description, amount })` — the flat domain object shape people naturally write, and the exact shape `native-finance`'s own showcase hit before retreating to string-keyed ops — fell through to the generic struct-synthesis path with zero warning. That path successfully synthesizes a real, compiling struct whenever the fields are individually typeable (a flat object of strings/numbers is the common case, not an edge case), so `warnUntypeableObjectLiteral` never fired: its question is "could a struct be synthesized at all", and the answer here is yes. The struct just isn't `PyreonRecord`, the nominal type `insert`'s real signature requires on both targets, so the call is guaranteed to fail the build — verified by compiling against the real stubs, not by reading the emit.

  `db.insert(collection, { id, fields: { ...columns } })` still lowers to a real `PyreonRecord` and is unaffected. Any other shape now warns by name, naming exactly which fields aren't `id`/`fields`, before falling through.

- [#3393](https://github.com/pyreon/pyreon/pull/3393) [`cc2467b`](https://github.com/pyreon/pyreon/commit/cc2467bc24af0bab7821e96188ac6d35bc50e5b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (PMTC) emit correctness: eight silent wrong-emit classes now lower or warn by name

  Every fix here addressed a shape that emitted with ZERO warnings on both targets and either failed to compile or answered differently from the web.

  **Lowered**

  - TS utility-type annotations no longer leak the TS name into emitted Swift/Kotlin (`Partial<ChartTheme>` emitted `private let T: Partial<ChartTheme>` — `cannot find type 'Partial' in scope` / `unresolved reference`). `Readonly`/`Required`/`NonNullable`/`Awaited`/`NoInfer` and the four string-case utilities erase to their base type; `Record<K, V>` lowers to a real dictionary (type AND literal); everything else warns by name and drops the annotation. The set is the complete `lib.es5.d.ts` list with a totality test.
  - `<For>` with no `by` no longer assumes an `id` field: a primitive element keys on the value itself (`\.self` / `it`), and an element that provably has no `id` warns instead of emitting `value of type 'String' has no member 'id'`.

  **Narrowed to match the web**

  - `Math.round` on iOS was `.rounded()` (ties away from zero) where JS and Kotlin are `floor(x + 0.5)` — the two disagree on every negative half.
  - `String.length` on iOS was `.count` (grapheme clusters) where JS and Kotlin count UTF-16 units (`"👍".length` was 1 instead of 2). Array `.length` is unchanged.
  - `toFixed` on Android used the DEVICE locale, yielding `1234,57` where JS and Swift give `1234.57`.

  **Now loud instead of silent**

  - Unmapped `Array`/`String` methods (`toSorted`, `pop`, `entries`, `reduceRight`, `codePointAt`, `substr`, …) and `.sort()` with no comparator, which fell through to a verbatim re-emit.
  - `||` / `&&` on a non-boolean operand (`name() || 'anon'`), which Swift and Kotlin reject as Bool-only operators.
  - `{items.map((x) => <Row/>)}` as a child, which was interpolated into a string on both targets. The warning names `<For>`.
  - Dynamic values on `<Video>`/`<Audio>` (`controls`, `muted`, `loop`, `autoPlay`, `volume`) and `<Text truncate>`, which emitted byte-identically to omitting the prop.

  **Also**

  - `useSortable` / `useForm` / `useRateLimited` / `useHotkey` now get the stable-identity SwiftUI host their `.onAppear` needs; the hand-listed gate is replaced by a set with a test that derives the answer from the emitter source.
  - The committed native chart engine regenerates with the corrected rounding and string-length forms (20 lines of axis-label formatting were diverging on iOS).

- [#3519](https://github.com/pyreon/pyreon/pull/3519) [`6dc4d21`](https://github.com/pyreon/pyreon/commit/6dc4d21d337a53d6da54c8ce0026fc9b98e1d348) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close four silent-wrong-emit classes in the PMTC emitters: `Math.*` members outside each target's hand-maintained set, `.length` over a component-local helper call, object spread beyond the single override shape, and a JSX-returning helper called as a function.

  Each was a set the emitter recognised, a test exercising exactly that set, and nothing at all for everything else — no warning, and on Swift frequently code that compiles and answers wrongly.

  - **`Math.*`** — every ECMAScript member now lowers on both targets or is warned by name. Previously Swift emitted `Math.sign / expm1 / log1p / asinh / acosh / atanh / fround / clz32 / imul / random` and every constant but `PI` verbatim (`cannot find 'Math' in scope`); Kotlin left `asinh / acosh / atanh / fround / clz32 / imul` unresolved, mismatched Int arguments on `expm1 / log1p / floor / ceil / round`, and neither target handled the variadic `Math.max(a, b, c)` / `Math.min(…)` / `Math.hypot(a, b, c)` forms.
  - **`.length`** — a `function` declared inside a component body had no inferred return type, so the receiver typed `unknown` and Swift emitted `.count` (grapheme clusters) where the web and Kotlin count UTF-16 units: `"a👍b"` answered 3 on iOS and 4 elsewhere. `<For>` row parameters are now typed from `each` for the same reason.
  - **Object spread** — `{ ...p }` emitted an empty statement, `{ ...p, z: 5 }` assigned a member that does not exist, `{ ...p, ...q }` emitted Swift's empty tuple `()` (Void, and it compiled), and `{ a: 9, ...p }` was byte-identical to `{ ...p, a: 9 }` although JS answers 1 and 9. Source order is now carried in the IR and the unlowerable shapes are named.
  - **JSX helper call** — `{row("a")}` interpolated a View into a string on Swift (compiling, rendering a debug description) and produced an uncompilable call on Kotlin. Now named by target with the element-form remedy.

- [#2867](https://github.com/pyreon/pyreon/pull/2867) [`cb67b5f`](https://github.com/pyreon/pyreon/commit/cb67b5f40aabf2f585d8285784122ec7584dbc1c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reset the emitters' hook-binding-name sets per file

  Both emitters keep module-level `Set`s of hook binding names (`_motionSwift`,
  `_speechKotlin` and seven siblings each) so a read like `m.active()` knows to
  drop its parens. A pre-pass fills them by walking every component at once, so
  they are file-scoped — but nothing ever reset them, and they grew for the life
  of the process.

  That is a leak Class C, and it is what took `audit-leak-classes` from 44
  findings to 51 against its ceiling of 40. Clearing them at each emitter's
  entry brings the audit to 37.

  This is hygiene, not a bug fix: no input was found where the stale names
  changed the emitted output.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two `@pyreon/flow` lowering fixes, both of which failed the build on iOS and Android. `createFlow<{ label: string }>(…)`, the explicit generic the compiler recommends for an empty graph, now resolves to the same struct its `data` literals construct, instead of `String` on Swift and `Any` on Kotlin. An integer coordinate expression such as `position: { x: col * 200 }` is now converted to the `Double` that `PyreonXYPosition` takes.

- [#3682](https://github.com/pyreon/pyreon/pull/3682) [`0f89399`](https://github.com/pyreon/pyreon/commit/0f89399bace3aced249b79a5d1bd8bfde76b19db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `historyLimit` now works on iOS and Android. The native `PyreonFlowState` engines had a fixed undo depth of 50. They now expose a mutable `historyLimit` with the web clamp: a positive finite value is floored, and anything else means 50. PMTC lowers `createFlow({ historyLimit })` and `flow.config.historyLimit` reads and writes. Before this, the key was dropped with a warning.

  The web engine now reads `config.historyLimit` each time it records a checkpoint, the same way it already reads `autoHistory`. A write to `flow.config.historyLimit` therefore takes effect, as it does natively. A lowered limit trims the extra checkpoints on the next push.

  Two emit fixes found while testing this:

  - Swift `PyreonFlowState(...)` arguments are now emitted in the init's declaration order. Before, a config combining `autoHistory` with `fitViewPadding`, or `connectionRules` with any later key, did not compile.
  - A whole-number write to a `Double` Flow config property, such as `flow.config.minZoom = 1`, now compiles on Kotlin.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bundle native-safe geographic point and path overlay geometry into the generated Swift and Kotlin chart runtimes.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A raw DOM or SVG element such as `<div>` or `<span>` in shared source now warns on both targets. It used to be written as a `div(…)` call that exists on neither iOS nor Android, with no warning. The warning names the routes: `@pyreon/primitives`, a `<Web>` branch, or, for a `<Flow>` renderer built from DOM, CSS or SVG, `<FlowWebView>` from `@pyreon/flow/webview`. The arbitrary SVG path warning names that route too.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A Kotlin chart host with an `onSelect` / `onSelectIndex` handler no longer fails to compile on Android. Its items are now evaluated once, in composable scope, instead of being re-emitted inside the `pointerInput` tap handler — where the themed palette's `isSystemInDarkTheme()` is a `@Composable` call Compose rejects ("@Composable invocations can only happen from the context of a @Composable function").

- [#2823](https://github.com/pyreon/pyreon/pull/2823) [`3d22293`](https://github.com/pyreon/pyreon/commit/3d22293f162c78920fcdc7cd898c19859152ba53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): lower CSS `letter-spacing` to native (SwiftUI `.tracking` / Compose `letterSpacing`)

  Extends the CSS-in-JS → native style mapping with `letterSpacing`, which round-trips exactly 1:1: it is an absolute per-character spacing on both targets (unlike `line-height`, a unitless multiplier on web), so `<Text style={{ letterSpacing: 0.5 }}>` lowers to SwiftUI `.tracking(0.5)` and Compose `letterSpacing = 0.5.sp`. Wired through the typography path with faithful stub entries (`View.tracking`, `Text(letterSpacing=)`) so the validate-against-stubs gate compiles it.

- [#3559](https://github.com/pyreon/pyreon/pull/3559) [`83983ab`](https://github.com/pyreon/pyreon/commit/83983ab52f0c44acf902cc70167a5eb860231b47) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An inline object type inside an `interface` or object `type` field now lowers to its own named struct on both targets. `interface Task { meta: { owner: string } }` used to emit a labelled tuple on Swift, which is not `Codable`, and `Any` on Kotlin, which does not compile once the body reads `task.meta.owner`. The shape is now declared as `TaskMeta`, and an array element as `TaskTagsItem`, named after its field path. A generated name that the file already declares is refused with a warning rather than reused.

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

- [#3150](https://github.com/pyreon/pyreon/pull/3150) [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Announce a `false` permission that a wildcard grant will override on device

  `<PermissionsProvider permissions={{ 'billing.**': true, 'billing.refunds.**': false }}>` bakes `PyreonPermissions(["billing.**"])` on both native targets, because the container is grant-only and an explicit `false` has nowhere to live. With no wildcard in the map that is exact — an unlisted key is denied either way — but under a wildcard the `false` is the ONLY thing denying the key, so dropping it INVERTS the decision: `can("billing.refunds.export")` is `false` on the web and `true` on device.

  `permissionsProviderSeed` already computed `deniedUnderWildcard`, and its own docstring said the caller reports it. No caller did, so an authorization primitive was failing OPEN with zero warnings — the wrong direction to be wrong in, which is the standard this package already set for `can()` itself.

  Both emitters now name the affected keys and state the direction ("DENIED on the web and GRANTED on device"), because "differs" would not tell an author whether the risk is a locked-out user or an unlocked one. An exact-key `false` with no wildcard stays silent — it loses nothing, and a warning there is the noise that gets real warnings ignored. Lowering the denies needs a change in both native containers and is not attempted here; what is closed is the silence.

- [#2820](https://github.com/pyreon/pyreon/pull/2820) [`4be7791`](https://github.com/pyreon/pyreon/commit/4be7791afaf86864ce03a4548c30b295292e7833) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `.*` granted more than the web did

  `PyreonPermissions.can()` resolved a `"prefix.*"` grant with a bare prefix
  match on both platforms, so granting `"posts.*"` also granted
  `"posts.comments.edit"` — a key the web **denies**. A permission check that
  grants more on device than in the browser, from the same source, is the wrong
  direction to be wrong in. Neither runtime recognised `.**` or `*` at all, so
  the two wildcards that _should_ widen a grant were silently ignored.

  The two native runtimes agreed with each other and disagreed with the web:
  both were written from one belief about what `.*` means. `can()` now resolves
  in the web's order — exact, then one-segment `.*`, then recursive `.**`
  most-specific-ancestor-first, then global `*`.

  Measured three ways rather than mirrored: the web resolver via
  `native-parity.test.ts`, and both runtimes compiled and **run** against the
  same nine cases.

  ## The call site was inverted too

  Web `usePermissions()` takes no arguments — the grants come from
  `<PermissionsProvider>`, which has no native lowering. So the correct web call
  emitted an empty native set in which every check denies, silently: guarded
  views simply never appeared on device. The only way to get a non-empty native
  set is `usePermissions([...])`, a call the web API rejects.

  Seeding the provider natively is a larger arc. What changes here is the
  silence — the empty-set case now says so and names the shape that works, and
  the provider's own advice no longer tells an author already holding the hook
  to "use the hook instead", which changed nothing.

  Still web-only: predicate permissions (`(context) => boolean`) and explicit
  `false` values, both of which need a value-carrying granted set rather than
  the current `Set<String>`. The web arm pins them so the gap is visible.

  ## `<PermissionsProvider>` now lowers

  Web `usePermissions()` takes no arguments — the grants come from the provider
  above it, which had no native lowering. A literal
  `<PermissionsProvider permissions={{ 'posts.*': true }}>` now injects them
  into the SwiftUI environment / Compose `CompositionLocal` that a bare
  `usePermissions()` reads, so the web-correct call works unchanged instead of
  denying everything.

  The plumbing is emitted INLINE rather than shipped in the co-located runtime,
  for the reason `PyreonUrlState` already is: it needs SwiftUI's environment
  machinery / Compose's CompositionLocal, and a runtime that pulls those in
  stops being self-contained (and stops verifying against the compile gate's
  stub set).

  A NON-literal map (`permissions={fromServer}`) cannot be baked into the emit
  and declines from the emitter, which is the only layer that knows whether the
  injection happened — the blanket import warning is suppressed once the tag is
  present, so without this a provider that injects nothing would have gone
  silent.

  One more silent drop fixed on the way: an object literal with a STRING key
  (`{ 'posts.*': true }` — ordinary TS) was dropped by the parser with no field
  and no warning, unlike the computed-key case beside it which warns. String
  keys are now preserved.

- [#3759](https://github.com/pyreon/pyreon/pull/3759) [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useWakeLock`, `useDeviceInfo`, `useDeviceMotion`, `useSpeech`, `useAudioRecorder`, `useBluetooth` and `useCamera` compiled to engines named by the emit (Kotlin `AndroidScreenKeeper`, `AndroidDeviceProbe`, `AndroidMotionSource`, `AndroidSpeechSynth`, `AndroidRecordingEngine`, `AndroidBluetoothScanner`; Swift `UIKitIdleTimer`, `UIKitDeviceProbe`, `UIKitCameraPresenter`, `CoreMotionSource`, `AVSpeechSynth`, `AVFoundationRecordingEngine`, `CoreBluetoothScanner`) that existed only in the validation stubs — an app using any of the hooks could not build against the real SDK while every stub gate stayed green. The real engines now ship in `@pyreon/hooks` native (`PyreonDeviceProbesAndroid.kt`, `PyreonDeviceProbesUIKit.swift`) with the web arm's semantics: motion is m/s² including gravity with the W3C sign and rotation in deg/s, a recording returns a `file://` URI, a wake lock is the window / idle-timer flag, BLE discovery is first-seen and permission denial lands in `error`. Microphone / BLE-scan permission is requested at call time and the call reports the ordinary "denied" outcome; the next call succeeds. On Android the hook state classes are now `RememberObserver`s, so a recording, scan, sensor or wake lock is released when its screen leaves composition (the iOS twin does this in `deinit`). The Android display probes no longer depend on `RememberObserver` — the emit remembers the wrapper, not the probe, so Compose never notified it — and instead attach their layout watch lazily on first read. The `emitted-runtime-types-exist` ratchet list is now empty and its owned-name pattern covers the Apple-flavoured engine names.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower static pictorial-bar options to the native chart renderer on iOS and Android, including supported symbol shapes, repeated symbols, stacking, grouping, labels, colors, and patterns. Unsupported symbol shapes now produce a focused diagnostic and safely render as rectangles.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` is now exercised by a gated native example, and a new
  `check-native-primitive-coverage` gate fails if any primitive drops back out of
  that set.

  A primitive no example uses is one the device gates never compile, and the
  device gates are the only configuration without stubs. `<Audio>` was the single
  primitive in that position, and it turned out to be the single primitive that
  had never compiled on either platform.

- [#3773](https://github.com/pyreon/pyreon/pull/3773) [`0e79cef`](https://github.com/pyreon/pyreon/commit/0e79cef29253a2d98627403d0873aa2e04b686ff) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scope useCounter and useToggle lowering metadata to each component on both targets, preserving independent hook kinds, bounds and reset values when local names repeat. Release the metadata after component emission instead of retaining a Swift initial-value registry across compiler calls.

- [#2727](https://github.com/pyreon/pyreon/pull/2727) [`2b5be05`](https://github.com/pyreon/pyreon/commit/2b5be059737e000aa8ccd7d481242816f235075e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `repository` field npm provenance requires. All six packages were
  rejected from the 0.51.0 release with a 422 (`"repository.url" is "",
  expected to match "https://github.com/pyreon/pyreon"`) — `--provenance`
  publishing validates the field against the OIDC attestation, so its absence
  is a publish blocker, not cosmetic metadata.

- [#3131](https://github.com/pyreon/pyreon/pull/3131) [`f26322a`](https://github.com/pyreon/pyreon/commit/f26322ac0220016834d52176c2c5c3d352471601) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Swift: a signal seeded from sibling signal reads (`const count = signal(5); const derived = signal(count() * 2)`) no longer emits a stored-property initializer referencing a sibling `@State` member ("cannot use instance member within property initializer" — warning-free; Kotlin was never affected, and computeds were always fine since a property getter may read self). A per-component pre-pass substitutes each sibling read with that sibling's own construction-time seed expression — semantically faithful because Pyreon reads the sibling exactly once at construction; source order is a valid topological order, so chains substitute transitively. Shapes that cannot be substituted faithfully — a storage-backed source (its runtime value is not its default), enum-typed declarations, non-pure seeds, or nodes the substitution walker does not cover (caught by a total residual check) — keep the previous emit and now warn loudly, naming the declaration, the sibling, and the `computed()`/pure-seed remedy.

- [#3129](https://github.com/pyreon/pyreon/pull/3129) [`1ac1477`](https://github.com/pyreon/pyreon/commit/1ac1477fdebad50d3ba15acebbf123ed6dda6339) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Swift: a signal whose object-literal (or array-of-object-literal) initializer contains a non-literal field no longer emits an `Any`-typed `@State` declaration beside a synthesized-struct value. Parse-time inference is ctx-less, so `signal([{ id: count(), name: label() }])` typed as unknown while the value emit synthesized `__ObjN` — and on `Any`, every member access and subscript fails the real-SDK typecheck (`value of type 'Any' has no subscripts`) with zero compiler warnings (the parse-only gate passes it; Kotlin was green the whole time because it emits no annotation). The annotation now resolves through the SAME three-rung struct-name resolution the value emit uses (`resolveSwiftObjectStructName`: exact index → optional-subset declared struct → synth dedup), called after the value is emitted so it is a pure lookup — annotation and value agree by construction and `__ObjN` numbering / cross-target name alignment cannot move. Mixed-shape arrays, spread-bearing literals, and declared generics are untouched.

- [#3129](https://github.com/pyreon/pyreon/pull/3129) [`1ac1477`](https://github.com/pyreon/pyreon/commit/1ac1477fdebad50d3ba15acebbf123ed6dda6339) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Swift: a signal seeded from a component value-const (`const start = 10; const count = signal(start)`) no longer emits a stored-property initializer referencing a body-local `let` — `cannot find 'start' in scope` under the real-SDK typecheck, warning-free, while Kotlin compiled fine (its `val` shares the function scope). The initializer now runs through the same `inlineValueConsts` machinery struct-level computeds and handler bodies already use for the identical constraint, and an `Any` annotation refines through the component inference context (`signal(start)` → `Int`, derived const chains included) before falling back to object-literal struct resolution.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A bare `arr.sort(cmp)` statement now sorts the array in place on iOS and Android. It used to lower to the non-mutating `sorted(by:)` / `sortedWith` with the result thrown away, which left the array unsorted with no error. The native chart engine's boxplot read its quartiles off unsorted data because of this. A sort used as a value (`const s = xs.sort(cmp)`) still lowers to the non-mutating copy.

- [#3681](https://github.com/pyreon/pyreon/pull/3681) [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/native-compiler`: `.url()` lowers to the AUTHORING library's rule. `@pyreon/validate`'s `s.string().url()` is http(s)-only on the web, but PMTC lowered it (and zod's) to "any scheme", so a device accepted `javascript:alert(1)` where the browser rejects it; `.url({ protocol })` lowered with the option ignored. The rule now travels in the IR: zod keeps any-scheme, `s` lowers to its exact `URL_RE`, and `protocol` lowers to an RFC 3986 URI check plus the scheme pattern. The patterns are written for ICU and java.util.regex where they differ from JS (`\s`, `.`, `$` before a trailing newline, case folding), and web↔native verdicts are asserted by executing the emitted Swift and Kotlin. A `protocol` that is not an inline portable regex literal declines with a named warning.

  `@pyreon/lathe`: `format: uri` emits the same `.url({ protocol })` in native modules as on the web, so a device no longer rejects the `git:` / `mailto:` URIs the web accepts.

- [#2822](https://github.com/pyreon/pyreon/pull/2822) [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native schema validation accepted data the web rejects

  Two constraints resolved differently on device, both in the ACCEPTING
  direction — the wrong way for a validator to be wrong.

  **`.regex()` was silently dropped.** The constraint walker recognised
  min/max/email/url/uuid and had no `regex` arm, so the modifier fell through
  its `else if` chain: the field emitted with only a type guard, no check and
  no diagnostic. A schema that rejects `"Not A Slug!"` on the web accepted it
  on device.

  **`.url()` parsed instead of validating.** `URL(string:)` and
  `java.net.URI(...)` are permissive parsers; measured against zod, four of six
  cases diverged and every one of them accepted something the web denies —
  `"not a url"`, `"x.com"` and `"/relative"` all passed. Requiring a scheme
  reproduces zod's rule (an absolute URL) while still accepting `mailto:` and
  `ftp://` as zod does. All six now agree.

  The regex arm is deliberately conservative. JS, NSRegularExpression and
  java.util.regex agree on the common syntax — anchors, classes, quantifiers,
  groups, alternation — and diverge on the rest, so a pattern carrying a
  non-portable flag (anything but `i`), lookbehind, a named group or a Unicode
  property escape declines BY NAME. A declined field is no worse off than it
  was; it is just no longer silent. Both targets test for a partial match,
  which is what `RegExp.test()` does on the web.

  **The diagnostic contradicted the emit.** `zodSchema` warned "has NO native
  lowering … the native build fails with `cannot find 'zodSchema' in scope`",
  printed directly above the native struct it was denying, with advice sending
  the author to a `<Web>` escape hatch for code that works. A top-level
  `zodSchema(...)` / `valibotSchema(...)` / `arktypeSchema(...)` declaration
  now suppresses it, decided in the same syntactic pre-scan `@pyreon/validate`
  already uses because the warn pass runs before schemas are recognised. An
  import with no such declaration still warns.

  Measured against zod rather than mirrored between the two targets: the web
  arm is `@pyreon/validation`'s `native-parity.test.ts`, and the emitted
  Swift and Kotlin both compile on the real toolchains.

- [#3499](https://github.com/pyreon/pyreon/pull/3499) [`a4ad301`](https://github.com/pyreon/pyreon/commit/a4ad3015e4e949466969175d5a2f9533dc2b9b67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An absent `swiftc` or `kotlinc` now always skips validation instead of being answered by a stored verdict from a restored cache. The skip check runs before the verdict cache in every validator, matching `validateSwiftWithStubs`.

- [#3448](https://github.com/pyreon/pyreon/pull/3448) [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The compile-verdict cache caches rejections again, and skips only failures the
  compiler never delivered. A previous change stopped caching every failed
  validate call on the theory that a failure may be environmental — but roughly
  half the native suite is "does NOT compile" specs, so every one of those ran a
  cold `swiftc`/`kotlinc` on every run: a permanent 25-minute CI cell, killed by
  its cap. Transient failures are now classified by the process's SHAPE (no exit
  status, a signal, or an errno — a spawn failure, an OOM kill, a timeout) and
  passed through uncached; a non-zero exit with diagnostics is the compiler's
  judgement and is cached exactly like a success. Legacy stored rejections are
  kept when their text is visibly compiler output, so the store main already
  saved stays warm.

- [#3552](https://github.com/pyreon/pyreon/pull/3552) [`2d4cbfc`](https://github.com/pyreon/pyreon/commit/2d4cbfc1ad7c2943699765d9682dec6fb4b011f9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two silent drops on every WebView-family host (`<WebView>`, `<FlowWebView>`), on both iOS and Android:

  - A block-bodied handler — `onMessage`/`onEvent`/`onSelect`/`onError` written as `(e) => { a.set(…); b.set(…) }` — lowered to an EMPTY closure. The arrow's statements live in `stmts`, and the message-handler emitter read only `body`. Every statement now emits, through the same generic action emitter `onPress` uses (multi-statement, `async`, handler-local consts included).
  - `data-testid` (and the rest of the generic layout tail: `padding`/`margin`, a11y props) never reached these hosts, so none was selectable by XCUITest or `onNodeWithTag`. The tail now runs on every host and skips the props the host lowers itself — `background` on a hosted view is the page's background, not a view token.

  Both found by the first real device consumer of `@pyreon/flow/webview`, which now runs in both device lanes.

- [#2942](https://github.com/pyreon/pyreon/pull/2942) [`2d7a108`](https://github.com/pyreon/pyreon/commit/2d7a1089c6afb3d4dbdbbc4a2434e12ade317449) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: stop telling authors `withField` has no native lowering — it does

  Importing `withField` from `@pyreon/validate` printed:

  > `withField` (from `@pyreon/validate`) has NO native lowering — it is
  > reproduced verbatim in the emitted Swift/Kotlin, where no such symbol
  > exists, so the native build fails with "cannot find 'withField' in scope".

  directly above the `PyreonFieldMeta_*` struct the same compile had just
  emitted. A top-level `const X = withField(schema, { label: '…' })` has lowered
  since the Tier-2 validate emit landed, and `tier2-validate-emit.test.ts` locks
  that struct on both targets — but `withField` was never added to the
  suppression list its siblings (`s`, the `@pyreon/validation` adapters,
  `PermissionsProvider`) are all on.

  So the diagnostic told authors a working API was unusable and pointed them at a
  `<Web>` escape hatch they did not need. That is the same stale-blanket-warning
  class as the `@pyreon/toast` entry, and the direction
  `native-audit-warnings.test.ts` already calls out as the more damaging one.

  The suppression is conditional, not a blanket exemption. When nothing lowers —
  a non-literal meta object, a meta object with no string-valued entries, or an
  import with no top-level declaration at all — the warning is accurate and still
  fires. And when one declaration lowers while a sibling does not, the blanket
  line is suppressed but the precise per-declaration diagnostic (naming the
  binding and the reason) still fires, so nothing is silently dropped.

  `warnUnloweredPyreonModules` runs before the top-level recognizer, so the
  decision comes from a syntactic pre-pass. To keep the two from drifting apart,
  the recognizer's structural match and its meta extraction are now shared
  helpers that both callers use, rather than a hand-copied predicate.

- [#3750](https://github.com/pyreon/pyreon/pull/3750) [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `usePermissions()` with no `<PermissionsProvider>` above it now warns once per process instead of silently denying every check. The SwiftUI environment default and the Compose CompositionLocal default are a distinguished deny-all instance (`isUnprovidedFallback`); the first `can()` against it prints a warning naming the missing provider (Swift: `#if DEBUG` only; Kotlin: once via `System.err`, since a library cannot read the host app's `BuildConfig`). An explicit `usePermissions([])` is unchanged and never warns. Web already threw on a missing provider. Validation stubs mirrored.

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

- [#3764](https://github.com/pyreon/pyreon/pull/3764) [`14978a9`](https://github.com/pyreon/pyreon/commit/14978a9c423dbd96570ca3a8f31d108ca47e6734) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC's per-module struct-name suffix is now derived from the PARSED module
  (the IR `parsePyreon` builds), not the raw source text — fixing a struct-name
  divergence between a Plain-authored module and its hand-written classic twin.

  Synthesized anonymous-object structs (`__Obj0`, `__Obj1`, …) get a per-module
  suffix (`__Obj0_k3x9a`) so two generated files in one Xcode target / Gradle
  source set don't both declare `__Obj0`. That suffix used to hash the module's
  RAW SOURCE TEXT — deliberately, to avoid the machine-dependent absolute path
  the CLI passes.

  Plain Mode's pre-pass (`transformPlain`) lowers `let x = state(0)` to `const x
  = signal(0)` — and wraps a conditionally-read dep in a `void (…)`
  total-tracking prologue — BEFORE `parsePyreon` ever builds the IR. So a
  Plain-authored module and its hand-written classic twin converge to the exact
  same `ParseResult` (same components, same synthesized structs) but start from
  DIFFERENT raw text: different imports, `let`/`state()` vs `const`/`signal()`,
  an extra `void (…)` prologue the classic twin never has. Hashing that text gave
  the SAME logical module two different struct-name suffixes depending on which
  dialect authored it:

  ```
  - data class __Obj0_12aar3a(var name: String)
  + data class __Obj0_16i1zq1(var name: String)
  ```

  This broke the "Plain and classic emit byte-identically" guarantee PMTC is
  built around — a semantics-preserving Plain Mode rewrite of an existing file
  renamed every one of its synthesized structs, which is exactly the kind of
  diff a `pyreon plain --write` run should never produce.

  The fix hashes the PARSED IR instead of the raw text: `moduleTag` now takes
  the `ParseResult` and hashes a JSON snapshot of its semantically-relevant
  fields (components, structs, enums, module decls, stores, models, field
  metas, features, zod schemas, helper functions, styled/rocketstyle/attrs
  components). `warnings` and `aliasImports` are excluded — a Plain Mode warning
  message embeds the filename itself (`msg (file:line:col)`), which would
  reintroduce the exact path-dependence the suffix exists to avoid, and
  `aliasImports` is a `Map` that stringifies to nothing useful. `ParseResult`
  never carries the filename it was parsed with, so this stays exactly as
  checkout-location-independent as the source-text scheme it replaces.

  `synthStructName` is only ever called from the emitters, never from
  `parsePyreon`, so `transform()` now parses first and derives the suffix from
  that result before emission runs — no change to when the suffix is
  established relative to emission, only to what it's computed FROM.

  Two structurally-different real files landing on the same tag is no worse
  than under the old scheme: source-text hashing already collapsed two files
  with byte-identical source onto one tag, and a module that parses to the
  exact same IR as another one already shares its top-level declared names —
  the two would collide on those regardless of this suffix.

  Bisect-verified: reverting `moduleTag` to hash the raw source text reproduces
  the failure (`native-plain-parity-fixes.test.ts` — the kotlin case for
  `(void (…), expr)` fails with the struct-suffix mismatch above; the Swift
  case fails identically). Full `@pyreon/native-compiler` suite — including
  `multi-module-compile.test.ts` (per-module struct-suffix uniqueness across
  genuinely different files, compiled together against real swiftc/kotlinc) and
  the url-state suites that also rely on `moduleTag` for cross-file uniqueness —
  passes unchanged.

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

- [#3125](https://github.com/pyreon/pyreon/pull/3125) [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The accumulate-into-a-local shape now lowers to both targets:

  ```ts
  const out: Tick[] = []
  for (const n of names) {
    out.push({ label: n })
  }
  return out
  ```

  Three things were wrong at once, and all three had to be fixed together for any
  of them to matter. The declaration's type annotation was dropped, so the empty
  literal had no element type — swiftc rejects that outright and Kotlin infers
  `List<Nothing>`. `.push` had no mapping and emitted verbatim, and neither
  target's array has one. And the mutability tracker only saw `=` and `++`, so a
  local mutated only by pushing stayed immutable, which a Swift array rejects
  because it is a value type.

  Swift emits `var out: [Tick] = []` and `.append`; Kotlin emits
  `val out: MutableList<Tick> = mutableListOf()` and `.add` — `val` is correct
  there, since it is the list that mutates rather than the binding.

  A non-empty literal is deliberately left unannotated: its elements already type
  it, and annotating could only disagree with them.

- [#3160](https://github.com/pyreon/pyreon/pull/3160) [`eac9382`](https://github.com/pyreon/pyreon/commit/eac9382537578805a6550eb78370e13e1ed66574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: a helper-body destructure is no longer rewritten through a stale component-scope alias — the body walker's block-scoped locals now shadow (delete) any `hookFieldAliases` entry the component classifier registered for the same names, so later reads emit the real locals instead of referencing a container that was never declared ("cannot find '__pyDestrN' in scope" on both toolchains). Also lowers the `Math.PI` member read (`Double.pi` / `kotlin.math.PI`) — previously emitted verbatim and unresolvable on Swift. And lowers `charCodeAt` (UTF-16 code unit as Double: `Double(Array(s.utf16)[Int(i)])` / `s[i].code.toDouble()`) — previously a silent verbatim emit with zero warnings on both targets.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two verified negative results are now gated: every documented event prop reaches
  the emit on both targets, and every signal-valued prop emits differently from
  the same prop given a static value (so it stays live rather than freezing).

  Each carries a positive control, because the first version of the reactivity
  sweep grepped the emit for the signal's NAME — which always appears, since the
  signal is declared — and so reported "all clean" without being able to report
  anything else.

- [#3748](https://github.com/pyreon/pyreon/pull/3748) [`9ae3ff0`](https://github.com/pyreon/pyreon/commit/9ae3ff0d972bb7525671d49c63a1e50a4aaa9a53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A file-scope numeric const is now fractional evidence for every Int/Double widening pass. `const RATE = 0.5` above a component used to be invisible to `widenFloatSignals`, the struct and inline-object field refinements, the `reduce` seed refinement, the explicit-generic refinement and helper-return inference, so `x.set(x() + RATE)`, `signal<number>(RATE)`, `{ price: P }`, `items.reduce((s, m) => s + m.qty * RATE, 0)`, `function scale(x: number) { return x * RATE }` and `const HALF: number = RATE / 2` all emitted an Int receiving a Double on iOS and/or Android — while the same source with the const inside the component compiled. Also fixed along the way: an integer literal written to a Double signal (`x.set(2)` beside `signal(0.5)`) now emits `2.0` (Kotlin rejected the Int), and Swift now types a `for…of` item and a `reduce` callback's accumulator/element for its Int×Double coercion.

- [#3125](https://github.com/pyreon/pyreon/pull/3125) [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A number written as a float now stays a float, even when its value is integral.

  `10.0` and `0.0` satisfy `Number.isInteger`, so their value alone cannot tell
  them from `10` and `0` — they emitted as `Int` and poisoned every expression
  they took part in (`binary operator '*' cannot be applied to operands of type
  'Int' and 'Double'`). Writing the decimal point did not help, which is what made
  it hard to work around: there was no spelling that produced a Double. The
  literal's raw source text is now read, which is the only place that evidence
  exists.

  The same problem from the other direction: a `Double`-annotated local
  initialized with a plain integer (`const scale: Double = 1`) now widens from its
  annotation.

  A plain integer with no float evidence still emits as `Int` — widening
  everything would break indices and counts, which is why Int is the default.

- [#3125](https://github.com/pyreon/pyreon/pull/3125) [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A top-level function is classified as a component or a helper by what it
  RETURNS, not by the shape of its first parameter.

  The classifier used "this function has no parsed props" as its not-a-component
  signal, but props are parsed from any object-typed first parameter — and a
  helper taking a struct has one. So the same kind of function was classified
  differently depending on parameter order:

  ```ts
  layoutBars(values: Double[], plot: Rect)  // → func
  hitBar(plot: Rect, x: Double, y: Double)  // → COMPONENT
  ```

  Silently, with no warning. Swift emitted `struct hitBar: View`; Kotlin emitted a
  `@Composable` whose parameters were taken from the struct's fields rather than
  its own signature, leaving the body referencing names that do not exist. Any
  library of functions over structs — geometry, layout, math — was unwritable
  depending on how its arguments happened to be ordered.

  A component renders (JSX, or `null` for "render nothing"); a helper produces a
  value. Nullish returns stay components, so a `return null` render path still
  emits `EmptyView()`.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `useHotkey` unmappable-key warning now names a remedy — the keys that do map
  on both targets, and the escape-hatch branch — instead of only reporting that
  the shortcut was dropped.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An `<Image>` with no `fit` now defaults to `cover` on Android, as it already
  does on web and iOS. Compose was falling back to `ContentScale.Fit`, so an image
  that filled its box on the other two targets letterboxed there — from one
  source, with nothing said.

- [#3760](https://github.com/pyreon/pyreon/pull/3760) [`e290d40`](https://github.com/pyreon/pyreon/commit/e290d404b0f571dd2eb0179056811b19933e7842) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native (PMTC) emit: a single space between two JSX expression containers (`{a} {b}`) is now preserved, following the JSX whitespace rule (only whitespace containing a line break is layout); and an integer literal compared against a Double operand (`d !== 0`) emits as a Double literal on Kotlin, which has no Int/Double `==`/`!=`.

- [#3166](https://github.com/pyreon/pyreon/pull/3166) [`000ab87`](https://github.com/pyreon/pyreon/commit/000ab8774394bcb25b1d9d7d1ea6f57c48aa0a0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC Kotlin lambda/collection lowerings the charts engine surfaced: a top-level function used as a VALUE in `??` emits the `::` reference (bare names are "function invocation expected"); an array-literal local mutated via push/pop/shift/unshift/splice emits `mutableListOf` (Kotlin's List has no `add` — reassignment marking cannot carry this, `val` stays idiomatic); a return-bearing standalone lambda with annotated params AND a declared return type emits the ANONYMOUS FUNCTION form (plain `return` is legal there — the labeled-return bail previously DROPPED the body to `Unit`, now reserved for the un-annotated case with a sharper message); and the single-EXPRESSION arrow branch routes through the typed-params helper it had bypassed entirely. Also: an object-literal return keeps its `return` (the assignment detector misread named struct-init args — every Pt-returning helper lost its return statement); `Math.max`/`min` with mixed Int/Double args coerce the int side (java.lang.Math has no mixed overload); and Kotlin count-loops register their counter and wrap a Double bound `.toInt()` (the Swift mirror).

- [#3748](https://github.com/pyreon/pyreon/pull/3748) [`9ae3ff0`](https://github.com/pyreon/pyreon/commit/9ae3ff0d972bb7525671d49c63a1e50a4aaa9a53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Type a file-scope binding as a receiver. `const NAMES = ['a', 'b']` above a component typed `unknown` inside it, so every receiver-typed lowering skipped it: `NAMES.indexOf('b', 1)` and `GREETING.toUpperCase('tr')` re-emitted verbatim (neither exists on iOS or Android) with no warning, `GREETING.length` counted grapheme clusters on iOS instead of UTF-16 units, and a computed over one annotated `Any`. File-scope `const`/`let` bindings are now typed once per file — the annotation when written, otherwise the initializer's inferred type — and looked up after every narrower binding, so a local or component value of the same name still shadows them. An object literal is left untyped, since its value is a synthesized struct.

  An annotated file-scope `const RATE: number = 0.5` is now declared `Double`; it was `Int = 0.5`, which neither target accepts.

  The out-of-range timeline step message now names where the index came from — `option.timeline.currentIndex` (or `option.baseOption.timeline.currentIndex`) — instead of always saying `timelineIndex`.

- [#3276](https://github.com/pyreon/pyreon/pull/3276) [`49f9787`](https://github.com/pyreon/pyreon/commit/49f97872fd338519f91b7860643f77e757a224ba) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC narrows a nullable struct through a null compare on Swift. `(r: Range | null) => { if (r === null) {…} else { r.start } }` lowered to `if r == nil {…} else { r.start }`, a Swift type error (Swift never narrows an optional through a nil compare; Kotlin smart-casts). The optional-condition classifier now recognises `x === null` / `x !== null` on an optional identifier, the Swift `if` binds (`if let x`) on both polarities — swapping the bodies for `=== null` — and a narrowing ternary (`r === null ? '' : String(r.start)`) lowers to `r.map { r in … } ?? …`. The Kotlin emit is unchanged.

- [#3409](https://github.com/pyreon/pyreon/pull/3409) [`2eb07b2`](https://github.com/pyreon/pyreon/commit/2eb07b28dc0f64f5c65a809edc4ffcf2befe703f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Spreading an optional object now warns by name instead of emitting uncompilable code

  `{ a: "x", ...o }` where `o: Opts | undefined` lowered to Swift
  `{ var c = o; c.a = "x"; return c }()` — `c` is `Opts?`, so the member
  assignment and the return type both fail — and to Kotlin `o.copy(a = "x")`,
  which is rejected on a nullable receiver. TypeScript accepts the source
  (`{ ...undefined }` is legal and contributes nothing), so nothing upstream
  objected either, and the emit was **silent on both targets**.

  The first signal was therefore a swiftc/kotlinc gate, whose error names the
  generated Swift rather than the line that produced it. One such spread in a
  crossing chart file cost 35 compile failures across every chart suite before it
  was traced back.

  The emit is deliberately unchanged — this is a diagnostic, not a behaviour
  change. There is no honest fallback: JS says the spread contributes nothing
  when the source is nullish, but the emitted struct still needs every field, and
  the defaults for the ones the literal does not name are not knowable at that
  point. So the message names the binding and the remedy (build the object field
  by field: `field: o?.field ?? fallback`).

  `T | null` warns as well as `T | undefined`; a non-optional spread stays silent,
  which is the half that keeps this a diagnostic rather than noise.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The real-SDK gate now also compiles every crossing package's registry snippet
  (`defineStore`, `useQuery<T>`, `useForm`, `PyreonTableState`, …) against the real
  runtime — 37 of them. Those snippets were checked for warnings and typechecked
  against stubs, neither of which answers whether the runtime types they name
  exist with the signatures the emit uses.

  Also fixes the corpus walker, which excluded a directory literally named `Tests`
  while the real one is lowercase `tests` — so test fixtures were quietly in the
  compile set, and a fixture type named `Row` collides with an app's own `Row`.

- [#3750](https://github.com/pyreon/pyreon/pull/3750) [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC no longer emits per-file helper declarations that collide when two files share a Swift module or Kotlin package. `PyreonUrlState`, the number-string helper and the permissions environment key/CompositionLocal moved into the runtimes (stubs mirrored, parity-tested); synthesized `__ObjN` structs carry a per-module suffix. A `<PermissionsProvider>` with no readers in its file now compiles, and a bare `usePermissions()` no longer warns per file since the provider is app-wide.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New macOS-gated check: an emit exercising every canonical primitive is
  typechecked against the real iOS SDK AND the real runtime sources, with no stubs
  anywhere. Every other Swift gate substitutes stubs for `PyreonRuntime`, which is
  what lets them run on Linux and also what let `<Audio>` reference a type that
  existed only in a stub. ~8s; skips where Xcode is absent.

- [#3163](https://github.com/pyreon/pyreon/pull/3163) [`2a05853`](https://github.com/pyreon/pyreon/commit/2a05853c4e1e2e6a6c5b95b4fdbc7fbf8bf5c9f8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC inference-seeding fixes the charts engine surfaced: helper return types now reach the module-level inference contexts (a top-level helper's `const step = niceStep(...)` seeded unknown, so every type-gated lowering downstream went dark); local seeding falls back to the ANNOTATION when an initializer infers unknown; struct initializers coerce an Int-valued argument into a Float-typed field on BOTH targets (`Tick(value: i)` over a loop counter — neither Swift memberwise inits nor Kotlin named args widen); and every closure/handler body seeds BOTH inference contexts (two sites — the tick-handler and the returned-closure arrow — seeded only one, leaving closure locals invisible to type-gated lowerings; one site double-seeded with a leaking restore, now deduped). Annotated closure params also bind into the inference contexts (the reveal-closure shape: a param-typed receiver could not coerce its comparisons).

- [#3750](https://github.com/pyreon/pyreon/pull/3750) [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Schema-bearing native modules now compile TOGETHER. PMTC used to emit `PyreonSchemaError` (and `PyreonParseResult`) into every file that declared a schema, so two such files in one Xcode target or Gradle source set failed with `invalid redeclaration` / `Redeclaration` even though each compiled on its own. Both types now live in the native runtime (`PyreonSchema.swift` / `PyreonSchema.kt`) and are declared once. An app must link the updated `@pyreon/native-runtime-swift` / `-kotlin`; emitted code from this compiler no longer declares them.

  `Pet.safeParse(value)` now lowers when `value` holds a typed struct or data class (a signal read, a variable, a call), and when a typed value sits inside an object-literal argument. It is converted through the value's own `Codable` / `@Serializable` encoding by the new runtime helpers `pyreonSchemaInput` / `pyreonSchemaValue`. Previously the whole-value form did not compile, and the nested form compiled but rejected valid data.

  A schema's nested structs now follow a value/type rename: `PyreonZodSchema_BookValue_Author` instead of `PyreonZodSchema_Book_Author` beside `PyreonZodSchema_BookValue`.

  New: `validateSwiftFilesWithStubs` / `validateKotlinFiles` compile several emitted files as one module, the only check that can see a collision between files. `@pyreon/lathe`'s verify uses them when present and reports the result as `report.modules`; a failure there makes the report `broken`.

- [#3119](https://github.com/pyreon/pyreon/pull/3119) [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Stack align="stretch">` / `<Inline align="stretch">` now warn by name on
  native. Both emitters approximate `stretch` as `start` — a documented mapping
  that lived only in a comment — so children hug their content on device while the
  web build of the same source stretches them to fill. Diagnostic only; the emit
  is unchanged, since the approximation is still the best available mapping.

- [#3125](https://github.com/pyreon/pyreon/pull/3125) [`e224194`](https://github.com/pyreon/pyreon/commit/e224194a911b96d9a758edf86f53d38b87ec2052) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A struct is now selected by field names AND field types, not names alone.

  The emitters resolve an object literal or object type to a declared struct of
  the same shape, so a prop typed `{ id, text, done }` and the literal that builds
  it agree on one nominal type. That resolution keyed on field NAMES only and kept
  the first struct registered, so two declared types sharing a shape collapsed:

  ```ts
  type Px = { x: Double; y: Double }
  type Idx = { x: number; y: number }
  const i: Idx = { x: 1, y: 2 } // emitted Px(x: 1, y: 2)
  ```

  Silent where the field types coerce, and a hard `cannot convert value of type
  'Double' to expected argument type 'Int'` where they do not. It blocks any
  geometry code, where a point, an anchor, an offset and a tick position are all
  `{ x, y }`.

  The literal side derives its key from its own values and falls back to the
  name-only lookup whenever a value's type is not locally decidable, so this only
  ever adds a correct match. Both emitters share one `structShapeKey`, so they
  cannot disagree about which struct a shape resolves to.

- [#3059](https://github.com/pyreon/pyreon/pull/3059) [`20110e3`](https://github.com/pyreon/pyreon/commit/20110e389a3816098272d125be1ac8544fe65044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The query-client recognizer keyed on a function `@pyreon/query` does not export

  `[#3058](https://github.com/pyreon/pyreon/issues/3058)` made `<QueryClientProvider>` transparent on native and taught the
  compiler to drop the client binding. The binding it recognized was
  `createQueryClient()` — a name I made up. `@pyreon/query` re-exports the
  query-core class, so the real API is `new QueryClient()`.

  The recognizer pattern-matches call names and never resolves the import, so it
  cannot tell a real export from an invented one, and the test passed. A real app
  writing the documented `new QueryClient()` still got a junk `let client = ""`
  binding beside the transparent provider.

  Fixed to match the exported API, plus a spec that asserts the name against
  `@pyreon/query`'s own export list — the one check that can tell the difference.

- [#3767](https://github.com/pyreon/pyreon/pull/3767) [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep private session and preview HTML out of the PWA offline cache, remove the legacy runtime cache on activation, and normalize preview redirects before allowing same-origin paths. Public navigation caching now requires an explicit `Cache-Control: public` response.

  Bound generated webhook request bodies to 1 MiB by default, with a configurable `bodyLimit` enforced on both declared length and streamed bytes before authentication or dispatch. Refuse inherited property names when selecting webhook schemas and handlers.

  Preserve optional member-read types in native computed values, distinguish nested Swift structs by their complete typed shape, and emit explicitly annotated zero-argument value helpers as native functions. Flatten array spreads in WebView JSON payloads, including empty and nested spread fragments, and preserve sibling CSS declarations when tagged templates contain CSS escapes without a cooked JavaScript value. Align the native validation stubs with SwiftUI border overlays and Compose per-side padding.

- [#2999](https://github.com/pyreon/pyreon/pull/2999) [`b5bbce2`](https://github.com/pyreon/pyreon/commit/b5bbce23dcda3b05c17ba7a97eb596b97a10c2de) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<RouterLink>` emitted an unresolvable tag on both native targets

  `<RouterLink to="/x">` from `@pyreon/router` is the same concept as `<Link>` and
  carries the same prop, but it had no entry in either emitter's tag dispatch, so
  it fell through to the unknown-tag path:

  ```swift
  RouterLink(to: "/about") { … }   // no such type; the runtime ships PyreonLink
  ```

  It now maps to `PyreonLink` on both targets, which `<Link>` already did.

  Found by compiling every native-coverage registry snippet on real `swiftc`:
  9 of 31 did not build. The gate judges a package by TRANSFORM WARNINGS and never
  compiles the emit, so a warning-free uncompilable emit reads as "crosses".

  Also corrects the `@pyreon/styler` registry snippet, which used the call form
  `styled('div', {…})`. That is not the lowering shape — the parser requires a
  tagged template over a canonical primitive, and the call form fell through
  BEFORE the existing non-canonical warning, emitting `styled("div", …)` verbatim
  with no warning at all. The real shape emits `VStack` and typechecks.

  Registry snippets compiling on real swiftc: 22/31 → 24/31.

- [#2841](https://github.com/pyreon/pyreon/pull/2841) [`88fe476`](https://github.com/pyreon/pyreon/commit/88fe47672df01382e43a11df50adf579fac16a1a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix three ways the native type gate rejected correct code.

  **The permissions stub was the wrong kind.** `PyreonPermissions` is an
  `@Observable final class` at runtime but a `struct` in the validation stub.
  That is not cosmetic: the emit binds it through `@Environment` (read-only), so
  a struct cannot typecheck the mutators at all. It was also missing five
  members (`can` / `cannot` / `set` / `grant` / `revoke`) and the `granted`
  property, so `perms.grant("post.edit")` failed with _value of type
  'PyreonPermissions' has no member 'grant'_.

  **`perms.set(...)` emitted an assignment.** The `signal.set(v)` → `signal = v`
  lowering fired on any `.set(` with an identifier receiver unless the name sat
  in a hand-maintained exclusion list — a silent-hole generator: every binding
  whose `set` is a _real_ method has to be remembered, and a forgotten one emits
  `x = v` against a non-assignable receiver. Three had to be remembered
  (`useUrlState`, `syncedSignal`, and now `usePermissions`, found only because a
  stub-parity sweep happened to compile the call). Identifier receivers are now
  deny-by-default, keyed on the tracked signal/computed declarations, so the next
  one is correct without anyone noticing it exists. Member-expression receivers
  (`store.field.set(v)`) keep their previous behaviour.

  **`PyreonSyncedSignal.dispose` was missing from both stubs**, so a correct
  `s.dispose()` was rejected. This had left the stub/runtime parity gate red on
  `main`; it is fixed by mirroring the runtime rather than widening the ratchet,
  which is now six entries shorter.

  **`PyreonMachine` was the same class of defect, on iOS only.** It is an
  `@Observable final class` at runtime but a `struct` in the Swift stub, missing
  `can` / `nextEvents` / the `state` property / `transitions`. The Kotlin stub
  was already complete — so `m.can("GO")`, a documented member of the web
  `Machine` interface that `createMachine` lowers to this type, compiled on
  Android and failed on iOS from the same source. Mirroring the Swift stub takes
  the ratchet four entries lower.

  **The gate I added last week had the same blind spot it exists to catch.** It
  asked whether a runtime member was missing from the stub, but never whether a
  `KNOWN_NARROW` entry was _still_ narrow. A stale entry is not noise — it is a
  permanent hole, because it keeps excusing that member if someone later removes
  it from the stub. Fifteen were stale. The list is now **per-target**: sharing
  one set across Swift and Kotlin meant an entry could be stale on one and
  genuinely narrow on the other, which is precisely why nothing could tell them
  apart.

- [#3002](https://github.com/pyreon/pyreon/pull/3002) [`da12179`](https://github.com/pyreon/pyreon/commit/da12179167ebedb7058462e5261a4efc6b2d2435) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A component-body-only lowering now declines by NAME at module scope

  `createMachine` / `createI18n` / `syncedSignal` lower to native only inside a
  component body — they become a `remember {}` / an `@State`, which has no meaning
  at file scope, so their recognizers are unreachable from the module-scope walk.

  A module-scope declaration therefore fell through to the module-decl catch-all,
  which printed the call VERBATIM into Swift/Kotlin with zero diagnostics. The
  native build then failed naming a function the user never wrote in that
  language, with nothing pointing at the real problem — which was only ever the
  placement.

  The warning now says exactly that: the shape is right, the scope is not, move it
  into the component. A generic "unsupported" would send someone hunting for a
  missing feature that is in fact implemented one scope down.

- [#3308](https://github.com/pyreon/pyreon/pull/3308) [`44e0a17`](https://github.com/pyreon/pyreon/commit/44e0a17cc2d11e5ec19c5f34a64fd6a5452facc2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Android measure-time crash for a `<For>` under a vertical `<Scroll>` — a LazyColumn nested inside `Column(Modifier.verticalScroll())`, "measured with an infinity maximum height" — was warned about only when the `<For>` was a DIRECT child of the `<Scroll>`. One container down (`<Scroll><Stack><For/></Stack></Scroll>`) nests the identical LazyColumn under the identical scroller and throws the identical exception; depth is not something Compose consults. That shape crashed native-tasks' stats page on the emulator with no compile-time diagnostic, and the workaround comment on that page named this exact gap.

  The warning now walks the whole subtree — through `<Stack>`, `<Inline>`, fragments, any non-scrolling container — and stops at a nested `<Scroll>`, which is its own boundary: a `<For>` under it is that scroll's legitimate, unwrapped idiom, not the outer scroller's hazard. The emit is unchanged; only the silence is gone.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#2837](https://github.com/pyreon/pyreon/pull/2837) [`62417b9`](https://github.com/pyreon/pyreon/commit/62417b9cf49986e0d35f071a8ce562896eda6706) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the stub-narrower-than-runtime class with a derived gate

  A stub NARROWER than the runtime it mirrors rejects **correct** code. That is
  worse than a missed bug: it reports a failure that does not exist and sends
  an author to "fix" working code.

  It was found four separate times in one session — `PyreonShare` (stub had
  `url`; the runtime has four members), `PyreonHaptics` (one of three),
  `PyreonNotifications` (missing `requestPermission`), and the un-keyed `task`
  overload — each caught only because someone happened to compile a snippet
  that used the missing member. The documented trap is the SUPERSET stub, which
  masks breakage; this is the mirror image, and the two need opposite checks.

  The gate is **derived**, not a list: it reads every co-located and monolith
  runtime, and for every type the stubs already declare, asserts the stub
  carries each public member the runtime does. A member added to a runtime is
  covered the day it lands, with no test edit — the hand-written alternative is
  the shape this repo calls a silent-hole generator.

  Deliberately out of scope: types the stubs do not declare at all (a runtime
  with no stub may simply be unreachable from any emit, and requiring one would
  teach people to add empty stubs), and signatures (comparing parameter lists
  across two languages needs a real parser each; NAMES catch the whole observed
  class).

  The 53 existing gaps are recorded in a ratchet that may only shrink, rather
  than fixed in one pass — a stub with a WRONG signature masks breakage, which
  is the worse direction, so hand-writing 53 signatures blind would have traded
  a small problem for a larger one. Roughly half are platform delegate
  callbacks the emit never calls; the rest (`perms.grant(...)`,
  `machine.can(...)`, `i18n.locale`) are real refusals an author can hit today,
  and are now visible instead of latent.

  Bisect-verified: removing `canShare` from the Swift stub fails the gate
  naming exactly `PyreonShare.canShare`; restoring it passes.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/table` was crossing and the gate could not see it

  Its manifest has declared a `multiplatform.nativeFrontend` for
  `createTableState` all along, but the coverage registry carried no snippet — so
  the gate reported "native runtime ships" and the package read as
  native-runtime-only, with `useTable` cited as proof that table does not cross.

  `createTableState({ data, columns, pageSize })` lowers with ZERO warnings on
  both targets, emits `PyreonTableState<Row>`, and compiles on real swiftc and
  kotlinc. The registry now carries that snippet.

  The reverse-direction check added earlier only covered `web-first` entries, so a
  `native-container` entry could drift the same way — a declared frontend with
  nothing proving it. The gate now rejects that for ANY mechanism.

  `useTable` (the TanStack row model / faceting / virtual sizing) is still web,
  which is what the manifest always said.

- [#3677](https://github.com/pyreon/pyreon/pull/3677) [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition>` with separate enter/leave timing (`enterDuration`, `leaveDuration`, `enterEasing`, `leaveEasing`) now keeps its preset on iOS. The Swift emit hard-coded `AnyTransition.opacity` on both sides of `.asymmetric(insertion:removal:)`, so adding `enterDuration` to a `name="slideUp"` or `name="scale"` transition silently turned it into a fade on iOS while Android kept the slide or scale.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useUrlState`'s Kotlin emit called a router function that does not exist

  It emitted `PyreonUrlState(useRouter(), …)`, but `@pyreon/native-router-kotlin`
  ships `useNavigate` / `useParams` / `useLoaderData` and **no** `useRouter`. Every
  such app failed a real `gradle assembleDebug` with
  `Unresolved reference 'useRouter'`.

  It survived because the Kotlin STUB declared a `useRouter()` — a stub WIDER than
  the runtime, which is the failure mode a stub exists to prevent. Local checks,
  the compiler suite and the coverage gate all passed; only a device build could
  fail.

  The emit now reads `LocalPyreonRouter.current`, which is what the runtime's own
  hooks use, and the stub no longer declares the phantom function — so the same
  mistake now fails at stub level instead of on a device.

- [#3207](https://github.com/pyreon/pyreon/pull/3207) [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: an un-lowered `@pyreon/validation` adapter call is now DECLINED BY NAME instead of shipped broken

  Every schema recognizer keys on the INLINE argument — `zodSchema(z.object({ … }))`.
  The ordinary refactor of lifting the schema to its own const, `const base =
  z.string()` then `zodSchema(base)`, matches none of them.

  Declining is correct: synthesizing a native struct from an unresolved binding
  would be a guess. But the node then fell through to a VERBATIM emit, and `z` /
  `v` / `type` exist in neither Swift nor Kotlin — so the generated file failed to
  compile (`cannot find 'z' in scope`, `unresolved reference`) with nothing said at
  emit time. The compiler now warns naming the adapter, the binding, what will
  happen, and the fix.

  The existing spec asserting no struct is synthesized for this shape is the right
  invariant and is unchanged; it was simply silent about what got emitted instead.
  This is the missing half.

  Found by compiling all 103 shared-source fixtures across the tier2 emit suites
  against the real toolchains: 4 of 206 compiles failed with NO warning, and they
  were these two shapes. Those suites make almost no toolchain calls — 13 of 15
  files invoke no compiler at all — so a string assertion was the only thing
  standing between this and a user.

- [#3051](https://github.com/pyreon/pyreon/pull/3051) [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Importing a package's `/webview` bridge no longer warns that it is web-only

  The blanket web-only warning normalises an import to its package ROOT, so
  `import { buildCodeHostHtml } from '@pyreon/code/webview'` triggered it — and
  the warning's own text then told the user to _"consume on native via the
  `<WebView>` bridge subpath"_, which is exactly what they had just done.

  A warning that fires on its own recommended fix trains people to ignore it. The
  `/webview` subpath is the documented native bridge for a web-engine package
  (ProseMirror, CodeMirror, an elk/SVG layout), so importing it is
  correct usage and is now exempt. Importing the package ROOT still warns.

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

- Updated dependencies [[`bdd16e0`](https://github.com/pyreon/pyreon/commit/bdd16e0e3fb781e885a76c710981e1574ad24404), [`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`cdb8a24`](https://github.com/pyreon/pyreon/commit/cdb8a24d46e2c9b8e1ee0813df8ff6410647fb69), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`e83a9bf`](https://github.com/pyreon/pyreon/commit/e83a9bfd2ce0d1697ee25618ba01d9840a1e6415), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`5dca722`](https://github.com/pyreon/pyreon/commit/5dca72251796ddf410fbf68b27deb13d2e02f3f3), [`e2e40da`](https://github.com/pyreon/pyreon/commit/e2e40daf78fe0d6abb913849c87f2ba397aad873), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`524c7b1`](https://github.com/pyreon/pyreon/commit/524c7b14de914e3fa8b4e38228b342cc2ae8e589), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`fbb41d9`](https://github.com/pyreon/pyreon/commit/fbb41d9c02351d6986cc579034a3290d2b37cc2e), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`17596f4`](https://github.com/pyreon/pyreon/commit/17596f490812099db424e6dd93ffa37f10f3b332), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`812c47d`](https://github.com/pyreon/pyreon/commit/812c47df785ec793076d86ef32739f42c7e634e2), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`17c081a`](https://github.com/pyreon/pyreon/commit/17c081ac92da8e44b8e63c36df03586fec781c5e), [`a7bc895`](https://github.com/pyreon/pyreon/commit/a7bc89534d33ad9a530f3f30bda987c103545fc8), [`33b353b`](https://github.com/pyreon/pyreon/commit/33b353bad8b67b652ed4bf9bb77a23a6ae886fc2), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`f3816f2`](https://github.com/pyreon/pyreon/commit/f3816f278bcb43be8d4de6879778fa31dd2a4b76), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`7772578`](https://github.com/pyreon/pyreon/commit/7772578feeb1d87b4e82b8e2787d8fa0a3ab57c5), [`f727234`](https://github.com/pyreon/pyreon/commit/f727234bd092283eda846271710a5dc68384fb93), [`78de81b`](https://github.com/pyreon/pyreon/commit/78de81b21912f69aac06bd23825bcfd2fc104efb), [`8be3273`](https://github.com/pyreon/pyreon/commit/8be32737ba6dfaea2aeb170f091e47c4289c140c), [`185739d`](https://github.com/pyreon/pyreon/commit/185739d7a8c21f1ccd08e68717e948ba452a2c64), [`6f79b9d`](https://github.com/pyreon/pyreon/commit/6f79b9d8ed021ec4f069009b95e26cb1a647d922), [`f29f70a`](https://github.com/pyreon/pyreon/commit/f29f70aa97c34dbd50ff7a20e8c7c3c93046ed8a), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c50c972`](https://github.com/pyreon/pyreon/commit/c50c9729bc052cb31b612a4a538521580ecd2212), [`78e6bd0`](https://github.com/pyreon/pyreon/commit/78e6bd0dad0a92bdd939eda4f1708787ce1291db), [`bd76a4a`](https://github.com/pyreon/pyreon/commit/bd76a4ac437a0b7c6dd5bc4495ef2a7573f3afe5), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7), [`b57c99f`](https://github.com/pyreon/pyreon/commit/b57c99fab1b1bcb9f8351861babd634282653d27), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`6599ad9`](https://github.com/pyreon/pyreon/commit/6599ad9b15b81f1044669f272e557f6164a4354a), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`7da8b03`](https://github.com/pyreon/pyreon/commit/7da8b0396282e327630083826fb9b754b5cf7769), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`9f271ae`](https://github.com/pyreon/pyreon/commit/9f271aeb2c28c58a04d443c945d30c8114a355ff), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e669817`](https://github.com/pyreon/pyreon/commit/e6698175ffe21651057be52086b2706177e854d0), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`dd72331`](https://github.com/pyreon/pyreon/commit/dd7233126295c7faac03c170a9c90b04d14d92cc), [`d4e3a2f`](https://github.com/pyreon/pyreon/commit/d4e3a2ff77159bdfffb386313c4a7854fd07f7dd), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`0295aaa`](https://github.com/pyreon/pyreon/commit/0295aaaac118b3f8716a09b2549179be3110e8a0), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`c6b2fb6`](https://github.com/pyreon/pyreon/commit/c6b2fb6de327d70f4538e8e46ef06424f478b827), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`2930393`](https://github.com/pyreon/pyreon/commit/29303935bebca3bac86a4a9b125b6dc648a1ee37), [`0f0cc85`](https://github.com/pyreon/pyreon/commit/0f0cc85ab42bd0dfa6ee04a48b3b7c5b38d7b6a0), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`2d34a98`](https://github.com/pyreon/pyreon/commit/2d34a98fa5dd90cc957822b4d5f1bfe9992a18c4), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`7da8b03`](https://github.com/pyreon/pyreon/commit/7da8b0396282e327630083826fb9b754b5cf7769), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`bbf1800`](https://github.com/pyreon/pyreon/commit/bbf18000b9de9ee96b2044a2ad32aa42cf863c70), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`559e5f7`](https://github.com/pyreon/pyreon/commit/559e5f769d00d51c135399ed901fde4484009bd8), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`a89478f`](https://github.com/pyreon/pyreon/commit/a89478f3043fdc1a7eeb83215102c17570acfe90), [`ee4c24d`](https://github.com/pyreon/pyreon/commit/ee4c24db934d6d2d5d27b74c545c6b8dc2cb1ccb), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`fe4e196`](https://github.com/pyreon/pyreon/commit/fe4e1968d2ce95b17a576179bf6a3b6e3100b871), [`7e489de`](https://github.com/pyreon/pyreon/commit/7e489de122f59b4e4e8db032a61a254ed0e10019), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`74e9151`](https://github.com/pyreon/pyreon/commit/74e9151bd2ee24171e3239f0e187842521c0e582), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`c19fb0d`](https://github.com/pyreon/pyreon/commit/c19fb0d9ca1b5457ecefd9e4d99473214468dfec), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`52b0b60`](https://github.com/pyreon/pyreon/commit/52b0b60e4a7739b8811aeaa75425326e59630ae6), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`d3fa2c6`](https://github.com/pyreon/pyreon/commit/d3fa2c6275d6648a8aff13c6638cf203c6694db9), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`2b8533b`](https://github.com/pyreon/pyreon/commit/2b8533b8cf2aeff2c5814e85d98454a16389dc60), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`a01e106`](https://github.com/pyreon/pyreon/commit/a01e106993cb2fde0d5ed6576fbff1c81b99c123), [`b6cda55`](https://github.com/pyreon/pyreon/commit/b6cda55a3af5bead39df51c2e4c3691c4c88f52d), [`8429598`](https://github.com/pyreon/pyreon/commit/8429598bb4a77cc4e5821191de6078002a5169bd), [`a8a7c86`](https://github.com/pyreon/pyreon/commit/a8a7c8616aa3a84cbfbaf6f74f4ec7803e3aa326), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`1517cce`](https://github.com/pyreon/pyreon/commit/1517cce174aa483890d34a93ca89a2b0ce58ea8d), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`e00f2a5`](https://github.com/pyreon/pyreon/commit/e00f2a5d24336c7dba6aa9752f6fe4766d924a49), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`725988f`](https://github.com/pyreon/pyreon/commit/725988fb737a586ef6440a78dea10cb39f869f04), [`1289bf1`](https://github.com/pyreon/pyreon/commit/1289bf16d01ec37098dba0971d71fe1680415cc1), [`4e8a34d`](https://github.com/pyreon/pyreon/commit/4e8a34d62a644b7449f62ff853853a96812b2170), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`ae94355`](https://github.com/pyreon/pyreon/commit/ae94355b40dc371a558c7d923eee646c20148a62), [`345493a`](https://github.com/pyreon/pyreon/commit/345493ab036b4d96e32019706853e9c72fbc65fd), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`4821127`](https://github.com/pyreon/pyreon/commit/4821127fae2908e110346343b107c02b1f1b44a9), [`d160664`](https://github.com/pyreon/pyreon/commit/d16066489fa4fb9bdb5ea4727816394a5d4477b2), [`b062eb6`](https://github.com/pyreon/pyreon/commit/b062eb6576e221bb0e02dce520a2b21f855e55fc), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`33388e8`](https://github.com/pyreon/pyreon/commit/33388e8ded998f953e864ed863e0bff42de2ac8f), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`fd14415`](https://github.com/pyreon/pyreon/commit/fd1441504ea02a96acfcbfb3950a036cbbdae6c7), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`ea63aa6`](https://github.com/pyreon/pyreon/commit/ea63aa659d52a1ebec8daf088b7a7d737658c9ad), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`08f4356`](https://github.com/pyreon/pyreon/commit/08f4356efd8fe17fb1b443d24af2a3ce834acdc5), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5f59c0e`](https://github.com/pyreon/pyreon/commit/5f59c0e4e0efe5e122719276696f23b2e888d201), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`a370824`](https://github.com/pyreon/pyreon/commit/a370824dabd0af7a9543c6a986ecf0ef252eb7a5), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`ec0a2cb`](https://github.com/pyreon/pyreon/commit/ec0a2cb240ae3f2f13508b44b00d4dafce4b1733), [`55699c3`](https://github.com/pyreon/pyreon/commit/55699c3ee3c0381679c65d9de087747e7f591f85), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc)]:
  - @pyreon/compiler@0.52.0
  - @pyreon/charts@0.52.0

## 0.51.0

### Minor Changes

- `useFieldArray` lowers to native on both targets — dynamic form lists with (9590027)
  stable keys, device-proven.

  - **Runtimes**: `PyreonFieldArray` (Swift `@Observable` / Kotlin
    `SnapshotStateList`) mirrors the web `@pyreon/form` surface one-for-one:
    `items` (keyed rows), `length`, `append`, `prepend`, `insert`, `remove`,
    `update`, `move`, `swap`, `replace`, `values`. Keys are monotone and never
    reused — a removal never re-keys survivors (row identity/focus survives),
    `replace` always re-keys. Byte-aligned contract suites on both platforms.
  - **Compiler**: `useFieldArray(['a'])` lowers on both targets (String-
    specialized v1 — the PMTC form vocabulary is String-typed; initial must be
    an array literal, the useWebSocket literal rule). The load-bearing seam is
    the ACCESSOR UNWRAP: on web `tags.items()` / `tags.length()` /
    `item.value()` are signal calls, natively they are properties — the emit
    strips the parens (For-item params tracked through
    `<For each={tags.items()} by={i => i.key}>`, which lowers to
    `ForEach(tags.items, id: \.key)` / `items(tags.items, key = { it.key })`),
    and the validate stubs mirror the property shape so a paren-keeping emit
    fails both toolchain gates by construction. `move` emits with Swift labels
    (`move(from:to:)`).

  Device-proven in router-demo on both platforms (add renders the row,
  remove-first drops exactly row 0 with the survivor still rendered, count
  tracks length) and bisect-verified by no-oping the runtime `remove()` on
  both.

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

- `<Transition>` gains configurable `duration` (ms, static literal) + `easing` (9154c8a)
  (`linear | ease-in | ease-out | ease-in-out`) on both native targets:
  `.animation(.linear(duration: 2.5), value:)` on SwiftUI,
  `AnimatedVisibility(enter/exit = fadeIn/fadeOut(tween(ms, easing)))` on
  Compose, with the CSS easings mapped to the canonical curves. Absent props
  emit byte-identically to the previous default shape (spec-locked); a
  non-literal duration warns + falls back. The CLI's conditional-import table
  learns the animation sub-package symbols (fadeIn/fadeOut/tween/easings) —
  the stub-masked-symbol class, caught by the real gradle build.

### Patch Changes

- `useAppState()` now observes the real app lifecycle with zero wiring — the third member of the never-wired class. Swift: the emit calls `PyreonAppState.start()` from `.onAppear` on the stable host (the UIApplication notification observers existed from inception; nothing called them). Kotlin: `rememberPyreonAppState()` installs a `LifecycleEventObserver` on the hosting Activity for the composable's lifetime (ON_RESUME/ON_PAUSE/ON_STOP → active/inactive/background). Both containers gain a sticky `wasBackgrounded` flag — the device-assertable end-state a frozen container can never reach. (a8c9fab)
- Add asymmetric enter/leave transition timing, and give the numeric timing vocabulary a web implementation it never had. (b315e7a)

  `<Transition>` gains `enterDuration` / `leaveDuration` (and `enterEasing` / `leaveEasing`), each falling back to the symmetric `duration` / `easing`. "Quick in, slow out" is the common real shape and had no expression on any target before this.

  - **Web (`@pyreon/kinetic`)**: `duration` / `easing` were never typed at all, so the numeric timing both native targets had honoured since the config arc was silently ignored in a browser — one shared source animating over 2.5s on a phone and over the CSS default on the web. `TransitionProps` now carries the timing vocabulary and synthesizes the CSS shorthand from it; an explicit `enterTransition` / `leaveTransition` still wins, so nothing that already worked changes.
  - **Swift**: lowers to `.transition(.asymmetric(insertion:removal:))` with a per-side `AnyTransition.animation(_:)`. The symmetric shape is untouched, byte for byte.
  - **Compose**: separate `fadeIn` / `fadeOut` tween specs.

  Also brings the Swift `AnyTransition` validation stub up to the real SwiftUI surface (`asymmetric` and the per-side `animation(_:)` were missing), which failed an emit the real SDK accepts.

- Fix three emit bugs that made the natural session-rehydration and form-submit shapes uncompilable on both native targets. (66b1a18)

  - **Service method returns are now typed.** `SERVICE_OPTIONAL_FIELDS` typed member reads on the service containers but nothing typed their METHOD returns, so `const token = secrets.read('k')` inferred as unknown and the optional-condition lowering never fired: `if (token)` emitted a bare optional as the condition, which swiftc rejects ("optional type 'String?' cannot be used as a boolean") and kotlinc rejects ("condition type mismatch"). A new `SERVICE_METHOD_RETURNS` table types `secureStorage.read` as `string | null`.
  - **Swift lowers a bare-identifier optional condition to the `if let` BINDING**, not just a nil-test. `if token != nil` leaves the then-body reading `String?` where `String` is expected, so the rehydrate shape `if (token) { auth.signInSucceeded({ name: token }) }` still failed on the argument. The then-body now emits with the local narrowed to its unwrapped type. Kotlin needs no twin — it smart-casts a val local by language rule — but its emitter narrows the same way so type-dependent emits agree.
  - **`onSubmit: (values) => values.username` now lowers to the dictionary lookup.** `PyreonForm` hands the callback a string-keyed map, and the identical rewrite already existed for `form.values().username`; the submit parameter was missing it, so the member access passed through verbatim and compiled on neither target. Hidden because every gated app named the parameter `_values` and never read a field off it.

  Also brings the Swift `PyreonForm` validation stub up to the real runtime's surface (`values`, `touched`, `setFieldValue`, `validateField`, `validateAll`, `isValid`, `reset` were missing), which was failing form shapes the real toolchain accepts — the subset-stub-manufactures-failures half of the stub-fidelity rule.

- Fix two Compose layout bugs in the `@pyreon/coolgrid` `<Col>` lowering, both found by measuring real geometry on a device. (55cca94)

  - **A column span now lowers to RowScope `Modifier.weight(size)`, not `fillMaxWidth(size/12f)`.** A Compose `Row` measures each child against the REMAINING width, so fractional fills compound: a 3/12 column followed by a 9/12 column laid out as 25% + 56%, and the row never added up. `weight(3f)` + `weight(9f)` divides the row exactly — which is what a twelve-column grid means, and what the Swift twin's `containerRelativeFrame(count:span:)` did all along.
  - **A `<Col>`'s `data-testid` now rides the SIZED node.** It was landing on the inner stack while the width lived on the wrapper `Box`, so the tagged node hugged its glyph — a 3/12 column measured 7.2dp of a 308dp row — and the column's real geometry was unaddressable, hence unassertable. Same class as the earlier `<Link>` identifier drop. Swift never had the split; it puts the identifier and the span on one node.

  Both were invisible to the emit tests, which asserted the old `fillMaxWidth` string and passed throughout — a compile-level assertion can only confirm that the code agrees with itself. The emit tests are updated to the corrected truth and a new one locks the identifier onto the weighted node (exactly once, so `onNodeWithTag` stays unambiguous).

- Fix two PMTC emit bugs that made `<Modal>` non-functional and `<Link>` (f9b8abc)
  unassertable on iOS, and close the capability matrix's Core-UI row.

  Both bugs emitted **valid Swift that `swiftc -typecheck`ed clean**, which is
  exactly the class R1-R3 cannot see. They were found by the established method —
  write the code an author would actually write, then run it on a device.

  **`<Modal>` never presented on iOS.** The emit anchored `.sheet(isPresented:)`
  to an `EmptyView()` host. `EmptyView` contributes nothing to the render tree, so
  there is no view for SwiftUI to attach the presentation to and the modifier is
  silently inert. An XCUITest accessibility dump after tapping the open button
  showed no sheet, no dialog and no modal body anywhere in the hierarchy. Now
  anchored to a zero-sized `Color.clear`, which is a real view and therefore a
  valid presentation anchor, with `.frame(width: 0, height: 0)` keeping it
  layout-neutral so no surrounding stack shifts.

  This was iOS-only. Compose reaches `<Modal>` by a different mechanism —
  `if (open) { Dialog(onDismissRequest = …) { … } }`, a conditionally-composed
  real node with no anchoring requirement — so the Kotlin emit was already correct
  and is unchanged. Same family as the documented `<Inline>` asymmetry (a
  shrinking SwiftUI HStack vs a non-wrapping Compose Row): when the two targets
  reach a primitive through different mechanisms, only a per-target device check
  settles it.

  **`<Link>` dropped its `data-testid`.** `<Link>` is a special-case emitter that
  builds `PyreonLink(...) { ... }` and returns BEFORE the generic modifier tail
  where `data-testid` becomes `.accessibilityIdentifier` / `Modifier.testTag`. The
  identifier was silently discarded, so the element could not be selected by
  XCUITest or `onNodeWithTag` at all — it was structurally _unassertable_, which is
  the likeliest reason it sat in the matrix's "not individually asserted" list. You
  cannot assert on an element you cannot select. Fixed on both backends; Swift also
  emits `.accessibilityElement(children: .contain)` because `PyreonLink` wraps its
  label and SwiftUI flattens a plain wrapper out of the accessibility tree (the
  same trap already documented for `VStack`/`ScrollView`). `.contain` rather than
  `.combine` keeps the child label individually queryable. A Link with no
  `data-testid` emits byte-identically to before.

  **Core-UI row closed (0.8 → 0.95, +1.5 weighted points, ≈52% → ≈54%).** The four
  primitives the row itself named as gaps — Modal/Toggle/Scroll/Link — are now
  device-asserted on a real simulator: Toggle flips an observable text, Modal
  presents and dismisses a sheet body, Scroll's container is queryable with its
  child still individually queryable, and Link navigates through `PyreonLink`. The
  row keeps 0.05 rather than claiming 1.0: `Layer`/`Spacer`/`Heading` have no
  dedicated behavioural assertion, and the four new assertions are iOS-only (the
  Compose halves emit and typecheck; the Android device assertions are follow-ups).

  Bisect-verified at the device layer, both fixes, with restore: reverting the
  Modal host to `EmptyView()` failed `test_modalPresentsAndDismisses`; reverting
  the Link identifier emit failed `test_linkNavigatesToAbout`; restored, both pass.
  Full suites green — counter-ios 22 tests / 0 failures, router-demo-ios 4 / 0.

- The flagship device-proven example used native-only idioms and a wrong import. (fc58ea0)

  `examples/native-counter-ios/src/Counter.tsx` — the kitchen-sink example with 19
  passing XCUITests — does not typecheck. Measured: 40 TypeScript errors. It
  compiles for native anyway because PMTC matches component and hook NAMES and
  never resolves imports, and this example is one of four with no typechecked web
  sibling, so nothing caught any of it.

  Four independent problems, all fixed here:

  - `onMount` was imported from `@pyreon/reactivity`, which does not export it;
    it lives in `@pyreon/core`. A second wrong import in the same file, the
    sibling of the `useDatabase`-from-`@pyreon/primitives` one.
  - `Button`, `Stack`, `Inline` and `Press` were used but never imported —
    33 of the 40 errors.
  - `<VStack>` is a SwiftUI name, not one of the 15 canonical primitives. It
    lowers correctly (`VStack` on Swift, `Column` on Kotlin) but has no web
    equivalent and is exported from nowhere, so its presence made the file
    native-only by construction.
  - `onClick` is not the canonical prop; the primitives take `onPress`.
    `ButtonProps` rejects `onClick` outright.

  SAFE BY PROOF, not by inspection: the emitted Swift and Kotlin are BYTE-IDENTICAL
  before and after, verified per target. Identical bytes cannot behave differently
  on a device, so the 19 XCUITests cannot regress — and the full device suite was
  run to confirm rather than assumed.

  This takes the file from 40 errors to 8, as measured when the change was
  written. NOTE the before-count has since shifted: main added a geolocation
  `Locate` button (#2570) that also used `onClick`, which this change converts
  too, so the exact starting number is now higher by at least one. The RESIDUAL is
  what matters and it is enumerated below; it was not re-measured after the
  rebase, and the number above is left as originally measured rather than silently
  updated to a guess.

  The remainder are NOT example bugs and are deliberately left:

  - `rocketstyle({ component })` is missing the required `name` (2).
  - `<Press onLongPress>` without `onPress`, which `PressProps` requires (1) —
    arguably too strict for a long-press-only target, but that is an API
    decision, not an example fix.
  - A reactive accessor among MULTIPLE children (5). That one is a framework
    type asymmetry, not this file's fault: the JSX runtime types children as
    `VNodeChild | VNodeChild[]`, while the primitives' `ChildrenProp` is bare
    `VNodeChild`, whose array arm is `VNodeChildAtom[]` — atoms only. So an
    accessor is legal as a SOLE child and rejected among multiple, making
    `<Text>Count: {count}</Text>` fail on the canonical primitives while the
    identical shape on a `<div>` compiles. Widening `ChildrenProp` to match the
    runtime was tried and REVERTED: it breaks 11 internal `h()` call sites in
    the primitives' own web implementations, so the narrow type is load-bearing
    there and this needs a considered change rather than a one-line widening.

  The example is not yet typecheck-clean, and this change does not add a typecheck
  script claiming it is. Giving `counter` / `finance` / `analytics` / `viz`
  typechecked web siblings remains the gate that would have caught all of this at
  author time.

- Maps/geolocation reaches a BEHAVIORAL R4 on iOS — the matrix row's first non-zero score. (84f1d67)

  The row read "R2 runtimes; no device test", which understated it: a device test
  alone could never have raised it. Three defects were stacked underneath, each
  found only by writing the code an author would actually write.

  1. No web half at all — `import { useGeolocation } from '@pyreon/hooks'` did
     not resolve, so the hook was native-only in practice (#2567).
  2. `geo.start()` did not build on Android — Swift's is 0-arg, Kotlin's took a
     host closure. `native-counter-android` compiles the SAME `Counter.tsx`, so
     geolocation could not be added to the shared counter at all (#2569).
  3. An interpolated `Double?` rendered `Optional(37.3349)` instead of the
     value (#2566).

  Only the third would have been visible from the test. The first two would have
  made writing it impossible.

  The assertion is behavioral, not does-not-crash: it reads the RENDERED
  coordinate, which requires the whole chain to have executed on-device — tap →
  real CLLocationManager watch → CoreLocation fix → @Observable update → SwiftUI
  re-render. That is a stronger claim than the biometric gate's denied-path proof,
  which only shows an async handler completing.

  Deterministic via `simctl privacy … grant location` + `simctl location … set`,
  so there is no permission dialog and no waiting on real GPS.

  BISECT-VERIFIED at the device level, which matters because a green UI test is
  exactly the kind of signal that passes for the wrong reason: injecting London
  (51.5074) makes it FAIL after polling 25s; restoring 37.3349 makes it pass. It
  genuinely reads the injected fix.

  It also PINS the optional-render fix — the assertion is an exact prefix, so a
  regression to `Optional(…)` fails it, and the failure message distinguishes that
  case from "the watch never delivered a fix".

  One gotcha worth recording: `NSLocationWhenInUseUsageDescription` had to go in
  `project.yml`, not `ios/Info.plist`. xcodegen's default merge STRIPS fields it
  does not know about, so a plist edit is erased on the next generate — and iOS
  refuses the authorization request SILENTLY without it (no prompt, no error, a
  watch that never fires).

  Full device suite 19/19 (the pre-existing 18 undisturbed).

- `geo.start()` compiled on iOS and web and failed to build on Android. (ed5eff8)

  Swift's `PyreonGeolocation.start()` is 0-arg. Kotlin's only overload took a host
  closure — `start(register: (GeolocationHandlers) -> (() -> Unit))` — because
  taking a real location source would drag the Android SDK into a file that must
  stay stub-verifiable. So the SAME source built for two targets and not the
  third, silently, with no warning: the documented "OkHttp-for-WebSocket
  asymmetry".

  That was not academic. `native-counter-android` compiles the SAME `Counter.tsx`
  as `native-counter-ios`, so geolocation could not be added to the shared counter
  example at all — which is why the maps/geolocation matrix row could not be
  raised by a device test even with the runtimes present and the harness working.

  Closed with the seam this runtime already uses twice: a registry plus an
  `installDefault…` guard that only fills an EMPTY slot, mirroring
  `PyreonStorageRegistry` / `installDefaultStorageBackend`. An app that chose its
  own source in `Application.onCreate` is never overwritten.

  The Android-SDK half lives in its own file (`PyreonGeolocationAndroid.kt`).
  That is a gate decision, not a style one: `run-kotlin-tests.ts` EXECUTES only
  modules importing no `android.*` / `androidx.*` / `kotlinx.*`, so folding it
  into the core would silently drop the whole class out of the executing test set
  — the same split already used by `PyreonDatabaseAndroid` and
  `PyreonStorageAndroid`.

  With no source installed, the 0-arg `start()` fails LOUDLY through the same
  error channel a denial takes. A silent no-op would leave `latitude` null forever
  — indistinguishable from "no fix yet", the harder bug to diagnose — so the error
  names the wiring call instead.

  Uses the platform `LocationManager` rather than Play Services'
  `FusedLocationProviderClient`: fused lives in a separate Google dependency this
  runtime does not take, and taking it would force it on every consumer. An app
  wanting fused assigns `PyreonGeolocationRegistry.source` with its own
  implementation — which is what the seam is for. `applicationContext` is used
  internally so a rotated-away Activity is never retained by a running watch, and
  `hasAccuracy()` guards the platform's 0.0 sentinel rather than reporting it as a
  real 0-metre fix.

  The kotlinc stub now mirrors BOTH overloads. Mirroring only the 0-arg one would
  be a SUBSET stub, which manufactures failures for the closure form exactly as an
  over-strict `PyreonPermissions` stub rejected correct code.

  Bisect-verified: reverting the stub reproduces `unresolved reference 'start'` —
  the literal Android build failure. Full compiler suite 245 files / 2501 tests;
  Kotlin runtime smoke tests 8/8; duplicate-declaration gate clean across 87
  top-level declarations.

- A form `onSubmit` that references the form ITSELF — `onSubmit: () => form.setFieldValue('note', '')`, the "clear the field after submit" idiom — now compiles on Android. The Kotlin emit passed `onSubmit` as a constructor argument inside `remember { PyreonForm(…) }`, making the handler body a self-reference in the form's own initializer (`unresolved reference 'form'`), so the shape built on iOS and failed to compile on Android. The emit now assigns `form.onSubmit` after the declaration — mirroring what Swift already did from `.onAppear` — and `PyreonForm.onSubmit` becomes a settable `var`. (8f3b127)
- Fix `emitKotlinToggle` silently dropping `data-testid` — the `<Link>` bug's (9a963f0)
  Toggle sibling. The special-case emitter returned before the generic modifier
  tail, so a `<Toggle data-testid>` emitted a Compose `Switch` with no
  `Modifier.testTag`, making the element unselectable by `onNodeWithTag` at
  all (the Swift half already chained its modifiers). A Toggle without
  `data-testid` emits byte-identically to before. The kotlinc validate stub's
  `Switch` also gains the `modifier` param the real Material signature has —
  its absence made the stub a subset that rejected the corrected (valid) emit.

  Device-bisect-verified on a real emulator: reverting the emit makes the new
  Compose instrumented assertion fail with `could not find … TestTag =
  'core-toggle'`; restored, counter-android runs 19/19.

- Device-assert `accessibilityLabel` on Android — it had no coverage at all. (624a51e)

  The cross-platform prop lowers per target: iOS `.accessibilityLabel(...)`,
  Android `Modifier.semantics { contentDescription = … }`. iOS has asserted its
  half on-device since the a11y pass. Android asserted nothing — the counter's
  instrumented test file contained no content-description query at all — so the
  Compose lowering was emit-locked only, and the matrix said so (0.15, "the
  Android side not device-asserted here").

  The new assertion is differentiating rather than merely present: it finds the
  node BY THE LABEL and asserts its text is the glyph "●", which pins the
  semantics block to the element the author annotated. Asserting only that some
  node carries the description would pass if the block landed on a wrapper, a
  sibling, or an empty spacer.

  Matrix: accessibility 0.15 → 0.3 — label lowering proven on both platforms;
  `accessibilityHidden`, roles, focus order and live announcements remain
  unproven on either.

- Summing a column in a loop now compiles. `let acc = 0` followed by `acc += it.price` over a Double column did not typecheck on EITHER target — `var acc = 0` is Int — and there was no way to write it correctly, since `0.0` is `Number.isInteger` and reads as an integer literal too; the only workaround was to abandon the loop for `reduce`. An integer-seeded local is now widened to Double when the function provably writes it a fractional value, mirroring what `widenFloatSignals` already did for `signal(0)` and `refineReduceSeedFloats` for a reduce seed. Two halves were needed: marking the literal makes the emitters print `0.0`, but `inferType` ignored the marker and still typed the expression from the value, so the digits changed and the emitted `-> Int` return type did not. Additive — an integer accumulator is untouched on both targets. (a52b032)
- Component-scope flat array destructure (`const [a, b] = xs()`) now lowers on (7955d7e)
  both native targets — it was the last silent destructure drop. The declaration
  fell through the parser's name-based bail (an ArrayPattern id has no `.name`)
  and vanished with zero warnings, so the emitted Swift/Kotlin referenced
  `a`/`b` unbound and failed the platform compiler with "cannot find 'a' in
  scope" while the transform reported success. Function/computed-body array
  destructure already lowered; only the component-body form was affected.

  The lowering mirrors the component-level object arm: a synthetic container
  const (`__pyDestrN = xs()`) plus per-element index aliases (`a` →
  `__pyDestrN[0]`), the exact IR of the documented explicit-index shape
  (`xs()[0]`), so emit and type inference ride a proven path on both targets.

  Non-simple patterns — holes (`[, b]`), rest (`[...r]`), defaults (`[a = 1]`),
  nested — now fail with a NAMED warning at component scope, and the same loud
  residual covers non-simple component-level OBJECT patterns, which previously
  also vanished silently. The declaration is skipped whole, never half-bound.

  Regression-locked in `native-array-destructure-component-scope.test.ts`
  (emit-shape both targets + real `swiftc -typecheck` + real `kotlinc`),
  bisect-verified: reverting the parse arm fails 6/7 specs with the exact
  `cannot find 'a' in scope` typecheck error.

- `attrs(Text)` — the form the library actually exposes — emitted uncompilable (eec2612)
  native code.

  `@pyreon/attrs` is documented as `attrs(component)` chainable: in its own docs,
  in CLAUDE.md, and in the multiplatform styling table. The native parser
  accepted only `attrs({ component: Base })`, a config-object shape the runtime
  does not require and no document showed.

  The documented form fell through to the generic emit —
  `private let Label = attrs(Text).attrs(__Obj0(…))` — and there is no `attrs`
  function in Swift or Kotlin, so the native build failed with "cannot find
  'attrs' in scope". Nothing warned. Anyone following the documented API got
  uncompilable output; only someone who had read the COMPILER's internal
  doc-comment would have written the shape that worked.

  Fixed by accepting both forms rather than warning that the documented API is
  unsupported: when the implementation and a reasonable documented API disagree,
  the implementation is what should move. Both now lower identically, and a test
  asserts they produce byte-identical emits so they cannot drift apart. The
  existing non-primitive-base warning still fires in the bare form.

- PMTC no longer accepts `attrs(Base)`, a call shape `@pyreon/attrs` rejects at runtime. The signature is `attrs({ name, component })`; the bare form throws `Parameter \`component\` is missing in params!` at mount, so a shared source using it compiled clean on iOS and Android and rendered a blank page in the browser. The compiler had been taught to accept it on the strength of a comment claiming the bare form was "the form the library actually exposes, per its own docs" — the README and manifest have always shown the options object, and the belief traces to a prose shorthand in a capability line being read as a call signature. The bare form is now refused with a named warning that carries the corrected call, so the three targets fail consistently rather than two of them silently succeeding. (d478d14)
- A bare reference to a zero-arg function in text/child position — `const shout = () => raw().toUpperCase()` used as `<Text>{shout}</Text>` — is now CALLED on both native targets, matching the inline `{() => shout()}` form and what Pyreon renders on web. Previously it emitted the function itself: Kotlin failed to compile (`function invocation 'shout()' expected`) while Swift only warned and rendered a debug description, so one shared source built on iOS and did not build on Android. A bare SIGNAL child (`{raw}`) was always correct, which is what made the gap invisible. Scoped to text/child position and arity zero — a reference in prop position (`onPress={handler}`) stays a reference. (0f0f8ad)
- Lock the headline multiplatform claim: all 15 canonical primitives type-check (624a51e)
  on both targets.

  "All 15 canonical primitives map to both targets" is what the four-layer
  shared-code model rests on. It was locked at the emit-STRING level
  (`canonical-primitives.test.ts` asserts the SwiftUI/Compose names) and by
  fixtures exercising some of them — but nothing compiled all fifteen and asked
  whether the result type-checks on both platforms.

  That distinction has mattered repeatedly here: `useDatabase` emitted Swift
  without argument labels for months, `db.insert` lowered a record to a tuple,
  and four of the eight documented control-flow components reproduce their tag
  verbatim. Each looked fine as a string.

  Audited: all 15 pass, both targets, zero warnings, with realistic prop usage
  (a bare tag can lower while its documented props are dropped). So this is a
  regression guard for a working contract rather than a ratchet over debt — and
  the count itself is asserted, so the list cannot shrink into passing by testing
  less.

- `useClipboard()` had no type-gate coverage on either target. (0734f52)

  The emit was fine, but neither `swift-stubs.ts` nor `kotlin-stubs.ts` declared
  `PyreonClipboard` — so the per-fixture type gate could not compile a clipboard
  app at all. Every attempt died on `cannot find 'PyreonClipboard' in scope`
  before it could say anything about the emit, which is indistinguishable from
  "the gate has no opinion", and was.

  That is the same blind spot that hid `useDatabase`'s missing Swift argument
  labels (#2514): a capability whose emit is never type-checked is a capability
  whose emit is unverified, however clean the string looks. The gate's coverage
  is only as wide as its stub table, and nothing tracked which hooks sat outside
  it.

  Both stubs mirror the REAL surface rather than being convenient: `copy` takes
  no argument label on Swift, `copied` is read-only on both, and the Kotlin
  constructor takes `(Context, CoroutineScope)` — the shape the emit hoists and
  injects. Two tests assert the stubs REJECT a write to the read-only `copied`,
  so they are load-bearing rather than decorative.

  Auditing the rest found NINE more shipped runtime types missing from one stub
  file each — Geolocation, MapState, Payments, PushNotifications and WebSocket
  have no Swift stub; Haptics, Linking, Notifications and Share have no Kotlin
  one. Clipboard was one of ten. That is the mechanism behind a recurring
  pattern here: emit bugs reaching the DEVICE gate (minutes of CI, or a nightly)
  when a per-fixture type-check (seconds) should have caught them.

  A ratchet now locks it. `stub-coverage-ratchet.test.ts` enumerates every
  `Pyreon*` type the emitters construct, keeps the real framework ones (a
  same-named runtime source file exists — a structural discriminator, not a
  hand-maintained denylist), and asserts each is stubbed on both platforms. The
  nine gaps sit in `KNOWN_UNCOVERED` and may only SHRINK; a new capability
  without a stub fails immediately, and an entry that has since gained a stub
  must be deleted or the test fails as stale.

  Two of the nine are now filled — `PyreonWebSocket` and `PyreonGeolocation` —
  so `useWebSocket` and `useGeolocation` type-check on Swift for the first time,
  and the ratchet is down to seven. Writing them produced the lesson worth
  keeping: a stub mirrors the surface the EMIT USES, not the source text of the
  runtime. The first `PyreonGeolocation` stub copied `public override init()`
  verbatim, which is correct in the runtime (it subclasses NSObject for
  CLLocationManagerDelegate) and invalid in a stub with no superclass.

  All nine are now filled — WebSocket, Geolocation, MapState, Payments and
  PushNotifications on Swift; Haptics, Linking, Notifications and Share on
  Kotlin — so every emitted framework type is type-checked on both platforms and
  `KNOWN_UNCOVERED` is EMPTY. The list stays as the mechanism rather than as
  debt: it is what makes "a new capability arrives without a stub" fail loudly
  instead of silently widening the blind spot again.

  Filling the Kotlin four unlocked something larger: running the COUNTER app's
  whole emit through `validateKotlin` (rather than one hook at a time) exposed
  two missing COMPOSE apis — `AnimatedVisibility` and `combinedClickable` — both
  backing DEVICE-PROVEN features (`<Transition show>`, `<Press onLongPress>`).
  Neither is a `Pyreon*` name, so the ratchet is structurally blind to them; only
  whole-app validation catches that class. With those added, the counter app's
  entire Kotlin emit type-checks for the first time, and a new test keeps it that
  way — including a spec that FAILS without the app-owned `DeviceInfo`, so the
  gate cannot pass on a trivially-satisfied input.

  Bisect-verified twice: removing both clipboard stubs fails the two type-gate
  specs; removing the Swift one alone makes the ratchet name
  `PyreonClipboard (missing: swift)`.

- Half the documented control-flow vocabulary silently emitted uncompilable (624a51e)
  native code.

  `docs/multiplatform.md` listed eight as supported. Measured against the Swift
  stub type-check:

      lowers    <Show> · <For> · <Suspense> · <ErrorBoundary>
      does NOT  <Switch>/<Match> · <Dynamic> · <Portal>

  The four that do not fall through to the generic component emit, which
  reproduces the tag verbatim — `Switch { Match(when: …) { … } }`, `Portal { … }`
  — and SwiftUI has no such view, so the native build fails with "cannot find
  'Switch' in scope". Nothing warned, so the first sign was a device build
  failing.

  `<Index>` is worse than uncompilable: the render callback is stringified INTO a
  Text, `Text(verbatim: "\({ x in … })")`. Nonsense rather than an error, which
  is the harder failure to notice.

  Each now warns at compile time, on both targets, with a CONCRETE alternative —
  nested `<Show>` for `<Switch>`, `<Modal>` for `<Portal>`, `<For each by>` for
  `<Index>` — and lists the four that do lower, so the author can pick rather
  than guess.

  Warnings rather than four lowerings: `<Dynamic>` needs AnyView-style erasure,
  and `<Portal>` is a category error on native (sheets and dialogs are a
  different model — which the styling table already recorded as web-only, while
  the control-flow list disagreed with it). The doc row is corrected to say which
  four work and which four warn.

- `useDatabase` reaches R4 on iOS — a record that survives a real relaunch. (4479761)

  The shared counter source gains a `useDatabase()` store, a Save Note button,
  and a rendered count; the iOS XCUITest taps Save, asserts the count advanced by
  one (so `db.insert` ran on-device and the record landed), then TERMINATES the
  app, relaunches, and asserts the count survived. On the relaunched process
  `onMount`'s `db.count()` is the only source of that number, so an in-memory
  backend renders 0 — bisect-verified: reverting the Swift default to
  `InMemoryDatabaseBackend` fails with `("0") is not equal to ("1") — the
  database is not persisting`.

  The assertion is RELATIVE to the count at launch, never absolute: the Simulator
  keeps the app container between test runs, so the store legitimately
  accumulates records. An absolute `Notes: 1` would pass once and fail forever
  after — the classic way a persistence test gets deleted instead of fixed.

  The Android counter compiles from the SAME shared source, so its instrumented
  test asserts the WRITE path on an emulator: tap → the rendered count advances,
  proving the emit compiles, `PyreonDatabase(LocalContext.current)` resolved a
  real file-backed store, the record landed, and `db.count` read it back. That is
  the half that never compiled. A second Android test then proves DURABILITY: a
  freshly-constructed `PyreonDatabase` over the app's own `filesDir` reads what
  the UI just wrote, and a fresh instance carries no in-memory state, so the
  record demonstrably came off the device's disk — eliminating the cache
  explanation the previous Android "persistence" assertion could not.

  The remaining delta versus iOS is narrow and named rather than glossed:
  AndroidJUnitRunner executes instrumented tests INSIDE the app process, so an
  `am force-stop` would kill the test runner along with the app. The cold-LAUNCH
  `onMount` re-read is therefore iOS-only; the disk round trip — the part that
  was actually broken — is covered on both.

  Matrix: Storage 0.3 → 0.45, with the Android scope written into the row rather
  than rounded away.

  The headline moves ≈52% → ≈51%, DOWN, because the same pass added a
  `Styling & design system` row (weight 6, R4 fraction 0.2) that had been missing
  entirely. The whole `styled` / `elements` / `coolgrid` / `attrs` / rocketstyle /
  theme-token surface lowers to both targets and is documented as supported — yet
  had no row at all. Its fraction is 0.2, not 0: the rocketstyle-over-`Text`
  pattern with a reactive dimension flip IS device-asserted on both platforms at
  the RE-RENDER level (the counter's `StatusBadge` flips `Badge:ok` →
  `Badge:warn`; the rendered COLOUR is NOT asserted — neither harness can read it,
  and those device tests say so explicitly rather than implying otherwise), while `styled()` / `Element` / `coolgrid` /
  `attrs` / `defineTheme` tokens / typography have no native example. Drafted as
  0.0 and corrected on review — that reading was true of this branch and false of
  main, where the badge had already landed; overstating a gap is as wrong as
  hiding one. Omitting a track a real app leans on heavily made every percentage on
  that page flattering rather than true, and the table is supposed to BE the
  denominator. The drop is a correction to the measurement, not a regression in
  the product.

- `useDatabase()` did not persist — on either platform. (33d6aed)

  Both native runtimes' `PyreonDatabase` defaulted to an in-memory backend, and
  the compiler emit constructed exactly that default. An app that inserted
  records and relaunched found them gone: no warning, no error, nothing failing.
  The entire reason `useDatabase` exists over `useStorage` is structured data
  that OUTLIVES the process, so an ephemeral default was not a conservative
  starting point — it was silent data loss wearing the word "default".

  `FileDatabaseBackend` is now the default on both platforms — one JSON file per
  collection, written atomically, under `Application Support` (iOS) / the app's
  private `filesDir` (Android). The Kotlin emit threads `LocalContext.current`
  into the constructor, because Android cannot resolve app-private storage
  without a `Context`; Swift needs no equivalent, since Foundation resolves
  Application Support unaided. The spelling is asymmetric on purpose (Swift's
  no-arg initialiser IS the persistent one; Kotlin has no no-arg form at all, so
  the shortest thing you can write can no longer be the one that loses data), and
  the on-disk bytes are identical — locked by a cross-language format test that
  asserts the same string from Swift's `JSONSerialization` and Kotlin's
  hand-written codec.

  Foundation/JVM-only, no SQLite: a record is an id plus string fields, and a
  SQLite module map differs between Apple platforms and Linux — the toolchain
  split that has broken this runtime's CI before. Apps that outgrow the file
  store inject Room / SQLDelight / Core Data through the same constructor.

  Failure is non-fatal: a corrupt file reads as an empty collection and a failed
  write is dropped after `onError`. Collection names are percent-encoded before
  touching a path, so an app-supplied `"../escape"` cannot leave the store
  directory.

  Behaviour changes worth knowing: `PyreonDatabase()` on Swift now persists (it
  previously did not), and Kotlin's `PyreonDatabase()` no longer exists — pass a
  `Context`, an `InMemoryDatabaseBackend()`, or your own backend. Tests that
  want no filesystem should pass `InMemoryDatabaseBackend()` explicitly.

  And `db.insert(collection, { id, fields })` — the primary write, and the only
  way to get data into the store — never compiled on EITHER target. The generic
  object-literal path lowered the record to an anonymous tuple
  (`(id: "1", fields: __Obj0(...))` in Swift, a not-even-valid `(id = ...)` in
  Kotlin), with zero warnings. It now lowers to a real `PyreonRecord`. That
  explains the ordering of this capability's three defects: `insert` being
  uncompilable made everything downstream unreachable, so "no gated app renders
  FROM the database" had a cause rather than being an absence of effort.

  Also closes a gate hole the fix itself walked into: the codec was first named
  `PyreonJson`, which already existed for the WebView bridge. Every native app
  compiles the whole runtime source set as ONE Gradle module, so that is a hard
  `Redeclaration:` error — but the per-file kotlinc gates compile one module at a
  time (deliberately, so a module can be checked without the Android SDK), so
  nothing local could see it and the first thing that noticed was an 8-minute
  `gradle assembleDebug` on the device workflow. `check-duplicate-declarations.ts`
  now scans every top-level name across runtime-kotlin + router-kotlin in
  milliseconds, needs no toolchain, and runs unconditionally in build/test/
  typecheck.

  Bisect-verified. Still open, and stated plainly: no device-gated app renders
  FROM the database yet, so the capability's matrix row moves R2 → R3, not R4.

- An empty object literal `{}` emitted Void — silently on Swift. (4d91b74)

  Both emitters render a fieldless object as `()`, which on Swift is the empty
  TUPLE, i.e. `Void`:

      signal({})                     Swift   @State private var u: Any = ()
                                             COMPILES. The value is Void, not an
                                             object. Nothing warned.
                                     Kotlin  cannot infer T — loud failure.

      signal<{ name?: string }>({})  Swift   @State private var u: CU = ()
                                             "cannot convert value of type '()'"
                                     Kotlin  same — loud on both.

  So the shape was inconsistent ACROSS targets and silent on one of them, which is
  the combination that ships broken apps: the author builds for iOS, sees green,
  and the semantic break surfaces later or on the other platform.

  Found by probing nine everyday authoring idioms against BOTH targets. Worth
  recording that the other eight are clean on both — `&&` conditional children,
  `.map` over a signal array, nested components with props, a handler taking a
  parameter, template literals, computeds, `.filter().length`, and a ternary
  between two DIFFERENT view types. This is a narrow gap in an otherwise solid
  core, not a symptom of a broad one.

  WARNED, NOT LOWERED, and deliberately. Emitting an empty struct would fix the
  first shape and not the second: there the literal is empty while the TYPE
  ANNOTATION carries the fields, so a struct synthesized from the literal would
  drop `name` and the later `u().name` would fail regardless. Synthesizing from
  the annotation is a real feature; a warning that names the shape and the fix is
  what is honest to ship today.

  Over-warning was MEASURED, not assumed — object literals are everywhere (every
  hook config, every nested message map), so a false positive here would be worse
  than the bug. Non-empty literals, spread-only literals, nested i18n message
  maps, machine configs and defineStore setups all stay silent, each locked by a
  test on both targets.

  Bisect-verified: reverting fails the four warning specs with
  `expected [] to have a length of 1` — zero warnings, the silent failure — while
  all ten over-warning guards stay green.

- Lock the platform escape hatches, because two new warnings now depend on them. (624a51e)

  The warnings added for hooks and control-flow components with no native
  lowering both tell the author to "use it behind a `<Web>` escape hatch". That
  advice is only worth giving if `<Web>` genuinely excludes its children from the
  native emit — and wrong guidance inside a compiler warning is worse than none,
  because it sends people down a path that cannot work while looking
  authoritative.

  Verified before those warnings shipped rather than after: `<Web>` excludes from
  both natives, `<NativeIOS>` and `<NativeAndroid>` include on their own target
  only, and content OUTSIDE a hatch survives everywhere — the half an
  exclusion-only test forgets, since a hatch that excluded everything would pass
  it. What remains after exclusion is type-checked on both targets too, since a
  dangling wrapper would satisfy every string assertion and fail on compile.

- `@pyreon/form` was device-proven on native — via source that cannot compile on web. (6e12444)

  The web API types the accessors as FUNCTIONS (`values: () => TValues`,
  `errors: () => …`), so shared source reads `form.values().email`. The native
  emit only lowered the PROPERTY form, `form.values.email`. That made a form
  non-shared in BOTH directions:

  - `form.values().email` — correct web → **uncompilable native, zero warnings**
  - `form.values.email` — compiles native → **type error on web**

  There was no shape that worked on both, which is the entire premise of the
  four-layer shared-code model. Worse, both device-proven examples were written
  in the native-only shape, so every device gate passed while the promise those
  examples exist to demonstrate — one source, three targets — was not being met
  for forms. Device proof actively pointed away from the defect.

  Fixed by normalising a zero-arg call on the accessor to the property form in
  both backends, at BOTH sites that recognise it: the general member read, and
  the `<Field>` binding special-case (which routes the setter through `setValue`
  → re-validation, and would otherwise fall through to a generic, unbuildable
  field). Additive — the property form still works.

  Both device-proven examples migrated to the web shape. That is provably safe
  without re-running the device gate: the two forms produce **byte-identical**
  native emit on both targets, verified per example per target, and identical
  bytes cannot behave differently on a device.

  Locked by a test asserting the web form type-checks on both targets, that it
  routes through the runtime binding rather than a generic field, the
  byte-identity that justified the migration, and a drift guard on the examples
  themselves — a regression to the native-only shape would silently stop being
  web-compatible while every native gate stayed green.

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

- Annotating your data types no longer makes the app uncompilable. `signal<{ id: number; price: number }[]>([{ id: 1, price: 2.5 }])` synthesised a struct with `price: Int` and initialised it with `2.5` — invalid Swift AND Kotlin — and everything downstream inherited it (a `reduce` over the column typed Int against a Double accumulation; the same for an imperative accumulator loop). Deleting the type annotation was the only fix, and there was no way to spell it correctly since `0.0` reads as an integer literal. Root cause was one assumption in three places: an INLINE object type produces no `StructIR` at parse time, and all three Double-refinement passes resolved element types through a NAMED struct only — one via `structNameOfType`, one via an outright `structs.length === 0` bail, and one via a `typeRef`-only element check. All three now accept the inline form, so the annotated and un-annotated spellings emit identically. Additive: an all-integer column is untouched. (9179250)
- Sorting by a fractional column now compiles on Android. `items().sort((a, b) => a.price - b.price)` emitted a Kotlin `Comparator` returning Double where `Int` is required (`argument type mismatch: actual type is 'Double', but 'Int' was expected`) — a JS comparator returns any number and only its sign matters, but `Comparator.compare` does not. Kotlin only: Swift converts the difference to the Bool its `sorted(by:)` wants, so it never saw the comparator's own type and compiled throughout. The fix converts the sign explicitly when the body is fractional, and is gated on inferred float rather than applied everywhere — an Int comparator's emit is byte-identical, and a non-numeric body (`a.name > b.name ? 1 : -1`) is left alone. (2ed340e)
- The 28 hooks the compiler claims lower natively were never verified. Three defects. (6e12444)

  `NATIVE_LOWERED_HOOKS` is the allowlist that suppresses the "no native lowering"
  warning, so every name in it is an implicit promise that the hook emits
  compilable code on both targets. The warning arc verified the 38 hooks that do
  NOT lower; nothing verified the 28 that supposedly do. Probing all 28 against
  both type-checkers found three defects, each of a different kind:

  **`useFetch` without a response type — emit bug, iOS only.** No generic lowers
  to `decode(Any.self, …)`, and `Any` cannot conform to `Decodable`. Kotlin
  compiles either way. Now warns, naming the typed form. Not rewritten to infer a
  type: there is no sensible default for a response shape, and the typed form is
  already the documented one.

  **`useStorage` scalars — gate hole.** Scalars lower to SwiftUI's own
  `@AppStorage`; a struct value routes to the runtime's Codable
  `@PyreonAppStorage`. Only the latter was stubbed, so the COMMON path was outside
  the type gate entirely while the uncommon one was covered. The stub now mirrors
  SwiftUI's real constrained overloads rather than a loose generic — a permissive
  `<Value>` would mask an emit that ever sent an unsupported type to `@AppStorage`.

  **`usePermissions` — stub bug, in the INVERSE direction of the usual one.** The
  real init defaults its parameter on both targets; both stubs required one, the
  Swift stub took an Array where the real type takes a Set, and the Kotlin stub
  renamed the parameter and typed the property as a plain Set where the real one
  is Compose `MutableState`. Three divergences, all strict. **The emit was
  correct and the gate was wrong.** The documented trap is a superset stub masking
  breakage; this is the mirror image, and it fails in a way that looks like an
  emit bug. Latent only because no fixture used the hook.

  The through-line, again: each hook is exercised by an example along ONE shape,
  and the other shapes were never compiled. `useFetch` is device-proven — with a
  generic. `useStorage` is device-proven — through the struct path. Device
  evidence covers the path the example takes, not the API surface.

  Locked by a permanent test over the whole allowlist, with the three exclusions
  (`useNativeModule`'s user-supplied FFI class, `useLoaderData`, `useSecureStorage`)
  named with rationales rather than quietly omitted, and a count assertion so a
  new hook cannot be added to the allowlist silently.

- `isAvailable()` was documented on the shared picker surface and implemented on one of three targets. (b40ebfc)

  `UseImagePickerResult` and `UseFilePickerResult` both declare
  `isAvailable: () => boolean`, and their own JSDoc already specifies the native
  behaviour — "Native: always `true` — the runtime's `pick` collapses an
  unavailable picker to `null`." Neither native runtime had the method.

  So `if (picker.isAvailable()) { … }` — an ordinary defensive guard, and valid
  TypeScript on web — failed BOTH native targets with ZERO warnings:

      Swift    value of type 'PyreonImagePicker' has no member 'isAvailable'
      Kotlin   unresolved reference 'isAvailable'

  Documented-but-unimplemented, which is the `audit-types` class: the field IS
  referenced by the type surface, so nothing flagged it, and the failure appears
  only if someone writes the guard AND builds for native.

  IMPLEMENTED rather than warned, because the documentation already specified the
  answer and it is a true one — these pickers really are always available
  natively. Warning people off a documented method would have been the wrong
  shape.

  On Kotlin, returning `launcher != null` was considered and REJECTED. It is
  arguably truer there (the launcher is null until composition wires it), but it
  would make the same call return different answers on iOS and Android for the
  same source — a new cross-target divergence, which is the class of bug this
  method exists to close. The unwired case is already handled: `pick()` resolves
  null.

  Found by sweeping the async platform-API tier. Worth recording that the tier is
  otherwise HEALTHY — the matrix calls the `await hook.method()` lowering "the
  keystone for the whole async-platform-API tier", and awaiting a picker,
  awaiting biometrics, branching on the result, two SEQUENTIAL awaits, and an
  await nested inside an `if` all compile on both targets. This one member was the
  only gap.

  VERIFICATION, with its limit stated: the REAL Swift runtime BUILDS (`swift
  build` compiles both pickers), which is stronger than the stub gate. The Kotlin
  half is stub-verified only — `verify-kotlin` covers `PyreonStorage`, and the
  pickers import `androidx`, so they are excluded from the local runner by
  design. The change adds no new imports, so it cannot trip the
  conditional-import class; the real Android build remains the true gate there.

  Bisect-verified: removing ONE of the two stub occurrences (the "only one picker
  updated" shape, which is exactly how this bug shipped) fails the parity spec
  with `expected 1 to be 2`.

- Optional service fields rendered `Optional(37.3349)` on iOS instead of `37.3349`. (4cb8c0b)

  Not a missing feature — the opposite, which is why it survived. BOTH emitters
  already render an optional interpolation web-equivalently (Swift
  `\((x).map { "\($0)" } ?? "")`, Kotlin `${x ?: ""}`), but the guard is
  `typeIsOptional(inferType(...))` and inference had no field model for the
  service containers. So every optional service field fell through as
  non-optional and emitted a RAW interpolation.

  Measured before the fix: `geo.latitude`, `geo.longitude`, `f.error`,
  `w.lastMessage`, `p.purchasing` and `m.selectedMarkerId` ALL emitted raw — i.e.
  every optional field of every service container, which is the most common way
  to display service state. Swift renders those as `Optional(…)` where web
  renders the value, and `nil` where web renders nothing; Kotlin renders `null`.

  swiftc warns about exactly this interpolation, but the stub gate does not
  surface warnings — the same blind spot that let the `LocalizedStringKey`
  locale-formatting bug ship (`Text("\(balance)")` rendering "2 700" for 2700).
  Both are "compiles fine, renders wrong, invisible in the counter example
  because `Count: 0` exercises neither".

  Fixed with a field table in the SHARED inference, so one change serves both
  backends with zero emit churn. The test also asserts the guard stays narrow — a
  plain signal read and a non-optional field of the same container must not be
  wrapped.

  One existing test needed correcting, not silencing: it asserted
  `toContain('\(loc.latitude)')`, the raw form. Its invariant is in its name —
  "reactive fields read BARE (@Observable — no .value rewrite)" — and that still
  holds, since the field is read bare and only the interpolation around it
  changed. Assertion corrected to the bare-read invariant plus a guard that the
  raw form cannot return.

- `useStorage()` did not persist on Android. (33d6aed)

  `PyreonStorageRegistry.backend` defaulted to an in-memory map; the docs pointed
  at a `DataStoreBackend` for "actual cross-launch persistence"; that class did
  not exist anywhere in the repo, and no example app ever assigned the registry.
  So the most-used hook in the framework silently lost every value on process
  death — on the platform where process death is routine. iOS was unaffected
  (`@PyreonAppStorage` is UserDefaults-backed), so the same shared source
  persisted there and not here: a parity break that only shows up when you RUN
  the app on both platforms.

  It looked proven. The Android device gate asserted
  `todosPersistAcrossActivityRecreation`, and activity recreation keeps the
  PROCESS — so the in-memory map survived it. A green test named "persist" was
  measuring the one form of persistence that needs no persistence layer at all.

  `FileStorageBackend` (one JSON file under the app's private `filesDir`, atomic
  write-then-rename) now installs itself the first time `rememberPyreonStorage`
  runs, so a scaffolded app persists with no wiring. It only ever replaces the
  UNCONFIGURED in-memory backend: an app that assigned its own store in
  `Application.onCreate` keeps it, and the factory is not even constructed in
  that case.

  The backend layer (interface, in-memory, file, registry, install policy) moved
  into a dependency-free file so the Kotlin test gate actually RUNS it —
  `rememberPyreonStorage` needs Compose, and modules importing `androidx.*` are
  typecheck-only there. "Does a value survive the process" and "does installing a
  default clobber the app's own backend" are precisely the questions a typecheck
  cannot answer.

  Also fixed on the way: `PyreonStorage.kt` was never in any verify list, so it
  had never been typechecked by the package's own gates. It is now, along with
  the two new modules.

  Bisect-verified (three, each restored): removing the remove()-flush →
  "removed key must not come back"; removing the install guard → "an app that
  chose a backend must keep it"; the codec's escaping has its own
  adversarial-string round trip.

  Still owed, and stated plainly: no device test asserts survival of real
  process death on Android. That is R3, not R4, and the matrix says so.

- `const { store } = useApp()` failed both native targets with zero warnings. (cddba1e)

  `defineStore` returns `() => StoreApi<T>` and `store` is a real property on that
  api, so destructuring it is ordinary, valid web code. On native it lowered to
  nothing: the destructured name emitted unbound and both builds failed with
  `cannot find 'store' in scope`. The identifier-alias lowering
  (`const app = useApp()` → alias `app` → `useApp`) only fires for an Identifier
  binding; an ObjectPattern falls straight through.

  Warned rather than lowered. The alias map is identifier → hook name, and a
  destructured `store` aliases `useApp().store` — a member PATH, not a call — so
  supporting it means threading a second alias kind through `parseExpr`. The three
  other shapes all work (`useApp().store.x`, `const api = useApp(); api.store.x`,
  and the same with an action call), so naming them costs the author one line.

  Worth recording how this was found, because it is the counter-example to the
  session's usual pattern: the FIRST THREE probes of this surface were my own
  errors, not defects. `const s = useApp(); s.n()` and `useApp().n()` both fail on
  web too — they skip `.store` — and an earlier probe used a non-shorthand
  `return { n, inc: () => … }`, which the compiler correctly warns about. Only
  after reading `defineStore`'s actual return type did a real gap appear. A probe
  that fails is a hypothesis, not a finding.

- The concise defineStore setup failed both targets silently — and the warning written for it was unreachable. (3df5fbb)

      defineStore('app', () => ({ n: signal(1) }))

  emitted uncompilable Swift:

      private let useApp = defineStore("app", { ((n: signal(1))) })

  referencing `defineStore` and `signal`, neither of which exists in Swift, and
  warned about NOTHING. The block-body form immediately next to it lowers
  cleanly, so whether an author got working native code or silently broken native
  code came down to writing `() => ({ … })` versus `() => { … }`.

  The warning for this exact case already existed in `parse.ts` and its text was
  correct — it names the block-body form to switch to. It was simply unreachable.
  The branch tested `body.type === 'ObjectExpression'`, but a concise-object arrow
  body parses as a `ParenthesizedExpression`, and those parens are MANDATORY
  syntax (`() => { … }` would be a block). The condition was therefore false for
  every input that could ever reach it: dead from the moment it was written, with
  the shape falling through to a silent `else { return null }`.

  Verified against the real parser rather than reasoned about — for this source
  oxc-parser reports `arrow.body.type === 'ParenthesizedExpression'`.

  Fix is to unwrap before the branch, with `while` rather than `if` since `(( … ))`
  is legal and nests.

  SCOPE CHECKED, not assumed: this is the only site in `parse.ts` testing for a
  concise-object arrow body. The other `body?.type` checks look for
  `BlockStatement`, which is never parenthesized, and one site at line ~6154
  already unwraps parens correctly.

  RESIDUAL, stated plainly because the build still fails after this change: the
  emit remains uncompilable passthrough. That is PRE-EXISTING and identical on
  every defineStore bail path — the non-shorthand-key bail, which has warned since
  v2, emits the same passthrough. This change brings the expression-body form to
  parity with those paths: a NAMED failure carrying a fix instruction rather than
  a silent one. Removing the passthrough is a separate change across all bail
  paths and would not make the build pass either, since the component still
  references the store — so the warning is the load-bearing signal either way.

  Bisect-verified: reverting the unwrap fails the four warning specs with
  `expected [] to have a length of 1` (zero warnings — the silent failure), while
  both block-body guard specs stay green, proving they do not pass merely because
  of the fix. Restored, 6/6 pass, and all four store suites are green (35 tests).

- `str.replace(a, b)` now lowers to a FIRST-only replace on both native targets, matching JS. It was previously unmapped, and an unmapped method is emitted verbatim — so one line of shared source produced a hard swiftc error (`missing argument label 'with:'`, no such signature) and a Kotlin build that compiled and quietly replaced EVERY occurrence, with no warning on either. Kotlin now emits `replaceFirst`; Swift an IIFE over `replacingOccurrences(of:with:options:range:)` bounded to the first match, with operands bound as parameters so the receiver is evaluated once. `replaceAll` keeps its replace-ALL mapping. Fixes a sibling gap found alongside: `replaceAll` and `repeat` were missing from the string return-type table, so a helper wrapping either emitted a Swift function returning Void. (a6a6d88)
- Device-assert the STATIC rocketstyle cascade through geometry — on Android. (624a51e)

  The existing badge test proves a REACTIVE dimension re-renders and is careful to
  claim nothing about colour. The static side — dimension → emitted modifier →
  rendered layout — had no device coverage: a `size` that emitted no modifier, or
  one the platform ignored, looked identical to a working one.

  The counter gains a `size`-dimensioned component whose `narrow`/`wide` values
  drive `width`, so the cascade's result is measurable. Compose's
  `getBoundsInRoot()` reads real layout bounds, and the Android instrumented test
  asserts ~120dp / ~240dp.

  NO iOS assertion, deliberately, and the reason is in the iOS test file: XCUITest
  exposes an element's ACCESSIBILITY frame, which hugs the content rather than the
  layout frame. Measured on iPhone 17 Pro, the same shape reported 52.7/36.0pt
  with the ids on Texts (the glyph widths of "narrow" and "wide") and 9.7/13.0pt
  on Stacks — never the 120/240 the modifier requested. Any tolerance band wide
  enough to pass would admit a dropped modifier, so the assertion was written,
  measured, found to be measuring the font, and removed. A screenshot-diff
  instrument is the tracked follow-up.

  Matrix: the styling row's 0.2 now covers two mechanisms — reactive re-render on
  both platforms, static cascade geometry on Android.

- A Pyreon hook with no native lowering emitted uncompilable code, silently. (624a51e)

  The parser lowers 28 hooks. Anything else imported from a `@pyreon/*` package
  and called as `useX()` fell through to the generic `const x = <call>` emit,
  which reproduces the call verbatim:

      const items = useFieldArray('tags')
      →  let items = useFieldArray("tags")      // cannot find … in scope

  There is no `useFieldArray` in the Swift or Kotlin runtime, so the native build
  fails — and nothing warned. 38 of the 52 hooks `@pyreon/hooks` and
  `@pyreon/form` export behave this way (`useFieldArray`, `useToggle`,
  `useElementSize`, `useMediaQuery`, `useWatch`, …), so the first sign of trouble
  was a device build failing, or nothing at all for an app nobody type-checked.

  Now warned per hook, on both targets, naming the hook, its package, the exact
  error it would otherwise produce, and three ways out (a `<Web>` escape hatch, a
  hook that IS lowered, or hand-rolling from signals).

  Deliberately a warning rather than 38 lowerings: implementing `useElementSize`
  on SwiftUI is a different project, while telling the author it will not work is
  a compile away — and the PMTC arc's stated direction is that failure outside the
  supported subset should be a NAMED warning, not a silent drop.

  Scoped to `@pyreon/*` imports: a user's own `useThing()` is ordinary code the
  compiler may handle, and warning about it would be noise. The lowered set is
  declared in one place (`NATIVE_LOWERED_HOOKS`) so its complement is nameable,
  with a drift test asserting every entry is genuinely referenced by the parser —
  an entry that stopped being handled would silently stop warning.

- `const p = useParams()` then `p.id` failed on both native targets, silently. (eec2612)

  The hook lowers to a native dictionary (`[String: String]`) / map, so the
  natural JS property read emits `p.id` — which is not how either is accessed.
  Both targets failed to type-check and nothing warned.

  The destructured form has always worked, per key and with the Optional handled:

      const { id } = useParams()
      →  private var id: String { useParams(router: pyreonRouter)["id"] ?? "" }

  That is why the matrix records `useParams` at R5 while this shape was broken:
  the device-proven router-demo reaches params through `props.params.id`, so no
  example exercised the hook's whole-object form. A capability can be genuinely
  device-proven along one path and silently broken along another.

  Warns rather than rewriting `.id` → `["id"]`. Member access is emitted from
  everywhere in this compiler, and narrowing a codegen rewrite to exactly this
  binding wants a reliably-green full suite to land safely; the destructure is
  already the supported idiomatic shape, so the warning costs one line and
  nothing in correctness. The tests include the measurements the warning is
  derived from, so if the whole-object form ever compiles, the suite fails and
  the warning goes.

- Content-address the native compile-validation harness so `swiftc` / `kotlinc` (f110299)
  verdicts are not re-derived on every run.

  The `Native Compiler Validation` job measured 35-40 minutes and had become the
  last check on every PR. The cause was not the number of tests but the number of
  **process spawns**: the suite makes ~600 compiler invocations across 123 test
  files, and vitest isolates modules per file, so every per-process memo fired
  once per file. Measured on an M3 Max (CI runners are 2-3x slower):

  | Operation                                        | Cost     | Calls | Total   |
  | ------------------------------------------------ | -------- | ----- | ------- |
  | `kotlinc` compiling a 1-line file                | 2.07s    | 282   | 9.7 min |
  | `kotlinc -version` (availability probe)          | 1.36s    | 123   | 2.8 min |
  | `swiftc -typecheck` SwiftUI + Observation probes | ~1s each | 246   | ~4 min  |

  The two recorded responses to this pain were a 180s per-spec `testTimeout` and a
  50-minute workflow timeout. Both raise the ceiling; neither removes the cost.

  Measured effect (same machine, same worktree, identical pass counts throughout).
  The A/B holds vite's transform cache warm in BOTH arms so the only variable is
  the verdict cache — an unqualified "second run was faster" would otherwise be
  measuring vite:

  | Suite                              | Uncached | Empty cache | Warm   |
  | ---------------------------------- | -------- | ----------- | ------ |
  | 14-file subset (381 tests)         | 117s     | 113s        | **1s** |
  | Full suite (223 files, 2655 tests) | 397s     | 306s        | **6s** |

  Two honest caveats on those numbers:

  - The **empty-cache** column is faster than uncached only because the
    tool-availability probes are cached intra-run (the first test file probes
    `kotlinc`, the other 122 read the result). That is worth 91s on the full suite
    — real, and it lands on the very first CI run with no cross-run persistence —
    but it is 91s, not the minutes a serial `123 x 1.36s` estimate suggests: vitest
    runs files in parallel, so probe cost is amortized across workers.
  - These are local wall-clock figures. The CI job also installs two toolchains and
    runs scaffold + iOS simulator smokes, none of which this change touches, so the
    job total will not fall in the same proportion as the test step. No job-level
    number is claimed here because none has been measured.

  A validate call is a pure function of (validator kind, compiler identity, the
  exact stub text, the exact source text, the compiler argv), so its verdict is
  content-addressable. Verdicts and tool-availability probes are now cached on
  disk, which is the tier that matters — per-file module isolation means an
  in-process `Map` is never shared between test files, while disk is shared across
  workers _and_ across runs.

  Correctness properties, each pinned by a test:

  - The key folds in the **stub text**. This is load-bearing rather than tidy: the
    stubs are edited regularly, and a superset stub MASKS real breakage. A key
    that omitted them would serve a stale `ok` after a stub edit, silently
    defeating the gate this harness exists to be.
  - The key folds in the **compiler version**, so a toolchain upgrade invalidates.
  - The key folds in the **validator kind**, because `-parse` accepts sources that
    `-typecheck` rejects.
  - `skipped` verdicts are never cached — they encode tool availability, not a
    compiler judgement, so caching one would make an installed toolchain look
    absent.
  - A corrupt or wrong-shape cache entry reads as a miss, never as a verdict.
    Entries are written via write-then-rename, so a killed writer cannot leave a
    truncated file that happens to parse.
  - "Tool absent" is never cached against a stable key, so installing a toolchain
    takes effect immediately.
  - Entries are written with an unpredictable temp name and an **exclusive-create**
    flag, at mode 0600, and the last-resort temp-dir location is per-uid and
    created 0700. A cache another user can write is a cache that can feed this gate
    a forged `ok`, so the temp-file path is a real attack surface rather than a
    lint detail (CodeQL flagged the first cut; the fix is structural, not a
    suppression).
  - `PYREON_VALIDATE_NO_CACHE=1` bypasses both tiers;
    `PYREON_VALIDATE_CACHE_DIR` relocates the store.

  CI wiring: the `Native Compiler Validation` job restores/saves the store with an
  accumulating `actions/cache` key (unique per run, `restore-keys` prefix), so a PR
  inherits `main`'s warm cache. The **nightly drift run deliberately runs
  uncached** — a gate that can only read a cache is one you have to trust blindly,
  and that schedule exists to catch a fresh compiler release changing strictness,
  which a cache hit would mask.

  No emit, warning, or verdict changes — this only stops re-deriving verdicts that
  are already determined.

- Give `useOnline()` a real connectivity monitor on Android, and make the database presence check compile. (d62ce1a)

  - **`useOnline()` on Android reported `true` forever.** `PyreonNetworkStatus` shipped as a pure state container defaulting to online, with a `start(register)` seam for the app to wire its own `ConnectivityManager.NetworkCallback` — and nothing wired it, so the hook could not report the device's real state no matter what the radios did. A new `rememberPyreonNetworkStatus()` self-installs a real callback (seeded from the current state, torn down on leave, degrading to the optimistic default if `ACCESS_NETWORK_STATE` is missing rather than crashing). An app that wants different semantics still calls `start()` with its own registrar. Same shape as the geolocation registry fix: a default that requires a step nobody takes is not a default.
  - **`const found = db.get(c, id); if (found) { … }` compiled on neither target.** Reading a row and branching on whether it exists is the single most common database shape, and `db.get`'s optional record return had no inference model, so the condition emitted a bare optional — swiftc "optional type 'PyreonRecord?' cannot be used as a boolean", kotlinc "condition type mismatch". `database.get` now joins `SERVICE_METHOD_RETURNS`, which also gives Swift the `if let` binding so the body sees the unwrapped value.

  - **Compose state was written from background threads, crashing layout-heavy screens.** Android delivers `ConnectivityManager.NetworkCallback` on a binder thread and OkHttp delivers `WebSocketListener` callbacks on its reader thread. Both drive Compose `MutableState`, so both raced the UI thread's measure/layout and made Compose throw `IllegalArgumentException: Detected multithreaded access to SnapshotStateObserver`. It is load-dependent, so it does not fail every run — it surfaced as a 10,000-row lazy-list test failing while nineteen siblings passed, in an app whose only change was adding `useOnline()`. Connectivity callbacks now register with a main-looper `Handler`, and the OkHttp transport hops every listener callback to the main thread. `PyreonGeolocationAndroid` already did this correctly; the two new call sites had simply diverged from it.

  The first two were found by writing the natural offline-first shape for the Offline/sync matrix row and bisect-verified on device. The threading bug was found BY the device gate; its WebSocket twin was found by auditing the same shape rather than by a failure of its own — no compile-level gate can see either, since the emitted Kotlin typechecks clean with the bug present.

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

- `usePush()` now receives notifications with zero app wiring — the receipt half was the never-wired class. Swift: the no-arg `PyreonPushNotifications.start()` (called by the emit from `.onAppear` on the stable host) installs a container-owned `UNUserNotificationCenter` delegate — foreground presentation and taps land in `notificationReceived`, `requestAuthorization` drives `authorize`; `simctl push` exercises exactly this pipeline, credential-free. Kotlin: `rememberPyreonPushNotifications()` registers a NOT_EXPORTED BroadcastReceiver delivery seam on `PYREON_PUSH_ACTION` for the composable's lifetime (an FCM service forwards into the same seam). The APNs token and FCM transport stay app-wired via `start(register)` — the first start of either kind wins. (5abe7c4)
- A rocketstyle dimension written as an object of FUNCTIONS dropped every style, (97768d7)
  silently.

  rocketstyle takes ONE callback returning the whole map —
  `.sizes((t) => ({ small: { … } }))`. The per-value form,
  `.sizes({ small: () => ({ width: 120 }) })`, reads just as naturally and is a
  documented footgun (`anti-patterns.md` records that it "produces EMPTY
  dimension themes"), but the native emit reported nothing at all:
  `objectExprToStyleObject` returns `{}` for anything that is not an object
  literal, so the styles vanished without a diagnostic.

  A `size="large"` app therefore compiled, ran, and rendered unstyled.

  It now warns per dropped value, on both targets, naming the component, the
  dimension and the value — and quoting the correct shape, because a warning that
  names the problem without the fix just relocates the confusion. The component
  still emits and still applies its `.theme()` base: a dimension typo should not
  take the screen down, and the warning is what makes the loss visible.

  Found by writing the first rocketstyle app for a native target and reading the
  emit. Nothing had, which is why the capability matrix now carries a
  `Styling & design system` row at an R4 fraction of 0.0.

  Bisect-verified: removing the warning fails 3 of the 6 specs.

- coolgrid compiled on Kotlin and failed on Swift — the gate was wrong, not the emit. (5439bd3)

  The capability matrix's HEAVIEST row (Styling & design system, weight 6,
  fraction 0.2) noted that `styled()` / `Element` / `coolgrid` / `attrs` "have no
  native example at all". Nobody had measured whether they LOWER. Three of the
  four do.

  `coolgrid`'s Col emits `.frame(maxWidth: .infinity)` — valid SwiftUI that real
  device builds accept. But the Swift stub defined ONLY `frame(width:height:)`,
  with no flexible-frame overload, so the type gate rejected it with "extra
  argument 'maxWidth' in call". A working capability was being reported as broken.

  A stub NARROWER than reality manufactures failures — the third instance of that
  class in this arc, after the over-strict `PyreonPermissions` init and the
  entirely-absent `@AppStorage`. The tell here was the target asymmetry: Kotlin
  passed and Swift did not, for source that is correct on both.

  The stub now mirrors SwiftUI's real pair of `frame` overloads (fixed and
  flexible) rather than approximating one of them.

  Also measured, and asserted so the results do not have to be rediscovered:
  `Element` and `attrs()` lower cleanly on both targets; `styled()` on a RAW TAG
  does not lower and WARNS by name that only a canonical primitive may be wrapped
  — disclosed rather than silent, so it is asserted as a warning rather than
  treated as a defect.

  Bisect-verified: reverting the stub reproduces the exact
  `extra argument 'maxWidth' in call`. Full compiler suite 247 files / 2539 tests.

- The Swift gate REJECTED valid i18n source — a stub that was stricter than the runtime. (06c743d)

  `createI18n({ locale, messages })` — the two-argument form the docs show, and the
  common case — failed the required `Validate emitted Swift + Kotlin` gate with:

      error: missing argument for parameter 'fallbackLocale' in call

  The source was fine and the emit was fine. The STUB was wrong: it declared
  `fallbackLocale: String` (required) while the real `PyreonI18n` declares
  `fallbackLocale: String? = nil`. Two of the three legal call shapes were
  rejected; only the one that happened to pass a fallback got through.

  TARGET ASYMMETRY WAS THE DIAGNOSTIC. Kotlin's stub already had
  `val fallbackLocale: String? = null` and accepted the identical source. When one
  target rejects what the other accepts, the gate is the first suspect, not the
  emit — the same reasoning that found the coolgrid `frame` stub.

  Both drift directions are now locked in `stub-runtime-drift.test.ts`, which
  previously covered only one of them. Every existing assertion there checks
  REAL-RUNTIME ↔ EMIT ("the signature the emit depends on still exists
  upstream"). Nothing checked STUB ↔ REAL, and that gap admits two opposite
  failures:

      stub is a SUPERSET  → gate accepts an emit the real runtime rejects
                            (green PR, broken app — the masking direction)
      stub is a SUBSET    → gate rejects an emit the real runtime accepts
                            (valid source, failing build — this bug)

  The new locks assert DEFAULTED-ness specifically, on both targets, because that
  is the property that decides whether a call site is legal and it is invisible to
  a "does the symbol exist" check.

  Bisect-verified: reverting the stub fails the lock with
  `expected … to contain 'fallbackLocale: String? = nil'`, and reproduces the real
  symptom — 2 of 3 valid call shapes rejected by swiftc. Restored, 12/12 pass and
  all three shapes typecheck on both targets.

  SECOND INSTANCE, found the same way and fixed here too: `<Image>`.

  `ImageProps.fit` defaults to `"cover"`, which lowers to `.scaledToFill()`. The
  stub had the sibling `.scaledToFit()` but NOT `.scaledToFill()`, so every plain
  `<Image src alt />` — the most common usage of a canonical primitive — failed
  the required Swift gate on valid SwiftUI. Only `fit="contain"` (scaledToFit) and
  `fit="none"` (no modifier) got through; `cover`, `fill` and the default all
  failed. Kotlin accepted the identical source, the same diagnostic as above.

  Found while sweeping all fifteen canonical primitives' props against both
  targets — the highest-blast-radius surface there is, since a broken primitive
  affects every app. Worth recording that the sweep otherwise came back clean:
  Stack gap/padding/align/justify, Inline, Text weight/size/color, Heading, Button
  disabled/variant, Icon, Spacer, Scroll, Layer, Field, Toggle, Press onLongPress,
  Link and `accessibilityLabel` all compile on both targets.

  One correction to my own probe, recorded because it nearly became a false bug
  report: `<Toggle checked>` fails on both targets, but `ToggleProps` is
  `{ value, onChange, disabled? }` — there is no `checked` prop. With the real
  props it compiles fine on both (`Toggle(_:isOn:)` / `Switch(checked=…)`). I had
  guessed the prop name instead of reading the type. The residual — an UNKNOWN
  prop emits uncompilable output with no warning — is real but low severity: the
  build fails loudly and names the prop, and TypeScript rejects it on web.

  THIRD INSTANCE, and the one that turned a hand-found bug into a class-level
  guard: `useLoaderData`.

  `router-swift/Hooks.swift` declares THREE public hooks; the stub had two. So
  `const d = useLoaderData<U>()` — a shipped Phase-B6 feature — failed the
  required gate with "cannot find 'useLoaderData' in scope" on a valid emit, while
  Kotlin accepted it.

  Three subset-stub bugs found by hand in one arc, each surfacing only when
  someone happened to write the affected shape, is a pattern rather than three
  coincidences. The router hooks are a CLOSED SET declared in one file, so the
  drift test now enforces PARITY over the whole set instead of asserting hooks
  one at a time. A fourth omission fails with `stub is missing router hook(s):
  <name>` rather than a swiftc error buried in a CI log. The parity test also
  guards itself — a regex that matched nothing would make it vacuously green,
  which is exactly the failure mode it exists to prevent.

  The `useParams` and `useLoaderData` WARNINGS were checked rather than assumed:
  `useParams` advises destructuring (`const { id } = useParams()`), and that
  advised form compiles on both targets. A warning that recommends a broken fix
  would be worse than no warning.

- Fix the Swift emit producing `ws.isConnected()` / `ws.lastMessage()` / (9154c8a)
  `ws.messages()` / `ws.error()` as CALLS — the runtime declares them as
  properties, so any component that READ a WebSocket field emitted
  uncompilable Swift ("cannot call value of non-function type"). Kotlin has
  had the read-field unwrap since the hook landed; Swift never did — invisible
  to the lowered-hooks typecheck matrix because its usage only ever sent.
  Found while device-proving the `useWebSocket` echo round trip.
- Typography theme tokens now lower: `defineTheme` gains `fontSize`/`fontWeight` groups (plural aliases `fontSizes`/`fontWeights`; canonical names mirror `@pyreon/ui-theme`), so `font-size: ${(t) => t.fontSize.display}` in a `styled()` template bakes into `.font(.system(size:))` / `fontSize = N.sp` instead of warn-dropping. Two gaps closed: the groups were absent from the resolver's alias table, and `collectTheme` hand-enumerated color/spacing/radius so app-declared entries in any OTHER group were silently discarded before merge — it now accumulates generically over whatever the theme parser returns. (cb5dff3)
- Non-hook exports from web-only modules failed both targets with no warning. (5439bd3)

  The hook arc keys on `/^use[A-Z]/`, so plain exports fell straight through:

      s                  from @pyreon/validate     ✗ both targets, 0 warnings
      pipe / map         from @pyreon/rx           ✗ both targets, 0 warnings
      createPermissions  from @pyreon/permissions  ✗ both targets, 0 warnings

  while `useQuery` — the same kind of import, right next to them — warned
  properly. Same silent-build-failure class the hook arc exists to eliminate,
  just outside its name filter.

  Scoped to NON-HOOK imports, which avoids double-warning AND handles partial
  support: `usePermissions` genuinely lowers (verified) while
  `createPermissions` does not.

  Per-EXPORT, not per-package, and that distinction was earned the hard way. The
  first version warned on any import from `@pyreon/rx` — but the NAMESPACE form
  (`import { rx } from '@pyreon/rx'`, then `rx.filter` / `rx.map`) genuinely
  lowers, and the blanket warning broke that existing lock. I had probed `pipe`
  and `map`, seen both fail, and generalised to the package: two probes are not a
  package. The existing rx-lowering suite caught it.

  Every entry was MEASURED. `@pyreon/url-state` and `@pyreon/toast` look like
  candidates but already warn through other paths, and `@pyreon/state-tree`'s
  `model()` lowers cleanly — none is listed, and the tests assert that, because
  over-warning turns a diagnostic into noise people learn to ignore.

  Bisect-verified: 11 specs fail without the change. Full compiler suite 246 files
  / 2520 tests, including the rx-lowering lock and the control-flow warning.

  A later sweep took the same probe to `@pyreon/core` and `@pyreon/reactivity` —
  the two most-used packages in the framework. Both are MOSTLY lowered, which is
  exactly why the gaps in them were invisible:

      reactivity   batch / untrack / effectScope              ✗ both targets
                   signal / computed / effect / onCleanup     ✅ lower
      core         lazy / cx / createUniqueId / splitProps    ✗ both targets
                   onMount / h / Show / For / Suspense        ✅ lower

  These two use an explicit `unsupported` DENY list rather than the `supported`
  allow list every other entry uses. That direction is forced: listing what IS
  supported here means enumerating almost the entire public surface of both
  packages, and anything missed false-warns on code in essentially every
  multiplatform component ever written — the `@pyreon/rx` over-generalisation
  above, at the worst possible scale. The guard tests (Show / For / Suspense /
  signal / computed / onMount must stay SILENT) matter more than the warning
  tests, and are written first for that reason.

  `splitProps` initially measured as "lowers" and does not: the probe imported it
  without using it, so nothing reached the emitter. That was the fourth probe of
  this shape to produce a false clean in this arc. Re-probed with the symbol
  genuinely used, it fails with `cannot find 'own' in scope`. Every row in the
  table above was re-measured the same way.

  `batch` is arguably STRIPPABLE rather than unsupported — SwiftUI `@State` and
  Compose `mutableStateOf` already coalesce writes within one action, so the
  wrapper is a no-op on native. It warns rather than lowers here because that is
  an emit change with an open return-value question (`batch(() => x)` yields `x`
  on web), and shipping a warning today beats shipping a wrong lowering.

- `<Video src autoPlay? loop? muted? controls? onStatusChange?>` — the canonical video-playback primitive. Web `<video>` (playsinline, media events → `onStatusChange`); iOS `PyreonVideoPlayer` (AVKit `VideoPlayer` over `AVPlayer`, KVO `timeControlStatus` → the same `waiting`/`playing`/`paused` vocabulary); Android `PyreonVideoPlayer` (Media3 ExoPlayer in an `AndroidView`, `Player.Listener`). The create-multiplatform Android template gains the media3 artifacts — and the okhttp artifact the runtime srcDir has required since the networking arc (absent from the template, masked because scaffolds install the runtime from npm, which lagged the workspace; the next release would have shipped scaffolded Android apps uncompilable). (5ca9b4c)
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

## 0.2.0

### Minor Changes

- [#1544](https://github.com/pyreon/pyreon/pull/1544) [`7c47672`](https://github.com/pyreon/pyreon/commit/7c47672dd27274ba39fcca2d8d54740db6376f66) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Real `<Suspense>` and `<ErrorBoundary>` semantics on iOS + Android (was an inert pass-through). Both now compile to an INLINE conditional read in the component body — Swift `Group { if <pending/errored> { fallback } else { children } }`, Kotlin `if (<pending/errored>) { ... } else { ... }` — where the condition ORs every `useFetch` container's `isPending` (Suspense) / `error` (ErrorBoundary) in that component: Suspense holds its fallback until the fetched data settles; ErrorBoundary swaps to its fallback when a container rejects (the realistic native error surface — SwiftUI/Compose have no try/catch around view construction). The inline read is load-bearing — it must live in the component's own `body` so SwiftUI Observation / Compose recomposition tracks it (the earlier child-wrapper-struct approach passed the flag as an arg and didn't track). Device-found: a fetch-bearing component's Swift body is now wrapped in a concrete `ZStack` so the mount-time `.task` attaches to a stable-identity host — on a transparent `Group`, SwiftUI redistributes `.task` onto the if/else branch and cancels+restarts it on every flip, so the fetch never settles. Device-proven via the tasks Lifecycle screen (good-fetch content + failed-fetch fallback both render on a real Simulator).

## 0.1.0

### Minor Changes

- [#1526](https://github.com/pyreon/pyreon/pull/1526) [`099f574`](https://github.com/pyreon/pyreon/commit/099f5746a8069326e9dccf5c46c405afa2220e46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Multiplatform `useFetch` lands end-to-end. `@pyreon/hooks` gains the web half — a thin reactive JSON fetch (`{ data, error, isPending, refetch }` signals) matching the contract PMTC compiles to native `PyreonFetch` containers; abort-safe on refetch/unmount (stale responses can never clobber fresh ones). Native compiler: `??` nullish coalescing lowers to Swift `??` / Kotlin Elvis `?:`; fetch-field call reads (`quotes.data()`) rewrite to property/`.value` reads; computeds over fetch data infer the decoded type (was `Any`); synthesized Kotlin data classes carry `@Serializable` (inline object types in fetch generics previously failed real kotlinx-serialization builds); `<Text>`/`<Heading>` thread `data-testid` to `.accessibilityIdentifier` / `Modifier.testTag` on BOTH targets (third instance of the device-found tag-drop class — the Android tasks Espresso failure's root cause).
