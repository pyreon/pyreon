# @pyreon/flow

## 0.64.0

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/core@0.64.0
  - @pyreon/native-compiler@0.64.0
  - @pyreon/primitives@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Patch Changes

- [#5847](https://github.com/pyreon/pyreon/pull/5847) [`0ab52e0`](https://github.com/pyreon/pyreon/commit/0ab52e0f6dabcb54aad89d4360758df733dcf0d4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dragging, selecting or measuring a node updates that node and its edges. Before, every step asked each node and each edge of the graph whether it had changed. In a graph of 500 nodes and 499 edges in Chromium, 60 steps of a drag took 9.6 ms before this change and take 0.7 ms after it, and selecting a node 0.27 ms and 0.1 ms (both measured in the repository).

  What follows a node or an edge hears about it again when it was removed and comes back with the same id.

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

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/native-compiler@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/primitives@0.63.0

## 0.62.0

### Minor Changes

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

### Patch Changes

- [#5790](https://github.com/pyreon/pyreon/pull/5790) [`0f136e4`](https://github.com/pyreon/pyreon/commit/0f136e4e36440afa701bac99b3656c5ad5a58abb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Each `<Background>` paints its own pattern. Two flows on one page, or two backgrounds in one flow, with the same `variant` were all painted with the gap, size and color of the first one.

  Upgrade: manual — only if a style of yours selects the pattern by its id (`#flow-bg-dots`). The id is now a different one for each background: set `gap`, `size` and `color`, or the variable `--pyreon-flow-bg-pattern`, instead.

- [#5789](https://github.com/pyreon/pyreon/pull/5789) [`ce04230`](https://github.com/pyreon/pyreon/commit/ce0423087923a885ada58ad5d1df58678e646c79) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Controls>` follows its props: `position`, `showZoomIn`, `showZoomOut`, `showFitView`, `showLock` and its children. `<Controls position={wide() ? 'bottom-left' : 'top-left'} />` stayed in its first corner before. A button that stays keeps its element and its focus.

  Upgrade: none

- [#5804](https://github.com/pyreon/pyreon/pull/5804) [`3fc83e5`](https://github.com/pyreon/pyreon/commit/3fc83e5986823832a14b47713ec4ce2d5012b15c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Nodes that come to a graph on the page together, in one `batch()` or in an event handler, are measured together after all of them are inserted, not one by one, so adding many of them takes less time. Their real size is known when all changes are on the page, as before. Outside of both, it is known when `addNode()` returns.

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

- Updated dependencies [[`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`b9c0d27`](https://github.com/pyreon/pyreon/commit/b9c0d270893c2922aa5ceb6fc5bcc9fab4f3ceb7), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/native-compiler@0.62.0
  - @pyreon/primitives@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/primitives@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/primitives@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/primitives@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - CSS variables are `--pyreon-<package>-…`, and one set colours every package

  `--pcal-…` is `--pyreon-calendar-…`, `--pcmd-…` is `--pyreon-command-…`, `--stagger-index`, `--stagger-interval`, `--kinetic-delay` and `--kinetic-leave-delay` are `--pyreon-kinetic-index`, `-interval`, `-delay` and `-leave-delay`. The codemod `one-name-per-concept` renames them in style sheets, strings and style objects of a project that uses the package. Class names are the same.

  Each variable falls back to one that the packages share: `--pyreon-bg`, `--pyreon-fg`, `--pyreon-muted`, `--pyreon-border`, `--pyreon-accent`, `--pyreon-accent-fg`, `--pyreon-radius` and `--pyreon-font`. Set them once on `:root` and the calendar, the command palette, flows, toasts and the blog follow. Toasts have variables of their own now (`--pyreon-toast-bg`, …).

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/primitives@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/primitives@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/primitives@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0
  - @pyreon/primitives@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/primitives@0.57.0

## 0.56.0

### Patch Changes

- [#4959](https://github.com/pyreon/pyreon/pull/4959) [`0d22010`](https://github.com/pyreon/pyreon/commit/0d22010e92bfaf3968904091ef8ebca17b959375) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A fresh multiplatform app builds warning-free on Android. The scaffold's `android/app/build.gradle.kts` adds the Pyreon source roots with `directories.addAll(...)` / `directories.add(...)` instead of `srcDir(...)`, which AGP 9 deprecates. The Kotlin sources every app compiles no longer warn: `@pyreon/native-runtime-kotlin` drops a redundant `toLong()` in the chart canvas, writes an invalid `Date` field as JSON `null` through the stable `JsonEncoder` API (other formats still get their own null, through one narrow opt-in), and reads the OkHttp response body in a form that compiles warning-free on both OkHttp 4.12 (apps scaffolded by create-multiplatform 0.52/0.53) and 5.x; `@pyreon/flow` draws quadratic edge segments with `Path.quadraticTo` (`quadraticBezierTo` is deprecated) and loses an always-true condition and a no-op elvis; `@pyreon/dnd` builds its drag-payload JSON format once instead of per drop. An existing app can make the same `srcDir` change in its own `android/app/build.gradle.kts`.

- [#4960](https://github.com/pyreon/pyreon/pull/4960) [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A block-bodied accessor (`<For each={() => { const kept = …; return kept }}>`, `<Show when={() => { … }}>`, a block text child or primitive value prop) no longer lowers to an empty string on iOS and Android: at the component's JSX level it becomes a computed value, and anywhere it cannot be lowered it is named by a warning.

  Every native reader of an accessor (`<WebView src>`, `<Field>` bounds, `<Select options>` included) now names a block it cannot lower, as well as an `async` accessor and a block with a path that returns nothing, and `<WebView>` value props lift like a primitive's. On Android a computed that reads a prop or a plain value binding is remembered keyed on them, so it recomputes when they change.

  The chart hosts (`data` and every other accessor attribute) and Flow's `<path d>` (a custom edge's and an inline `<svg>`'s) read accessors through the same helper, `accessorBody`, now exported from `@pyreon/native-compiler/plugin-api`, so a block there is named instead of emitting an empty value in silence. A block arrow passed to a user component's prop that the component declares as a value is named on both targets.

- Updated dependencies [[`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/primitives@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Patch Changes

- [#4874](https://github.com/pyreon/pyreon/pull/4874) [`11b766d`](https://github.com/pyreon/pyreon/commit/11b766dc2f86e2a64d302618b562462998ec71aa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs drift fixes ([#4307](https://github.com/pyreon/pyreon/issues/4307)), plus a new `pyreon doctor` doc-claims check.

  - cli: the doc-claims gate reports `doc-claims/unknown-document-format`: a `render(x, '<format>')` example in a docs page, README or package manifest whose format `@pyreon/document` does not register (neither an `OutputFormat` literal nor registered with `registerRenderer` in the same example).
  - connector-document: the README and manifest quick start render Markdown with `'md'` (`'markdown'` rejects with "No renderer registered").
  - document: the docs no longer describe the renderers as vendored into a ~14 MB `lib/`. Since 0.52 the four engines are optional peers, and the default PDF font comes from the installed `pdfmake`.
  - testing: the `expectSignal` JSDoc example and the testing guide count the first computation (`toHaveRecomputedTimes(2)` after one write).
  - flow / meta: the layout engine is built in. The docs no longer say elkjs lazy-loads, or that "ELK" ignores options.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/primitives@0.55.0

## 0.54.0

### Minor Changes

- [#4052](https://github.com/pyreon/pyreon/pull/4052) [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` now hosts a whole web flow on iOS and Android: the page gets the browser chrome it would get in a browser, and the view can fill the screen.

  Browser chrome ([#3982](https://github.com/pyreon/pyreon/issues/3982)). The Android host had no `WebChromeClient`, so a hosted page's `<input type="file">` never opened a picker, `navigator.geolocation` was never answered, `alert()` / `confirm()` / `prompt()` showed nothing, and `getUserMedia` was denied. The iOS host had no `WKUIDelegate`, so the dialogs were dropped and `window.open` / `target="_blank"` did nothing. Both now answer all of them: the system file chooser (on Android the document picker, or the camera for `capture`), native dialogs titled with the page's host, a per-site prompt for location / camera / microphone followed by the runtime permission, and `http(s)` / `mailto` / `tel` / `sms` links from `window.open` / `target="_blank"` handed to the system browser instead of replacing the hosted page. Location, camera and microphone are only granted when the app declares them (Info.plist usage string, AndroidManifest permission); an undeclared one is refused, and Android logs the entry to add. The `create-multiplatform` scaffold now declares the FileProvider the camera writes through, and lists the permissions and usage strings commented out.

  Sizing ([#3956](https://github.com/pyreon/pyreon/issues/3956), item 5). An unsized `<WebView>` is now the `<iframe>` default on every target: full width and 150 high. iOS used to fill whatever a stack offered while Android was 150dp, and the web filled a sized container. The new `grow` prop takes the free main-axis space of the parent `<Stack>` / `<Inline>` (Compose `Modifier.weight(1f)`, a greedy SwiftUI frame, `flex: 1 1 150px` on the web) and fills a non-stack parent. Inside a `<Scroll>` there is no free space, so the compiler drops `grow` with a named warning. `<CodeWebView>`, `<RichTextWebView>` and `<FlowWebView>` forward `grow` too.

  Breaking for apps that relied on the old defaults: on iOS an unsized `<WebView>` in a stack is no longer stretched to fill it, and on the web the iframe no longer has `height: 100%`. Add `grow` where a web view should fill its parent.

### Patch Changes

- [#4141](https://github.com/pyreon/pyreon/pull/4141) [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A disposed `computed` no longer re-subscribes to its sources when it is read.

  Reading a computed that a write had marked dirty, after `dispose()` and before anything pulled it, re-ran it and put it back on every source's subscriber list for the source's lifetime. It never ran again, so it was a leak plus a dead call on every write. The typical trigger is a batched write and a dispose in the same `batch`, followed by a late read from an already-queued update. A disposed computed now returns its last value. One disposed before its first read evaluates once, untracked. `@pyreon/flow` dropped its local workaround for this.

- [#4634](https://github.com/pyreon/pyreon/pull/4634) [`b98674c`](https://github.com/pyreon/pyreon/commit/b98674c7814c3a71d644dc2cfd6b61ee0ca3d767) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `--pyreon-flow-*` overrides set on an ancestor now win in dark mode too. The dark palette was declared as the public variables on `.pyreon-flow` itself, and a value declared on an element beats one inherited from an ancestor, so a wrapper's override worked only in light mode. `flowStyles` now resolves each variable on the canvas element (your value if any ancestor or the element sets one, else the dark default) and hands the resolved value to everything inside it. Custom nodes and edges that read `var(--pyreon-flow-*)` still get the value in force.

- [#4325](https://github.com/pyreon/pyreon/pull/4325) [`ea8127f`](https://github.com/pyreon/pyreon/commit/ea8127f3776b5b528ff5e2a3704d5d4bfc936b30) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `await flow.layout()` now resolves once the layout is applied and visible — after the last animation frame — instead of before the default animation moved any node, so `await flow.layout(); flow.fitView()` fits the laid-out graph. A later `layout()` or `dispose()` supersedes a running layout: the earlier promise resolves, its animation stops (it no longer overwrites a later `animate: false` layout), and a superseded layout whose computation finishes late is not applied. Without animation frames (SSR, Node) the animated default applies the final positions at once instead of never moving the nodes.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Flow>`'s screen-reader-only keyboard instructions and live region are now hidden by inline styles, so they no longer render as visible text over the canvas when the optional `flowStyles` sheet is not injected. In development, `<Flow>` warns once per page when `flowStyles` is not loaded (it carries the hover/selection states, animated edges, focus rings and dark-mode variables); the sheet now includes a `--pyreon-flow-styles` marker for that check.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: a string in shared source can no longer become Swift or Kotlin code in the iOS and Android output.

  Some native emitters wrote strings without the compiler's quoters (`swiftStr` / `kotlinStr`), so text from a `.tsx` file ran as native code:

  - `@pyreon/validation`: `.regex()` and `@pyreon/validate`'s `.url({ protocol })` were written into a Swift raw string (`#"…"#`), where `\#(…)` still runs Swift. A `pattern` in an untrusted OpenAPI spec could reach this through lathe's native output. Patterns are now ordinary escaped strings, so a pattern that contains `"#` now lowers instead of being refused.
  - Kotlin `$name` / `${…}` templates stayed live in strings written with `JSON.stringify`. This affected chart theme, label and toolbox strings, flow node data, toolbars, edge types and the FlowWebView HTML, `useUrlState` string defaults, and `styled()`, token and rocketstyle values.
  - `@pyreon/dnd`: `useDraggable({ data })` keys were written raw inside `"…"`.
  - Values that become an enum case or identifier are now checked against fixed lists. An HTTP `method` other than GET, POST, PUT, PATCH or DELETE warns and is sent as GET. A flow `<Handle position>` other than top, right, bottom or left warns and the handle is not attached. Theme token names and rocketstyle state, size and property names that are not plain identifiers are skipped with a warning.

- [#4503](https://github.com/pyreon/pyreon/pull/4503) [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments and the flow README no longer point at the retired `examples/native-analytics` and `examples/native-viz`; their sources now live as the native compiler's `showcase-analytics.tsx` and `showcase-viz.tsx` fixtures. No runtime change.

- [#3953](https://github.com/pyreon/pyreon/pull/3953) [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three cases where native output failed to compile with no warning are fixed. All were found by compiling every package's documented `api[].example` through the real compiler and type-checking the result.

  - **A local with the same name as a prop** (for example `const edge = () => …` in a component whose props type has an `edge` field) is legal JavaScript but declares the same name twice on Swift (`invalid redeclaration of 'edge()'`). It now warns, naming the local, the prop and the fix.
  - **A helper wrapping a flow path builder** (`const curve = () => getBezierPath({…})`) was emitted on Swift as a function with no return type, so `curve().path` failed with `value of tuple type '()' has no member 'path'`. The helper is now typed. Plugin function lowerings can declare a `returns` type for this, and the five flow path builders do.
  - **A call to a Pyreon package function that nothing lowers** (`getSnapshot(model)`, `compose(…)`, `kinetic(…)` in a shape the lowering declined) was re-emitted verbatim, and the native build failed with `cannot find 'getSnapshot' in scope`. It now warns, naming the function and its package. The check reads the final emitted text, needs the source to call the name (a preset passed as a value does not count), and skips tags, hooks, web-only packages and anything an earlier warning already names. It also surfaces two documented fixtures (`feature-05`, `kinetic-03`) whose declined shapes had been silent.

  The documented `BaseEdge` example used the colliding name; it now uses `curve`, which also updates the generated reference and the MCP API reference.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d6e6abe`](https://github.com/pyreon/pyreon/commit/d6e6abed57089ca38125928ab254534915e37eaf), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4), [`28ec100`](https://github.com/pyreon/pyreon/commit/28ec10036dbbbd192b65c5503921d6e7fd1c5ccc), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/primitives@0.54.0

## 0.53.0

### Minor Changes

- [#3840](https://github.com/pyreon/pyreon/pull/3840) [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/flow` native lowering moves out of `@pyreon/native-compiler` into `@pyreon/flow` itself (`@pyreon/flow/native-plugin`). The compiler no longer names `@pyreon/flow` anywhere in its source (the boundary count goes 13 → 0), and `createFlow` / `useFlow`, `<Flow>` and its satellites, the edge-path / marker / layout helpers and `<FlowWebView>` are lowered by a plugin the package ships. Emitted Swift and Kotlin are byte-identical for every golden entry (536, 142 of them flow fixtures recorded from the parent compiler before the code moved; none updated).

  `@pyreon/native-compiler` gains the hooks a code-shaped library plugin needs beyond declarations and elements, each library-agnostic and exported through `@pyreon/native-compiler/plugin-api`: `CompilerPlugin.receivers` (calls, member reads and assignments ROOTED at a plugin declaration's binding — `flow.nodes.set(x)`, `flow.config.zoom = 2`), `functions` (plain `name(args)` helpers, claimed like hooks with alias resolution), `identifiers` (library constants), `memberReads` (reads recognised by shape, `MarkerType.Arrow`), `intrinsics` (lowercase DOM tags a plugin gives meaning to inside its own renderers), `prepareEmit` + `EmitContext.fileState` (a per-file pass that may add components), `propsTypes` (a library's imported props types, with inline-type-argument struct lifting), `intrinsicAdvice`, `unlowered[module].dropped`, `ElementLowering.aliasable`, and `DeclEmitter.lifecycle` (stable host + dispose lines). The parser facade (`ParseContext`) exposes the call's arguments and the AST readers a recognizer needs, and `EmitContext` gains `component()`, `structs`, `typeText`, `inferType`, `child`, `warnOnce`, `webView`, `layoutModifiersFor` and `isFunctionName`; Kotlin lowerings receive a `KotlinEmitContext` (`intArg`). The `flow-state` declaration kind is gone from `DeclIR` (it is an `ext` declaration owned by the plugin).

  `@pyreon/flow` ships the plugin (manifest `pyreon.native.plugin` + `modules`, optional peer on `@pyreon/native-compiler`), so `pyreon-native build|check` loads it when a source file imports the package. Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers `@pyreon/flow` (load `@pyreon/flow/native-plugin` yourself; `--no-plugins` turns it off); the flow helper functions are now claimed like hooks, so a same-named user function or foreign import is left alone instead of being lowered; `<Handle>`, `<NodeResizer>`, `<NodeToolbar>` and `<EdgeLabelRenderer>` are claimed through the import guard like every other element (a same-named user component is no longer mistaken for them); and the flow-specific advice in the "DOM/SVG element has no native lowering" warning appears only when the flow plugin is loaded. The generated `<FlowWebView>` host moved with it (`bun scripts/gen-flow-webview-host.ts`).

### Patch Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/primitives@0.53.0
  - @pyreon/native-compiler@0.53.0
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The framework-wide colour mode now reaches the rest of the framework.

  - **`@pyreon/core`:** `useProvidedColorMode()` returns the mode an app explicitly set (`<PyreonUI mode>` / `<ColorModeProvider mode>`), or `undefined` when none did. It is for components whose own default is not "follow the system", so adopting the shared mode never flips them on a page that never asked.
  - **`@pyreon/flow`:** with no `colorMode`, a flow takes the app's colour mode, and is still light when the app set none. An explicit `colorMode` still wins.
  - **`@pyreon/code`:** an editor created without a `theme` follows the app's colour mode once mounted in `<CodeEditor>`, live. An explicit `theme` still wins, and with no app mode the default is still light.
  - **`@pyreon/zero`:** the theme now also declares the CSS `color-scheme` on `<html>`, beside `data-theme`, in `setTheme`, on setup and in the pre-paint script. Native form controls and scrollbars follow it, and so does the shared colour mode, so a zero theme toggle reaches flow and the code editor with no wiring. **`themeScriptCspHash` changed with the script:** an app that pinned the old hash in its own `Content-Security-Policy` header must take the new value.
  - **`@pyreon/native-compiler`:** `useColorMode()` lowers to the platform scheme read, exactly as `useColorScheme()` does.
  - **`@pyreon/hooks`:** `useColorScheme()`'s docs point to `useColorMode()` for theming; it reads the OS only.

- [#3358](https://github.com/pyreon/pyreon/pull/3358) [`962e801`](https://github.com/pyreon/pyreon/commit/962e801c1f5c06fe7450908b332e724d7ec0279f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyboard and screen-reader accessibility for `<Flow>` (React Flow parity).

  - Nodes and edges are focus stops: `Enter`/`Space` select, the arrow keys
    move a node by 10 units (`Shift`: 100) with one undo entry per press,
    `Delete`/`Escape`/undo shortcuts bubble to the canvas. Opt out per element
    (`focusable: false`), per default (`nodesFocusable` / `edgesFocusable`) or
    wholesale (`disableKeyboardA11y`).
  - ARIA: nodes are `role="group"` + `aria-roledescription="node"` with an
    optional `ariaLabel`; edges are named buttons; both are described by
    visually-hidden keyboard instructions; a polite live region announces
    selection changes and keyboard moves. Decorative layers are `aria-hidden`
    and the edge layer is a named group so focusable paths stay exposed.
  - The canvas no longer sets an inline `outline: none` (which hid keyboard
    focus); `flowStyles` themes `:focus-visible` and honours
    `prefers-reduced-motion` — `fitView`/`animateViewport`/animated `layout()`
    jump under it (`config.reducedMotion` overrides).
  - `<Controls>` buttons carry `aria-label`s and the lock button is a real
    `aria-pressed` toggle (it was a no-op) that freezes pan, zoom and drag.

- [#3360](https://github.com/pyreon/pyreon/pull/3360) [`cb6132e`](https://github.com/pyreon/pyreon/commit/cb6132ea1042b48d24344631112cb17f3432504e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - React Flow API parity for the imperative surface.

  - Batch mutations: `getNodes`/`addNodes`/`setNodes`/`removeNodes`/
    `updateNodeData`, `getEdges`/`addEdges`/`setEdges`/`removeEdges`/`updateEdge`.
  - Viewport: `getViewport`, `setViewport(partial, { duration })`, `setCenter`,
    `zoomTo`/`zoomIn`/`zoomOut`/`fitView` accept `{ duration }`,
    `screenToFlowPosition` / `flowToScreenPosition` (the mounted canvas
    registers its rect); a plain write cancels an in-flight animation.
  - `hidden` and `deletable` on nodes and edges, `nodesDeletable` /
    `edgesDeletable` defaults.
  - `isValidConnection` config veto and `connectionRadius` drop snapping.
  - Automatic undo checkpoints on every structural mutation (`autoHistory`,
    default on; deduped against manual `pushHistory()`).
  - Listeners: `onEdgesChange`, `onSelectionChange`, `onViewportChange`,
    `onNodesDelete`, `onEdgesDelete`, `onNodeDrag` (per frame),
    `onConnectStart`/`onConnectEnd`, `onPaneClick`.

- [#3650](https://github.com/pyreon/pyreon/pull/3650) [`5223f9e`](https://github.com/pyreon/pyreon/commit/5223f9ebec5426337eebae9ac3c4813ab03e8144) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **@pyreon/flow**

  - Gestures are owned by ONE pointer. A `pointercancel` / `lostpointercapture` (an OS-interrupted touch) now ends the in-flight node drag, connection draw, rubber band or pan instead of leaving it live for the next unrelated move; a second finger no longer starts a pan or drives an active drag. The MiniMap pan honours `pointercancel` too.
  - Redo accepts Ctrl+Shift+Z whatever case `e.key` reports (Windows / Linux send `'Z'`) and Ctrl+Y; letter shortcuts compare case-insensitively.
  - **Behaviour change:** `onConnect` fires only for a user connection (a handle drag). Programmatic `addEdge` / `addEdges` / `paste` no longer fire it — observe them through `onEdgesChange` (`type: 'add'`). This matches React Flow and the native runtimes.
  - **Behaviour change:** removing a sub-flow parent (`removeNode(s)`, `deleteSelected`) removes its descendants and their edges instead of orphaning them.
  - `paste()` re-parents copied children onto the copied parent (keeping their relative position) and is one checkpoint / one write per collection.
  - **Behaviour change:** `fromJSON()` validates untrusted input — duplicate node/edge ids keep the first, dangling edges are dropped, a node without a valid position is placed at the origin — each with a `[Pyreon]` dev warning. Edges also get `defaultEdgeOptions` applied.
  - `toJSON()` no longer throws on function-valued node/edge `data` (one-level copies instead of `structuredClone`).
  - Measuring one node no longer re-derives every edge's geometry (per-node measurement gate), and a ResizeObserver delivery reads every node before committing all measurements in one batch.
  - `getEdge` is O(1); `updateNode` patches one index and writes nothing for an unknown id.
  - New `historyLimit` config (default 50).

  **@pyreon/dnd**

  - `useDraggable` / `useDroppable` / `useFileDrop` return a `ref` callback that registers an element that mounts LATER, follows a swapped element, and disposes on unmount; `element` is now optional. A signal-backed `element` getter re-resolves; a getter still `null` at setup warns in dev.
  - **Behaviour change:** `useDroppable`'s `onDrop(sourceData, { edge, data })` receives the drop location (captured before `overEdge` resets). New second generic `TSource` types `canDrop` / `onDragEnter` / `onDrop`'s source data.
  - `useSortable`: keyboard pickup mode (Space/Enter pick up, arrows move, Space/Enter drop, Escape cancel — all announced) alongside Alt+Arrow; new `disabled` option; a consumer-set item role is kept and a non-list container gets `role="list"`; the keyboard-instructions node moved OUT of the container (it was an invalid child of `<ul>` and defeated `<For>`'s bulk clear); a stale `itemRef(key)(null)` / `itemHandleRef(key)(null)` from a replaced row no longer disposes the live row; the focus-restore frame is cancelled on cleanup.
  - `useFileDrop`: new `onReject(files, reason)` and `'*'` / `'*/*'` accept wildcards.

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

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a generic parsed reverse-message channel and typed host-error callback to `FlowWebView`, and preserve arbitrary JSON-safe node and edge fields for bundled editor hosts.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add once-only hosted viewport commands and typed node, edge, and viewport events to the multiplatform flow bridge.

- [#3361](https://github.com/pyreon/pyreon/pull/3361) [`1348a49`](https://github.com/pyreon/pyreon/commit/1348a49390e41867f693674acfbf349c9322d182) Thanks [@vitbokisch](https://github.com/vitbokisch)! - React Flow interaction parity.

  - Every edge has an invisible hit area (`edgeInteractionWidth`, default
    20px; per-edge `interactionWidth`), so hairline edges are clickable.
  - Selected edges show endpoint handles; dragging one onto another handle
    reconnects that end (`reconnectable` / `edgesReconnectable` opt out).
  - `connectionLineType` + a custom `<Flow connectionLine>` component with
    accessor props; the built-in line now patches in place per pointer move.
  - Pan/zoom options: `panOnDrag` (boolean or button list), `panOnScroll` +
    `panOnScrollSpeed`, `zoomOnScroll`, `zoomOnPinch`, `zoomOnDoubleClick`,
    `selectionOnDrag`, `selectionMode: 'partial' | 'full'`, `preventScrolling`.
  - Keys: `deleteKeys`, `multiSelectionKey`, `selectionKey`, `zoomActivationKey`.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `<Flow colorMode>` now themes the canvas the way the web does. Both native renderers resolve the web's `--pyreon-flow-*` tokens per colour mode (`PyreonFlowPalette` — light mirrors the web fallbacks, dark mirrors `[data-color-mode="dark"]`) and paint the canvas background, default edge, edge labels, handles, resizers, reconnect controls, selection rectangle, minimap and background pattern from it. On iOS the mode is scoped to the flow (and the `<Panel>` overlays beside it) through `.environment(\.colorScheme)` instead of `.preferredColorScheme`, which re-themed the whole window; on Android `PyreonFlowColorMode` scopes a `MaterialTheme` and the palette the same way. The Compose canvas also fills the box it is given (the web's `width: 100%; height: 100%`) instead of wrapping to its Controls column. Device-proven on both targets: Panel position, marker rendering, reactive colour mode, a custom connection line, and `config.reducedMotion` suppressing viewport animation.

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

- [#3320](https://github.com/pyreon/pyreon/pull/3320) [`3bc29ff`](https://github.com/pyreon/pyreon/commit/3bc29ff0aea604decbd920ebf5da667a8a780380) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PyreonFlowEdgeCanvas` (iOS + Android) — prebuilt strokes, one viewport transform, and the Kotlin geometry verified for the first time.

  A stroke now builds its `Path`, parses its color and converts its dash ONCE (at construction on Swift; lazily on first draw on Android), and the canvas applies the viewport pan/zoom as ONE transform on the drawing context instead of transforming every edge. On the v1 draw path at E = 9,999 the Swift closure cost 6.9 ms per draw — 3.3 ms re-parsing hex colors, 2.6 ms rebuilding and re-transforming paths — at gesture rate; the prebuilt form under a context transform measured 0.65 ms on the same harness (0.71 -> 0.065 us per edge; 705 -> 71 us at E = 999). `PyreonFlowEdgeStroke` and the canvas are `Equatable`, so an unchanged draw list can be skipped with `.equatable()`. Stroke width and dash are in flow units and scale with the zoom through the transform (same visual result as before). Android's stroke cap is now `Butt`, matching the web SVG layer and the Swift twin (v1's rounded caps were a per-target divergence).

  Android: the pure geometry (`PyreonFlowEdgeSegment`, `PyreonFlowEdgeStroke`, the path builder, the hex parser) moved to `PyreonFlowEdgeGeometry.kt`, a `kotlinServices` group the co-source gate compiles AND runs a behaviour test against (functional `Path`/`Color`/`PathEffect` stubs) — v1's canvas file was `kotlinSdkOnly` and verified by nothing. The composable itself stays SDK-only and is ~20 lines. `pyreonFlowEdgePath(segments)` no longer takes the viewport; pass it to the canvas.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Carry Flow scroll, zoom, deletion-key, modifier-key, and scrolling-policy
  configuration through shared-source compilation to both SwiftUI and Jetpack
  Compose runtimes instead of silently replacing it with native defaults.

- [#3487](https://github.com/pyreon/pyreon/pull/3487) [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower Flow marker constants and the public marker resolution, ID, edge-pair,
  and collection helpers to equivalent Swift and Kotlin implementations.

- [#3319](https://github.com/pyreon/pyreon/pull/3319) [`bd6a184`](https://github.com/pyreon/pyreon/commit/bd6a1844502e029f5d71f5584f0d4d91d8f88907) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PyreonFlowState` (iOS + Android) — id-keyed storage, per-node observation, and three web-parity fixes.

  **Performance (measured on the same harness before/after, Apple M3 Max, per-file `-O` = the build every device gate runs):** a single `updateNodePosition` no longer invalidates every node view — Swift went from 1000/1000 trackers fired per drag frame at N=1,000 to only the moved node's readers; the id lookup on the drag path went from an O(n) generic array scan (452 µs at N=10,000) to an O(1) hash on a non-generic key (5.3 µs); `getNode` 1035 → 1.0 µs; `isNodeSelected` 20 → 1.3 µs (selection is now an insertion-ordered list PAIRED with a set); a 10,000-view render pass 97 → 14 ms; `deleteSelected` 1533 → 647 µs. Android mirrors it on `mutableStateMapOf` (per-key snapshot state) + `mutableStateListOf` for order: `updateNodePosition` 40 → 0.02 µs, `getNode` 22.6 → 0.02 µs at N=10,000, and no N-reference list is allocated per pointer-move any more. `nodes` is now DERIVED (a read subscribes to every node — use `getNode(id)` in per-node views, it is the per-node subscription point).

  **Parity fixes (each was a silent divergence from the web engine):** `selectAll` no longer clears the edge selection (web `selectAll` only replaces the node set); a seeded or added edge without a `type` now reads `"bezier"` (the web `normalizeEdge` default) instead of `nil`/`null`; Swift `containerSize` is a `PyreonFlowContainerSize` struct (the Kotlin spelling) instead of a tuple — hand-written SwiftUI hosts assign `PyreonFlowContainerSize(width:height:)`.

  The Kotlin co-source verify gate gained a functional `SnapshotStateMap` stub so the Android behaviour test still RUNS.

- [#3524](https://github.com/pyreon/pyreon/pull/3524) [`d48d079`](https://github.com/pyreon/pyreon/commit/d48d079c3afdd5809da6aa06177fcbf9533f6d0f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `moveSelectedNodes` is now a positioned move on the web engine, exactly like `updateNodePosition` and the Swift/Kotlin engines: a nudge snaps to the grid when `snapToGrid` is on, clamps to the node extent, and reports every moved node through `onNodesChange`. Keyboard arrow nudges therefore land on the grid instead of one pixel step off it. `isNodeVisible` resolves a child node through its parent chain (the absolute position `fitView` and `focusNode` already used) instead of its parent-relative offset.

  Both divergences were surfaced by the shared native-parity fixture, which now also covers grid and object snapping, `toJSON`/`fromJSON` round-trips, clipboard copy/paste, edge waypoints, `fitView`/`setCenter` against an explicit container size, `flowToScreenPosition`, absolute positions, child nodes, overlaps, proximity connections, search and collision resolution on web, iOS and Android.

- [#2933](https://github.com/pyreon/pyreon/pull/2933) [`e30515b`](https://github.com/pyreon/pyreon/commit/e30515ba1a82185614f7dd33e6d6687c1bfb23bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Replace `elkjs` with a built-in layout engine — one fewer dependency, and the only copyleft one in the tree.

  `elkjs` is a GWT-compiled port of the Eclipse Layout Kernel: ~1.4 MB of generated JavaScript under EPL-2.0, fetched at first `.layout()` call, to produce — in the end — one `{ x, y }` per node. Everything else it computed (edge sections, ports, hierarchy) was discarded by the caller.

  All seven algorithms are now implemented directly: `layered` (Sugiyama — cycle breaking, longest-path layering, median-heuristic ordering with adjacent transposition), `tree`, `force` (Fruchterman–Reingold), `stress` (majorisation over BFS distances), `radial`, `box` and `rectpacking`.

  The engine is **lazy-loaded**, exactly as elkjs was — an app that renders a flow but never calls `.layout()` pays nothing. What changes is the size of what gets fetched: a ~2 KB chunk instead of ~1.4 MB. `@pyreon/flow`'s main entry is unchanged.

  **`computeLayout` keeps its async signature** — a caller awaiting it still works — but the engine underneath is pure and synchronous, so layouts are now **deterministic**: the same graph always produces the same positions, which elkjs did not guarantee.

  **Measured against elkjs across all seven algorithms** on four graph shapes.

  **Zero overlapping nodes everywhere** — a stronger guarantee than elkjs, whose stress layout leaves 22 / 6 / 29 overlapping pairs on the same graphs. Physical layouts (force, stress, radial) get a bounded overlap-relaxation pass, since optimising distance does not imply separation.

  Crossings: we WIN clearly on force (0/1/8 against ELK's 34/19/135) and match on chains, trees and cycles. We LOSE on `layered` for a 20-node DAG (8 against 0), on `tree` for a 40-node DAG (56 vs 16), and on `radial` (145 vs 67). ELK's layered pipeline uses Brandes–Köpf coordinate assignment and a full layer sweep; this uses a median heuristic with transposition, so expect comparable structure and more crossings when graphs get dense.

  **Performance at 1000 nodes** (median of 7 warm runs), after fixing three quadratic hot paths plus a round of allocation work — numeric grid keys instead of `\`${cx},${cy}\``strings, no argument-list spreads, a flattened pivot-distance buffer,`sqrt`over`hypot`:

  |                          | before   | after    |
  | ------------------------ | -------- | -------- |
  | layered                  | 2,618ms  | **5ms**  |
  | force                    | 53,441ms | **72ms** |
  | stress                   | 8,312ms  | **56ms** |
  | radial                   | —        | **5ms**  |
  | tree / box / rectpacking | —        | **≤1ms** |

  Quality is byte-identical before and after the optimisation work — same crossing counts on every graph, still zero overlaps — so the speedups are behaviour-preserving.

  **Verified through the render path too**, in real Chromium: five specs mount a `<Flow>`, run each algorithm, and read `getBoundingClientRect()` from the DOM rather than the returned numbers — no visual overlap, children below parents, `RIGHT` laying out across the screen, and a tall node genuinely pushing the next layer down (proving measured boxes reach the engine). Bisect-verified: an all-zeros layout fails four of the five.

- [#3043](https://github.com/pyreon/pyreon/pull/3043) [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pointer-path performance overhaul (P4–P8 of the fundamentals perf campaign). Measured in happy-dom at the stated sizes:

  - **History snapshots are shallow array copies** instead of `structuredClone` — `pushHistory` (it runs inside node-grab pointerdown) drops from ~1.13ms to ~0.002ms per call at 1000 nodes / 1000 edges, and undo/redo now work with non-cloneable node `data` (a function-valued callback previously threw `DataCloneError`). Safe because every write path replaces changed node/edge objects immutably — the same invariant the per-id equality gates already rely on. In-place mutation of node objects remains unsupported (it never rendered); undo cannot restore such mutations, and effectively could not before either.
  - **Object snapping precomputes candidate guide lines once per drag** (`_createSnapSession`, internal; `SnapSession` type exported) instead of an O(N) scan with N allocations on every pointermove. Behavior change for MULTI-node drags: co-dragged nodes are no longer snap candidates — they move rigidly with the pointer, so snapping against them produced oscillating feedback.
  - **Selection is per-id gated.** New `isNodeSelected(id)` / `isEdgeSelected(id)` reactive O(1) membership reads backed by per-id `{ equals: Object.is }` computeds — a selection change re-runs O(changed) node thunks instead of all N (20 selection changes at 300 mounted nodes: ~210ms → ~9ms; the old `selectedNodes().includes(id)` per-thunk scan was O(N²)). New bulk `selectNodes(ids, additive?)` replaces the rubber-band commit's O(K²) additive loop (300-node band: ~3000ms → ~0.3ms).
  - **MiniMap patches in place** (static mount, keyed rows, reactive attr thunks) — a pan/zoom frame creates ZERO elements (was ~306 element creations per viewport write at 300 nodes; a 60-frame burst: ~302ms → ~2ms).
  - **ONE shared ResizeObserver** measures all node wrappers (was one observer per node: 301 → 2 at 300 nodes).
  - **Rubber-band / connection pointermoves reuse the container rect** captured at gesture start (was a forced-layout `getBoundingClientRect` per move; invalidated on container resize).
  - **A drag frame is one batched reactive drain**, and helper-line writes are value-gated (unchanged guides write nothing — ~2 signal writes/frame → 1).
  - **Selection box, helper-line guides, and Controls patch in place**; Controls buttons no longer remount on zoom changes (the zoom % moved into an inner text thunk — pan already stopped remounting when the reactivity default value gate landed).

  Honest non-mover: total drag-frame wall clock at 300 nodes / 300 edges stayed ~0.3ms/frame in happy-dom — that path is dominated by the keyed reconcile + per-id refresh machinery, not by the removed work. The wins above are eliminated allocations, forced-layout reads, observers and remounts, plus grab latency, selection, and rubber-band costs.

- [#3365](https://github.com/pyreon/pyreon/pull/3365) [`b8e36e5`](https://github.com/pyreon/pyreon/commit/b8e36e54515f5c5503e6373a5c4b57cdbdcbebe9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Portaled overlay layers.

  - `<EdgeLabelRenderer>` renders HTML edge labels for custom edges into a
    layer inside the viewport; `EdgeComponentProps` gains `labelX`/`labelY`.
  - `<NodeToolbar nodeId>` is portaled into a container-level layer: it follows
    the node through pan/zoom without being scaled or clipped and sits above
    every node (`align` added). Without `nodeId` the inline form is unchanged.
  - A pointerdown on a toolbar or a `.nopan` element never starts a canvas pan.

- [#3590](https://github.com/pyreon/pyreon/pull/3590) [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close the remaining React Flow gaps on web, iOS and Android.

  - `getIntersectingNodes`, `isNodeIntersecting` and `getNodesBounds` on the flow instance.
  - `connectionMode: 'strict' | 'loose'`. Under the default `'strict'`, a connection may start from either handle type and drops only on the opposite type; starting from a target handle builds the edge from source to target. Check any drop logic that assumed a drag always starts from a source handle. `'loose'` connects any handle to any other.
  - `zIndex` on nodes and edges, plus `elevateNodesOnSelect` (default `true`) and `elevateEdgesOnSelect` (default `false`). **Behaviour change:** a selected node now draws above the nodes around it.
  - The context-menu listeners (`onNodeContextMenu`, `onEdgeContextMenu`, `onPaneContextMenu`) and the hover listeners (`onNodeMouseEnter` / `Leave`, `onEdgeMouseEnter` / `Leave`). While a context-menu listener is registered, the browser's own menu is suppressed for that target. On iOS and Android the context menu opens on a long-press, and hover needs a pointer.
  - Auto-pan while a node or a connection is dragged near the canvas edge: `autoPanOnNodeDrag`, `autoPanOnConnect` and `autoPanSpeed`. **Behaviour change:** it is on by default.
  - The `<BaseEdge>`, `<EdgeText>` and `<ViewportPortal>` components, and the `EdgeComponentProps` type is now exported. `<BaseEdge>` and `<EdgeText>` lower natively. `<ViewportPortal>` is web-only; the compiler names it and drops it.

- [#3363](https://github.com/pyreon/pyreon/pull/3363) [`5ffa145`](https://github.com/pyreon/pyreon/commit/5ffa145a340cead2bcf7ee0f0bb47d546f8fb512) Thanks [@vitbokisch](https://github.com/vitbokisch)! - React Flow structure parity.

  - Sub-flows: a child (`parentId`) keeps a RELATIVE position and renders at
    the absolute one; parents carry their children on drag (no double move
    when both are selected); edges, `fitView`, `focusNode`, the selection box,
    culling and the minimap use absolute positions; parents render first.
    `extent: 'parent'` / a box extent clamp a dragged node; `expandParent`
    grows the parent.
  - `<MiniMap>` pans on drag and zooms on wheel (`pannable` / `zoomable`).
  - `<Controls>` accepts children.
  - `<Flow colorMode="dark" | "system">` + a dark value for every
    `--pyreon-flow-*` variable in `flowStyles`.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `FlowWebView` to the native WebView bridge on iOS and Android, including the built-in host, live graph and command updates, reverse-channel callbacks, and static host styling. Add generated-host freshness and public-prop totality ratchets so the web and native contracts cannot silently drift.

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

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On Android, custom edges and custom connection lines drawn with `<path>` now render at the right size. They were drawn in pixels instead of dp, so they came out smaller by the screen density (about 2.6× on a typical phone) and landed in the wrong place. The built-in edges were already correct, and iOS was unaffected.

- [#3536](https://github.com/pyreon/pyreon/pull/3536) [`ff8b5ba`](https://github.com/pyreon/pyreon/commit/ff8b5ba3126df102a22d38c088f489729b25ae6b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Compose flow renderer now measures graph and viewport units in dp, the way the SwiftUI renderer uses points and the web uses CSS px. It used device pixels, so a 150-unit node was only ~57dp wide on a 420dpi phone, and its 48dp resizer hit targets covered the whole node: a tap on the node landed on a resizer and never selected it. Node sizes, handles, resizers, reconnect controls, edge labels, toolbars, the edge canvas, the background pattern and the minimap all convert through the density at the view boundary; the engine is unchanged.

- [#3372](https://github.com/pyreon/pyreon/pull/3372) [`6c572fd`](https://github.com/pyreon/pyreon/commit/6c572fdbad7b6c2a42673fa0de0bda1d69e1620b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: the README no longer describes auto-layout as lazy-loaded elkjs — the
  package ships its own seven-mode engine, code-split, with no layout
  dependency.

- [#2763](https://github.com/pyreon/pyreon/pull/2763) [`56c87ab`](https://github.com/pyreon/pyreon/commit/56c87abe15cd8d96fa7446d09426ba7515bf33b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Single-node drag no longer fans out to every node and edge. A drag frame writes the whole `nodes()` array, and the shared `nodeMap`/`edgeMap` computeds notify unconditionally — so every node's class/style/data thunk re-ran and every edge recomputed its full geometry on every pointermove, even when untouched (O(N + E) per frame). Per-node/per-edge thunks now subscribe through per-id `computed(() => nodeMap().get(id), { equals: Object.is })` gates (every write path preserves untouched objects' identity), and edge geometry is memoized per edge with the two per-ENDPOINT node computeds as its deps — a single-node drag frame re-runs only the moved node's thunks plus its touching edges' geometry: O(1 + deg). Measured at 300 nodes / 300 edges: ~6.7–8.7 ms/frame → ~0.26 ms/frame (~25–33×), with unmoved-node and unmoved-edge thunk re-runs going from 299 + 298 per frame to 0. The per-id computeds are instance-cached, created detached from the mounting component's scope (an instance outlives any one `<Flow>` mount), swept when their id leaves the graph, and disposed with the instance.

- [#3378](https://github.com/pyreon/pyreon/pull/3378) [`814cd1c`](https://github.com/pyreon/pyreon/commit/814cd1c8530e12be7dc74a4e913ae475a90bc099) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The edge-geometry engine is now expressible in the multiplatform (PMTC)
  subset, which is the prerequisite for crossing it to iOS/Android: the five
  path builders take NAMED, exported param interfaces (`BezierPathParams`,
  `SmoothStepPathParams`, `StepPathParams`, `StraightPathParams`,
  `WaypointPathParams`) instead of inline object types, read their fields
  explicitly rather than through defaulted destructuring, and
  `getHandlePosition` / `getEdgePath` return once instead of per switch case.
  Structurally identical types and identical output — a docs win on the web
  side, and PMTC warnings over the geometry drop from 10 to 4 (the remaining
  four are type-SHAPE issues in the shared types, named in the flow native
  route notes).

- [#3534](https://github.com/pyreon/pyreon/pull/3534) [`4d017d0`](https://github.com/pyreon/pyreon/commit/4d017d0d9838089a863b625ebe32c4ed720c8a3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Expose Flow connection handles with explicit button semantics on native SwiftUI and Compose hosts, improving keyboard and assistive-technology discovery of interactive endpoints.

- [#3665](https://github.com/pyreon/pyreon/pull/3665) [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ensure native iOS flow handles claim connection drags inside scrolling layouts.

- [#3529](https://github.com/pyreon/pyreon/pull/3529) [`45f50e7`](https://github.com/pyreon/pyreon/commit/45f50e76087d024702137086a033b0c324c96798) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native iOS: each flow node now has its own accessibility frame and receives drags. Nodes were placed with `.position`, which reported the whole canvas as every node's frame; they are now offset in a top-leading stack with the offset applied after the gestures, so the hit area moves with the node.

- [#3367](https://github.com/pyreon/pyreon/pull/3367) [`7af545c`](https://github.com/pyreon/pyreon/commit/7af545c2bc6e23de1ee087b5a82bc33d6db6f705) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `layout()` always anchors the result at the origin. The per-algorithm
  normalisation ran BEFORE overlap relaxation, which can push boxes past the
  origin on crowded graphs — `force`, `stress`, `radial` and `tree` returned
  negative positions on random graphs (found by the new seeded property sweep:
  layouts, path builders, edge geometry, JSON and undo/redo round-trips).

- [#3101](https://github.com/pyreon/pyreon/pull/3101) [`25d8f3c`](https://github.com/pyreon/pyreon/commit/25d8f3c9903c792c17ca93ed0a1d3f3de1b2d2ed) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: O(n) layout position application (was O(n²))

  Applying a computed layout to the nodes ran `positions.find((p) => p.id ===
  node.id)` inside `nds.map(...)` — O(nodes²), which shows up on large graphs after
  every layout run. The _animated_ branch already indexed positions into a `Map`
  and used `.get(node.id)`; the non-animated branch just never got the same
  treatment.

  Index `positions` by id once (O(n)) and look each node up in O(1). Behaviour
  identical. Bisect-verified: with the old `find` form the position application
  calls `Array.prototype.find` once per node (N); the indexed form calls it 0.

- [#3370](https://github.com/pyreon/pyreon/pull/3370) [`db7109c`](https://github.com/pyreon/pyreon/commit/db7109c6122ac2982016953bb81220b53203a410) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Perf: a node measurement is an O(1) in-place write with a forced notify
  instead of a copy of the whole measurements Map per node (a 1,000-node mount
  copied ~500,000 entries before the first frame); `getNode` reads the id map
  instead of scanning the node array on every drag frame.

- [#3377](https://github.com/pyreon/pyreon/pull/3377) [`940483d`](https://github.com/pyreon/pyreon/commit/940483d290af1addef4105ce4812ced832fb1d6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: clicking the minimap did nothing in real (vite-plugin-compiled) apps.
  `<MiniMap>` resolved its instance with a prop-derived `const`, which the
  compiler inlines into the click handler — so at click time it re-ran
  `useContext(FlowContext)` outside the setup frame, got `null` and threw.
  The panel rendered fine, which is why every existing test passed.

- [#3502](https://github.com/pyreon/pyreon/pull/3502) [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation truth for the native tier: the manifest, README and multiplatform docs now say what is proven where (state/algorithm parity by matching Swift and Kotlin fixtures, emit by both toolchains, rendered host + counts + zoom + selection on device; gestures, keyboard equivalents and reduced motion not yet device-asserted), name the browser-only members (`FlowLayersContext`, `flowStyles`), and stop listing `@pyreon/flow` among packages that cannot render natively.

- [#3576](https://github.com/pyreon/pyreon/pull/3576) [`5094f1f`](https://github.com/pyreon/pyreon/commit/5094f1fd81557247e534e87f5ea47095005a1653) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `multiSelect: false` now disables additive selection everywhere, not just the drag-select box. On web, `selectNode(id, true)`, `selectNodes(ids, true)` and `selectEdge(id, true)` used to add to the existing selection even with `multiSelect: false`. They now replace it, which is what the option documents and what both native engines already did. A shared web-oracle parity scenario found the gap.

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

- [#3300](https://github.com/pyreon/pyreon/pull/3300) [`ac92f5a`](https://github.com/pyreon/pyreon/commit/ac92f5a8b1b9d88cac4cbccc6a7593d0c2025f63) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PyreonFlowState.deleteSelected()` was quadratic on both native targets. It was built from the CRUD primitives — one `removeNode`/`removeEdge` call per selected id — and each `removeNode` re-scans the whole `nodes` AND `edges` collections, so K selected nodes cost O(K x (N + E)) rather than O(N + E). "Select all, then delete" is the shape that makes K = N: on a thousand-node graph that is roughly a million comparisons for one keypress instead of a couple of thousand.

  The web engine this port is documented as byte-aligned with does not do that — its `deleteSelected` builds `Set`s from the selection once and does a single `filter` pass over each collection, with the edges predicate covering both concerns at once (connected-to-a-removed-node, and independently-edge-selected). Both native runtimes now use that same shape, including the reference's second branch for the edges-only case.

  No behaviour change: the loop and the single-pass form produce identical node/edge/selection state, which is what the added specs pin.

- [#3572](https://github.com/pyreon/pyreon/pull/3572) [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native flow edge labels now take hardware-keyboard focus on iOS and Android, like the web's focusable edge path. Enter or Space selects the focused edge. Before, an edge was reachable by VoiceOver and TalkBack only. `handleKeyboardCommand` gains an optional `edgeId` for this.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An inline `<svg>` inside a native Flow node, edge or connection-line renderer now draws natively on iOS and Android instead of being dropped with a pointer to `<FlowWebView>`. Every SVG shape (`path`, `rect` including rounded corners, `circle`, `ellipse`, `line`, `polyline`, `polygon`, and shapes inside `<g>`) becomes path data drawn in one canvas, sized from `width` / `height` (or the `viewBox` aspect) and scaled by the `viewBox` with the default `xMidYMid meet` or `preserveAspectRatio="none"`. `fill`, `stroke` and `stroke-width` inherit from the `<svg>` and `<g>` as they do in SVG. A dynamic attribute (`cx={…}`) is interpolated into the path at runtime. What does not lower (`<text>`, gradients, `transform`, dynamic children) is named in a warning.

  Plain `<div>`, `<p>` and `<span>` in a Flow renderer now lower in the two cases where the native layout provably matches the browser's: text-only content becomes a text run, and a `<div>` of block children (or a single child) becomes a flush-left, gap-free stack. A `class`, a `style`, an event handler or inline-flow children keep the existing warning. Outside a Flow renderer, both `<svg>` and DOM elements keep their warning.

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

- [#3527](https://github.com/pyreon/pyreon/pull/3527) [`d72ba24`](https://github.com/pyreon/pyreon/commit/d72ba243a985c6d187f0a21882d4213dabd8b4e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fixed on iOS: a flow node with no explicit `width` / `height` expanded to fill the whole canvas instead of sizing to its content. SwiftUI's `.frame(minWidth:)` grows with the proposal and `.position` proposes the entire canvas, so every auto-sized node became canvas-sized — nodes overlapped and swallowed each other's taps and drags, and the measured size fed edge anchoring the canvas box rather than the node. Nodes now shrink to fit with a minimum, which is what the web's `min-width` node box does. Found by the first device test to render a `<Flow>` canvas.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Route SwiftUI Flow magnification through the canvas container so pinch-to-zoom works when the gesture begins over rendered graph content.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<path d="…">` in a native Flow custom edge or connection line now renders natively for any path data. Before, only path-helper results and the connection line's `path()` accessor lowered, and a path string such as a template literal or a constant was dropped. The Swift and Kotlin runtimes now parse SVG path data themselves, covering every command (M L H V C S Q T A Z, absolute and relative) with arcs converted to cubic curves.

  The paint now follows the browser's rules for an SVG path: fill defaults to black, stroke to none and stroke width to 1, and a `style` declaration beats the matching attribute. Previously the native default was a grey stroke with no fill, and `style` was read by taking its first hex colour.

- [#3590](https://github.com/pyreon/pyreon/pull/3590) [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native flow view fixes found while device-testing the React Flow parity work.

  - A raised node (selected, dragged, or with a `zIndex`) no longer covers the connection handles and resize handles on iOS and Android. They now take their own node's stacking, as on the web, where they are the node's children.
  - The auto-pan loop on iOS now runs only while the pointer is in the edge band, not for the whole drag. Android had the same fix.
  - Native edge labels (the built-in label and `<EdgeText>`) use the web's 11px size. They were 12pt on iOS and the platform default on Android.
  - `flow.updateNode(id, { zIndex: 5 })` and `updateEdge(id, { zIndex: 3 })` now compile on Android. An integer literal was emitted into a `Double` field.
  - `<ViewportPortal>` on iOS and Android now gets one accurate warning (that it was dropped), not also an import-time warning saying the build fails.
  - Android flow animations (`animateViewport`, `fitView`, an animated `layout`) ran their frames on a background `Timer` thread, so `onViewportChange` / `onNodesChange` listeners were called off the main thread and any that touched a View crashed with `CalledFromWrongThreadException`. Frames now go through `PyreonFlowFrames.scheduler`, which `PyreonFlowView` sets to the main looper the first time it renders. Hand-written Kotlin that animates a flow before any view exists can call `pyreonFlowUseMainThreadFrames()`.

- [#3356](https://github.com/pyreon/pyreon/pull/3356) [`fd9ea18`](https://github.com/pyreon/pyreon/commit/fd9ea1867a48c3d1f42217a19032f971c2859ddb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Production hardening from the 2026-09 deep audit.

  - `addNode` refuses a duplicate id (dev-warns naming it) instead of silently
    corrupting the id map and `<For>` keying; `addEdge` dev-warns when an
    endpoint is not in the graph; `<Flow>` dev-warns once per unknown
    `nodeTypes` key instead of silently rendering the default node.
  - The shared node `ResizeObserver` is disconnected when the last node leaves;
    `dispose()` releases the undo/redo snapshots; the unknown-handle warning
    cache is bounded.
  - `flowStyles` and the anchoring/marker helpers are documented in the
    manifest (MCP `get_api`); the docs gain an SSR and hydration section; a
    `@pyreon/flow::core` import budget locks that a flow which never calls
    `layout()` does not pull the layout engine. Dead elkjs residue removed from
    the tests.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `instance.config` no longer holds the initial `nodes` and `edges` arrays, which are read once at creation. Keeping them pinned every initial node and edge for the instance's lifetime, including ones later removed.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs and manifest: `@pyreon/flow` is now declared `service-backend` rather than `web-only`, because its default API has a web engine and a native Swift/Kotlin port. The flow docs gain an "iOS and Android" section covering four things: what renders natively, what stays browser-only and why, how parity is verified, and the known platform limits. The README's Multiplatform section had grown stale and contradicted itself; it is rewritten.

- [#3536](https://github.com/pyreon/pyreon/pull/3536) [`ff8b5ba`](https://github.com/pyreon/pyreon/commit/ff8b5ba3126df102a22d38c088f489729b25ae6b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Give native handles, resizers, and edge-reconnect controls independent accessibility frames and platform-sized hit targets so assistive technology and touch gestures can target them reliably.

  The Compose hit targets' 48 minimum is a DP floor: it is converted to px before dividing by the zoom, so a 420-dpi device gets a 48dp target rather than 48px (18dp).

- [#3572](https://github.com/pyreon/pyreon/pull/3572) [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native iOS flow view now routes every hardware key press through one public function, `pyreonFlowHandleKey`, instead of a private mapping inside the view. Behaviour is unchanged. The change lets the native test suite prove Return, Escape, Delete and Backspace, which the iOS simulator's UI-test tooling cannot deliver.

- [#3569](https://github.com/pyreon/pyreon/pull/3569) [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Assign SwiftUI keyboard focus when a native Flow node is activated so hardware arrow-key movement reaches the focused node reliably.

- [#2756](https://github.com/pyreon/pyreon/pull/2756) [`19234c2`](https://github.com/pyreon/pyreon/commit/19234c2c6541eb2ceb9c38edf9ea8f650edc2eb2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pan/zoom no longer remounts the entire graph. The viewport div was rendered by a reactive child accessor that read `viewport()` at its top — so every wheel tick, pan pointermove, and `animateViewport` frame tore down and re-created every node div (plus its ResizeObserver) and every edge path. The viewport div is now mounted statically with only its `style` string reactive: pan/zoom is one transform write per frame. Measured (happy-dom, 300 nodes/299 edges, 100 viewport writes): ~68ms/write → ~0.014ms/write, and zero element creations per write (was the whole subtree). Element identity across pan/zoom is now locked by bisect-verified regression tests; real-Chromium flow suites and the app-showcase e2e (wheel-zoom spec compiled through the real vite-plugin) pass unchanged.

- [#2922](https://github.com/pyreon/pyreon/pull/2922) [`8aeffe0`](https://github.com/pyreon/pyreon/commit/8aeffe09bf62ea08af1278c45ecdaf26d1a04cb6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship the MIT LICENSE file in the package tarball

  These eight published packages were missing a `LICENSE` file. The repo's
  own rule has always been that every package carries one ("Every package
  MUST have `LICENSE` (MIT) and `README.md` — no exceptions"), but nothing
  enforced it, so the gap went unnoticed.

  No runtime change. It matters anyway: consumers, vendoring tools and
  licence scanners read the file from the tarball, and its absence makes an
  MIT-licensed package look unlicensed at the point where that question is
  actually asked. A gate now keeps every workspace covered.

- [#3682](https://github.com/pyreon/pyreon/pull/3682) [`0f89399`](https://github.com/pyreon/pyreon/commit/0f89399bace3aced249b79a5d1bd8bfde76b19db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `historyLimit` now works on iOS and Android. The native `PyreonFlowState` engines had a fixed undo depth of 50. They now expose a mutable `historyLimit` with the web clamp: a positive finite value is floored, and anything else means 50. PMTC lowers `createFlow({ historyLimit })` and `flow.config.historyLimit` reads and writes. Before this, the key was dropped with a warning.

  The web engine now reads `config.historyLimit` each time it records a checkpoint, the same way it already reads `autoHistory`. A write to `flow.config.historyLimit` therefore takes effect, as it does natively. A lowered limit trims the extra checkpoints on the next push.

  Two emit fixes found while testing this:

  - Swift `PyreonFlowState(...)` arguments are now emitted in the init's declaration order. Before, a config combining `autoHistory` with `fitViewPadding`, or `connectionRules` with any later key, did not compile.
  - A whole-number write to a `Double` Flow config property, such as `flow.config.minZoom = 1`, now compiles on Kotlin.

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

- [#2850](https://github.com/pyreon/pyreon/pull/2850) [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two reactivity/correctness fixes found by running `pyreon doctor` against the
  framework itself, plus the rule-option support that made the remaining reports
  resolvable.

  - **Flow's `handlePointerUp` fired one notify cycle per selected node.** Its
    three branches (rubber-band / drag-end / connection-drop) are sequential and
    can co-occur, and the rubber-band branch calls `clearSelection()` plus
    `selectNode()` once per hit node — so a band over 100 nodes fired 100+ cycles
    and re-rendered the canvas each time. One pointerup is now one transition.

  - **`createActorId`'s fallback could collide.** The doc comment states two live
    peers must not share an id, but the non-`crypto.randomUUID` path was
    `Date.now()` + `Math.random()`, which repeats within a millisecond and is a
    birthday risk besides. It now prefers `crypto.getRandomValues` (far more widely
    available than `randomUUID`, which requires a secure context) and its last
    resort mixes in a per-process monotonic counter, so two ids from one process
    can never collide by construction and the random field only has to separate
    processes.

  - **`exemptPaths` on six rules that documented the convention but never read it.**
    `toast-a11y`, `no-href-navigation`, `no-inline-style-object`,
    `prefer-use-is-active`, `no-effect-in-mount` and `prefer-field-array` all
    inspect a call site, so the file that _implements_ the thing being recommended
    reports against itself — `link.tsx` renders the `<a href>` that `<Link>`
    wraps, and the toast row computes `role` from severity in its definition
    rather than at the `<ToastItem>` call site. Resolving that in-rule needs the
    parent chain, which oxc's visitor does not provide, so these now honour the
    documented `exemptPaths` option instead. Each still fires normally everywhere
    else.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3066](https://github.com/pyreon/pyreon/pull/3066) [`d259c0c`](https://github.com/pyreon/pyreon/commit/d259c0c105427010a8c69b539b15f99b8342792c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Harden the flow webview host-HTML builder against a quote in developer-supplied
  color config breaking the generated page.

  `buildFlowHostHtml` interpolated the `edgeColor`/`nodeFill`/`nodeStroke`/
  `labelColor` config into JS string literals and one `innerHTML` attribute, so a
  value containing `'` broke out of the string. These are developer configuration
  (never user data by design), so this is footgun-removal / correctness, not a
  user-facing vulnerability — but a color with a quote should not corrupt the page.

  Fix: the colors run through a `safeColor` allowlist (CSS-color tokens only) that
  neutralizes every interpolation site at once. Valid hex / `rgb()` / named colors
  are unaffected.

- [#3153](https://github.com/pyreon/pyreon/pull/3153) [`0653ff0`](https://github.com/pyreon/pyreon/commit/0653ff0c23ae1303cb0854598d1137a424104b86) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Close two escapes in the WebView host page that could not do what they claimed

  The host-page builders wrote a `background` value into a `<style>` body with `&quot;` escaping and an inlined engine bundle into a `<script>` body with a `</` → `<\/` replacement. Both are the wrong escape for their context.

  `<style>` is a RAW-TEXT element: character references are never decoded inside it, so `&quot;` was inert and a `</style>` in the value closed the element and put everything after it into the document. A real CSS colour or gradient never contains `<`, `>`, or a quote, so those are dropped now — lossless for every valid value, and `background: '#0b0d12'` and `rgb(11 13 18 / 80%)` still reach the sheet verbatim.

  For the script body, `</` → `<\/` stops the element being CLOSED but not the tokenizer entering the script-data-DOUBLE-escaped state, which it does on `<!--` followed by `<script`. In that state the page's own literal `</script>` no longer ends the element and the rest of the document becomes script content. `<!--` is broken too now. Both replacements are identity escapes in the string and regex contexts a bundle actually contains these bytes in (`\/` is `/`, `\-` is `-`), so the JS is unchanged; the one shape they alter is an Annex-B `<!--` HTML-like comment in code position, which no bundler emits.

  A `<script src>` URL is now escaped for its attribute context (`&` first, then `"` and `<`) rather than `"` alone.

  These are developer-supplied options rather than request data, so this is defence-in-depth — but a PR earlier in this cycle hardened these exact functions for the JS-string context and left both of these, and an app deriving a theme colour from content would have been exposed.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A changed `html` now reloads a web-hosted page, as it already did on iOS and Android. The web `<WebView>` and the `FlowWebView`, code and rich-text wrappers each read `html` once at setup, so a reactive swap kept the first page running forever. The new document gets the reverse bridge and the current `data` on load, the same as the first one.
- Updated dependencies [[`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`b9c82f6`](https://github.com/pyreon/pyreon/commit/b9c82f6123f8d47481557b86b310914f5962a690), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb)]:
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/primitives@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Minor Changes

- New `@pyreon/flow/webview` subpath — host a flow diagram inside a native `<WebView>` (WKWebView / Android WebView) so a graph renders on every target from one source, driven by the same `{ nodes, edges }` model as `<Flow>`. `buildFlowHostHtml()` builds a FULLY self-contained SVG diagram renderer (no external bundle): nodes as labeled rounded rects, edges via flow's real `getBezierPath` geometry, pan + wheel/pinch zoom, fit-on-load, re-render on the forward bridge, node-tap → `window.pyreonPostMessage`. `<FlowWebView graph onSelect>` is the web-side wrapper; native apps use `<WebView html={buildFlowHostHtml()} data={graph} onMessage={…}>`. For the full interactive editor (custom-JSX nodes / connection dragging), pass a bundled `@pyreon/flow` web app as the host via the `html` escape hatch. Real SVG-render + bridge proof in the browser suite (forward push → nodes + bezier edges; real node-tap → onSelect). (a0c0555)

  Performance-tuned: rapid graph pushes / resize storms coalesce to one SVG rebuild per frame — verified by a real-Chromium perf test (coalescing, a 100-node/99-edge graph, graceful malformed-graph handling).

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
  - @pyreon/primitives@0.51.0
  - @pyreon/core@0.51.0

## 0.50.0

### Minor Changes

- [#2420](https://github.com/pyreon/pyreon/pull/2420) [`4260c26`](https://github.com/pyreon/pyreon/commit/4260c2641d2d9daadafdc58e0b3e09b802901f22) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Flow alignment, edge modes & theming completeness:

  - **Effective node dimensions everywhere** — the measured-DOM-size precedence rule (explicit `width`/`height` → measured → 150×40 default) that edge geometry already used now also drives `layout()` (ELK receives real rendered boxes — correct spacing for content-sized nodes), `fitView`, drag snap lines, rubber-band selection hit-tests, the minimap, `<NodeResizer>`'s starting size, and viewport culling. New public `flow.getNodeDimensions(id)` + exported `getEffectiveDimensions` / `DEFAULT_NODE_WIDTH` / `DEFAULT_NODE_HEIGHT`.
  - **Handle-anchored edges** — the measurement pass now records every `<Handle>` dot's rendered center (`NodeMeasurement.handles`), and `edge.sourceHandle` / `targetHandle` anchor the edge exactly at the named dot (previously stored but geometrically ignored). Priority chain: measured dot → config handle side-midpoint → first handle → floating natural-angle endpoints. Unknown handle ids anchor at the first handle and dev-warn once naming the known ids. The live connection-draw line starts at the measured dot too. New exported `resolveHandleAnchor`; `MeasuredHandle` / `NodeMeasurement` types.
  - **Per-edge path tuning** — `edge.pathOptions` (`curvature` for bezier, `borderRadius` + `offset` for smoothstep, `offset` for step) threaded through `getEdgePath`; new `EdgePathOptions` type.
  - **Flow-wide edge defaults** — `config.defaultEdgeOptions` merges defaults (`type`, `animated`, markers, `pathOptions`, …) into every edge that doesn't set the field itself (initial edges, `addEdge`, drawn connections); per-edge values — including an explicit `markerEnd: null` — always win. New `DefaultEdgeOptions` type.
  - **Theming completeness** — every remaining hardcoded renderer color now goes through a `--pyreon-flow-*` CSS variable with the historical value as fallback (handle dot, resizer, node toolbar, minimap viewport outline, connection line, snap helper lines, hover/active states in `flowStyles`); the full 25-variable vocabulary is documented in the new docs "Theming" table. SVG colors moved off presentation attributes onto `style` where needed (`var()` is invalid in presentation attributes).
  - **`<Handle offset>`** — placement along the handle's side as a percentage (default `50` = centered), the first-class fix for same-side handle dots visually stacking; measured-dot anchoring moves each edge attachment with its dot.
  - **Custom edge renderers get tangent sides** — `EdgeComponentProps` now includes reactive `sourcePosition()` / `targetPosition()` accessors (the side the edge departs from / approaches, resolved from handles or the floating-endpoint math), so custom renderers can feed the built-in path builders the same natural angles the built-ins use. Per-edge config remains readable via `props.edge` (e.g. `edge.pathOptions`).
  - **Test-infra**: the package's vitest-browser suite now compiles through the real `@pyreon/vite-plugin` compiler (verified via a `_tpl(`-presence probe + negative control) — the browser tests exercise the shipped template path instead of the default esbuild JSX transform.

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0
  - @pyreon/core@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/core@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/reactivity@0.47.0

## 0.46.0

### Patch Changes

- [#2270](https://github.com/pyreon/pyreon/pull/2270) [`0b73239`](https://github.com/pyreon/pyreon/commit/0b73239fe3603b1e47454c4fb893f4519ef1ef6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(flow): document 5 missing public exports in the manifest — `NodeResizer`, `NodeToolbar`, the `MarkerType`/`Position` enums, the edge-path helpers (`getBezierPath`/`getSmoothStepPath`/`getStraightPath`/`getStepPath`/`getWaypointPath`/`getEdgePath`/`getHandlePosition`/`getSmartHandlePositions`), and `computeLayout` — with source-verified signatures, examples, and footgun catalogs (object-not-tuple edge-path return, NodeToolbar is not a portal, computeLayout is async + non-mutating). Regenerates llms/MCP api-reference.

- [#2265](https://github.com/pyreon/pyreon/pull/2265) [`3975f81`](https://github.com/pyreon/pyreon/commit/3975f81006e73829dbcda382eb4d91c4cd4ed829) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(flow): `<Background>` pattern color is themeable + not overridable (dots readability)

  The dot/line pattern color was set via the SVG `fill`/`stroke` **presentation attribute** with a hardcoded `#ddd` default — the same bug class the edge stroke already fixed. Two consequences: a `var()` couldn't be used (presentation attrs drop `var()`), so the pattern wasn't themeable and a light-`#ddd` grid was harsh/distracting on a dark canvas; and a global `svg { fill: … }` rule could override it (silently forcing the dots to the wrong color).

  Now the pattern color is applied via `style` (CSS) — where `var()` resolves and inline style wins over a stylesheet rule — defaulting to the themeable `--pyreon-flow-bg-pattern` var (fallback `#ddd`). Set that var to dim the grid on a dark theme; an explicit `color` prop still wins. Light-mode default is unchanged (`#ddd`).

- [#2279](https://github.com/pyreon/pyreon/pull/2279) [`17ebfa8`](https://github.com/pyreon/pyreon/commit/17ebfa86a542cab9f644b45145c562bb0abae739) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(flow): edges now visually render + connect, and Controls buttons work

  Three coupled bugs meant flow edges never actually painted and the zoom/fit
  buttons did nothing — all found by looking at the rendered pixels, not just the
  DOM (the existing e2e counted `<path>` elements + geometry length, which pass
  even when nothing is drawn).

  - **Zero-area edge svg → invisible edges.** The `.pyreon-flow-viewport` div is
    absolutely positioned and shrink-to-fit, so it collapsed to 0×0 and the edge
    `<svg width/height:100%>` resolved to 0×0. A zero-area svg viewport paints
    none of its content, so every edge path existed in the DOM with correct
    geometry yet rendered nothing. Fixed by sizing the viewport `100%` (React
    Flow's model) with `overflow: visible`.
  - **Node auto-measurement.** Edge geometry fell back to a `150×40` node size when
    `node.width`/`height` weren't set, starting edges ~70px off content-sized
    nodes. A per-node `ResizeObserver` now records the real rendered size in the
    new `instance.measurements` signal, and geometry prefers
    `node.width ?? measured ?? 150` — so edges anchor correctly without hardcoded
    pixel widths (SSR/happy-dom fall back to explicit-or-default).
  - **Dead Controls buttons.** The container's pan `pointerdown` handler
    `setPointerCapture`d on a press over the Controls, so the button never got
    pointerup and its click was swallowed — the zoom/fit buttons "did nothing".
    The pan now bails when the pointer lands on the flow's UI chrome (Controls /
    MiniMap / Panel) or any interactive control, mirroring the node `.nodrag`
    bail. The full-size viewport is `pointer-events: none` (nodes + edge paths opt
    back in) so it can't swallow panel/pan interactions.

  All three are bisect-verified in real Chromium
  (`flow/src/tests/edge-render.browser.test.tsx` + a strengthened
  `e2e/app-showcase-flow.spec.ts` that now asserts the edge svg has a non-zero
  rendered box and that a real coordinate click on the zoom button zooms).

- [#2300](https://github.com/pyreon/pyreon/pull/2300) [`d4679c0`](https://github.com/pyreon/pyreon/commit/d4679c0ef6cac6cdad7ab7ae7747033a4d3c4a3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(flow): floating edge endpoints — arrows meet nodes at the natural angle

  Auto-routed edges used to dock at a fixed side's midpoint (e.g. the left-edge
  centre), so the arrow always entered horizontally/vertically while the line
  approached at an angle — a visible kink where the curve flattened into the
  arrowhead.

  Edges with no explicit handles (and no waypoints) now use **floating
  endpoints**: each end connects where the source↔target centre line crosses that
  node's perimeter, paired with the closest side for the bezier tangent — so the
  edge leaves and enters at the real approach angle and the arrowhead
  (`orient="auto"`) points along the line (React Flow's floating-edge model). It
  recomputes reactively on drag. Nodes that declare `sourceHandles`/`targetHandles`
  — or waypoint routes — keep their fixed docking points unchanged.

  New pure helpers `getNodeIntersection` / `getFloatingEndpoints` are exported and
  unit-tested; a bisect-verified browser test asserts an auto edge leaves the
  source perimeter facing the target rather than the fixed side midpoint.

- [#2297](https://github.com/pyreon/pyreon/pull/2297) [`ff5ffae`](https://github.com/pyreon/pyreon/commit/ff5ffae2e94da2629b012e1ca72e73a842dd4897) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(flow): unified, smaller, line-coloured edge arrowheads

  Follow-up polish to the edge-rendering fix — the arrowheads now read as a
  natural continuation of the line into the box:

  - **Line-coloured by default.** `DEFAULT_MARKER_COLOR` is now the themeable
    `var(--pyreon-flow-edge, [#999](https://github.com/pyreon/pyreon/issues/999))` — the SAME var the edge stroke uses — so an
    unstyled arrow matches its line (a natural line→arrow→box connection) and
    re-themes with it, instead of a fixed grey that stood apart. The glyph applies
    colour via `style` because a `var()` is invalid in an SVG presentation
    attribute; `markerId` sanitizes the var to a stable dedup token distinct from
    an explicit `[#999](https://github.com/pyreon/pyreon/issues/999)` (no def collision). An explicit `color` still wins.
  - **Predictable, smaller size.** The `<marker>` now uses
    `markerUnits="userSpaceOnUse"`, so `width`/`height` are literal px rather than
    scaled by the (1.5px) edge stroke — a `width:10` arrow is 10px, not ~15px, and
    thick edges no longer balloon their arrows.

  The docs flow examples drop their per-edge rainbow of custom markers and use the
  clean unified default.

- Updated dependencies [[`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/runtime-dom@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/runtime-dom@0.41.0

## 0.40.0

### Patch Changes

- [#2073](https://github.com/pyreon/pyreon/pull/2073) [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(compiler): hoist ALL template node-ref captures above `_mountSlot`/`replaceChild` mutations (two-phase template binds, both backends byte-identical)

  A reactive/conditional slot child (`{cond() ? <A/> : <B/>}`, `{cond && <el/>}`, `{arr.map(…)}`) placed BEFORE static siblings broke the compiled template's sibling ref-walk: `_mountSlot` removes its `<!>` placeholder and inserts content + a `<!--pyreon-->` marker (net sibling-count delta ≠ 0), and sibling refs / later placeholder walks were emitted AFTER that mutation. Symptoms (initial-state-dependent): `Cannot read properties of undefined (reading 'setProperty')` (style binding hit the marker comment), `null (reading 'setAttribute')` / `null (reading 'data')` (walk past the end), and — with TWO adjacent slots — the second slot's stale walk resolved to the FIRST slot's reactive marker, which `_mountSlot` then removed, so slot 0's next falsy→truthy re-flip threw `insertBefore … is not a child of this node` and SILENTLY lost the subtree (fired on client mount AND post-hydration; single flips were accidentally correct).

  Template-bind emission is now two-phase: phase 1 (`refLines`) captures every pristine-clone node reference — element walks (`const __eN = …`), sole-text captures (`const __tN = X.firstChild`), and new hoisted placeholder consts (`const __pN = <walk>`) for `_mountSlot` placeholder args + `replaceChild` targets — before phase 2 (`bindLines`) runs any mutation. Phase-2 ops are identity-based, hence order-independent w.r.t. sibling structure. No runtime-dom change; template HTML / hydration markers unchanged.

  This fixes the long-documented `@pyreon/flow` overlay child-order limitation at the root (bisect-verified in real Chromium): `<Controls>` before `<MiniMap>` now renders — the MiniMap-before-Controls ordering constraint is no longer required on current compiler versions. `@pyreon/flow`'s Controls/MiniMap JSDoc is updated accordingly (older compilers still need MiniMap first). Also adds a `pyreon doctor diagnose` catalog entry for the old-version error signatures.

- Updated dependencies [[`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31)]:
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- [#1909](https://github.com/pyreon/pyreon/pull/1909) [`240710c`](https://github.com/pyreon/pyreon/commit/240710c27a2006c7bb81543091070ff7be1bd09a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete the `@pyreon/flow` component API docs (manifest feeding MCP `get_api`). The component signatures were accurate but omitted real props, and the `Controls` default position was wrong:

  - `Background` — added the `"cross"` variant and the `size` prop (dot radius / line thickness).
  - `Controls` — added `showZoomIn` / `showZoomOut` / `showFitView` / `showLock` toggles + the zoom-level readout, and corrected the default position from `"bottom-right"` to `"bottom-left"`.
  - `MiniMap` — `nodeColor` accepts a flat string OR a per-node function; added `width` / `height` / `style` / `class`.
  - `Handle` / `Panel` — added `style` / `class` (and `Panel`'s `children` is optional).
  - `Flow` — documented the `ariaLabel` prop (the accessible name for the focusable canvas).

  No runtime change — docs/metadata only.

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/runtime-dom@0.38.0
  - @pyreon/core@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/runtime-dom@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies:
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1832](https://github.com/pyreon/pyreon/pull/1832) [`ea637d3`](https://github.com/pyreon/pyreon/commit/ea637d3e3347a77a9b8ffac3a1334eb77d5d1032) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `<Flow>` canvas is now an accessibly-labeled region. Its container is focusable (`tabindex=0`) and keyboard-interactive, but had no `role` and no accessible name — a screen reader tabbing in hit an unlabeled, unexplained focus stop. It now renders as `role="group"` with an `aria-label` (default `"Flow diagram"`), and a new `ariaLabel` prop overrides it (e.g. `ariaLabel="Pipeline editor"`). No behavior change beyond the added ARIA; the SVG layers already carried their own `role="img"` labels.

- [#1845](https://github.com/pyreon/pyreon/pull/1845) [`a4ffcbf`](https://github.com/pyreon/pyreon/commit/a4ffcbfeba4ce2298b92f4f2f97bb0e84e34e98c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(flow): theme-aware default colors + fix off-screen initial fitView

  Two issues made `@pyreon/flow` graphs unreadable on a dark page (e.g. the docs
  flow example — nodes invisible, no visible edges):

  1. **Default colors were light-mode hardcoded** — nodes were `background: white`
     with NO explicit text color (so on a dark page the label inherited the light
     page text → light-on-white → invisible); edges/labels/minimap/controls were
     likewise fixed light colors. The node/edge/panel colors now read from
     `--pyreon-flow-*` CSS custom properties with the original values as fallbacks,
     so existing (light) consumers are unchanged and a dark app/theme can restyle
     the graph by setting those vars. New vars: `--pyreon-flow-node-bg` /
     `-node-color` / `-node-border` / `-node-selected` / `-accent` / `-edge` /
     `-edge-label` / `-panel-bg` / `-panel-border` / `-panel-shadow` /
     `-control-color` / `-control-muted` / `-minimap-node` / `-minimap-mask`.

     NOTE the edge `stroke` is applied via the path's `style` (CSS), not the
     `stroke` presentation attribute: `var()` is invalid in an SVG presentation
     attribute (`stroke="var(...)"` → value dropped → `stroke:none` → invisible
     line), but resolves in `style`.

  2. **`fitView: true` positioned nodes off-screen** in small/short containers.
     The initial fit ran at `createFlow` time against the 800×600 default
     container size (the ResizeObserver hadn't measured the real element yet), so
     in e.g. a 260px-tall container the nodes landed outside the viewport. The
     `<Flow>` component now re-runs `fitView()` once on the first REAL container
     measurement (gated on a new internal `_fitViewConfigured` flag, so a flow the
     consumer didn't ask to auto-fit is never re-fitted).

  Verified in real Chromium (docs flow example, both themes): node bg/text themed
  (dark `rgb(17,17,24)` bg + cream text; light white + near-black), edge line
  visible (dark `rgb(138,134,150)`), and all 3 nodes in-view after the re-fit
  (was 0/3). 367 flow tests pass.

- [#1687](https://github.com/pyreon/pyreon/pull/1687) [`63f6c0e`](https://github.com/pyreon/pyreon/commit/63f6c0e0dec0b3eea0bf5d51e401b7ce2e68281c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Edge markers, render virtualization, and opt-out object-snapping (React Flow parity + drag perf).

  - **Edge markers**: per-edge `markerStart` / `markerEnd` accept a bare `MarkerType`
    (`Arrow` open V / `ArrowClosed` filled triangle), a full `EdgeMarker`
    (`{ type, color?, width?, height?, strokeWidth? }`), or `null` for an explicit
    no-marker. Graph-wide default via `FlowConfig.defaultMarkerEnd` (`null` →
    arrowless by default). Identical configs are deduped into one shared `<defs>`
    entry; one `<marker orient="auto-start-reverse">` def serves both ends; the def
    set rebuilds reactively as edges change. New exports: `MarkerType`,
    `EdgeMarker`, `EdgeMarkerSpec`, and the pure helpers `resolveMarker` /
    `markerId` / `resolveEdgeMarkers` / `collectEdgeMarkers`. The previous single
    fixed arrowhead remains the default, so existing graphs render identically.
  - **Render virtualization**: `FlowConfig.onlyRenderVisibleElements` (default off)
    culls nodes whose screen rect (± margin) is outside the viewport and edges with
    no visible endpoint, re-filtering reactively on pan/zoom.
  - **Opt-out object-snapping**: `FlowConfig.snapToObjects` (default `true` — no
    behavior change) gates the helper-line align-to-other-nodes scan, an O(N) pass
    over every node on every drag frame. `snapToObjects: false` skips it for
    ≈3-4× faster drags on large graphs (measured 60-frame drag: N=1000
    1.34ms→0.31ms, N=3000 3.36ms→0.78ms).

- [#1673](https://github.com/pyreon/pyreon/pull/1673) [`14ca065`](https://github.com/pyreon/pyreon/commit/14ca065aa320f8d9f76f702b7c49ca652fb36719) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(flow): honor the `selectable` / `nodesSelectable` / `connectable` / `nodesConnectable` interaction flags + the `node.group` marker. These were declared in `FlowNode` / `FlowConfig` but never read — `nodesSelectable: false` / `node.selectable: false` now gate user click-selection (programmatic `selectNode` is unaffected), `nodesConnectable: false` / `node.connectable: false` gate connection drawing, and `node.group: true` adds a `group` class to the node element for styling. All mirror the existing `draggable` / `nodesDraggable` guard pattern.

### Patch Changes

- [#1708](https://github.com/pyreon/pyreon/pull/1708) [`3d602db`](https://github.com/pyreon/pyreon/commit/3d602db9b92f95d786b3b82f0521c714fc8f9050) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Document the overlay child-order requirement on `<Controls>` and `<MiniMap>`: place `<MiniMap>` before `<Controls>` in `<Flow>` children. A `<Controls>` mounted as a sibling before a `<MiniMap>` currently fails to render (a known framework slot-ordering limitation — the instance resolves but the DOM is never mounted). Added `@remarks` JSDoc to both components and an "Overlay child order" section to the docs. No runtime change.

- [#1696](https://github.com/pyreon/pyreon/pull/1696) [`56adc81`](https://github.com/pyreon/pyreon/commit/56adc81a15cce35bdc9bfabe1210808d95f3db53) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a cluster of `@pyreon/flow` component bugs surfaced by a round-2 review +
  a new real-app feature-matrix example. Several were dormant because the
  affected components never actually rendered in real Pyreon-compiled apps.

  - **MiniMap / Controls never rendered without an explicit `instance` prop.**
    `<Flow>` now injects its instance via a `FlowContext`, so the documented
    `<Flow instance={flow}><MiniMap /></Flow>` shape works (children resolve
    `props.instance ?? useContext(FlowContext)`; an explicit prop still wins).
  - **MiniMap threw `setAttribute is not a function`** — the dynamic
    `{nodes.map()}` array between two static `<rect>`s broke the compiler's
    element-ref walk for the trailing reactive `<rect>`. Wrapped the nodes in a
    static `<g>`.
  - **Controls threw `replaceChild of null`** — same class: the trailing
    reactive zoom-% `<div>` after the dynamic conditional buttons. Isolated the
    conditionals in a `display:contents` wrapper.
  - **Edge markers rendered as `[object Object]`** in real apps — a bare
    `{MarkerGlyph(...)}` call under the `<marker>` parent. Now a real component
    element `<MarkerGlyph/>`.
  - **NodeToolbar show-on-select was a static `return null`** — never reacted to
    selection. Now `selected` accepts an accessor and the toolbar mounts /
    unmounts reactively.
  - **NodeResizer handle offsets** were hardcoded `-4px` (half the default size)
    — now scale with `handleSize`.
  - **Clicking a NodeToolbar button (or any control inside a node) started a node
    drag** and swallowed the click — the node drag now bails on
    `.pyreon-flow-node-toolbar` / `.nodrag` / `button,input,…` targets (React
    Flow `.nodrag` convention).
  - **`drag-to-connect` released over a handle never created an edge** — pointer
    capture made `pointerup`'s `e.target` the container; now hit-tests the cursor
    via `document.elementFromPoint`.
  - **`getAbsolutePosition` stack-overflowed** on a cyclic / self `parentId`
    (malformed data) — added a visited-set guard.

- [#1703](https://github.com/pyreon/pyreon/pull/1703) [`526dec9`](https://github.com/pyreon/pyreon/commit/526dec9b4f5170e74283e9c2350c5d55b5f47807) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `<Flow>` keyboard shortcuts hijacking editable node fields. Only the
  Delete/Backspace branch guarded against `INPUT`/`TEXTAREA` focus — so while
  typing in an `<input>`/`<textarea>`/`<select>`/contenteditable element inside a
  custom node, `Cmd/Ctrl+A` selected all NODES (not the text), `Cmd/Ctrl+C`
  copied nodes, `Cmd/Ctrl+V` pasted nodes, and `Cmd/Ctrl+Z` undid the FLOW instead
  of the field. `handleKeyDown` now bails for any editable target (covering
  contentEditable too) before processing any shortcut; non-editable targets keep
  all shortcuts. Real-Chromium regression test + bisect-verified.
- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- [#1611](https://github.com/pyreon/pyreon/pull/1611) [`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal coverage hardening — documented `v8 ignore`s for genuinely-unreachable
  defensive guards (deepMerge's non-plain-input safety net, the plain-mode
  `config.state ?? {}` fallback that `model()` rejects upstream, the
  `snapshotValue` meta-guard already gated by `isModelInstance`, the nested-walk
  `applyPatch` non-instance guard) + a test for the `onValidationError`-suppressed
  patch path. No behavior change. Branches → 98.85%, S/F/L → 100%.
- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63)]:
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`d65d779`](https://github.com/pyreon/pyreon/commit/d65d77982284b3ce8ec871fd536069b5cd36f770), [`34872f9`](https://github.com/pyreon/pyreon/commit/34872f9832564fce87e408411d5f416785c6b484), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0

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
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/runtime-dom@0.33.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Patch Changes

- [#1046](https://github.com/pyreon/pyreon/pull/1046) [`56eee37`](https://github.com/pyreon/pyreon/commit/56eee37b3f2052bf1caa976218638348b2de6fc6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(flow): O(1) node/edge accessors via `nodeMap`/`edgeMap` — removes the O(N²)-per-drag-frame cliff

  A node drag writes the whole `nodes()` array every pointermove frame, which notifies every node + edge style/class/path thunk (they all subscribe to the one `nodes()` signal). Each thunk's accessor previously did an O(N) `instance.nodes().find()` (edges: 2× O(N) for source/target + O(E) for the edge) → **O(N²) + O(E×(2N+E)) per frame**, contradicting the documented "60fps drag in a 1000-node graph is O(1) per frame" contract.

  `FlowInstance` now exposes `nodeMap` / `edgeMap` — `Computed<Map<id, entry>>` that rebuild once per `nodes()` / `edges()` change. The per-node/per-edge accessors use O(1) `Map.get`, so a drag frame is O(N) total (one map rebuild + N O(1) gets) instead of O(N²). Behavior is unchanged (329/329 existing flow tests pass). Bisect-verified: a 60-node/40-edge drag frame drops from 460 `Array.prototype.find` calls to ~0, and the count no longer scales with graph size (`drag-frame-complexity.test.ts`).

- Updated dependencies [[`fce4e86`](https://github.com/pyreon/pyreon/commit/fce4e868611a3f5e006f20a031d43435441901e5), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`b1e3087`](https://github.com/pyreon/pyreon/commit/b1e30879335bbeb29eb8c56520828b841f89db08), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/runtime-dom@0.33.0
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
  - @pyreon/runtime-dom@0.25.1

## 0.25.0

### Patch Changes

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`cddc592`](https://github.com/pyreon/pyreon/commit/cddc5926f2f23d1b600d01f60fa4e72513d2b6fe), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/reactivity@0.25.0
  - @pyreon/core@0.25.0
  - @pyreon/runtime-dom@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/reactivity@0.24.6
  - @pyreon/runtime-dom@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/reactivity@0.24.5
  - @pyreon/runtime-dom@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/runtime-dom@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/runtime-dom@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/reactivity@0.24.2
  - @pyreon/runtime-dom@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/runtime-dom@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`c41aa1a`](https://github.com/pyreon/pyreon/commit/c41aa1ae90efe00d82c97f623a02ed17acb2427c), [`bc65b82`](https://github.com/pyreon/pyreon/commit/bc65b825505016e4433b50cd1276c9982ef10b8a), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd), [`84cd28f`](https://github.com/pyreon/pyreon/commit/84cd28feba1899d70696e9a292bb078601558e8f), [`49cc686`](https://github.com/pyreon/pyreon/commit/49cc6869c42e3d3a7ef9e6568f7aade0be23edc0), [`73a6949`](https://github.com/pyreon/pyreon/commit/73a694940a0121508dee84b8a88812753e26fb10)]:
  - @pyreon/core@0.24.0
  - @pyreon/runtime-dom@0.24.0
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/runtime-dom@0.23.0
  - @pyreon/reactivity@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/runtime-dom@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/runtime-dom@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7), [`9aa21a0`](https://github.com/pyreon/pyreon/commit/9aa21a0ae858c9ca88744f4c0d3a730a5d35a29f)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/runtime-dom@0.20.0
  - @pyreon/core@0.20.0

## 0.19.0

### Patch Changes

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

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/core@0.19.0
  - @pyreon/runtime-dom@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/runtime-dom@0.18.0
  - @pyreon/core@0.18.0
  - @pyreon/reactivity@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/runtime-dom@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8)]:
  - @pyreon/core@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/runtime-dom@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`c97783a`](https://github.com/pyreon/pyreon/commit/c97783a85b6f7ffc5d25ad16fd280c92808b5ea6), [`12dbf14`](https://github.com/pyreon/pyreon/commit/12dbf14c92ea3e107c89039a269181a500cb60d4)]:
  - @pyreon/runtime-dom@0.14.0
  - @pyreon/core@0.14.0
  - @pyreon/reactivity@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/core@0.13.0
  - @pyreon/reactivity@0.13.0
  - @pyreon/runtime-dom@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies [[`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa), [`8c0667d`](https://github.com/pyreon/pyreon/commit/8c0667dccd22d5b794032153c64bc0a029419aaa)]:
  - @pyreon/runtime-dom@0.12.15
  - @pyreon/core@0.12.15
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/runtime-dom@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/reactivity@0.12.13
  - @pyreon/runtime-dom@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/reactivity@0.12.12
  - @pyreon/runtime-dom@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/reactivity@0.12.11
  - @pyreon/runtime-dom@0.12.11

## 0.9.0

### Minor Changes

- ### Improvements
  - Upgrade to pyreon 0.7.5 (jsx preset, all JSX types accept undefined)
  - Use @pyreon/typescript preset (no local jsx override needed)
  - Complete documentation: 18 package READMEs, 18 docs/ files, llms.txt
  - Update AI building rules with document generation patterns

## 0.8.0

### Minor Changes

- [`075dd4f`](https://github.com/pyreon/fundamentals/commit/075dd4fe4a325fe5a5637a68e209dffe665bb84e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### Improvements
  - Upgrade to TypeScript 6.0 and pyreon 0.7.3
  - Switch to @pyreon/typescript for tsconfig presets
  - Full exactOptionalPropertyTypes compliance
  - Security: add sanitization across all document renderers (XSS, XML injection, protocol validation)
  - Fix WebSocket.send() type for TS 6.0
  - Clean up conditional spreading now that core 0.7.3 accepts undefined on JSX attrs

## 0.7.0

### Minor Changes

- [`deb9834`](https://github.com/pyreon/fundamentals/commit/deb983456472cc685d80e97b21196588af53b502) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New package

  - `@pyreon/document` — universal document rendering with 18 node primitives and 14 output formats (HTML, PDF, DOCX, XLSX, PPTX, email, Markdown, text, CSV, SVG, Slack, Teams, Discord, Telegram, Notion, Confluence/Jira, WhatsApp, Google Chat)

  ### Fixes
  - Fix DTS export paths — bump @vitus-labs/tools-rolldown to 1.15.4 (emitDtsOnly fix)
  - All packages now produce correct type declarations

## 0.6.0

### Minor Changes

- [`5610cdf`](https://github.com/pyreon/fundamentals/commit/5610cdffb69022aacd44419d7c71b97bdcf8403f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New packages

  - `@pyreon/flow` — reactive flow diagrams with signal-native nodes, edges, pan/zoom, auto-layout via elkjs
  - `@pyreon/code` — reactive code editor with CodeMirror 6, minimap, diff editor, lazy-loaded languages

  ### Improvements
  - Upgrade to pyreon 0.6.0
  - Use `provide()` for context providers (query, form, i18n, permissions)
  - Fix error message prefixes across packages
