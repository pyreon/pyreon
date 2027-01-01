# @pyreon/meta

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/hooks@0.64.0
  - @pyreon/query@0.64.0
  - @pyreon/charts@0.64.0
  - @pyreon/document@0.64.0
  - @pyreon/flow@0.64.0
  - @pyreon/form@0.64.0
  - @pyreon/i18n@0.64.0
  - @pyreon/permissions@0.64.0
  - @pyreon/store@0.64.0
  - @pyreon/table@0.64.0
  - @pyreon/url-state@0.64.0
  - @pyreon/attrs@0.64.0
  - @pyreon/elements@0.64.0
  - @pyreon/kinetic@0.64.0
  - @pyreon/rocketstyle@0.64.0
  - @pyreon/styler@0.64.0
  - @pyreon/ui-core@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/code@0.64.0
  - @pyreon/dnd@0.64.0
  - @pyreon/feature@0.64.0
  - @pyreon/hotkeys@0.64.0
  - @pyreon/machine@0.64.0
  - @pyreon/rx@0.64.0
  - @pyreon/state-tree@0.64.0
  - @pyreon/storage@0.64.0
  - @pyreon/toast@0.64.0
  - @pyreon/validation@0.64.0
  - @pyreon/coolgrid@0.64.0
  - @pyreon/kinetic-presets@0.64.0
  - @pyreon/unistyle@0.64.0
  - @pyreon/virtual@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [[`0ab52e0`](https://github.com/pyreon/pyreon/commit/0ab52e0f6dabcb54aad89d4360758df733dcf0d4), [`5456a1d`](https://github.com/pyreon/pyreon/commit/5456a1d3d4fa2e65e080788061e2459888f201d0), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`389a6ed`](https://github.com/pyreon/pyreon/commit/389a6ed807396cd027ab2050a353ad4b868ddafb), [`e0985d2`](https://github.com/pyreon/pyreon/commit/e0985d21673f3492154735b07f17b1e2567771b8)]:
  - @pyreon/flow@0.63.0
  - @pyreon/charts@0.63.0
  - @pyreon/hooks@0.63.0
  - @pyreon/elements@0.63.0
  - @pyreon/store@0.63.0
  - @pyreon/ui-core@0.63.0
  - @pyreon/feature@0.63.0
  - @pyreon/form@0.63.0
  - @pyreon/validation@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/unistyle@0.63.0
  - @pyreon/rocketstyle@0.63.0
  - @pyreon/styler@0.63.0
  - @pyreon/query@0.63.0
  - @pyreon/table@0.63.0
  - @pyreon/url-state@0.63.0
  - @pyreon/kinetic@0.63.0
  - @pyreon/i18n@0.63.0
  - @pyreon/state-tree@0.63.0
  - @pyreon/storage@0.63.0
  - @pyreon/virtual@0.63.0
  - @pyreon/code@0.63.0
  - @pyreon/permissions@0.63.0
  - @pyreon/toast@0.63.0
  - @pyreon/coolgrid@0.63.0
  - @pyreon/dnd@0.63.0
  - @pyreon/document@0.63.0
  - @pyreon/hotkeys@0.63.0
  - @pyreon/attrs@0.63.0
  - @pyreon/machine@0.63.0
  - @pyreon/rx@0.63.0
  - @pyreon/kinetic-presets@0.63.0

## 0.62.0

### Minor Changes

- [#5729](https://github.com/pyreon/pyreon/pull/5729) [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useUrlState(search)` takes what `defineSearch` made, as the `search` of a route does. A plain schema or function is a type error now, and an error in development. `@pyreon/url-state` exports `defineSearch` for apps without a router; what `defineSearch` of `@pyreon/router` makes works in the route and in `useUrlState`.

  The value brings the code that reads an address, so an app that uses only defaults, `useUrlState('page', 1)` or `useUrlState({ page: 1 })`, is about 0.4 KB (gzip) smaller.

  Upgrade: write `defineSearch(…)` around the schema or function. The type check finds every place.

  ```ts
  // before
  const { q, page } = useUrlState(
    z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }),
  )
  // after: from '@pyreon/router', or from '@pyreon/url-state' in an app without a router
  const search = defineSearch(
    z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }),
  )
  const { q, page } = useUrlState(search)
  ```

### Patch Changes

- [#5839](https://github.com/pyreon/pyreon/pull/5839) [`0e0a1ba`](https://github.com/pyreon/pyreon/commit/0e0a1ba82e6bd9f3ab902ad8bc36020ea191f15b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/dnd` and `@pyreon/meta` load in Node without a bundler: in a script, in a server that keeps its packages outside its bundle, or in a test. Until now `import` ended with `ERR_UNSUPPORTED_DIR_IMPORT`. An app that is built with webpack can use them now, too. With the default conditions of Vite, Rollup and esbuild nothing changes.
- Updated dependencies [[`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`75ffd62`](https://github.com/pyreon/pyreon/commit/75ffd624fbcff9ad46c0926d574cf7bce26b53fc), [`2e767af`](https://github.com/pyreon/pyreon/commit/2e767af81f48a8d26c0315c6ff0c08d7220d410b), [`3e29d5c`](https://github.com/pyreon/pyreon/commit/3e29d5cc4a480a164c37631b976bc6de4d151487), [`9497bf8`](https://github.com/pyreon/pyreon/commit/9497bf86db4bd224b1d5c43ce30e8a52d7caa37b), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`b2b217c`](https://github.com/pyreon/pyreon/commit/b2b217cac3367d3b343e3f818e516daae8795716), [`0e0a1ba`](https://github.com/pyreon/pyreon/commit/0e0a1ba82e6bd9f3ab902ad8bc36020ea191f15b), [`825bd88`](https://github.com/pyreon/pyreon/commit/825bd88fa5dc6a5193a10ad7be549c10e0f14e99), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`86a5aa5`](https://github.com/pyreon/pyreon/commit/86a5aa5721d0a80eff821aaa7273214e43c7a1e1), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`0f136e4`](https://github.com/pyreon/pyreon/commit/0f136e4e36440afa701bac99b3656c5ad5a58abb), [`ce04230`](https://github.com/pyreon/pyreon/commit/ce0423087923a885ada58ad5d1df58678e646c79), [`3fc83e5`](https://github.com/pyreon/pyreon/commit/3fc83e5986823832a14b47713ec4ce2d5012b15c), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`6180f9a`](https://github.com/pyreon/pyreon/commit/6180f9a9752844f22a89b9eaab91ce173487cb89), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`4dd2803`](https://github.com/pyreon/pyreon/commit/4dd28032163decf4e8c86be91669c2462a758059), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2cf87f9`](https://github.com/pyreon/pyreon/commit/2cf87f9f5b110c3e3d7fe9b2f6fe0dfb6a48df1f), [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166), [`1961028`](https://github.com/pyreon/pyreon/commit/1961028e21dee7c127e9760faa76d6e6caf23029), [`cfdf16c`](https://github.com/pyreon/pyreon/commit/cfdf16c1005a11f5b39a3bc93d02be2afdf1582d), [`7676855`](https://github.com/pyreon/pyreon/commit/7676855a2a37a9c676e9e0f3a04c682e7e2f7b50), [`eaf9d6e`](https://github.com/pyreon/pyreon/commit/eaf9d6e49054b32ceb35c058e403c740d721f44f), [`98029a8`](https://github.com/pyreon/pyreon/commit/98029a8e5964fd832919e612aaad5354aca24f40), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`c9c422e`](https://github.com/pyreon/pyreon/commit/c9c422ef130df24e83beefea6d19a322785ff621), [`579d835`](https://github.com/pyreon/pyreon/commit/579d835853764fc9ad140b1036d0a610301bf78a), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`19c6e17`](https://github.com/pyreon/pyreon/commit/19c6e175b74335bda8e383fda167ad8f71bc2f0f), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b), [`ddb1833`](https://github.com/pyreon/pyreon/commit/ddb18330949b224221198d6bfadfe0ae84219688), [`1b52571`](https://github.com/pyreon/pyreon/commit/1b525717344cdea0b5bc15dfd13db767ed122ed6)]:
  - @pyreon/form@0.62.0
  - @pyreon/feature@0.62.0
  - @pyreon/validation@0.62.0
  - @pyreon/store@0.62.0
  - @pyreon/url-state@0.62.0
  - @pyreon/charts@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/kinetic@0.62.0
  - @pyreon/coolgrid@0.62.0
  - @pyreon/dnd@0.62.0
  - @pyreon/unistyle@0.62.0
  - @pyreon/rocketstyle@0.62.0
  - @pyreon/flow@0.62.0
  - @pyreon/document@0.62.0
  - @pyreon/code@0.62.0
  - @pyreon/hooks@0.62.0
  - @pyreon/hotkeys@0.62.0
  - @pyreon/query@0.62.0
  - @pyreon/table@0.62.0
  - @pyreon/virtual@0.62.0
  - @pyreon/styler@0.62.0
  - @pyreon/i18n@0.62.0
  - @pyreon/attrs@0.62.0
  - @pyreon/elements@0.62.0
  - @pyreon/state-tree@0.62.0
  - @pyreon/toast@0.62.0
  - @pyreon/ui-core@0.62.0
  - @pyreon/storage@0.62.0
  - @pyreon/permissions@0.62.0
  - @pyreon/machine@0.62.0
  - @pyreon/rx@0.62.0
  - @pyreon/kinetic-presets@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/charts@0.61.1
  - @pyreon/code@0.61.1
  - @pyreon/dnd@0.61.1
  - @pyreon/document@0.61.1
  - @pyreon/feature@0.61.1
  - @pyreon/flow@0.61.1
  - @pyreon/form@0.61.1
  - @pyreon/hooks@0.61.1
  - @pyreon/hotkeys@0.61.1
  - @pyreon/i18n@0.61.1
  - @pyreon/machine@0.61.1
  - @pyreon/permissions@0.61.1
  - @pyreon/query@0.61.1
  - @pyreon/rx@0.61.1
  - @pyreon/state-tree@0.61.1
  - @pyreon/storage@0.61.1
  - @pyreon/store@0.61.1
  - @pyreon/table@0.61.1
  - @pyreon/toast@0.61.1
  - @pyreon/url-state@0.61.1
  - @pyreon/validation@0.61.1
  - @pyreon/virtual@0.61.1
  - @pyreon/attrs@0.61.1
  - @pyreon/coolgrid@0.61.1
  - @pyreon/elements@0.61.1
  - @pyreon/kinetic@0.61.1
  - @pyreon/kinetic-presets@0.61.1
  - @pyreon/rocketstyle@0.61.1
  - @pyreon/styler@0.61.1
  - @pyreon/ui-core@0.61.1
  - @pyreon/unistyle@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`3582c01`](https://github.com/pyreon/pyreon/commit/3582c01d88f82c12d5a22c851f3a1c076dfd21b1), [`3582c01`](https://github.com/pyreon/pyreon/commit/3582c01d88f82c12d5a22c851f3a1c076dfd21b1), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`920c892`](https://github.com/pyreon/pyreon/commit/920c892ff070da402db0d181f48267e3b4fc7293), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`bac078c`](https://github.com/pyreon/pyreon/commit/bac078c324f866ce7a020e25674a5aa5241f81ca), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`e969a0f`](https://github.com/pyreon/pyreon/commit/e969a0fe9aaa796fbecc2a15ce027fb833742b3a), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`1df1bb6`](https://github.com/pyreon/pyreon/commit/1df1bb643f2592bb611d05924d7a2726b1b40825)]:
  - @pyreon/reactivity@0.61.0
  - @pyreon/storage@0.61.0
  - @pyreon/hooks@0.61.0
  - @pyreon/feature@0.61.0
  - @pyreon/form@0.61.0
  - @pyreon/code@0.61.0
  - @pyreon/document@0.61.0
  - @pyreon/kinetic@0.61.0
  - @pyreon/elements@0.61.0
  - @pyreon/table@0.61.0
  - @pyreon/unistyle@0.61.0
  - @pyreon/rocketstyle@0.61.0
  - @pyreon/ui-core@0.61.0
  - @pyreon/toast@0.61.0
  - @pyreon/charts@0.61.0
  - @pyreon/flow@0.61.0
  - @pyreon/i18n@0.61.0
  - @pyreon/permissions@0.61.0
  - @pyreon/query@0.61.0
  - @pyreon/store@0.61.0
  - @pyreon/url-state@0.61.0
  - @pyreon/validation@0.61.0
  - @pyreon/virtual@0.61.0
  - @pyreon/coolgrid@0.61.0
  - @pyreon/styler@0.61.0
  - @pyreon/dnd@0.61.0
  - @pyreon/hotkeys@0.61.0
  - @pyreon/state-tree@0.61.0
  - @pyreon/attrs@0.61.0
  - @pyreon/machine@0.61.0
  - @pyreon/rx@0.61.0
  - @pyreon/kinetic-presets@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/query@0.60.1
  - @pyreon/flow@0.60.1
  - @pyreon/kinetic@0.60.1
  - @pyreon/charts@0.60.1
  - @pyreon/code@0.60.1
  - @pyreon/dnd@0.60.1
  - @pyreon/document@0.60.1
  - @pyreon/feature@0.60.1
  - @pyreon/form@0.60.1
  - @pyreon/hooks@0.60.1
  - @pyreon/hotkeys@0.60.1
  - @pyreon/i18n@0.60.1
  - @pyreon/machine@0.60.1
  - @pyreon/permissions@0.60.1
  - @pyreon/rx@0.60.1
  - @pyreon/state-tree@0.60.1
  - @pyreon/storage@0.60.1
  - @pyreon/store@0.60.1
  - @pyreon/table@0.60.1
  - @pyreon/toast@0.60.1
  - @pyreon/url-state@0.60.1
  - @pyreon/validation@0.60.1
  - @pyreon/virtual@0.60.1
  - @pyreon/attrs@0.60.1
  - @pyreon/coolgrid@0.60.1
  - @pyreon/elements@0.60.1
  - @pyreon/kinetic-presets@0.60.1
  - @pyreon/rocketstyle@0.60.1
  - @pyreon/styler@0.60.1
  - @pyreon/ui-core@0.60.1
  - @pyreon/unistyle@0.60.1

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. Its fields are read-only: code that wrote to an issue gets a type error (build a new one).

  From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it):

  - `toFieldIssues(issues)` maps Standard Schema issues your own process produced, keeping `code` / `key` / primitive `params`.
  - `fieldIssuesOf(value)` reads the issues of a CARRIER: a value implementing the global `Symbol.for('pyreon.fieldIssues')` protocol (`FIELD_ISSUES`). Nothing else counts; a plain `{ issues }` object is data. The list is checked as a whole and bounded (`MAX_FIELD_ISSUES` 1000, `MAX_ISSUE_PATH_DEPTH` 32, `MAX_ISSUE_PATH_SEGMENT` 256, `MAX_ISSUE_MESSAGE` 2000); one entry out of shape or over a bound rejects the whole list.

  - **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`. The codemod keeps a library's public API: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }` (and is listed by hand, to be renamed on purpose).
  - `@pyreon/http`: new `carryFieldIssues()` (`@pyreon/http/schema`), opt-in and called once: from then on a `ClientError` for a 400 or 422 whose body is `{ issues: [...] }` is a field-issue carrier; 401 / 403 / 404 / 409, any other body and a 5xx are not. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
  - `@pyreon/validate`: a thrown `ValidationError` is not a carrier (a `parseOrThrow` that failed on response data must not land on a form's fields; convert with `toFieldIssues(err.issues)`). `.refine()` / `.serverCheck()` take `publicParams: true`, which lets a server action send that issue's `params` to the client.

  Upgrade: codemod validation-field-issue-names

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function next to every provider component

  `provideForm`, `provideI18n`, `providePermissions`, `provideQueryClient`, `provideRouter`, `provideHead` and `provideChartTheme` do what the provider component does, from the setup of your own component:

  ```tsx
  function App(props: { children?: VNodeChild }) {
    provideQueryClient(client)
    provideI18n(i18n)

    return <>{props.children}</>
  }
  ```

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `controlled()` hands parts of a table's state to signals of the page, without `on<Slice>Change` callbacks:

  ```tsx
  const { q, status, sort, page } = useUrlState(search, { resets: 'page' })
  const state = controlled({
    sorting: sort,
    pagination: { page, size: 20 },
    columnFilters: { status },
    globalFilter: q,
  })
  const table = useTable(() => ({ ...state, features, columns, data: rows() }))
  ```

  A click on a header writes the signal, and a write to the signal sorts the table. `sorting`, `pagination`, `columnFilters`, `globalFilter` and `rowSelection` take a signal in the table's own shape or in the shape an address has, such as `'-date,name'`. With the sorting as text, a click on a header turns the direction and never takes the sorting away; spread `enableSortingRemoval: true` after it when the default is no sorting. An app that does not import it pays nothing.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - URL cells: `useUrlState` gives writable signals that read and write the address of the router above the component, on the server too.

  - A cell is a `Signal<T>`, so it fits wherever a signal fits: a form field, a query key, a table.
  - `useUrlState(search, options)` gives one cell per key of a route's `search`. The other two forms, a key with a default and an object of defaults, stay.
  - The cell finds `@pyreon/router` by itself. On the server it shows what the address of the request says: `?page=3` renders page 3. Make it in the component that needs it, or in a store: a cell made in a module belongs to no request, so on the server it shows its default and a write to it is ignored.
  - All writes of one tick are one navigation and one history entry, and Back and Forward bring all of them back. `resets: 'page'` takes the page number out in the same entry.
  - A value longer than 8192 characters, or JSON deeper than 32 levels, gives the default.
  - `setUrlRouter`, `batchUrlUpdates`, `UrlRouter` and `UrlNavigateOptions` are gone. New types: `UrlCells`, `UrlWriteOptions`.

  Upgrade: codemod url-state-own-router

  What changes for a router object of your own is in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#url-cells-find-the-router

### Patch Changes

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/table@0.60.0
  - @pyreon/toast@0.60.0
  - @pyreon/query@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/code@0.60.0
  - @pyreon/flow@0.60.0
  - @pyreon/attrs@0.60.0
  - @pyreon/elements@0.60.0
  - @pyreon/rocketstyle@0.60.0
  - @pyreon/styler@0.60.0
  - @pyreon/ui-core@0.60.0
  - @pyreon/hooks@0.60.0
  - @pyreon/coolgrid@0.60.0
  - @pyreon/dnd@0.60.0
  - @pyreon/form@0.60.0
  - @pyreon/i18n@0.60.0
  - @pyreon/kinetic@0.60.0
  - @pyreon/rx@0.60.0
  - @pyreon/feature@0.60.0
  - @pyreon/store@0.60.0
  - @pyreon/state-tree@0.60.0
  - @pyreon/validation@0.60.0
  - @pyreon/storage@0.60.0
  - @pyreon/charts@0.60.0
  - @pyreon/document@0.60.0
  - @pyreon/permissions@0.60.0
  - @pyreon/hotkeys@0.60.0
  - @pyreon/machine@0.60.0
  - @pyreon/unistyle@0.60.0
  - @pyreon/url-state@0.60.0
  - @pyreon/virtual@0.60.0
  - @pyreon/kinetic-presets@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`91098d0`](https://github.com/pyreon/pyreon/commit/91098d0ee1baa860a0575f7672fd17e81a66da22), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/store@0.59.1
  - @pyreon/storage@0.59.1
  - @pyreon/document@0.59.1
  - @pyreon/query@0.59.1
  - @pyreon/hooks@0.59.1
  - @pyreon/state-tree@0.59.1
  - @pyreon/validation@0.59.1
  - @pyreon/table@0.59.1
  - @pyreon/elements@0.59.1
  - @pyreon/ui-core@0.59.1
  - @pyreon/kinetic@0.59.1
  - @pyreon/styler@0.59.1
  - @pyreon/url-state@0.59.1
  - @pyreon/rocketstyle@0.59.1
  - @pyreon/permissions@0.59.1
  - @pyreon/form@0.59.1
  - @pyreon/i18n@0.59.1
  - @pyreon/charts@0.59.1
  - @pyreon/code@0.59.1
  - @pyreon/dnd@0.59.1
  - @pyreon/feature@0.59.1
  - @pyreon/flow@0.59.1
  - @pyreon/hotkeys@0.59.1
  - @pyreon/machine@0.59.1
  - @pyreon/rx@0.59.1
  - @pyreon/toast@0.59.1
  - @pyreon/attrs@0.59.1
  - @pyreon/coolgrid@0.59.1
  - @pyreon/kinetic-presets@0.59.1
  - @pyreon/unistyle@0.59.1
  - @pyreon/virtual@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`2ef05f7`](https://github.com/pyreon/pyreon/commit/2ef05f766559bd70acc3a2773984fa5bc8d430be), [`b4f1511`](https://github.com/pyreon/pyreon/commit/b4f1511a86bf5856fbe1d542677768b936320c66), [`adc9884`](https://github.com/pyreon/pyreon/commit/adc9884f4e2cfb0687d0814ef02314b109f5a8bf), [`40fb271`](https://github.com/pyreon/pyreon/commit/40fb271a8d2be8c428dd2fbfea11db2a10322893), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`9d9eccf`](https://github.com/pyreon/pyreon/commit/9d9eccfa4498ef3db02ed9ac41b0f0ef3fe5c527), [`6edd679`](https://github.com/pyreon/pyreon/commit/6edd67903a4e1d372ccd4557f97d97d3da2fce44), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/dnd@0.59.0
  - @pyreon/rx@0.59.0
  - @pyreon/feature@0.59.0
  - @pyreon/kinetic@0.59.0
  - @pyreon/query@0.59.0
  - @pyreon/validation@0.59.0
  - @pyreon/toast@0.59.0
  - @pyreon/hooks@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/url-state@0.59.0
  - @pyreon/charts@0.59.0
  - @pyreon/code@0.59.0
  - @pyreon/flow@0.59.0
  - @pyreon/form@0.59.0
  - @pyreon/i18n@0.59.0
  - @pyreon/permissions@0.59.0
  - @pyreon/store@0.59.0
  - @pyreon/table@0.59.0
  - @pyreon/virtual@0.59.0
  - @pyreon/coolgrid@0.59.0
  - @pyreon/elements@0.59.0
  - @pyreon/styler@0.59.0
  - @pyreon/document@0.59.0
  - @pyreon/hotkeys@0.59.0
  - @pyreon/attrs@0.59.0
  - @pyreon/rocketstyle@0.59.0
  - @pyreon/ui-core@0.59.0
  - @pyreon/unistyle@0.59.0
  - @pyreon/state-tree@0.59.0
  - @pyreon/storage@0.59.0
  - @pyreon/machine@0.59.0
  - @pyreon/kinetic-presets@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`df19b4b`](https://github.com/pyreon/pyreon/commit/df19b4bb2ec7ed2af59628739968ab9934f9f3d3), [`1efad13`](https://github.com/pyreon/pyreon/commit/1efad134d7c97107c868bcf542252620025294a3), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`df19b4b`](https://github.com/pyreon/pyreon/commit/df19b4bb2ec7ed2af59628739968ab9934f9f3d3)]:
  - @pyreon/charts@0.58.0
  - @pyreon/feature@0.58.0
  - @pyreon/query@0.58.0
  - @pyreon/store@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/virtual@0.58.0
  - @pyreon/kinetic@0.58.0
  - @pyreon/code@0.58.0
  - @pyreon/dnd@0.58.0
  - @pyreon/flow@0.58.0
  - @pyreon/form@0.58.0
  - @pyreon/hooks@0.58.0
  - @pyreon/hotkeys@0.58.0
  - @pyreon/i18n@0.58.0
  - @pyreon/machine@0.58.0
  - @pyreon/permissions@0.58.0
  - @pyreon/rx@0.58.0
  - @pyreon/state-tree@0.58.0
  - @pyreon/storage@0.58.0
  - @pyreon/table@0.58.0
  - @pyreon/toast@0.58.0
  - @pyreon/url-state@0.58.0
  - @pyreon/validation@0.58.0
  - @pyreon/attrs@0.58.0
  - @pyreon/coolgrid@0.58.0
  - @pyreon/elements@0.58.0
  - @pyreon/kinetic-presets@0.58.0
  - @pyreon/rocketstyle@0.58.0
  - @pyreon/styler@0.58.0
  - @pyreon/ui-core@0.58.0
  - @pyreon/unistyle@0.58.0
  - @pyreon/document@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5)]:
  - @pyreon/reactivity@0.57.0
  - @pyreon/form@0.57.0
  - @pyreon/validation@0.57.0
  - @pyreon/hooks@0.57.0
  - @pyreon/storage@0.57.0
  - @pyreon/store@0.57.0
  - @pyreon/i18n@0.57.0
  - @pyreon/kinetic@0.57.0
  - @pyreon/charts@0.57.0
  - @pyreon/code@0.57.0
  - @pyreon/feature@0.57.0
  - @pyreon/flow@0.57.0
  - @pyreon/permissions@0.57.0
  - @pyreon/query@0.57.0
  - @pyreon/table@0.57.0
  - @pyreon/toast@0.57.0
  - @pyreon/url-state@0.57.0
  - @pyreon/virtual@0.57.0
  - @pyreon/coolgrid@0.57.0
  - @pyreon/elements@0.57.0
  - @pyreon/styler@0.57.0
  - @pyreon/rocketstyle@0.57.0
  - @pyreon/state-tree@0.57.0
  - @pyreon/ui-core@0.57.0
  - @pyreon/dnd@0.57.0
  - @pyreon/hotkeys@0.57.0
  - @pyreon/machine@0.57.0
  - @pyreon/rx@0.57.0
  - @pyreon/attrs@0.57.0
  - @pyreon/kinetic-presets@0.57.0
  - @pyreon/unistyle@0.57.0
  - @pyreon/document@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [[`0d22010`](https://github.com/pyreon/pyreon/commit/0d22010e92bfaf3968904091ef8ebca17b959375), [`d145d36`](https://github.com/pyreon/pyreon/commit/d145d36d02aae7c45980d19eafa540833bc3d888), [`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821), [`3f07da3`](https://github.com/pyreon/pyreon/commit/3f07da3d90a865040659e359e816dd0fb52f09ac), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`db04258`](https://github.com/pyreon/pyreon/commit/db04258846e7b411bcf101116fa7bb95456e39ca), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`4904017`](https://github.com/pyreon/pyreon/commit/4904017c99da3d2fc3eabbf4c2f7de40a8820b9d), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/flow@0.56.0
  - @pyreon/dnd@0.56.0
  - @pyreon/state-tree@0.56.0
  - @pyreon/storage@0.56.0
  - @pyreon/store@0.56.0
  - @pyreon/table@0.56.0
  - @pyreon/code@0.56.0
  - @pyreon/query@0.56.0
  - @pyreon/virtual@0.56.0
  - @pyreon/elements@0.56.0
  - @pyreon/i18n@0.56.0
  - @pyreon/validation@0.56.0
  - @pyreon/charts@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/hooks@0.56.0
  - @pyreon/feature@0.56.0
  - @pyreon/permissions@0.56.0
  - @pyreon/url-state@0.56.0
  - @pyreon/kinetic@0.56.0
  - @pyreon/form@0.56.0
  - @pyreon/hotkeys@0.56.0
  - @pyreon/machine@0.56.0
  - @pyreon/rx@0.56.0
  - @pyreon/toast@0.56.0
  - @pyreon/attrs@0.56.0
  - @pyreon/coolgrid@0.56.0
  - @pyreon/kinetic-presets@0.56.0
  - @pyreon/rocketstyle@0.56.0
  - @pyreon/styler@0.56.0
  - @pyreon/ui-core@0.56.0
  - @pyreon/unistyle@0.56.0
  - @pyreon/document@0.56.0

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

- Updated dependencies [[`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a), [`28d24b6`](https://github.com/pyreon/pyreon/commit/28d24b6ed9799c693cd9b329cf0bd9cc93b5c952), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`11b766d`](https://github.com/pyreon/pyreon/commit/11b766dc2f86e2a64d302618b562462998ec71aa), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`0ce0db7`](https://github.com/pyreon/pyreon/commit/0ce0db79430645ce8ab7f5a7422e924dc9bdd787), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`7270be8`](https://github.com/pyreon/pyreon/commit/7270be81c1c2db7bb27c74f4f9c1016eb9fc0382), [`3d0295a`](https://github.com/pyreon/pyreon/commit/3d0295a4eeb4979150cf606284fbcf232786e1f4), [`112fff3`](https://github.com/pyreon/pyreon/commit/112fff373f162059105de697fb6cc9f58db5800f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`0471fc8`](https://github.com/pyreon/pyreon/commit/0471fc8692f0721bcd5a0916a2be0a6493c82a5e), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39), [`ca334d6`](https://github.com/pyreon/pyreon/commit/ca334d6862e42aa9dc9d115e9829340bb6ba322b)]:
  - @pyreon/charts@0.55.0
  - @pyreon/store@0.55.0
  - @pyreon/styler@0.55.0
  - @pyreon/code@0.55.0
  - @pyreon/kinetic@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/elements@0.55.0
  - @pyreon/rocketstyle@0.55.0
  - @pyreon/table@0.55.0
  - @pyreon/feature@0.55.0
  - @pyreon/document@0.55.0
  - @pyreon/flow@0.55.0
  - @pyreon/hooks@0.55.0
  - @pyreon/form@0.55.0
  - @pyreon/i18n@0.55.0
  - @pyreon/state-tree@0.55.0
  - @pyreon/storage@0.55.0
  - @pyreon/hotkeys@0.55.0
  - @pyreon/toast@0.55.0
  - @pyreon/ui-core@0.55.0
  - @pyreon/unistyle@0.55.0
  - @pyreon/validation@0.55.0
  - @pyreon/query@0.55.0
  - @pyreon/attrs@0.55.0
  - @pyreon/coolgrid@0.55.0
  - @pyreon/dnd@0.55.0
  - @pyreon/kinetic-presets@0.55.0
  - @pyreon/machine@0.55.0
  - @pyreon/permissions@0.55.0
  - @pyreon/rx@0.55.0
  - @pyreon/url-state@0.55.0
  - @pyreon/virtual@0.55.0

## 0.54.0

### Minor Changes

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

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

### Patch Changes

- [#4628](https://github.com/pyreon/pyreon/pull/4628) [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs now state the real count of `@pyreon/document` output formats (20) everywhere, and the native compiler's `Date` notes match what it does.

  The `@pyreon/document-primitives` description and README still said "14+ formats". The doctor's doc-claims gate now refuses the "N+" form of every count claim it checks, not only the claims that listed a hedge pattern, and it reads the document-primitives README and `llms-full.txt` too. The native compiler's warning for an unsupported `Date.*` static now names `Date.parse` and `Date.UTC` as supported, since both lower.

- Updated dependencies [[`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`74a45c8`](https://github.com/pyreon/pyreon/commit/74a45c88dc230ad1462ccdb19d21eeb74246d45b), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`5485714`](https://github.com/pyreon/pyreon/commit/5485714ff0eceb4fcd9c9c43f6d124a42a58e3d8), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`597cdf7`](https://github.com/pyreon/pyreon/commit/597cdf7d050ea8782625e360054787aaf5addb3e), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`8bca810`](https://github.com/pyreon/pyreon/commit/8bca810601c755f6b7e4bfe8fbe7a9bfeee9a542), [`7304d6d`](https://github.com/pyreon/pyreon/commit/7304d6d50e7e4465dc792c57f8c4ea54df7160e5), [`1b12aaf`](https://github.com/pyreon/pyreon/commit/1b12aaf4fdd0f70213a67b494905b5ae93f468fd), [`550ab23`](https://github.com/pyreon/pyreon/commit/550ab230b1e96bb8a5af6a418450df622d961ba6), [`b84bd09`](https://github.com/pyreon/pyreon/commit/b84bd0933dadfba3350e1128f9b0d9ef13186a03), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e35da17`](https://github.com/pyreon/pyreon/commit/e35da1727931924972832467bc1c0e80453c8577), [`ea4f36d`](https://github.com/pyreon/pyreon/commit/ea4f36da7f3b651122d10b265f37f55412181fca), [`3c0c983`](https://github.com/pyreon/pyreon/commit/3c0c983591f7974cc46f407feec88cff77e7fc34), [`305a5b9`](https://github.com/pyreon/pyreon/commit/305a5b90404a0819b3d9670b1e49fd4d47c12e80), [`550ab23`](https://github.com/pyreon/pyreon/commit/550ab230b1e96bb8a5af6a418450df622d961ba6), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`49812de`](https://github.com/pyreon/pyreon/commit/49812de13525787c1be46fdac3ec7f78000f6595), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`0a15ed7`](https://github.com/pyreon/pyreon/commit/0a15ed7b424250429fbce23bea0a9b2a5de990aa), [`dec0301`](https://github.com/pyreon/pyreon/commit/dec03010197e2441bc9383f4b63c364ebc50c231), [`c5a75b9`](https://github.com/pyreon/pyreon/commit/c5a75b980c3712ab9549d86826dd3356c4dc537f), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`4b4ffae`](https://github.com/pyreon/pyreon/commit/4b4ffaee69c2d73ac2191f9e7fc5d451b156ced4), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`608cb93`](https://github.com/pyreon/pyreon/commit/608cb93578bec5c4f13be39f60117abd0b8d97f9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`3ee9faf`](https://github.com/pyreon/pyreon/commit/3ee9faf79ed0d9492c4bbc23f57cabb12791abf8), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`4f187d1`](https://github.com/pyreon/pyreon/commit/4f187d18fe15eecbd042d75d4f27cf4f9019129c), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`d321f13`](https://github.com/pyreon/pyreon/commit/d321f138f0c36f99434a9b5d83160d2b13a89680), [`606d713`](https://github.com/pyreon/pyreon/commit/606d713f5265a250b078fb7481fec9c6262cca40), [`c640088`](https://github.com/pyreon/pyreon/commit/c640088b7eaaa7f5ad24999fd8884e557ce22fe0), [`a1114db`](https://github.com/pyreon/pyreon/commit/a1114db6c3050235333bb5b13666f53ea3b2c8de), [`1fa0bf7`](https://github.com/pyreon/pyreon/commit/1fa0bf75529fa5c011a97314f9b59899b0f0d485), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6), [`8cea1f0`](https://github.com/pyreon/pyreon/commit/8cea1f0a8842598aa899eab4a1326fad22ee33cb), [`eef68c7`](https://github.com/pyreon/pyreon/commit/eef68c7341bce4c82568d1fd037574d40aed81f4), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`9f59b23`](https://github.com/pyreon/pyreon/commit/9f59b2332af828f6817c07711dfc9c16f3e49ce0), [`b98674c`](https://github.com/pyreon/pyreon/commit/b98674c7814c3a71d644dc2cfd6b61ee0ca3d767), [`ea8127f`](https://github.com/pyreon/pyreon/commit/ea8127f3776b5b528ff5e2a3704d5d4bfc936b30), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`5c79c52`](https://github.com/pyreon/pyreon/commit/5c79c5210ae54607248f850d5441d1699596a747), [`4f7e8b6`](https://github.com/pyreon/pyreon/commit/4f7e8b625ea1f607bc6ac28b988034aa6a6b4451), [`d599011`](https://github.com/pyreon/pyreon/commit/d5990110031efd80229ffa6fdfbe290a5cb27db2), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`f6e6ca8`](https://github.com/pyreon/pyreon/commit/f6e6ca8315fa061c274e831c64a791ad2270a31b), [`9e8449e`](https://github.com/pyreon/pyreon/commit/9e8449ed4dd5838f8b3ae1fe37105a7f1f8c6dda), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`4833854`](https://github.com/pyreon/pyreon/commit/483385439bcf6619915e0938344a446cbc9b1972), [`00601aa`](https://github.com/pyreon/pyreon/commit/00601aa9af04a2119d2dcd1c9a83e731887f6c54), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`aeb3818`](https://github.com/pyreon/pyreon/commit/aeb3818634b4cfad0855d83b7587c2d370757791), [`4f187d1`](https://github.com/pyreon/pyreon/commit/4f187d18fe15eecbd042d75d4f27cf4f9019129c), [`26285bc`](https://github.com/pyreon/pyreon/commit/26285bc8899958e921e5139f3b3ac57bb0d44eab), [`03c159c`](https://github.com/pyreon/pyreon/commit/03c159c88ea85e2ee30448a350f031b573b62b64), [`85df5c5`](https://github.com/pyreon/pyreon/commit/85df5c5a1cd5378b9b44fd56aba7842e7191f17f), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`77921f0`](https://github.com/pyreon/pyreon/commit/77921f033e45ab483458e51e19b9e4d19b0ba261), [`29912d0`](https://github.com/pyreon/pyreon/commit/29912d07e05a63630637aa571668f2a1d2901375), [`82ce9d0`](https://github.com/pyreon/pyreon/commit/82ce9d0f60af73d280ae27d670d8af1f7430d304), [`d2eacc7`](https://github.com/pyreon/pyreon/commit/d2eacc7202036ab2f952376c3d2cf1f831f24da9), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`c5b2c4c`](https://github.com/pyreon/pyreon/commit/c5b2c4c483917cabde7b4bba116daa1398332e50), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`9b6ce56`](https://github.com/pyreon/pyreon/commit/9b6ce56c157e2f674190ae5fc89ed834d77dacfd), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`b54e501`](https://github.com/pyreon/pyreon/commit/b54e501061c8d97a4b203df2d24a5fd9910d202a), [`b496138`](https://github.com/pyreon/pyreon/commit/b4961387b74ec69193736c7c6828012b624b3b66), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`3f40f68`](https://github.com/pyreon/pyreon/commit/3f40f68e468a0db5c24d71a6a882d56af8413abe), [`cd806a2`](https://github.com/pyreon/pyreon/commit/cd806a25c42443fe7bf648ad2e09d332a7b2cc02), [`0c1ad5c`](https://github.com/pyreon/pyreon/commit/0c1ad5c24a8ea10396809921ea2fc56d19c27ca4), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7d58552`](https://github.com/pyreon/pyreon/commit/7d58552d7a2c14731effb2ecf2698d94a46ae32d), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`7645ce6`](https://github.com/pyreon/pyreon/commit/7645ce6f69bcfa23a20b9a4fdccc989c65129adf), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`bbb5c4f`](https://github.com/pyreon/pyreon/commit/bbb5c4f2408ad350efdb58941ef966939c006b3d), [`269a2ae`](https://github.com/pyreon/pyreon/commit/269a2ae9032830f7292e07e70dc99a17a5fa773f), [`b358d5c`](https://github.com/pyreon/pyreon/commit/b358d5c8122aa9b8918c86bf9204ba2343d2f2d7), [`d3ccf63`](https://github.com/pyreon/pyreon/commit/d3ccf6312cdfd500b23b478bdc63e32ce6137dbe), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`b810c0b`](https://github.com/pyreon/pyreon/commit/b810c0b367c4fcba6b1747d0127de2a15396304c), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`32ea199`](https://github.com/pyreon/pyreon/commit/32ea199473b1454c80c62b739a8c1b095edf9ff1), [`f83783d`](https://github.com/pyreon/pyreon/commit/f83783d045742eb636e7cbf9264a4eace58150a0), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d6e6abe`](https://github.com/pyreon/pyreon/commit/d6e6abed57089ca38125928ab254534915e37eaf), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`ec83556`](https://github.com/pyreon/pyreon/commit/ec83556c4ce3543bae04baf4996812bb952aa5db), [`c65321e`](https://github.com/pyreon/pyreon/commit/c65321e5198270236a80022700711a98e776a349), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`ab372b2`](https://github.com/pyreon/pyreon/commit/ab372b2bb1f53be6e7afd15a3ce56e8575e04a34), [`7efe2ea`](https://github.com/pyreon/pyreon/commit/7efe2eabece068b2b93b3634ad54360c48c53db3), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`1a82dcc`](https://github.com/pyreon/pyreon/commit/1a82dcc99c3e4fe9e1b3ba071373003e983befa5), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`1451442`](https://github.com/pyreon/pyreon/commit/14514429cefc2d68a138d4520a70bbba577fdc06), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`a5635c1`](https://github.com/pyreon/pyreon/commit/a5635c178584d49173d2f47740abcc30f7b4fe49), [`3ea632e`](https://github.com/pyreon/pyreon/commit/3ea632e40a6cba1211fc95307e7c721ac39b388b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`5a881d1`](https://github.com/pyreon/pyreon/commit/5a881d14630f0cd4fdc037f259e4cfc4dedec9dc), [`58fcee6`](https://github.com/pyreon/pyreon/commit/58fcee6a4b549e48c214235bce82c33b5dbe97c9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`a9f09f9`](https://github.com/pyreon/pyreon/commit/a9f09f96a213910e2345264704b0b381308cdcf8), [`9b4762a`](https://github.com/pyreon/pyreon/commit/9b4762a2cb96504f189b59873fd6aea43dd58e8f), [`982f9c2`](https://github.com/pyreon/pyreon/commit/982f9c2b971ab2dcf52abfe8c192a172bb2f0a45), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7cc8242`](https://github.com/pyreon/pyreon/commit/7cc82420e04dcd901a4a42102cb22cd71ca4229a), [`e7d417d`](https://github.com/pyreon/pyreon/commit/e7d417d3f693182b3a86d9529983eacc2f5aac64), [`7da32f8`](https://github.com/pyreon/pyreon/commit/7da32f8862115f11c61671ce79e41ae729048d9f), [`168c399`](https://github.com/pyreon/pyreon/commit/168c399dd5f1c04701fd9c8a06378fe1e346cd63), [`fd13e6c`](https://github.com/pyreon/pyreon/commit/fd13e6cef72d5bac2729e12ea52f609fb0357d55), [`e5f746d`](https://github.com/pyreon/pyreon/commit/e5f746db830031c6c011ca518d629a0ff5f8ac77), [`2e9b71e`](https://github.com/pyreon/pyreon/commit/2e9b71e9c6735377511d152ada609c539fbca870), [`b0064b5`](https://github.com/pyreon/pyreon/commit/b0064b51d8724a4f4a1db626926280d6abc764fd), [`68f34cf`](https://github.com/pyreon/pyreon/commit/68f34cffff172460caddc244245ab886bd3a339d), [`31c7220`](https://github.com/pyreon/pyreon/commit/31c7220e3781cb2cdedf51ffbd6374da1d34a301), [`80c147b`](https://github.com/pyreon/pyreon/commit/80c147b0929eddaf33d5fa832d0f48aba869bf0d), [`cc6f3b6`](https://github.com/pyreon/pyreon/commit/cc6f3b6cfcf2bc6b9e995edfe39216562f9ce5b0), [`9172b13`](https://github.com/pyreon/pyreon/commit/9172b130f1bcefe7be9e3201d6b236f1f127932e), [`d169cbd`](https://github.com/pyreon/pyreon/commit/d169cbd73129fa55fc35ec9ea9d788e914ec94ac), [`8106e81`](https://github.com/pyreon/pyreon/commit/8106e81d8f6915d18f40a65574edaa2f604e2337), [`8a5702e`](https://github.com/pyreon/pyreon/commit/8a5702ea3588f18ced3a7d419b825630b70d07b1), [`eb3c73b`](https://github.com/pyreon/pyreon/commit/eb3c73b5a4d6ee91cb5042a7e1d0afe994d5430a), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`2e9b71e`](https://github.com/pyreon/pyreon/commit/2e9b71e9c6735377511d152ada609c539fbca870), [`d4fe3bc`](https://github.com/pyreon/pyreon/commit/d4fe3bc0b7aaa46e934354edcba8ec4de970c18e), [`851ed8f`](https://github.com/pyreon/pyreon/commit/851ed8f88818cdf2b791701e2a60da9ac37e2648), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`44d39e7`](https://github.com/pyreon/pyreon/commit/44d39e7f421a6f619a4349cb2cd34467df43d5b6), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/hooks@0.54.0
  - @pyreon/query@0.54.0
  - @pyreon/charts@0.54.0
  - @pyreon/code@0.54.0
  - @pyreon/styler@0.54.0
  - @pyreon/kinetic@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/flow@0.54.0
  - @pyreon/coolgrid@0.54.0
  - @pyreon/ui-core@0.54.0
  - @pyreon/virtual@0.54.0
  - @pyreon/dnd@0.54.0
  - @pyreon/rx@0.54.0
  - @pyreon/document@0.54.0
  - @pyreon/url-state@0.54.0
  - @pyreon/i18n@0.54.0
  - @pyreon/kinetic-presets@0.54.0
  - @pyreon/elements@0.54.0
  - @pyreon/feature@0.54.0
  - @pyreon/form@0.54.0
  - @pyreon/hotkeys@0.54.0
  - @pyreon/machine@0.54.0
  - @pyreon/validation@0.54.0
  - @pyreon/rocketstyle@0.54.0
  - @pyreon/storage@0.54.0
  - @pyreon/store@0.54.0
  - @pyreon/toast@0.54.0
  - @pyreon/state-tree@0.54.0
  - @pyreon/attrs@0.54.0
  - @pyreon/permissions@0.54.0
  - @pyreon/table@0.54.0
  - @pyreon/unistyle@0.54.0

## 0.53.0

### Patch Changes

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`ffef09a`](https://github.com/pyreon/pyreon/commit/ffef09a6e7b3074db97c49113a15e25cc3712700), [`e16926f`](https://github.com/pyreon/pyreon/commit/e16926f03de3a7366b97817b95aab72d71580613), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`f437679`](https://github.com/pyreon/pyreon/commit/f4376793cdaec42cea86196f1a674f890a54b6ee), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`a346a44`](https://github.com/pyreon/pyreon/commit/a346a44570955f23cd6ce385f0d26c8c8e340d4d)]:
  - @pyreon/hooks@0.53.0
  - @pyreon/charts@0.53.0
  - @pyreon/machine@0.53.0
  - @pyreon/attrs@0.53.0
  - @pyreon/coolgrid@0.53.0
  - @pyreon/dnd@0.53.0
  - @pyreon/elements@0.53.0
  - @pyreon/feature@0.53.0
  - @pyreon/flow@0.53.0
  - @pyreon/form@0.53.0
  - @pyreon/hotkeys@0.53.0
  - @pyreon/i18n@0.53.0
  - @pyreon/kinetic@0.53.0
  - @pyreon/kinetic-presets@0.53.0
  - @pyreon/permissions@0.53.0
  - @pyreon/query@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/rocketstyle@0.53.0
  - @pyreon/rx@0.53.0
  - @pyreon/state-tree@0.53.0
  - @pyreon/storage@0.53.0
  - @pyreon/store@0.53.0
  - @pyreon/styler@0.53.0
  - @pyreon/table@0.53.0
  - @pyreon/toast@0.53.0
  - @pyreon/ui-core@0.53.0
  - @pyreon/url-state@0.53.0
  - @pyreon/validation@0.53.0
  - @pyreon/code@0.53.0
  - @pyreon/document@0.53.0
  - @pyreon/virtual@0.53.0
  - @pyreon/connector-document@0.53.0
  - @pyreon/document-primitives@0.53.0
  - @pyreon/unistyle@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17), [`5fdd4e2`](https://github.com/pyreon/pyreon/commit/5fdd4e298ecb2059f80e9ffca701c8d527b1e20b), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`ed98e38`](https://github.com/pyreon/pyreon/commit/ed98e380716dacea266b65e25394b5157265a415), [`61e0482`](https://github.com/pyreon/pyreon/commit/61e0482b7fa532d439af670066b8928fe121a53c), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`cdb8a24`](https://github.com/pyreon/pyreon/commit/cdb8a24d46e2c9b8e1ee0813df8ff6410647fb69), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`e83a9bf`](https://github.com/pyreon/pyreon/commit/e83a9bfd2ce0d1697ee25618ba01d9840a1e6415), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`5dca722`](https://github.com/pyreon/pyreon/commit/5dca72251796ddf410fbf68b27deb13d2e02f3f3), [`e2e40da`](https://github.com/pyreon/pyreon/commit/e2e40daf78fe0d6abb913849c87f2ba397aad873), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`7b1351b`](https://github.com/pyreon/pyreon/commit/7b1351b7b774b6caeb7bf2d4f406f6306e146981), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`524c7b1`](https://github.com/pyreon/pyreon/commit/524c7b14de914e3fa8b4e38228b342cc2ae8e589), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`fbb41d9`](https://github.com/pyreon/pyreon/commit/fbb41d9c02351d6986cc579034a3290d2b37cc2e), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`17596f4`](https://github.com/pyreon/pyreon/commit/17596f490812099db424e6dd93ffa37f10f3b332), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`812c47d`](https://github.com/pyreon/pyreon/commit/812c47df785ec793076d86ef32739f42c7e634e2), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`17c081a`](https://github.com/pyreon/pyreon/commit/17c081ac92da8e44b8e63c36df03586fec781c5e), [`a7bc895`](https://github.com/pyreon/pyreon/commit/a7bc89534d33ad9a530f3f30bda987c103545fc8), [`33b353b`](https://github.com/pyreon/pyreon/commit/33b353bad8b67b652ed4bf9bb77a23a6ae886fc2), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`f3816f2`](https://github.com/pyreon/pyreon/commit/f3816f278bcb43be8d4de6879778fa31dd2a4b76), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`7772578`](https://github.com/pyreon/pyreon/commit/7772578feeb1d87b4e82b8e2787d8fa0a3ab57c5), [`f727234`](https://github.com/pyreon/pyreon/commit/f727234bd092283eda846271710a5dc68384fb93), [`78de81b`](https://github.com/pyreon/pyreon/commit/78de81b21912f69aac06bd23825bcfd2fc104efb), [`8be3273`](https://github.com/pyreon/pyreon/commit/8be32737ba6dfaea2aeb170f091e47c4289c140c), [`185739d`](https://github.com/pyreon/pyreon/commit/185739d7a8c21f1ccd08e68717e948ba452a2c64), [`6f79b9d`](https://github.com/pyreon/pyreon/commit/6f79b9d8ed021ec4f069009b95e26cb1a647d922), [`f29f70a`](https://github.com/pyreon/pyreon/commit/f29f70aa97c34dbd50ff7a20e8c7c3c93046ed8a), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c50c972`](https://github.com/pyreon/pyreon/commit/c50c9729bc052cb31b612a4a538521580ecd2212), [`78e6bd0`](https://github.com/pyreon/pyreon/commit/78e6bd0dad0a92bdd939eda4f1708787ce1291db), [`bd76a4a`](https://github.com/pyreon/pyreon/commit/bd76a4ac437a0b7c6dd5bc4495ef2a7573f3afe5), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7), [`b57c99f`](https://github.com/pyreon/pyreon/commit/b57c99fab1b1bcb9f8351861babd634282653d27), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`6599ad9`](https://github.com/pyreon/pyreon/commit/6599ad9b15b81f1044669f272e557f6164a4354a), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`7da8b03`](https://github.com/pyreon/pyreon/commit/7da8b0396282e327630083826fb9b754b5cf7769), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`9f271ae`](https://github.com/pyreon/pyreon/commit/9f271aeb2c28c58a04d443c945d30c8114a355ff), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e669817`](https://github.com/pyreon/pyreon/commit/e6698175ffe21651057be52086b2706177e854d0), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db), [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`dd72331`](https://github.com/pyreon/pyreon/commit/dd7233126295c7faac03c170a9c90b04d14d92cc), [`d4e3a2f`](https://github.com/pyreon/pyreon/commit/d4e3a2ff77159bdfffb386313c4a7854fd07f7dd), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`0295aaa`](https://github.com/pyreon/pyreon/commit/0295aaaac118b3f8716a09b2549179be3110e8a0), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`c6b2fb6`](https://github.com/pyreon/pyreon/commit/c6b2fb6de327d70f4538e8e46ef06424f478b827), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`2930393`](https://github.com/pyreon/pyreon/commit/29303935bebca3bac86a4a9b125b6dc648a1ee37), [`0f0cc85`](https://github.com/pyreon/pyreon/commit/0f0cc85ab42bd0dfa6ee04a48b3b7c5b38d7b6a0), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`2d34a98`](https://github.com/pyreon/pyreon/commit/2d34a98fa5dd90cc957822b4d5f1bfe9992a18c4), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`7da8b03`](https://github.com/pyreon/pyreon/commit/7da8b0396282e327630083826fb9b754b5cf7769), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`bbf1800`](https://github.com/pyreon/pyreon/commit/bbf18000b9de9ee96b2044a2ad32aa42cf863c70), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`559e5f7`](https://github.com/pyreon/pyreon/commit/559e5f769d00d51c135399ed901fde4484009bd8), [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`a89478f`](https://github.com/pyreon/pyreon/commit/a89478f3043fdc1a7eeb83215102c17570acfe90), [`ee4c24d`](https://github.com/pyreon/pyreon/commit/ee4c24db934d6d2d5d27b74c545c6b8dc2cb1ccb), [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d), [`fe4e196`](https://github.com/pyreon/pyreon/commit/fe4e1968d2ce95b17a576179bf6a3b6e3100b871), [`7e489de`](https://github.com/pyreon/pyreon/commit/7e489de122f59b4e4e8db032a61a254ed0e10019), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`74e9151`](https://github.com/pyreon/pyreon/commit/74e9151bd2ee24171e3239f0e187842521c0e582), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`6ea2c9c`](https://github.com/pyreon/pyreon/commit/6ea2c9c703f8154be52875e50a6e6e7ec1cfd917), [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`c19fb0d`](https://github.com/pyreon/pyreon/commit/c19fb0d9ca1b5457ecefd9e4d99473214468dfec), [`fea7fde`](https://github.com/pyreon/pyreon/commit/fea7fdea10cc31972eb08a9f3cfd8d8a012d1a25), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`52b0b60`](https://github.com/pyreon/pyreon/commit/52b0b60e4a7739b8811aeaa75425326e59630ae6), [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019), [`d3fa2c6`](https://github.com/pyreon/pyreon/commit/d3fa2c6275d6648a8aff13c6638cf203c6694db9), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`5346f90`](https://github.com/pyreon/pyreon/commit/5346f9015c57ee808a60556b76626d0a03636765), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`2b8533b`](https://github.com/pyreon/pyreon/commit/2b8533b8cf2aeff2c5814e85d98454a16389dc60), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`05f4b35`](https://github.com/pyreon/pyreon/commit/05f4b352ef34afed00ed218a7692cab1066e5af9), [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`4f197f4`](https://github.com/pyreon/pyreon/commit/4f197f40c814da7384df8334f2d535057e88b94c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`24178cc`](https://github.com/pyreon/pyreon/commit/24178cce182d38a6c58d4165222627a008d63976), [`79c1bf1`](https://github.com/pyreon/pyreon/commit/79c1bf13b1d8eb8fd65df9ff2d8fece58bed1aa0), [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`a6e97cb`](https://github.com/pyreon/pyreon/commit/a6e97cb4c0ee97dbc405900d4d9655f8fd81937a), [`c95ea09`](https://github.com/pyreon/pyreon/commit/c95ea0941a5a09cd9b14e817b09c857ce64b1112), [`5874d04`](https://github.com/pyreon/pyreon/commit/5874d04e6fe9854faed52462f3c795ff70deb865), [`3c8af9c`](https://github.com/pyreon/pyreon/commit/3c8af9c66a81e7cc8b1b0d6cc8d1d69a2a2dd8d5), [`5874d04`](https://github.com/pyreon/pyreon/commit/5874d04e6fe9854faed52462f3c795ff70deb865), [`7a07462`](https://github.com/pyreon/pyreon/commit/7a0746285f30512833da601d546c73be94ea6bb8), [`afd139e`](https://github.com/pyreon/pyreon/commit/afd139ef46c7d9d687a7ac0755a3043601679f4e), [`4798bc7`](https://github.com/pyreon/pyreon/commit/4798bc766fbd8dffc3be8963d12c85f527948925), [`ebb0b3d`](https://github.com/pyreon/pyreon/commit/ebb0b3d021d1a373fa580b5c988e37a6704c57b0), [`ff6a451`](https://github.com/pyreon/pyreon/commit/ff6a4518381e5c2b26803813e8dc04313e08859c), [`cb90140`](https://github.com/pyreon/pyreon/commit/cb901407043538e290ad861d6faff2796178ce84), [`1f3d974`](https://github.com/pyreon/pyreon/commit/1f3d974dd15cbc1151dab8a3d31c112465bbbd81), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`26e1837`](https://github.com/pyreon/pyreon/commit/26e1837c562b35887a5b3866fc0251f086f32063), [`5ff6d4a`](https://github.com/pyreon/pyreon/commit/5ff6d4a1ea651d28b262a0b1250faaee71027c3c), [`54f6d97`](https://github.com/pyreon/pyreon/commit/54f6d97dfae80b03fbffdd7d8fade52def4c5623), [`475985d`](https://github.com/pyreon/pyreon/commit/475985dc116aaeaceadc074e5e1687cbb0305597), [`950f1c2`](https://github.com/pyreon/pyreon/commit/950f1c24e1421b6690d71255cc020b93d2d020ea), [`78b3423`](https://github.com/pyreon/pyreon/commit/78b3423b830ec4c5d60034ae8f468eec111cacf2), [`e9bbe3e`](https://github.com/pyreon/pyreon/commit/e9bbe3e97341b43213354ee345b6c8a18dc009da), [`962e801`](https://github.com/pyreon/pyreon/commit/962e801c1f5c06fe7450908b332e724d7ec0279f), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`cb6132e`](https://github.com/pyreon/pyreon/commit/cb6132ea1042b48d24344631112cb17f3432504e), [`ff8b5ba`](https://github.com/pyreon/pyreon/commit/ff8b5ba3126df102a22d38c088f489729b25ae6b), [`5223f9e`](https://github.com/pyreon/pyreon/commit/5223f9ebec5426337eebae9ac3c4813ab03e8144), [`6c572fd`](https://github.com/pyreon/pyreon/commit/6c572fdbad7b6c2a42673fa0de0bda1d69e1620b), [`56c87ab`](https://github.com/pyreon/pyreon/commit/56c87abe15cd8d96fa7446d09426ba7515bf33b0), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`814cd1c`](https://github.com/pyreon/pyreon/commit/814cd1c8530e12be7dc74a4e913ae475a90bc099), [`4d017d0`](https://github.com/pyreon/pyreon/commit/4d017d0d9838089a863b625ebe32c4ed720c8a3b), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`1348a49`](https://github.com/pyreon/pyreon/commit/1348a49390e41867f693674acfbf349c9322d182), [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53), [`45f50e7`](https://github.com/pyreon/pyreon/commit/45f50e76087d024702137086a033b0c324c96798), [`7af545c`](https://github.com/pyreon/pyreon/commit/7af545c2bc6e23de1ee087b5a82bc33d6db6f705), [`25d8f3c`](https://github.com/pyreon/pyreon/commit/25d8f3c9903c792c17ca93ed0a1d3f3de1b2d2ed), [`db7109c`](https://github.com/pyreon/pyreon/commit/db7109c6122ac2982016953bb81220b53203a410), [`940483d`](https://github.com/pyreon/pyreon/commit/940483d290af1addef4105ce4812ced832fb1d6c), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`5094f1f`](https://github.com/pyreon/pyreon/commit/5094f1fd81557247e534e87f5ea47095005a1653), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`faeb942`](https://github.com/pyreon/pyreon/commit/faeb942b9d87b67d0510faf894974cd123b1ce35), [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142), [`ac92f5a`](https://github.com/pyreon/pyreon/commit/ac92f5a8b1b9d88cac4cbccc6a7593d0c2025f63), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`3bc29ff`](https://github.com/pyreon/pyreon/commit/3bc29ff0aea604decbd920ebf5da667a8a780380), [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`cce5404`](https://github.com/pyreon/pyreon/commit/cce54042e9c2a953ffcc2a774cc42abf2b08f5ef), [`1e03f8b`](https://github.com/pyreon/pyreon/commit/1e03f8bb4428acd88166d7d4dd0cc429048c211e), [`d72ba24`](https://github.com/pyreon/pyreon/commit/d72ba243a985c6d187f0a21882d4213dabd8b4e9), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`bd6a184`](https://github.com/pyreon/pyreon/commit/bd6a1844502e029f5d71f5584f0d4d91d8f88907), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c), [`d48d079`](https://github.com/pyreon/pyreon/commit/d48d079c3afdd5809da6aa06177fcbf9533f6d0f), [`e30515b`](https://github.com/pyreon/pyreon/commit/e30515ba1a82185614f7dd33e6d6687c1bfb23bd), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`b8e36e5`](https://github.com/pyreon/pyreon/commit/b8e36e54515f5c5503e6373a5c4b57cdbdcbebe9), [`fd9ea18`](https://github.com/pyreon/pyreon/commit/fd9ea1867a48c3d1f42217a19032f971c2859ddb), [`9e2d7e5`](https://github.com/pyreon/pyreon/commit/9e2d7e5f78cbef41b19675e0c9dad27e36cb2e7c), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`5ffa145`](https://github.com/pyreon/pyreon/commit/5ffa145a340cead2bcf7ee0f0bb47d546f8fb512), [`ff8b5ba`](https://github.com/pyreon/pyreon/commit/ff8b5ba3126df102a22d38c088f489729b25ae6b), [`2ff475b`](https://github.com/pyreon/pyreon/commit/2ff475baccb91654ad541a444269b452e6443142), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`19234c2`](https://github.com/pyreon/pyreon/commit/19234c2c6541eb2ceb9c38edf9ea8f650edc2eb2), [`8b8e2c3`](https://github.com/pyreon/pyreon/commit/8b8e2c331fb62690360254e720b05e256ca2850b), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`0667b0b`](https://github.com/pyreon/pyreon/commit/0667b0bdad937bd79a8a7d3fef3a2b11d7a3f7ff), [`8665c92`](https://github.com/pyreon/pyreon/commit/8665c9296c0d0fa696aad9560f039e95f9df2201), [`725988f`](https://github.com/pyreon/pyreon/commit/725988fb737a586ef6440a78dea10cb39f869f04), [`a156c40`](https://github.com/pyreon/pyreon/commit/a156c4069ad6882d9e402efa552566dd5714b94d), [`9d6ca3d`](https://github.com/pyreon/pyreon/commit/9d6ca3d705b555a2bb52d6dfd0c5fe231ff69f5c), [`1289bf1`](https://github.com/pyreon/pyreon/commit/1289bf16d01ec37098dba0971d71fe1680415cc1), [`4e8a34d`](https://github.com/pyreon/pyreon/commit/4e8a34d62a644b7449f62ff853853a96812b2170), [`215768a`](https://github.com/pyreon/pyreon/commit/215768ae52a01c22d4c6a428b5e62c8a6e83a6eb), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`9b1b20a`](https://github.com/pyreon/pyreon/commit/9b1b20ad8b5deb842079927bba39068749757cc6), [`5f9c82c`](https://github.com/pyreon/pyreon/commit/5f9c82c34ac43870d1f768050174ca46139a898a), [`8abff03`](https://github.com/pyreon/pyreon/commit/8abff031996482ce254217d84370b2ec5e0d89a2), [`4897ca4`](https://github.com/pyreon/pyreon/commit/4897ca45cc053c4b5ff55ccc2e836e013a8dd73b), [`1eb2ba7`](https://github.com/pyreon/pyreon/commit/1eb2ba75c51f3e7ba0adf42168a80c824d8034f2), [`d4972ec`](https://github.com/pyreon/pyreon/commit/d4972ec33ccd5ac0601099b7539781326ab8dd0e), [`f0aa2b7`](https://github.com/pyreon/pyreon/commit/f0aa2b74a8f81903f89cbe7129a513fcdd09bf96), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`47dfb62`](https://github.com/pyreon/pyreon/commit/47dfb62f7ea49b523dfff216710e0ce6e1f5ec73), [`b7b499e`](https://github.com/pyreon/pyreon/commit/b7b499e61d65cdaedeea977a2a1d5daf278353ae), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`67c4a95`](https://github.com/pyreon/pyreon/commit/67c4a950d2a4118723d65d3e317975a4f8dc9410), [`a2e00f6`](https://github.com/pyreon/pyreon/commit/a2e00f6800cb30a2885fad10912d9f2acfb5aea1), [`890f785`](https://github.com/pyreon/pyreon/commit/890f785acfeaed76836d925a2ff61e5169b97789), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`c41314d`](https://github.com/pyreon/pyreon/commit/c41314da54f7217a4a63cd0d6ec07583fd431001), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`8aeffe0`](https://github.com/pyreon/pyreon/commit/8aeffe09bf62ea08af1278c45ecdaf26d1a04cb6), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`1275e17`](https://github.com/pyreon/pyreon/commit/1275e1726fed67b467377db956fda44827161589), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`faf933f`](https://github.com/pyreon/pyreon/commit/faf933fe763b73ab86e4c0f521ec35992bf3865a), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`ae94355`](https://github.com/pyreon/pyreon/commit/ae94355b40dc371a558c7d923eee646c20148a62), [`345493a`](https://github.com/pyreon/pyreon/commit/345493ab036b4d96e32019706853e9c72fbc65fd), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732), [`39db4ce`](https://github.com/pyreon/pyreon/commit/39db4ce30422821ac781e72d7cc27f43ac523e17), [`84e7444`](https://github.com/pyreon/pyreon/commit/84e7444cbde8b3f0259a1bdc91674d893d19d26c), [`ed6518a`](https://github.com/pyreon/pyreon/commit/ed6518a68ec678e546713abf4e2551a3297a794f), [`dfdb7f4`](https://github.com/pyreon/pyreon/commit/dfdb7f4952d6f61dfe22fadab1e7bc31175d619f), [`8b49de2`](https://github.com/pyreon/pyreon/commit/8b49de2f440c9e4be30402a499b91e53bf7705f1), [`9b1f957`](https://github.com/pyreon/pyreon/commit/9b1f9570a0f6cefb5844db9db53b1a2da4935f05), [`0f89399`](https://github.com/pyreon/pyreon/commit/0f89399bace3aced249b79a5d1bd8bfde76b19db), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`33388e8`](https://github.com/pyreon/pyreon/commit/33388e8ded998f953e864ed863e0bff42de2ac8f), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013), [`4be7791`](https://github.com/pyreon/pyreon/commit/4be7791afaf86864ce03a4548c30b295292e7833), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`2e12add`](https://github.com/pyreon/pyreon/commit/2e12addb54586212dce479699d7ea70f084d1a7e), [`290a386`](https://github.com/pyreon/pyreon/commit/290a38675f6363ac6f8f8d24cab47a70ca081af9), [`ddd9586`](https://github.com/pyreon/pyreon/commit/ddd95868e9a865face6c204559df037c2eadcf41), [`1373888`](https://github.com/pyreon/pyreon/commit/13738883a6c9f98398f2d31cd631adf41a5e9f5f), [`71c4409`](https://github.com/pyreon/pyreon/commit/71c440942f4befc60b3abd74c503cc6c4b5d80eb), [`7c69228`](https://github.com/pyreon/pyreon/commit/7c6922838c8c05695b320c62d5758e3379840560), [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c), [`45a04fb`](https://github.com/pyreon/pyreon/commit/45a04fb6e95af5b6d0dad9d3e76d5d756a218f02), [`2eb6540`](https://github.com/pyreon/pyreon/commit/2eb6540c024529b2b26bd1bd9d97aeda64a48323), [`5fc3b9f`](https://github.com/pyreon/pyreon/commit/5fc3b9fda70b8d96a412b08f7e58e6e0df35e8fe), [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066), [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`c9f3c6c`](https://github.com/pyreon/pyreon/commit/c9f3c6c832167f72aafe54daa2ba6b6c58f9d666), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`07f0ac8`](https://github.com/pyreon/pyreon/commit/07f0ac84535bec7386db08d4ffedf83e4de5e6a0), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`1025315`](https://github.com/pyreon/pyreon/commit/1025315701d7eb0a2bea2958252c3a0efda34b29), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`e87159b`](https://github.com/pyreon/pyreon/commit/e87159b0724e41d7bf41856f7bf877e49bab1379), [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29), [`8637009`](https://github.com/pyreon/pyreon/commit/863700940660cacfe517bdb57db2e0dc3ce69da3), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`830f791`](https://github.com/pyreon/pyreon/commit/830f79141e93ced68bdd67b9a015a15a8a35742d), [`41df05a`](https://github.com/pyreon/pyreon/commit/41df05a6eba6a474ef8f57cdfb973c2402c3c2ee), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`02cae6a`](https://github.com/pyreon/pyreon/commit/02cae6a420ef0d35f4300e907734415010493b9b), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`e0e0dc0`](https://github.com/pyreon/pyreon/commit/e0e0dc066470e92066652ccbd739ae0d6e518c58), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`1e6c0f2`](https://github.com/pyreon/pyreon/commit/1e6c0f26e906bb3628f37a663456d572985ea61d), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`a92fd69`](https://github.com/pyreon/pyreon/commit/a92fd69a81dde9b99ca8585e213454fbf399b7f5), [`bc71a6d`](https://github.com/pyreon/pyreon/commit/bc71a6d5f137377ef52c16e6b40a8dce840145bd), [`fc7d62d`](https://github.com/pyreon/pyreon/commit/fc7d62dd3928a60f0b788e98ffaf0180a8b3c83e), [`f904416`](https://github.com/pyreon/pyreon/commit/f9044167f2716c658cc8b68fa2c1bde763ce328e), [`b047088`](https://github.com/pyreon/pyreon/commit/b047088bb852d53f740802a3dd388890b03cc7f9), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`9dafed7`](https://github.com/pyreon/pyreon/commit/9dafed7a5238c057c44c00dcff3b56044f16dfa8), [`8136f63`](https://github.com/pyreon/pyreon/commit/8136f6352030f2fa3bda23bd700f26911e17612b), [`e5653df`](https://github.com/pyreon/pyreon/commit/e5653df5c02cb5fd0c4dbdb1aa3cd7085060c3df), [`8ab41a7`](https://github.com/pyreon/pyreon/commit/8ab41a79dda725f7ab4b68b3bd65e91893e4864a), [`ac6a9d3`](https://github.com/pyreon/pyreon/commit/ac6a9d3c2c4bbb90431a9df38013c56302829c4b), [`4c58123`](https://github.com/pyreon/pyreon/commit/4c5812331ca11b62084b437f4369e568a824ebed), [`d02f8f8`](https://github.com/pyreon/pyreon/commit/d02f8f8bcbf99eabc9f2e49334dcf3352322f2fd), [`05ad36a`](https://github.com/pyreon/pyreon/commit/05ad36acb9e3dfe6b4f9ee8b012fc9919f8cd219), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5a52b2b`](https://github.com/pyreon/pyreon/commit/5a52b2be1759fbb4fc5f2fb368217adf5ac6070a), [`073a94f`](https://github.com/pyreon/pyreon/commit/073a94f64f84da0d391a47d4fb3b769368455c0b), [`adb5897`](https://github.com/pyreon/pyreon/commit/adb58970bc878291bfd892927ee15cb8a4ca87a9), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`57f0480`](https://github.com/pyreon/pyreon/commit/57f04800c4fc7bb5f2e4098e6b3399a0860ab6eb), [`e690309`](https://github.com/pyreon/pyreon/commit/e690309cc58c842fc8cb07869519b4288c667eb5), [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd), [`b3af6f5`](https://github.com/pyreon/pyreon/commit/b3af6f5ade4cbc9ce756c173d349acb640f09264), [`76c0feb`](https://github.com/pyreon/pyreon/commit/76c0febfda0b05a73e0be307c344819435a8479d), [`58c0fc4`](https://github.com/pyreon/pyreon/commit/58c0fc46789226dd23e1556908ccb8af52bae41e), [`920f97b`](https://github.com/pyreon/pyreon/commit/920f97b0b746bafabbc263a8d89e6283e2df75ef), [`2b11ae1`](https://github.com/pyreon/pyreon/commit/2b11ae1977597aa08aa8f8f7668a642c50eed301), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`e506bcf`](https://github.com/pyreon/pyreon/commit/e506bcf796a930094e5f5665b72e7efa4967a62c), [`111ac7e`](https://github.com/pyreon/pyreon/commit/111ac7e262c6deda789f4060db9d6ebf35e00fbb), [`47dfb62`](https://github.com/pyreon/pyreon/commit/47dfb62f7ea49b523dfff216710e0ce6e1f5ec73), [`83b1853`](https://github.com/pyreon/pyreon/commit/83b1853933fc7ccee212d423bbaf333994e4ebbc), [`ac7699c`](https://github.com/pyreon/pyreon/commit/ac7699c24961e506b18e0a2cd7909131297c0c15), [`e87a031`](https://github.com/pyreon/pyreon/commit/e87a0315417c0037a57b2e86fe6840d7f72854b1), [`195a9dc`](https://github.com/pyreon/pyreon/commit/195a9dc6417f964eb3858772da449a3bc1f1d02a), [`29f1002`](https://github.com/pyreon/pyreon/commit/29f10026097e30e261dcc49ad25ea3928ab7e026), [`968781e`](https://github.com/pyreon/pyreon/commit/968781ea3156803fe79aef5ae11146fce1278986), [`5c175d4`](https://github.com/pyreon/pyreon/commit/5c175d42ddd614a6fd58c1832c36ea4f98898f5a), [`e02b804`](https://github.com/pyreon/pyreon/commit/e02b8045aa4a3e0ffe92335ffb9fe82a337955da), [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74), [`080752b`](https://github.com/pyreon/pyreon/commit/080752b16be8a67bd0ed51eb25bbe8b3dd134f80), [`0cc9209`](https://github.com/pyreon/pyreon/commit/0cc9209a35e4ab9e73e849dd092ed654c2a56ed4), [`c8a45f5`](https://github.com/pyreon/pyreon/commit/c8a45f50138420d851407b34ce97d7c357f3cbcc), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`22326af`](https://github.com/pyreon/pyreon/commit/22326af238aada536b3c9872bc3562bd67900807), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`d259c0c`](https://github.com/pyreon/pyreon/commit/d259c0c105427010a8c69b539b15f99b8342792c), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`0653ff0`](https://github.com/pyreon/pyreon/commit/0653ff0c23ae1303cb0854598d1137a424104b86), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`b735e04`](https://github.com/pyreon/pyreon/commit/b735e040674de13d31aa30913ff5a3896c2f8b90), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`2cf6f2a`](https://github.com/pyreon/pyreon/commit/2cf6f2a15fe3d07ba78669b79f3a5385a60b6088)]:
  - @pyreon/charts@0.52.0
  - @pyreon/feature@0.52.0
  - @pyreon/flow@0.52.0
  - @pyreon/form@0.52.0
  - @pyreon/connector-document@0.52.0
  - @pyreon/ui-core@0.52.0
  - @pyreon/kinetic-presets@0.52.0
  - @pyreon/unistyle@0.52.0
  - @pyreon/storage@0.52.0
  - @pyreon/hooks@0.52.0
  - @pyreon/validation@0.52.0
  - @pyreon/code@0.52.0
  - @pyreon/state-tree@0.52.0
  - @pyreon/styler@0.52.0
  - @pyreon/store@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/dnd@0.52.0
  - @pyreon/query@0.52.0
  - @pyreon/table@0.52.0
  - @pyreon/hotkeys@0.52.0
  - @pyreon/i18n@0.52.0
  - @pyreon/machine@0.52.0
  - @pyreon/url-state@0.52.0
  - @pyreon/virtual@0.52.0
  - @pyreon/kinetic@0.52.0
  - @pyreon/document@0.52.0
  - @pyreon/permissions@0.52.0
  - @pyreon/toast@0.52.0
  - @pyreon/rocketstyle@0.52.0
  - @pyreon/attrs@0.52.0
  - @pyreon/elements@0.52.0
  - @pyreon/coolgrid@0.52.0
  - @pyreon/rx@0.52.0
  - @pyreon/document-primitives@0.52.0

## 0.51.0

### Minor Changes

- Migrate to TanStack Table v9. (175a232)

  **`useTable` now returns the `Table` instance directly** instead of `Computed<Table>` — there is no `table()` call. v9 exposes a pluggable reactivity seam (`coreReactivityFeature`) and the adapter backs its atoms with Pyreon signals, so reading the table inside any reactive scope subscribes natively. The v8 version counter, the whole-`TableState` structural diff, and the `onStateChange` interception all existed only because v8 had no such seam; they are gone.

  **Features must now be registered explicitly.** v9 exposes an API only when its feature is present, and row models are feature slots rather than options: `getCoreRowModel()` is automatic (delete it), and the rest become `tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), … })`. Define the set once at module scope — it is a compile-time type parameter. Note `row.getVisibleCells()` requires `columnVisibilityFeature`.

  **Core types take a leading `TFeatures` generic** (`ColumnDef<typeof features, User>`), `table.getState()` → `table.store.state`, top-level `onStateChange` → per-slice `on<Slice>Change` (supplying one puts that slice in controlled mode), column pinning is logical (`start`/`end`, not `left`/`right`), `sortingFn` → `sortFn`, and `getIsSomeRowsSelected()` now means "at least one" including all-selected.

  **The runtime re-export surface is now an explicit curated list rather than `export *`.** Under the wildcard, table-core's public surface was literally ours — an upstream major retired 40 of 51 runtime exports and leaked internals (`noop`, `getMemoOptions`, `_getVisibleLeafColumns`). The curated list covers the full author surface (all 16 features, every row model and built-in fn) while keeping adapter-construction plumbing out; types are still re-exported wholesale. A future upstream major is now our migration rather than yours.

  `@pyreon/feature`'s `useTable` gains a fix along the way: `pageSize` was typed-but-unimplemented under v8 — it was read only as a boolean and its value discarded, so `pageSize: 25` silently paged by 10. It now sets the initial page size, and an unpaginated table is unpaginated (rather than truncated to v9's default of 10).

  Fine-grained per-cell updates are preserved and verified: a single-cell edit still re-runs only the changed row's cells (6 cell units, 1 DOM write at both N=100 and N=1000 — matching hand-memoized react-table with no memo boilerplate). See the migration section in the table docs for a before/after.

  `flexRender` and `flexRenderCell` now return a resolved-child type instead of `unknown`/`VNodeChild`. `VNodeChild` includes the accessor arm, so returning it made Pyreon's own documented `<td>{() => flexRenderCell(…)}</td>` pattern a nested accessor that the type system rejected; both functions always return already-resolved content, and the narrower type says so. `{flexRender(…)}` now typechecks directly in JSX.

### Patch Changes

- `@pyreon/hooks`: add the missing SSR-guard coverage annotations to the native (3017511)
  hooks (`useAppState`, `useBiometrics`, `useDatabase`, `useFilePicker`,
  `useGeolocation`, `useImagePicker`). Comment-only — no runtime change. The arms
  they mark are unreachable from a node+happy-dom run, so they were counted
  against a threshold they could never satisfy in that environment; marking them
  is what lets the package hold a real 99% bar instead of quietly sitting under
  it. Ships alongside genuine new tests for the same hooks: the `useAppState`
  listener cleanup (leak class D), `useDatabase`'s persistence-degradation
  contracts, `useBiometrics`, and `useMap.setCamera`.

  `@pyreon/meta`: run its tests on vitest instead of `bun test`. All 149 tests
  already passed under vitest and the package already had a `vitest.config.ts` —
  only the `test` script was never switched, which meant it emitted Bun's coverage
  format and the coverage gate could not read it at all.

- Updated dependencies:
  - @pyreon/kinetic@0.51.0
  - @pyreon/ui-core@0.51.0
  - @pyreon/rocketstyle@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/charts@0.51.0
  - @pyreon/code@0.51.0
  - @pyreon/hooks@0.51.0
  - @pyreon/elements@0.51.0
  - @pyreon/feature@0.51.0
  - @pyreon/flow@0.51.0
  - @pyreon/document@0.51.0
  - @pyreon/dnd@0.51.0
  - @pyreon/form@0.51.0
  - @pyreon/hotkeys@0.51.0
  - @pyreon/i18n@0.51.0
  - @pyreon/machine@0.51.0
  - @pyreon/permissions@0.51.0
  - @pyreon/query@0.51.0
  - @pyreon/rx@0.51.0
  - @pyreon/state-tree@0.51.0
  - @pyreon/storage@0.51.0
  - @pyreon/store@0.51.0
  - @pyreon/table@0.51.0
  - @pyreon/toast@0.51.0
  - @pyreon/url-state@0.51.0
  - @pyreon/validation@0.51.0
  - @pyreon/virtual@0.51.0
  - @pyreon/attrs@0.51.0
  - @pyreon/connector-document@0.51.0
  - @pyreon/coolgrid@0.51.0
  - @pyreon/document-primitives@0.51.0
  - @pyreon/kinetic-presets@0.51.0
  - @pyreon/styler@0.51.0
  - @pyreon/unistyle@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`24df62e`](https://github.com/pyreon/pyreon/commit/24df62ee3e27d1cc624f627c1277fbed4866e91e), [`4d8b0ac`](https://github.com/pyreon/pyreon/commit/4d8b0ac11243c69bc96c0101f78ef4da27399f20), [`5dd6c80`](https://github.com/pyreon/pyreon/commit/5dd6c809127fe653009c867a8ccd2ca4ae5c6005), [`825fc0e`](https://github.com/pyreon/pyreon/commit/825fc0ea7876d96635a1b714d4f63f0c5e6e017d), [`f32ab89`](https://github.com/pyreon/pyreon/commit/f32ab893072f747ad83d0a29426c994f2afe56bb), [`149dc85`](https://github.com/pyreon/pyreon/commit/149dc859b3a914d14d1b08ba1344296d1024952c), [`83d1c0d`](https://github.com/pyreon/pyreon/commit/83d1c0d2a6b93285a441438c148a7d214a91c9d8), [`02fb84a`](https://github.com/pyreon/pyreon/commit/02fb84acdf67443bcad6d9f5958059d398be5442), [`8739b10`](https://github.com/pyreon/pyreon/commit/8739b10fe1574bfc60f228fd6cdf9dba1bc8e910), [`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7), [`4f9a2ed`](https://github.com/pyreon/pyreon/commit/4f9a2eda21b1955e5fe79f7129271e4ab2d6d0e7), [`16b5407`](https://github.com/pyreon/pyreon/commit/16b5407771e8961fe4ca535fd373e8a397258273), [`34c943f`](https://github.com/pyreon/pyreon/commit/34c943f68dba3bae423d6ca38fd6cb22527dd714), [`4260c26`](https://github.com/pyreon/pyreon/commit/4260c2641d2d9daadafdc58e0b3e09b802901f22), [`c41e4f3`](https://github.com/pyreon/pyreon/commit/c41e4f3cc4084a2b7abbf2af92e9df1ef05791b6), [`5bf6bfc`](https://github.com/pyreon/pyreon/commit/5bf6bfcc2ce0cc2749bc8fd5f8927d122aee6264), [`cbeef8a`](https://github.com/pyreon/pyreon/commit/cbeef8aaf81293e79ccea8d305b24d56836fe7c3), [`4de44b8`](https://github.com/pyreon/pyreon/commit/4de44b861e8fa787ab53c17a30754e163fc67c43), [`6bd48c6`](https://github.com/pyreon/pyreon/commit/6bd48c6913eb17f88bed2aa89e903fc77fb0990a), [`9ee0acf`](https://github.com/pyreon/pyreon/commit/9ee0acf4023a247071223fcc43913fc5d76bad11), [`34c943f`](https://github.com/pyreon/pyreon/commit/34c943f68dba3bae423d6ca38fd6cb22527dd714), [`34c943f`](https://github.com/pyreon/pyreon/commit/34c943f68dba3bae423d6ca38fd6cb22527dd714), [`b428e47`](https://github.com/pyreon/pyreon/commit/b428e47766cc3c8be381b85458782884a4e3d241)]:
  - @pyreon/hooks@0.50.0
  - @pyreon/ui-core@0.50.0
  - @pyreon/unistyle@0.50.0
  - @pyreon/charts@0.50.0
  - @pyreon/code@0.50.0
  - @pyreon/document-primitives@0.50.0
  - @pyreon/coolgrid@0.50.0
  - @pyreon/dnd@0.50.0
  - @pyreon/form@0.50.0
  - @pyreon/state-tree@0.50.0
  - @pyreon/i18n@0.50.0
  - @pyreon/document@0.50.0
  - @pyreon/elements@0.50.0
  - @pyreon/flow@0.50.0
  - @pyreon/hotkeys@0.50.0
  - @pyreon/rocketstyle@0.50.0
  - @pyreon/rx@0.50.0
  - @pyreon/styler@0.50.0
  - @pyreon/validation@0.50.0
  - @pyreon/attrs@0.50.0
  - @pyreon/connector-document@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/feature@0.50.0
  - @pyreon/machine@0.50.0
  - @pyreon/permissions@0.50.0
  - @pyreon/query@0.50.0
  - @pyreon/storage@0.50.0
  - @pyreon/store@0.50.0
  - @pyreon/table@0.50.0
  - @pyreon/toast@0.50.0
  - @pyreon/url-state@0.50.0
  - @pyreon/virtual@0.50.0
  - @pyreon/kinetic@0.50.0
  - @pyreon/kinetic-presets@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85)]:
  - @pyreon/hooks@0.49.0
  - @pyreon/charts@0.49.0
  - @pyreon/code@0.49.0
  - @pyreon/dnd@0.49.0
  - @pyreon/document@0.49.0
  - @pyreon/feature@0.49.0
  - @pyreon/flow@0.49.0
  - @pyreon/form@0.49.0
  - @pyreon/hotkeys@0.49.0
  - @pyreon/i18n@0.49.0
  - @pyreon/permissions@0.49.0
  - @pyreon/query@0.49.0
  - @pyreon/table@0.49.0
  - @pyreon/toast@0.49.0
  - @pyreon/validation@0.49.0
  - @pyreon/virtual@0.49.0
  - @pyreon/attrs@0.49.0
  - @pyreon/connector-document@0.49.0
  - @pyreon/coolgrid@0.49.0
  - @pyreon/document-primitives@0.49.0
  - @pyreon/elements@0.49.0
  - @pyreon/kinetic@0.49.0
  - @pyreon/rocketstyle@0.49.0
  - @pyreon/styler@0.49.0
  - @pyreon/ui-core@0.49.0
  - @pyreon/unistyle@0.49.0
  - @pyreon/reactivity@0.49.0
  - @pyreon/machine@0.49.0
  - @pyreon/rx@0.49.0
  - @pyreon/state-tree@0.49.0
  - @pyreon/storage@0.49.0
  - @pyreon/store@0.49.0
  - @pyreon/url-state@0.49.0
  - @pyreon/kinetic-presets@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`134e241`](https://github.com/pyreon/pyreon/commit/134e24118665ef44a7e4b7f030e02fbcde4f59fc), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`d30f818`](https://github.com/pyreon/pyreon/commit/d30f818d2c4df6e0621cad29eedff3197b9004cc), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/hooks@0.48.0
  - @pyreon/store@0.48.0
  - @pyreon/form@0.48.0
  - @pyreon/i18n@0.48.0
  - @pyreon/machine@0.48.0
  - @pyreon/query@0.48.0
  - @pyreon/permissions@0.48.0
  - @pyreon/toast@0.48.0
  - @pyreon/coolgrid@0.48.0
  - @pyreon/elements@0.48.0
  - @pyreon/rocketstyle@0.48.0
  - @pyreon/styler@0.48.0
  - @pyreon/ui-core@0.48.0
  - @pyreon/unistyle@0.48.0
  - @pyreon/charts@0.48.0
  - @pyreon/code@0.48.0
  - @pyreon/dnd@0.48.0
  - @pyreon/document@0.48.0
  - @pyreon/feature@0.48.0
  - @pyreon/flow@0.48.0
  - @pyreon/hotkeys@0.48.0
  - @pyreon/rx@0.48.0
  - @pyreon/state-tree@0.48.0
  - @pyreon/storage@0.48.0
  - @pyreon/table@0.48.0
  - @pyreon/url-state@0.48.0
  - @pyreon/validation@0.48.0
  - @pyreon/virtual@0.48.0
  - @pyreon/connector-document@0.48.0
  - @pyreon/document-primitives@0.48.0
  - @pyreon/kinetic@0.48.0
  - @pyreon/attrs@0.48.0
  - @pyreon/kinetic-presets@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`b6e51ae`](https://github.com/pyreon/pyreon/commit/b6e51aebee2a509867f5b9a987717cda814f845b), [`a5163c8`](https://github.com/pyreon/pyreon/commit/a5163c8f2cedd56fe37a4fce0b1f87fe7f4061ec), [`ea704c5`](https://github.com/pyreon/pyreon/commit/ea704c55e23818dc187b703f072ffa1d60e000d8), [`dfe2641`](https://github.com/pyreon/pyreon/commit/dfe2641aed4e595d580799b31b30e2392f3b8130), [`8820d2f`](https://github.com/pyreon/pyreon/commit/8820d2ffe144a60e4df3db9e15e6228ea714ac1e), [`0f6e3b3`](https://github.com/pyreon/pyreon/commit/0f6e3b3dba9758f0fc9eaf1a896a986d87d21d9a), [`17dbb42`](https://github.com/pyreon/pyreon/commit/17dbb42544f53a553bde5e8fcb57a7a99888cc28), [`bf658a0`](https://github.com/pyreon/pyreon/commit/bf658a0eb6495dc9bd7724997bdd6471043a6fe7), [`577f40f`](https://github.com/pyreon/pyreon/commit/577f40fc3282672818c8b31a4f595b1dbb295d19), [`13a4910`](https://github.com/pyreon/pyreon/commit/13a49102851145f10e0b49b04947d1218c7efe59)]:
  - @pyreon/attrs@0.47.0
  - @pyreon/code@0.47.0
  - @pyreon/hooks@0.47.0
  - @pyreon/kinetic@0.47.0
  - @pyreon/storage@0.47.0
  - @pyreon/table@0.47.0
  - @pyreon/virtual@0.47.0
  - @pyreon/store@0.47.0
  - @pyreon/toast@0.47.0
  - @pyreon/url-state@0.47.0
  - @pyreon/form@0.47.0
  - @pyreon/state-tree@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/charts@0.47.0
  - @pyreon/dnd@0.47.0
  - @pyreon/document@0.47.0
  - @pyreon/feature@0.47.0
  - @pyreon/flow@0.47.0
  - @pyreon/hotkeys@0.47.0
  - @pyreon/i18n@0.47.0
  - @pyreon/machine@0.47.0
  - @pyreon/permissions@0.47.0
  - @pyreon/query@0.47.0
  - @pyreon/rx@0.47.0
  - @pyreon/validation@0.47.0
  - @pyreon/connector-document@0.47.0
  - @pyreon/coolgrid@0.47.0
  - @pyreon/document-primitives@0.47.0
  - @pyreon/elements@0.47.0
  - @pyreon/kinetic-presets@0.47.0
  - @pyreon/rocketstyle@0.47.0
  - @pyreon/styler@0.47.0
  - @pyreon/ui-core@0.47.0
  - @pyreon/unistyle@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [[`43103c5`](https://github.com/pyreon/pyreon/commit/43103c50716ea3bc41d79281ac72947807301558), [`8ef7d39`](https://github.com/pyreon/pyreon/commit/8ef7d39cab4ada6736620a82529aef33041af780), [`3a23643`](https://github.com/pyreon/pyreon/commit/3a23643d28c9c7d603f535324b9cbbd0111d2c60), [`e667b43`](https://github.com/pyreon/pyreon/commit/e667b43196a4377e2677161d37ba09b8a70dc991), [`ffe82fa`](https://github.com/pyreon/pyreon/commit/ffe82fad66324137f28f8ec7ba41042c8a01ee60), [`e3bf73d`](https://github.com/pyreon/pyreon/commit/e3bf73dd28bae832b5b90c18b1ac3b847643eafb), [`7e81ff0`](https://github.com/pyreon/pyreon/commit/7e81ff0e5c7aad2589e7fa39547246717c2e3576), [`c60aafd`](https://github.com/pyreon/pyreon/commit/c60aafd122bd5d80ac443069f7c6fe3aa65c27b7), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`0b73239`](https://github.com/pyreon/pyreon/commit/0b73239fe3603b1e47454c4fb893f4519ef1ef6c), [`4a41603`](https://github.com/pyreon/pyreon/commit/4a41603158b79fb1303711aab4b2220e52d532b0), [`4483a64`](https://github.com/pyreon/pyreon/commit/4483a647f8cb7444b800ed1eb775bf3794291c3a), [`a2f4ce5`](https://github.com/pyreon/pyreon/commit/a2f4ce5f88d6c5fbfc4ce8ecfbd732a6d0fb6801), [`356a9d6`](https://github.com/pyreon/pyreon/commit/356a9d6f4cdcb3f0b3ad50994cd28e0ff6c35fbb), [`421ca82`](https://github.com/pyreon/pyreon/commit/421ca82e6d0ab950ff7c47bfc0870142c6308526), [`f813643`](https://github.com/pyreon/pyreon/commit/f81364338273f6664c1c236f76fd0424b50d3fe2), [`176983a`](https://github.com/pyreon/pyreon/commit/176983ae452c8d0789371ef6bda742e80ba8ba6a), [`3471a7f`](https://github.com/pyreon/pyreon/commit/3471a7fd609fc47c318aa06d206a6ed122f3c7fc), [`43c6912`](https://github.com/pyreon/pyreon/commit/43c69129e24f8ef8f9390428218b2619b1559486), [`3c1054a`](https://github.com/pyreon/pyreon/commit/3c1054aa98ac501980b69922edc7a0e76b1bfdc9), [`1241013`](https://github.com/pyreon/pyreon/commit/124101364479fefa0313c9cbe269fb0789a56994), [`b23cd38`](https://github.com/pyreon/pyreon/commit/b23cd38a2bdea6ff7965c6700902f1e595422fd7), [`3975f81`](https://github.com/pyreon/pyreon/commit/3975f81006e73829dbcda382eb4d91c4cd4ed829), [`17ebfa8`](https://github.com/pyreon/pyreon/commit/17ebfa86a542cab9f644b45145c562bb0abae739), [`d4679c0`](https://github.com/pyreon/pyreon/commit/d4679c0ef6cac6cdad7ab7ae7747033a4d3c4a3e), [`ff5ffae`](https://github.com/pyreon/pyreon/commit/ff5ffae2e94da2629b012e1ca72e73a842dd4897), [`7798a6a`](https://github.com/pyreon/pyreon/commit/7798a6a6a9e70f977483564b23eb1bf9a554b3fa), [`182bcd2`](https://github.com/pyreon/pyreon/commit/182bcd29a6fcbebbd8a7b171da0d7e03a74d01a2), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`2963c27`](https://github.com/pyreon/pyreon/commit/2963c270f8fa5f6b2d178b6d8fb6d2bd21d3df89), [`2609196`](https://github.com/pyreon/pyreon/commit/260919603f0f3cdd0c401cdc2c820e742e211db6), [`87ba16e`](https://github.com/pyreon/pyreon/commit/87ba16e3dc9cfa44ef03f8e2cb229a3b6fd11d47), [`661a748`](https://github.com/pyreon/pyreon/commit/661a7485a93abb9fc64592e25c5214b0a27d8597)]:
  - @pyreon/charts@0.46.0
  - @pyreon/connector-document@0.46.0
  - @pyreon/dnd@0.46.0
  - @pyreon/code@0.46.0
  - @pyreon/document-primitives@0.46.0
  - @pyreon/document@0.46.0
  - @pyreon/elements@0.46.0
  - @pyreon/hooks@0.46.0
  - @pyreon/validation@0.46.0
  - @pyreon/flow@0.46.0
  - @pyreon/hotkeys@0.46.0
  - @pyreon/i18n@0.46.0
  - @pyreon/machine@0.46.0
  - @pyreon/rocketstyle@0.46.0
  - @pyreon/state-tree@0.46.0
  - @pyreon/storage@0.46.0
  - @pyreon/styler@0.46.0
  - @pyreon/toast@0.46.0
  - @pyreon/feature@0.46.0
  - @pyreon/form@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/store@0.46.0
  - @pyreon/unistyle@0.46.0
  - @pyreon/query@0.46.0
  - @pyreon/table@0.46.0
  - @pyreon/virtual@0.46.0
  - @pyreon/kinetic@0.46.0
  - @pyreon/ui-core@0.46.0
  - @pyreon/permissions@0.46.0
  - @pyreon/attrs@0.46.0
  - @pyreon/coolgrid@0.46.0
  - @pyreon/rx@0.46.0
  - @pyreon/url-state@0.46.0
  - @pyreon/kinetic-presets@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`bb84599`](https://github.com/pyreon/pyreon/commit/bb84599e98f303cbe860c44e0b2bdebc2cf94d3e), [`514cd7b`](https://github.com/pyreon/pyreon/commit/514cd7bc8549b17c58bff507f648db1319dee330), [`e757b33`](https://github.com/pyreon/pyreon/commit/e757b33ea75a63d3b59751c22d0c290bdf8b71e0), [`7176c25`](https://github.com/pyreon/pyreon/commit/7176c25c5f40b92eeeafede866dff557e2277e4a), [`d9b8af4`](https://github.com/pyreon/pyreon/commit/d9b8af4450615f0f6ed0ac58abcd4dca2f36ab97), [`0151bc0`](https://github.com/pyreon/pyreon/commit/0151bc03d8ece558a89c1cf29c3797e03956d64f), [`f44e905`](https://github.com/pyreon/pyreon/commit/f44e905523a9c0367b30495a85c31cc71ae01d94), [`8bd4301`](https://github.com/pyreon/pyreon/commit/8bd4301f104e4cf9e02f64fdef75194dfc9b35ce), [`428587b`](https://github.com/pyreon/pyreon/commit/428587b0379b286542e0f043c36a3b4901c391d3), [`5f71146`](https://github.com/pyreon/pyreon/commit/5f711460bef5b6da84d19e0728e4297641a7b8e1), [`353eb05`](https://github.com/pyreon/pyreon/commit/353eb058ec9008d9de2fdc80559a0713f180a7d4), [`2178e73`](https://github.com/pyreon/pyreon/commit/2178e73e45fa030def9f1a0e47bed1e858de3b57), [`7d737ff`](https://github.com/pyreon/pyreon/commit/7d737ff41dd16112cd1c7746a8cc65cecccdaad0), [`82194c3`](https://github.com/pyreon/pyreon/commit/82194c38fc8110dcd5488bbbdeaac9ccbf5b7ac5)]:
  - @pyreon/code@0.45.0
  - @pyreon/elements@0.45.0
  - @pyreon/form@0.45.0
  - @pyreon/hooks@0.45.0
  - @pyreon/hotkeys@0.45.0
  - @pyreon/kinetic@0.45.0
  - @pyreon/query@0.45.0
  - @pyreon/rx@0.45.0
  - @pyreon/table@0.45.0
  - @pyreon/virtual@0.45.0
  - @pyreon/document-primitives@0.45.0
  - @pyreon/feature@0.45.0
  - @pyreon/validation@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/charts@0.45.0
  - @pyreon/dnd@0.45.0
  - @pyreon/document@0.45.0
  - @pyreon/flow@0.45.0
  - @pyreon/i18n@0.45.0
  - @pyreon/machine@0.45.0
  - @pyreon/permissions@0.45.0
  - @pyreon/state-tree@0.45.0
  - @pyreon/storage@0.45.0
  - @pyreon/store@0.45.0
  - @pyreon/toast@0.45.0
  - @pyreon/url-state@0.45.0
  - @pyreon/attrs@0.45.0
  - @pyreon/connector-document@0.45.0
  - @pyreon/coolgrid@0.45.0
  - @pyreon/kinetic-presets@0.45.0
  - @pyreon/rocketstyle@0.45.0
  - @pyreon/styler@0.45.0
  - @pyreon/ui-core@0.45.0
  - @pyreon/unistyle@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`38deec0`](https://github.com/pyreon/pyreon/commit/38deec0695ae616960966766e530e1b42d138ed1), [`8a5e24e`](https://github.com/pyreon/pyreon/commit/8a5e24e241abbd4202a02a13442a7c06289c825f), [`8527892`](https://github.com/pyreon/pyreon/commit/85278924ecba5059e3aadcca10fc63752dfa3f90), [`c79a5f4`](https://github.com/pyreon/pyreon/commit/c79a5f492836645e41db6467b97c61ae2694c903), [`7021725`](https://github.com/pyreon/pyreon/commit/702172586ab3ede234cddc19ee691f82b30c4770), [`0288b44`](https://github.com/pyreon/pyreon/commit/0288b44f9a46e9d99c8fdece0e79ab9192976ec1), [`757893e`](https://github.com/pyreon/pyreon/commit/757893e05129efb91feb3f06eac5465d4175e8e0), [`063e809`](https://github.com/pyreon/pyreon/commit/063e80999e7ec067fcd8b417d18e4c7c032da752), [`922d3c2`](https://github.com/pyreon/pyreon/commit/922d3c28200c547239b13139cc1ad00c752896d0), [`57f7b2d`](https://github.com/pyreon/pyreon/commit/57f7b2d1d9028f7a73c3717cd893b2028cc0330b), [`577fa83`](https://github.com/pyreon/pyreon/commit/577fa836fa48623e0179fd440d55ef2cd41aebdb), [`4ae3793`](https://github.com/pyreon/pyreon/commit/4ae3793ab53866be3d057260f3cbe9a213bf7a3b), [`da1f628`](https://github.com/pyreon/pyreon/commit/da1f6282c42e42018aa15c92337df1badc185143), [`d0bd1d8`](https://github.com/pyreon/pyreon/commit/d0bd1d8a771fd8442e242f4e089440e606f88d6f), [`5ff4f21`](https://github.com/pyreon/pyreon/commit/5ff4f21ed13c2c194316fad4be9164fe4a06daf6), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`719e916`](https://github.com/pyreon/pyreon/commit/719e9166619c5208f4c2af609cc6f4383b960b02), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/validation@0.44.0
  - @pyreon/elements@0.44.0
  - @pyreon/unistyle@0.44.0
  - @pyreon/styler@0.44.0
  - @pyreon/form@0.44.0
  - @pyreon/hooks@0.44.0
  - @pyreon/url-state@0.44.0
  - @pyreon/rocketstyle@0.44.0
  - @pyreon/storage@0.44.0
  - @pyreon/store@0.44.0
  - @pyreon/toast@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/charts@0.44.0
  - @pyreon/code@0.44.0
  - @pyreon/feature@0.44.0
  - @pyreon/flow@0.44.0
  - @pyreon/i18n@0.44.0
  - @pyreon/query@0.44.0
  - @pyreon/table@0.44.0
  - @pyreon/virtual@0.44.0
  - @pyreon/document-primitives@0.44.0
  - @pyreon/kinetic@0.44.0
  - @pyreon/coolgrid@0.44.0
  - @pyreon/ui-core@0.44.0
  - @pyreon/state-tree@0.44.0
  - @pyreon/dnd@0.44.0
  - @pyreon/document@0.44.0
  - @pyreon/hotkeys@0.44.0
  - @pyreon/machine@0.44.0
  - @pyreon/permissions@0.44.0
  - @pyreon/rx@0.44.0
  - @pyreon/attrs@0.44.0
  - @pyreon/connector-document@0.44.0
  - @pyreon/kinetic-presets@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies [[`7ba98f1`](https://github.com/pyreon/pyreon/commit/7ba98f1dda749e0844957070875ee01113cc6b9d)]:
  - @pyreon/elements@0.43.1
  - @pyreon/charts@0.43.1
  - @pyreon/code@0.43.1
  - @pyreon/dnd@0.43.1
  - @pyreon/document@0.43.1
  - @pyreon/feature@0.43.1
  - @pyreon/flow@0.43.1
  - @pyreon/form@0.43.1
  - @pyreon/hooks@0.43.1
  - @pyreon/hotkeys@0.43.1
  - @pyreon/i18n@0.43.1
  - @pyreon/machine@0.43.1
  - @pyreon/permissions@0.43.1
  - @pyreon/query@0.43.1
  - @pyreon/rx@0.43.1
  - @pyreon/state-tree@0.43.1
  - @pyreon/storage@0.43.1
  - @pyreon/store@0.43.1
  - @pyreon/table@0.43.1
  - @pyreon/toast@0.43.1
  - @pyreon/url-state@0.43.1
  - @pyreon/validation@0.43.1
  - @pyreon/virtual@0.43.1
  - @pyreon/attrs@0.43.1
  - @pyreon/connector-document@0.43.1
  - @pyreon/coolgrid@0.43.1
  - @pyreon/document-primitives@0.43.1
  - @pyreon/kinetic-presets@0.43.1
  - @pyreon/kinetic@0.43.1
  - @pyreon/rocketstyle@0.43.1
  - @pyreon/styler@0.43.1
  - @pyreon/ui-core@0.43.1
  - @pyreon/unistyle@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.43.0
  - @pyreon/charts@0.43.0
  - @pyreon/code@0.43.0
  - @pyreon/dnd@0.43.0
  - @pyreon/document@0.43.0
  - @pyreon/feature@0.43.0
  - @pyreon/flow@0.43.0
  - @pyreon/form@0.43.0
  - @pyreon/hooks@0.43.0
  - @pyreon/hotkeys@0.43.0
  - @pyreon/i18n@0.43.0
  - @pyreon/machine@0.43.0
  - @pyreon/permissions@0.43.0
  - @pyreon/query@0.43.0
  - @pyreon/rx@0.43.0
  - @pyreon/state-tree@0.43.0
  - @pyreon/storage@0.43.0
  - @pyreon/store@0.43.0
  - @pyreon/table@0.43.0
  - @pyreon/toast@0.43.0
  - @pyreon/url-state@0.43.0
  - @pyreon/validation@0.43.0
  - @pyreon/virtual@0.43.0
  - @pyreon/attrs@0.43.0
  - @pyreon/connector-document@0.43.0
  - @pyreon/coolgrid@0.43.0
  - @pyreon/document-primitives@0.43.0
  - @pyreon/elements@0.43.0
  - @pyreon/kinetic-presets@0.43.0
  - @pyreon/kinetic@0.43.0
  - @pyreon/rocketstyle@0.43.0
  - @pyreon/styler@0.43.0
  - @pyreon/ui-core@0.43.0
  - @pyreon/unistyle@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`6c03a11`](https://github.com/pyreon/pyreon/commit/6c03a118d2c2ee35e1ac76b9962e11f98f52077d), [`b1479a5`](https://github.com/pyreon/pyreon/commit/b1479a57a83d860fc1c738d2fcfb6850c9304c88), [`6376915`](https://github.com/pyreon/pyreon/commit/63769159fb169209278845b0e6e607879faf54ba), [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e), [`fda03d2`](https://github.com/pyreon/pyreon/commit/fda03d2c023d5aebbcb5abc1ae5908b051e418df), [`538c92a`](https://github.com/pyreon/pyreon/commit/538c92a651bcf55f2b97dbdeab45c4099fd8c2dc), [`0a76111`](https://github.com/pyreon/pyreon/commit/0a76111189ea80ed676f898f0c8c1b08b320ca23), [`f2a5a26`](https://github.com/pyreon/pyreon/commit/f2a5a262b5b497e735c825678c2b7a86d55ec87a), [`1a29fc3`](https://github.com/pyreon/pyreon/commit/1a29fc3d761b4facfe5e77d1503ffc3fd4f036e3), [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e)]:
  - @pyreon/form@0.42.0
  - @pyreon/store@0.42.0
  - @pyreon/validation@0.42.0
  - @pyreon/state-tree@0.42.0
  - @pyreon/feature@0.42.0
  - @pyreon/charts@0.42.0
  - @pyreon/code@0.42.0
  - @pyreon/flow@0.42.0
  - @pyreon/i18n@0.42.0
  - @pyreon/query@0.42.0
  - @pyreon/table@0.42.0
  - @pyreon/toast@0.42.0
  - @pyreon/virtual@0.42.0
  - @pyreon/document-primitives@0.42.0
  - @pyreon/elements@0.42.0
  - @pyreon/kinetic@0.42.0
  - @pyreon/reactivity@0.42.0
  - @pyreon/dnd@0.42.0
  - @pyreon/document@0.42.0
  - @pyreon/hooks@0.42.0
  - @pyreon/hotkeys@0.42.0
  - @pyreon/machine@0.42.0
  - @pyreon/permissions@0.42.0
  - @pyreon/rx@0.42.0
  - @pyreon/storage@0.42.0
  - @pyreon/url-state@0.42.0
  - @pyreon/attrs@0.42.0
  - @pyreon/connector-document@0.42.0
  - @pyreon/coolgrid@0.42.0
  - @pyreon/kinetic-presets@0.42.0
  - @pyreon/rocketstyle@0.42.0
  - @pyreon/styler@0.42.0
  - @pyreon/ui-core@0.42.0
  - @pyreon/unistyle@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies [[`3ebf924`](https://github.com/pyreon/pyreon/commit/3ebf924cff00ed5bfeb0a099f66f578409fe4c18)]:
  - @pyreon/styler@0.41.2
  - @pyreon/form@0.41.2
  - @pyreon/charts@0.41.2
  - @pyreon/code@0.41.2
  - @pyreon/dnd@0.41.2
  - @pyreon/document@0.41.2
  - @pyreon/feature@0.41.2
  - @pyreon/flow@0.41.2
  - @pyreon/hooks@0.41.2
  - @pyreon/hotkeys@0.41.2
  - @pyreon/i18n@0.41.2
  - @pyreon/machine@0.41.2
  - @pyreon/permissions@0.41.2
  - @pyreon/query@0.41.2
  - @pyreon/rx@0.41.2
  - @pyreon/state-tree@0.41.2
  - @pyreon/storage@0.41.2
  - @pyreon/store@0.41.2
  - @pyreon/table@0.41.2
  - @pyreon/toast@0.41.2
  - @pyreon/url-state@0.41.2
  - @pyreon/validation@0.41.2
  - @pyreon/virtual@0.41.2
  - @pyreon/attrs@0.41.2
  - @pyreon/connector-document@0.41.2
  - @pyreon/coolgrid@0.41.2
  - @pyreon/document-primitives@0.41.2
  - @pyreon/elements@0.41.2
  - @pyreon/kinetic-presets@0.41.2
  - @pyreon/kinetic@0.41.2
  - @pyreon/rocketstyle@0.41.2
  - @pyreon/ui-core@0.41.2
  - @pyreon/unistyle@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies [[`12ce8e7`](https://github.com/pyreon/pyreon/commit/12ce8e72ffeff8b692db698301431674f7f87c40)]:
  - @pyreon/styler@0.41.1
  - @pyreon/form@0.41.1
  - @pyreon/charts@0.41.1
  - @pyreon/code@0.41.1
  - @pyreon/dnd@0.41.1
  - @pyreon/document@0.41.1
  - @pyreon/feature@0.41.1
  - @pyreon/flow@0.41.1
  - @pyreon/hooks@0.41.1
  - @pyreon/hotkeys@0.41.1
  - @pyreon/i18n@0.41.1
  - @pyreon/machine@0.41.1
  - @pyreon/permissions@0.41.1
  - @pyreon/query@0.41.1
  - @pyreon/rx@0.41.1
  - @pyreon/state-tree@0.41.1
  - @pyreon/storage@0.41.1
  - @pyreon/store@0.41.1
  - @pyreon/table@0.41.1
  - @pyreon/toast@0.41.1
  - @pyreon/url-state@0.41.1
  - @pyreon/validation@0.41.1
  - @pyreon/virtual@0.41.1
  - @pyreon/attrs@0.41.1
  - @pyreon/connector-document@0.41.1
  - @pyreon/coolgrid@0.41.1
  - @pyreon/document-primitives@0.41.1
  - @pyreon/elements@0.41.1
  - @pyreon/kinetic-presets@0.41.1
  - @pyreon/kinetic@0.41.1
  - @pyreon/rocketstyle@0.41.1
  - @pyreon/ui-core@0.41.1
  - @pyreon/unistyle@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.41.0
  - @pyreon/charts@0.41.0
  - @pyreon/code@0.41.0
  - @pyreon/dnd@0.41.0
  - @pyreon/document@0.41.0
  - @pyreon/feature@0.41.0
  - @pyreon/flow@0.41.0
  - @pyreon/form@0.41.0
  - @pyreon/hooks@0.41.0
  - @pyreon/hotkeys@0.41.0
  - @pyreon/i18n@0.41.0
  - @pyreon/machine@0.41.0
  - @pyreon/permissions@0.41.0
  - @pyreon/query@0.41.0
  - @pyreon/rx@0.41.0
  - @pyreon/state-tree@0.41.0
  - @pyreon/storage@0.41.0
  - @pyreon/store@0.41.0
  - @pyreon/table@0.41.0
  - @pyreon/toast@0.41.0
  - @pyreon/url-state@0.41.0
  - @pyreon/validation@0.41.0
  - @pyreon/virtual@0.41.0
  - @pyreon/attrs@0.41.0
  - @pyreon/connector-document@0.41.0
  - @pyreon/coolgrid@0.41.0
  - @pyreon/document-primitives@0.41.0
  - @pyreon/elements@0.41.0
  - @pyreon/kinetic-presets@0.41.0
  - @pyreon/kinetic@0.41.0
  - @pyreon/rocketstyle@0.41.0
  - @pyreon/styler@0.41.0
  - @pyreon/ui-core@0.41.0
  - @pyreon/unistyle@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/flow@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/charts@0.40.0
  - @pyreon/code@0.40.0
  - @pyreon/feature@0.40.0
  - @pyreon/form@0.40.0
  - @pyreon/i18n@0.40.0
  - @pyreon/query@0.40.0
  - @pyreon/table@0.40.0
  - @pyreon/toast@0.40.0
  - @pyreon/validation@0.40.0
  - @pyreon/virtual@0.40.0
  - @pyreon/document-primitives@0.40.0
  - @pyreon/elements@0.40.0
  - @pyreon/kinetic@0.40.0
  - @pyreon/dnd@0.40.0
  - @pyreon/document@0.40.0
  - @pyreon/hooks@0.40.0
  - @pyreon/hotkeys@0.40.0
  - @pyreon/machine@0.40.0
  - @pyreon/permissions@0.40.0
  - @pyreon/rx@0.40.0
  - @pyreon/state-tree@0.40.0
  - @pyreon/storage@0.40.0
  - @pyreon/store@0.40.0
  - @pyreon/url-state@0.40.0
  - @pyreon/connector-document@0.40.0
  - @pyreon/coolgrid@0.40.0
  - @pyreon/rocketstyle@0.40.0
  - @pyreon/styler@0.40.0
  - @pyreon/ui-core@0.40.0
  - @pyreon/unistyle@0.40.0
  - @pyreon/attrs@0.40.0
  - @pyreon/kinetic-presets@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`45791ad`](https://github.com/pyreon/pyreon/commit/45791ad573960d6d6741fbdc3621b24210b3fbd1), [`a401811`](https://github.com/pyreon/pyreon/commit/a40181170cad2c71efa66244aa9306b4b3f8527f), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`2e9cd0e`](https://github.com/pyreon/pyreon/commit/2e9cd0ecf98d61b8fa0ce6cd1aa0fec73bc844a6)]:
  - @pyreon/dnd@0.39.0
  - @pyreon/query@0.39.0
  - @pyreon/virtual@0.39.0
  - @pyreon/attrs@0.39.0
  - @pyreon/rocketstyle@0.39.0
  - @pyreon/coolgrid@0.39.0
  - @pyreon/kinetic@0.39.0
  - @pyreon/kinetic-presets@0.39.0
  - @pyreon/connector-document@0.39.0
  - @pyreon/elements@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/unistyle@0.39.0
  - @pyreon/charts@0.39.0
  - @pyreon/code@0.39.0
  - @pyreon/feature@0.39.0
  - @pyreon/flow@0.39.0
  - @pyreon/form@0.39.0
  - @pyreon/i18n@0.39.0
  - @pyreon/table@0.39.0
  - @pyreon/toast@0.39.0
  - @pyreon/validation@0.39.0
  - @pyreon/document-primitives@0.39.0
  - @pyreon/document@0.39.0
  - @pyreon/hooks@0.39.0
  - @pyreon/hotkeys@0.39.0
  - @pyreon/machine@0.39.0
  - @pyreon/permissions@0.39.0
  - @pyreon/rx@0.39.0
  - @pyreon/state-tree@0.39.0
  - @pyreon/storage@0.39.0
  - @pyreon/store@0.39.0
  - @pyreon/url-state@0.39.0
  - @pyreon/styler@0.39.0
  - @pyreon/ui-core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`217157b`](https://github.com/pyreon/pyreon/commit/217157bbee6806b0f1309e5f36ef76abef422dd6), [`4f21060`](https://github.com/pyreon/pyreon/commit/4f2106031cb5011d72942664a7a740795e7e28ec), [`4f6135a`](https://github.com/pyreon/pyreon/commit/4f6135afac703ca77386819980769301cd10e2a9), [`240710c`](https://github.com/pyreon/pyreon/commit/240710c27a2006c7bb81543091070ff7be1bd09a), [`5a39b0a`](https://github.com/pyreon/pyreon/commit/5a39b0ac0042dfa2ff8d120aa3679dbe98742014), [`58b4bcb`](https://github.com/pyreon/pyreon/commit/58b4bcbcd2c9c1245bdf4bc733672ae95c40b2b2), [`fc6057e`](https://github.com/pyreon/pyreon/commit/fc6057e2a7c26a76b2ccc56f0732783be5835e1d), [`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668), [`1a83575`](https://github.com/pyreon/pyreon/commit/1a83575cc36a76a6810cf9cd656e3b3fc6efa0cf), [`e08cf4b`](https://github.com/pyreon/pyreon/commit/e08cf4b9650f6e6c172b690eff2b192acc0ecb9a), [`979e434`](https://github.com/pyreon/pyreon/commit/979e4342776021eac5bfaed1c9e5ac0c4787dacc), [`abe3b61`](https://github.com/pyreon/pyreon/commit/abe3b61ac80bb91880752ae42351882f81cc61c2), [`47d7be4`](https://github.com/pyreon/pyreon/commit/47d7be4845808481b7a3fe3e111de834ae8a5604), [`8526e98`](https://github.com/pyreon/pyreon/commit/8526e9854318f886855d87b50b03373467436d80), [`442cc26`](https://github.com/pyreon/pyreon/commit/442cc26728fe5704a8bc9d8782f419d7a36a683a), [`448b689`](https://github.com/pyreon/pyreon/commit/448b689cfd0a9346c13aa1f836a2467bb12d4fcb)]:
  - @pyreon/code@0.38.0
  - @pyreon/feature@0.38.0
  - @pyreon/flow@0.38.0
  - @pyreon/form@0.38.0
  - @pyreon/i18n@0.38.0
  - @pyreon/permissions@0.38.0
  - @pyreon/reactivity@0.38.0
  - @pyreon/state-tree@0.38.0
  - @pyreon/store@0.38.0
  - @pyreon/styler@0.38.0
  - @pyreon/charts@0.38.0
  - @pyreon/dnd@0.38.0
  - @pyreon/document@0.38.0
  - @pyreon/hooks@0.38.0
  - @pyreon/hotkeys@0.38.0
  - @pyreon/machine@0.38.0
  - @pyreon/query@0.38.0
  - @pyreon/rx@0.38.0
  - @pyreon/storage@0.38.0
  - @pyreon/table@0.38.0
  - @pyreon/toast@0.38.0
  - @pyreon/url-state@0.38.0
  - @pyreon/validation@0.38.0
  - @pyreon/virtual@0.38.0
  - @pyreon/attrs@0.38.0
  - @pyreon/connector-document@0.38.0
  - @pyreon/coolgrid@0.38.0
  - @pyreon/document-primitives@0.38.0
  - @pyreon/elements@0.38.0
  - @pyreon/kinetic-presets@0.38.0
  - @pyreon/kinetic@0.38.0
  - @pyreon/rocketstyle@0.38.0
  - @pyreon/ui-core@0.38.0
  - @pyreon/unistyle@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/charts@0.37.1
  - @pyreon/code@0.37.1
  - @pyreon/dnd@0.37.1
  - @pyreon/document@0.37.1
  - @pyreon/feature@0.37.1
  - @pyreon/flow@0.37.1
  - @pyreon/form@0.37.1
  - @pyreon/hooks@0.37.1
  - @pyreon/hotkeys@0.37.1
  - @pyreon/i18n@0.37.1
  - @pyreon/machine@0.37.1
  - @pyreon/permissions@0.37.1
  - @pyreon/query@0.37.1
  - @pyreon/rx@0.37.1
  - @pyreon/state-tree@0.37.1
  - @pyreon/storage@0.37.1
  - @pyreon/store@0.37.1
  - @pyreon/table@0.37.1
  - @pyreon/toast@0.37.1
  - @pyreon/url-state@0.37.1
  - @pyreon/validation@0.37.1
  - @pyreon/virtual@0.37.1
  - @pyreon/attrs@0.37.1
  - @pyreon/connector-document@0.37.1
  - @pyreon/coolgrid@0.37.1
  - @pyreon/document-primitives@0.37.1
  - @pyreon/elements@0.37.1
  - @pyreon/kinetic-presets@0.37.1
  - @pyreon/kinetic@0.37.1
  - @pyreon/rocketstyle@0.37.1
  - @pyreon/styler@0.37.1
  - @pyreon/ui-core@0.37.1
  - @pyreon/unistyle@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [[`19aa6a9`](https://github.com/pyreon/pyreon/commit/19aa6a9b6031b148e738fdd4ceb6d9048dfda99b)]:
  - @pyreon/unistyle@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/charts@0.37.0
  - @pyreon/code@0.37.0
  - @pyreon/dnd@0.37.0
  - @pyreon/document@0.37.0
  - @pyreon/feature@0.37.0
  - @pyreon/flow@0.37.0
  - @pyreon/form@0.37.0
  - @pyreon/hooks@0.37.0
  - @pyreon/hotkeys@0.37.0
  - @pyreon/i18n@0.37.0
  - @pyreon/machine@0.37.0
  - @pyreon/permissions@0.37.0
  - @pyreon/query@0.37.0
  - @pyreon/rx@0.37.0
  - @pyreon/state-tree@0.37.0
  - @pyreon/storage@0.37.0
  - @pyreon/store@0.37.0
  - @pyreon/table@0.37.0
  - @pyreon/toast@0.37.0
  - @pyreon/url-state@0.37.0
  - @pyreon/validation@0.37.0
  - @pyreon/virtual@0.37.0
  - @pyreon/attrs@0.37.0
  - @pyreon/connector-document@0.37.0
  - @pyreon/coolgrid@0.37.0
  - @pyreon/document-primitives@0.37.0
  - @pyreon/elements@0.37.0
  - @pyreon/kinetic-presets@0.37.0
  - @pyreon/kinetic@0.37.0
  - @pyreon/rocketstyle@0.37.0
  - @pyreon/styler@0.37.0
  - @pyreon/ui-core@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.36.0
  - @pyreon/state-tree@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/charts@0.36.0
  - @pyreon/code@0.36.0
  - @pyreon/dnd@0.36.0
  - @pyreon/document@0.36.0
  - @pyreon/feature@0.36.0
  - @pyreon/flow@0.36.0
  - @pyreon/hooks@0.36.0
  - @pyreon/hotkeys@0.36.0
  - @pyreon/i18n@0.36.0
  - @pyreon/machine@0.36.0
  - @pyreon/permissions@0.36.0
  - @pyreon/query@0.36.0
  - @pyreon/rx@0.36.0
  - @pyreon/storage@0.36.0
  - @pyreon/store@0.36.0
  - @pyreon/table@0.36.0
  - @pyreon/toast@0.36.0
  - @pyreon/url-state@0.36.0
  - @pyreon/validation@0.36.0
  - @pyreon/virtual@0.36.0
  - @pyreon/attrs@0.36.0
  - @pyreon/connector-document@0.36.0
  - @pyreon/coolgrid@0.36.0
  - @pyreon/document-primitives@0.36.0
  - @pyreon/elements@0.36.0
  - @pyreon/kinetic-presets@0.36.0
  - @pyreon/kinetic@0.36.0
  - @pyreon/rocketstyle@0.36.0
  - @pyreon/styler@0.36.0
  - @pyreon/ui-core@0.36.0
  - @pyreon/unistyle@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [[`611694e`](https://github.com/pyreon/pyreon/commit/611694e815dcb454b2d82128315af69eb1649d40), [`1ed4ff7`](https://github.com/pyreon/pyreon/commit/1ed4ff734f7535e42e910ed4fceafcf5d46a3974), [`a134b7b`](https://github.com/pyreon/pyreon/commit/a134b7b044db7d3749e7b831f260c5f7696cc4e9), [`dd98e9f`](https://github.com/pyreon/pyreon/commit/dd98e9ff0e2d7da70f7b7a6a79721b2553da945d), [`97fa631`](https://github.com/pyreon/pyreon/commit/97fa6312304951e8cfd24fb8f0f405f94dc609db), [`368a609`](https://github.com/pyreon/pyreon/commit/368a6090c867e2dd6c37413e0656fe57a7e1e63c), [`ce5a10a`](https://github.com/pyreon/pyreon/commit/ce5a10ab91dcbf1252897426a965dcc3a65a50f2), [`30f6eab`](https://github.com/pyreon/pyreon/commit/30f6eabbade33fe2cb51d86912a38faec7746563), [`ae6eb27`](https://github.com/pyreon/pyreon/commit/ae6eb27409c9c59be53d53f166be400fd9e59db5), [`80b404b`](https://github.com/pyreon/pyreon/commit/80b404b956c698510dccfaddf4afe1266672f5bd), [`ea637d3`](https://github.com/pyreon/pyreon/commit/ea637d3e3347a77a9b8ffac3a1334eb77d5d1032), [`a4ffcbf`](https://github.com/pyreon/pyreon/commit/a4ffcbfeba4ce2298b92f4f2f97bb0e84e34e98c), [`63f6c0e`](https://github.com/pyreon/pyreon/commit/63f6c0e0dec0b3eea0bf5d51e401b7ce2e68281c), [`14ca065`](https://github.com/pyreon/pyreon/commit/14ca065aa320f8d9f76f702b7c49ca652fb36719), [`3d602db`](https://github.com/pyreon/pyreon/commit/3d602db9b92f95d786b3b82f0521c714fc8f9050), [`56adc81`](https://github.com/pyreon/pyreon/commit/56adc81a15cce35bdc9bfabe1210808d95f3db53), [`526dec9`](https://github.com/pyreon/pyreon/commit/526dec9b4f5170e74283e9c2350c5d55b5f47807), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`ce49268`](https://github.com/pyreon/pyreon/commit/ce49268f21615478fe5544ce5ab385b74704c75d), [`bf6865c`](https://github.com/pyreon/pyreon/commit/bf6865c815e2ee4499995f9aba91591fa26a86f3), [`ac75935`](https://github.com/pyreon/pyreon/commit/ac7593520f4467cd7ba362178ee00ca7029794da), [`72dc324`](https://github.com/pyreon/pyreon/commit/72dc324a4e607cd6fd8cc918e1eb23a62c6d5e6a), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`fb82997`](https://github.com/pyreon/pyreon/commit/fb82997ddc322b8d72cdb8914cba28fa8e8d6526), [`446f5a6`](https://github.com/pyreon/pyreon/commit/446f5a654b956d66199e0d1cf2077827a8c07d0c), [`f107ee9`](https://github.com/pyreon/pyreon/commit/f107ee9951cc6e17fe8e4f41b4f3e19606a887fb), [`44ec423`](https://github.com/pyreon/pyreon/commit/44ec423509b481b3a90570274e0ca05e88c5c558), [`e334879`](https://github.com/pyreon/pyreon/commit/e334879f17acfff59251740d4dadaa8928515c76), [`5435c76`](https://github.com/pyreon/pyreon/commit/5435c76442d1577061b4be3f054287992d973118), [`41bd706`](https://github.com/pyreon/pyreon/commit/41bd706fe1ca57eb6b59682661e50a7c69fa386f), [`25363e7`](https://github.com/pyreon/pyreon/commit/25363e7ac6e7424c1c43d1414e8c455173c5ac05), [`86424f9`](https://github.com/pyreon/pyreon/commit/86424f9ce9f52dfa978da28c8d16322fd302e977), [`87e8f97`](https://github.com/pyreon/pyreon/commit/87e8f97143c03a83add6bc6db3e23fbbac5aaab1), [`544c425`](https://github.com/pyreon/pyreon/commit/544c425b6bcf95f772ea04a5e740fb27fa6938d1), [`e51e8f5`](https://github.com/pyreon/pyreon/commit/e51e8f5190a4118d9403f09c7e5ace6c38922606), [`adafac0`](https://github.com/pyreon/pyreon/commit/adafac073c0a158759e064eeacd864437202f757), [`e51e8f5`](https://github.com/pyreon/pyreon/commit/e51e8f5190a4118d9403f09c7e5ace6c38922606), [`e51e8f5`](https://github.com/pyreon/pyreon/commit/e51e8f5190a4118d9403f09c7e5ace6c38922606), [`e51e8f5`](https://github.com/pyreon/pyreon/commit/e51e8f5190a4118d9403f09c7e5ace6c38922606), [`59ba154`](https://github.com/pyreon/pyreon/commit/59ba154f6bb070a1a5b86ca83c39d243dfbed8c2), [`3d47b98`](https://github.com/pyreon/pyreon/commit/3d47b987d244be4ad6b5453cd07ed39be85427bf), [`14feb2e`](https://github.com/pyreon/pyreon/commit/14feb2e04b9f3b8867a474f9674c6f4ad6747bc4), [`ee7f09d`](https://github.com/pyreon/pyreon/commit/ee7f09d60f13b0ca6f25d81385ba3f21a6afb25a), [`43290cd`](https://github.com/pyreon/pyreon/commit/43290cda0461999818ff2a4316018cbe1ca24bc9), [`bb024a2`](https://github.com/pyreon/pyreon/commit/bb024a277b488b915cb982d99b76e7853e62c7b0)]:
  - @pyreon/charts@0.35.0
  - @pyreon/code@0.35.0
  - @pyreon/styler@0.35.0
  - @pyreon/ui-core@0.35.0
  - @pyreon/unistyle@0.35.0
  - @pyreon/document@0.35.0
  - @pyreon/feature@0.35.0
  - @pyreon/flow@0.35.0
  - @pyreon/form@0.35.0
  - @pyreon/i18n@0.35.0
  - @pyreon/toast@0.35.0
  - @pyreon/machine@0.35.0
  - @pyreon/rx@0.35.0
  - @pyreon/hotkeys@0.35.0
  - @pyreon/url-state@0.35.0
  - @pyreon/storage@0.35.0
  - @pyreon/elements@0.35.0
  - @pyreon/permissions@0.35.0
  - @pyreon/query@0.35.0
  - @pyreon/state-tree@0.35.0
  - @pyreon/hooks@0.35.0
  - @pyreon/coolgrid@0.35.0
  - @pyreon/document-primitives@0.35.0
  - @pyreon/rocketstyle@0.35.0
  - @pyreon/attrs@0.35.0
  - @pyreon/connector-document@0.35.0
  - @pyreon/validation@0.35.0
  - @pyreon/dnd@0.35.0
  - @pyreon/table@0.35.0
  - @pyreon/virtual@0.35.0
  - @pyreon/kinetic@0.35.0
  - @pyreon/reactivity@0.35.0
  - @pyreon/store@0.35.0
  - @pyreon/kinetic-presets@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65), [`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc), [`3c6b8fd`](https://github.com/pyreon/pyreon/commit/3c6b8fd19805f2e41b9aa19929845ae9e3262f74)]:
  - @pyreon/reactivity@0.34.0
  - @pyreon/state-tree@0.34.0
  - @pyreon/validation@0.34.0
  - @pyreon/toast@0.34.0
  - @pyreon/storage@0.34.0
  - @pyreon/dnd@0.34.0
  - @pyreon/document@0.34.0
  - @pyreon/flow@0.34.0
  - @pyreon/form@0.34.0
  - @pyreon/table@0.34.0
  - @pyreon/hotkeys@0.34.0
  - @pyreon/hooks@0.34.0
  - @pyreon/charts@0.34.0
  - @pyreon/styler@0.34.0
  - @pyreon/rocketstyle@0.34.0
  - @pyreon/elements@0.34.0
  - @pyreon/kinetic@0.34.0
  - @pyreon/unistyle@0.34.0
  - @pyreon/ui-core@0.34.0
  - @pyreon/connector-document@0.34.0
  - @pyreon/attrs@0.34.0
  - @pyreon/code@0.34.0
  - @pyreon/feature@0.34.0
  - @pyreon/i18n@0.34.0
  - @pyreon/machine@0.34.0
  - @pyreon/permissions@0.34.0
  - @pyreon/query@0.34.0
  - @pyreon/rx@0.34.0
  - @pyreon/store@0.34.0
  - @pyreon/url-state@0.34.0
  - @pyreon/virtual@0.34.0
  - @pyreon/coolgrid@0.34.0
  - @pyreon/document-primitives@0.34.0
  - @pyreon/kinetic-presets@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic-presets@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [[`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`324c1f7`](https://github.com/pyreon/pyreon/commit/324c1f70caa1187b165d4f86e6179a5f68025c91), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`3f551b5`](https://github.com/pyreon/pyreon/commit/3f551b5187511a3325d426fcad7696d2cc530e09), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`099f574`](https://github.com/pyreon/pyreon/commit/099f5746a8069326e9dccf5c46c405afa2220e46), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`52bcecd`](https://github.com/pyreon/pyreon/commit/52bcecde43f58a48c3e1d3d0fd0b61d9e1956da9), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`48dd5e4`](https://github.com/pyreon/pyreon/commit/48dd5e4d2264f27a7fd39b796d4d518f05ef4043), [`ae3c3fd`](https://github.com/pyreon/pyreon/commit/ae3c3fd529250e7211657e4283fb5e6c3246bf00), [`c0616ab`](https://github.com/pyreon/pyreon/commit/c0616ab14052e0ac53fe6ca12d1ecaf729e7bc09)]:
  - @pyreon/code@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/unistyle@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/kinetic-presets@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic-presets@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0
  - @pyreon/kinetic-presets@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`8726411`](https://github.com/pyreon/pyreon/commit/872641168a22ba0423d4888e394f6c799ad4dd1c), [`74f1de0`](https://github.com/pyreon/pyreon/commit/74f1de08a1982cb5a0d46d4f850091b121ea9c72), [`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`7aa2c8f`](https://github.com/pyreon/pyreon/commit/7aa2c8f584f348d73f2ca1f8dca818cf3936b3af), [`6ac8811`](https://github.com/pyreon/pyreon/commit/6ac88117ebc3de07c0904c226a98a7754185b2fd), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`f4ea1a1`](https://github.com/pyreon/pyreon/commit/f4ea1a1e5af38b37b4eb2feb14f4594e3c3c3482)]:
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/kinetic-presets@0.33.0
  - @pyreon/unistyle@0.33.0

## 0.28.1

### Patch Changes

- Updated dependencies [[`63bdb95`](https://github.com/pyreon/pyreon/commit/63bdb956b9d1ac5db779672f0cd7314de672fac9), [`deb27dd`](https://github.com/pyreon/pyreon/commit/deb27dd1b10d5ce5e0a723daf013fda5f1caea7e), [`3e8feab`](https://github.com/pyreon/pyreon/commit/3e8feab464dc67ac3a15dc304a449e87bc2ad180), [`a292e1e`](https://github.com/pyreon/pyreon/commit/a292e1e40822ac5036af8ce05ebc0b90ff09dd64), [`37b353e`](https://github.com/pyreon/pyreon/commit/37b353e513848dabc5c86f9faf019ee734280e3b), [`b6ad934`](https://github.com/pyreon/pyreon/commit/b6ad934a63fc481b7662ba67925e1bbb0d9aed79), [`894a044`](https://github.com/pyreon/pyreon/commit/894a04432507f0757bf37cf0a6bf0498f45788c8), [`3503602`](https://github.com/pyreon/pyreon/commit/3503602ac774692cc23034df625e4d29cf8e3ab3), [`8bb2463`](https://github.com/pyreon/pyreon/commit/8bb2463d9771c63bd53c6a761cb067aeb9c9e9ee), [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0), [`ad5bd29`](https://github.com/pyreon/pyreon/commit/ad5bd29dbed3ee0517bddf63ff839c427bfd7edf), [`2264d90`](https://github.com/pyreon/pyreon/commit/2264d9089f91e6bd4bce0623008f1643a29eff6b), [`599e184`](https://github.com/pyreon/pyreon/commit/599e184941d6251affa85946a54bd1d5fce65bb3), [`e975f3a`](https://github.com/pyreon/pyreon/commit/e975f3aa9a5ca0fa7983c8f4fa47c412cea7d735), [`8b7820c`](https://github.com/pyreon/pyreon/commit/8b7820ceeb5c0354e74d18e54d82e5001c5a778c), [`c9aca89`](https://github.com/pyreon/pyreon/commit/c9aca89179429e062a3e668d500f6fa1446180b5), [`89199fa`](https://github.com/pyreon/pyreon/commit/89199fa464a4c79c93a1c8d7835a8510d49fba4d), [`97a7130`](https://github.com/pyreon/pyreon/commit/97a7130771bc930abf5b66b615fa65982126c640), [`aa74128`](https://github.com/pyreon/pyreon/commit/aa741283b2d6e971aff9be8361bb9e632188855e), [`fe08c23`](https://github.com/pyreon/pyreon/commit/fe08c23849bd22ef4332b32eb2568ce724864b36), [`5d086f0`](https://github.com/pyreon/pyreon/commit/5d086f0be77b23958748889b7ee61bcec0074a02), [`4058727`](https://github.com/pyreon/pyreon/commit/40587271deeb30f968dcf297ee7781e2993ca1e8), [`cb4e2e6`](https://github.com/pyreon/pyreon/commit/cb4e2e6e96de147089fd80ba782152865ec6695a), [`971259b`](https://github.com/pyreon/pyreon/commit/971259b8e05b6221937ad27deda0074176da6b25), [`e8d00a7`](https://github.com/pyreon/pyreon/commit/e8d00a763b713aab51172b1e16c6529feac028d3)]:
  - @pyreon/machine@0.28.1
  - @pyreon/store@0.28.1
  - @pyreon/virtual@0.28.1
  - @pyreon/kinetic-presets@0.28.1
  - @pyreon/charts@0.28.1
  - @pyreon/code@0.28.1
  - @pyreon/document@0.28.1
  - @pyreon/elements@0.28.1
  - @pyreon/hooks@0.28.1
  - @pyreon/hotkeys@0.28.1
  - @pyreon/kinetic@0.28.1
  - @pyreon/state-tree@0.28.1
  - @pyreon/attrs@0.28.1
  - @pyreon/connector-document@0.28.1
  - @pyreon/coolgrid@0.28.1
  - @pyreon/dnd@0.28.1
  - @pyreon/document-primitives@0.28.1
  - @pyreon/feature@0.28.1
  - @pyreon/flow@0.28.1
  - @pyreon/form@0.28.1
  - @pyreon/i18n@0.28.1
  - @pyreon/permissions@0.28.1
  - @pyreon/query@0.28.1
  - @pyreon/rocketstyle@0.28.1
  - @pyreon/rx@0.28.1
  - @pyreon/storage@0.28.1
  - @pyreon/table@0.28.1
  - @pyreon/toast@0.28.1
  - @pyreon/url-state@0.28.1
  - @pyreon/validation@0.28.1
  - @pyreon/ui-core@0.28.1
  - @pyreon/styler@0.28.1
  - @pyreon/unistyle@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [[`1aeb610`](https://github.com/pyreon/pyreon/commit/1aeb610a10ce5069b52b2882a6175a16c16483b3)]:
  - @pyreon/feature@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/kinetic-presets@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies [[`0fae784`](https://github.com/pyreon/pyreon/commit/0fae784fdb1bd1ef0c41ffc2f58472c4392ce781)]:
  - @pyreon/elements@0.27.1
  - @pyreon/rocketstyle@0.27.1
  - @pyreon/kinetic@0.27.1
  - @pyreon/charts@0.27.1
  - @pyreon/code@0.27.1
  - @pyreon/dnd@0.27.1
  - @pyreon/document@0.27.1
  - @pyreon/feature@0.27.1
  - @pyreon/flow@0.27.1
  - @pyreon/form@0.27.1
  - @pyreon/hooks@0.27.1
  - @pyreon/hotkeys@0.27.1
  - @pyreon/i18n@0.27.1
  - @pyreon/machine@0.27.1
  - @pyreon/permissions@0.27.1
  - @pyreon/query@0.27.1
  - @pyreon/rx@0.27.1
  - @pyreon/state-tree@0.27.1
  - @pyreon/storage@0.27.1
  - @pyreon/store@0.27.1
  - @pyreon/table@0.27.1
  - @pyreon/toast@0.27.1
  - @pyreon/url-state@0.27.1
  - @pyreon/validation@0.27.1
  - @pyreon/virtual@0.27.1
  - @pyreon/attrs@0.27.1
  - @pyreon/connector-document@0.27.1
  - @pyreon/coolgrid@0.27.1
  - @pyreon/document-primitives@0.27.1
  - @pyreon/kinetic-presets@0.27.1
  - @pyreon/styler@0.27.1
  - @pyreon/ui-core@0.27.1
  - @pyreon/unistyle@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/kinetic-presets@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/styler@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies [[`395d631`](https://github.com/pyreon/pyreon/commit/395d631e958ff71076b18e6d86c57bcc1d60b9c1)]:
  - @pyreon/elements@0.26.3
  - @pyreon/charts@0.26.3
  - @pyreon/code@0.26.3
  - @pyreon/dnd@0.26.3
  - @pyreon/document@0.26.3
  - @pyreon/feature@0.26.3
  - @pyreon/flow@0.26.3
  - @pyreon/form@0.26.3
  - @pyreon/hooks@0.26.3
  - @pyreon/hotkeys@0.26.3
  - @pyreon/i18n@0.26.3
  - @pyreon/machine@0.26.3
  - @pyreon/permissions@0.26.3
  - @pyreon/query@0.26.3
  - @pyreon/rx@0.26.3
  - @pyreon/state-tree@0.26.3
  - @pyreon/storage@0.26.3
  - @pyreon/store@0.26.3
  - @pyreon/table@0.26.3
  - @pyreon/toast@0.26.3
  - @pyreon/url-state@0.26.3
  - @pyreon/validation@0.26.3
  - @pyreon/virtual@0.26.3
  - @pyreon/attrs@0.26.3
  - @pyreon/connector-document@0.26.3
  - @pyreon/coolgrid@0.26.3
  - @pyreon/document-primitives@0.26.3
  - @pyreon/kinetic-presets@0.26.3
  - @pyreon/kinetic@0.26.3
  - @pyreon/rocketstyle@0.26.3
  - @pyreon/styler@0.26.3
  - @pyreon/ui-core@0.26.3
  - @pyreon/unistyle@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/charts@0.26.2
  - @pyreon/code@0.26.2
  - @pyreon/dnd@0.26.2
  - @pyreon/document@0.26.2
  - @pyreon/feature@0.26.2
  - @pyreon/flow@0.26.2
  - @pyreon/form@0.26.2
  - @pyreon/hooks@0.26.2
  - @pyreon/hotkeys@0.26.2
  - @pyreon/i18n@0.26.2
  - @pyreon/machine@0.26.2
  - @pyreon/permissions@0.26.2
  - @pyreon/query@0.26.2
  - @pyreon/rx@0.26.2
  - @pyreon/state-tree@0.26.2
  - @pyreon/storage@0.26.2
  - @pyreon/store@0.26.2
  - @pyreon/table@0.26.2
  - @pyreon/toast@0.26.2
  - @pyreon/url-state@0.26.2
  - @pyreon/validation@0.26.2
  - @pyreon/virtual@0.26.2
  - @pyreon/attrs@0.26.2
  - @pyreon/connector-document@0.26.2
  - @pyreon/coolgrid@0.26.2
  - @pyreon/document-primitives@0.26.2
  - @pyreon/elements@0.26.2
  - @pyreon/kinetic-presets@0.26.2
  - @pyreon/kinetic@0.26.2
  - @pyreon/rocketstyle@0.26.2
  - @pyreon/styler@0.26.2
  - @pyreon/ui-core@0.26.2
  - @pyreon/unistyle@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies [[`a15d542`](https://github.com/pyreon/pyreon/commit/a15d542328f3034b359abb55f4575614fc2b44eb), [`487f1aa`](https://github.com/pyreon/pyreon/commit/487f1aa56e3b10746366f17deff2f4ba4cae827b), [`5af2864`](https://github.com/pyreon/pyreon/commit/5af28641ab1ad31a0c3feaf1c6a95163e83935d3)]:
  - @pyreon/attrs@0.26.1
  - @pyreon/rocketstyle@0.26.1
  - @pyreon/styler@0.26.1
  - @pyreon/charts@0.26.1
  - @pyreon/code@0.26.1
  - @pyreon/dnd@0.26.1
  - @pyreon/document@0.26.1
  - @pyreon/feature@0.26.1
  - @pyreon/flow@0.26.1
  - @pyreon/form@0.26.1
  - @pyreon/hooks@0.26.1
  - @pyreon/hotkeys@0.26.1
  - @pyreon/i18n@0.26.1
  - @pyreon/machine@0.26.1
  - @pyreon/permissions@0.26.1
  - @pyreon/query@0.26.1
  - @pyreon/rx@0.26.1
  - @pyreon/state-tree@0.26.1
  - @pyreon/storage@0.26.1
  - @pyreon/store@0.26.1
  - @pyreon/table@0.26.1
  - @pyreon/toast@0.26.1
  - @pyreon/url-state@0.26.1
  - @pyreon/validation@0.26.1
  - @pyreon/virtual@0.26.1
  - @pyreon/connector-document@0.26.1
  - @pyreon/coolgrid@0.26.1
  - @pyreon/document-primitives@0.26.1
  - @pyreon/elements@0.26.1
  - @pyreon/kinetic-presets@0.26.1
  - @pyreon/kinetic@0.26.1
  - @pyreon/ui-core@0.26.1
  - @pyreon/unistyle@0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [[`448073c`](https://github.com/pyreon/pyreon/commit/448073c3066bda0e54c71d85cf6bcfebc148a6f0), [`a164b67`](https://github.com/pyreon/pyreon/commit/a164b6729081ab40af6401a00caabbb442061d37), [`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`38cec50`](https://github.com/pyreon/pyreon/commit/38cec50a856ae60abd445ac3a65c5667feb99473), [`56eee37`](https://github.com/pyreon/pyreon/commit/56eee37b3f2052bf1caa976218638348b2de6fc6), [`fd3422c`](https://github.com/pyreon/pyreon/commit/fd3422cfec1d48c8b382f8512ed44f8256887931), [`a470388`](https://github.com/pyreon/pyreon/commit/a470388ea2184afec824f9da900b98c5d90f2ded), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`ec869c0`](https://github.com/pyreon/pyreon/commit/ec869c0fa7eefd16901daf382ff273b60350fe66), [`2d9acff`](https://github.com/pyreon/pyreon/commit/2d9acff27e9fd3c51468e98505a6a2334e2b5384), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`0fd9852`](https://github.com/pyreon/pyreon/commit/0fd98527ff7ea8a06ef0b470a2a6e84fcd9eba81), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74), [`814dd46`](https://github.com/pyreon/pyreon/commit/814dd4649c83f044ef5754b73fdc20e4e037524d), [`534696a`](https://github.com/pyreon/pyreon/commit/534696ab763a1cd045f822da4cec41bdf08c98be), [`421fc21`](https://github.com/pyreon/pyreon/commit/421fc211ca6da19a332ed7dc5b51545181ee58da), [`745fd63`](https://github.com/pyreon/pyreon/commit/745fd63c3ce97d0eb7bab37fa85ae40ed8c1c9bd), [`8333f05`](https://github.com/pyreon/pyreon/commit/8333f05e3a2b3d8b31cd03c3d835a4234a6e689c)]:
  - @pyreon/styler@0.33.0
  - @pyreon/dnd@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/elements@0.33.0
  - @pyreon/flow@0.33.0
  - @pyreon/form@0.33.0
  - @pyreon/i18n@0.33.0
  - @pyreon/query@0.33.0
  - @pyreon/store@0.33.0
  - @pyreon/validation@0.33.0
  - @pyreon/state-tree@0.33.0
  - @pyreon/rocketstyle@0.33.0
  - @pyreon/kinetic@0.33.0
  - @pyreon/charts@0.33.0
  - @pyreon/hotkeys@0.33.0
  - @pyreon/feature@0.33.0
  - @pyreon/code@0.33.0
  - @pyreon/table@0.33.0
  - @pyreon/toast@0.33.0
  - @pyreon/virtual@0.33.0
  - @pyreon/document-primitives@0.33.0
  - @pyreon/document@0.33.0
  - @pyreon/hooks@0.33.0
  - @pyreon/machine@0.33.0
  - @pyreon/permissions@0.33.0
  - @pyreon/rx@0.33.0
  - @pyreon/storage@0.33.0
  - @pyreon/url-state@0.33.0
  - @pyreon/connector-document@0.33.0
  - @pyreon/coolgrid@0.33.0
  - @pyreon/ui-core@0.33.0
  - @pyreon/unistyle@0.33.0
  - @pyreon/attrs@0.33.0
  - @pyreon/kinetic-presets@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf), [`fcd1187`](https://github.com/pyreon/pyreon/commit/fcd118734c5feb90317c00236f5e492f7caaedb7), [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/reactivity@0.25.1
  - @pyreon/rocketstyle@0.25.1
  - @pyreon/styler@0.25.1
  - @pyreon/unistyle@0.25.1
  - @pyreon/elements@0.25.1
  - @pyreon/attrs@0.25.1
  - @pyreon/coolgrid@0.25.1
  - @pyreon/ui-core@0.25.1
  - @pyreon/charts@0.25.1
  - @pyreon/code@0.25.1
  - @pyreon/connector-document@0.25.1
  - @pyreon/dnd@0.25.1
  - @pyreon/document@0.25.1
  - @pyreon/document-primitives@0.25.1
  - @pyreon/feature@0.25.1
  - @pyreon/flow@0.25.1
  - @pyreon/form@0.25.1
  - @pyreon/hooks@0.25.1
  - @pyreon/hotkeys@0.25.1
  - @pyreon/i18n@0.25.1
  - @pyreon/kinetic@0.25.1
  - @pyreon/kinetic-presets@0.25.1
  - @pyreon/machine@0.25.1
  - @pyreon/permissions@0.25.1
  - @pyreon/query@0.25.1
  - @pyreon/rx@0.25.1
  - @pyreon/state-tree@0.25.1
  - @pyreon/storage@0.25.1
  - @pyreon/store@0.25.1
  - @pyreon/table@0.25.1
  - @pyreon/toast@0.25.1
  - @pyreon/url-state@0.25.1
  - @pyreon/validation@0.25.1
  - @pyreon/virtual@0.25.1

## 0.25.0

### Patch Changes

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/reactivity@0.25.0
  - @pyreon/store@0.25.0
  - @pyreon/storage@0.25.0
  - @pyreon/url-state@0.25.0
  - @pyreon/hotkeys@0.25.0
  - @pyreon/hooks@0.25.0
  - @pyreon/toast@0.25.0
  - @pyreon/dnd@0.25.0
  - @pyreon/charts@0.25.0
  - @pyreon/document@0.25.0
  - @pyreon/form@0.25.0
  - @pyreon/i18n@0.25.0
  - @pyreon/state-tree@0.25.0
  - @pyreon/ui-core@0.25.0
  - @pyreon/elements@0.25.0
  - @pyreon/styler@0.25.0
  - @pyreon/rocketstyle@0.25.0
  - @pyreon/code@0.25.0
  - @pyreon/feature@0.25.0
  - @pyreon/flow@0.25.0
  - @pyreon/machine@0.25.0
  - @pyreon/permissions@0.25.0
  - @pyreon/query@0.25.0
  - @pyreon/rx@0.25.0
  - @pyreon/table@0.25.0
  - @pyreon/validation@0.25.0
  - @pyreon/virtual@0.25.0
  - @pyreon/connector-document@0.25.0
  - @pyreon/coolgrid@0.25.0
  - @pyreon/document-primitives@0.25.0
  - @pyreon/kinetic@0.25.0
  - @pyreon/unistyle@0.25.0
  - @pyreon/attrs@0.25.0
  - @pyreon/kinetic-presets@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.6
  - @pyreon/charts@0.24.6
  - @pyreon/code@0.24.6
  - @pyreon/dnd@0.24.6
  - @pyreon/document@0.24.6
  - @pyreon/feature@0.24.6
  - @pyreon/flow@0.24.6
  - @pyreon/form@0.24.6
  - @pyreon/hooks@0.24.6
  - @pyreon/hotkeys@0.24.6
  - @pyreon/i18n@0.24.6
  - @pyreon/machine@0.24.6
  - @pyreon/permissions@0.24.6
  - @pyreon/query@0.24.6
  - @pyreon/rx@0.24.6
  - @pyreon/state-tree@0.24.6
  - @pyreon/storage@0.24.6
  - @pyreon/store@0.24.6
  - @pyreon/table@0.24.6
  - @pyreon/toast@0.24.6
  - @pyreon/url-state@0.24.6
  - @pyreon/validation@0.24.6
  - @pyreon/virtual@0.24.6
  - @pyreon/attrs@0.24.6
  - @pyreon/connector-document@0.24.6
  - @pyreon/coolgrid@0.24.6
  - @pyreon/document-primitives@0.24.6
  - @pyreon/elements@0.24.6
  - @pyreon/kinetic-presets@0.24.6
  - @pyreon/kinetic@0.24.6
  - @pyreon/rocketstyle@0.24.6
  - @pyreon/styler@0.24.6
  - @pyreon/ui-core@0.24.6
  - @pyreon/unistyle@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.5
  - @pyreon/charts@0.24.5
  - @pyreon/code@0.24.5
  - @pyreon/dnd@0.24.5
  - @pyreon/document@0.24.5
  - @pyreon/feature@0.24.5
  - @pyreon/flow@0.24.5
  - @pyreon/form@0.24.5
  - @pyreon/hooks@0.24.5
  - @pyreon/hotkeys@0.24.5
  - @pyreon/i18n@0.24.5
  - @pyreon/machine@0.24.5
  - @pyreon/permissions@0.24.5
  - @pyreon/query@0.24.5
  - @pyreon/rx@0.24.5
  - @pyreon/state-tree@0.24.5
  - @pyreon/storage@0.24.5
  - @pyreon/store@0.24.5
  - @pyreon/table@0.24.5
  - @pyreon/toast@0.24.5
  - @pyreon/url-state@0.24.5
  - @pyreon/validation@0.24.5
  - @pyreon/virtual@0.24.5
  - @pyreon/attrs@0.24.5
  - @pyreon/connector-document@0.24.5
  - @pyreon/coolgrid@0.24.5
  - @pyreon/document-primitives@0.24.5
  - @pyreon/elements@0.24.5
  - @pyreon/kinetic-presets@0.24.5
  - @pyreon/kinetic@0.24.5
  - @pyreon/rocketstyle@0.24.5
  - @pyreon/styler@0.24.5
  - @pyreon/ui-core@0.24.5
  - @pyreon/unistyle@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies [[`b620ca0`](https://github.com/pyreon/pyreon/commit/b620ca02f70e2196208dd50924ab8e98c3e1e40b)]:
  - @pyreon/elements@0.24.4
  - @pyreon/reactivity@0.24.4
  - @pyreon/charts@0.24.4
  - @pyreon/code@0.24.4
  - @pyreon/dnd@0.24.4
  - @pyreon/document@0.24.4
  - @pyreon/feature@0.24.4
  - @pyreon/flow@0.24.4
  - @pyreon/form@0.24.4
  - @pyreon/hooks@0.24.4
  - @pyreon/hotkeys@0.24.4
  - @pyreon/i18n@0.24.4
  - @pyreon/machine@0.24.4
  - @pyreon/permissions@0.24.4
  - @pyreon/query@0.24.4
  - @pyreon/rx@0.24.4
  - @pyreon/state-tree@0.24.4
  - @pyreon/storage@0.24.4
  - @pyreon/store@0.24.4
  - @pyreon/table@0.24.4
  - @pyreon/toast@0.24.4
  - @pyreon/url-state@0.24.4
  - @pyreon/validation@0.24.4
  - @pyreon/virtual@0.24.4
  - @pyreon/attrs@0.24.4
  - @pyreon/connector-document@0.24.4
  - @pyreon/coolgrid@0.24.4
  - @pyreon/document-primitives@0.24.4
  - @pyreon/kinetic-presets@0.24.4
  - @pyreon/kinetic@0.24.4
  - @pyreon/rocketstyle@0.24.4
  - @pyreon/styler@0.24.4
  - @pyreon/ui-core@0.24.4
  - @pyreon/unistyle@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies [[`707fa0b`](https://github.com/pyreon/pyreon/commit/707fa0b9080d601c9a67bab7e38c881340bec56a), [`b5b87ab`](https://github.com/pyreon/pyreon/commit/b5b87abd2dcdf315260595b3f0b6d3908789c1fb), [`b5b87ab`](https://github.com/pyreon/pyreon/commit/b5b87abd2dcdf315260595b3f0b6d3908789c1fb)]:
  - @pyreon/elements@0.24.3
  - @pyreon/ui-core@0.24.3
  - @pyreon/rocketstyle@0.24.3
  - @pyreon/reactivity@0.24.3
  - @pyreon/charts@0.24.3
  - @pyreon/code@0.24.3
  - @pyreon/dnd@0.24.3
  - @pyreon/document@0.24.3
  - @pyreon/feature@0.24.3
  - @pyreon/flow@0.24.3
  - @pyreon/form@0.24.3
  - @pyreon/hooks@0.24.3
  - @pyreon/hotkeys@0.24.3
  - @pyreon/i18n@0.24.3
  - @pyreon/machine@0.24.3
  - @pyreon/permissions@0.24.3
  - @pyreon/query@0.24.3
  - @pyreon/rx@0.24.3
  - @pyreon/state-tree@0.24.3
  - @pyreon/storage@0.24.3
  - @pyreon/store@0.24.3
  - @pyreon/table@0.24.3
  - @pyreon/toast@0.24.3
  - @pyreon/url-state@0.24.3
  - @pyreon/validation@0.24.3
  - @pyreon/virtual@0.24.3
  - @pyreon/attrs@0.24.3
  - @pyreon/connector-document@0.24.3
  - @pyreon/coolgrid@0.24.3
  - @pyreon/document-primitives@0.24.3
  - @pyreon/kinetic-presets@0.24.3
  - @pyreon/kinetic@0.24.3
  - @pyreon/styler@0.24.3
  - @pyreon/unistyle@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.24.2
  - @pyreon/charts@0.24.2
  - @pyreon/code@0.24.2
  - @pyreon/dnd@0.24.2
  - @pyreon/document@0.24.2
  - @pyreon/feature@0.24.2
  - @pyreon/flow@0.24.2
  - @pyreon/form@0.24.2
  - @pyreon/hooks@0.24.2
  - @pyreon/hotkeys@0.24.2
  - @pyreon/i18n@0.24.2
  - @pyreon/machine@0.24.2
  - @pyreon/permissions@0.24.2
  - @pyreon/query@0.24.2
  - @pyreon/rx@0.24.2
  - @pyreon/state-tree@0.24.2
  - @pyreon/storage@0.24.2
  - @pyreon/store@0.24.2
  - @pyreon/table@0.24.2
  - @pyreon/toast@0.24.2
  - @pyreon/url-state@0.24.2
  - @pyreon/validation@0.24.2
  - @pyreon/virtual@0.24.2
  - @pyreon/attrs@0.24.2
  - @pyreon/connector-document@0.24.2
  - @pyreon/coolgrid@0.24.2
  - @pyreon/document-primitives@0.24.2
  - @pyreon/elements@0.24.2
  - @pyreon/kinetic-presets@0.24.2
  - @pyreon/kinetic@0.24.2
  - @pyreon/rocketstyle@0.24.2
  - @pyreon/styler@0.24.2
  - @pyreon/ui-core@0.24.2
  - @pyreon/unistyle@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies [[`a37b89b`](https://github.com/pyreon/pyreon/commit/a37b89b8e180299c85b84bc82e183429083d58e2), [`e39d2c2`](https://github.com/pyreon/pyreon/commit/e39d2c2699ea5108bec76188ff66819a507ebab9)]:
  - @pyreon/kinetic-presets@0.24.1
  - @pyreon/styler@0.24.1
  - @pyreon/unistyle@0.24.1
  - @pyreon/rocketstyle@0.24.1
  - @pyreon/attrs@0.24.1
  - @pyreon/coolgrid@0.24.1
  - @pyreon/elements@0.24.1
  - @pyreon/hooks@0.24.1
  - @pyreon/reactivity@0.24.1
  - @pyreon/charts@0.24.1
  - @pyreon/code@0.24.1
  - @pyreon/dnd@0.24.1
  - @pyreon/document@0.24.1
  - @pyreon/feature@0.24.1
  - @pyreon/flow@0.24.1
  - @pyreon/form@0.24.1
  - @pyreon/hotkeys@0.24.1
  - @pyreon/i18n@0.24.1
  - @pyreon/machine@0.24.1
  - @pyreon/permissions@0.24.1
  - @pyreon/query@0.24.1
  - @pyreon/rx@0.24.1
  - @pyreon/state-tree@0.24.1
  - @pyreon/storage@0.24.1
  - @pyreon/store@0.24.1
  - @pyreon/table@0.24.1
  - @pyreon/toast@0.24.1
  - @pyreon/url-state@0.24.1
  - @pyreon/validation@0.24.1
  - @pyreon/virtual@0.24.1
  - @pyreon/connector-document@0.24.1
  - @pyreon/document-primitives@0.24.1
  - @pyreon/kinetic@0.24.1
  - @pyreon/ui-core@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd), [`f803527`](https://github.com/pyreon/pyreon/commit/f8035271120088a3fee3a8cdeb8e50848428d2aa)]:
  - @pyreon/reactivity@0.24.0
  - @pyreon/rocketstyle@0.24.0
  - @pyreon/charts@0.24.0
  - @pyreon/code@0.24.0
  - @pyreon/dnd@0.24.0
  - @pyreon/document@0.24.0
  - @pyreon/feature@0.24.0
  - @pyreon/flow@0.24.0
  - @pyreon/form@0.24.0
  - @pyreon/hooks@0.24.0
  - @pyreon/hotkeys@0.24.0
  - @pyreon/i18n@0.24.0
  - @pyreon/machine@0.24.0
  - @pyreon/permissions@0.24.0
  - @pyreon/query@0.24.0
  - @pyreon/rx@0.24.0
  - @pyreon/state-tree@0.24.0
  - @pyreon/storage@0.24.0
  - @pyreon/store@0.24.0
  - @pyreon/table@0.24.0
  - @pyreon/toast@0.24.0
  - @pyreon/url-state@0.24.0
  - @pyreon/validation@0.24.0
  - @pyreon/virtual@0.24.0
  - @pyreon/connector-document@0.24.0
  - @pyreon/coolgrid@0.24.0
  - @pyreon/document-primitives@0.24.0
  - @pyreon/elements@0.24.0
  - @pyreon/kinetic@0.24.0
  - @pyreon/styler@0.24.0
  - @pyreon/ui-core@0.24.0
  - @pyreon/unistyle@0.24.0
  - @pyreon/attrs@0.24.0
  - @pyreon/kinetic-presets@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`5c9e45b`](https://github.com/pyreon/pyreon/commit/5c9e45b4797bfc3043d6be9e0d5c022e49639f54), [`053c0a8`](https://github.com/pyreon/pyreon/commit/053c0a86d36b538489f1a0dd29561317eaa78c2b), [`a855c4c`](https://github.com/pyreon/pyreon/commit/a855c4c90308e2bbcdaa8203ce6074fee7649051)]:
  - @pyreon/kinetic@0.23.0
  - @pyreon/elements@0.23.0
  - @pyreon/hooks@0.23.0
  - @pyreon/storage@0.23.0
  - @pyreon/charts@0.23.0
  - @pyreon/reactivity@0.23.0
  - @pyreon/code@0.23.0
  - @pyreon/dnd@0.23.0
  - @pyreon/document@0.23.0
  - @pyreon/feature@0.23.0
  - @pyreon/flow@0.23.0
  - @pyreon/form@0.23.0
  - @pyreon/hotkeys@0.23.0
  - @pyreon/i18n@0.23.0
  - @pyreon/machine@0.23.0
  - @pyreon/permissions@0.23.0
  - @pyreon/query@0.23.0
  - @pyreon/rx@0.23.0
  - @pyreon/state-tree@0.23.0
  - @pyreon/store@0.23.0
  - @pyreon/table@0.23.0
  - @pyreon/toast@0.23.0
  - @pyreon/url-state@0.23.0
  - @pyreon/validation@0.23.0
  - @pyreon/virtual@0.23.0
  - @pyreon/attrs@0.23.0
  - @pyreon/connector-document@0.23.0
  - @pyreon/coolgrid@0.23.0
  - @pyreon/document-primitives@0.23.0
  - @pyreon/kinetic-presets@0.23.0
  - @pyreon/rocketstyle@0.23.0
  - @pyreon/styler@0.23.0
  - @pyreon/ui-core@0.23.0
  - @pyreon/unistyle@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies [[`50afe21`](https://github.com/pyreon/pyreon/commit/50afe21856cf348eba8d096e1be0eedd6879850b), [`7cef86b`](https://github.com/pyreon/pyreon/commit/7cef86b68100034b70e47376ef26f22e3079f66f)]:
  - @pyreon/kinetic@0.22.0
  - @pyreon/reactivity@0.22.0
  - @pyreon/charts@0.22.0
  - @pyreon/code@0.22.0
  - @pyreon/dnd@0.22.0
  - @pyreon/document@0.22.0
  - @pyreon/feature@0.22.0
  - @pyreon/flow@0.22.0
  - @pyreon/form@0.22.0
  - @pyreon/hooks@0.22.0
  - @pyreon/hotkeys@0.22.0
  - @pyreon/i18n@0.22.0
  - @pyreon/machine@0.22.0
  - @pyreon/permissions@0.22.0
  - @pyreon/query@0.22.0
  - @pyreon/rx@0.22.0
  - @pyreon/state-tree@0.22.0
  - @pyreon/storage@0.22.0
  - @pyreon/store@0.22.0
  - @pyreon/table@0.22.0
  - @pyreon/toast@0.22.0
  - @pyreon/url-state@0.22.0
  - @pyreon/validation@0.22.0
  - @pyreon/virtual@0.22.0
  - @pyreon/attrs@0.22.0
  - @pyreon/connector-document@0.22.0
  - @pyreon/coolgrid@0.22.0
  - @pyreon/document-primitives@0.22.0
  - @pyreon/elements@0.22.0
  - @pyreon/kinetic-presets@0.22.0
  - @pyreon/rocketstyle@0.22.0
  - @pyreon/styler@0.22.0
  - @pyreon/ui-core@0.22.0
  - @pyreon/unistyle@0.22.0

## 0.21.0

### Minor Changes

- [#716](https://github.com/pyreon/pyreon/pull/716) [`d04eca2`](https://github.com/pyreon/pyreon/commit/d04eca2eb8a91da3e660253a2f1cb47a96280adc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(meta): complete the barrel — re-export the 8 missing fundamentals + UI-system packages

  `@pyreon/meta` advertised itself as "a barrel re-exporting the full Pyreon
  ecosystem" but had quietly drifted: 7 published fundamentals and 1
  UI-system surface were missing from `src/index.ts` despite being stable
  and published. The `docs/docs/meta.md` description even named
  `@pyreon/document` as included — a doc/code mismatch.

  This PR closes that gap. Added named re-exports for:

  - **`@pyreon/rx`** — `rx` namespace + types (37 functional ops; namespace
    form avoids `merge` / `throttle` / `debounce` collisions with other
    meta entries; tree-shakes individual operators).
  - **`@pyreon/toast`** — `toast()`, `Toaster` + types.
  - **`@pyreon/url-state`** — `useUrlState`, `setUrlRouter` + types.
  - **`@pyreon/dnd`** — `useDraggable` / `useDroppable` / `useSortable` /
    `useFileDrop` / `useDragMonitor`.
  - **`@pyreon/document`** — builder + `render` (skipped generic JSX names
    like `Text` / `List` / `Row` that would collide with elements/coolgrid).
  - **`@pyreon/document-primitives`** — the 18 `Doc*` JSX primitives +
    `extractDocNode` / `createDocumentExport` / `documentTheme`.
  - **`@pyreon/connector-document`** — `extractDocumentTree` / `resolveStyles`.
  - **`@pyreon/ui-core`** — `PyreonUI` + `useMode` (the consumer-facing
    provider surface; framework-internal utilities like `init` / `compose` /
    `Provider` deliberately omitted to avoid generic-name collisions).

  **Bundle hygiene (lazy by construction):** meta is `"sideEffects": false`
  and every newly added source package is too — tree-shaking is end-to-end.
  Heavy renderers stay lazy at the source: `@pyreon/document` lazy-loads
  each format renderer (PDF/DOCX/XLSX/PPTX) inside `render(doc, '<format>')`
  via dynamic `import()`; `@pyreon/charts`/`code`/`flow` do the same for
  ECharts/CodeMirror grammars/elkjs. `import { … } from '@pyreon/meta'`
  pulls only the reached subgraph — verified by `check-bundle-budgets`
  (all 55 packages within budget post-change).

  Test surface grows 105 → 149 (every new exported name asserted in
  `src/tests/exports.test.ts`). Lint + typecheck clean. README + docs page
  updated; docs description corrected to match what meta actually re-exports.

### Patch Changes

- Updated dependencies [[`89785b4`](https://github.com/pyreon/pyreon/commit/89785b4e8c1ac72e2a1ac2ea01e399b849bcf86e)]:
  - @pyreon/kinetic@0.21.0
  - @pyreon/reactivity@0.21.0
  - @pyreon/charts@0.21.0
  - @pyreon/code@0.21.0
  - @pyreon/dnd@0.21.0
  - @pyreon/document@0.21.0
  - @pyreon/feature@0.21.0
  - @pyreon/flow@0.21.0
  - @pyreon/form@0.21.0
  - @pyreon/hooks@0.21.0
  - @pyreon/hotkeys@0.21.0
  - @pyreon/i18n@0.21.0
  - @pyreon/machine@0.21.0
  - @pyreon/permissions@0.21.0
  - @pyreon/query@0.21.0
  - @pyreon/rx@0.21.0
  - @pyreon/state-tree@0.21.0
  - @pyreon/storage@0.21.0
  - @pyreon/store@0.21.0
  - @pyreon/table@0.21.0
  - @pyreon/toast@0.21.0
  - @pyreon/url-state@0.21.0
  - @pyreon/validation@0.21.0
  - @pyreon/virtual@0.21.0
  - @pyreon/attrs@0.21.0
  - @pyreon/connector-document@0.21.0
  - @pyreon/coolgrid@0.21.0
  - @pyreon/document-primitives@0.21.0
  - @pyreon/elements@0.21.0
  - @pyreon/kinetic-presets@0.21.0
  - @pyreon/rocketstyle@0.21.0
  - @pyreon/styler@0.21.0
  - @pyreon/ui-core@0.21.0
  - @pyreon/unistyle@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`9ae6f42`](https://github.com/pyreon/pyreon/commit/9ae6f42fa0990c28173fbc7898c073d696a7ffff), [`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b), [`65e61eb`](https://github.com/pyreon/pyreon/commit/65e61eba20741a012b753b4c8c69045f408768b7)]:
  - @pyreon/kinetic@0.20.0
  - @pyreon/reactivity@0.20.0
  - @pyreon/styler@0.20.0
  - @pyreon/charts@0.20.0
  - @pyreon/code@0.20.0
  - @pyreon/feature@0.20.0
  - @pyreon/flow@0.20.0
  - @pyreon/form@0.20.0
  - @pyreon/hooks@0.20.0
  - @pyreon/hotkeys@0.20.0
  - @pyreon/i18n@0.20.0
  - @pyreon/machine@0.20.0
  - @pyreon/permissions@0.20.0
  - @pyreon/query@0.20.0
  - @pyreon/state-tree@0.20.0
  - @pyreon/storage@0.20.0
  - @pyreon/store@0.20.0
  - @pyreon/table@0.20.0
  - @pyreon/validation@0.20.0
  - @pyreon/virtual@0.20.0
  - @pyreon/coolgrid@0.20.0
  - @pyreon/elements@0.20.0
  - @pyreon/rocketstyle@0.20.0
  - @pyreon/ui-core@0.20.0
  - @pyreon/unistyle@0.20.0
  - @pyreon/attrs@0.20.0
  - @pyreon/kinetic-presets@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`29788dc`](https://github.com/pyreon/pyreon/commit/29788dc7ae5a52daab204b6205fe39f56703d980), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`fde0f41`](https://github.com/pyreon/pyreon/commit/fde0f41ad6312ad0ee45d8e70ece965d7c4fec41), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838), [`5431467`](https://github.com/pyreon/pyreon/commit/5431467ac41ccd1374359120b3e71f4af5d6745e)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/i18n@0.19.0
  - @pyreon/query@0.19.0
  - @pyreon/styler@0.19.0
  - @pyreon/hotkeys@0.19.0
  - @pyreon/flow@0.19.0
  - @pyreon/ui-core@0.19.0
  - @pyreon/elements@0.19.0
  - @pyreon/store@0.19.0
  - @pyreon/charts@0.19.0
  - @pyreon/code@0.19.0
  - @pyreon/feature@0.19.0
  - @pyreon/form@0.19.0
  - @pyreon/hooks@0.19.0
  - @pyreon/machine@0.19.0
  - @pyreon/permissions@0.19.0
  - @pyreon/state-tree@0.19.0
  - @pyreon/storage@0.19.0
  - @pyreon/table@0.19.0
  - @pyreon/validation@0.19.0
  - @pyreon/virtual@0.19.0
  - @pyreon/coolgrid@0.19.0
  - @pyreon/kinetic@0.19.0
  - @pyreon/rocketstyle@0.19.0
  - @pyreon/unistyle@0.19.0
  - @pyreon/attrs@0.19.0
  - @pyreon/kinetic-presets@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.18.0
  - @pyreon/charts@0.18.0
  - @pyreon/code@0.18.0
  - @pyreon/feature@0.18.0
  - @pyreon/flow@0.18.0
  - @pyreon/form@0.18.0
  - @pyreon/hooks@0.18.0
  - @pyreon/hotkeys@0.18.0
  - @pyreon/i18n@0.18.0
  - @pyreon/machine@0.18.0
  - @pyreon/permissions@0.18.0
  - @pyreon/query@0.18.0
  - @pyreon/state-tree@0.18.0
  - @pyreon/storage@0.18.0
  - @pyreon/store@0.18.0
  - @pyreon/table@0.18.0
  - @pyreon/validation@0.18.0
  - @pyreon/virtual@0.18.0
  - @pyreon/attrs@0.18.0
  - @pyreon/coolgrid@0.18.0
  - @pyreon/elements@0.18.0
  - @pyreon/kinetic-presets@0.18.0
  - @pyreon/kinetic@0.18.0
  - @pyreon/rocketstyle@0.18.0
  - @pyreon/styler@0.18.0
  - @pyreon/ui-core@0.18.0
  - @pyreon/unistyle@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/rocketstyle@0.17.0
  - @pyreon/styler@0.17.0
  - @pyreon/ui-core@0.17.0
  - @pyreon/elements@0.17.0
  - @pyreon/charts@0.17.0
  - @pyreon/code@0.17.0
  - @pyreon/feature@0.17.0
  - @pyreon/flow@0.17.0
  - @pyreon/form@0.17.0
  - @pyreon/hooks@0.17.0
  - @pyreon/hotkeys@0.17.0
  - @pyreon/i18n@0.17.0
  - @pyreon/permissions@0.17.0
  - @pyreon/query@0.17.0
  - @pyreon/table@0.17.0
  - @pyreon/validation@0.17.0
  - @pyreon/virtual@0.17.0
  - @pyreon/attrs@0.17.0
  - @pyreon/coolgrid@0.17.0
  - @pyreon/kinetic@0.17.0
  - @pyreon/unistyle@0.17.0
  - @pyreon/reactivity@0.17.0
  - @pyreon/machine@0.17.0
  - @pyreon/state-tree@0.17.0
  - @pyreon/storage@0.17.0
  - @pyreon/store@0.17.0
  - @pyreon/kinetic-presets@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8), [`1e0ba46`](https://github.com/pyreon/pyreon/commit/1e0ba46b8f4a234be4a6739b6b35d5280e8c824a), [`df3a379`](https://github.com/pyreon/pyreon/commit/df3a3797704e54414ce40553458b8d00fbe5c6be), [`7f26cd7`](https://github.com/pyreon/pyreon/commit/7f26cd78d74db8237aa6261a11965325d944f1ca), [`b1d8742`](https://github.com/pyreon/pyreon/commit/b1d8742b68b9787e92916c7a88964c4c80b409ed), [`6cda881`](https://github.com/pyreon/pyreon/commit/6cda8819d4c3cb7b1b5a4904aadc3e417524795c), [`21ccd15`](https://github.com/pyreon/pyreon/commit/21ccd153f29fff8ed629a2761a0c33cf33ae0ebe), [`53b230c`](https://github.com/pyreon/pyreon/commit/53b230cc9715129af0088da516f572e6572a2117), [`3b61ea9`](https://github.com/pyreon/pyreon/commit/3b61ea986e45fa5c4560d766532123276033abb8)]:
  - @pyreon/elements@0.16.0
  - @pyreon/attrs@0.16.0
  - @pyreon/rocketstyle@0.16.0
  - @pyreon/storage@0.16.0
  - @pyreon/form@0.16.0
  - @pyreon/styler@0.16.0
  - @pyreon/feature@0.16.0
  - @pyreon/validation@0.16.0
  - @pyreon/reactivity@0.16.0
  - @pyreon/charts@0.16.0
  - @pyreon/code@0.16.0
  - @pyreon/flow@0.16.0
  - @pyreon/hooks@0.16.0
  - @pyreon/hotkeys@0.16.0
  - @pyreon/i18n@0.16.0
  - @pyreon/machine@0.16.0
  - @pyreon/permissions@0.16.0
  - @pyreon/query@0.16.0
  - @pyreon/state-tree@0.16.0
  - @pyreon/store@0.16.0
  - @pyreon/table@0.16.0
  - @pyreon/virtual@0.16.0
  - @pyreon/coolgrid@0.16.0
  - @pyreon/kinetic-presets@0.16.0
  - @pyreon/kinetic@0.16.0
  - @pyreon/ui-core@0.16.0
  - @pyreon/unistyle@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies [[`2911026`](https://github.com/pyreon/pyreon/commit/29110269b01a1f2d3dad8c4cd02b424c076ae71e)]:
  - @pyreon/elements@0.14.0
  - @pyreon/reactivity@0.14.0
  - @pyreon/charts@0.14.0
  - @pyreon/code@0.14.0
  - @pyreon/feature@0.14.0
  - @pyreon/flow@0.14.0
  - @pyreon/form@0.14.0
  - @pyreon/hooks@0.14.0
  - @pyreon/hotkeys@0.14.0
  - @pyreon/i18n@0.33.0
  - @pyreon/machine@0.14.0
  - @pyreon/permissions@0.14.0
  - @pyreon/query@0.14.0
  - @pyreon/state-tree@0.14.0
  - @pyreon/storage@0.14.0
  - @pyreon/store@0.14.0
  - @pyreon/table@0.14.0
  - @pyreon/validation@0.14.0
  - @pyreon/virtual@0.14.0
  - @pyreon/attrs@0.14.0
  - @pyreon/coolgrid@0.14.0
  - @pyreon/kinetic-presets@0.14.0
  - @pyreon/kinetic@0.14.0
  - @pyreon/rocketstyle@0.14.0
  - @pyreon/styler@0.14.0
  - @pyreon/ui-core@0.14.0
  - @pyreon/unistyle@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`72b2023`](https://github.com/pyreon/pyreon/commit/72b2023609bf539e804f64dbefcf2586edf7162f), [`ec30b4e`](https://github.com/pyreon/pyreon/commit/ec30b4e2188fb493fdde77a77f521abe000beae0), [`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/hotkeys@0.13.0
  - @pyreon/code@0.13.0
  - @pyreon/form@0.13.0
  - @pyreon/validation@0.13.0
  - @pyreon/feature@0.13.0
  - @pyreon/query@0.13.0
  - @pyreon/store@0.13.0
  - @pyreon/storage@0.13.0
  - @pyreon/styler@0.13.0
  - @pyreon/ui-core@0.13.0
  - @pyreon/unistyle@0.13.0
  - @pyreon/rocketstyle@0.13.0
  - @pyreon/hooks@0.13.0
  - @pyreon/coolgrid@0.13.0
  - @pyreon/attrs@0.13.0
  - @pyreon/elements@0.13.0
  - @pyreon/reactivity@0.13.0
  - @pyreon/charts@0.13.0
  - @pyreon/flow@0.13.0
  - @pyreon/i18n@0.13.0
  - @pyreon/machine@0.13.0
  - @pyreon/permissions@0.13.0
  - @pyreon/state-tree@0.13.0
  - @pyreon/table@0.13.0
  - @pyreon/virtual@0.13.0
  - @pyreon/kinetic-presets@0.13.0
  - @pyreon/kinetic@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies [[`f2c2606`](https://github.com/pyreon/pyreon/commit/f2c2606f59584f564b28b2f188d6537766d3060b)]:
  - @pyreon/rocketstyle@0.12.15
  - @pyreon/reactivity@0.12.15
  - @pyreon/charts@0.12.15
  - @pyreon/code@0.12.15
  - @pyreon/feature@0.12.15
  - @pyreon/flow@0.12.15
  - @pyreon/form@0.12.15
  - @pyreon/hooks@0.12.15
  - @pyreon/hotkeys@0.12.15
  - @pyreon/i18n@0.12.15
  - @pyreon/machine@0.12.15
  - @pyreon/permissions@0.12.15
  - @pyreon/query@0.12.15
  - @pyreon/state-tree@0.12.15
  - @pyreon/storage@0.12.15
  - @pyreon/store@0.12.15
  - @pyreon/table@0.12.15
  - @pyreon/validation@0.12.15
  - @pyreon/virtual@0.12.15
  - @pyreon/attrs@0.12.15
  - @pyreon/coolgrid@0.12.15
  - @pyreon/elements@0.12.15
  - @pyreon/kinetic-presets@0.12.15
  - @pyreon/kinetic@0.12.15
  - @pyreon/styler@0.12.15
  - @pyreon/ui-core@0.12.15
  - @pyreon/unistyle@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies [[`d199b67`](https://github.com/pyreon/pyreon/commit/d199b67edb4f2efa87721caa9708915278337513), [`ee1bc2b`](https://github.com/pyreon/pyreon/commit/ee1bc2b0dd3ce853eee4a72bcc8629ed0aa1cea5), [`a8ab19d`](https://github.com/pyreon/pyreon/commit/a8ab19d2db8b764f3643f2fa50f721727b8ba0d1), [`c69e178`](https://github.com/pyreon/pyreon/commit/c69e178c2f0155c073a680f357ff71c8f9eec6a8), [`10a4e3b`](https://github.com/pyreon/pyreon/commit/10a4e3b53eb38b401f65f8436b94809ec4f1ee13), [`25949e7`](https://github.com/pyreon/pyreon/commit/25949e79484f169ac905bb9feecf31c702de1db6), [`779f61f`](https://github.com/pyreon/pyreon/commit/779f61f99e1f403485871c1848fc82489d20960f)]:
  - @pyreon/code@0.12.14
  - @pyreon/elements@0.12.14
  - @pyreon/hooks@0.12.14
  - @pyreon/kinetic@0.12.14
  - @pyreon/styler@0.12.14
  - @pyreon/unistyle@0.12.14
  - @pyreon/rocketstyle@0.12.14
  - @pyreon/coolgrid@0.12.14
  - @pyreon/storage@0.12.14
  - @pyreon/query@0.12.14
  - @pyreon/reactivity@0.12.14
  - @pyreon/charts@0.12.14
  - @pyreon/feature@0.12.14
  - @pyreon/flow@0.12.14
  - @pyreon/form@0.12.14
  - @pyreon/hotkeys@0.12.14
  - @pyreon/i18n@0.12.14
  - @pyreon/machine@0.12.14
  - @pyreon/permissions@0.12.14
  - @pyreon/state-tree@0.12.14
  - @pyreon/store@0.12.14
  - @pyreon/table@0.12.14
  - @pyreon/validation@0.12.14
  - @pyreon/virtual@0.12.14
  - @pyreon/attrs@0.12.14
  - @pyreon/kinetic-presets@0.12.14
  - @pyreon/ui-core@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.12.13
  - @pyreon/charts@0.12.13
  - @pyreon/code@0.12.13
  - @pyreon/feature@0.12.13
  - @pyreon/flow@0.12.13
  - @pyreon/form@0.12.13
  - @pyreon/hooks@0.12.13
  - @pyreon/hotkeys@0.12.13
  - @pyreon/i18n@0.12.13
  - @pyreon/machine@0.12.13
  - @pyreon/permissions@0.12.13
  - @pyreon/query@0.12.13
  - @pyreon/state-tree@0.12.13
  - @pyreon/storage@0.12.13
  - @pyreon/store@0.12.13
  - @pyreon/table@0.12.13
  - @pyreon/validation@0.12.13
  - @pyreon/virtual@0.12.13
  - @pyreon/attrs@0.12.13
  - @pyreon/coolgrid@0.12.13
  - @pyreon/elements@0.12.13
  - @pyreon/kinetic-presets@0.12.13
  - @pyreon/kinetic@0.12.13
  - @pyreon/rocketstyle@0.12.13
  - @pyreon/styler@0.12.13
  - @pyreon/ui-core@0.12.13
  - @pyreon/unistyle@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.12.12
  - @pyreon/charts@0.12.12
  - @pyreon/code@0.12.12
  - @pyreon/feature@0.12.12
  - @pyreon/flow@0.12.12
  - @pyreon/form@0.12.12
  - @pyreon/hooks@0.12.12
  - @pyreon/hotkeys@0.12.12
  - @pyreon/i18n@0.12.12
  - @pyreon/machine@0.12.12
  - @pyreon/permissions@0.12.12
  - @pyreon/query@0.12.12
  - @pyreon/state-tree@0.12.12
  - @pyreon/storage@0.12.12
  - @pyreon/store@0.12.12
  - @pyreon/table@0.12.12
  - @pyreon/validation@0.12.12
  - @pyreon/virtual@0.12.12
  - @pyreon/attrs@0.12.12
  - @pyreon/coolgrid@0.12.12
  - @pyreon/elements@0.12.12
  - @pyreon/kinetic-presets@0.12.12
  - @pyreon/kinetic@0.12.12
  - @pyreon/rocketstyle@0.12.12
  - @pyreon/styler@0.12.12
  - @pyreon/ui-core@0.12.12
  - @pyreon/unistyle@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.12.11
  - @pyreon/charts@0.12.11
  - @pyreon/code@0.12.11
  - @pyreon/feature@0.12.11
  - @pyreon/flow@0.12.11
  - @pyreon/form@0.12.11
  - @pyreon/hooks@0.12.11
  - @pyreon/hotkeys@0.12.11
  - @pyreon/i18n@0.12.11
  - @pyreon/machine@0.12.11
  - @pyreon/permissions@0.12.11
  - @pyreon/query@0.12.11
  - @pyreon/state-tree@0.12.11
  - @pyreon/storage@0.12.11
  - @pyreon/store@0.12.11
  - @pyreon/table@0.12.11
  - @pyreon/validation@0.12.11
  - @pyreon/virtual@0.12.11
  - @pyreon/attrs@0.12.11
  - @pyreon/coolgrid@0.12.11
  - @pyreon/elements@0.12.11
  - @pyreon/kinetic-presets@0.12.11
  - @pyreon/kinetic@0.12.11
  - @pyreon/rocketstyle@0.12.11
  - @pyreon/styler@0.12.11
  - @pyreon/ui-core@0.12.11
  - @pyreon/unistyle@0.12.11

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
