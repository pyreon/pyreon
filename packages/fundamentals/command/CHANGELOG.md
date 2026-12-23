# @pyreon/command

## 0.59.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/hotkeys@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/hotkeys@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/hotkeys@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/hotkeys@0.57.0

## 0.56.0

### Minor Changes

- [#5016](https://github.com/pyreon/pyreon/pull/5016) [`3868693`](https://github.com/pyreon/pyreon/commit/38686931e8dbe8672058b4ca67959b10e82481ba) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `palette.retry()` asks the async sources that failed for the current query again ([#4976](https://github.com/pyreon/pyreon/issues/4976)). Since a failed source drops its rows, it stayed failed until the user edited the query: typing the same query does not ask again. `retry()` re-runs only the sources that failed (the page's source, and each failed `inline: true` source), at once and without the debounce; sources that answered are not asked and their rows and the active row stay. The retried source is `'loading'` again with its error cleared, and it is a request like any other: a newer query, leaving the page or closing supersedes it, aborts its `AbortSignal` and ignores its late answer. A source that answers synchronously settles one task later, so "Loading…" shows and a repeated failure is announced again. It does nothing when nothing failed. A failed command run is never retried, and while it is the error on show (`error()` reports it first), `canRetry()` is `false` and `retry()` does nothing, so the button and the message always refer to the same failure. `palette.canRetry()` says whether there is something to retry.

  `<CommandError retry />` adds a native Retry button (labelled by the new `messages.retry`, default "Retry", translatable like the other words) that appears only while the failure on show is a source's, is described by the message (`aria-describedby`), and moves focus back to the input when activated. `retry` is reactive. **The default dialog now shows this button under the error**: without it, the default dialog's error state (new in this release) was a dead end. In a layout of your own, `<CommandError />` is unchanged unless you pass `retry`. With `retry`, the error element is no longer `aria-hidden` as a whole (a focusable button must not sit in a hidden subtree): the message inside it is, and the live region still announces it.

  Also fixed: leaving a page whose source had failed (Back, Escape, or closing the palette) kept that error, so the root reported `status()` `'error'` and announced "Failed: …" until the next request. Cancelling a source's request now drops its error with it. And a source that rejects or throws with no reason (`Promise.reject()`, `throw undefined`) used to end `'idle'` showing "No results", because `undefined` meant "no error": it is now an error with a `[Pyreon]` message, and can be retried.

### Patch Changes

- [#5063](https://github.com/pyreon/pyreon/pull/5063) [`4eb2453`](https://github.com/pyreon/pyreon/commit/4eb2453cd3519c4972bb0d6b99c25c783bdd3158) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ranking a command list is about 5× faster with the same results. A text that lacks a character the query needs is rejected by a bitmask before any scan; every word of a query is checked for a possible match before any word is scored; the scoring tables are reused instead of allocated per text; and with a `limit`, highlight ranges are built only for the results that are returned and the best results are selected without sorting every match. `PreparedText` and `PreparedQuery` gain the fields that carry the mask and the flat key string.

- [#4948](https://github.com/pyreon/pyreon/pull/4948) [`14c08d0`](https://github.com/pyreon/pyreon/commit/14c08d05d6ef84c800a3c8b75e0d06e43c755baf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The palette's own words can follow a locale switch ([#4937](https://github.com/pyreon/pyreon/issues/4937)). Every text field of `messages` (`label`, `placeholder`, `noResults`, `loading`, `recent`, `back`, `close`) now takes a string or an accessor, like `label` and `placeholder` already did. The palette resolves it when the word is rendered or announced, so `() => i18n.t('…')` updates open and closed palettes without remaking them: the query and the page stay. `palette.messages` resolves each field when it is read. A getter in `messages` is no longer read only once, and the default dialog, `<CommandEmpty>`, `<CommandLoading>`, the Recent heading and the live region read the words reactively. Plain strings work as before. The new `PaletteMessagesInput` type is the shape `messages` accepts.

  Three things to know when upgrading:

  - `palette.messages` is a read-only view (typed `Readonly<PaletteMessages>`): assigning to one of its fields throws. Pass `messages` to `createPalette` or `<CommandPalette>` instead.
  - A function message (`results`, `unavailable`) is called without `this`. A method that read another field through `this` should close over the value instead.
  - Code that reads `options.messages?.back` (or another text field) from `PaletteOptions` or `CommandPaletteProps` now gets a string or an accessor. Read the resolved word from `palette.messages`.

- [#4940](https://github.com/pyreon/pyreon/pull/4940) [`d11691a`](https://github.com/pyreon/pyreon/commit/d11691ad3d73d4c4c769e61fd6d45d7dc94e5534) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An async source that fails for the current query no longer keeps listing the rows it returned for an earlier query. `results()` drops that source's rows when its request rejects, throws, or returns a non-array (`undefined` or `null` from a forgotten `return` included; that used to throw out of the request and leave the palette loading forever with the old rows), so they can no longer be made active or run next to the error; the other inline sources and the static commands keep theirs. The previous rows still stay while a newer request is pending, an aborted request is still not an error, and a superseded request that settles late is still ignored. The default dialog now shows the error with a new `<CommandError>` part (aria-hidden; the live region already announces it), instead of an empty list.

  **Custom layouts:** if you pass your own children to `<CommandPalette>`, add `<CommandError />` to them. On a failed request the source's rows are now gone, so without it the palette shows an empty list instead of the failure.

- [#4999](https://github.com/pyreon/pyreon/pull/4999) [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference now says `openingWindows` and `SpecialHours` in `@pyreon/schedule`, and `openingWindows` from `@pyreon/schedule/fp`, were added in 0.55.0, the first release that has them. Before, it said 0.53.0, which was the default for every entry. The manifests of `@pyreon/calendar`, `@pyreon/money`, `@pyreon/schedule` and `@pyreon/upload` now let an entry set its own `since` instead of always getting the package default (0.53.0, the version each package was first published at). The entries added since 0.55.0 (`applyDocumentAttrs` and `prepareDocumentAttrs` in `@pyreon/head`, `CommandError` and `palette.retry` in `@pyreon/command`, `preferredLocales` and `matchLocale` in `@pyreon/i18n`) now carry `since: 'next'`, which the Version PR replaces with the version being released.
- Updated dependencies [[`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0
  - @pyreon/hotkeys@0.56.0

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

### Patch Changes

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/hotkeys@0.55.0

## 0.54.0

### Minor Changes

- [#4716](https://github.com/pyreon/pyreon/pull/4716) [`dce5333`](https://github.com/pyreon/pyreon/commit/dce533379882feaba8b8d77cf7a3bbd6effc35dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New package `@pyreon/command` (Experimental): a command palette. Typo tolerance is not part of v0.

  - **Matcher (`@pyreon/command/core`, no dependencies):** `fuzzyMatch`, `rank` and `createRanker`. A subsequence match that is case- and diacritic-insensitive ("resume" finds "Résumé", "strasse" finds "Straße", katakana and hiragana are the same, a Korean syllable is matched by its parts), scored for word starts, camelCase humps, consecutive characters and prefixes (so "np" finds New Project), with the words of a query matching in any order. Match ranges are UTF-16 offsets that are right for surrogate pairs, emoji sequences, flags and combining marks. `createRanker` caches the prepared texts (bounded) and narrows exactly: a query that extends the previous one only looks at what the previous one matched.
  - **Registry (`@pyreon/command`):** `createCommands`, `useCommands`, `useCommand`, `provideCommands`. `useCommand` registers a command (or a list, or a function) for the lifetime of a component, so the list matches the screen; titles can be functions (switching the locale re-ranks); the latest registration of an id wins and the earlier one is back when it is removed; recents are bounded and can be persisted. A command's `shortcut` is registered through `@pyreon/hotkeys` once while it is registered and enabled; shortcuts with Ctrl, Alt or Meta fire in a text field, bare keys do not; a development warning names both commands when two share a shortcut.
  - **Palette state (`createPalette`):** open and close, the query, nested pages, grouped ranked rows with match ranges, the active row, the ARIA combobox wiring and announcements. Async sources (a function `children`, inside a page or from the root with `inline: true`) are debounced, cancellable and latest-wins, with loading and error states and the previous rows kept while the next load. One palette is open at a time; focus returns to the opener.
  - **Components (`@pyreon/command/components`, `@pyreon/command/style.css`):** `<CommandPalette>` and its parts in a native modal `<dialog>`: focus kept in and returned, the page behind inert, scroll locked without a shift, Escape back a page then close, a polite live region, windowed long lists, right to left, close and back buttons for touch, reduced motion.
  - **Router (`@pyreon/command/router`):** `routeCommands` makes navigation commands from the route table you gave `createRouter`.
  - On the server the registry and the palette are inert.

### Patch Changes

- [#4737](https://github.com/pyreon/pyreon/pull/4737) [`fdddb63`](https://github.com/pyreon/pyreon/commit/fdddb632e519d1e1708bb708ad187260bd59f4ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Declare the Experimental stability tier in `package.json` and the README status line.
- Updated dependencies [[`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`4833854`](https://github.com/pyreon/pyreon/commit/483385439bcf6619915e0938344a446cbc9b1972), [`00601aa`](https://github.com/pyreon/pyreon/commit/00601aa9af04a2119d2dcd1c9a83e731887f6c54), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`3f40f68`](https://github.com/pyreon/pyreon/commit/3f40f68e468a0db5c24d71a6a882d56af8413abe), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3)]:
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/hotkeys@0.54.0
